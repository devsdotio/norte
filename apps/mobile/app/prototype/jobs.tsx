import {
  ErrandStatus,
  doorGoodsCentavos,
  doorSettlementDueCentavos,
  nextRiderStatus,
  phpToCentavos,
  type PinKind,
  isOverGoodsCap,
} from "@norte/shared";
import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";

import { RiderJobsView, type JobsTab } from "@/features/rider/RiderJobsView";
import { overCapConfirmMessage } from "@/features/rider/over-cap";
import { confirmAction } from "@/lib/confirm";
import type { ErrandRow } from "@/lib/errands";
import { sampleErrandCustomer, sampleIncomingJobs } from "@/prototype/mocks";

/** Rider jobs with sample data: live countdowns and every job stage, all local. */
export default function JobsPrototype() {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [jobs, setJobs] = useState<ErrandRow[]>(() => sampleIncomingJobs(Date.now()));
  const [activeJobs, setActiveJobs] = useState<ErrandRow[]>([]);
  const [actingId, setActingId] = useState<string | null>(null);
  const [receiptAmount, setReceiptAmount] = useState("");
  const [photo, setPhoto] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [receiptGoods, setReceiptGoods] = useState(0);
  const [cash, setCash] = useState("");
  const [busy, setBusy] = useState(false);
  // One message, shown on the card it is about.
  const [problem, setProblem] = useState<{ id: string; text: string } | null>(null);
  const [tab, setTab] = useState<JobsTab>("current");
  const [done, setDone] = useState<{ text: string } | null>(null);
  const [dropoffPhoto, setDropoffPhoto] = useState(false);
  const [reported, setReported] = useState<PinKind[]>([]);
  const [pinJob, setPinJob] = useState<ErrandRow | null>(null);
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

  // Goods are collected at the door only on a rider-fronted Pabili.
  const doorGoods = (job: ErrandRow) =>
    doorGoodsCentavos({ kind: job.kind, settlementMode: job.settlementMode, goodsCentavos: receiptGoods });
  const due = (job: ErrandRow) =>
    doorSettlementDueCentavos({ goodsCentavos: doorGoods(job), deliveryFeeCentavos: job.deliveryFeeCentavos, serviceFeeCentavos: job.serviceFeeCentavos });

  function act(job: ErrandRow, fn: () => void) {
    setActingId(job.id);
    setProblem(null);
    later(700, () => {
      setActingId(null);
      fn();
    });
  }

  return (
    <RiderJobsView
      jobs={jobs}
      activeJobs={activeJobs}
      tab={tab}
      onTab={setTab}
      refreshing={false}
      error={null}
      errorFor={(job) => (problem?.id === job.id ? problem.text : null)}
      done={done}
      earnings={{ today: { earnedCentavos: 24_500, jobs: 4 }, week: { earnedCentavos: 131_000, jobs: 21 } }}
      past={{ jobs: [], error: null, loading: false, more: false, onMore: () => undefined, onRetry: () => undefined }}
      nowMs={nowMs}
      actingId={actingId}
      onBack={() => router.back()}
      onReload={() => setJobs(sampleIncomingJobs(Date.now()))}
      onAccept={(job) =>
        act(job, () => {
          setJobs((prev) => prev.filter((j) => j.id !== job.id));
          setActiveJobs((prev) => [...prev, { ...job, status: ErrandStatus.Confirmed, confirmExpiresAt: null }]);
        })
      }
      onDecline={(job) => act(job, () => setJobs((prev) => prev.filter((j) => j.id !== job.id)))}
      onAdvance={(job) =>
        act(job, () => {
          const next = nextRiderStatus(job.status, job.kind);
          if (next) setActiveJobs((prev) => prev.map((j) => (j.id === job.id ? { ...j, status: next } : j)));
        })
      }
      receiptFor={(job) => ({
        amount: receiptAmount,
        onAmount: setReceiptAmount,
        photoAttached: photo,
        onDone: () => {
          setPhoto(true);
          setSheetOpen(true);
        },
        onRetake: () => setPhoto(true),
        sheetOpen: sheetOpen && job.status === ErrandStatus.Purchasing,
        onClose: () => setSheetOpen(false),
        // F6.5 stand-in: no customer to answer here, so it only says it was sent.
        onAskApproval: () => {
          setSheetOpen(false);
          setProblem({ id: job.id, text: "Sent. The customer is asked to approve the new total." });
        },
        busy,
        onSubmit: async () => {
          const n = Number.parseFloat(receiptAmount.replace(/,/g, ""));
          if (!Number.isFinite(n) || n <= 0) return setProblem({ id: job.id, text: "Enter the total printed on the receipt." });
          if (!photo) return setProblem({ id: job.id, text: "Take a photo of the receipt first." });
          const cap = job.goodsCapCentavos;
          if (cap != null && isOverGoodsCap(phpToCentavos(n), cap)) {
            const sure = await confirmAction({
              title: "Over the new-customer limit",
              message: overCapConfirmMessage(cap),
              confirmLabel: "Submit receipt",
            });
            if (!sure) return;
          }
          setProblem(null);
          setBusy(true);
          later(800, () => {
            setBusy(false);
            setSheetOpen(false);
            setReceiptGoods(phpToCentavos(n));
            setActiveJobs((prev) => prev.map((j) => (j.id === job.id ? { ...j, status: ErrandStatus.InTransit } : j)));
          });
        },
      })}
      settleFor={(job) => ({
        dueCentavos: due(job),
        receiptGoodsCentavos: doorGoods(job),
        cash,
        onCash: setCash,
        busy,
        onSubmit: () => {
          const n = Number.parseFloat(cash.replace(/,/g, ""));
          if (!dropoffPhoto) return setProblem({ id: job.id, text: "Take the drop-off photo before you collect payment." });
          if (!Number.isFinite(n) || phpToCentavos(n) < due(job)) {
            return setProblem({ id: job.id, text: "Collect the full amount before completing." });
          }
          setProblem(null);
          setBusy(true);
          later(800, () => {
            setBusy(false);
            setActiveJobs((prev) => prev.filter((j) => j.id !== job.id));
            setCash("");
            setReceiptAmount("");
            setPhoto(false);
            setDropoffPhoto(false);
            setReported([]);
            setDone({ text: "Delivered." });
          });
        },
      })}
      dropoffFor={() => ({ photoTaken: dropoffPhoto, onTake: () => setDropoffPhoto(true), busy: false })}
      pinReportFor={(job) => ({ reported, onOpen: () => setPinJob(job) })}
      customerFor={(job) => sampleErrandCustomer(job.goodsCapCentavos)}
      pinDialog={{
        job: pinJob,
        reported,
        busy: false,
        onSubmit: (pin) => {
          setReported((prev) => [...prev, pin]);
          setPinJob(null);
        },
        onClose: () => setPinJob(null),
      }}
    />
  );
}
