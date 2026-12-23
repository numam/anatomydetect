/**
 * history-store.ts
 * Persistent detection history using AsyncStorage.
 * Stores full classification results, OBB coordinates, and permanent local annotated image URIs.
 * Keeps at most MAX_ENTRIES records (newest first) and cleans up orphaned files automatically.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";

const STORAGE_KEY = "@chickquality/detection_history";
const MAX_ENTRIES = 20;

export type HistoryDetectionItem = {
  class_id?: number;
  label: string;
  /** Confidence percentage (0–100) */
  confidence: number;
  /** Axis-aligned bounding box [x1, y1, x2, y2] in original image pixels */
  box?: [number, number, number, number];
  /** Rotated OBB polygon [x1,y1, x2,y2, x3,y3, x4,y4] in original image pixels */
  polygon?:
    | [number, number, number, number, number, number, number, number]
    | null;
};

export type HistoryEntry = {
  /** Unique ID — timestamp string */
  id: string;
  /** ISO-8601 timestamp */
  createdAt: string;
  /** Model used */
  modelId: string;
  /** Comma-separated detected class names, e.g. "bv_cut, tr_cut" */
  labelSummary: string;
  /** Number of detections */
  detectionCount: number;
  /** Highest confidence among all detections (0–100) */
  topConfidence: number;
  /** All individual detections (including OBB polygon & box) */
  detections: HistoryDetectionItem[];
  /** Original image dimensions in pixels */
  imageWidth?: number;
  imageHeight?: number;
  /** Local URI of the original image (fallback) */
  imageUri?: string;
  /** Permanent local file:// URI of the rendered image WITH bounding boxes & labels */
  annotatedImageUri?: string;
};

async function deleteManagedFile(uri?: string): Promise<void> {
  if (!uri || Platform.OS === "web" || !uri.includes("/history/")) return;
  try {
    const { File } = await import("expo-file-system");
    const file = new File(uri);
    if (file.exists) {
      file.delete();
    }
  } catch {
    // ignore cleanup errors
  }
}

/** Load all history entries from storage. Returns [] on error. */
export async function loadHistory(): Promise<HistoryEntry[]> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    return JSON.parse(raw) as HistoryEntry[];
  } catch {
    return [];
  }
}

/** Prepend a new entry, trim to MAX_ENTRIES, persist, and clean evicted files. */
export async function addHistoryEntry(
  entry: Omit<HistoryEntry, "id" | "createdAt">,
): Promise<HistoryEntry[]> {
  const existing = await loadHistory();
  const newEntry: HistoryEntry = {
    ...entry,
    id: Date.now().toString(),
    createdAt: new Date().toISOString(),
  };
  const combined = [newEntry, ...existing];
  const updated = combined.slice(0, MAX_ENTRIES);
  const evicted = combined.slice(MAX_ENTRIES);

  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(updated));

  for (const old of evicted) {
    await deleteManagedFile(old.annotatedImageUri);
  }
  return updated;
}

/** Remove a single history entry by ID and clean up its local annotated image file. */
export async function removeHistoryEntry(id: string): Promise<HistoryEntry[]> {
  const existing = await loadHistory();
  const target = existing.find((item) => item.id === id);
  const updated = existing.filter((item) => item.id !== id);
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  if (target) {
    await deleteManagedFile(target.annotatedImageUri);
  }
  return updated;
}

/** Clear all history and delete saved annotated history images. */
export async function clearHistory(): Promise<void> {
  const existing = await loadHistory();
  await AsyncStorage.removeItem(STORAGE_KEY);
  for (const item of existing) {
    await deleteManagedFile(item.annotatedImageUri);
  }
}

/** Human-readable relative time, e.g. "2 min ago", "Yesterday" */
export function relativeTime(isoString: string): string {
  const diff = Date.now() - new Date(isoString).getTime();
  const mins = Math.floor(diff / 60_000);
  const hours = Math.floor(diff / 3_600_000);
  const days = Math.floor(diff / 86_400_000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins} min ago`;
  if (hours < 24) return `${hours}h ago`;
  if (days === 1) return "Yesterday";
  return `${days} days ago`;
}
