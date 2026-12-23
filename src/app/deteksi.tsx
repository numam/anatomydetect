import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { ThemedText } from "@/components/themed-text";
import { CLASS_LEGEND, classColor } from "@/constants/classes";
import { BottomTabInset, Colors, Radius, Spacing } from "@/constants/theme";
import {
  DEFAULT_MODEL_LABEL,
  IS_ON_DEVICE_DETECTION_AVAILABLE,
  detectImage,
  formatModelLabel,
  type Detection,
  type DetectionResponse,
} from "@/services/detection-api";
import { addHistoryEntry } from "@/services/history-store";
import { saveImageToGallery } from "@/services/save-image";

const COLORS = Colors.light;

// ─── Types ────────────────────────────────────────────────────────────────────
type PickedImage = {
  uri: string;
  width: number;
  height: number;
  fileName?: string | null;
  mimeType?: string;
};

const STAGE_HEIGHT = 300;
const MODAL_SIZE = 360;

// ─── Centroid ─────────────────────────────────────────────────────────────────
function polygonCentroid(pts: { x: number; y: number }[]) {
  return {
    x: pts.reduce((s, p) => s + p.x, 0) / pts.length,
    y: pts.reduce((s, p) => s + p.y, 0) / pts.length,
  };
}

// ─── Corner assignment ────────────────────────────────────────────────────────
type CornerKey = "tl" | "tr" | "br" | "bl";
interface LabelEntry {
  detection: Detection;
  index: number;
  centroid: { x: number; y: number };
  corner: CornerKey;
  color: string;
}

function assignCorners(
  detections: Detection[],
  imageOffsetX: number,
  imageOffsetY: number,
  imageScale: number,
  stageWidth: number,
  containerHeight: number,
): LabelEntry[] {
  const midX = stageWidth / 2;
  const midY = containerHeight / 2;
  return detections.map((det, index) => {
    let centroid: { x: number; y: number };
    if (det.polygon) {
      const [px1, py1, px2, py2, px3, py3, px4, py4] = det.polygon;
      centroid = polygonCentroid([
        {
          x: imageOffsetX + px1 * imageScale,
          y: imageOffsetY + py1 * imageScale,
        },
        {
          x: imageOffsetX + px2 * imageScale,
          y: imageOffsetY + py2 * imageScale,
        },
        {
          x: imageOffsetX + px3 * imageScale,
          y: imageOffsetY + py3 * imageScale,
        },
        {
          x: imageOffsetX + px4 * imageScale,
          y: imageOffsetY + py4 * imageScale,
        },
      ]);
    } else {
      const [x1, y1, x2, y2] = det.box;
      centroid = {
        x: imageOffsetX + ((x1 + x2) / 2) * imageScale,
        y: imageOffsetY + ((y1 + y2) / 2) * imageScale,
      };
    }
    const corner: CornerKey =
      centroid.y < midY && centroid.x < midX
        ? "tl"
        : centroid.y < midY
          ? "tr"
          : centroid.x >= midX
            ? "br"
            : "bl";
    return {
      detection: det,
      index,
      centroid,
      corner,
      color: classColor(det.label),
    };
  });
}

// ─── OBB side ─────────────────────────────────────────────────────────────────
function ObbSide({
  x1,
  y1,
  x2,
  y2,
  color,
}: {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
}) {
  const dx = x2 - x1,
    dy = y2 - y1;
  const len = Math.sqrt(dx * dx + dy * dy);
  const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
  return (
    <View
      style={{
        position: "absolute",
        left: x1,
        top: y1,
        width: len,
        height: 2.5,
        backgroundColor: color,
        // @ts-ignore
        transformOrigin: "0 0",
        transform: [{ rotate: `${angle}deg` }],
      }}
    />
  );
}

// ─── Leader line ──────────────────────────────────────────────────────────────
function LeaderLine({
  cx,
  cy,
  ax,
  ay,
  color,
}: {
  cx: number;
  cy: number;
  ax: number;
  ay: number;
  color: string;
}) {
  const dx = ax - cx,
    dy = ay - cy;
  const len = Math.sqrt(dx * dx + dy * dy);
  const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
  return (
    <View
      style={{
        position: "absolute",
        left: cx,
        top: cy,
        width: len,
        height: 1.5,
        backgroundColor: color,
        opacity: 0.85,
        // @ts-ignore
        transformOrigin: "0 0",
        transform: [{ rotate: `${angle}deg` }],
      }}
    />
  );
}

