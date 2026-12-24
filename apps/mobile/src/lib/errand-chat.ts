import type { AppSide, ChatReportReason } from "@norte/shared";
import { ERRAND_CHAT } from "@norte/shared";

import { friendlyError, orderPhotoError } from "./friendly-errors";
import { readFileAsArrayBuffer, resolveKycMime } from "./kyc-upload";
import { supabase } from "./supabase";
import * as proto from "@/prototype/chat";
import { PROTOTYPE_MODE } from "@/prototype/mode";

/*
 * In-errand chat (F5.5, ADR-038). Server: 20251212090000 (`errand_messages`, `errand_message_reports`, private bucket
 * `errand-chat`). Reads go through RLS; every write is an RPC.
 */

const BUCKET = "errand-chat";
const COLUMNS = "id, errand_id, sender_id, client_id, body, photo_path, created_at, read_at";

/** One errand's chat, as the Messages tab lists it. */
export type ChatThread = {
  errandId: string;
  errandKind: string;
  errandStatus: string;
  description: string | null;
  /** People can write. False once the errand is delivered or cancelled. */
  open: boolean;
  /** The customer's name on the rider side; null on the customer side (shown as "Your rider"). */
  otherName: string | null;
  last: { body: string | null; hasPhoto: boolean; mine: boolean } | null;
  lastAt: string | null;
  unread: number;
};

export type ChatMessage = {
  id: number;
  errandId: string;
  /** Made by the app that sent it; finds the sender's own copy of a message still on its way. */
  clientId: string;
  mine: boolean;
  body: string | null;
  photoPath: string | null;
  createdAt: string;
  readAt: string | null;
};

type ThreadRow = {
  errand_id: string;
  errand_kind: string;
  errand_status: string;
  description: string | null;
  is_open: boolean;
  other_name: string | null;
  last_body: string | null;
  last_has_photo: boolean | null;
  last_is_mine: boolean | null;
  last_at: string | null;
  unread: number;
};

type MessageRow = {
  id: number;
  errand_id: string;
  sender_id: string;
  client_id: string;
  body: string | null;
  photo_path: string | null;
  created_at: string;
  read_at: string | null;
};

function toMessage(row: MessageRow, userId: string): ChatMessage {
  return {
    id: row.id,
    errandId: row.errand_id,
    clientId: row.client_id,
    mine: row.sender_id === userId,
    body: row.body,
    photoPath: row.photo_path,
    createdAt: row.created_at,
    readAt: row.read_at,
  };
}

/** This side's chats: open ones first, then past ones that have messages. */
export async function fetchChatThreads(side: AppSide): Promise<{ threads?: ChatThread[]; error?: string }> {
  if (PROTOTYPE_MODE) return { threads: await proto.fetchThreads(side) };
  const { data, error } = await supabase.rpc("errand_threads", { p_side: side });
  if (error) return { error: friendlyError(error.message) };
  return {
    threads: ((data ?? []) as ThreadRow[]).map((row) => ({
      errandId: row.errand_id,
      errandKind: row.errand_kind,
      errandStatus: row.errand_status,
      description: row.description,
      open: row.is_open,
      otherName: row.other_name,
      last: row.last_at
        ? { body: row.last_body, hasPhoto: row.last_has_photo === true, mine: row.last_is_mine === true }
        : null,
      lastAt: row.last_at,
      unread: row.unread,
    })),
  };
}

/** A page of a thread, newest first; `beforeId` continues into older messages. */
export async function fetchChatMessages(
  errandId: string,
  userId: string,
  beforeId?: number,
): Promise<{ messages?: ChatMessage[]; error?: string }> {
  if (PROTOTYPE_MODE) return { messages: await proto.fetchMessages(errandId, beforeId) };
  let query = supabase
    .from("errand_messages")
    .select(COLUMNS)
    .eq("errand_id", errandId)
    .order("id", { ascending: false })
    .limit(ERRAND_CHAT.pageSize);
  if (beforeId !== undefined) query = query.lt("id", beforeId);
  const { data, error } = await query;
  if (error) return { error: friendlyError(error.message) };
  return { messages: ((data ?? []) as MessageRow[]).map((row) => toMessage(row, userId)) };
}

