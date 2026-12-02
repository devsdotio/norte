/**
 * multipart/form-data built as plain bytes.
 *
 * Expo SDK 58 installs its own global `fetch`, which rejects React Native's
 * `{ uri, name, type }` FormData parts ("Unsupported FormDataPart
 * implementation"), and React Native's Blob cannot be created from bytes. A
 * Uint8Array body works with every fetch implementation.
 */
export type MultipartFile = {
  field: string;
  filename: string;
  type: string;
  bytes: Uint8Array;
};

function utf8(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

/** Field names and filenames come from our own code; quotes and line breaks are stripped anyway. */
function safe(value: string): string {
  return value.replace(/["\r\n]/g, "_");
}

export function buildMultipartBody(
  fields: Record<string, string>,
  file: MultipartFile,
  boundary = `----NorteBoundary${Math.random().toString(16).slice(2)}${Date.now().toString(16)}`,
): { body: Uint8Array; contentType: string } {
  const parts: Uint8Array[] = [];
  for (const [name, value] of Object.entries(fields)) {
    parts.push(
      utf8(`--${boundary}\r\nContent-Disposition: form-data; name="${safe(name)}"\r\n\r\n${value}\r\n`),
    );
  }
  parts.push(
    utf8(
      `--${boundary}\r\nContent-Disposition: form-data; name="${safe(file.field)}"; filename="${safe(file.filename)}"\r\n` +
        `Content-Type: ${safe(file.type)}\r\n\r\n`,
    ),
    file.bytes,
    utf8(`\r\n--${boundary}--\r\n`),
  );

  const body = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    body.set(part, offset);
    offset += part.length;
  }
  return { body, contentType: `multipart/form-data; boundary=${boundary}` };
}
