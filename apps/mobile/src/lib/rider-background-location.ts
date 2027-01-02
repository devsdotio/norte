import { LOCATION_PUSH_RULES, brandColors } from "@norte/shared";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Linking, Platform } from "react-native";

import { PROTOTYPE_MODE } from "@/prototype/mode";

import {
  handleBackgroundLocations,
  headlessMayContinue,
  isStopError,
  reconcileBackground,
  wantsBackgroundLocation,
  type BackgroundLease,
  type BackgroundPermission,
  type BackgroundState,
  type NativeLocation,
} from "./background-location-core";
import { confirmAction } from "./confirm";
import { friendlyError } from "./friendly-errors";
import { supabase } from "./supabase";

/**
 * Background rider location (F5.3, ADR-056): while an approved rider is online on Android and has allowed "Allow all
 * the time", an Android foreground service keeps sending their position with Norte in the background or closed,
 * showing a "Norte: you're online" notification. It stops when the rider goes offline (`setRiderOnline`), signs out
 * (auth-context), or the server answers that they aren't online or signed in any more. Without the permission (and on
 * iOS) the foreground watcher (`use-rider-location-sync.ts`) does the job while the app is open, as before.
 *
 * The task is defined at module scope, and this file is imported by the app's entry (`apps/mobile/index.js`) before
 * Expo Router: Android can start the JS runtime for the task without opening any screen.
 */

export const RIDER_LOCATION_TASK = "norte-rider-location";
const LEASE_KEY = "norte.riderLocation.lease";

const SUPPORTED = !PROTOTYPE_MODE && Platform.OS === "android";
const BUILD = String(Constants.nativeBuildVersion ?? Constants.expoConfig?.version ?? "dev");

// Lives as long as the JS runtime: a fresh runtime (Android restarted the app for the service) sends its first fix.
const state: BackgroundState = { lastSent: null, sinceMs: Date.now() };
// Whether the rider has had this runtime on screen (as opposed to Android starting it only for the task).
let foregroundSeen = AppState.currentState === "active";
let headlessChecked = false;

/** Latest problem the service ran into (null once a fix went through), for rider Home. */
type ProblemListener = (problem: string | null) => void;
const listeners = new Set<ProblemListener>();
function report(problem: string | null) {
  for (const l of listeners) l(problem);
}

async function readLease(): Promise<BackgroundLease | null> {
  try {
    const raw = await AsyncStorage.getItem(LEASE_KEY);
    const v = raw ? (JSON.parse(raw) as Partial<BackgroundLease>) : null;
    return v && typeof v.confirmedAtMs === "number" && typeof v.build === "string"
      ? { confirmedAtMs: v.confirmedAtMs, build: v.build }
      : null;
  } catch {
    return null;
  }
}

async function writeLease(): Promise<void> {
  await AsyncStorage.setItem(LEASE_KEY, JSON.stringify({ confirmedAtMs: Date.now(), build: BUILD })).catch(() => {});
}

async function pushFromBackground(lng: number, lat: number): Promise<{ error?: string; stop?: boolean }> {
  // Signed out (or the session is gone): an anonymous call would be refused forever, so stop instead.
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (!sessionError && !sessionData.session) return { error: "signed out", stop: true };
  const { error } = await supabase.rpc("rider_update_location", { p_lng: lng, p_lat: lat });
  if (!error) {
    report(null);
    return {};
  }
  const stop = isStopError(error.message);
  if (!stop) report(friendlyError(error.message));
  return { error: error.message, stop };
}