/** Chat photos already in Storage: a retried send skips the upload (the path is fixed by the message's clientId). */
const uploadedChatPhotos = new Set<string>();

function extensionForMime(mime: string): string {
  if (mime === "image/png") return "png";
  if (mime === "image/webp") return "webp";
  return "jpg";
}

/**
 * Sends one message, uploading its photo first. Safe to call again with the same `clientId` after any failure: the
 * photo keeps its path, and the server returns the first message instead of adding another.
 */
export async function sendChatMessage(input: {
  errandId: string;
  userId: string;
  clientId: string;
  text: string | null;
  photo: { uri: string; mimeType: string } | null;
}): Promise<{ message?: ChatMessage; error?: string }> {
  if (PROTOTYPE_MODE) return proto.sendMessage(input);

  let path: string | null = null;
  let mimeType = "image/jpeg";
  if (input.photo) {
    mimeType = resolveKycMime(input.photo.uri, input.photo.mimeType);
    path = `${input.errandId}/${input.clientId}.${extensionForMime(mimeType)}`;
  }
  if (input.photo && path && !uploadedChatPhotos.has(path)) {
    let bytes: ArrayBuffer;
    try {
      bytes = await readFileAsArrayBuffer(input.photo.uri);
    } catch {
      return { error: "We couldn't open that photo. Please take it again." };
    }
    const { error } = await supabase.storage.from(BUCKET).upload(path, bytes, { upsert: false, contentType: mimeType });
    // Already there: an earlier try uploaded it and then failed to send.
    if (error && !/already exists|duplicate/i.test(error.message)) return { error: friendlyError(error.message) };
    uploadedChatPhotos.add(path);
  }

  const { data, error } = await supabase.rpc("send_errand_message", {
    p_errand_id: input.errandId,
    p_client_id: input.clientId,
    p_body: input.text,
    p_photo_path: path,
  });
  if (error) return { error: friendlyError(error.message) };
  const row = (Array.isArray(data) ? data[0] : data) as MessageRow | null;
  return row ? { message: toMessage(row, input.userId) } : { error: "We couldn't send that. Please try again." };
}

/** Marks what this person has seen, up to `upToId`. Best effort: the next look marks it again. */
export async function markChatRead(errandId: string, upToId: number): Promise<void> {
  if (PROTOTYPE_MODE) return proto.markRead(errandId, upToId);
  await supabase.rpc("mark_errand_messages_read", { p_errand_id: errandId, p_up_to: upToId });
}

export async function reportChatMessage(input: {
  messageId: number;
  reason: ChatReportReason;
  note: string;
}): Promise<{ error?: string }> {
  if (PROTOTYPE_MODE) return proto.reportMessage();
  const { error } = await supabase.rpc("report_errand_message", {
    p_message_id: input.messageId,
    p_reason: input.reason,
    p_note: input.note.trim() || null,
  });
  return error ? { error: friendlyError(error.message) } : {};
}

const LINK_SECONDS = 60 * 60;
const links = new Map<string, { url: string; expiresAt: number }>();

/** A private link to a chat photo, reused until shortly before it expires. */
export async function chatPhotoUrl(path: string): Promise<{ url?: string; error?: string }> {
  if (PROTOTYPE_MODE) return proto.photoUrl(path);
  const known = links.get(path);
  if (known && known.expiresAt > Date.now()) return { url: known.url };
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, LINK_SECONDS);
  if (error || !data?.signedUrl) return { error: orderPhotoError(error?.message) };
  links.set(path, { url: data.signedUrl, expiresAt: Date.now() + (LINK_SECONDS - 300) * 1000 });
  return { url: data.signedUrl };
}
