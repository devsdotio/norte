import { VehicleTier } from "@norte/shared";
import { router, type Href } from "expo-router";
import { useEffect, useRef, useState } from "react";

import { homeState } from "@/features/rider/home-state";
import { DeclineJobDialog } from "@/features/rider/DeclineJobDialog";
import { RiderHomeView } from "@/features/rider/RiderHomeView";
import type { ErrandRow } from "@/lib/errands";
import { acceptedJob } from "@/prototype/accepted";
import { sampleErrandCustomer, sampleIncomingJobs } from "@/prototype/mocks";

/** Rider home with sample data: offline, then waiting, then a new request. Nothing is sent anywhere. */
export default function RiderPrototype() {
  const [online, setOnline] = useState(false);
  const [goingOnline, setGoingOnline] = useState(false);
  const [incoming, setIncoming] = useState<ErrandRow[]>([]);
  // Accepting on Home works here, like the live app: the pick becomes the job in hand, then "Open job" takes it to Jobs.
  const [active, setActive] = useState<ErrandRow[]>([]);
  const [actingId, setActingId] = useState<string | null>(null);
  const [declining, setDeclining] = useState<ErrandRow | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [refreshing, setRefreshing] = useState(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const later = (ms: number, fn: () => void) => {
    timers.current.push(setTimeout(fn, ms));
  };
  useEffect(() => {
    const pending = timers.current;
    const tick = setInterval(() => setNowMs(Date.now()), 1000);
    return () => {
      clearInterval(tick);
      pending.forEach(clearTimeout);
    };
  }, []);

  const openJobs = () =>
    router.push((active[0] ? `/prototype/jobs?accepted=${active[0].id}` : "/prototype/jobs") as Href);

  return (
    <>
    <DeclineJobDialog
      job={declining}
      busy={false}
      onSubmit={() => {
        const job = declining;
        setDeclining(null);
        if (job) setIncoming((prev) => prev.filter((j) => j.id !== job.id));
      }}
      onClose={() => setDeclining(null)}
    />
    <RiderHomeView
      tier={VehicleTier.MotoFleet}
      online={online}
      state={homeState({ incoming, active, online, nowMs })}
      morePicks={Math.max(0, incoming.length - 1)}
      nowMs={nowMs}
      customerFor={(job) => sampleErrandCustomer(job.goodsCapCentavos)}
      actingId={actingId}
      jobError={() => null}
      onAccept={(job) => {
        setActingId(job.id);
        later(700, () => {
          setIncoming((prev) => prev.filter((j) => j.id !== job.id));
          setActive([acceptedJob(job)]);
          setActingId(null);
        });
      }}
      onDecline={(job) => setDeclining(job)}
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
      onGoOffline={() => {
        setIncoming([]);
        setOnline(false);
      }}
      earnings={{ today: { earnedCentavos: 24_500, jobs: 4 }, week: { earnedCentavos: 131_000, jobs: 21 }, days: [21_000, 38_500, 17_500, 29_500, 24_500, 0, 0], weekday: 4 }}
      onOpenPast={openJobs}
      error={null}
      locationProblem={null}
      shopNeedsCash={false}
      servicesOff={false}
      onOpenAccount={() => undefined}
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        later(700, () => setRefreshing(false));
      }}
    />
    </>
  );
}