// ─── Corner labels ────────────────────────────────────────────────────────────
const LABEL_MARGIN = 6;
const LABEL_H = 20;
const LABEL_GAP = 3;

function CornerLabels({
  entries,
  stageWidth,
  containerHeight,
}: {
  entries: LabelEntry[];
  stageWidth: number;
  containerHeight: number;
}) {
  const groups: Record<CornerKey, LabelEntry[]> = {
    tl: [],
    tr: [],
    br: [],
    bl: [],
  };
  for (const e of entries) groups[e.corner].push(e);
  const elements: React.ReactNode[] = [];

  (["tl", "tr", "br", "bl"] as CornerKey[]).forEach((corner) => {
    const isLeft = corner === "tl" || corner === "bl";
    const isTop = corner === "tl" || corner === "tr";
    groups[corner].forEach((entry, slot) => {
      const vOff = slot * (LABEL_H + LABEL_GAP);
      const ax = isLeft ? LABEL_MARGIN : stageWidth - LABEL_MARGIN;
      const ay = isTop
        ? LABEL_MARGIN + vOff + LABEL_H / 2
        : containerHeight - LABEL_MARGIN - vOff - LABEL_H / 2;

      elements.push(
        <LeaderLine
          key={`line-${entry.index}`}
          cx={entry.centroid.x}
          cy={entry.centroid.y}
          ax={ax}
          ay={ay}
          color={entry.color}
        />,
      );

      const chipStyle: Record<string, unknown> = {
        position: "absolute",
        backgroundColor: entry.color,
        paddingHorizontal: 5,
        paddingVertical: 2,
        borderRadius: 4,
        zIndex: 20,
      };
      if (isTop) chipStyle.top = LABEL_MARGIN + vOff;
      else chipStyle.bottom = LABEL_MARGIN + vOff;
      if (isLeft) chipStyle.left = LABEL_MARGIN;
      else chipStyle.right = LABEL_MARGIN;

      elements.push(
        <View key={`chip-${entry.index}`} style={chipStyle as any}>
          <ThemedText style={{ color: "#fff", fontSize: 9, fontWeight: "700" }}>
            {entry.detection.label}{" "}
            {Math.round(entry.detection.confidence * 100)}%
          </ThemedText>
        </View>,
      );
    });
  });
  return <>{elements}</>;
}

// ─── Detection overlay ────────────────────────────────────────────────────────
function DetectionOverlay({
  entries,
  imageOffsetX,
  imageOffsetY,
  imageScale,
  stageWidth,
  containerHeight,
}: {
  entries: LabelEntry[];
  imageOffsetX: number;
  imageOffsetY: number;
  imageScale: number;
  stageWidth: number;
  containerHeight: number;
}) {
  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { height: containerHeight }]}
    >
      {entries.map((entry) => {
        if (entry.detection.polygon) {
          const [px1, py1, px2, py2, px3, py3, px4, py4] =
            entry.detection.polygon;
          const pts = [
            {
              x: imageOffsetX + px1 * imageScale,
              y: imageOffsetY + py1 * imageScale,
            },
            {
              x: imageOffsetX + px2 * imageScale,
              y: imageOffsetY + py2 * imageScale,
            },
            {
              x: imageOffsetX + px3 * imageScale,
              y: imageOffsetY + py3 * imageScale,
            },
            {
              x: imageOffsetX + px4 * imageScale,
              y: imageOffsetY + py4 * imageScale,
            },
          ];
          return pts.map((p, i) => {
            const q = pts[(i + 1) % 4];
            return (
              <ObbSide
                key={`s-${entry.index}-${i}`}
                x1={p.x}
                y1={p.y}
                x2={q.x}
                y2={q.y}
                color={entry.color}
              />
            );
          });
        }
        const [x1, y1, x2, y2] = entry.detection.box;
        return (
          <View
            key={`b-${entry.index}`}
            style={{
              position: "absolute",
              left: imageOffsetX + x1 * imageScale,
              top: imageOffsetY + y1 * imageScale,
              width: (x2 - x1) * imageScale,
              height: (y2 - y1) * imageScale,
              borderWidth: 2,
              borderColor: entry.color,
            }}
          />
        );
      })}
      <CornerLabels
        entries={entries}
        stageWidth={stageWidth}
        containerHeight={containerHeight}
      />
    </View>
  );
}

