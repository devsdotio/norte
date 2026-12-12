import type { AppSide } from "@norte/shared";
import { useRouter } from "expo-router";

import { AuthShell } from "@/components/auth-shell";
import { SideChoice } from "@/components/side-choice";
import { useSide } from "@/lib/side-context";

/**
 * The first open (F1.14, ADR-044): order, or ride. The phone keeps the choice, so this shows once; the phone step
 * shows it from then on and has a link to change it.
 */
export default function WelcomeScreen() {
  const router = useRouter();
  const { setIntent } = useSide();

  function choose(side: AppSide) {
    setIntent(side);
    router.push("/(auth)/phone");
  }

  return (
    <AuthShell
      headline={"Every errand,\none local app."}
      tag="Pabili and Padeliver in Bogo City."
      heroArt="welcome"
      title="What brings you here?"
      subtitle="You can do both, and switch anytime."
    >
      <SideChoice onChoose={choose} />
    </AuthShell>
  );
}
