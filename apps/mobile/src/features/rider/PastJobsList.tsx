import { riderEarnedCentavos, type EarningsSummary } from "@norte/shared";
import { StyleSheet, Text, View } from "react-native";

import { NorteArt } from "@/components/art";
import { Card, EmptyState, KitButton, ListRow, Notice, Section, color, space, type } from "@/components/kit";
import { pesoFromCentavos } from "@/features/shared/money";
import type { PastJob } from "@/lib/rider-earnings";

export type PastJobs = {
  /** null until first read. */
  jobs: PastJob[] | null;
  error: string | null;
  loading: boolean;
  /** More pages to read. */
  more: boolean;
  onMore: () => void;
  onRetry: () => void;
};

function jobCount(n: number): string {
  return `${n} ${n === 1 ? "job" : "jobs"}`;
}

function whenLabel(iso: string): string {
  return new Date(iso).toLocaleString("en-PH", {
    timeZone: "Asia/Manila",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/** What the rider earned today and this week, and each delivered job (F6.4). */
export function PastJobsList({ earnings, past }: { earnings: EarningsSummary | null; past: PastJobs }) {
  return (
    <View style={styles.sections}>
      <Section title="You earned" hint="Delivery fee, service fee and tips, less Norte's commission.">
        <Card flush>
          <ListRow
            icon="today-outline"
            label="Today"
            detail={earnings ? jobCount(earnings.today.jobs) : undefined}
            right={<Text style={styles.total}>{earnings ? pesoFromCentavos(earnings.today.earnedCentavos) : "—"}</Text>}
          />
          <ListRow
            icon="calendar-outline"
            label="This week"
            detail={earnings ? `${jobCount(earnings.week.jobs)} since Monday` : undefined}
            divider={false}
            right={<Text style={styles.total}>{earnings ? pesoFromCentavos(earnings.week.earnedCentavos) : "—"}</Text>}
          />
        </Card>
      </Section>

      <Section title="Delivered">
        {past.jobs == null ? (
          <Card>
            {past.error ? (
              <EmptyState
                icon="cloud-offline-outline"
                art={<NorteArt name="offline" size={160} label="" />}
                title="Couldn't load your past jobs"
                body={past.error}
                action={<KitButton variant="outline" icon="refresh" label="Try again" onPress={past.onRetry} />}
              />
            ) : (
              <EmptyState icon="receipt-outline" loading title="Loading past jobs…" />
            )}
          </Card>
        ) : past.jobs.length === 0 ? (
          <Card>
            <EmptyState
              icon="receipt-outline"
              art={<NorteArt name="empty" size={180} label="" />}
              title="No deliveries yet"
              body="Jobs you complete show here with what you earned."
            />
          </Card>
        ) : (
          <View style={styles.cards}>
            <Card flush>
              {past.jobs.map((job, i) => (
                <ListRow
                  key={job.errandId}
                  icon={job.kind === "padeliver" ? "cube-outline" : "basket-outline"}
                  label={job.description ?? (job.kind === "padeliver" ? "Delivery" : "Shop")}
                  detail={[whenLabel(job.createdAt), job.dropoffLandmark].filter(Boolean).join(" · ")}
                  divider={i < (past.jobs?.length ?? 0) - 1}
                  right={<Text style={styles.amount}>{pesoFromCentavos(riderEarnedCentavos(job))}</Text>}
                />
              ))}
            </Card>
            {past.error ? <Notice>{past.error}</Notice> : null}
            {past.more ? (
              <KitButton variant="outline" label="Show more" onPress={past.onMore} loading={past.loading} />
            ) : null}
          </View>
        )}
      </Section>
    </View>
  );
}

const styles = StyleSheet.create({
  sections: {
    gap: space.xxl,
  },
  cards: {
    gap: space.md,
  },
  total: {
    ...type.section,
    color: color.text,
  },
  amount: {
    ...type.label,
    color: color.text,
  },
});
