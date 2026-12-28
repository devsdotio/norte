"use server";

import type { ProblemOutcome } from "@norte/shared";
import { revalidatePath } from "next/cache";

import { answerBudgetRequest } from "@/lib/admin/budget-requests";
import { reviewMessageReport } from "@/lib/admin/errand-chat";
import { cancelErrandAsAdmin, resolveCancelCase } from "@/lib/admin/errands";
import { resolveHandoffReview } from "@/lib/admin/handoff-reviews";
import { reviewPinReport } from "@/lib/admin/pin-reports";
import { resolveProblemReport } from "@/lib/admin/problem-reports";
import { friendlyAdminError } from "@/lib/friendly-error";

/** Returned, not thrown: production server actions hide thrown messages. */
export type ErrandActionResult = { error?: string };

async function run(action: () => Promise<void>): Promise<ErrandActionResult> {
  try {
    await action();
    return {};
  } catch (e) {
    return { error: friendlyAdminError(e, "That didn't go through. Please try again.") };
  } finally {
    revalidatePath("/errands");
    revalidatePath("/");
    // Settling a case can add a no-show; pin reviews change the customer flag.
    revalidatePath("/customers");
  }
}

// Each call below authenticates in the errands library (`assertAdmin`).

/** Cancel an open errand with a reason (F7.4). */
export async function cancelErrandAction(errandId: string, note: string): Promise<ErrandActionResult> {
  return run(() => cancelErrandAsAdmin(errandId, note));
}

/** Close a "to settle" case with what happened to the goods. */
export async function resolveCancelCaseAction(
  caseId: string,
  outcome: string,
  paidBackCentavos: number | null,
  note: string,
  customerAtFault: boolean,
): Promise<ErrandActionResult> {
  return run(() => resolveCancelCase({ caseId, outcome, paidBackCentavos, note, customerAtFault }));
}

/** Close a "Pin was wrong" report (ADR-031). */
export async function reviewPinReportAction(reportId: string, note: string): Promise<ErrandActionResult> {
  return run(() => reviewPinReport(reportId, note));
}

/** Close a handoff review (spec 2026-12-19 §4.6). */
export async function resolveHandoffReviewAction(reviewId: string, note: string): Promise<ErrandActionResult> {
  return run(() => resolveHandoffReview(reviewId, note));
}

/** Close a customer's problem report on a delivered errand (F7.4). No money moves. */
export async function resolveProblemReportAction(input: {
  reportId: string;
  outcome: ProblemOutcome;
  refundedCentavos: number | null;
  riderAtFault: boolean;
  note: string;
}): Promise<ErrandActionResult> {
  return run(() => resolveProblemReport(input));
}

/** Close a reported chat message (F5.5). */
export async function reviewMessageReportAction(reportId: string, note: string): Promise<ErrandActionResult> {
  return run(() => reviewMessageReport(reportId, note));
}

/** Answer a rider's budget request for a customer who called (F6.5). */
export async function answerBudgetRequestAction(
  requestId: string,
  approve: boolean,
  note: string,
): Promise<ErrandActionResult> {
  return run(() => answerBudgetRequest(requestId, approve, note));
}
