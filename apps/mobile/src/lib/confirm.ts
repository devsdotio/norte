import { Alert, Platform } from "react-native";

/**
 * Ask before an action that can't be undone. Native alert on iOS/Android
 * (destructive option in red, Cancel to dismiss); the browser dialog on web.
 * Resolves true only when the person confirms.
 */
export function confirmAction(input: {
  title: string;
  message: string;
  confirmLabel: string;
  /** Defaults to "Cancel". */
  cancelLabel?: string;
  destructive?: boolean;
}): Promise<boolean> {
  if (Platform.OS === "web") {
    // The app has no DOM types; reach the browser's confirm() through globalThis.
    const browserConfirm = (globalThis as { confirm?: (message: string) => boolean }).confirm;
    return Promise.resolve(
      browserConfirm ? browserConfirm(`${input.title}\n\n${input.message}`) : false,
    );
  }
  return new Promise((resolve) => {
    Alert.alert(
      input.title,
      input.message,
      [
        { text: input.cancelLabel ?? "Cancel", style: "cancel", onPress: () => resolve(false) },
        {
          text: input.confirmLabel,
          style: input.destructive ? "destructive" : "default",
          onPress: () => resolve(true),
        },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}

/** Tell the person something that needs no answer (an OK button). Native alert; the browser dialog on web. */
export function showNotice(input: { title: string; message: string }): void {
  if (Platform.OS === "web") {
    const browserAlert = (globalThis as { alert?: (message: string) => void }).alert;
    browserAlert?.(`${input.title}\n\n${input.message}`);
    return;
  }
  Alert.alert(input.title, input.message);
}
