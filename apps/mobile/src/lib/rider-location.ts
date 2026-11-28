import * as Location from "expo-location";

export type RiderGpsCoords = {
  lng: number;
  lat: number;
  accuracyMeters: number | null;
};

export async function requestRiderLocationPermission(): Promise<{
  granted: boolean;
  error?: string;
}> {
  const { status: existing } = await Location.getForegroundPermissionsAsync();
  if (existing === Location.PermissionStatus.GRANTED) {
    return { granted: true };
  }

  const { status } = await Location.requestForegroundPermissionsAsync();
  if (status !== Location.PermissionStatus.GRANTED) {
    return {
      granted: false,
      error: "Location permission is required to go online and appear in the rider list.",
    };
  }
  return { granted: true };
}

export async function readRiderGps(): Promise<{
  coords?: RiderGpsCoords;
  error?: string;
}> {
  const perm = await requestRiderLocationPermission();
  if (!perm.granted) {
    return { error: perm.error };
  }

  try {
    const position = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Balanced,
    });
    return {
      coords: {
        lng: position.coords.longitude,
        lat: position.coords.latitude,
        accuracyMeters: position.coords.accuracy,
      },
    };
  } catch (err: unknown) {
    return {
      error: err instanceof Error ? err.message : "Could not read GPS.",
    };
  }
}