// ─── Main screen ──────────────────────────────────────────────────────────────
export default function DeteksiScreen() {
  const params = useLocalSearchParams<{ source?: string }>();

  const [image, setImage] = useState<PickedImage | null>(null);
  const [detection, setDetection] = useState<DetectionResponse | null>(null);
  const [stageWidth, setStageWidth] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isOpeningPicker, setIsOpeningPicker] = useState(false);
  const [zoomVisible, setZoomVisible] = useState(false);

  const isOpeningPickerRef = useRef(false);
  const isDetectingRef = useRef(false);
  const autoOpenTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ── Zoom / pan (supports 1-finger pan + 2-finger pinch zoom) ────────────────
  const scale = useRef(new Animated.Value(1)).current;
  const translateX = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(0)).current;
  const lastScale = useRef(1);
  const lastTx = useRef(0);
  const lastTy = useRef(0);
  const pinchStartDist = useRef<number | null>(null);
  const pinchStartScale = useRef(1);

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: () => {
        lastScale.current = (scale as any)._value ?? 1;
        lastTx.current = (translateX as any)._value ?? 0;
        lastTy.current = (translateY as any)._value ?? 0;
        pinchStartDist.current = null;
      },
      onPanResponderMove: (evt, gs) => {
        const touches = evt.nativeEvent.touches;
        if (touches.length >= 2) {
          const dx = touches[0].pageX - touches[1].pageX;
          const dy = touches[0].pageY - touches[1].pageY;
          const dist = Math.hypot(dx, dy);
          if (pinchStartDist.current === null) {
            pinchStartDist.current = dist;
            pinchStartScale.current = (scale as any)._value ?? 1;
          } else if (pinchStartDist.current > 0) {
            const next = Math.min(
              4,
              Math.max(1, pinchStartScale.current * (dist / pinchStartDist.current)),
            );
            scale.setValue(next);
          }
        } else if (gs.numberActiveTouches === 1) {
          pinchStartDist.current = null;
          translateX.setValue(lastTx.current + gs.dx);
          translateY.setValue(lastTy.current + gs.dy);
        }
      },
      onPanResponderRelease: () => {
        lastScale.current = (scale as any)._value ?? 1;
        lastTx.current = (translateX as any)._value ?? 0;
        lastTy.current = (translateY as any)._value ?? 0;
        pinchStartDist.current = null;
      },
    }),
  ).current;

  const adjustZoom = (delta: number) => {
    const current = (scale as any)._value ?? 1;
    const next = Math.min(4, Math.max(1, Number((current + delta).toFixed(2))));
    scale.setValue(next);
    lastScale.current = next;
    if (next === 1) {
      translateX.setValue(0);
      translateY.setValue(0);
      lastTx.current = 0;
      lastTy.current = 0;
    }
  };

  const resetZoom = () => {
    scale.setValue(1);
    translateX.setValue(0);
    translateY.setValue(0);
    lastScale.current = 1;
    lastTx.current = 0;
    lastTy.current = 0;
    pinchStartDist.current = null;
  };

  // ── Save annotated bounding-box image to gallery ────────────────────────────
  const handleSave = async () => {
    const targetUri = detection?.annotated_image_uri ?? image?.uri;
    if (!targetUri || isSaving) return;
    setIsSaving(true);
    try {
      await saveImageToGallery(targetUri);
    } finally {
      setIsSaving(false);
    }
  };

  // ── Image picker ────────────────────────────────────────────────────────────
  const openPicker = useCallback(async (source: "camera" | "gallery") => {
    if (isOpeningPickerRef.current) return;
    isOpeningPickerRef.current = true;
    setIsOpeningPicker(true);
    try {
      const permission =
        source === "camera"
          ? await ImagePicker.requestCameraPermissionsAsync()
          : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        Alert.alert(
          "Permission Required",
          source === "camera"
            ? "Camera access is required to take a photo."
            : "Gallery access is required to pick a photo.",
          [{ text: "OK" }],
        );
        return;
      }
      const result =
        source === "camera"
          ? await ImagePicker.launchCameraAsync({
              mediaTypes: ["images"],
              quality: 0.9,
              allowsEditing: false,
            })
          : await ImagePicker.launchImageLibraryAsync({
              mediaTypes: ["images"],
              quality: 0.9,
              allowsEditing: false,
            });
      if (!result.canceled && result.assets[0]) {
        const a = result.assets[0];
        setImage({
          uri: a.uri,
          width: a.width,
          height: a.height,
          fileName: a.fileName,
          mimeType: a.mimeType,
        });
        setDetection(null);
      }
    } catch {
      Alert.alert(
        "Cannot Open",
        source === "camera"
          ? "Could not open camera."
          : "Could not open gallery.",
      );
    } finally {
      isOpeningPickerRef.current = false;
      setIsOpeningPicker(false);
    }
  }, []);

  useEffect(() => {
    if (params.source !== "camera" && params.source !== "gallery") return;
    const source = params.source;
    autoOpenTimeout.current = setTimeout(() => {
      autoOpenTimeout.current = null;
      void openPicker(source);
    }, 500);
    return () => {
      if (autoOpenTimeout.current) {
        clearTimeout(autoOpenTimeout.current);
        autoOpenTimeout.current = null;
      }
    };
  }, [openPicker, params.source]);

  const handleOpenPicker = (source: "camera" | "gallery") => {
    if (autoOpenTimeout.current) {
      clearTimeout(autoOpenTimeout.current);
      autoOpenTimeout.current = null;
    }
    void openPicker(source);
  };

  // ── Detection ───────────────────────────────────────────────────────────────
  const handleDeteksi = async () => {
    if (!image || isDetectingRef.current) return;
    isDetectingRef.current = true;
    setIsLoading(true);
    setDetection(null);
    try {
      const result = await detectImage(image);
      setDetection(result);

      // Save complete classification, OBB coordinates, and annotated bounding-box image to History
      if (result.detections.length > 0) {
        const labels = [...new Set(result.detections.map((d) => d.label))];
        const topConf = Math.max(...result.detections.map((d) => d.confidence));
        await addHistoryEntry({
          modelId: result.model_id,
          labelSummary: labels.join(", "),
          detectionCount: result.detections.length,
          topConfidence: Math.round(topConf * 100),
          detections: result.detections.map((d) => ({
            class_id: d.class_id,
            label: d.label,
            confidence: Math.round(d.confidence * 100),
            box: d.box,
            polygon: d.polygon,
          })),
          imageWidth: result.image_width,
          imageHeight: result.image_height,
          imageUri: image.uri,
          annotatedImageUri: result.annotated_image_uri,
        });
      }
    } catch (error) {
      Alert.alert(
        "Detection Failed",
        error instanceof Error ? error.message : "An error occurred.",
      );
    } finally {
      isDetectingRef.current = false;
      setIsLoading(false);
    }
  };

  const handleReset = () => {
    setImage(null);
    setDetection(null);
  };

  // ── Scale / offset ──────────────────────────────────────────────────────────
  const imgW = detection?.image_width ?? image?.width ?? 1;
  const imgH = detection?.image_height ?? image?.height ?? 1;
  const imageScale =
    stageWidth > 0 ? Math.min(stageWidth / imgW, STAGE_HEIGHT / imgH) : 0;
  const renderedW = imgW * imageScale;
  const renderedH = imgH * imageScale;
  const imageOffsetX = (stageWidth - renderedW) / 2;
  const imageOffsetY = (STAGE_HEIGHT - renderedH) / 2;

  const labelEntries =
    detection && stageWidth > 0
      ? assignCorners(
          detection.detections,
          imageOffsetX,
          imageOffsetY,
          imageScale,
          stageWidth,
          STAGE_HEIGHT,
        )
      : [];

  const ms = detection
    ? Math.min(
        MODAL_SIZE / detection.image_width,
        MODAL_SIZE / detection.image_height,
      )
    : 0;
  const mox = detection ? (MODAL_SIZE - detection.image_width * ms) / 2 : 0;
  const moy = detection ? (MODAL_SIZE - detection.image_height * ms) / 2 : 0;
  const modalEntries =
    detection && ms > 0
      ? assignCorners(
          detection.detections,
          mox,
          moy,
          ms,
          MODAL_SIZE,
          MODAL_SIZE,
        )
      : [];

  return (
    <View style={styles.root}>
      <SafeAreaView style={styles.safeArea} edges={["top"]}>
        <View style={styles.header}>
          <View style={styles.headerLogo}>
            <View style={styles.logoIcon}>
              <ThemedText style={styles.logoEmoji}>⊡</ThemedText>
            </View>
            <View>
              <ThemedText style={styles.appName}>ChickQuality</ThemedText>
              <ThemedText style={styles.appSub}>START DETECTION</ThemedText>
            </View>
          </View>
        </View>
      </SafeAreaView>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <ThemedText style={styles.pageTitle}>Object Identification</ThemedText>
        <ThemedText style={styles.pageSubtitle}>
          Take a photo or pick an image from your gallery to start detecting
          objects.
        </ThemedText>

        {/* Preview */}
        <View style={styles.previewArea}>
          {image ? (
            <>
              <Pressable
                onPress={
                  detection
                    ? () => {
                        resetZoom();
                        setZoomVisible(true);
                      }
                    : undefined
                }
                style={{ width: "100%" }}
              >
                <View
                  style={styles.imageStage}
                  onLayout={(e) => setStageWidth(e.nativeEvent.layout.width)}
                >
                  <Image
                    source={{ uri: image.uri }}
                    style={styles.previewImage}
                    contentFit="contain"
                  />
                  {detection && (
                    <DetectionOverlay
                      entries={labelEntries}
                      imageOffsetX={imageOffsetX}
                      imageOffsetY={imageOffsetY}
                      imageScale={imageScale}
                      stageWidth={stageWidth}
                      containerHeight={STAGE_HEIGHT}
                    />
                  )}
                </View>
                {detection && (
                  <View style={styles.tapHint} pointerEvents="none">
                    <ThemedText style={styles.tapHintText}>
                      🔍 Tap to zoom
                    </ThemedText>
                  </View>
                )}
              </Pressable>
              <Pressable
                style={styles.resetBtn}
                onPress={handleReset}
                disabled={isLoading}
              >
                <ThemedText style={styles.resetBtnText}>
                  ✕ Change Image
                </ThemedText>
              </Pressable>
            </>
          ) : (
            <View style={styles.emptyPreview}>
              <View style={styles.scannerIcon}>
                <ThemedText style={styles.scannerCorner}>⌐</ThemedText>
                <View style={styles.scannerCircle} />
              </View>
              <ThemedText style={styles.emptyTitle}>
                No image selected
              </ThemedText>
              <ThemedText style={styles.emptySubtitle}>
                Pick a source below to get started
              </ThemedText>
            </View>
          )}
        </View>

        {/* Active model badge */}
        <View style={styles.modelBadgeCard}>
          <ThemedText style={styles.modelBadgeCaption}>Active Model</ThemedText>
          <View style={styles.modelBadgePill}>
            <ThemedText style={styles.modelBadgePillText}>
              {DEFAULT_MODEL_LABEL} (OBB
              {IS_ON_DEVICE_DETECTION_AVAILABLE ? " · Offline" : ""})
            </ThemedText>
          </View>
        </View>

        {/* Action buttons */}
        <View style={styles.actionRow}>
          <Pressable
            style={({ pressed }) => [
              styles.actionCard,
              pressed && styles.pressed,
            ]}
            onPress={() => handleOpenPicker("camera")}
            disabled={isOpeningPicker || isLoading}
          >
            <ThemedText style={styles.actionIcon}>📷</ThemedText>
            <ThemedText style={styles.actionLabel}>Camera</ThemedText>
            <ThemedText style={styles.actionSub}>Take photo</ThemedText>
          </Pressable>
          <Pressable
            style={({ pressed }) => [
              styles.actionCard,
              pressed && styles.pressed,
            ]}
            onPress={() => handleOpenPicker("gallery")}
            disabled={isOpeningPicker || isLoading}
          >
            <ThemedText style={styles.actionIcon}>🖼️</ThemedText>
            <ThemedText style={styles.actionLabel}>Gallery</ThemedText>
            <ThemedText style={styles.actionSub}>Pick file</ThemedText>
          </Pressable>
        </View>

        {image && (
          <Pressable
            style={({ pressed }) => [
              styles.deteksiBtn,
              pressed && styles.pressed,
            ]}
            onPress={handleDeteksi}
            disabled={isLoading}
          >
            {isLoading ? (
              <ActivityIndicator color={COLORS.background} />
            ) : (
              <ThemedText style={styles.deteksiBtnText}>
                🔍 Start Detection
              </ThemedText>
            )}
          </Pressable>
        )}

        {detection && (
          <View style={styles.detectionResult}>
            <ThemedText style={styles.detectionResultTitle}>
              {detection.detections.length
                ? `${detection.detections.length} object(s) detected · ${formatModelLabel(detection.model_id)}`
                : "No objects detected"}
            </ThemedText>
            {detection.detections.map((item, i) => (
              <View
                key={`${item.class_id}-${i}`}
                style={styles.detectionResultRow}
              >
                <View
                  style={[
                    styles.detectionDot,
                    { backgroundColor: classColor(item.label) },
                  ]}
                />
                <ThemedText style={styles.detectionResultItem}>
                  {item.label} — {Math.round(item.confidence * 100)}%
                </ThemedText>
              </View>
            ))}

            <View style={styles.resultActionRow}>
              <Pressable
                style={({ pressed }) => [
                  styles.downloadBtn,
                  pressed && styles.pressed,
                ]}
                onPress={handleSave}
                disabled={isSaving}
              >
                {isSaving ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <ThemedText style={styles.downloadBtnText}>
                    💾 Download Bounding Box
                  </ThemedText>
                )}
              </Pressable>
              <Pressable
                style={({ pressed }) => [
                  styles.zoomBtn,
                  pressed && styles.pressed,
                ]}
                onPress={() => {
                  resetZoom();
                  setZoomVisible(true);
                }}
              >
                <ThemedText style={styles.zoomBtnText}>🔍 Zoom</ThemedText>
              </Pressable>
            </View>
          </View>
        )}

        {/* Class legend */}
        <View style={styles.tipsCard}>
          <View style={styles.tipsIconWrap}>
            <ThemedText style={styles.tipsIcon}>⊡</ThemedText>
          </View>
          <View style={styles.tipsContent}>
            <ThemedText style={styles.tipsTitle}>CLASS LEGEND</ThemedText>
            {CLASS_LEGEND.map(({ key, desc }) => (
              <View key={key} style={styles.legendRow}>
                <View
                  style={[
                    styles.legendDot,
                    { backgroundColor: classColor(key) },
                  ]}
                />
                <ThemedText style={styles.legendText}>{desc}</ThemedText>
              </View>
            ))}
          </View>
        </View>

        <View style={styles.tipsCard}>
          <View style={styles.tipsIconWrap}>
            <ThemedText style={styles.tipsIcon}>ℹ</ThemedText>
          </View>
          <View style={styles.tipsContent}>
            <ThemedText style={styles.tipsTitle}>
              TIPS FOR ACCURATE DETECTION
            </ThemedText>
            <ThemedText style={styles.tipsSub}>
              Make sure the object is centered in the frame, well-lit, and not
              blurry for best results.
            </ThemedText>
          </View>
        </View>

        <View style={{ height: BottomTabInset + Spacing.four }} />
      </ScrollView>

      {/* Zoom Modal */}
      <Modal
        visible={zoomVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setZoomVisible(false)}
      >
        <View style={styles.modalBg}>
          <View style={styles.modalToolbar}>
            <Pressable
              style={styles.modalBtn}
              onPress={() => setZoomVisible(false)}
            >
              <ThemedText style={styles.modalBtnText}>✕ Close</ThemedText>
            </Pressable>
            <ThemedText style={styles.modalTitle}>Detection Result</ThemedText>
            <Pressable
              style={[styles.modalBtn, styles.modalBtnSave]}
              onPress={handleSave}
              disabled={isSaving}
            >
              <ThemedText style={[styles.modalBtnText, { color: "#fff" }]}>
                {isSaving ? "Saving…" : "💾 Save"}
              </ThemedText>
            </Pressable>
          </View>

          <View style={styles.modalContent} {...panResponder.panHandlers}>
            <Animated.View
              style={{ transform: [{ translateX }, { translateY }, { scale }] }}
            >
              <View style={{ width: MODAL_SIZE, height: MODAL_SIZE }}>
                {image && (
                  <Image
                    source={{ uri: image.uri }}
                    style={{ width: MODAL_SIZE, height: MODAL_SIZE }}
                    contentFit="contain"
                  />
                )}
                {detection && (
                  <DetectionOverlay
                    entries={modalEntries}
                    imageOffsetX={mox}
                    imageOffsetY={moy}
                    imageScale={ms}
                    stageWidth={MODAL_SIZE}
                    containerHeight={MODAL_SIZE}
                  />
                )}
              </View>
            </Animated.View>
          </View>

          <View style={styles.zoomControls}>
            <Pressable
              style={styles.zoomCtrlBtn}
              onPress={() => adjustZoom(-0.5)}
            >
              <ThemedText style={styles.zoomCtrlText}>－</ThemedText>
            </Pressable>
            <Pressable style={styles.zoomCtrlBtn} onPress={resetZoom}>
              <ThemedText style={styles.zoomCtrlText}>Reset</ThemedText>
            </Pressable>
            <Pressable
              style={styles.zoomCtrlBtn}
              onPress={() => adjustZoom(0.5)}
            >
              <ThemedText style={styles.zoomCtrlText}>＋</ThemedText>
            </Pressable>
          </View>

          <ThemedText style={styles.modalHint}>
            Drag to pan • Pinch or tap ＋/－ to zoom
          </ThemedText>
        </View>
      </Modal>
    </View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────
