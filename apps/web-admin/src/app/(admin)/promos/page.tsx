import { AdminHeader } from "@/components/admin/header";
import {
  BudgetForm,
  CampaignForm,
  DisableCodeButton,
  PromoCodeForm,
  RewardRulesForm,
  VoidVoucherControl,
} from "@/components/promos/promo-forms";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { TableFrame, tableBody, tableHead } from "@/components/ui/table";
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
import { formatPeso, manilaMonth } from "@/lib/admin/promo-rows";
import { friendlyAdminError } from "@/lib/friendly-error";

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
const fieldClass =
  "h-10 rounded-xl border border-transparent bg-surface-muted px-3 text-sm font-normal text-ink shadow-well outline-none " +
  "transition duration-fast focus:border-info focus:bg-surface-card focus:shadow-none focus:ring-4 focus:ring-info/15";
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
        section="Operations"
        title="Promos"
        stats={
          loadError
            ? undefined
            : [
                { label: "Budget", value: peso(budget.limit_centavos), note: "this month (Manila)" },
                { label: "Promised", value: peso(budget.committed_centavos), note: "vouchers not yet used" },
                { label: "Spent", value: peso(budget.spent_centavos), note: "paid to riders as credit" },
                { label: "Left", value: peso(Math.max(0, left)), note: left <= 0 ? "no new vouchers" : "for new vouchers", tone: left <= 0 ? "accent" : "default" },
              ]
        }
      />
      <div className="grid gap-6">
          <Card>
            <CardTitle className="mb-1">Reward budget</CardTitle>
            <p className="mb-3 text-xs text-ink-muted">
              Norte pays every voucher in full: the rider gets the discount as credit. When the budget is used up, no
              new vouchers are given and promo codes stop; vouchers already given still work. A voucher counts against
              the month it was given in, even when it is used the next month.
            </p>
            {loadError ? (
              <Notice tone="danger" title="Couldn't load the budget">{loadError}</Notice>
            ) : (
              <BudgetForm key={month} month={month} label={`Budget for ${monthName(month)} (₱)`} initialCentavos={budget.limit_centavos} />
            )}
            {nextR.status === "rejected" ? (
              <Notice tone="danger" title="Couldn't load next month's budget">{failed(nextR, "next month's budget")}</Notice>
            ) : (
              <div className="mt-4 grid gap-3">
                {nextR.value === 0 ? (
                  <Notice tone="warning" title={`No budget for ${monthName(nextMonth)} yet`}>
                    Each month needs its own budget. Without one, no vouchers are given and promo codes stop from the 1st,
                    and vouchers customers would have earned are not given later.
                  </Notice>
                ) : null}
                <BudgetForm key={nextMonth} month={nextMonth} label={`Budget for ${monthName(nextMonth)} (₱)`} initialCentavos={nextR.value} />
              </div>
            )}
          </Card>

          <Card>
            <CardTitle className="mb-1">Voucher rules</CardTitle>
            <p className="mb-3 text-xs text-ink-muted">
              Amounts and limits for the vouchers Norte gives on its own. Outside a holiday campaign a voucher takes at
              most 40% of the delivery fee. Changes apply to vouchers given from now on.
            </p>
            {rules ? (
              <RewardRulesForm zoneId={rules.zoneId} initial={rules.form} />
            ) : (
              <Notice tone="danger" title="Couldn't load the rules">
                {failed(rulesR, "the rules") ?? "The Bogo zone isn't set up yet."}
              </Notice>
            )}
          </Card>

          <Card>
            <CardTitle className="mb-1">Holiday campaigns</CardTitle>
            <p className="mb-3 text-xs text-ink-muted">Only codes in a campaign may give a percent off, at most 50%.</p>
            {failed(campaignsR, "campaigns") ? <Notice tone="danger" title="Couldn't load campaigns">{failed(campaignsR, "campaigns")}</Notice> : null}
            <CampaignForm />
            {campaigns.length > 0 ? (
              <TableFrame minWidth={520} label="Holiday campaigns">
                <thead className={tableHead}>
                  <tr><th>Name</th><th>Dates</th><th>Most off</th></tr>
                </thead>
                <tbody className={tableBody}>
                  {campaigns.map((c) => (
                    <tr key={c.id}>
                      <td>{c.name}</td>
                      <td>{day(c.startsAt)} – {day(c.endsAt)}</td>
                      <td>{c.maxPercentOff}%</td>
                    </tr>
                  ))}
                </tbody>
              </TableFrame>
            ) : null}
          </Card>

          <Card>
            <CardTitle className="mb-1">Promo codes</CardTitle>
            <p className="mb-3 text-xs text-ink-muted">One use per customer. Codes are made by Norte and can&apos;t be guessed in order.</p>
            {failed(codesR, "promo codes") ? <Notice tone="danger" title="Couldn't load promo codes">{failed(codesR, "promo codes")}</Notice> : null}
            <PromoCodeForm campaigns={campaigns} />
            {codes.length > 0 ? (
              <TableFrame minWidth={760} label="Promo codes">
                <thead className={tableHead}>
                  <tr><th>Code</th><th>Gives</th><th>Used</th><th>Until</th><th>Who</th><th /></tr>
                </thead>
                <tbody className={tableBody}>
                  {codes.map((c) => (
                    <tr key={c.id}>
                      <td className="font-mono font-semibold">{c.code}</td>
                      <td>{c.percentOff ? `${c.percentOff}% off, up to ${peso(c.faceCentavos)}` : `${peso(c.faceCentavos)} off`}</td>
                      <td>{c.usesCount} / {c.maxUses}</td>
                      <td>{day(c.endsAt)}</td>
                      <td>{c.newCustomersOnly ? "New customers" : "Anyone"}</td>
                      <td className="text-right">
                        {c.disabledAt ? <Badge tone="neutral">Off</Badge> : <DisableCodeButton id={c.id} code={c.code} />}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </TableFrame>
            ) : null}
          </Card>

          <Card>
            <CardTitle className="mb-1">Vouchers</CardTitle>
            <form className="mt-2 flex flex-wrap items-end gap-3" method="get">
              <label className="grid gap-1 text-xs font-semibold text-ink">
                Phone, name, code or errand id
                <input name="q" defaultValue={q ?? ""} autoComplete="off" className={`${fieldClass} w-72`} />
              </label>
              <label className="grid gap-1 text-xs font-semibold text-ink">
                Status
                <select name="status" defaultValue={status ?? ""} className={fieldClass}>
                  <option value="">Any</option>
                  {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
                </select>
              </label>
              <button type="submit" className={buttonClass("primary", "md")}>Search</button>
            </form>
            {failed(vouchersR, "vouchers") ? (
              <Notice tone="danger" title="Couldn't load vouchers">{failed(vouchersR, "vouchers")}</Notice>
            ) : vouchers.length === 0 ? (
              <p className="mt-4 text-sm text-ink-muted">No vouchers match.</p>
            ) : (
              <TableFrame minWidth={900} label="Vouchers">
                <thead className={tableHead}>
                  <tr><th>Customer</th><th>Voucher</th><th>Status</th><th>What happened</th><th>Given</th><th>Expires</th><th /></tr>
                </thead>
                <tbody className={tableBody}>
                  {vouchers.map((v) => (
                    <tr key={v.id}>
                      <td>{v.customerName}<div className="text-xs text-ink-muted">{v.customerPhone ?? "—"}</div></td>
                      <td>
                        {KIND_LABEL[v.kind] ?? v.kind} · {v.percentOff ? `${v.percentOff}% up to ${peso(v.faceCentavos)}` : peso(v.faceCentavos)}
                        {v.promoCode ? <div className="font-mono text-xs text-ink-muted">{v.promoCode}</div> : null}
                      </td>
                      <td><Badge tone={v.status === "issued" ? "success" : v.status === "reserved" ? "info" : "neutral"}>{STATUS_LABEL[v.status] ?? v.status}</Badge></td>
                      <td>{v.history}{v.appliedCentavos != null ? ` (${peso(v.appliedCentavos)})` : ""}</td>
                      <td>{day(v.issuedAt)}</td>
                      <td>{day(v.expiresAt)}</td>
                      <td className="text-right">{v.canVoid ? <VoidVoucherControl id={v.id} /> : null}</td>
                    </tr>
                  ))}
                </tbody>
              </TableFrame>
            )}
          </Card>

          <Card>
            <CardTitle className="mb-1">Worth a look</CardTitle>
            <p className="mb-3 text-xs text-ink-muted">
              Signals only; nothing happens on its own. A person decides, as with suspensions.
            </p>
            <ul className="grid gap-1 text-sm text-ink">
              <li>Customer–rider pairs at the daily limit this month: {report?.pairs_at_limit.length ?? 0}</li>
              <li>
                Days a rider hit the daily counted limit this month: {report?.riders_at_cap?.length ?? 0}
                {report?.riders_at_cap?.length
                  ? ` — ${report.riders_at_cap
                      .slice(0, 5)
                      .map((r) => `rider ${r.rider_id.slice(0, 8)} on ${day(r.day)} (${r.customers} customers)`)
                      .join(", ")}`
                  : ""}
              </li>
              <li>
                Vouchers held on an open order for over a day: {report?.stale_reservations?.length ?? 0}
                {report?.stale_reservations?.length
                  ? ` — errands ${report.stale_reservations.slice(0, 5).map((r) => r.errand_id.slice(0, 8)).join(", ")}`
                  : ""}
              </li>
              <li>
                Drop-off spots where 3+ customers used welcome or new-customer vouchers (30 days):{" "}
                {report?.shared_dropoffs.length ?? 0}
                {report && report.shared_dropoffs.length > 0
                  ? ` — errands ${report.shared_dropoffs.slice(0, 5).map((s) => s.errand_id.slice(0, 8)).join(", ")}`
                  : ""}
              </li>
              <li>
                Most vouchers this month:{" "}
                {report?.top_customers.slice(0, 5).map((c) => `${c.display_name || "No name"} (${c.vouchers})`).join(", ") || "—"}
              </li>
            </ul>
          </Card>
      </div>
    </>
  );
}
