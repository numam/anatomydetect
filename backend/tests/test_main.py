import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from types import SimpleNamespace

from fastapi.testclient import TestClient
from PIL import Image

from backend import main
from backend.main import DetectionService


class FakeModel:
    names = {0: "bv_cut"}

    def predict(self, **kwargs):
        return [
            SimpleNamespace(
                orig_shape=(100, 200),
                names=self.names,
                obb=None,
                boxes=[
                    SimpleNamespace(
                        cls=[0],
                        conf=[0.875],
                        xyxy=[[10, 20, 80, 90]],
                    )
                ],
            )
        ]


def test_model_loads_lazily_and_caches(tmp_path: Path):
    model_path = tmp_path / "best.pt"
    model_path.touch()
    loaded_paths = []

    def load_model(path: Path):
        loaded_paths.append(path)
        return FakeModel()

    service = DetectionService(
        {"yolo26m": model_path},
        model_loader=load_model,
    )

    assert service.status() == {
        "yolo26m": {"available": True, "loaded": False},
    }

    first = service.predict("yolo26m", tmp_path / "image.jpg")
    second = service.predict("yolo26m", tmp_path / "image.jpg")

    assert loaded_paths == [model_path]
    assert first == {
        "model_id": "yolo26m",
        "image_width": 200,
        "image_height": 100,
        "detections": [
            {
                "class_id": 0,
                "label": "bv_cut",
                "confidence": 0.875,
                "box": [10.0, 20.0, 80.0, 90.0],
                "polygon": None,
            }
        ],
    }
    assert second["model_id"] == "yolo26m"
    assert service.status()["yolo26m"]["loaded"] is True


def test_detection_endpoints_accept_image_and_return_boxes(
    tmp_path: Path, monkeypatch
):
    model_path = tmp_path / "best.pt"
    model_path.touch()
    service = DetectionService(
        {"yolo26m": model_path},
        model_loader=lambda _: FakeModel(),
    )
    monkeypatch.setattr(main, "MODEL_PATHS", {"yolo26m": model_path})
    monkeypatch.setattr(main, "detection_service", service)

    image_path = tmp_path / "input.png"
    Image.new("RGB", (200, 100)).save(image_path)

    with TestClient(main.app) as client:
        health = client.get("/api/health")
        assert health.status_code == 200
        assert health.json()["status"] == "ok"
        assert health.json()["model_id"] == "yolo26m"

        with image_path.open("rb") as image_file:
            response = client.post(
                "/api/detect",
                files={"file": ("input.png", image_file, "image/png")},
            )
        assert response.status_code == 200
        body = response.json()
        assert body["model_id"] == "yolo26m"
        assert body["image_width"] == 200
        assert body["image_height"] == 100
        assert body["detections"][0]["box"] == [10, 20, 80, 90]

        with image_path.open("rb") as image_file:
            by_id = client.post(
                "/api/detect/yolo26m",
                files={"file": ("input.png", image_file, "image/png")},
            )
        assert by_id.status_code == 200


def test_concurrent_requests_reuse_one_model_without_parallel_prediction(
    tmp_path: Path,
):
    model_path = tmp_path / "best.pt"
    model_path.touch()
    active_predictions = 0
    max_active_predictions = 0
    loaded_models = 0
    state_lock = threading.Lock()

    class ConcurrentModel(FakeModel):
        def predict(self, **kwargs):
            nonlocal active_predictions, max_active_predictions
            with state_lock:
                active_predictions += 1
                max_active_predictions = max(
                    max_active_predictions, active_predictions
                )
            time.sleep(0.01)
            with state_lock:
                active_predictions -= 1
            return super().predict(**kwargs)

    def load_model(_: Path):
        nonlocal loaded_models
        loaded_models += 1
        return ConcurrentModel()

    service = DetectionService({"yolo26m": model_path}, model_loader=load_model)
    with ThreadPoolExecutor(max_workers=8) as executor:
        results = list(
            executor.map(
                lambda _: service.predict("yolo26m", tmp_path / "image.jpg"),
                range(8),
            )
        )

    assert loaded_models == 1
    assert max_active_predictions == 1
    assert len(results) == 8
