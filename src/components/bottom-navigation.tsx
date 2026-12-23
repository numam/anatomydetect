import { router, usePathname } from "expo-router";
import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { useState } from "react";
import { Modal, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ThemedText } from "@/components/themed-text";
import { Colors, Radius, Spacing } from "@/constants/theme";

const COLORS = Colors.light;

type PickerSource = "camera" | "gallery";
type SymbolName = SymbolViewProps["name"];

export function BottomNavigation() {
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const [cameraMenuVisible, setCameraMenuVisible] = useState(false);

  const openDetection = (source: PickerSource) => {
    setCameraMenuVisible(false);
    router.push({ pathname: "/deteksi", params: { source } });
  };

  return (
    <>
      <View
        style={[
          styles.bar,
          { paddingBottom: Math.max(insets.bottom, Spacing.two) },
        ]}
      >
        <NavigationItem
          label="Home"
          icon={{ ios: "house.fill", android: "home", web: "house" } as const}
          selected={pathname === "/" || pathname === "/(tabs)"}
          onPress={() => router.replace("/")}
        />
        <View style={styles.centerItem}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Select camera or gallery"
            onPress={() => setCameraMenuVisible(true)}
            style={({ pressed }) => [
              styles.cameraButton,
              pressed && styles.pressed,
            ]}
          >
            <SymbolView
              name={{
                ios: "camera.fill",
                android: "photo_camera",
                web: "camera",
              }}
              tintColor="#FFFFFF"
              size={25}
            />
          </Pressable>
          <ThemedText style={styles.cameraLabel}>Camera</ThemedText>
        </View>
        <NavigationItem
          label="History"
          icon={{
            ios: "clock.arrow.circlepath",
            android: "history",
            web: "history",
          }}
          selected={pathname === "/riwayat"}
          onPress={() => router.replace("/riwayat")}
        />
      </View>

      <Modal
        animationType="fade"
        transparent
        visible={cameraMenuVisible}
        onRequestClose={() => setCameraMenuVisible(false)}
      >
        <View style={styles.modalRoot}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close image source picker"
            onPress={() => setCameraMenuVisible(false)}
            style={styles.backdrop}
          />
          <View
            accessibilityViewIsModal
            style={[
              styles.sheet,
              { paddingBottom: Math.max(insets.bottom, Spacing.four) },
            ]}
          >
            <View style={styles.sheetHandle} />
            <ThemedText style={styles.sheetTitle}>Start Detection</ThemedText>
            <ThemedText style={styles.sheetSubtitle}>
              Choose an image source to continue.
            </ThemedText>
            <PickerOption
              icon={
                {
                  ios: "camera.fill",
                  android: "photo_camera",
                  web: "camera",
                } as const
              }
              title="Open camera"
              subtitle="Take a photo now"
              onPress={() => openDetection("camera")}
            />
            <PickerOption
              icon={
                {
                  ios: "photo.on.rectangle",
                  android: "photo_library",
                  web: "image",
                } as const
              }
              title="Choose from gallery"
              subtitle="Use a saved photo"
              onPress={() => openDetection("gallery")}
            />
            <Pressable
              accessibilityRole="button"
              onPress={() => setCameraMenuVisible(false)}
              style={({ pressed }) => [
                styles.cancelButton,
                pressed && styles.pressed,
              ]}
            >
              <ThemedText style={styles.cancelText}>Cancel</ThemedText>
            </Pressable>
          </View>
        </View>
      </Modal>
    </>
  );
}

function NavigationItem({
  label,
  icon,
  selected,
  onPress,
}: {
  label: string;
  icon: SymbolName;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.navigationItem,
        pressed && styles.pressed,
      ]}
    >
      <SymbolView
        name={icon}
        tintColor={selected ? COLORS.accent : COLORS.textSecondary}
        size={22}
      />
      <ThemedText
        style={[styles.navigationLabel, selected && styles.selectedLabel]}
      >
        {label}
      </ThemedText>
    </Pressable>
  );
}

function PickerOption({
  icon,
  title,
  subtitle,
  onPress,
}: {
  icon: SymbolName;
  title: string;
  subtitle: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.option, pressed && styles.pressed]}
    >
      <View style={styles.optionIcon}>
        <SymbolView name={icon} tintColor={COLORS.accent} size={22} />
      </View>
      <View style={styles.optionText}>
        <ThemedText style={styles.optionTitle}>{title}</ThemedText>
        <ThemedText style={styles.optionSubtitle}>{subtitle}</ThemedText>
      </View>
      <SymbolView
        name={{
          ios: "chevron.right",
          android: "chevron_right",
          web: "chevron_right",
        }}
        tintColor={COLORS.textSecondary}
        size={16}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-around",
    paddingTop: Spacing.two,
    paddingHorizontal: Spacing.four,
    backgroundColor: COLORS.backgroundElement,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLORS.border,
  },
  navigationItem: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.one,
    minHeight: 52,
  },
  navigationLabel: {
    color: COLORS.textSecondary,
    fontSize: 11,
    fontWeight: "600",
  },
  selectedLabel: {
    color: COLORS.accent,
  },
  centerItem: {
    flex: 1,
    alignItems: "center",
    marginTop: -Spacing.five,
  },
  cameraButton: {
    width: 58,
    height: 58,
    borderRadius: Radius.full,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.accent,
    borderWidth: 4,
    borderColor: COLORS.backgroundElement,
    elevation: 5,
    shadowColor: "#17251C",
    shadowOpacity: 0.18,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
  },
  cameraLabel: {
    marginTop: Spacing.one,
    color: COLORS.accent,
    fontSize: 11,
    fontWeight: "700",
  },
  modalRoot: {
    flex: 1,
    justifyContent: "flex-end",
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: COLORS.overlay,
  },
  sheet: {
    paddingTop: Spacing.three,
    paddingHorizontal: Spacing.five,
    backgroundColor: COLORS.backgroundElement,
    borderTopLeftRadius: Radius.xl,
    borderTopRightRadius: Radius.xl,
  },
  sheetHandle: {
    alignSelf: "center",
    width: 40,
    height: 4,
    marginBottom: Spacing.four,
    borderRadius: Radius.full,
    backgroundColor: COLORS.border,
  },
  sheetTitle: {
    fontSize: 20,
    lineHeight: 26,
    fontWeight: "800",
    color: COLORS.text,
  },
  sheetSubtitle: {
    marginTop: Spacing.one,
    marginBottom: Spacing.four,
    fontSize: 14,
    color: COLORS.textSecondary,
  },
  option: {
    minHeight: 68,
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three,
    paddingHorizontal: Spacing.three,
    marginBottom: Spacing.two,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.background,
  },
  optionIcon: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: Radius.md,
    backgroundColor: COLORS.accentBg,
  },
  optionText: {
    flex: 1,
    gap: Spacing.half,
  },
  optionTitle: {
    fontSize: 15,
    fontWeight: "700",
    color: COLORS.text,
  },
  optionSubtitle: {
    fontSize: 12,
    color: COLORS.textSecondary,
  },
  cancelButton: {
    alignItems: "center",
    justifyContent: "center",
    minHeight: 48,
    marginTop: Spacing.one,
    borderRadius: Radius.md,
    backgroundColor: COLORS.backgroundSelected,
  },
  cancelText: {
    fontSize: 14,
    fontWeight: "700",
    color: COLORS.text,
  },
  pressed: {
    opacity: 0.72,
  },
});
