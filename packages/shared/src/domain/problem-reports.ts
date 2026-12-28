/**
 * Post-delivery problem reports (F7.4 disputes, decided 2026-12-28). A customer reports a wrong or missing item,
 * damage or an overcharge on an errand they received; ops looks at the receipt, the drop-off photo and the chat,
 * and closes it with what happened. The errand stays `delivered`: a report is a case row next to it, so finance,
 * earnings and the customer's track record are not touched.
 *
 * Norte holds none of the customer's money (they paid the rider at the door), so closing a report moves no money:
 * "the rider refunded the customer" is recorded as what happened, with the amount.
 *
 * The server enforces these in `20260114090000_errand_problem_reports.sql` (`customer_report_problem`,
 * `admin_resolve_problem_report`); the apps use them to say so first.
 */
import { PHASE1_BOGO } from "../config/pilot-bogo";
import { ErrandStatus } from "./enums";

/** Private bucket; the customer uploads to their own folder before the report exists. */
export const PROBLEM_PHOTOS_BUCKET = "errand-problem-photos";

export function problemPhotoPath(customerId: string, fileId: string): string {
  return `${customerId}/${fileId}.jpg`;
}

export const PROBLEM_REPORTS = {
  /** Hours after delivery the customer can still report (mirrored in `customer_report_problem`). */
  windowHours: PHASE1_BOGO.problemReportWindowHours,
  /** Photos per report (mirrored in `customer_report_problem` and the table check). */
  photosMax: 3,
  noteMinChars: 5,
  noteMaxChars: 500,
  /** Ops' closing note (mirrored in `admin_resolve_problem_report`). */
  resolutionMinChars: 10,
  resolutionMaxChars: 500,
} as const;

export const ProblemKind = {
  MissingItem: "missing_item",
  WrongItem: "wrong_item",
  Damaged: "damaged",
  Overcharged: "overcharged",
  Other: "other",
} as const;
export type ProblemKind = (typeof ProblemKind)[keyof typeof ProblemKind];

export const PROBLEM_KINDS: readonly { value: ProblemKind; label: string; hint: string }[] = [
  { value: ProblemKind.MissingItem, label: "Something is missing", hint: "An item you asked for didn't arrive." },
  { value: ProblemKind.WrongItem, label: "Wrong item", hint: "You got something other than what you asked for." },
  { value: ProblemKind.Damaged, label: "Damaged or spoiled", hint: "It arrived broken, spilled or spoiled." },
  { value: ProblemKind.Overcharged, label: "I paid too much", hint: "What you paid doesn't match the receipt." },
  { value: ProblemKind.Other, label: "Something else", hint: "Tell us what happened." },
];

export function isProblemKind(value: unknown): value is ProblemKind {
  return typeof value === "string" && PROBLEM_KINDS.some((k) => k.value === value);
}

export function problemKindLabel(kind: string): string {
  return PROBLEM_KINDS.find((k) => k.value === kind)?.label ?? "Problem";
}

export const ProblemOutcome = {
  /** The rider gave the customer money back (amount recorded). */
  RiderRefunded: "rider_refunded",
  /** The rider brought the missing or right item. */
  RiderFixed: "rider_fixed",
  /** Ops checked and found nothing wrong. */
  NoFaultFound: "no_fault_found",
  /** The customer was mistaken (e.g. the item was in another bag). */
  CustomerMistake: "customer_mistake",
} as const;
export type ProblemOutcome = (typeof ProblemOutcome)[keyof typeof ProblemOutcome];

export const PROBLEM_OUTCOMES: readonly { value: ProblemOutcome; label: string; customerLabel: string }[] = [
  { value: ProblemOutcome.RiderRefunded, label: "Rider refunded the customer", customerLabel: "Your rider paid you back" },
  { value: ProblemOutcome.RiderFixed, label: "Rider brought the right item", customerLabel: "Your rider brought the right item" },
  { value: ProblemOutcome.NoFaultFound, label: "No fault found", customerLabel: "We checked and found no problem" },
  { value: ProblemOutcome.CustomerMistake, label: "Customer was mistaken", customerLabel: "Sorted out with you" },
];

