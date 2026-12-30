import { describe, expect, it } from "vitest";

import { PHASE1_BOGO } from "../config/pilot-bogo";
import {
  EMPTY_APP_STATUS,
  appStatusVerdict,
  compareAppVersions,
  parseAppStatus,
  type AppStatus,
} from "./app-status";

const withNotice = (riderMessage: string | null): AppStatus => ({
  minAppVersion: null,
  notice: { level: "info", message: "Customer text", riderMessage },
});

describe("parseAppStatus", () => {
  it("parses a full status", () => {
    expect(
      parseAppStatus({
        minAppVersion: "1.2.3",
        notice: { level: "outage", message: "  Norte is down.  ", riderMessage: "Settle later." },
      }),
    ).toEqual({
      minAppVersion: "1.2.3",
      notice: { level: "outage", message: "Norte is down.", riderMessage: "Settle later." },
    });
  });

  it("ignores a minimum version that isn't x.y.z", () => {
    for (const v of ["1.2", "v1.0.0", "1.0.0-beta", 120, ""]) {
      expect(parseAppStatus({ minAppVersion: v, notice: null }).minAppVersion).toBeNull();
    }
  });

  it("drops a notice without a usable message or level", () => {
    for (const notice of [{ level: "outage", message: "   " }, { level: "panic", message: "x" }, "down"]) {
      expect(parseAppStatus({ minAppVersion: "1.0.0", notice }).notice).toBeNull();
    }
  });

  it("treats a blank rider message as none", () => {
    expect(
      parseAppStatus({ notice: { level: "info", message: "Hi", riderMessage: "  " } }).notice?.riderMessage,
    ).toBeNull();
  });

  it("caps messages at 280 characters", () => {
    const long = "a".repeat(300);
    const parsed = parseAppStatus({ notice: { level: "info", message: long, riderMessage: long } });
    expect(parsed.notice?.message).toHaveLength(280);
    expect(parsed.notice?.riderMessage).toHaveLength(280);
  });

  it("returns the empty status for anything that isn't an object", () => {
    for (const value of [null, undefined, "x", [], 7]) {
      expect(parseAppStatus(value)).toEqual(EMPTY_APP_STATUS);
    }
  });
});

describe("compareAppVersions", () => {
  it("compares versions per number", () => {
    expect(compareAppVersions("0.0.10", "0.0.9")).toBe(1);
    expect(compareAppVersions("1.0.0", "1.0.0")).toBe(0);
    expect(compareAppVersions("0.9.9", "1.0.0")).toBe(-1);
  });
});

describe("appStatusVerdict", () => {
  const min = (minAppVersion: string): AppStatus => ({ minAppVersion, notice: null });

  it("blocks only below the minimum", () => {
    expect(appStatusVerdict(min("0.1.0"), "0.0.9", "customer").mustUpdate).toBe(true);
    expect(appStatusVerdict(min("0.1.0"), "0.1.0", "customer").mustUpdate).toBe(false);
    expect(appStatusVerdict(min("0.1.0"), "0.2.0", "rider").mustUpdate).toBe(false);
  });

  it("never blocks when the app version is unknown", () => {
    expect(appStatusVerdict(min("9.9.9"), null, "customer").mustUpdate).toBe(false);
    expect(appStatusVerdict(min("9.9.9"), "dev", "customer").mustUpdate).toBe(false);
  });

  it("gives riders their own message when there is one", () => {
    expect(appStatusVerdict(withNotice("Rider text"), "1.0.0", "rider").notice).toEqual({
      level: "info",
      message: "Rider text",
    });
    expect(appStatusVerdict(withNotice("Rider text"), "1.0.0", "customer").notice?.message).toBe("Customer text");
    expect(appStatusVerdict(withNotice("Rider text"), "1.0.0", null).notice?.message).toBe("Customer text");
    expect(appStatusVerdict(withNotice(null), "1.0.0", "rider").notice?.message).toBe("Customer text");
  });

  it("shows nothing for the empty status", () => {
    expect(appStatusVerdict(EMPTY_APP_STATUS, "1.0.0", "customer")).toEqual({ mustUpdate: false, notice: null });
  });
});

describe("PHASE1_BOGO app status numbers", () => {
  it("are the pilot values", () => {
    expect(PHASE1_BOGO.appStatusCheckSeconds).toBe(60);
    expect(PHASE1_BOGO.appStatusTimeoutMs).toBe(5000);
    expect(PHASE1_BOGO.appStatusNoticeMaxChars).toBe(280);
  });
});
