/**
 * Push wiring (F5.6 part 2, ADR-032): the real Expo calls behind `push-registration.ts`.
 *
 * `expo-notifications` is loaded only where push can work (a development or store build on a phone, with
 * an EAS project id), so Expo Go and the web preview never touch it.
 */
import Constants, { ExecutionEnvironment } from "expo-constants";
import * as Device from "expo-device";
import { Platform } from "react-native";

import { PROTOTYPE_MODE } from "@/prototype/mode";

import { createPushRegistration, pushPermission } from "./push-registration";
import { supabase } from "./supabase";

type NotificationsModule = typeof import("expo-notifications");

const projectId: string | null =
  (Constants.expoConfig?.extra?.eas?.projectId as string | undefined) ??
  (Constants.easConfig?.projectId as string | undefined) ??
  null;

const isExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;

let notifications: Promise<NotificationsModule> | null = null;
/** expo-notifications, loaded on first use. */
export function loadNotifications(): Promise<NotificationsModule> {
  notifications ??= import("expo-notifications");
  return notifications;
}

export { needsRegistration, registeredAfterAuthChange } from "./push-registration";

export const pushRegistration = createPushRegistration({
  platform: PROTOTYPE_MODE ? "prototype" : Platform.OS,
  projectId,
  isDevice: Device.isDevice,
  isExpoGo,
  getPermission: async () => pushPermission(await (await loadNotifications()).getPermissionsAsync()),
  requestPermission: async () => pushPermission(await (await loadNotifications()).requestPermissionsAsync()),
  setupChannels: async () => {
    if (Platform.OS !== "android") return;
    const N = await loadNotifications();
    // Must match the channelId send-push sets (supabase/functions/send-push/push.ts). No `sound` key: it names a
    // bundled custom file; left out, a channel with DEFAULT importance or higher uses the phone's notification sound.
    await N.setNotificationChannelAsync("jobs", {
      name: "Jobs",
      description: "A customer picked you, or a job was cancelled",
      importance: N.AndroidImportance.MAX,
      vibrationPattern: [0, 400, 200, 400],
    });
    await N.setNotificationChannelAsync("updates", {
      name: "Errand and account updates",
      importance: N.AndroidImportance.DEFAULT,
    });
  },
  getToken: async (id) => (await (await loadNotifications()).getExpoPushTokenAsync({ projectId: id })).data,
  register: async (token, platform) => {
    const { error } = await supabase.rpc("register_push_token", { p_token: token, p_platform: platform });
    if (error) throw error;
  },
  onProblem: (step, error) => {
    if (!__DEV__) return;
    const why = step === "permission" && !error ? "notifications are not allowed for Norte on this phone" : error;
    console.warn(`[push] this phone is not registered (${step}):`, why);
  },
  unregister: async (token) => {
    const { error } = await supabase.rpc("unregister_push_token", { p_token: token });
    if (error) throw error;
  },
});
