"""
Script diagnostik OBB — jalankan dari folder backend:
  cd /d D:\PAPER\AnatomyDetect\backend
  .venv\Scripts\activate
  python _test_model.py
"""
from pathlib import Path
from ultralytics import YOLO

IMAGE = Path(r"D:\PAPER\AnatomyDetect\1791704425872.jpg")
MODELS = {
    "yolo26m": Path("models/best.pt"),
}

for name, model_path in MODELS.items():
    print(f"\n{'='*50}")
    print(f"Model: {name}")
    model = YOLO(str(model_path))
    print(f"Classes : {model.names}")
    print(f"Task    : {model.task}")

    results = model.predict(source=str(IMAGE), imgsz=960, conf=0.20, verbose=False)
    r = results[0]

    # OBB
    if r.obb is not None and len(r.obb.xyxyxyxy) > 0:
        print(f"OBB deteksi: {len(r.obb.xyxyxyxy)}")
        for i, box in enumerate(r.obb.xyxyxyxy):
            cls_id = int(r.obb.cls[i].item())
            conf   = float(r.obb.conf[i].item())
            pts    = [round(c, 1) for c in box.reshape(-1).tolist()]
            print(f"  [{model.names[cls_id]}] conf={conf:.3f}  polygon={pts}")
    else:
        print("OBB: tidak ada deteksi")

    # Regular boxes sebagai fallback info
    if r.boxes is not None and len(r.boxes) > 0:
        print(f"Regular boxes: {len(r.boxes)}")
    else:
        print("Regular boxes: tidak ada")