if (SUPPORTED) {
  AppState.addEventListener("change", (s) => {
    if (s === "active") foregroundSeen = true;
  });

  TaskManager.defineTask<{ locations?: NativeLocation[] }>(RIDER_LOCATION_TASK, async ({ data, error }) => {
    if (error || !data?.locations?.length) return;
    // Android started this runtime without the app (reboot, update or process restart): check once that the service
    // is the one the rider started, with its notification.
    if (!foregroundSeen && !headlessChecked) {
      headlessChecked = true;
      const uptimeMs = await Device.getUptimeAsync().catch(() => null);
      const ok = headlessMayContinue({ foregroundSeen, lease: await readLease(), build: BUILD, nowMs: Date.now(), uptimeMs });
      if (!ok) {
        await stopRiderBackgroundLocation();
        return;
      }
    }
    await handleBackgroundLocations(data.locations, state, {
      push: pushFromBackground,
      stop: stopRiderBackgroundLocation,
      nowMs: () => Date.now(),
    });
  });
}

/** Whether the rider allowed location "all the time". Never asks. */
export async function backgroundLocationPermission(): Promise<BackgroundPermission> {
  if (!SUPPORTED) return "denied";
  try {
    const { status } = await Location.getBackgroundPermissionsAsync();
    if (status === Location.PermissionStatus.GRANTED) return "granted";
    if (status === Location.PermissionStatus.DENIED) return "denied";
    return "unknown";
  } catch {
    return "unknown";
  }
}

/**
 * Google Play's prominent disclosure, then the system steps: what is collected and when, Continue or Not now. Only on
 * Continue: the notification permission (Android 13+, so the "you're online" notification shows), then "Allow all
 * the time" (Android 11+ opens the app's location settings). Once Android won't ask again, opens the settings.
 */
export async function requestBackgroundLocation(): Promise<BackgroundPermission> {
  if (!SUPPORTED) return "denied";
  const go = await confirmAction({
    title: "Stay online with Norte closed",
    message:
      "While you're online, Norte collects your location and sends it to Norte so customers near you can see and book you, even when the app is closed or not in use. It stops when you go offline.\n\nOn the next screen, choose \"Allow all the time\".",
    confirmLabel: "Continue",
    cancelLabel: "Not now",
  });
  if (!go) return backgroundLocationPermission();
  try {
    const fg = await Location.requestForegroundPermissionsAsync();
    if (fg.status !== Location.PermissionStatus.GRANTED) return "denied";
    const { loadNotifications } = await import("./push");
    const N = await loadNotifications();
    const notif = await N.getPermissionsAsync();
    if (!notif.granted && notif.canAskAgain) await N.requestPermissionsAsync();
    const before = await Location.getBackgroundPermissionsAsync();
    if (before.status === Location.PermissionStatus.GRANTED) return "granted";
    if (!before.canAskAgain) {
      await Linking.openSettings();
      return "denied";
    }
    const bg = await Location.requestBackgroundPermissionsAsync();
    return bg.status === Location.PermissionStatus.GRANTED ? "granted" : "denied";
  } catch {
    return "unknown";
  }
}

export async function isRiderBackgroundRunning(): Promise<boolean> {
  if (!SUPPORTED) return false;
  try {
    return await Location.hasStartedLocationUpdatesAsync(RIDER_LOCATION_TASK);
  } catch {
    return false;
  }
}

export async function startRiderBackgroundLocation(): Promise<{ error?: string }> {
  if (!SUPPORTED) return {};
  state.lastSent = null;
  state.sinceMs = Date.now();
  try {
    await Location.startLocationUpdatesAsync(RIDER_LOCATION_TASK, {
      accuracy: Location.Accuracy.High,
      // The rate limit of `shouldPushFix`; distance 0 so a rider standing still still gets heartbeats.
      timeInterval: LOCATION_PUSH_RULES.minIntervalMs,
      distanceInterval: 0,
      pausesUpdatesAutomatically: false,
      foregroundService: {
        notificationTitle: "Norte: you're online",
        notificationBody: "Customers near you can book you. Go offline in Norte to stop sharing your location.",
        notificationColor: brandColors.electricBlue,
        killServiceOnDestroy: false,
      },
    });
    return {};
  } catch {
    return { error: "Norte couldn't keep your location on with the app closed. Open Norte while you're online." };
  }
}

