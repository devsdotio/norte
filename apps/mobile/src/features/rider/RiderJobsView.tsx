import { PHASE1_BOGO } from "@norte/shared";
import { View } from "react-native";

import {
  AppHeader,
  AppScreen,
  Card,
  EmptyState,
  KitButton,
  Notice,
  Section,
  StatTile,
  space,
} from "@/components/kit";
import type { ErrandCustomer, ErrandRow } from "@/lib/errands";
import type { PinKind } from "@norte/shared";

import {
  ActiveJobCard,
  type DropoffForm,
  type PinReportForm,
  type ReceiptForm,
  type SellerProofView,
  type SettleForm,
} from "./ActiveJobCard";
import { PinReportDialog } from "./PinReportDialog";
import { secondsLeft } from "./catalog";
import { IncomingJobCard } from "./IncomingJobCard";

export type RiderJobsViewProps = {
  jobs: ErrandRow[] | null;
  activeJobs: ErrandRow[];
  loading: boolean;
  error: string | null;
  nowMs: number;
  actingId: string | null;
  onAccept: (job: ErrandRow) => void;
  onDecline: (job: ErrandRow) => void;
  onAdvance: (job: ErrandRow) => void;
  receiptFor: (job: ErrandRow) => ReceiptForm;
  settleFor: (job: ErrandRow) => SettleForm;
  dropoffFor: (job: ErrandRow) => DropoffForm;
  pinReportFor: (job: ErrandRow) => PinReportForm;
  /** F1.2 — the customer's name and track record per job, once loaded. */
  customerFor?: (job: ErrandRow) => ErrandCustomer | null;
  /** Padeliver seller-paid proof, when the customer added one. */
  sellerProofFor?: (job: ErrandRow) => SellerProofView | null;
  /** The job whose "Pin was wrong" dialog is open. */
  pinDialog: {
    job: ErrandRow | null;
    reported: PinKind[];
    busy: boolean;
    onSubmit: (pin: PinKind, note: string) => void;
    onClose: () => void;
  };
  onReload: () => void;
  onBack?: () => void;
};

/** Rider jobs, layout only. The screen in app/(rider)/jobs owns the data. */
export function RiderJobsView(p: RiderJobsViewProps) {
  const incomingCount = p.jobs?.length ?? 0;
  const confirmMinutes = PHASE1_BOGO.riderConfirmTimeoutSeconds / 60;

  return (
    <AppScreen
      refreshing={p.loading && p.jobs != null}
      onRefresh={p.onReload}
      header={
        <AppHeader eyebrow="Norte Rider" title="Jobs" onBack={p.onBack}>
          <View style={{ flexDirection: "row", gap: space.sm }}>
            <StatTile label="Waiting for you" value={String(incomingCount)} accent={incomingCount > 0} />
            <StatTile label="In progress" value={String(p.activeJobs.length)} />
          </View>
        </AppHeader>
      }
    >
      {p.error ? <Notice key="error">{p.error}</Notice> : null}

      {p.activeJobs.length > 0 ? (
        <Section key="active" title="In progress">
          <View style={{ gap: space.md }}>
            {p.activeJobs.map((job) => (
              <ActiveJobCard
                key={job.id}
                job={job}
                locked={p.actingId != null}
                advancing={p.actingId === job.id}
                onAdvance={() => p.onAdvance(job)}
                receipt={p.receiptFor(job)}
                settle={p.settleFor(job)}
                dropoff={p.dropoffFor(job)}
                pinReport={p.pinReportFor(job)}
                sellerProof={p.sellerProofFor?.(job) ?? null}
                customer={p.customerFor?.(job) ?? null}
              />
            ))}
          </View>
        </Section>
      ) : null}

      <Section
        key="incoming"
        title="Incoming"
        hint={`A customer picked you. Confirm within ${confirmMinutes} minutes or it goes back to them.`}
      >
        {p.jobs == null && (p.loading || !p.error) ? (
          <Card>
            <EmptyState icon="flash-outline" loading title="Loading jobs…" />
          </Card>
        ) : p.jobs == null ? (
          <Card>
            <EmptyState
              icon="cloud-offline-outline"
              title="Couldn't load your jobs"
              body="Check your connection, then try again."
              action={<KitButton variant="outline" icon="refresh" label="Try again" onPress={p.onReload} />}
            />
          </Card>
        ) : p.jobs.length === 0 ? (
          <Card>
            <EmptyState
              icon="flash-outline"
              title="No requests yet"
              body="Stay online and customers nearby can pick you. Pull down to check again."
            />
          </Card>
        ) : (
          <View style={{ gap: space.md }}>
            {p.jobs.map((job) => (
              <IncomingJobCard
                key={job.id}
                job={job}
                customer={p.customerFor?.(job) ?? null}
                remaining={secondsLeft(job.confirmExpiresAt, p.nowMs)}
                acting={p.actingId === job.id}
                locked={p.actingId != null}
                onAccept={() => p.onAccept(job)}
                onDecline={() => p.onDecline(job)}
              />
            ))}
          </View>
        )}
      </Section>
      <PinReportDialog key="pin-dialog" {...p.pinDialog} />
    </AppScreen>
  );
}
