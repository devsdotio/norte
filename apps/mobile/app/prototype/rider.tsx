import { VehicleTier } from "@norte/shared";
import { router, type Href } from "expo-router";
import { useEffect, useRef, useState } from "react";

import { homeState } from "@/features/rider/home-state";
import { RiderHomeView } from "@/features/rider/RiderHomeView";
import type { ErrandRow } from "@/lib/errands";
import { sampleErrandCustomer, sampleIncomingJobs } from "@/prototype/mocks";

/** Rider home with sample data: offline, then waiting, then a new request. Nothing is sent anywhere. */
export default function RiderPrototype() {
  const [online, setOnline] = useState(false);
  const [goingOnline, setGoingOnline] = useState(false);
  const [incoming, setIncoming] = useState<ErrandRow[]>([]);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [refreshing, setRefreshing] = useState(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const later = (ms: number, fn: () => void) => {
    timers.current.push(setTimeout(fn, ms));
  };
  useEffect(() => {
    const tick = setInterval(() => setNowMs(Date.now()), 1000);
    return () => {
      clearInterval(tick);
      timers.current.forEach(clearTimeout);
    };
  }, []);

  const openJobs = () => router.push("/prototype/jobs" as Href);

  return (
    <RiderHomeView
      tier={VehicleTier.MotoFleet}
      online={online}
      state={homeState({ incoming, active: [], online, nowMs })}
      morePicks={Math.max(0, incoming.length - 1)}
      nowMs={nowMs}
      customerFor={(job) => sampleErrandCustomer(job.goodsCapCentavos)}
      actingId={null}
      jobError={() => null}
      onAccept={openJobs}
      onDecline={(job) => setIncoming((prev) => prev.filter((j) => j.id !== job.id))}
      onOpenJobs={openJobs}
      stop={null}
      credit={{ availableCentavos: 30_000, heldCentavos: 0, minOnlineCentavos: 20_000, pendingTopupCentavos: 0 }}
      onFix={() => undefined}
      goingOnline={goingOnline}
      onGoOnline={() => {
        setGoingOnline(true);
        later(700, () => {
          setGoingOnline(false);
          setOnline(true);
        });
        later(4000, () => setIncoming(sampleIncomingJobs(Date.now())));
      }}
      earnings={{ today: { earnedCentavos: 24_500, jobs: 4 }, week: { earnedCentavos: 131_000, jobs: 21 } }}
      onOpenPast={openJobs}
      error={null}
      locationProblem={null}
      servicesOff={false}
      onOpenAccount={() => undefined}
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        later(700, () => setRefreshing(false));
      }}
    />
  );
}