/** Stops the service if it runs. Safe to call any time (going offline, signing out). */
export async function stopRiderBackgroundLocation(): Promise<void> {
  if (!SUPPORTED) return;
  try {
    if (await Location.hasStartedLocationUpdatesAsync(RIDER_LOCATION_TASK)) {
      await Location.stopLocationUpdatesAsync(RIDER_LOCATION_TASK);
    }
  } catch {
    // Not running, or the task was never registered: nothing to stop.
  }
  await AsyncStorage.removeItem(LEASE_KEY).catch(() => {});
}

// One reconcile at a time: a slow start must not finish after a later stop.
let queue: Promise<unknown> = Promise.resolve();
function serial<T>(work: () => Promise<T>): Promise<T> {
  const next = queue.then(work, work);
  queue = next.catch(() => undefined);
  return next;
}

/** How often to check that the phone's location is still on while the service runs. */
const SERVICES_CHECK_MS = 60_000;

/**
 * Keeps the service in step with the rider: on while online + approved + allowed, off otherwise. Does nothing until
 * all three are known (opening the app must not stop a healthy service before presence has loaded). Re-checks every
 * time the app comes back, which also restarts a service that failed to start or stopped itself. `running` tells the
 * foreground watcher to stand down.
 */
export function useRiderBackgroundLocation(input: {
  online: boolean | null;
  kycApproved: boolean | null;
  onProblem: (message: string) => void;
  onOk: () => void;
}) {
  const { online, kycApproved } = input;
  const [permission, setPermission] = useState<BackgroundPermission | null>(null);
  const [running, setRunning] = useState(false);
  const [tick, setTick] = useState(0);
  const callbacks = useRef(input);
  useEffect(() => {
    callbacks.current = input;
  });

  useEffect(() => {
    if (!SUPPORTED) return;
    const onReport: ProblemListener = (p) => (p ? callbacks.current.onProblem(p) : callbacks.current.onOk());
    listeners.add(onReport);
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") setTick((t) => t + 1);
    });
    return () => {
      listeners.delete(onReport);
      sub.remove();
    };
  }, []);

  useEffect(() => {
    if (!SUPPORTED) return;
    let cancelled = false;
    void serial(async () => {
      const perm = await backgroundLocationPermission();
      if (!cancelled) setPermission(perm);
      if (online === null || kycApproved === null) return;
      const wanted = wantsBackgroundLocation({ platform: Platform.OS, online, kycApproved, permission: perm });
      const step = reconcileBackground(wanted, await isRiderBackgroundRunning());
      if (step === "start") {
        const started = await startRiderBackgroundLocation();
        if (started.error && !cancelled) callbacks.current.onProblem(started.error);
      }
      if (step === "stop") await stopRiderBackgroundLocation();
      const now = await isRiderBackgroundRunning();
      if (now && AppState.currentState === "active") await writeLease();
      if (!cancelled) setRunning(now);
    });
    return () => {
      cancelled = true;
    };
  }, [online, kycApproved, tick]);

  // With the phone's location turned off the service simply gets no fixes: say so, or Home keeps showing "online".
  useEffect(() => {
    if (!running) return;
    const check = setInterval(() => {
      void Location.hasServicesEnabledAsync().then(
        (on) => {
          if (!on) callbacks.current.onProblem("Your phone's location is off. Turn it on so customers can find you.");
        },
        () => undefined,
      );
    }, SERVICES_CHECK_MS);
    return () => clearInterval(check);
  }, [running]);

  const allow = useCallback(async () => {
    await requestBackgroundLocation();
    setTick((t) => t + 1);
  }, []);

  return {
    /** The service is sending the position (the foreground watcher stands down). */
    running,
    /** Show the "stay online with Norte closed" card: Android, online, not allowed yet. */
    canOffer: SUPPORTED && online === true && kycApproved === true && permission !== null && permission !== "granted",
    allow,
  };
}
