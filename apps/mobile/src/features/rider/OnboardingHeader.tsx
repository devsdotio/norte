import type React from "react";

import { AppHeader, HeaderStrip, StepProgress, color } from "@/components/kit";

export const ONBOARDING_STEPS = ["Vehicle", "Profile", "Documents", "Unit", "Review"] as const;
export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

type OnboardingHeaderProps = {
  step: OnboardingStep;
  title: string;
  onBack?: () => void;
  /** Extra lines under the title that scroll away with it (review status). */
  children?: React.ReactNode;
};

/**
 * Header props for every rider-registration screen: spread into <AppScreen>.
 * The Back button and title scroll away; the 5-step tracker stays pinned
 * under the status bar so the rider always sees where they are.
 */
export function onboardingHeader({ step, title, onBack, children }: OnboardingHeaderProps) {
  const index = ONBOARDING_STEPS.indexOf(step);
  return {
    header: (
      <AppHeader eyebrow="Rider registration" tone="blue" title={title} onBack={onBack} attached>
        {children}
      </AppHeader>
    ),
    stickyHeader: (
      <HeaderStrip tone="blue">
        <StepProgress tone="blue" steps={ONBOARDING_STEPS} current={index} />
      </HeaderStrip>
    ),
    stickyColor: color.blue,
  };
}
