import AsyncStorage from "@react-native-async-storage/async-storage";
import type { SupportContact } from "@norte/shared";
import { useEffect, useState } from "react";

import type { KeyValueStore } from "./encrypted-storage";
import { supabase } from "./supabase";
import * as proto from "@/prototype/backend";
import { PROTOTYPE_MODE } from "@/prototype/mode";

/*
 * F7.4 — Norte's support phone and Facebook link (`support_contact()`, 20251226090000), readable before sign-in.
 * The last values read are kept on the phone, so the buttons still work offline. Nothing is secret here.
 */

const KEY = "norte.supportContact";
/** Read again after this long; until then every screen shares the last read. */
const REFRESH_MS = 10 * 60 * 1000;

function parse(raw: string | null): SupportContact | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<SupportContact>;
    const text = (x: unknown) => (typeof x === "string" ? x : null);
    return { phone: text(v.phone), facebookUrl: text(v.facebookUrl) };
  } catch {
    return null;
  }
}

export function createSupportContactSource(deps: {
  store: KeyValueStore;
  /** The server read; an error or a throw keeps the last values. */
  fetchRemote: () => Promise<{ contact?: SupportContact; error?: string }>;
  now?: () => number;
}) {
  const now = deps.now ?? Date.now;
  let memo: SupportContact | null = null;
  let readAt: number | null = null;
  let inFlight: Promise<SupportContact | null> | null = null;

  return {
    /** What is on the phone already (no network). */
    async cached(): Promise<SupportContact | null> {
      if (memo) return memo;
      try {
        memo = parse(await deps.store.getItem(KEY));
      } catch {
        memo = null;
      }
      return memo;
    },
    /** The server's values when they can be read (at most every REFRESH_MS), else the last ones kept. */
    async current(): Promise<SupportContact | null> {
      if (readAt !== null && now() - readAt < REFRESH_MS) return memo ?? this.cached();
      if (inFlight) return inFlight;
      inFlight = (async () => {
        try {
          const result = await deps.fetchRemote();
          if (result.contact) {
            memo = result.contact;
            readAt = now();
            try {
              await deps.store.setItem(KEY, JSON.stringify(result.contact));
            } catch {
              // the next read tries again
            }
            return memo;
          }
        } catch {
          // offline: fall back to what the phone has
        }
        return this.cached();
      })();
      try {
        return await inFlight;
      } finally {
        inFlight = null;
      }
    },
  };
}

async function fetchRemote(): Promise<{ contact?: SupportContact; error?: string }> {
  if (PROTOTYPE_MODE) return { contact: proto.supportContact() };
  const { data, error } = await supabase.rpc("support_contact");
  if (error) return { error: error.message };
  const row = (Array.isArray(data) ? data[0] : data) as { phone: string | null; facebook_url: string | null } | null;
  return { contact: { phone: row?.phone ?? null, facebookUrl: row?.facebook_url ?? null } };
}

export const supportContactSource = createSupportContactSource({ store: AsyncStorage, fetchRemote });

/** The support contact for a screen: the cached values at once, then the server's. Null until anything is known. */
export function useSupportContact(): SupportContact | null {
  const [contact, setContact] = useState<SupportContact | null>(null);
  useEffect(() => {
    let live = true;
    void supportContactSource.cached().then((c) => {
      if (live && c) setContact((prev) => prev ?? c);
    });
    void supportContactSource.current().then((c) => {
      if (live && c) setContact(c);
    });
    return () => {
      live = false;
    };
  }, []);
  return contact;
}
