import { describe, expect, it } from "vitest";

import { buildMultipartBody } from "./multipart";

describe("buildMultipartBody", () => {
  // The standard Request parser is what Deno uses in the kyc-upload function.
  // Node's FormData; the app's types describe React Native's, which has no `get`.
  type ParsedForm = { get(name: string): string | File | null };

  async function parse(fields: Record<string, string>, bytes: Uint8Array): Promise<ParsedForm> {
    const { body, contentType } = buildMultipartBody(fields, {
      field: "file",
      filename: "selfie.jpg",
      type: "image/jpeg",
      bytes,
    });
    return new Request("http://local/upload", {
      method: "POST",
      headers: { "content-type": contentType },
      body,
    }).formData() as unknown as Promise<ParsedForm>;
  }

  it("is read back by a standard form-data parser", async () => {
    // Include bytes that look like CR/LF and dashes to prove binary safety.
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 13, 10, 45, 45, 0, 255, 0xd9]);
    const form = await parse({ kind: "selfie" }, bytes);

    expect(form.get("kind")).toBe("selfie");
    const file = form.get("file") as File;
    expect(file.name).toBe("selfie.jpg");
    expect(file.type).toBe("image/jpeg");
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(bytes);
  });

  it("keeps a large file intact", async () => {
    const bytes = new Uint8Array(300_000).map((_, i) => (i * 31) % 256);
    const file = (await parse({ kind: "vehicle_or" }, bytes)).get("file") as File;
    expect(file.size).toBe(bytes.length);
    // Byte comparison: a deep toEqual over 300k elements takes seconds and times out under load.
    expect(Buffer.compare(Buffer.from(await file.arrayBuffer()), Buffer.from(bytes))).toBe(0);
  });

  it("uses a new boundary each time", () => {
    const file = { field: "file", filename: "a.jpg", type: "image/jpeg", bytes: new Uint8Array(1) };
    expect(buildMultipartBody({}, file).contentType).not.toBe(buildMultipartBody({}, file).contentType);
  });
});
