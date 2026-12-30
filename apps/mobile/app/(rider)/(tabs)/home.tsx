import { Redirect, router, type Href } from "expo-router";

import { CashOnHandCard } from "@/features/rider/CashOnHandCard";
import { homeState, openPicks } from "@/features/rider/home-state";
import { RiderHomeView } from "@/features/rider/RiderHomeView";
import { useRiderWork } from "@/features/rider/rider-work";
import { confirmAction } from "@/lib/confirm";
import { useNow } from "@/lib/use-now";

/** Rider Home (F5.7): a new pick, the job in hand, or going online; under it, today. */
export default function RiderHomeScreen() {
  const work = useRiderWork();
  const now = useNow((work.incoming ?? []).length > 0);

  async function goOffline() {
    // With a job, rider-work asks its own question.
    const sure =
      (work.active ?? []).length > 0 ||
      (await confirmAction({
        title: "Go offline?",
        message: "Customers can't pick you until you go online again.",
        confirmLabel: "Go offline",
      }));
    if (sure) await work.toggleOnline();
  }

  if (work.area !== "home") return <Redirect href={"/(rider)/(tabs)/jobs"} />;

  return (
    <RiderHomeView
      tier={work.profile?.vehicleTier ?? null}
      online={work.online}
      state={homeState({ incoming: work.incoming, active: work.active, online: work.online, nowMs: now })}
      morePicks={openPicks(work.incoming, now).length - 1}
      nowMs={now}
      customerFor={(job) => work.customers[job.id] ?? null}
      actingId={work.actingId}
      jobError={(job) => work.jobErrors[job.id] ?? null}
      onAccept={(job) => void work.accept(job)}
      onDecline={(job) => void work.decline(job)}
      onOpenJobs={() => router.navigate("/(rider)/(tabs)/jobs")}
      stop={work.stop}
      credit={work.credit}
      onFix={work.fixBlock}
      goingOnline={work.busy === "online"}
      onGoOnline={() => void work.toggleOnline()}
      onGoOffline={() => void goOffline()}
      earnings={work.earnings}
      onOpenPast={() => router.navigate(`/(rider)/(tabs)/jobs?past=${Date.now()}` as Href)}
      error={work.loadError}
      locationProblem={work.locationProblem}
      offerBackgroundLocation={work.offerBackgroundLocation}
      onAllowBackgroundLocation={() => void work.allowBackgroundLocation()}
      servicesOff={work.profile != null && !work.profile.pabiliEnabled && !work.profile.padeliverEnabled}
      shopNeedsCash={work.profile?.pabiliEnabled === true && work.presence?.declaredCashCentavos === 0}
      onOpenAccount={() => router.navigate("/(rider)/(tabs)/rider-account")}
      refreshing={work.refreshing}
      onRefresh={() => void work.refresh()}
      cash={<CashOnHandCard brief />}
    />
  );
}
