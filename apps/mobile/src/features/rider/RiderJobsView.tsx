import { PHASE1_BOGO, type EarningsSummary, type PinKind, type RiderReleaseReason } from "@norte/shared";
import { StyleSheet, View } from "react-native";

import { NorteArt } from "@/components/art";
import {
  AppHeader,
  AppScreen,
  Card,
  Segmented,
  EmptyState,
  KitButton,
  Notice,
  Section,
  StatTile,
  space,
} from "@/components/kit";
import type { ErrandCustomer, ErrandRow } from "@/lib/errands";

import {
  ActiveJobCard,
  type DoorForm,
  type DropoffForm,
  type PinReportForm,
  type ReceiptForm,
  type ReleaseForm,
  type SellerProofView,
  type SettleForm,
} from "./ActiveJobCard";
import type { BudgetForm } from "./BudgetRequestForm";
import { secondsLeft } from "./catalog";
import { openPicks } from "./home-state";
import { IncomingJobCard } from "./IncomingJobCard";
import { RiderStatusChip } from "./RiderStatusChip";
import { PastJobsList, type PastJobs } from "./PastJobsList";
import { PinReportDialog } from "./PinReportDialog";
import { HandoffFallbackDialog, type HandoffFallbackDialogProps } from "./HandoffFallbackDialog";
import { ReleaseJobDialog } from "./ReleaseJobDialog";

export type JobsTab = "current" | "past";

export type RiderJobsViewProps = {
  tab: JobsTab;
  onTab: (tab: JobsTab) => void;
  jobs: ErrandRow[] | null;
  activeJobs: ErrandRow[];
  /** Online status for the header chip; null while it loads (no chip). */
  online?: boolean | null;
  refreshing: boolean;
  /** Couldn't load the jobs. Errors on one job show on its card (`errorFor`). */
  error: string | null;
  /** Good news after a delivery; a new object scrolls it into view. */
  done: { text: string } | null;
  nowMs: number;
  actingId: string | null;
  errorFor: (job: ErrandRow) => string | null;
  onAccept: (job: ErrandRow) => void;
  onDecline: (job: ErrandRow) => void;
  onAdvance: (job: ErrandRow) => void;
  receiptFor: (job: ErrandRow) => ReceiptForm;
  settleFor: (job: ErrandRow) => SettleForm;
  dropoffFor: (job: ErrandRow) => DropoffForm;
  /** ADR-050/051 — "I'm here" and the handoff code. */
  doorFor: (job: ErrandRow) => DoorForm;
  /** "Can't get the code?" (spec 2026-12-19 §4.6). */
  fallbackDialog?: HandoffFallbackDialogProps;
  pinReportFor: (job: ErrandRow) => PinReportForm;
  /** F6.5 — the budget box on a Pabili being bought with the rider's cash. */
  budgetFor?: (job: ErrandRow) => BudgetForm | undefined;
  /** F5.2 — "Can't do this job?" on a job given back before anything is in hand. */
  releaseFor?: (job: ErrandRow) => ReleaseForm;
  /** F1.2 — the customer's name and track record per job, once loaded. */
  customerFor?: (job: ErrandRow) => ErrandCustomer | null;
  /** Padeliver seller-paid proof, when the customer added one. */
  sellerProofFor?: (job: ErrandRow) => SellerProofView | null;
  /** The job whose "Can't do this job?" dialog is open. */
  releaseDialog?: {
    job: ErrandRow | null;
    busy: boolean;
    onSubmit: (reason: RiderReleaseReason) => void;
    onClose: () => void;
  };
  /** The job whose "Pin was wrong" dialog is open. */
  pinDialog: {
    job: ErrandRow | null;
    reported: PinKind[];
    busy: boolean;
    onSubmit: (pin: PinKind, note: string) => void;
    onClose: () => void;
  };
  earnings: EarningsSummary | null;
  past: PastJobs;
  onReload: () => void;
  onBack?: () => void;
};

