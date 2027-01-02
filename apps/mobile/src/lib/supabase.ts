// Must load before anything uses crypto.getRandomValues (the session encryption below).
import "react-native-get-random-values";

import AsyncStorage from "@react-native-async-storage/async-storage";
import { createClient } from "@supabase/supabase-js";
import { Platform } from "react-native";

import { createEncryptedStorage, rememberLast } from "./encrypted-storage";
import { fetchWithTimeout } from "./fetch-timeout";

export const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL ?? "";
export const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? "";

export const supabaseConfigured =
  supabaseUrl.length > 0 && supabaseAnonKey.length > 0;

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  global: { fetch: fetchWithTimeout },
  auth: {
    // Encrypted on phones (F1.12, ADR-042). SecureStore has no web build, so web keeps AsyncStorage.
    storage: Platform.OS === "web" ? AsyncStorage : rememberLast(createEncryptedStorage()),
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});