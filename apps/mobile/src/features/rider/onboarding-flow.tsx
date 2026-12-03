import {
  VehicleTier,
  type RiderIdentityInput,
  type VehicleDetailField,
} from "@norte/shared";
import { useRouter, type Href } from "expo-router";
import { createContext, useCallback, useContext, useMemo, useRef, type ReactNode } from "react";

import { useAuth } from "@/lib/auth-context";

import { ONBOARDING_STEPS, type OnboardingStep } from "./OnboardingHeader";

/**
 * What the rider typed on each registration step but may not have saved yet.
 * Kept in memory only, never on disk: it holds a government ID number.
 */
export type OnboardingDraft = {
  tier?: VehicleTier;
  identity?: RiderIdentityInput;
  vehicle?: Record<VehicleDetailField, string>;
  consent?: boolean;
};

type DraftStore = {
  get: () => OnboardingDraft;
  patch: (next: Partial<OnboardingDraft>) => void;
};

const DraftContext = createContext<DraftStore | null>(null);

/**
 * Wraps the registration stack so a step that is left and opened again (Back,
 * or "Update" from review) starts from what the rider last typed. A ref, not
 * state: typing must not re-render the other steps kept in the stack.
 */
export function OnboardingDraftProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const ref = useRef<{ userId: string | null; draft: OnboardingDraft }>({ userId, draft: {} });

  // Another account on this phone starts from an empty draft.
  if (ref.current.userId !== userId) {
    ref.current = { userId, draft: {} };
  }

  const store = useMemo<DraftStore>(
    () => ({
      get: () => ref.current.draft,
      patch: (next) => {
        ref.current.draft = { ...ref.current.draft, ...next };
      },
    }),
    [],
  );

  return <DraftContext.Provider value={store}>{children}</DraftContext.Provider>;
}

export function useOnboardingDraft(): DraftStore {
  const store = useContext(DraftContext);
  if (!store) throw new Error("useOnboardingDraft must be used inside OnboardingDraftProvider");
  return store;
}

const STEP_HREF: Record<OnboardingStep, Href> = {
  Vehicle: "/(rider)/onboarding/tier" as Href,
  Profile: "/(rider)/onboarding/profile" as Href,
  Documents: "/(rider)/onboarding/documents" as Href,
  Unit: "/(rider)/onboarding/vehicle" as Href,
  Review: "/(rider)/onboarding/review" as Href,
};

/** The step before `step`; Tier 1 has no Unit step. `null` on the first step. */
export function previousOnboardingStep(
  step: OnboardingStep,
  tier: VehicleTier | null | undefined,
): OnboardingStep | null {
  let i = ONBOARDING_STEPS.indexOf(step) - 1;
  if (ONBOARDING_STEPS[i] === "Unit" && tier === VehicleTier.MicroMobility) i -= 1;
  return i >= 0 ? (ONBOARDING_STEPS[i] ?? null) : null;
}

/**
 * Forward pushes, so the earlier steps stay mounted with their inputs. Back
 * always lands on the previous step, even when the app opened partway through
 * (the gate sends a returning rider straight to their next step).
 */
export function useOnboardingNav() {
  const router = useRouter();

  const goTo = useCallback((step: OnboardingStep) => router.push(STEP_HREF[step]), [router]);

  const backFrom = useCallback(
    (step: OnboardingStep, tier: VehicleTier | null | undefined) => {
      const previous = previousOnboardingStep(step, tier);
      if (previous) {
        router.dismissTo(STEP_HREF[previous]);
      } else if (router.canGoBack()) {
        router.back();
      }
    },
    [router],
  );

  /** Re-open an earlier step from review, keeping the stack in step order. */
  const editStep = useCallback(
    (step: OnboardingStep) => router.dismissTo(STEP_HREF[step]),
    [router],
  );

  return { goTo, backFrom, editStep };
}
