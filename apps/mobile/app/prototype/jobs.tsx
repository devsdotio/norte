import { ErrandStatus, doorSettlementDueCentavos, nextRiderStatus, phpToCentavos, type PinKind } from "@norte/shared";
import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";

import { RiderJobsView } from "@/features/rider/RiderJobsView";
import type { ErrandRow } from "@/lib/errands";
import { sampleIncomingJobs } from "@/prototype/mocks";

/** Rider jobs with sample data: live countdowns and every job stage, all local. */
export default function JobsPrototype() {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [jobs, setJobs] = useState<ErrandRow[]>(() => sampleIncomingJobs(Date.now()));
  const [activeJobs, setActiveJobs] = useState<ErrandRow[]>([]);
  const [actingId, setActingId] = useState<string | null>(null);
  const [receiptAmount, setReceiptAmount] = useState("");
  const [photo, setPhoto] = useState(false);
  const [receiptGoods, setReceiptGoods] = useState(0);
  const [cash, setCash] = useState("");
  const [tip, setTip] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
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

  const tipCentavos = () => {
    const n = Number.parseFloat(tip.replace(/,/g, ""));
    return Number.isFinite(n) && n > 0 ? phpToCentavos(n) : 0;
  };
  const due = (job: ErrandRow) =>
    doorSettlementDueCentavos({ goodsCentavos: receiptGoods, deliveryFeeCentavos: job.deliveryFeeCentavos, serviceFeeCentavos: job.serviceFeeCentavos, tipCentavos: tipCentavos() });

  function act(job: ErrandRow, fn: () => void) {
    setActingId(job.id);
    setError(null);
    later(700, () => {
      setActingId(null);
      fn();
    });
  }

  return (
    <RiderJobsView
      jobs={jobs}
      activeJobs={activeJobs}
      loading={false}
      error={error}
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
        onAttach: () => setPhoto(true),
        busy,
        onSubmit: () => {
          const n = Number.parseFloat(receiptAmount.replace(/,/g, ""));
          if (!Number.isFinite(n) || n <= 0) return setError("Enter the total printed on the receipt.");
          if (!photo) return setError("Take a photo of the receipt first.");
          setError(null);
          setBusy(true);
          later(800, () => {
            setBusy(false);
            setReceiptGoods(phpToCentavos(n));
            setActiveJobs((prev) => prev.map((j) => (j.id === job.id ? { ...j, status: ErrandStatus.InTransit } : j)));
          });
        },
      })}
      settleFor={(job) => ({
        dueCentavos: due(job),
        receiptGoodsCentavos: receiptGoods,
        tipCentavos: tipCentavos(),
        cash,
        onCash: setCash,
        tip,
        onTip: setTip,
        busy,
        onSubmit: () => {
          const n = Number.parseFloat(cash.replace(/,/g, ""));
          if (!dropoffPhoto) return setError("Take the drop-off photo before you collect payment.");
          if (!Number.isFinite(n) || phpToCentavos(n) < due(job)) {
            return setError("Collect the full amount before completing.");
          }
          setError(null);
          setBusy(true);
          later(800, () => {
            setBusy(false);
            setActiveJobs((prev) => prev.filter((j) => j.id !== job.id));
            setCash("");
            setTip("");
            setReceiptAmount("");
            setPhoto(false);
            setDropoffPhoto(false);
            setReported([]);
          });
        },
      })}
      dropoffFor={() => ({ photoTaken: dropoffPhoto, onTake: () => setDropoffPhoto(true), busy: false })}
      pinReportFor={(job) => ({ reported, onOpen: () => setPinJob(job) })}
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
