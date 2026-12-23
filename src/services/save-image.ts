import * as MediaLibrary from "expo-media-library";
import { Alert, NativeModules, Platform } from "react-native";

type NativeGallerySaver = {
  saveToGallery?: (imageUri: string) => Promise<string>;
};

const nativeSaver = NativeModules.YoloObbDetector as
  | NativeGallerySaver
  | undefined;

/**
 * Save a local image URI (e.g. annotated bounding-box JPEG) to the device photo gallery.
 * Uses Android's permission-less MediaStore API (Pictures/AnatomyDetect) on Android 10+.
 * Returns true if saved successfully.
 */
export async function saveImageToGallery(imageUri: string): Promise<boolean> {
  if (!imageUri) return false;

  if (Platform.OS === "web") {
    Alert.alert("Unsupported", "Saving to gallery is only available on mobile.");
    return false;
  }

  try {
    // Primary path on Android: native MediaStore (works reliably on Android 10–16 / HyperOS 3 without legacy storage permissions)
    if (Platform.OS === "android" && nativeSaver?.saveToGallery) {
      await nativeSaver.saveToGallery(imageUri);
      Alert.alert(
        "Saved",
        "Detection image with bounding boxes saved to Gallery (Pictures/AnatomyDetect).",
      );
      return true;
    }

    // Fallback for iOS or environments without the native module
    const { status } = await MediaLibrary.requestPermissionsAsync(true);
    if (status !== "granted") {
      Alert.alert(
        "Permission Required",
        "Allow access to Photos so AnatomyDetect can save detection results to your gallery.",
      );
      return false;
    }

    let localUri = imageUri;
    if (localUri.startsWith("content://") || localUri.startsWith("ph://")) {
      const { File, Paths } = await import("expo-file-system");
      const dest = new File(Paths.cache, `anatomydetect_${Date.now()}.jpg`);
      new File(localUri).copy(dest);
      localUri = dest.uri;
    }

    await MediaLibrary.saveToLibraryAsync(localUri);
    Alert.alert(
      "Saved",
      "Detection image with bounding boxes saved to your gallery.",
    );
    return true;
  } catch (err) {
    console.error("[saveImageToGallery] error:", err);
    const reason =
      err instanceof Error && err.message ? `\n(${err.message})` : "";
    Alert.alert(
      "Save Failed",
      `Could not save the image to gallery.${reason}`,
    );
    return false;
  }
}
