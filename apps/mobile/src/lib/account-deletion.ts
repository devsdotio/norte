import { accountDeletionBlockMessage, isAccountDeletionBlock, type AccountDeletionBlock } from "@norte/shared";

import { supabase } from "./supabase";
import * as proto from "@/prototype/backend";
import { PROTOTYPE_MODE } from "@/prototype/mode";

/*
 * Account deletion (F1.15, ADR-054). The delete-account Edge Function reads who is asking from their token,
 * anonymises the account and ends the login; the app only asks and reports. After `deleted` the caller signs
 * this phone out locally (the server already ended every session).
 */

export type DeleteAccountResult =
  | { status: "deleted" }
  | { status: "blocked"; block: AccountDeletionBlock; message: string }
  | { status: "error"; message: string };

const FALLBACK = "We couldn't delete your account. Check your connection and try again.";

/** The JSON body of a non-2xx Edge Function answer (supabase-js puts the Response on `error.context`). */
async function errorBody(error: { context?: unknown }): Promise<{ result?: unknown; error?: unknown } | null> {
  const context = error.context as { json?: () => Promise<unknown> } | null | undefined;
  if (!context || typeof context.json !== "function") return null;
  try {
    return (await context.json()) as { result?: unknown; error?: unknown } | null;
  } catch {
    return null;
  }
}

export async function deleteAccount(): Promise<DeleteAccountResult> {
  if (PROTOTYPE_MODE) return proto.deleteAccount();
  const { data, error } = await supabase.functions.invoke("delete-account", { body: { confirm: true } });
  if (error) {
    const body = await errorBody(error as { context?: unknown });
    if (isAccountDeletionBlock(body?.result)) {
      return { status: "blocked", block: body.result, message: accountDeletionBlockMessage[body.result] };
    }
    const message = typeof body?.error === "string" && body.error.trim() !== "" ? body.error : FALLBACK;
    return { status: "error", message };
  }
  const result = (data as { result?: unknown } | null)?.result;
  return result === "deleted" ? { status: "deleted" } : { status: "error", message: FALLBACK };
}