export function isProblemOutcome(value: unknown): value is ProblemOutcome {
  return typeof value === "string" && PROBLEM_OUTCOMES.some((o) => o.value === value);
}

export function problemOutcomeLabel(outcome: string, audience: "ops" | "customer" = "ops"): string {
  const found = PROBLEM_OUTCOMES.find((o) => o.value === outcome);
  if (!found) return "Closed";
  return audience === "customer" ? found.customerLabel : found.label;
}

export type ProblemReportStatus = "open" | "resolved";

/** When the window closes, or null if the errand has no delivery time. */
export function problemReportDeadline(deliveredAt: Date | string | null): Date | null {
  if (deliveredAt == null) return null;
  const t = new Date(deliveredAt).getTime();
  if (!Number.isFinite(t)) return null;
  return new Date(t + PROBLEM_REPORTS.windowHours * 60 * 60 * 1000);
}

/** A delivered errand with no report yet, inside the window since delivery. */
export function canReportProblem(input: {
  status: string;
  deliveredAt: Date | string | null;
  hasReport: boolean;
  now?: Date;
}): boolean {
  if (input.status !== ErrandStatus.Delivered || input.hasReport) return false;
  const deadline = problemReportDeadline(input.deliveredAt);
  if (deadline == null) return false;
  return (input.now ?? new Date()).getTime() <= deadline.getTime();
}

export type ProblemReportInput = {
  kind: ProblemKind;
  note: string;
  /** Overcharged only: how much the customer says they paid too much. */
  amountCentavos: number | null;
};

/** What will be sent, or why it can't be. The amount is kept only for an overcharge. */
export function checkProblemReport(input: {
  kind: string | null;
  note: string;
  amountCentavos: number | null;
}): { report: ProblemReportInput; error?: undefined } | { error: string } {
  if (!isProblemKind(input.kind)) return { error: "Choose what went wrong." };
  const note = input.note.trim();
  const length = [...note].length;
  if (length < PROBLEM_REPORTS.noteMinChars) return { error: "Tell us a little about what happened." };
  if (length > PROBLEM_REPORTS.noteMaxChars) {
    return { error: `Keep it under ${PROBLEM_REPORTS.noteMaxChars} characters.` };
  }
  let amountCentavos: number | null = null;
  if (input.kind === ProblemKind.Overcharged) {
    if (input.amountCentavos == null || !Number.isInteger(input.amountCentavos) || input.amountCentavos <= 0) {
      return { error: "Enter how much too much you paid." };
    }
    amountCentavos = input.amountCentavos;
  }
  return { report: { kind: input.kind, note, amountCentavos } };
}

/** Ops' closing: a refund needs its amount (and only a refund has one), and a note. */
export function checkProblemResolution(input: {
  outcome: string | null;
  refundedCentavos: number | null;
  note: string;
}): { error?: string } {
  if (!isProblemOutcome(input.outcome)) return { error: "Choose what happened." };
  const refunded = input.outcome === ProblemOutcome.RiderRefunded;
  if (refunded && (input.refundedCentavos == null || !Number.isInteger(input.refundedCentavos) || input.refundedCentavos <= 0)) {
    return { error: "Enter how much the rider paid back." };
  }
  if (!refunded && input.refundedCentavos != null) return { error: "Only a refund has an amount." };
  const length = [...input.note.trim()].length;
  if (length < PROBLEM_REPORTS.resolutionMinChars) {
    return { error: `Give a reason of at least ${PROBLEM_REPORTS.resolutionMinChars} characters.` };
  }
  if (length > PROBLEM_REPORTS.resolutionMaxChars) {
    return { error: `Keep the reason under ${PROBLEM_REPORTS.resolutionMaxChars} characters.` };
  }
  return {};
}
