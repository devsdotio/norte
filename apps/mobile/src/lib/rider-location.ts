import * as Location from "expo-location";
import { Platform } from "react-native";

import * as proto from "@/prototype/backend";
import { PROTOTYPE_MODE } from "@/prototype/mode";

export type RiderGpsCoords = {
  lng: number;
  lat: number;
  accuracyMeters: number | null;
};

/** Android 12+ lets people share only an approximate spot (about 2 km), too vague to prove a rider is at the door. */
function isPrecise(p: Location.LocationPermissionResponse): boolean {
  return Platform.OS !== "android" || p.android?.accuracy !== "coarse";
}

export async function requestRiderLocationPermission({ precise = false } = {}): Promise<{
  granted: boolean;
  error?: string;
}> {
  if (PROTOTYPE_MODE) return { granted: true };
  const existing = await Location.getForegroundPermissionsAsync();
  if (existing.status === Location.PermissionStatus.GRANTED && (!precise || isPrecise(existing))) {
    return { granted: true };
  }

  const asked = await Location.requestForegroundPermissionsAsync();
  if (asked.status === Location.PermissionStatus.GRANTED && precise && !isPrecise(asked)) {
    return {
      granted: false,
      error: "Turn on precise location for Norte in your phone's settings. An approximate location is too far off for jobs.",
    };
  }
  if (asked.status !== Location.PermissionStatus.GRANTED) {
    return {
      granted: false,
      error: "Location permission is required to share or find nearby riders.",
    };
  }
  return { granted: true };
}

/** A recent fix this accurate is used at once instead of waiting for a new one. */
const QUICK_FIX = { maxAgeMs: 15_000, requiredAccuracyMeters: 50 };
/** How long to wait for a precise fix before settling for a rougher recent one. */
const PRECISE_TIMEOUT_MS = 8_000;

function toCoords(position: Location.LocationObject): RiderGpsCoords {
  return {
    lng: position.coords.longitude,
    lat: position.coords.latitude,
    accuracyMeters: position.coords.accuracy,
  };
}

/**
 * One position, fast and accurate: a recent precise fix if the phone has one; otherwise a new high-accuracy fix,
 * falling back to the last known position (up to 2 minutes old) if that takes too long.
 * `precise`: refuse an approximate-only permission (rider work). `quiet`: never show Android's "turn on location"
 * dialog (timers, which would show it again and again).
 */
export async function readRiderGps({ precise = false, quiet = false } = {}): Promise<{
  coords?: RiderGpsCoords;
  error?: string;
  /** With `error`: Norte isn't allowed to see the location, as opposed to the phone not finding one. */
  denied?: boolean;
}> {
  if (PROTOTYPE_MODE) return { coords: proto.PROTO_COORDS };
  const perm = await requestRiderLocationPermission({ precise });
  if (!perm.granted) {
    return { error: perm.error, denied: true };
  }

  try {
    const quick = await Location.getLastKnownPositionAsync({
      maxAge: QUICK_FIX.maxAgeMs,
      requiredAccuracy: QUICK_FIX.requiredAccuracyMeters,
    });
    if (quick) return { coords: toCoords(quick) };

    const fresh = Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High, mayShowUserSettingsDialog: !quiet });
    const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), PRECISE_TIMEOUT_MS));
    const position = await Promise.race([fresh, timeout]);
    if (position) return { coords: toCoords(position) };

    const rough = await Location.getLastKnownPositionAsync({ maxAge: 120_000 });
    if (rough) return { coords: toCoords(rough) };
    // Nothing recent at all: wait for the precise fix after all.
    return { coords: toCoords(await fresh) };
  } catch {
    return { error: "We couldn't find your location. Check that location is turned on." };
  }
}

/**
 * Follows the phone's position while the app is open (online riders). Calls `onFix` with every new fix; the caller
 * decides which to send (`shouldPushFix` in @norte/shared). Returns a stop function.
 */
export async function watchRiderGps(
  onFix: (fix: RiderGpsCoords & { atMs: number }) => void,
  onError: (message: string) => void,
): Promise<() => void> {
  if (PROTOTYPE_MODE) {
    onFix({ ...proto.PROTO_COORDS, atMs: Date.now() });
    return () => {};
  }
  const perm = await requestRiderLocationPermission();
  if (!perm.granted) {
    onError(perm.error ?? "Location permission is required.");
    return () => {};
  }
  try {
    const sub = await Location.watchPositionAsync(
      // High accuracy, but only wake for a new fix every 5 s or 10 m: precise without draining the battery.
      { accuracy: Location.Accuracy.High, timeInterval: 5_000, distanceInterval: 10 },
      (position) => onFix({ ...toCoords(position), atMs: position.timestamp || Date.now() }),
      (message) => onError(message),
    );
    return () => sub.remove();
  } catch {
    onError("We couldn't follow your location. Check that location is turned on.");
    return () => {};
  }
}

/**
 * The phone's position only if location access was already given: never asks (used on Home, where a sudden
 * permission prompt would be out of place). Null when not allowed or not available.
 */
export async function readGrantedPosition(): Promise<RiderGpsCoords | null> {
  if (PROTOTYPE_MODE) return proto.PROTO_COORDS;
  try {
    const { status } = await Location.getForegroundPermissionsAsync();
    if (status !== Location.PermissionStatus.GRANTED) return null;
    const recent = await Location.getLastKnownPositionAsync({ maxAge: 60_000, requiredAccuracy: 200 });
    if (recent) return toCoords(recent);
    const fresh = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    return toCoords(fresh);
  } catch {
    return null;
  }
}
