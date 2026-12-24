import { CUSTOMER_PRIVACY_VERSION } from "@norte/shared";

import { isOnHoldStatus } from "./customer-hold";
import { friendlyError } from "./friendly-errors";
import { supabase } from "./supabase";
import { claimWelcome } from "./vouchers";
import * as proto from "@/prototype/backend";
import { PROTOTYPE_MODE } from "@/prototype/mode";

/** The signed-in person's own name and privacy consent (F1.2), and whether ops put the account on hold. */
export type CustomerProfile = {
  displayName: string;
  privacyVersion: string | null;
  /** `customer_status = 'suspended'`: the server refuses new errands (`customer_order_gate`). */
  onHold: boolean;
};

/**
 * What the sign-up Name step still has to ask. Name and consent are checked
 * separately: a consent-only save (a named rider account) leaves the name as
 * it was, so "consent recorded" never means "profile complete".
 */
export function needsProfileStep(p: {
  displayName: string;
  privacyVersion: string | null;
}): { name: boolean; consent: boolean } {
  return {
    name: p.displayName.trim() === "",
    consent: p.privacyVersion !== CUSTOMER_PRIVACY_VERSION,
  };
}

export type ProfileGate =
  | { kind: "loading" }
  /** The profile couldn't be read: decide nothing, offer a retry. */
  | { kind: "unknown" }
  | { kind: "step"; name: boolean; consent: boolean };

/**
 * Whether the app can decide the Name step yet. A row that exists but has no
 * name is "missing" (ask); a read that failed is "unknown" (retry) and must
 * never be treated as missing, or a returning customer would be asked again.
 */
export function profileGate(s: { loading: boolean; profile: CustomerProfile | null }): ProfileGate {
  if (s.loading) return { kind: "loading" };
  if (!s.profile) return { kind: "unknown" };
  return { kind: "step", ...needsProfileStep(s.profile) };
}

/** Reads the caller's own profiles row (RLS: profiles_select_own). */
export async function fetchOwnCustomerProfile(userId: string): Promise<CustomerProfile> {
  if (PROTOTYPE_MODE) return proto.fetchOwnCustomerProfile();
  const { data, error } = await supabase
    .from("profiles")
    .select("display_name, customer_privacy_version, customer_status")
    .eq("id", userId)
    .maybeSingle();
  if (error) throw new Error(friendlyError(error.message));
  const row = data as {
    display_name: string | null;
    customer_privacy_version: string | null;
    customer_status: string | null;
  } | null;
  return {
    displayName: row?.display_name ?? "",
    privacyVersion: row?.customer_privacy_version ?? null,
    onHold: isOnHoldStatus(row?.customer_status),
  };
}

/**
 * Saves the name and records consent to the current privacy notice.
 * `displayName: null` keeps the current name (consent only, e.g. a rider whose
 * name is locked to their verified identity). Throws a readable message.
 */
export async function completeCustomerProfile(input: { displayName: string | null }): Promise<void> {
  if (PROTOTYPE_MODE) {
    await proto.completeCustomerProfile(input);
  } else {
    const { error } = await supabase.rpc("customer_complete_profile", {
      p_display_name: input.displayName,
      p_privacy_version: CUSTOMER_PRIVACY_VERSION,
    });
    if (error) throw new Error(friendlyError(error.message, "Couldn't save your name. Try again."));
  }
  // F9.1: the welcome vouchers, once per phone (the server decides); never blocks saving the name.
  await claimWelcome();
}
