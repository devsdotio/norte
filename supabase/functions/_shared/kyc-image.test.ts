// Run: pnpm test:functions (node --test; Node 22.18+ strips the TypeScript).
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { type DecodedImage, JPEG_QUALITY, MAX_INPUT_BYTES, processKycImage } from "./kyc-image.ts";

/** A PNG header carrying the given size; the fake decoder never reads further. */
function png(width: number, height: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(24);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
}

/** A JPEG up to its SOF0 frame header. */
function jpeg(width: number, height: number): Uint8Array<ArrayBuffer> {
  return new Uint8Array([
    0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08,
    height >> 8, height & 0xff, width >> 8, width & 0xff,
    0x03, 0x01, 0x22, 0x00, 0x02, 0x11,
  ]);
}

const ENCODED = new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3]);

function codec(width: number, height: number) {
  const calls = { decoded: 0, resized: [] as { w: number; h: number }[], encoded: [] as unknown[] };
  const decode = async (): Promise<DecodedImage> => {
    calls.decoded += 1;
    return {
      bitmap: { width, height },
      resize: (size) => void calls.resized.push(size),
      getBuffer: async (mime, options) => {
        calls.encoded.push([mime, options]);
        return ENCODED;
      },
    };
  };
  return { decode, calls };
}

const file = (bytes: Uint8Array<ArrayBuffer>, name = "photo.jpg") => new File([bytes], name, { type: "image/jpeg" });

async function refusal(input: unknown, decode = codec(800, 600).decode) {
  const result = await processKycImage(input, decode);
  assert.equal(result.ok, false);
  return result as { ok: false; status: number; error: string };
}

describe("processKycImage", () => {
  it("accepts a PNG and re-encodes it to JPEG", async () => {
    const { decode, calls } = codec(800, 600);
    const result = await processKycImage(file(png(800, 600)), decode);

    assert.ok(result.ok);
    assert.deepEqual(result.bytes, ENCODED);
    assert.match(result.sha256, /^[0-9a-f]{64}$/);
    assert.deepEqual(calls.encoded, [["image/jpeg", { quality: JPEG_QUALITY }]]);
    assert.equal(JPEG_QUALITY, 82);
    assert.deepEqual(calls.resized, []);
  });

  it("accepts a JPEG", async () => {
    const result = await processKycImage(file(jpeg(800, 600)), codec(800, 600).decode);
    assert.ok(result.ok);
  });

  it("scales a decoded image down to 1600 px on the long edge", async () => {
    const { decode, calls } = codec(3200, 1600);
    await processKycImage(file(png(1600, 800)), decode);
    assert.deepEqual(calls.resized, [{ w: 1600, h: 800 }]);
  });

  it("refuses a missing or empty file", async () => {
    assert.equal((await refusal(null)).status, 400);
    assert.equal((await refusal("text")).status, 400);
    assert.equal((await refusal(file(new Uint8Array(0)))).status, 400);
  });

  it("refuses more than 4 MB without decoding", async () => {
    const { decode, calls } = codec(800, 600);
    const big = new Uint8Array(MAX_INPUT_BYTES + 1);
    big.set(png(800, 600));

    assert.equal(MAX_INPUT_BYTES, 4 * 1024 * 1024);
    assert.equal((await refusal(file(big), decode)).status, 413);
    assert.equal(calls.decoded, 0);
  });

  it("refuses a PDF disguised as a .jpg by sniffing the bytes", async () => {
    const { decode, calls } = codec(800, 600);
    const pdf = new TextEncoder().encode("%PDF-1.7\n1 0 obj << >> endobj");

    assert.equal((await refusal(file(pdf), decode)).status, 415);
    assert.equal(calls.decoded, 0);
  });

  it("refuses an oversized or unreadable header without decoding", async () => {
    const { decode, calls } = codec(800, 600);

    assert.equal((await refusal(file(png(1601, 600)), decode)).status, 413);
    assert.equal((await refusal(file(png(1600, 1201)), decode)).status, 413);
    assert.equal((await refusal(file(new Uint8Array([0xff, 0xd8, 0xff, 0xd9])), decode)).status, 415);
    assert.equal(calls.decoded, 0);
  });

  it("refuses an image the codec cannot decode", async () => {
    const result = await refusal(file(png(800, 600)), async () => {
      throw new Error("corrupt");
    });
    assert.equal(result.status, 415);
  });

  it("refuses an image under 320 px on the short edge", async () => {
    assert.equal((await refusal(file(png(800, 319)), codec(800, 319).decode)).status, 422);
  });
});
