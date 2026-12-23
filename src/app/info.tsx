import { ThemedText } from "@/components/themed-text";
import { Colors, Radius, Spacing } from "@/constants/theme";
import { StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

const COLORS = Colors.light;

export default function InfoScreen() {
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
              <ThemedText style={styles.appSub}>INFO & HELP</ThemedText>
            </View>
          </View>
        </View>
      </SafeAreaView>
      <View style={styles.center}>
        <ThemedText style={styles.icon}>❓</ThemedText>
        <ThemedText style={styles.title}>Info & Help</ThemedText>
        <ThemedText style={styles.sub}>Coming soon.</ThemedText>
      </View>
    </View>
  );
}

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
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.three,
  },
  icon: { fontSize: 48 },
  title: { fontSize: 20, fontWeight: "700", color: COLORS.text },
  sub: { fontSize: 14, color: COLORS.textSecondary },
});
