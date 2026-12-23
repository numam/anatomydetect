import Constants from "expo-constants";
import { NativeModules, Platform } from "react-native";

type NativeImageFilePart = {
  uri: string;
  name: string;
  type: string;
};

declare global {
  interface FormData {
    append(name: string, value: NativeImageFilePart): void;
  }
}

export const DEFAULT_MODEL_ID = "yolo26m" as const;
export const DEFAULT_MODEL_LABEL = "YOLO26m · 960";

export type DetectionModelId = typeof DEFAULT_MODEL_ID;

export function formatModelLabel(modelId: string): string {
  switch (modelId) {
    case "yolo26m":
      return "YOLO26m-960";
    case "yolo26":
      return "YOLO26";
    case "yolo8":
      return "YOLOv8";
    default:
      return modelId;
  }
}

export type Detection = {
  class_id: number;
  label: string;
  confidence: number;
  /** Axis-aligned bounding rect [x1, y1, x2, y2] in original image pixels */
  box: [number, number, number, number];
  /**
   * OBB polygon — 8 values [x1,y1, x2,y2, x3,y3, x4,y4] in original image pixels.
   * null for regular (non-OBB) detection models.
   */
  polygon:
    | [number, number, number, number, number, number, number, number]
    | null;
};

export type DetectionResponse = {
  model_id: DetectionModelId;
  image_width: number;
  image_height: number;
  detections: Detection[];
  /**
   * Permanent local file:// URI of the rendered JPEG with OBB polygons & labels burned in.
   * Produced offline by Android native YoloObbModule.
   */
  annotated_image_uri?: string;
};

type NativeYoloObbDetector = {
  detect: (
    imageUri: string,
    confThreshold: number,
    iouThreshold: number,
  ) => Promise<DetectionResponse>;
};

const nativeDetector = NativeModules.YoloObbDetector as
  | NativeYoloObbDetector
  | undefined;

export const IS_ON_DEVICE_DETECTION_AVAILABLE = Boolean(
  Platform.OS === "android" && nativeDetector?.detect,
);

function resolveApiUrl(): string {
  const configured = process.env.EXPO_PUBLIC_API_URL?.trim();
  if (configured) return configured;

  if (Platform.OS === "web") return "http://localhost:8000";

  const expoHostUri = Constants.expoConfig?.hostUri;
  const backendHost = expoHostUri?.replace(/:\d+$/, "");
  if (backendHost) {
    const host =
      Platform.OS === "android" && backendHost === "localhost"
        ? "127.0.0.1"
        : backendHost;
    return `http://${host}:8000`;
  }

  if (Platform.OS === "android") {
    return "http://127.0.0.1:8000";
  }

  throw new Error(
    "Backend URL not configured. Set EXPO_PUBLIC_API_URL in .env then restart Expo.",
  );
}

export async function detectImage(
  image: { uri: string; fileName?: string | null; mimeType?: string },
  modelId: DetectionModelId = DEFAULT_MODEL_ID,
): Promise<DetectionResponse> {
  // Primary path on Android: 100% offline on-device YOLO26m-960 OBB via ONNX Runtime
  if (Platform.OS === "android" && nativeDetector?.detect) {
    return await nativeDetector.detect(image.uri, 0.2, 0.45);
  }

  // Fallback HTTP API (used on Web or Expo Go without native module)
  const apiUrl = resolveApiUrl();
  const endpoint = `${apiUrl.replace(/\/+$/, "")}/api/detect/${modelId}`;

  const fileName = image.fileName || "image.jpg";
  const mimeType = image.mimeType || "image/jpeg";

  const headers: Record<string, string> = apiUrl.includes("ngrok")
    ? { "ngrok-skip-browser-warning": "1" }
    : {};

  let response: Response;

  if (Platform.OS === "web") {
    const imageResponse = await fetch(image.uri);
    if (!imageResponse.ok) {
      throw new Error("Could not read the selected image.");
    }
    const blob = await imageResponse.blob();
    const formData = new FormData();
    (formData as globalThis.FormData).append("file", blob, fileName);
    try {
      response = await fetch(endpoint, {
        method: "POST",
        body: formData,
        headers,
      });
    } catch (error) {
      console.error("[detection-api] fetch error (web):", error);
      throw new Error(`Cannot reach backend at ${apiUrl}.`, { cause: error });
    }
  } else {
    const formData = new FormData();
    formData.append("file", { uri: image.uri, name: fileName, type: mimeType });

    try {
      response = await new Promise<Response>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open("POST", endpoint);
        Object.entries(headers).forEach(([k, v]) => xhr.setRequestHeader(k, v));
        xhr.responseType = "text";
        xhr.onload = () =>
          resolve(
            new Response(xhr.responseText, {
              status: xhr.status,
              statusText: xhr.statusText,
            }),
          );
        xhr.onerror = () =>
          reject(new Error(`XHR network error (status ${xhr.status})`));
        xhr.ontimeout = () => reject(new Error("XHR request timed out"));
        xhr.timeout = 60000;
        xhr.send(formData);
      });
    } catch (error) {
      console.error("[detection-api] XHR error:", error);
      throw new Error(
        `Cannot reach backend at ${apiUrl}. Make sure the FastAPI server is running on port 8000.`,
        { cause: error },
      );
    }
  }

  if (!response.ok) {
    let message = `Backend returned HTTP ${response.status}.`;
    try {
      const payload = (await response.json()) as { detail?: unknown };
      if (typeof payload.detail === "string") message = payload.detail;
    } catch {
      // ignore non-JSON error body
    }
    throw new Error(message);
  }

  return (await response.json()) as DetectionResponse;
}
