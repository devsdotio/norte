import {
  Bike,
  MapPin,
  CalendarClock,
  CalendarDays,
  Clock,
  Eye,
  HandCoins,
  Hash,
  History,
  type LucideIcon,
  PartyPopper,
  Percent,
  Phone,
  PiggyBank,
  ReceiptText,
  Repeat,
  Scissors,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Ticket,
  TicketPercent,
  UserRound,
  UserRoundPlus,
  Users,
  Wallet,
} from "lucide-react";

import { AdminHeader } from "@/components/admin/header";
import {
  BudgetControl,
  DisableCodeButton,
  NewCampaignControl,
  NewCodeControl,
  RewardRulesControl,
  VoidVoucherControl,
} from "@/components/promos/promo-forms";
import { Badge } from "@/components/ui/badge";
import { Card, CardTitle } from "@/components/ui/card";
import { Details, KeyFacts, Person, SheetSection } from "@/components/ui/details";
import { filterSelectClass } from "@/components/ui/field";
import { ListCard } from "@/components/ui/list-card";
import { DetailsSheet } from "@/components/ui/modal";
import { EmptyState, Notice } from "@/components/ui/notice";
import { SearchForm } from "@/components/ui/search-form";
import { TableFrame, rowActions, tableBody, tableHead } from "@/components/ui/table";
import { Tabs } from "@/components/ui/tabs";
import {
  fetchBudgetLimit,
  fetchCampaigns,
  fetchPromoCodes,
  fetchRewardReport,
  fetchRewardRules,
  searchVouchers,
  type AdminVoucherRow,
  type CampaignRow,
  type PromoCodeRow,
  type RewardReport,
  type RewardRules,
} from "@/lib/admin/promos";
import { formatPeso, manilaMonth, RULE_LABELS } from "@/lib/admin/promo-rows";
import { friendlyAdminError } from "@/lib/friendly-error";
import { cn, formatPhone } from "@/lib/utils";

export const metadata = { title: "Promos" };

const STATUSES = ["issued", "reserved", "spent", "expired", "void"] as const;
const STATUS_LABEL: Record<string, string> = {
  issued: "Not used yet",
  reserved: "On an order",
  spent: "Used",
  released: "Not used yet",
  expired: "Expired",
  void: "Voided",
};
const KIND_LABEL: Record<string, string> = {
  welcome: "Welcome",
  come_back: "Come back",
  every_tenth: "Every 10th",
  promo_code: "Promo code",
};
const KIND_ICON: Record<string, LucideIcon> = {
  welcome: UserRoundPlus,
  come_back: Repeat,
  every_tenth: Sparkles,
  promo_code: TicketPercent,
};
/** The voucher a rule belongs to, by its key; the rest are the limits. */
const ruleIcon = (key: string): LucideIcon =>
  key.startsWith("welcome")
    ? UserRoundPlus
    : key.startsWith("comeBack")
      ? Repeat
      : key.startsWith("everyTenth")
        ? Sparkles
        : ShieldCheck;
const peso = formatPeso;
const day = (iso: string) => new Date(iso).toLocaleDateString("en-PH", { month: "short", day: "numeric", timeZone: "Asia/Manila" });

/** "January 2027" for a budget month key. */
const monthName = (month: string) => new Date(month).toLocaleDateString("en-PH", { month: "long", year: "numeric", timeZone: "UTC" });

