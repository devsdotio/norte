import { AppHeader, StepProgress } from "@/components/kit";

export const ONBOARDING_STEPS = ["Vehicle", "Profile", "Documents", "Unit", "Review"] as const;
export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

type OnboardingHeaderProps = {
  step: OnboardingStep;
  title: string;
  onBack?: () => void;
};

/** Dark header for every rider-registration screen, with the 5-step tracker. */
export function OnboardingHeader({ step, title, onBack }: OnboardingHeaderProps) {
  const index = ONBOARDING_STEPS.indexOf(step);
  return (
    <AppHeader
      eyebrow={`Rider registration · Step ${index + 1} of ${ONBOARDING_STEPS.length}`}
      title={title}
      onBack={onBack}
    >
      <StepProgress steps={ONBOARDING_STEPS} current={index} />
    </AppHeader>
  );
}
