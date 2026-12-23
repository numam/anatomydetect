from __future__ import annotations

import asyncio
import io
import os
import tempfile
import threading
import warnings
from pathlib import Path
from typing import Any, Callable

import numpy as np
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from PIL import Image, ImageDraw, ImageFont, ImageOps, UnidentifiedImageError


BACKEND_DIR = Path(__file__).resolve().parent
MODEL_DIR = BACKEND_DIR / "models"


def _configured_path(variable: str, default: Path) -> Path:
    value = Path(os.getenv(variable, str(default))).expanduser()
    return value if value.is_absolute() else BACKEND_DIR / value


DEFAULT_MODEL_ID = "yolo26m"
MODEL_PATHS = {
    DEFAULT_MODEL_ID: _configured_path(
        "YOLO_MODEL_PATH",
        _configured_path("YOLO26_MODEL_PATH", MODEL_DIR / "best.pt"),
    ),
}


def _positive_int(variable: str, default: int) -> int:
    try:
        value = int(os.getenv(variable, str(default)))
    except ValueError as error:
        raise ValueError(f"{variable} must be a positive integer") from error
    if value < 1:
        raise ValueError(f"{variable} must be a positive integer")
    return value


MAX_IMAGE_BYTES = _positive_int("MAX_IMAGE_BYTES", 10 * 1024 * 1024)
MAX_IMAGE_PIXELS = _positive_int("MAX_IMAGE_PIXELS", 25_000_000)
MAX_CONCURRENT_INFERENCES = _positive_int("MAX_CONCURRENT_INFERENCES", 1)
INFERENCE_QUEUE_TIMEOUT_SECONDS = _positive_int(
    "INFERENCE_QUEUE_TIMEOUT_SECONDS", 90
)
DEVICE = os.getenv("YOLO_DEVICE", "auto").strip()
DEVICE = None if DEVICE.lower() in ("", "auto") else DEVICE

# imgsz dipakai saat predict — sesuaikan dengan imgsz training (640 atau 960).
# Bisa di-override via env variable YOLO_IMGSZ.
IMGSZ = _positive_int("YOLO_IMGSZ", 960)

# Confidence threshold — default 0.20 sesuai Colab.
CONF = float(os.getenv("YOLO_CONF", "0.20"))


class ModelUnavailableError(Exception):
    pass