const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  safeArea: { backgroundColor: COLORS.background },
  header: {
    paddingHorizontal: Spacing.six,
    paddingVertical: Spacing.four,
    flexDirection: "row",
    alignItems: "center",
  },
  headerLogo: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three,
  },
  logoIcon: {
    width: 40,
    height: 40,
    borderRadius: Radius.md,
    backgroundColor: COLORS.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  logoEmoji: { fontSize: 20, color: COLORS.background, fontWeight: "700" },
  appName: { fontSize: 16, fontWeight: "700", color: COLORS.text },
  appSub: { fontSize: 10, color: COLORS.textSecondary, letterSpacing: 1.5 },
  scroll: { flex: 1 },
  scrollContent: {
    paddingHorizontal: Spacing.six,
    gap: Spacing.five,
    paddingTop: Spacing.three,
  },
  pageTitle: { fontSize: 26, fontWeight: "800", color: COLORS.text },
  pageSubtitle: {
    fontSize: 14,
    color: COLORS.textSecondary,
    lineHeight: 20,
    marginTop: -Spacing.three,
  },
  previewArea: {
    backgroundColor: COLORS.backgroundCard,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderStyle: "dashed",
    overflow: "hidden",
    minHeight: 260,
    alignItems: "center",
    justifyContent: "center",
  },
  previewImage: { width: "100%", height: STAGE_HEIGHT },
  imageStage: { width: "100%", height: STAGE_HEIGHT },
  tapHint: {
    position: "absolute",
    bottom: 40,
    alignSelf: "center",
    backgroundColor: "rgba(0,0,0,0.45)",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.full,
  },
  tapHintText: { color: "#fff", fontSize: 11 },
  resetBtn: {
    position: "absolute",
    bottom: Spacing.three,
    right: Spacing.three,
    backgroundColor: "rgba(15,35,23,0.42)",
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: Radius.full,
  },
  resetBtnText: { fontSize: 12, color: COLORS.text, fontWeight: "600" },
  emptyPreview: {
    alignItems: "center",
    gap: Spacing.three,
    padding: Spacing.seven,
  },
  scannerIcon: {
    width: 80,
    height: 80,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  scannerCorner: {
    fontSize: 60,
    color: COLORS.textSecondary,
    position: "absolute",
  },
  scannerCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: COLORS.textSecondary,
  },
  emptyTitle: { fontSize: 18, fontWeight: "700", color: COLORS.text },
  emptySubtitle: {
    fontSize: 13,
    color: COLORS.textSecondary,
    textAlign: "center",
  },
  modelBadgeCard: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.three,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.backgroundCard,
  },
  modelBadgeCaption: {
    fontSize: 13,
    fontWeight: "600",
    color: COLORS.textSecondary,
  },
  modelBadgePill: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
    borderRadius: Radius.full,
    backgroundColor: COLORS.accentBg,
    borderWidth: 1,
    borderColor: COLORS.accent,
  },
  modelBadgePillText: {
    fontSize: 12,
    fontWeight: "700",
    color: COLORS.accentDark,
  },
  actionRow: { flexDirection: "row", gap: Spacing.three },
  actionCard: {
    flex: 1,
    backgroundColor: COLORS.backgroundCard,
    borderRadius: Radius.lg,
    padding: Spacing.six,
    alignItems: "center",
    gap: Spacing.two,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  actionIcon: { fontSize: 28 },
  actionLabel: { fontSize: 15, fontWeight: "700", color: COLORS.text },
  actionSub: { fontSize: 12, color: COLORS.textSecondary },
  deteksiBtn: {
    backgroundColor: COLORS.accent,
    borderRadius: Radius.xl,
    paddingVertical: Spacing.five,
    alignItems: "center",
    justifyContent: "center",
  },
  deteksiBtnText: { fontSize: 16, fontWeight: "700", color: COLORS.background },
  detectionResult: {
    gap: Spacing.two,
    padding: Spacing.four,
    borderRadius: Radius.lg,
    backgroundColor: COLORS.backgroundCard,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  detectionResultTitle: { fontSize: 14, fontWeight: "700", color: COLORS.text },
  detectionResultRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
  },
  detectionDot: { width: 8, height: 8, borderRadius: 4 },
  detectionResultItem: { fontSize: 13, color: COLORS.textSecondary },
  resultActionRow: {
    flexDirection: "row",
    gap: Spacing.two,
    marginTop: Spacing.two,
  },
  downloadBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: Radius.md,
    backgroundColor: COLORS.accent,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: Spacing.three,
  },
  downloadBtnText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "700",
  },
  zoomBtn: {
    minHeight: 44,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: COLORS.accent,
    backgroundColor: COLORS.accentBg,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: Spacing.four,
  },
  zoomBtnText: {
    color: COLORS.accentDark,
    fontSize: 13,
    fontWeight: "700",
  },
  zoomControls: {
    flexDirection: "row",
    gap: Spacing.three,
    paddingBottom: Spacing.two,
  },
  zoomCtrlBtn: {
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.two,
    borderRadius: Radius.full,
    backgroundColor: "rgba(255,255,255,0.14)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.28)",
  },
  zoomCtrlText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "700",
  },
  tipsCard: {
    backgroundColor: COLORS.backgroundCard,
    borderRadius: Radius.lg,
    padding: Spacing.four,
    flexDirection: "row",
    gap: Spacing.three,
    alignItems: "flex-start",
    borderWidth: 1,
    borderColor: COLORS.accent,
    borderLeftWidth: 3,
  },
  tipsIconWrap: {
    width: 32,
    height: 32,
    borderRadius: Radius.full,
    backgroundColor: COLORS.accentBg,
    alignItems: "center",
    justifyContent: "center",
  },
  tipsIcon: { fontSize: 14, color: COLORS.accent, fontWeight: "700" },
  tipsContent: { flex: 1, gap: Spacing.two },
  tipsTitle: {
    fontSize: 11,
    fontWeight: "700",
    color: COLORS.accent,
    letterSpacing: 0.5,
  },
  tipsSub: { fontSize: 13, color: COLORS.textSecondary, lineHeight: 18 },
  legendRow: { flexDirection: "row", alignItems: "center", gap: Spacing.two },
  legendDot: { width: 10, height: 10, borderRadius: 5 },
  legendText: { fontSize: 12, color: COLORS.textSecondary, flex: 1 },
  pressed: { opacity: 0.75 },
  modalBg: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.92)",
    alignItems: "center",
    justifyContent: "center",
  },
  modalToolbar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    width: "100%",
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.six,
    paddingBottom: Spacing.three,
  },
  modalTitle: { color: "#fff", fontWeight: "700", fontSize: 15 },
  modalBtn: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.3)",
  },
  modalBtnSave: { backgroundColor: COLORS.accent, borderColor: COLORS.accent },
  modalBtnText: { color: "#fff", fontSize: 13, fontWeight: "600" },
  modalContent: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    width: "100%",
  },
  modalHint: {
    color: "rgba(255,255,255,0.4)",
    fontSize: 11,
    paddingBottom: Spacing.six,
  },
});
