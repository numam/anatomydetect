import { Image } from "expo-image";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { ThemedText } from "@/components/themed-text";
import { classColor } from "@/constants/classes";
import { BottomTabInset, Colors, Radius, Spacing } from "@/constants/theme";
import {
  loadHistory,
  relativeTime,
  type HistoryEntry,
} from "@/services/history-store";

const COLORS = Colors.light;

export default function BerandaScreen() {
  const [recentHistory, setRecentHistory] = useState<HistoryEntry[]>([]);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      loadHistory().then((data) => {
        if (active) setRecentHistory(data.slice(0, 3));
      });
      return () => {
        active = false;
      };
    }, []),
  );

  return (
    <View style={styles.root}>
      <SafeAreaView style={styles.safeArea} edges={["top"]}>
        {/* Header */}
        <View style={styles.header}>
          <View style={styles.headerLogo}>
            <View style={styles.logoIcon}>
              <ThemedText style={styles.logoEmoji}>⊡</ThemedText>
            </View>
            <View>
              <ThemedText style={styles.appName}>ChickQuality</ThemedText>
              <ThemedText style={styles.appSub}>HOME</ThemedText>
            </View>
          </View>
        </View>
      </SafeAreaView>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Hero Card */}
        <View style={styles.heroCard}>
          <View style={styles.heroBadge}>
            <ThemedText style={styles.heroBadgeText}>
              New: AI Detection v2.0
            </ThemedText>
          </View>
          <ThemedText style={styles.heroTitle}>
            Identify Chicken Quality Fast and Accurately
          </ThemedText>
          <ThemedText style={styles.heroSubtitle}>
            Use your phone camera to instantly identify DOC quality.
          </ThemedText>
          <View style={styles.heroImageWrapper}>
            <Image
              source={require("@/assets/images/icon.png")}
              style={styles.heroImage}
              contentFit="cover"
            />
          </View>
        </View>

        {/* Mulai Deteksi */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <ThemedText style={styles.sectionIcon}>⚡</ThemedText>
            <ThemedText style={styles.sectionTitle}>Start Detection</ThemedText>
          </View>

          <View style={styles.actionRow}>
            <Pressable
              style={({ pressed }) => [
                styles.actionCard,
                pressed && styles.pressed,
              ]}
              onPress={() =>
                router.push({
                  pathname: "/deteksi",
                  params: { source: "camera" },
                })
              }
            >
              <ThemedText style={styles.actionIcon}>📷</ThemedText>
              <ThemedText style={styles.actionLabel}>Camera</ThemedText>
              <ThemedText style={styles.actionSub}>Scan Live</ThemedText>
            </Pressable>

            <Pressable
              style={({ pressed }) => [
                styles.actionCard,
                pressed && styles.pressed,
              ]}
              onPress={() =>
                router.push({
                  pathname: "/deteksi",
                  params: { source: "gallery" },
                })
              }
            >
              <ThemedText style={styles.actionIcon}>🖼️</ThemedText>
              <ThemedText style={styles.actionLabel}>Gallery</ThemedText>
              <ThemedText style={styles.actionSub}>Pick Photo</ThemedText>
            </Pressable>
          </View>

          {/* Privacy notice */}
          <View style={styles.privacyRow}>
            <ThemedText style={styles.privacyIcon}>🛡️</ThemedText>
            <View>
              <ThemedText style={styles.privacyTitle}>
                PRIVACY GUARANTEED
              </ThemedText>
              <ThemedText style={styles.privacySub}>
                Your images are processed securely.
              </ThemedText>
            </View>
          </View>
        </View>

        {/* Riwayat Terakhir */}
        <View style={styles.section}>
          <View style={styles.sectionHeaderRow}>
            <View style={styles.sectionHeader}>
              <ThemedText style={styles.sectionIcon}>🕐</ThemedText>
              <ThemedText style={styles.sectionTitle}>
                Recent History
              </ThemedText>
            </View>
            <Pressable onPress={() => router.push("/riwayat")}>
              <ThemedText style={styles.lihatSemua}>See All &gt;</ThemedText>
            </Pressable>
          </View>

          {recentHistory.length === 0 ? (
            <Pressable
              style={({ pressed }) => [
                styles.historyItem,
                pressed && styles.pressed,
              ]}
              onPress={() => router.push("/deteksi")}
            >
              <ThemedText style={styles.historyThumbIcon}>🔍</ThemedText>
              <View style={styles.historyInfo}>
                <ThemedText style={styles.historyLabel}>
                  No detections yet
                </ThemedText>
                <ThemedText style={styles.historyTime}>
                  Tap to start your first detection
                </ThemedText>
              </View>
              <ThemedText style={styles.historyArrow}>→</ThemedText>
            </Pressable>
          ) : (
            recentHistory.map((item) => {
              const thumbUri = item.annotatedImageUri ?? item.imageUri;
              return (
                <Pressable
                  key={item.id}
                  onPress={() =>
                    router.push({
                      pathname: "/riwayat",
                      params: { entryId: item.id },
                    })
                  }
                  style={({ pressed }) => [
                    styles.historyItem,
                    pressed && styles.pressed,
                  ]}
                >
                  <View style={styles.historyThumb}>
                    {thumbUri ? (
                      <Image
                        source={{ uri: thumbUri }}
                        style={styles.historyThumbImage}
                        contentFit="cover"
                      />
                    ) : (
                      <View
                        style={[
                          styles.historyDotBig,
                          {
                            backgroundColor: classColor(
                              item.labelSummary.split(", ")[0] ?? "",
                            ),
                          },
                        ]}
                      />
                    )}
                  </View>
                  <View style={styles.historyInfo}>
                    <ThemedText style={styles.historyLabel}>
                      {item.labelSummary}
                    </ThemedText>
                    <View style={styles.historyMeta}>
                      <ThemedText style={styles.historyConfidence}>
                        Top{" "}
                        <ThemedText style={styles.historyConfidenceValue}>
                          {item.topConfidence}%
                        </ThemedText>
                      </ThemedText>
                      <ThemedText style={styles.historyDot}> • </ThemedText>
                      <ThemedText style={styles.historyTime}>
                        {relativeTime(item.createdAt)}
                      </ThemedText>
                    </View>
                  </View>
                  <ThemedText style={styles.historyArrow}>→</ThemedText>
                </Pressable>
              );
            })
          )}
        </View>

        {/* Bantuan Card */}
        <Pressable
          style={({ pressed }) => [styles.helpCard, pressed && styles.pressed]}
          onPress={() => router.push("/info")}
        >
          <View style={styles.helpContent}>
            <ThemedText style={styles.helpTitle}>Need Help?</ThemedText>
            <ThemedText style={styles.helpSub}>
              Learn how to use the app for the best detection results.
            </ThemedText>
          </View>
          <View style={styles.helpIcon}>
            <ThemedText style={styles.helpIconText}>⊞</ThemedText>
          </View>
        </Pressable>

        <View style={{ height: BottomTabInset + Spacing.four }} />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  safeArea: {
    backgroundColor: COLORS.background,
  },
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
  logoEmoji: {
    fontSize: 20,
    color: COLORS.background,
    fontWeight: "700",
  },
  appName: {
    fontSize: 16,
    fontWeight: "700",
    color: COLORS.text,
  },
  appSub: {
    fontSize: 10,
    color: COLORS.textSecondary,
    letterSpacing: 1.5,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: Spacing.six,
    gap: Spacing.six,
    paddingTop: Spacing.three,
  },
  heroCard: {
    backgroundColor: COLORS.backgroundCard,
    borderRadius: Radius.xl,
    padding: Spacing.six,
    gap: Spacing.three,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  heroBadge: {
    backgroundColor: COLORS.accent,
    alignSelf: "flex-start",
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.half,
    borderRadius: Radius.full,
  },
  heroBadgeText: {
    fontSize: 11,
    fontWeight: "700",
    color: COLORS.background,
  },
  heroTitle: {
    fontSize: 22,
    fontWeight: "800",
    color: COLORS.text,
    lineHeight: 30,
  },
  heroSubtitle: {
    fontSize: 14,
    color: COLORS.textSecondary,
    lineHeight: 20,
  },
  heroImageWrapper: {
    borderRadius: Radius.lg,
    overflow: "hidden",
    marginTop: Spacing.two,
  },
  heroImage: {
    width: "100%",
    height: 160,
    borderRadius: Radius.lg,
  },
  section: {
    gap: Spacing.three,
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
  },
  sectionHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  sectionIcon: {
    fontSize: 16,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: "700",
    color: COLORS.text,
  },
  actionRow: {
    flexDirection: "row",
    gap: Spacing.three,
  },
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
  actionIcon: {
    fontSize: 28,
  },
  actionLabel: {
    fontSize: 15,
    fontWeight: "700",
    color: COLORS.text,
  },
  actionSub: {
    fontSize: 12,
    color: COLORS.textSecondary,
  },
  privacyRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three,
    backgroundColor: COLORS.backgroundCard,
    borderRadius: Radius.lg,
    padding: Spacing.four,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  privacyIcon: {
    fontSize: 20,
  },
  privacyTitle: {
    fontSize: 12,
    fontWeight: "700",
    color: COLORS.text,
    letterSpacing: 0.5,
  },
  privacySub: {
    fontSize: 12,
    color: COLORS.textSecondary,
  },
  lihatSemua: {
    fontSize: 13,
    color: COLORS.accent,
    fontWeight: "600",
  },
  historyItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three,
    paddingVertical: Spacing.three,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  historyThumb: {
    width: 52,
    height: 52,
    borderRadius: Radius.md,
    backgroundColor: COLORS.backgroundCard,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  historyThumbIcon: {
    fontSize: 22,
    color: COLORS.textSecondary,
  },
  historyThumbImage: {
    width: 52,
    height: 52,
    borderRadius: Radius.md,
  },
  historyDotBig: {
    width: 20,
    height: 20,
    borderRadius: 10,
  },
  historyInfo: {
    flex: 1,
    gap: 4,
  },
  historyLabel: {
    fontSize: 15,
    fontWeight: "700",
    color: COLORS.text,
  },
  historyMeta: {
    flexDirection: "row",
    alignItems: "center",
  },
  historyConfidence: {
    fontSize: 12,
    color: COLORS.textSecondary,
  },
  historyConfidenceValue: {
    fontSize: 12,
    color: COLORS.accent,
    fontWeight: "700",
  },
  historyDot: {
    fontSize: 12,
    color: COLORS.textSecondary,
  },
  historyTime: {
    fontSize: 12,
    color: COLORS.textSecondary,
  },
  historyArrow: {
    fontSize: 16,
    color: COLORS.textSecondary,
  },
  helpCard: {
    backgroundColor: COLORS.accent,
    borderRadius: Radius.xl,
    padding: Spacing.six,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  helpContent: {
    flex: 1,
    gap: Spacing.two,
  },
  helpTitle: {
    fontSize: 18,
    fontWeight: "800",
    color: COLORS.background,
  },
  helpSub: {
    fontSize: 13,
    color: COLORS.background,
    opacity: 0.85,
    lineHeight: 18,
  },
  helpIcon: {
    width: 48,
    height: 48,
    borderRadius: Radius.full,
    backgroundColor: "rgba(255,255,255,0.2)",
    alignItems: "center",
    justifyContent: "center",
  },
  helpIconText: {
    fontSize: 22,
    color: COLORS.background,
  },
  pressed: {
    opacity: 0.75,
  },
});