class DetectionService:
    def __init__(
        self,
        model_paths: dict[str, Path],
        device: str | None = None,
        imgsz: int = 960,
        conf: float = 0.20,
        model_loader: Callable[[Path], Any] | None = None,
    ) -> None:
        self._model_paths = model_paths
        self._device = device
        self._imgsz = imgsz
        self._conf = conf
        self._model_loader = model_loader or self._load_ultralytics_model
        self._models: dict[str, Any] = {}
        self._locks = {model_id: threading.Lock() for model_id in model_paths}

    @staticmethod
    def _load_ultralytics_model(path: Path) -> Any:
        try:
            from ultralytics import YOLO
        except ImportError as error:
            raise ModelUnavailableError(
                "Backend dependencies are missing; install backend/requirements.txt"
            ) from error
        return YOLO(str(path))

    def status(self) -> dict[str, dict[str, bool]]:
        return {
            model_id: {
                "available": path.is_file(),
                "loaded": model_id in self._models,
            }
            for model_id, path in self._model_paths.items()
        }

    @staticmethod
    def _scalar(value: Any) -> Any:
        return value.item() if hasattr(value, "item") else value

    @staticmethod
    def _coordinates(value: Any) -> list[float]:
        if hasattr(value, "detach"):
            value = value.detach().cpu()
        coordinates = value.tolist() if hasattr(value, "tolist") else value
        return [float(c) for c in coordinates]

    def predict(self, model_id: str, image_path: Path) -> dict[str, Any]:
        if model_id not in self._model_paths:
            raise KeyError(model_id)

        model_path = self._model_paths[model_id]
        if not model_path.is_file():
            raise ModelUnavailableError(f"Model file for {model_id} is missing")

        with self._locks[model_id]:
            model = self._models.get(model_id)
            if model is None:
                model = self._model_loader(model_path)
                self._models[model_id] = model

            prediction = model.predict(
                source=str(image_path),
                imgsz=self._imgsz,
                conf=self._conf,
                device=self._device,
                verbose=False,
            )[0]

        image_height, image_width = prediction.orig_shape
        names = prediction.names
        detections: list[dict[str, Any]] = []

        def _get_label(class_id: int) -> str:
            if isinstance(names, dict):
                return str(names.get(class_id, class_id))
            return str(names[class_id]) if class_id < len(names) else str(class_id)

        # --- OBB model (Oriented Bounding Box) ---
        # Colab pakai results[0].obb.xyxyxyxy — model ini adalah OBB model.
        if prediction.obb is not None and len(prediction.obb.xyxyxyxy) > 0:
            obb = prediction.obb
            polygons = obb.xyxyxyxy.cpu()      # shape (N, 4, 2) — 4 sudut, x dan y
            classes  = obb.cls.cpu()
            confs    = obb.conf.cpu()

            # Juga ambil axis-aligned bounding box untuk kompatibilitas frontend
            # xyxy dari OBB adalah bounding rect yang mengelilingi polygon rotasi
            xywhr = obb.xywhr.cpu() if hasattr(obb, "xywhr") else None

            for i in range(len(polygons)):
                class_id = int(self._scalar(classes[i]))
                label    = _get_label(class_id)
                conf_val = float(self._scalar(confs[i]))

                # Polygon 4 titik: flatten jadi [x1,y1, x2,y2, x3,y3, x4,y4]
                polygon = self._coordinates(polygons[i].reshape(-1))

                # Axis-aligned bounding box dari 4 titik polygon
                xs = polygon[0::2]
                ys = polygon[1::2]
                box_xyxy = [min(xs), min(ys), max(xs), max(ys)]

                detections.append({
                    "class_id":  class_id,
                    "label":     label,
                    "confidence": conf_val,
                    "box":       box_xyxy,       # [x1,y1,x2,y2] untuk bounding rect
                    "polygon":   polygon,         # [x1,y1,x2,y2,x3,y3,x4,y4] rotated box
                })

        # --- Regular detection model (fallback) ---
        elif prediction.boxes is not None and len(prediction.boxes) > 0:
            for box in prediction.boxes:
                class_id = int(self._scalar(box.cls[0]))
                label    = _get_label(class_id)
                detections.append({
                    "class_id":  class_id,
                    "label":     label,
                    "confidence": float(self._scalar(box.conf[0])),
                    "box":       self._coordinates(box.xyxy[0]),
                    "polygon":   None,
                })

        return {
            "model_id":     model_id,
            "image_width":  int(image_width),
            "image_height": int(image_height),
            "detections":   detections,
        }

    # Warna per class — RGB untuk Pillow
    _CLASS_COLORS: dict[str, tuple[int, int, int]] = {
        "bv_cut":  (232, 64,  64),   # merah
        "es_cut":  (33,  150, 243),  # biru
        "tr_cut":  (255, 152, 0),    # oranye
    }
    _UNKNOWN_COLOR: tuple[int, int, int] = (156, 39, 176)  # ungu

    def _class_color(self, label: str) -> tuple[int, int, int]:
        return self._CLASS_COLORS.get(label, self._UNKNOWN_COLOR)

    def render_image(self, model_id: str, image_path: Path) -> bytes:
        """Run inference then burn OBB polygons + labels into the image.
        Returns the result as JPEG bytes."""
        result = self.predict(model_id, image_path)

        # Open original image, auto-rotate via EXIF
        with Image.open(image_path) as img:
            img = ImageOps.exif_transpose(img).convert("RGB")

        draw = ImageDraw.Draw(img)
        iw, ih = img.size

        # Font — fall back to default if no TTF available
        try:
            font = ImageFont.truetype("arial.ttf", size=max(14, iw // 60))
            font_small = ImageFont.truetype("arial.ttf", size=max(12, iw // 70))
        except (IOError, OSError):
            font = ImageFont.load_default()
            font_small = font

        for det in result["detections"]:
            label    = det["label"]
            conf     = det["confidence"]
            color    = self._class_color(label)
            text     = f"{label} {round(conf * 100)}%"
            lw       = max(2, iw // 400)  # line width scales with image size

            if det["polygon"]:
                coords = det["polygon"]  # [x1,y1,x2,y2,x3,y3,x4,y4]
                pts = [(coords[i], coords[i + 1]) for i in range(0, 8, 2)]
                # Draw filled polygon with low opacity via numpy composite
                overlay = Image.new("RGBA", img.size, (0, 0, 0, 0))
                ov_draw = ImageDraw.Draw(overlay)
                ov_draw.polygon(pts, fill=(*color, 40))
                img = Image.alpha_composite(img.convert("RGBA"), overlay).convert("RGB")
                draw = ImageDraw.Draw(img)
                # Draw polygon outline
                for i in range(4):
                    draw.line([pts[i], pts[(i + 1) % 4]], fill=color, width=lw)
                # Centroid for leader line anchor
                cx = sum(p[0] for p in pts) / 4
                cy = sum(p[1] for p in pts) / 4
            else:
                x1, y1, x2, y2 = det["box"]
                draw.rectangle([x1, y1, x2, y2], outline=color, width=lw)
                cx, cy = (x1 + x2) / 2, (y1 + y2) / 2

            # Label chip — place near centroid, nudge inside image bounds
            bbox = draw.textbbox((0, 0), text, font=font_small)
            tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
            pad = 4
            lx = min(max(cx - tw / 2, pad), iw - tw - pad)
            ly = min(max(cy - th / 2, pad), ih - th - pad)
            draw.rectangle(
                [lx - pad, ly - pad, lx + tw + pad, ly + th + pad],
                fill=color,
            )
            draw.text((lx, ly), text, fill=(255, 255, 255), font=font_small)

        buf = io.BytesIO()
        img.save(buf, format="JPEG", quality=92)
        return buf.getvalue()


detection_service = DetectionService(
    MODEL_PATHS,
    device=DEVICE,
    imgsz=IMGSZ,
    conf=CONF,
)
inference_semaphore = asyncio.Semaphore(MAX_CONCURRENT_INFERENCES)

app = FastAPI(title="AnatomyDetect API", version="1.0.0")
cors_origins = [
    origin.strip()
    for origin in os.getenv("CORS_ORIGINS", "*").split(",")
    if origin.strip()
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)


@app.get("/api/health")
def health() -> dict[str, Any]:
    models = detection_service.status()
    return {
        "status": (
            "ok" if all(m["available"] for m in models.values()) else "degraded"
        ),
        "model_id": DEFAULT_MODEL_ID,
        "imgsz": IMGSZ,
        "conf": CONF,
        "models": models,
        "max_concurrent_inferences": MAX_CONCURRENT_INFERENCES,
    }


def _validate_image(path: Path) -> str:
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(path) as image:
                width, height = image.size
                if width * height > MAX_IMAGE_PIXELS:
                    raise HTTPException(
                        status_code=413,
                        detail=f"Image exceeds the {MAX_IMAGE_PIXELS:,}-pixel limit",
                    )
                suffix = {
                    "JPEG": ".jpg",
                    "PNG": ".png",
                    "WEBP": ".webp",
                    "TIFF": ".tif",
                    "BMP": ".bmp",
                    "MPO": ".mpo",
                    "HEIF": ".heif",
                    "AVIF": ".avif",
                    "JPEG2000": ".jp2",
                }.get(image.format or "")
                if suffix is None:
                    raise HTTPException(
                        status_code=400,
                        detail="Uploaded image format is not supported",
                    )
                image.verify()
    except (
        UnidentifiedImageError,
        OSError,
        Image.DecompressionBombError,
        Image.DecompressionBombWarning,
    ) as error:
        raise HTTPException(
            status_code=400, detail="Uploaded file is not a supported image"
        ) from error
    return suffix


@app.post("/api/detect")
async def detect_default(file: UploadFile = File(...)) -> dict[str, Any]:
    return await detect(DEFAULT_MODEL_ID, file)


@app.post("/api/detect/{model_id}")
async def detect(model_id: str, file: UploadFile = File(...)) -> dict[str, Any]:
    if model_id not in MODEL_PATHS:
        raise HTTPException(status_code=404, detail="Unknown model")

    temporary_path: Path | None = None
    try:
        with tempfile.NamedTemporaryFile(suffix=".img", delete=False) as temporary:
            temporary_path = Path(temporary.name)
            size = 0
            while chunk := await file.read(1024 * 1024):
                size += len(chunk)
                if size > MAX_IMAGE_BYTES:
                    raise HTTPException(
                        status_code=413,
                        detail=f"Image exceeds the {MAX_IMAGE_BYTES // (1024 * 1024)} MB limit",
                    )
                temporary.write(chunk)

        suffix = _validate_image(temporary_path)
        image_path = temporary_path.with_suffix(suffix)
        temporary_path.replace(image_path)
        temporary_path = image_path

        try:
            await asyncio.wait_for(
                inference_semaphore.acquire(),
                timeout=INFERENCE_QUEUE_TIMEOUT_SECONDS,
            )
        except TimeoutError as error:
            raise HTTPException(
                status_code=503,
                detail="Detection queue is busy; please retry shortly",
            ) from error

        inference_task = asyncio.create_task(
            asyncio.to_thread(detection_service.predict, model_id, temporary_path)
        )
        try:
            return await asyncio.shield(inference_task)
        except asyncio.CancelledError:
            await asyncio.gather(inference_task, return_exceptions=True)
            raise
        except ModelUnavailableError as error:
            raise HTTPException(status_code=503, detail=str(error)) from error
        finally:
            inference_semaphore.release()
    finally:
        try:
            if temporary_path is not None:
                temporary_path.unlink(missing_ok=True)
        finally:
            await file.close()


async def _upload_to_temp(file: UploadFile) -> Path:
    """Save uploaded file to a temporary path and return it."""
    with tempfile.NamedTemporaryFile(suffix=".img", delete=False) as tmp:
        tmp_path = Path(tmp.name)
        size = 0
        while chunk := await file.read(1024 * 1024):
            size += len(chunk)
            if size > MAX_IMAGE_BYTES:
                tmp_path.unlink(missing_ok=True)
                raise HTTPException(
                    status_code=413,
                    detail=f"Image exceeds the {MAX_IMAGE_BYTES // (1024 * 1024)} MB limit",
                )
            tmp.write(chunk)
    return tmp_path


@app.post("/api/render")
async def render_default(file: UploadFile = File(...)) -> Response:
    return await render(DEFAULT_MODEL_ID, file)


@app.post("/api/render/{model_id}")
async def render(model_id: str, file: UploadFile = File(...)) -> Response:
    """Run detection and return a JPEG image with OBB polygons burned-in."""
    if model_id not in MODEL_PATHS:
        raise HTTPException(status_code=404, detail="Unknown model")

    temporary_path: Path | None = None
    try:
        temporary_path = await _upload_to_temp(file)

        suffix = _validate_image(temporary_path)
        image_path = temporary_path.with_suffix(suffix)
        temporary_path.replace(image_path)
        temporary_path = image_path

        try:
            await asyncio.wait_for(
                inference_semaphore.acquire(),
                timeout=INFERENCE_QUEUE_TIMEOUT_SECONDS,
            )
        except TimeoutError as error:
            raise HTTPException(
                status_code=503,
                detail="Detection queue is busy; please retry shortly",
            ) from error

        render_task = asyncio.create_task(
            asyncio.to_thread(detection_service.render_image, model_id, temporary_path)
        )
        try:
            jpeg_bytes: bytes = await asyncio.shield(render_task)
        except asyncio.CancelledError:
            await asyncio.gather(render_task, return_exceptions=True)
            raise
        except ModelUnavailableError as error:
            raise HTTPException(status_code=503, detail=str(error)) from error
        finally:
            inference_semaphore.release()

        return Response(
            content=jpeg_bytes,
            media_type="image/jpeg",
            headers={"X-Model-Id": model_id},
        )
    finally:
        try:
            if temporary_path is not None:
                temporary_path.unlink(missing_ok=True)
        finally:
            await file.close()
