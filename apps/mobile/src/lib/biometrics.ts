import * as LocalAuthentication from "expo-local-authentication";

/** True when the phone has fingerprint/face hardware and the person has set one up. */
export async function biometricsAvailable(): Promise<boolean> {
  try {
    return (
      (await LocalAuthentication.hasHardwareAsync()) &&
      (await LocalAuthentication.isEnrolledAsync())
    );
  } catch {
    return false;
  }
}

/** Fingerprint/face only (the phone's own passcode is not accepted); cancel or failure → false. */
export async function authenticateBiometric(
  promptMessage: string,
): Promise<boolean> {
  try {
    const result = await LocalAuthentication.authenticateAsync({
      promptMessage,
      cancelLabel: "Use PIN",
      disableDeviceFallback: true,
    });
    return result.success;
  } catch {
    return false;
  }
}
