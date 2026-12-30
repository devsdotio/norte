import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect } from "react";
import { BackHandler, Platform } from "react-native";

import { useAuth } from "./auth-context";
import { confirmAction } from "./confirm";

/**
 * Android Back on a step after the code: the phone step is still underneath, so Back would show "Sign in" to someone
 * already signed in. A step the person may leave passes `onBack`; the others offer to sign out. `active` is false when
 * the screen was opened from Account or Home, where Back simply returns.
 */
export function useSignUpBack(active: boolean, onBack?: () => void): void {
  const router = useRouter();
  const { session, loading, signOut } = useAuth();

  // Signed out: return to the phone step underneath (it keeps the typed number) instead of stacking a second one.
  const signedOut = active && !loading && !session;
  useEffect(() => {
    if (signedOut) router.dismissTo("/(auth)/phone");
  }, [signedOut, router]);

  useFocusEffect(
    useCallback(() => {
      if (!active || Platform.OS !== "android") return;
      const sub = BackHandler.addEventListener("hardwareBackPress", () => {
        if (onBack) {
          onBack();
          return true;
        }
        void confirmAction({
          title: "Sign out?",
          message: "You're signed in but not finished setting up. You can sign in again with a new code.",
          confirmLabel: "Sign out",
          cancelLabel: "Keep going",
        }).then((ok) => {
          if (ok) void signOut();
        });
        return true;
      });
      return () => sub.remove();
    }, [active, onBack, signOut]),
  );
}
