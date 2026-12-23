import { Image } from "expo-image";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  Dimensions,
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { ThemedText } from "@/components/themed-text";
import { classColor } from "@/constants/classes";
import { Colors, Radius, Spacing } from "@/constants/theme";
import { formatModelLabel } from "@/services/detection-api";
import {
  clearHistory,
  loadHistory,
  relativeTime,
  removeHistoryEntry,
  type HistoryEntry,
} from "@/services/history-store";
import { saveImageToGallery } from "@/services/save-image";

const COLORS = Colors.light;
const PREVIEW_SIZE = Math.min(Dimensions.get("window").width - 48, 360);

function formatFullTimestamp(iso: string): string {
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso;
  }
}

export default function RiwayatScreen() {
  const params = useLocalSearchParams<{ entryId?: string }>();
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedEntry, setSelectedEntry] = useState<HistoryEntry | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);

  // Zoom / pan for detail preview
  const scale = useRef(new Animated.Value(1)).current;
  const translateX = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(0)).current;
  const lastTx = useRef(0);
  const lastTy = useRef(0);
  const pinchStartDist = useRef<number | null>(null);
  const pinchStartScale = useRef(1);

  const resetZoom = useCallback(() => {
    scale.setValue(1);
    translateX.setValue(0);
    translateY.setValue(0);
    lastTx.current = 0;
    lastTy.current = 0;
    pinchStartDist.current = null;
  }, [scale, translateX, translateY]);

  const adjustZoom = (delta: number) => {
    const current = (scale as any)._value ?? 1;
    const next = Math.min(4, Math.max(1, Number((current + delta).toFixed(2))));
    scale.setValue(next);
    if (next === 1) {
      translateX.setValue(0);
      translateY.setValue(0);
      lastTx.current = 0;
      lastTy.current = 0;
    }
  };

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: () => {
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
        lastTx.current = (translateX as any)._value ?? 0;
        lastTy.current = (translateY as any)._value ?? 0;
        pinchStartDist.current = null;
      },
    }),
  ).current;

  // Reload every time the screen becomes visible
  useFocusEffect(
    useCallback(() => {
      let active = true;
      loadHistory().then((data) => {
        if (active) {
          setHistory(data);
          setLoading(false);
        }
      });
      return () => {
        active = false;
      };
    }, []),
  );

  // Auto-open entry detail if navigated from Home with ?entryId=...
  useEffect(() => {
    if (!params.entryId || history.length === 0) return;
    const match = history.find((item) => item.id === params.entryId);
    if (match) {
      resetZoom();
      setSelectedEntry(match);
    }
  }, [params.entryId, history, resetZoom]);

  const handleClear = () => {
    Alert.alert(
      "Clear History",
      "Are you sure you want to delete all detection history?",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Clear",
          style: "destructive",
          onPress: async () => {
            await clearHistory();
            setHistory([]);
            setSelectedEntry(null);
          },
        },
      ],
    );
  };

  const handleDeleteOne = (entry: HistoryEntry) => {
    Alert.alert(
      "Delete Entry",
      "Remove this detection record from history?",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            const updated = await removeHistoryEntry(entry.id);
            setHistory(updated);
            if (selectedEntry?.id === entry.id) {
              setSelectedEntry(null);
            }
          },
        },
      ],
    );
  };

  const handleDownload = async (entry: HistoryEntry) => {
    const uri = entry.annotatedImageUri ?? entry.imageUri;
    if (!uri) {
      Alert.alert("Image Unavailable", "No saved image found for this record.");
      return;
    }
    if (savingId) return;
    setSavingId(entry.id);
    try {
      await saveImageToGallery(uri);
    } finally {
      setSavingId(null);
    }
  };

  const openDetail = (entry: HistoryEntry) => {
    resetZoom();
    setSelectedEntry(entry);
  };

  const detailImageUri =
    selectedEntry?.annotatedImageUri ?? selectedEntry?.imageUri;

  return (
    <View style={styles.root}>
      <SafeAreaView style={styles.safeArea} edges={["top"]}>
        <View style={styles.header}>
          <View style={styles.logoIcon}>
            <ThemedText style={styles.logoMark}>⊡</ThemedText>
          </View>
          <View style={{ flex: 1 }}>
            <ThemedText style={styles.appName}>ChickQuality</ThemedText>
            <ThemedText style={styles.appSub}>DETECTION HISTORY</ThemedText>
          </View>
          {history.length > 0 && (
            <Pressable onPress={handleClear} style={styles.clearBtn}>
              <ThemedText style={styles.clearBtnText}>Clear</ThemedText>
            </Pressable>
          )}
        </View>
      </SafeAreaView>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.heading}>
          <ThemedText style={styles.title}>History</ThemedText>
          <ThemedText style={styles.subtitle}>
            {history.length > 0
              ? `Last ${history.length} detection${history.length > 1 ? "s" : ""} · tap a card to inspect bounding boxes or download`
              : "Your detection results will appear here."}
          </ThemedText>
        </View>

        {loading ? (
          <View style={styles.emptyState}>
            <ThemedText style={styles.emptyIcon}>⏳</ThemedText>
            <ThemedText style={styles.emptyText}>Loading…</ThemedText>
          </View>
        ) : history.length === 0 ? (
          <View style={styles.emptyState}>
            <ThemedText style={styles.emptyIcon}>🔍</ThemedText>
            <ThemedText style={styles.emptyText}>No detections yet</ThemedText>
            <ThemedText style={styles.emptySubText}>
              Run a detection and the annotated bounding-box result will be
              saved here automatically.
            </ThemedText>
          </View>
        ) : (
          <View style={styles.list}>
            {history.map((item, index) => {
              const thumbUri = item.annotatedImageUri ?? item.imageUri;
              const isSavingThis = savingId === item.id;
              return (
                <Pressable
                  key={item.id}
                  onPress={() => openDetail(item)}
                  style={({ pressed }) => [
                    styles.historyCard,
                    pressed && styles.pressed,
                  ]}
                >
                  {/* Thumbnail with OBB bounding box */}
                  <View style={styles.thumbWrap}>
                    {thumbUri ? (
                      <Image
                        source={{ uri: thumbUri }}
                        style={styles.thumbnail}
                        contentFit="cover"
                      />
                    ) : (
                      <View style={styles.thumbFallback}>
                        <ThemedText style={styles.indexText}>
                          {String(index + 1).padStart(2, "0")}
                        </ThemedText>
                      </View>
                    )}
                    {item.annotatedImageUri && (
                      <View style={styles.obbBadge}>
                        <ThemedText style={styles.obbBadgeText}>OBB</ThemedText>
                      </View>
                    )}
                  </View>

                  {/* Main content */}
                  <View style={styles.details}>
                    <View style={styles.labelRow}>
                      {item.labelSummary.split(", ").map((lbl) => (
                        <View key={lbl} style={styles.labelChip}>
                          <View
                            style={[
                              styles.labelDot,
                              { backgroundColor: classColor(lbl) },
                            ]}
                          />
                          <ThemedText style={styles.labelChipText}>
                            {lbl}
                          </ThemedText>
                        </View>
                      ))}
                    </View>

                    <View style={styles.metaRow}>
                      <View style={styles.confidencePill}>
                        <ThemedText style={styles.confidenceText}>
                          Top {item.topConfidence}%
                        </ThemedText>
                      </View>
                      <ThemedText style={styles.metaDot}> · </ThemedText>
                      <ThemedText style={styles.metaText}>
                        {item.detectionCount} object
                        {item.detectionCount > 1 ? "s" : ""}
                      </ThemedText>
                      <ThemedText style={styles.metaDot}> · </ThemedText>
                      <ThemedText style={styles.metaText}>
                        {formatModelLabel(item.modelId)}
                      </ThemedText>
                    </View>

                    <View style={styles.cardFooter}>
                      <ThemedText style={styles.timeText}>
                        {relativeTime(item.createdAt)}
                      </ThemedText>
                      <ThemedText style={styles.viewHint}>
                        View detail ›
                      </ThemedText>
                    </View>
                  </View>

                  {/* Quick Download button */}
                  {thumbUri && (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Download detection image"
                      onPress={(e) => {
                        e.stopPropagation();
                        void handleDownload(item);
                      }}
                      disabled={Boolean(savingId)}
                      style={({ pressed }) => [
                        styles.cardDownloadBtn,
                        pressed && styles.pressed,
                      ]}
                    >
                      {isSavingThis ? (
                        <ActivityIndicator size="small" color={COLORS.accent} />
                      ) : (
                        <ThemedText style={styles.cardDownloadIcon}>
                          💾
                        </ThemedText>
                      )}
                    </Pressable>
                  )}
                </Pressable>
              );
            })}
          </View>
        )}

        <Pressable
          accessibilityRole="button"
          onPress={() => router.push("/deteksi")}
          style={({ pressed }) => [
            styles.actionButton,
            pressed && styles.pressed,
          ]}
        >
          <ThemedText style={styles.actionIcon}>＋</ThemedText>
          <ThemedText style={styles.actionLabel}>
            Start new detection
          </ThemedText>
        </Pressable>
      </ScrollView>

      {/* History Detail & Download Modal */}
      <Modal
        visible={Boolean(selectedEntry)}
        transparent
        animationType="fade"
        onRequestClose={() => setSelectedEntry(null)}
      >
        {selectedEntry && (
          <View style={styles.modalBg}>
            <SafeAreaView style={styles.modalSafe} edges={["top", "bottom"]}>
              <View style={styles.modalToolbar}>
                <Pressable
                  style={styles.modalBtn}
                  onPress={() => setSelectedEntry(null)}
                >
                  <ThemedText style={styles.modalBtnText}>✕ Close</ThemedText>
                </Pressable>
                <ThemedText style={styles.modalTitle}>
                  Detection Detail
                </ThemedText>
                <Pressable
                  style={[styles.modalBtn, styles.modalBtnSave]}
                  onPress={() => handleDownload(selectedEntry)}
                  disabled={savingId === selectedEntry.id}
                >
                  <ThemedText style={[styles.modalBtnText, { color: "#fff" }]}>
                    {savingId === selectedEntry.id ? "Saving…" : "💾 Save"}
                  </ThemedText>
                </Pressable>
              </View>

              <ScrollView
                style={styles.modalScroll}
                contentContainerStyle={styles.modalScrollContent}
                showsVerticalScrollIndicator={false}
              >
                {/* Annotated bounding-box image with zoom/pan */}
                <View style={styles.modalImageBox} {...panResponder.panHandlers}>
                  {detailImageUri ? (
                    <Animated.View
                      style={{
                        transform: [{ translateX }, { translateY }, { scale }],
                      }}
                    >
                      <Image
                        source={{ uri: detailImageUri }}
                        style={{ width: PREVIEW_SIZE, height: PREVIEW_SIZE }}
                        contentFit="contain"
                      />
                    </Animated.View>
                  ) : (
                    <View style={styles.modalNoImage}>
                      <ThemedText style={styles.modalNoImageText}>
                        Image no longer available
                      </ThemedText>
                    </View>
                  )}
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

                {/* Classification & Bounding Box Details */}
                <View style={styles.detailCard}>
                  <View style={styles.detailHeaderRow}>
                    <ThemedText style={styles.detailCardTitle}>
                      {selectedEntry.detectionCount} Object
                      {selectedEntry.detectionCount > 1 ? "s" : ""} Detected
                    </ThemedText>
                    <View style={styles.detailModelBadge}>
                      <ThemedText style={styles.detailModelBadgeText}>
                        {formatModelLabel(selectedEntry.modelId)}
                      </ThemedText>
                    </View>
                  </View>

                  <ThemedText style={styles.detailTimestamp}>
                    {formatFullTimestamp(selectedEntry.createdAt)}
                    {selectedEntry.imageWidth && selectedEntry.imageHeight
                      ? ` · ${selectedEntry.imageWidth}×${selectedEntry.imageHeight}px`
                      : ""}
                  </ThemedText>

                  <View style={styles.detailList}>
                    {selectedEntry.detections.map((det, idx) => (
                      <View
                        key={`${det.label}-${idx}`}
                        style={styles.detailRow}
                      >
                        <View
                          style={[
                            styles.detailDot,
                            { backgroundColor: classColor(det.label) },
                          ]}
                        />
                        <View style={{ flex: 1 }}>
                          <ThemedText style={styles.detailLabel}>
                            {det.label}
                          </ThemedText>
                          {det.box && (
                            <ThemedText style={styles.detailCoords}>
                              OBB box: [{det.box.map((v) => Math.round(v)).join(", ")}]
                            </ThemedText>
                          )}
                        </View>
                        <View style={styles.confidencePill}>
                          <ThemedText style={styles.confidenceText}>
                            {det.confidence}%
                          </ThemedText>
                        </View>
                      </View>
                    ))}
                  </View>

                  <View style={styles.detailActions}>
                    <Pressable
                      style={({ pressed }) => [
                        styles.detailDownloadBtn,
                        pressed && styles.pressed,
                      ]}
                      onPress={() => handleDownload(selectedEntry)}
                      disabled={savingId === selectedEntry.id}
                    >
                      <ThemedText style={styles.detailDownloadBtnText}>
                        {savingId === selectedEntry.id
                          ? "Saving to Gallery…"
                          : "💾 Download to Gallery"}
                      </ThemedText>
                    </Pressable>
                    <Pressable
                      style={({ pressed }) => [
                        styles.detailDeleteBtn,
                        pressed && styles.pressed,
                      ]}
                      onPress={() => handleDeleteOne(selectedEntry)}
                    >
                      <ThemedText style={styles.detailDeleteBtnText}>
                        🗑️ Delete
                      </ThemedText>
                    </Pressable>
                  </View>
                </View>
              </ScrollView>
            </SafeAreaView>
          </View>
        )}
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  safeArea: { backgroundColor: COLORS.background },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three,
    paddingHorizontal: Spacing.six,
    paddingVertical: Spacing.four,
  },
  logoIcon: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: Radius.md,
    backgroundColor: COLORS.accent,
  },
  logoMark: { color: "#FFFFFF", fontSize: 20, fontWeight: "700" },
  appName: { color: COLORS.text, fontSize: 16, fontWeight: "700" },
  appSub: { color: COLORS.textSecondary, fontSize: 10, letterSpacing: 1.5 },
  clearBtn: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: COLORS.danger,
  },
  clearBtnText: { fontSize: 12, fontWeight: "700", color: COLORS.danger },
  scroll: { flex: 1 },
  content: {
    gap: Spacing.five,
    paddingHorizontal: Spacing.five,
    paddingTop: Spacing.three,
    paddingBottom: Spacing.five,
  },
  heading: { gap: Spacing.one },
  title: { color: COLORS.text, fontSize: 26, fontWeight: "800" },
  subtitle: { color: COLORS.textSecondary, fontSize: 14, lineHeight: 20 },
  emptyState: {
    alignItems: "center",
    gap: Spacing.three,
    paddingVertical: Spacing.eight,
  },
  emptyIcon: { fontSize: 48 },
  emptyText: { fontSize: 18, fontWeight: "700", color: COLORS.text },
  emptySubText: {
    fontSize: 13,
    color: COLORS.textSecondary,
    textAlign: "center",
    lineHeight: 20,
  },
  list: { gap: Spacing.three },
  historyCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three,
    padding: Spacing.three,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.backgroundCard,
  },
  thumbWrap: {
    position: "relative",
    width: 68,
    height: 68,
    borderRadius: Radius.md,
    overflow: "hidden",
    backgroundColor: COLORS.accentBg,
  },
  thumbnail: {
    width: 68,
    height: 68,
  },
  thumbFallback: {
    width: 68,
    height: 68,
    alignItems: "center",
    justifyContent: "center",
  },
  obbBadge: {
    position: "absolute",
    bottom: 4,
    right: 4,
    backgroundColor: "rgba(15,35,23,0.78)",
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
  },
  obbBadgeText: {
    color: "#FFFFFF",
    fontSize: 8,
    fontWeight: "800",
    letterSpacing: 0.5,
  },
  indexText: { fontSize: 12, fontWeight: "800", color: COLORS.accent },
  details: { flex: 1, gap: 6 },
  labelRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  labelChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: Radius.full,
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  labelDot: { width: 8, height: 8, borderRadius: 4 },
  labelChipText: { fontSize: 11, fontWeight: "700", color: COLORS.text },
  metaRow: { flexDirection: "row", alignItems: "center", flexWrap: "wrap" },
  confidencePill: {
    paddingHorizontal: Spacing.two,
    paddingVertical: 2,
    borderRadius: Radius.full,
    backgroundColor: COLORS.accentBg,
  },
  confidenceText: { color: COLORS.accentDark, fontSize: 11, fontWeight: "700" },
  metaDot: { color: COLORS.textSecondary, fontSize: 12 },
  metaText: { fontSize: 12, color: COLORS.textSecondary },
  cardFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  timeText: { fontSize: 11, color: COLORS.textSecondary },
  viewHint: { fontSize: 11, fontWeight: "700", color: COLORS.accent },
  cardDownloadBtn: {
    width: 40,
    height: 40,
    borderRadius: Radius.md,
    backgroundColor: COLORS.accentBg,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: "center",
    justifyContent: "center",
  },
  cardDownloadIcon: { fontSize: 18 },
  actionButton: {
    minHeight: 54,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.two,
    borderRadius: Radius.lg,
    backgroundColor: COLORS.accent,
  },
  actionIcon: { color: "#FFFFFF", fontSize: 20, fontWeight: "700" },
  actionLabel: { color: "#FFFFFF", fontSize: 15, fontWeight: "700" },
  pressed: { opacity: 0.75 },

  // Detail Modal
  modalBg: {
    flex: 1,
    backgroundColor: "rgba(10,18,13,0.95)",
  },
  modalSafe: { flex: 1 },
  modalToolbar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.three,
  },
  modalTitle: { color: "#FFFFFF", fontWeight: "700", fontSize: 15 },
  modalBtn: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.3)",
  },
  modalBtnSave: { backgroundColor: COLORS.accent, borderColor: COLORS.accent },
  modalBtnText: { color: "#FFFFFF", fontSize: 13, fontWeight: "600" },
  modalScroll: { flex: 1 },
  modalScrollContent: {
    paddingHorizontal: Spacing.four,
    paddingBottom: Spacing.six,
    alignItems: "center",
    gap: Spacing.three,
  },
  modalImageBox: {
    width: PREVIEW_SIZE,
    height: PREVIEW_SIZE,
    borderRadius: Radius.lg,
    overflow: "hidden",
    backgroundColor: "#000000",
    alignItems: "center",
    justifyContent: "center",
  },
  modalNoImage: {
    alignItems: "center",
    justifyContent: "center",
    padding: Spacing.six,
  },
  modalNoImageText: { color: "rgba(255,255,255,0.6)", fontSize: 13 },
  zoomControls: {
    flexDirection: "row",
    gap: Spacing.three,
  },
  zoomCtrlBtn: {
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.two,
    borderRadius: Radius.full,
    backgroundColor: "rgba(255,255,255,0.14)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.28)",
  },
  zoomCtrlText: { color: "#FFFFFF", fontSize: 13, fontWeight: "700" },
  detailCard: {
    width: "100%",
    backgroundColor: COLORS.backgroundCard,
    borderRadius: Radius.xl,
    padding: Spacing.four,
    gap: Spacing.three,
  },
  detailHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  detailCardTitle: {
    fontSize: 16,
    fontWeight: "800",
    color: COLORS.text,
  },
  detailModelBadge: {
    paddingHorizontal: Spacing.three,
    paddingVertical: 3,
    borderRadius: Radius.full,
    backgroundColor: COLORS.accentBg,
    borderWidth: 1,
    borderColor: COLORS.accent,
  },
  detailModelBadgeText: {
    fontSize: 11,
    fontWeight: "700",
    color: COLORS.accentDark,
  },
  detailTimestamp: {
    fontSize: 12,
    color: COLORS.textSecondary,
    marginTop: -Spacing.two,
  },
  detailList: { gap: Spacing.two },
  detailRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three,
    paddingVertical: Spacing.two,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.border,
  },
  detailDot: { width: 10, height: 10, borderRadius: 5 },
  detailLabel: { fontSize: 14, fontWeight: "700", color: COLORS.text },
  detailCoords: { fontSize: 11, color: COLORS.textSecondary },
  detailActions: {
    flexDirection: "row",
    gap: Spacing.two,
    marginTop: Spacing.one,
  },
  detailDownloadBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: Radius.md,
    backgroundColor: COLORS.accent,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: Spacing.three,
  },
  detailDownloadBtnText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "700",
  },
  detailDeleteBtn: {
    minHeight: 46,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: COLORS.danger,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: Spacing.four,
  },
  detailDeleteBtnText: {
    color: COLORS.danger,
    fontSize: 13,
    fontWeight: "700",
  },
});
