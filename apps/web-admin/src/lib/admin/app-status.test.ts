import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { EMPTY_APP_STATUS } from "@norte/shared";
import { describe, expect, it } from "vitest";

import { readAppStatus } from "./app-status";

describe("readAppStatus", () => {
  it("sanitises what Global Config holds", async () => {
    const result = await readAppStatus(async () => ({
      minAppVersion: "1.0.0",
      notice: { level: "info", message: "Hi" },
      extra: 1,
    }));
    expect(result).toEqual({
      ok: true,
      status: { minAppVersion: "1.0.0", notice: { level: "info", message: "Hi", riderMessage: null } },
    });
    expect(result.status).not.toHaveProperty("extra");
  });

  it("answers the empty status when Global Config can't be read", async () => {
    expect(
      await readAppStatus(async () => {
        throw new Error("no GLOBAL_CONFIG");
      }),
    ).toEqual({ status: EMPTY_APP_STATUS, ok: false });
  });

  it("answers the empty status when the item is missing", async () => {
    expect(await readAppStatus(async () => undefined)).toEqual({ status: EMPTY_APP_STATUS, ok: true });
  });

  it("the middleware leaves the route alone", () => {
    const middleware = readFileSync(fileURLToPath(new URL("../../middleware.ts", import.meta.url)), "utf8");
    expect(middleware).toContain("api/app-status");
  });
});
