import { appStatusVerdict, EMPTY_APP_STATUS, type AppStatus } from "@norte/shared";
import Constants from "expo-constants";
import { StatusBar } from "expo-status-bar";
import type React from "react";
import { useEffect, useState } from "react";
import { AppState, Linking, StyleSheet, Text, View } from "react-native";
import { SafeAreaInsetsContext, useSafeAreaInsets } from "react-native-safe-area-context";

import { KitButton } from "@/components/kit/KitButton";
import { color, font, radius, space, type } from "@/components/kit/theme";
import { fetchAppStatus, insetsUnderBanner } from "@/lib/app-status";
import { useSide } from "@/lib/side-context";

const PLAY_STORE_APP = "market://details?id=com.norte";
const PLAY_STORE_WEB = "https://play.google.com/store/apps/details?id=com.norte";

/** The app status, asked when the app opens and each time it comes back to the foreground (at most once a minute). */
export function useAppStatus(): AppStatus {
  const [status, setStatus] = useState<AppStatus>(EMPTY_APP_STATUS);
  useEffect(() => {
    let alive = true;
    const check = () => {
      void fetchAppStatus().then((next) => {
        if (alive) setStatus(next);
      });
    };
    check();
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") check();
    });
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);
  return status;
}

async function openPlayStore(): Promise<void> {
  try {
    await Linking.openURL(PLAY_STORE_APP);
  } catch {
    await Linking.openURL(PLAY_STORE_WEB).catch(() => {});
  }
}

function UpdateScreen() {
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[styles.update, { paddingTop: insets.top + space.xxxl, paddingBottom: insets.bottom + space.xxl }]}
      accessibilityViewIsModal
    >
      {/* Dark status bar icons on the white screen (the root sets light ones for Graphite Navy). */}
      <StatusBar style="dark" />
      <View style={styles.updateBody}>
        <Text style={styles.updateTitle} accessibilityRole="header">
          Update Norte to keep using it
        </Text>
        <Text style={styles.updateText}>
          This version of Norte is too old to work with our servers. Update from the Play Store, then open Norte
          again.
        </Text>
      </View>
      <KitButton label="Update Norte" onPress={() => void openPlayStore()} />
    </View>
  );
}

function NoticeBanner({ level, message }: { level: "outage" | "info"; message: string }) {
  const insets = useSafeAreaInsets();
  const outage = level === "outage";
  return (
    <View
      style={[
        styles.banner,
        { paddingTop: insets.top + space.sm, backgroundColor: outage ? color.dangerSoft : color.infoSoft },
      ]}
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
    >
      {/* Dark status bar icons over the pale banner. */}
      <StatusBar style="dark" />
      <Text style={[styles.bannerText, { color: outage ? color.danger : color.infoInk }]}>{message}</Text>
    </View>
  );
}

/**
 * With a notice on: a banner above every screen, and the screens below it lose the top inset the banner already
 * covers. Below the minimum app version: the update screen over the app, like the lock screen, so the navigator and
 * whatever was open stay mounted underneath (pushes can still navigate; lowering the minimum again resumes in place).
 * The launch splash draws over this, so the update screen only shows once the splash has gone.
 */
export function AppStatusGate({ children }: { children: React.ReactNode }) {
  const status = useAppStatus();
  const { side } = useSide();
  const insets = useSafeAreaInsets();
  const appVersion = Constants.expoConfig?.version ?? null;
  const { mustUpdate, notice } = appStatusVerdict(status, appVersion, side);
  const showBanner = notice !== null && !mustUpdate;

  return (
    <View style={styles.fill}>
      {showBanner && notice ? <NoticeBanner level={notice.level} message={notice.message} /> : null}
      <SafeAreaInsetsContext.Provider value={insetsUnderBanner(insets, showBanner)}>
        <View style={styles.fill} importantForAccessibility={mustUpdate ? "no-hide-descendants" : "auto"}>
          {children}
        </View>
      </SafeAreaInsetsContext.Provider>
      {mustUpdate ? (
        <View style={StyleSheet.absoluteFill}>
          <UpdateScreen />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  update: {
    flex: 1,
    backgroundColor: color.white,
    paddingHorizontal: space.xxl,
    justifyContent: "space-between",
  },
  updateBody: { gap: space.md },
  updateTitle: { ...type.title, color: color.text },
  updateText: { ...type.body, color: color.textMuted },
  banner: {
    paddingHorizontal: space.lg,
    paddingBottom: space.sm,
    borderBottomLeftRadius: radius.xs,
    borderBottomRightRadius: radius.xs,
  },
  bannerText: { ...type.caption, fontFamily: font.semibold },
});
