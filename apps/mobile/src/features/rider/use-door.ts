import { ErrandStatus, wrongHandoffCodeMessage } from "@norte/shared";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";

import type { ErrandRow } from "@/lib/errands";
import {
  arriveAtDropoff,
  checkHandoffCode,
  fetchArrival,
  fetchHandoffCodeNeeded,
  flagHandoffProblem,
  settleWithoutCode,
} from "@/lib/handoff";
import { haptics } from "@/lib/haptics";
import { readRiderGps } from "@/lib/rider-location";

import type { DoorForm } from "./ActiveJobCard";
import type { HandoffFallbackChoice, HandoffFallbackDialogProps } from "./HandoffFallbackDialog";

type CodeState = DoorForm["codeState"];

/**
 * The rider at the door (ADR-050/051): "I'm here", the customer's handoff code, and "Can't get the code?".
 * The server checks everything; this keeps what the card shows.
 */
export function useDoor(opts: {
  activeJobs: ErrandRow[];
  /** The cash typed on the card, in centavos, or null when it isn't a valid amount yet. */
  cashCentavosFor: (job: ErrandRow) => number | null;
  cashLabelFor: (job: ErrandRow) => string | null;
  /** After "left with someone" completed the job. */
  onSettled: (job: ErrandRow) => Promise<void>;
}) {
  const router = useRouter();
  // Per job on its way: whether its receipt makes it a high-value order that needs the customer's code.
  const [needed, setNeeded] = useState<Record<string, boolean>>({});
  const [arrivals, setArrivals] = useState<Record<string, string | null>>({});
  const [arrivingId, setArrivingId] = useState<string | null>(null);
  const [arriveErrors, setArriveErrors] = useState<Record<string, string | null>>({});
  const [codes, setCodes] = useState<Record<string, string>>({});
  const [codeStates, setCodeStates] = useState<Record<string, CodeState>>({});
  const [codeMessages, setCodeMessages] = useState<Record<string, string | null>>({});
  const [reported, setReported] = useState<Set<string>>(new Set());
  const [fallbackJob, setFallbackJob] = useState<ErrandRow | null>(null);
  const [fallbackBusy, setFallbackBusy] = useState(false);
  const [fallbackError, setFallbackError] = useState<string | null>(null);

  // Whether each job on its way was already marked "I'm here" (after a restart, or on another phone).
  const delivering = opts.activeJobs.filter((j) => j.status === ErrandStatus.InTransit).map((j) => j.id);
  const unknown = delivering.filter((id) => !(id in arrivals)).join(",");
  useEffect(() => {
    if (!unknown) return;
    let live = true;
    for (const id of unknown.split(",")) {
      void fetchArrival(id).then((at) => live && setArrivals((prev) => (id in prev ? prev : { ...prev, [id]: at })));
      // Never undo `requireCode`: a slow read must not hide the code the server just asked for.
      void fetchHandoffCodeNeeded(id).then((on) => live && setNeeded((prev) => ({ ...prev, [id]: on || prev[id] === true })));
    }
    return () => {
      live = false;
    };
  }, [unknown]);

  async function onArrive(job: ErrandRow) {
    setArrivingId(job.id);
    setArriveErrors((prev) => ({ ...prev, [job.id]: null }));
    const gps = await readRiderGps({ precise: true });
    if (!gps.coords) {
      setArrivingId(null);
      haptics.error();
      setArriveErrors((prev) => ({ ...prev, [job.id]: gps.error ?? "We couldn't find your location. Try again." }));
      return;
    }
    const result = await arriveAtDropoff(job.id, gps.coords);
    setArrivingId(null);
    if ("error" in result) {
      haptics.error();
      setArriveErrors((prev) => ({ ...prev, [job.id]: result.error }));
      return;
    }
    haptics.success();
    setArrivals((prev) => ({ ...prev, [job.id]: result.arrivedAt }));
  }

  async function onCode(job: ErrandRow, code: string) {
    setCodes((prev) => ({ ...prev, [job.id]: code }));
    if (code.length < 4) {
      if (codeStates[job.id] === "wrong") setCodeStates((prev) => ({ ...prev, [job.id]: "idle" }));
      return;
    }
    setCodeStates((prev) => ({ ...prev, [job.id]: "checking" }));
    setCodeMessages((prev) => ({ ...prev, [job.id]: null }));
    const result = await checkHandoffCode(job.id, code);
    if ("error" in result) {
      setCodeStates((prev) => ({ ...prev, [job.id]: "idle" }));
      setCodeMessages((prev) => ({ ...prev, [job.id]: result.error }));
      return;
    }
    if (result.ok) {
      haptics.success();
      setCodeStates((prev) => ({ ...prev, [job.id]: "ok" }));
      return;
    }
    haptics.error();
    // Clear the boxes so the next try starts fresh; the red shake says this one was wrong.
    setCodes((prev) => ({ ...prev, [job.id]: "" }));
    setCodeStates((prev) => ({ ...prev, [job.id]: result.locked ? "locked" : "wrong" }));
    setCodeMessages((prev) => ({ ...prev, [job.id]: wrongHandoffCodeMessage(result.triesLeft, result.locked) }));
  }

  async function onFallback(choice: HandoffFallbackChoice) {
    const job = fallbackJob;
    if (!job) return;
    setFallbackBusy(true);
    setFallbackError(null);
    if (choice.kind === "left_with_someone") {
      const cash = opts.cashCentavosFor(job);
      if (cash == null) {
        setFallbackBusy(false);
        setFallbackError("Enter the cash you collected on the job card first.");
        return;
      }
      const result = await settleWithoutCode({
        errandId: job.id,
        cashCollectedCentavos: cash,
        receivedBy: choice.receivedBy,
        note: choice.note,
      });
      if (result.error) {
        setFallbackBusy(false);
        haptics.error();
        setFallbackError(result.error);
        return;
      }
      haptics.success();
      await opts.onSettled(job);
      setFallbackBusy(false);
      setFallbackJob(null);
      return;
    }
    const result = await flagHandoffProblem({ errandId: job.id, kind: choice.kind, note: choice.note });
    setFallbackBusy(false);
    if (result.error) {
      haptics.error();
      setFallbackError(result.error);
      return;
    }
    haptics.success();
    setReported((prev) => new Set(prev).add(job.id));
    setFallbackJob(null);
  }

  function doorFor(job: ErrandRow): DoorForm {
    return {
      arrivedAt: arrivals[job.id] ?? null,
      arriving: arrivingId === job.id,
      onArrive: () => void onArrive(job),
      arriveError: arriveErrors[job.id] ?? null,
      codeRequired: needed[job.id] === true,
      code: codes[job.id] ?? "",
      onCode: (code) => void onCode(job, code),
      codeState: codeStates[job.id] ?? "idle",
      codeMessage: codeMessages[job.id] ?? null,
      onOpenFallback: () => {
        setFallbackError(null);
        setFallbackJob(job);
      },
      reported: reported.has(job.id),
    };
  }

  const fallbackDialog: HandoffFallbackDialogProps = {
    job: fallbackJob,
    cashLabel: fallbackJob ? opts.cashLabelFor(fallbackJob) : null,
    busy: fallbackBusy,
    error: fallbackError,
    onSubmit: (choice) => void onFallback(choice),
    onMessage: () => {
      const job = fallbackJob;
      setFallbackJob(null);
      if (job) router.push(`/job-chat?errand=${job.id}`);
    },
    onClose: () => setFallbackJob(null),
  };

  /** The server asked for the code when completing: show the field even if the first check never got through. */
  const requireCode = (jobId: string) => setNeeded((prev) => ({ ...prev, [jobId]: true }));

  return { doorFor, fallbackDialog, requireCode };
}