/** Rider Jobs, layout only: what needs doing (new first, then in progress) and what's done. */
export function RiderJobsView(p: RiderJobsViewProps) {
  const waiting = openPicks(p.jobs, p.nowMs).length;

  return (
    <AppScreen
      pinHeader
      refreshing={p.refreshing}
      onRefresh={p.onReload}
      scrollToTopOn={p.done}
      header={
        <AppHeader
          tone="blue"
          compact
          eyebrow="Norte Rider"
          title="Jobs"
          onBack={p.onBack}
          right={p.online == null ? undefined : <RiderStatusChip online={p.online} />}
        >
          <View style={styles.row}>
            <StatTile tone="blue" icon="notifications-outline" label="Waiting for you" value={String(waiting)} accent={waiting > 0} />
            <StatTile tone="blue" icon="bicycle" label="In progress" value={String(p.activeJobs.length)} />
          </View>
        </AppHeader>
      }
    >
      {p.done ? (
        <Notice key="done" tone="info">
          {p.done.text}
        </Notice>
      ) : null}
      {p.error ? <Notice key="error">{p.error}</Notice> : null}

      <Segmented
        key="tabs"
        accessibilityLabel="Jobs"
        value={p.tab}
        onChange={p.onTab}
        segments={[
          { key: "current", label: "Current", count: (p.jobs?.length ?? 0) + p.activeJobs.length },
          { key: "past", label: "Past" },
        ]}
      />

      <View key="list">
        {p.tab === "past" ? <PastJobsList earnings={p.earnings} past={p.past} /> : <CurrentJobs {...p} />}
      </View>

      <PinReportDialog key="pin-dialog" {...p.pinDialog} />
      {p.releaseDialog ? <ReleaseJobDialog key="release-dialog" {...p.releaseDialog} /> : null}
      {p.fallbackDialog ? <HandoffFallbackDialog key="fallback-dialog" {...p.fallbackDialog} /> : null}
    </AppScreen>
  );
}

function CurrentJobs(p: RiderJobsViewProps) {
  const confirmMinutes = PHASE1_BOGO.riderConfirmTimeoutSeconds / 60;
  // Least time left first, then the ones that ran out. Only the first gets the coral button.
  const open = openPicks(p.jobs, p.nowMs);
  const firstPick = open[0]?.id;
  const picks = [...open, ...(p.jobs ?? []).filter((job) => !open.includes(job))];

  if (p.jobs == null) {
    return (
      <Card>
        {p.error ? (
          <EmptyState
            icon="cloud-offline-outline"
            art={<NorteArt name="offline" size={160} label="" />}
            title="Couldn't load your jobs"
            body="Check your connection, then try again."
            action={<KitButton variant="outline" icon="refresh" label="Try again" onPress={p.onReload} />}
          />
        ) : (
          <EmptyState icon="flash-outline" loading title="Loading jobs…" />
        )}
      </Card>
    );
  }

  if (p.jobs.length === 0 && p.activeJobs.length === 0) {
    return (
      <Card>
        <EmptyState
          icon="flash-outline"
          art={<NorteArt name="empty" size={180} label="" />}
          title="No requests yet"
          body={
            p.online === false
              ? "Go online on Home so customers nearby can pick you."
              : "Stay online and customers nearby can pick you. Pull down to check again."
          }
        />
      </Card>
    );
  }

  return (
    <View style={styles.sections}>
      {p.activeJobs.length > 0 ? (
        <Section title="In progress">
          <View style={styles.cards}>
            {p.activeJobs.map((job, i) => (
              <ActiveJobCard
                key={job.id}
                job={job}
                // One job at a time: the job in progress is the thing to do, before any new request.
                main={i === 0}
                locked={p.actingId != null}
                advancing={p.actingId === job.id}
                error={p.errorFor(job)}
                onAdvance={() => p.onAdvance(job)}
                receipt={p.receiptFor(job)}
                settle={p.settleFor(job)}
                dropoff={p.dropoffFor(job)}
                door={p.doorFor(job)}
                pinReport={p.pinReportFor(job)}
                release={p.releaseFor?.(job)}
                budget={p.budgetFor?.(job)}
                sellerProof={p.sellerProofFor?.(job) ?? null}
                customer={p.customerFor?.(job) ?? null}
              />
            ))}
          </View>
        </Section>
      ) : null}

      {p.jobs.length > 0 ? (
        <Section
          title="New"
          hint={
            p.activeJobs.length > 0
              ? "One job at a time: finish the job you have, then accept a new one."
              : `A customer picked you. Confirm within ${confirmMinutes} minutes or it goes back to them.`
          }
        >
          <View style={styles.cards}>
            {picks.map((job) => (
              <IncomingJobCard
                key={job.id}
                job={job}
                main={job.id === firstPick}
                customer={p.customerFor?.(job) ?? null}
                remaining={secondsLeft(job.confirmExpiresAt, p.nowMs)}
                acting={p.actingId === job.id}
                locked={p.actingId != null}
                busy={p.activeJobs.length > 0}
                error={p.errorFor(job)}
                onAccept={() => p.onAccept(job)}
                onDecline={() => p.onDecline(job)}
              />
            ))}
          </View>
        </Section>
      ) : null}

    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    gap: space.sm,
  },
  sections: {
    gap: space.xxl,
  },
  cards: {
    gap: space.md,
  },
});
