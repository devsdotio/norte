import { CUSTOMER_PRIVACY_VERSION } from "@norte/shared";
import { describe, expect, it, vi } from "vitest";

vi.mock("./supabase", () => ({ supabase: {} }));
vi.mock("@/prototype/backend", () => ({}));
vi.mock("@/prototype/mode", () => ({ PROTOTYPE_MODE: false }));

import { needsProfileStep, profileGate } from "./customer-profile";

describe("needsProfileStep", () => {
  it("asks a new customer for a name and consent", () => {
    expect(needsProfileStep({ displayName: "", privacyVersion: null })).toEqual({
      name: true,
      consent: true,
    });
  });

  it("treats a blank name as missing", () => {
    expect(
      needsProfileStep({ displayName: "   ", privacyVersion: CUSTOMER_PRIVACY_VERSION }),
    ).toEqual({ name: true, consent: false });
  });

  it("asks a named rider account only for consent", () => {
    expect(needsProfileStep({ displayName: "Juan Dela Cruz", privacyVersion: null })).toEqual({
      name: false,
      consent: true,
    });
  });

  it("asks nothing once named and the current notice is accepted", () => {
    expect(
      needsProfileStep({ displayName: "Maria", privacyVersion: CUSTOMER_PRIVACY_VERSION }),
    ).toEqual({ name: false, consent: false });
  });

  it("asks for consent again after the notice changes", () => {
    expect(needsProfileStep({ displayName: "Maria", privacyVersion: "2000-01-01" })).toEqual({
      name: false,
      consent: true,
    });
  });

  it("keeps an empty name after a consent-only save as a missing name", () => {
    expect(
      needsProfileStep({ displayName: "", privacyVersion: CUSTOMER_PRIVACY_VERSION }),
    ).toEqual({ name: true, consent: false });
  });
});

describe("profileGate", () => {
  it("waits while the profile is loading", () => {
    expect(profileGate({ loading: true, profile: null })).toEqual({ kind: "loading" });
  });

  it("decides no step for a profile that couldn't be read", () => {
    expect(profileGate({ loading: false, profile: null })).toEqual({ kind: "unknown" });
  });

  it("asks for name and consent when the row has neither", () => {
    expect(
      profileGate({ loading: false, profile: { displayName: "", privacyVersion: null, onHold: false } }),
    ).toEqual({ kind: "step", name: true, consent: true });
  });

  it("asks nothing once the profile is complete", () => {
    expect(
      profileGate({
        loading: false,
        profile: { displayName: "Maria", privacyVersion: CUSTOMER_PRIVACY_VERSION, onHold: false },
      }),
    ).toEqual({ kind: "step", name: false, consent: false });
  });
});
