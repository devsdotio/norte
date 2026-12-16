import { PHASE1_BOGO, nextRiderStatus, type EarningsSummary } from "@norte/shared";
import { StyleSheet, Text, View } from "react-native";

import {
  AppHeader,
  AppScreen,
  Card,
  EmptyState,
  KitButton,
  ListRow,
  Notice,
  Section,
  StatusPill,
  color,
  space,
  type,
} from "@/components/kit";
import { pesoFromCentavos } from "@/features/shared/money";
import type { ErrandCustomer, ErrandRow } from "@/lib/errands";
import type { CreditSummary } from "@/lib/rider-credit";

import { ADVANCE_LABEL, STATUS_LABEL, secondsLeft } from "./catalog";
import { CustomerLine } from "./CustomerLine";
import type { HomeState } from "./home-state";
import { IncomingJobCard } from "./IncomingJobCard";
import { JobInfo } from "./JobInfo";
import { JobMap } from "./JobMap";
import { onlineBlockCopy, type OnlineBlock } from "./online-block";

export type RiderHomeViewProps = {
  /** null while the rider profile is loading. */
  tier: number | null;
  /** null until presence is read. */
  online: boolean | null;
  state: HomeState<ErrandRow>;
  /** Picks waiting besides the one shown. */
  morePicks: number;
  nowMs: number;
  customerFor: (job: ErrandRow) => ErrandCustomer | null;
  actingId: string | null;
  jobError: (job: ErrandRow) => string | null;
  onAccept: (job: ErrandRow) => void;
  onDecline: (job: ErrandRow) => void;
  onOpenJobs: () => void;
  /** Known before trying to go online: shown with its fix instead of "Go online". */
  stop: OnlineBlock | null;
  credit: CreditSummary | null;
  onFix: (reason: OnlineBlock) => void;
  goingOnline: boolean;
  onGoOnline: () => void;
  earnings: EarningsSummary | null;
  onOpenPast: () => void;
  error: string | null;
  locationProblem: string | null;
  /** Both services are off, so no job can reach this rider. */
  servicesOff: boolean;
  onOpenAccount: () => void;
  refreshing: boolean;
  onRefresh: () => void;
};

/** Rider Home, layout only: the one thing that matters now, then today. The screen in (rider)/(tabs)/home owns the data. */
export function RiderHomeView(p: RiderHomeViewProps) {
  return (
    <AppScreen
      refreshing={p.refreshing}
      onRefresh={p.onRefresh}
      header={
        <AppHeader
          brand
          eyebrow={p.tier != null ? `Tier ${p.tier} rider` : "Rider"}
          title={p.online == null ? "Getting your status…" : p.online ? "You're online" : "You're offline"}
        />
      }
    >
      {p.error ? <Notice key="error">{p.error}</Notice> : null}
      {p.locationProblem ? <Notice key="location">{`Customers can't see where you are. ${p.locationProblem}`}</Notice> : null}
      {p.servicesOff ? (
        <Card key="services" flush>
          <ListRow
            icon="alert-circle-outline"
            label="Your services are off"
            detail="Turn on Pabili or Padeliver to get jobs."
            divider={false}
            onPress={p.onOpenAccount}
          />
        </Card>
      ) : null}

      <View key="now">
        <Now {...p} />
      </View>

      <Section key="today" title="Today" action={{ label: "Past jobs", onPress: p.onOpenPast }}>
        <Card style={styles.today}>
          <Figure label="You earned" value={p.earnings ? pesoFromCentavos(p.earnings.today.earnedCentavos) : "—"} />
          <View style={styles.rule} />
          <Figure label="Jobs done" value={p.earnings ? String(p.earnings.today.jobs) : "—"} />
        </Card>
      </Section>
    </AppScreen>
  );
}

function Now(p: RiderHomeViewProps) {
  switch (p.state.kind) {
    case "loading":
      return (
        <Card>
          <EmptyState icon="flash-outline" loading title="Checking for jobs…" />
        </Card>
      );
    case "pick": {
      const job = p.state.job;
      return (
        <Section
          title="New request"
          hint="A customer picked you. Accept before the time runs out."
          action={p.morePicks > 0 ? { label: `${p.morePicks} more`, onPress: p.onOpenJobs } : undefined}
        >
          <IncomingJobCard
            job={job}
            main
            customer={p.customerFor(job)}
            remaining={secondsLeft(job.confirmExpiresAt, p.nowMs)}
            acting={p.actingId === job.id}
            locked={p.actingId != null}
            error={p.jobError(job)}
            onAccept={() => p.onAccept(job)}
            onDecline={() => p.onDecline(job)}
          />
        </Section>
      );
    }
    case "job": {
      const job = p.state.job;
      const next = nextRiderStatus(job.status, job.kind);
      // Receipt and cash have their own steps on the job; the rest is named like its button there.
      const step =
        job.status === "purchasing"
          ? "Photograph the receipt, then head out"
          : job.status === "in_transit"
            ? "Take the drop-off photo and collect the cash"
            : next
              ? (ADVANCE_LABEL[next] ?? null)
              : null;
      return (
        <Section title="Your job">
          <Card style={{ gap: space.md }}>
            <StatusPill tone="graphite" label={STATUS_LABEL[job.status] ?? job.status} />
            <Text style={styles.title} numberOfLines={2}>
              {job.description ?? (job.kind === "padeliver" ? "Padeliver request" : "Pabili request")}
            </Text>
            <View style={{ gap: space.sm }}>
              <CustomerLine customer={p.customerFor(job)} />
              <JobInfo icon="location-outline">{job.dropoffLandmark}</JobInfo>
              {step ? <JobInfo icon="arrow-forward-circle-outline">{`Next: ${step}`}</JobInfo> : null}
            </View>
            <JobMap job={job} navigate />
            <KitButton variant="accent" label="Open job" icon="arrow-forward" onPress={p.onOpenJobs} />
          </Card>
        </Section>
      );
    }
    case "waiting":
      return (
        <Card>
          <EmptyState
            icon="radio-outline"
            title="Waiting for a customer"
            body={`Customers near you can pick you now. Your phone buzzes when someone does. Keep Norte open: after ${PHASE1_BOGO.riderLocationMaxAgeMinutes} minutes closed, customers can't pick you.`}
          />
        </Card>
      );
    case "offline": {
      const stop = p.stop ? onlineBlockCopy(p.stop, p.credit) : null;
      const reason = p.stop;
      return (
        <Card>
          <EmptyState
            icon={stop?.icon ?? "power"}
            title={stop?.title ?? "Ready to ride?"}
            body={stop?.body ?? "Go online and customers near you can pick you."}
            action={
              stop && reason ? (
                <KitButton variant="accent" label={stop.fix} onPress={() => p.onFix(reason)} />
              ) : (
                <KitButton variant="accent" label="Go online" onPress={p.onGoOnline} loading={p.goingOnline} />
              )
            }
          />
        </Card>
      );
    }
  }
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.figure} accessible accessibilityLabel={`${label}: ${value}`}>
      <Text style={styles.figureLabel}>{label}</Text>
      <Text style={styles.figureValue} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  title: {
    ...type.title,
    fontSize: 19,
    lineHeight: 24,
    color: color.text,
  },
  today: {
    flexDirection: "row",
    gap: space.lg,
  },
  rule: {
    width: StyleSheet.hairlineWidth,
    backgroundColor: color.border,
  },
  figure: {
    flex: 1,
    minWidth: 0,
  },
  figureLabel: {
    ...type.caption,
    color: color.textMuted,
  },
  figureValue: {
    ...type.title,
    color: color.text,
    marginTop: space.xs,
  },
});