export default async function PromosPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[]; status?: string | string[] }>;
}) {
  const params = await searchParams;
  const q = typeof params.q === "string" && params.q.trim() ? params.q.trim() : null;
  const status = typeof params.status === "string" && (STATUSES as readonly string[]).includes(params.status) ? params.status : null;
  const month = manilaMonth();
  const nextMonth = manilaMonth(1);

  // Each part loads on its own: one failed read shows its notice, the rest of the page still works.
  const [reportR, codesR, campaignsR, vouchersR, rulesR, nextR] = await Promise.allSettled([
    fetchRewardReport(month),
    fetchPromoCodes(),
    fetchCampaigns(),
    searchVouchers(q, status),
    fetchRewardRules(),
    fetchBudgetLimit(nextMonth),
  ]);
  const failed = (r: PromiseSettledResult<unknown>, what: string) =>
    r.status === "rejected" ? friendlyAdminError(r.reason, `We couldn't load ${what}. Refresh the page to try again.`) : null;
  const report: RewardReport | null = reportR.status === "fulfilled" ? reportR.value : null;
  const codes: PromoCodeRow[] = codesR.status === "fulfilled" ? codesR.value : [];
  const campaigns: CampaignRow[] = campaignsR.status === "fulfilled" ? campaignsR.value : [];
  const vouchers: AdminVoucherRow[] = vouchersR.status === "fulfilled" ? vouchersR.value : [];
  const rules: RewardRules | null = rulesR.status === "fulfilled" ? rulesR.value : null;
  const loadError = failed(reportR, "the budget");

  const budget = report?.budget ?? { limit_centavos: 0, committed_centavos: 0, spent_centavos: 0 };
  const left = budget.limit_centavos - budget.committed_centavos - budget.spent_centavos;

  return (
    <>
      <AdminHeader
        section="Money"
        title="Promos"
        stats={
          loadError
            ? undefined
            : [
                { label: "Budget", icon: PiggyBank, value: peso(budget.limit_centavos), note: "this month (Manila)" },
                { label: "Promised", icon: HandCoins, value: peso(budget.committed_centavos), note: "vouchers not yet used" },
                { label: "Spent", icon: ReceiptText, value: peso(budget.spent_centavos), note: "paid to riders as credit" },
                { label: "Left", icon: Wallet, value: peso(Math.max(0, left)), note: left <= 0 ? "no new vouchers" : "for new vouchers", tone: left <= 0 ? "accent" : "default" },
              ]
        }
      />
      {loadError ? (
        <Notice tone="danger" title="Couldn't load the budget" className="mb-4">
          {loadError}
        </Notice>
      ) : null}
      {nextR.status === "fulfilled" && nextR.value === 0 ? (
        <Notice tone="warning" title={`No budget for ${monthName(nextMonth)} yet`} className="mb-4">
          Without one, no vouchers are given and promo codes stop from the 1st, and vouchers customers would have earned
          are not given later. Set it under Budget &amp; rules.
        </Notice>
      ) : null}

      <Tabs
        label="Promo sections"
        tabs={[
          {
            id: "budget",
            icon: <PiggyBank />,
            label: "Budget & rules",
            content: (
              <div className="grid items-start gap-4 lg:grid-cols-2">
                <Card>
                  <CardTitle icon={PiggyBank}>Reward budget</CardTitle>
                  <p className="mb-4 mt-1 text-xs text-ink-muted">
                    Norte pays every voucher in full: the rider gets the discount as credit. When the budget is used up,
                    no new vouchers are given and promo codes stop; vouchers already given still work and count against
                    the month they were given in.
                  </p>
                  <ul className="divide-y divide-line">
                    {[
                      { month, name: monthName(month), centavos: report ? budget.limit_centavos : null },
                      {
                        month: nextMonth,
                        name: monthName(nextMonth),
                        centavos: nextR.status === "fulfilled" ? nextR.value : null,
                      },
                    ].map((row) => (
                      <li key={row.month} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                        <div>
                          <p className="text-xs text-ink-muted">{row.name}</p>
                          <p className="text-section tabular-nums text-ink">
                            {row.centavos === null ? "Couldn't be loaded" : row.centavos === 0 ? "Not set" : peso(row.centavos)}
                          </p>
                        </div>
                        {row.centavos === null ? null : (
                          <BudgetControl month={row.month} monthName={row.name} initialCentavos={row.centavos} />
                        )}
                      </li>
                    ))}
                  </ul>
                </Card>
                <Card>
                  <div className="flex items-start justify-between gap-3">
                    <CardTitle icon={SlidersHorizontal}>Voucher rules</CardTitle>
                    {rules ? <RewardRulesControl zoneId={rules.zoneId} initial={rules.form} /> : null}
                  </div>
                  <p className="mb-4 mt-1 text-xs text-ink-muted">
                    For the vouchers Norte gives on its own. Outside a holiday campaign a voucher takes at most 40% of
                    the delivery fee.
                  </p>
                  {rules ? (
                    <Details items={RULE_LABELS.map(([key, label]) => [label, rules.form[key], ruleIcon(key)])} />
                  ) : (
                    <Notice tone="danger" title="Couldn't load the rules">
                      {failed(rulesR, "the rules") ?? "The Bogo zone isn't set up yet."}
                    </Notice>
                  )}
                </Card>
              </div>
            ),
          },
          {
            id: "codes",
            icon: <TicketPercent />,
            label: "Codes & campaigns",
            content: (
              <div className="grid gap-4">
                <ListCard
                  icon={TicketPercent}
                  title="Promo codes"
                  description="One use per customer. Codes are made by Norte and can't be guessed in order."
                  actions={<NewCodeControl campaigns={campaigns} />}
                  error={failed(codesR, "promo codes")}
                  empty={
                    codes.length === 0 ? (
                      <EmptyState art="empty" title="No promo codes yet">Make one and share it with customers.</EmptyState>
                    ) : null
                  }
                >
                  <TableFrame minWidth={760} label="Promo codes">
                    <thead className={tableHead}>
                      <tr>
                        <th>Code</th><th>Gives</th><th>Who</th><th>Until</th><th className="text-right">Used</th>
                        <th><span className="sr-only">Actions</span></th>
                      </tr>
                    </thead>
                    <tbody className={tableBody}>
                      {codes.map((c) => (
                        <tr key={c.id}>
                          <td>
                            <span className="inline-flex items-center gap-1.5 rounded-lg bg-info-soft px-2.5 py-1 font-mono font-semibold text-info-ink">
                              <TicketPercent aria-hidden className="h-3.5 w-3.5" />
                              {c.code}
                            </span>
                          </td>
                          <td className="font-semibold">{c.percentOff ? `${c.percentOff}% off, up to ${peso(c.faceCentavos)}` : `${peso(c.faceCentavos)} off`}</td>
                          <td><Badge tone={c.newCustomersOnly ? "info" : "neutral"} icon={c.newCustomersOnly ? Sparkles : Users}>{c.newCustomersOnly ? "New customers" : "Anyone"}</Badge></td>
                          <td className="text-ink-muted">{day(c.endsAt)}</td>
                          <td className="text-right tabular-nums">{c.usesCount} / {c.maxUses}</td>
                          <td className={rowActions}>
                            {c.disabledAt ? <Badge tone="neutral">Off</Badge> : <DisableCodeButton id={c.id} code={c.code} />}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </TableFrame>
                </ListCard>
                <ListCard
                  icon={PartyPopper}
                  title="Holiday campaigns"
                  description="Only codes in a campaign may give a percent off, at most 50%."
                  actions={<NewCampaignControl />}
                  error={failed(campaignsR, "campaigns")}
                  empty={campaigns.length === 0 ? <EmptyState art="empty" title="No campaigns yet" /> : null}
                >
                  <TableFrame minWidth={520} label="Holiday campaigns">
                    <thead className={tableHead}>
                      <tr><th>Name</th><th>Dates</th><th className="text-right">Most off</th></tr>
                    </thead>
                    <tbody className={tableBody}>
                      {campaigns.map((c) => (
                        <tr key={c.id}>
                          <td className="font-semibold">{c.name}</td>
                          <td className="text-ink-muted">{day(c.startsAt)} – {day(c.endsAt)}</td>
                          <td className="text-right"><Badge tone="accent" icon={Percent}>{c.maxPercentOff}% off</Badge></td>
                        </tr>
                      ))}
                    </tbody>
                  </TableFrame>
                </ListCard>
              </div>
            ),
          },
          {
            id: "vouchers",
            icon: <Ticket />,
            label: "Vouchers",
            content: (
              <ListCard
                icon={Ticket}
                title="Vouchers"
                error={failed(vouchersR, "vouchers")}
                toolbar={
                  <SearchForm
                    action="/promos"
                    tab="vouchers"
                    query={q ?? ""}
                    label="Search vouchers"
                    placeholder="Phone, name, code or errand id"
                    filtered={q !== null || status !== null}
                  >
                    <select
                      name="status"
                      key={`status-${status}`}
                      defaultValue={status ?? ""}
                      aria-label="Status"
                      className={filterSelectClass}
                    >
                      <option value="">Any status</option>
                      {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
                    </select>
                  </SearchForm>
                }
                empty={
                  vouchers.length === 0 ? (
                    <EmptyState art={q || status ? "iconFinding" : "empty"} title={q || status ? "No vouchers match" : "No vouchers yet"} />
                  ) : null
                }
              >
                <VouchersTable vouchers={vouchers} />
              </ListCard>
            ),
          },
          {
            id: "signals",
            icon: <Eye />,
            label: "Worth a look",
            content: (
              <Card>
                <CardTitle icon={Eye}>Worth a look</CardTitle>
                <p className="mb-4 mt-1 text-xs text-ink-muted">
                  Signals only; nothing happens on its own. A person decides, as with suspensions.
                </p>
                {report ? <Signals report={report} /> : <p className="text-sm text-ink-muted">Couldn&apos;t be loaded.</p>}
              </Card>
            ),
          },
        ]}
      />
    </>
  );
}

function VouchersTable({ vouchers }: { vouchers: AdminVoucherRow[] }) {
  return (
    <TableFrame minWidth={900} label="Vouchers">
      <thead className={tableHead}>
        <tr>
          <th>Customer</th><th>Voucher</th><th>Status</th><th>Given</th><th>Expires</th>
          <th><span className="sr-only">Actions</span></th>
        </tr>
      </thead>
      <tbody className={tableBody}>
        {vouchers.map((v) => {
          const gives = v.percentOff ? `${v.percentOff}% up to ${peso(v.faceCentavos)}` : peso(v.faceCentavos);
          const KindIcon = KIND_ICON[v.kind] ?? Ticket;
          const kind = KIND_LABEL[v.kind] ?? v.kind;
          const status = (
            <Badge
              tone={v.status === "issued" ? "success" : v.status === "reserved" ? "info" : "neutral"}
              icon={v.status === "issued" ? Ticket : v.status === "expired" ? Clock : undefined}
            >
              {STATUS_LABEL[v.status] ?? v.status}
            </Badge>
          );
          const control = v.canVoid ? <VoidVoucherControl id={v.id} summary={`${kind} · ${gives} · ${v.customerName}`} /> : null;
          return (
            <tr key={v.id}>
              <td>
                <DetailsSheet
                  trigger={<Person avatar name={v.customerName} phone={v.customerPhone} />}
                  icon={<KindIcon />}
                  title={`${kind} voucher`}
                  description={status}
                  footer={control}
                >
                  <SheetSection icon={Ticket} title="Voucher">
                    <KeyFacts
                      items={[
                        { icon: Scissors, label: "Gives", value: peso(v.faceCentavos), note: v.percentOff ? `at most, ${v.percentOff}% off` : "off the delivery fee" },
                        ...(v.appliedCentavos == null
                          ? [{ icon: CalendarClock, label: "Expires", value: day(v.expiresAt) }]
                          : [{ icon: Wallet, label: "Taken off the fee", value: peso(v.appliedCentavos), tone: "success" as const }]),
                      ]}
                    />
                    <Details
                      className="mt-4"
                      items={[
                        ["Promo code", v.promoCode ? <span key="c" className="font-mono">{v.promoCode}</span> : null, TicketPercent],
                        ["Given", day(v.issuedAt), CalendarDays],
                        ["Expires", day(v.expiresAt), CalendarClock],
                        ["What happened", v.history, History],
                        ["Errand", v.errandId ? <span key="e" className="break-all font-mono text-xs">{v.errandId}</span> : null, Hash],
                      ]}
                    />
                  </SheetSection>
                  <SheetSection icon={UserRound} title="Customer">
                    <Details
                      items={[
                        ["Name", v.customerName, UserRound],
                        ["Phone", v.customerPhone ? formatPhone(v.customerPhone) : null, Phone],
                      ]}
                    />
                  </SheetSection>
                </DetailsSheet>
              </td>
              <td>
                <span className="font-semibold">{gives}</span>
                <span className="mt-1 flex items-center gap-1.5 text-xs text-ink-muted">
                  <KindIcon aria-hidden className="h-3.5 w-3.5 shrink-0 text-info" />
                  {kind}
                  {v.promoCode ? <span className="font-mono"> · {v.promoCode}</span> : null}
                </span>
              </td>
              <td>{status}</td>
              <td className="text-ink-muted">{day(v.issuedAt)}</td>
              <td className="text-ink-muted">{day(v.expiresAt)}</td>
              <td className={rowActions}>{control}</td>
            </tr>
          );
        })}
      </tbody>
    </TableFrame>
  );
}

function Signals({ report }: { report: RewardReport }) {
  const atCap = report.riders_at_cap ?? [];
  const stale = report.stale_reservations ?? [];
  const signals: { icon: LucideIcon; label: string; count: number; detail: string }[] = [
    { icon: Users, label: "Customer–rider pairs at the daily limit this month", count: report.pairs_at_limit.length, detail: "" },
    {
      icon: Bike,
      label: "Days a rider hit the daily counted limit this month",
      count: atCap.length,
      detail: atCap.slice(0, 5).map((r) => `rider ${r.rider_id.slice(0, 8)} on ${day(r.day)} (${r.customers} customers)`).join(", "),
    },
    {
      icon: Clock,
      label: "Vouchers held on an open order for over a day",
      count: stale.length,
      detail: stale.length ? `errands ${stale.slice(0, 5).map((r) => r.errand_id.slice(0, 8)).join(", ")}` : "",
    },
    {
      icon: MapPin,
      label: "Drop-off spots where 3+ customers used welcome or new-customer vouchers (30 days)",
      count: report.shared_dropoffs.length,
      detail: report.shared_dropoffs.length
        ? `errands ${report.shared_dropoffs.slice(0, 5).map((s) => s.errand_id.slice(0, 8)).join(", ")}`
        : "",
    },
  ];
  return (
    <>
      <ul className="divide-y divide-line text-sm">
        {signals.map((signal) => (
          <li key={signal.label} className="flex items-center gap-3 py-3 first:pt-0">
            <span
              className={cn(
                "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl",
                signal.count > 0 ? "bg-warning-soft text-warning" : "bg-info-soft text-info-ink",
              )}
            >
              <signal.icon aria-hidden className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-ink">{signal.label}</p>
              {signal.detail ? <p className="mt-0.5 break-words text-xs text-ink-muted">{signal.detail}</p> : null}
            </div>
            <Badge tone={signal.count > 0 ? "warning" : "success"}>{signal.count > 0 ? signal.count : "None"}</Badge>
          </li>
        ))}
      </ul>
      <h3 className="mb-2 mt-5 text-sm font-semibold text-ink">Most vouchers this month</h3>
      {report.top_customers.length === 0 ? (
        <p className="text-sm text-ink-muted">Nobody yet.</p>
      ) : (
        <ol className="divide-y divide-line text-sm">
          {report.top_customers.slice(0, 5).map((c, i) => (
            <li key={i} className="flex items-center justify-between gap-6 py-2.5">
              <Person avatar name={c.display_name || "No name"} />
              <Badge tone="info" icon={Ticket}>{c.vouchers}</Badge>
            </li>
          ))}
        </ol>
      )}
    </>
  );
}
