import { centavosToPhp, topupStatusAdminLabel } from "@norte/shared";
import { Banknote, CalendarCheck, Clock, CreditCard, Hash, Percent, Phone, UserRound, Wallet } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Details, KeyFacts, Person, SheetSection } from "@/components/ui/details";
import { statusIcon } from "@/components/ui/icons";
import { DetailsSheet } from "@/components/ui/modal";
import { Notice } from "@/components/ui/notice";
import { TableFrame, rowActions, tableBody, tableHead } from "@/components/ui/table";
import {
  reconciliationItemLabel,
  type ReconciliationItemRow,
  type OnlineTopupRow,
} from "@/lib/admin/credit";
import { formatPhone } from "@/lib/utils";

import { peso, when } from "./money";
import { ReconciliationResolveControl } from "./reconciliation-resolve-control";
import { TopupResolveControl } from "./topup-resolve-control";
import { canCreditReview, topupStatusTone } from "./online-topup";

function optionalPeso(centavos: number | null): string {
  return centavos === null ? "—" : peso(centavos);
}

function paidAmount(row: OnlineTopupRow): string {
  if (row.paidAmountCentavos === null) return "—";
  return row.paidCurrency !== null && row.paidCurrency !== "PHP"
    ? `${centavosToPhp(row.paidAmountCentavos).toFixed(2)} ${row.paidCurrency}`
    : peso(row.paidAmountCentavos);
}

/** PayMongo's paid amount differs from the request or wasn't in PHP. */
function paidDiffers(row: OnlineTopupRow): boolean {
  if (row.paidAmountCentavos === null) return false;
  const otherCurrency = row.paidCurrency !== null && row.paidCurrency !== "PHP";
  return row.paidAmountCentavos !== row.amountCentavos || otherCurrency;
}

function Paid({ row }: { row: OnlineTopupRow }) {
  if (!paidDiffers(row)) return null;
  return <span className="block text-xs font-normal text-warning">paid {paidAmount(row)}</span>;
}

/** The latest PayMongo payments, newest first (F6.3). Credited by Norte on PayMongo's confirmation; nothing to approve. */
export function OnlineTopupsTable({ rows }: { rows: OnlineTopupRow[] }) {
  return (
    <TableFrame minWidth={860} label="PayMongo payments">
      <thead className={tableHead}>
        <tr>
          <th>Rider</th>
          <th>Started</th>
          <th>Status</th>
          <th className="text-right">Amount</th>
          <th className="text-right">PayMongo fee</th>
        </tr>
      </thead>
      <tbody className={tableBody}>
        {rows.map((row) => {
          const status = <Badge tone={topupStatusTone(row.status)} icon={statusIcon[row.status]}>{topupStatusAdminLabel[row.status]}</Badge>;
          return (
            <tr key={row.id}>
              <td>
                <DetailsSheet
                  trigger={<Person avatar name={row.riderName} phone={row.riderPhone} />}
                  icon={<CreditCard />}
                  title={`${peso(row.amountCentavos)} from ${row.riderName}`}
                  description={status}
                >
                  {row.flag ? (
                    <Notice tone="warning" title="What didn't match" className="mb-5">
                      {row.flag}
                    </Notice>
                  ) : null}
                  <SheetSection icon={Banknote} title="Payment">
                    <KeyFacts
                      items={[
                        { icon: Wallet, label: "Asked for", value: peso(row.amountCentavos) },
                        {
                          icon: Banknote,
                          label: "Paid",
                          value: row.paidAmountCentavos === null ? "—" : paidAmount(row),
                          note: paidDiffers(row) ? "not the same amount" : row.paidAmountCentavos === null ? "not paid yet" : "matches",
                          tone: paidDiffers(row) ? "warning" : row.paidAmountCentavos === null ? "default" : "success",
                        },
                        { icon: Percent, label: "PayMongo fee", value: optionalPeso(row.feeCentavos), note: "Norte pays" },
                      ]}
                    />
                    <Details
                      className="mt-4"
                      items={[
                        ["Started", when(row.createdAt), Clock],
                        ["Paid", row.paidAt ? when(row.paidAt) : "—", CalendarCheck],
                        ["Note", row.resolvedNote],
                        [
                          "PayMongo payment",
                          row.providerPaymentId ? (
                            <span key="id" className="break-all font-mono text-xs">{row.providerPaymentId}</span>
                          ) : null,
                          Hash,
                        ],
                      ]}
                    />
                  </SheetSection>
                  <SheetSection icon={UserRound} title="Rider">
                    <Details
                      items={[
                        ["Name", row.riderName, UserRound],
                        ["Phone", row.riderPhone ? formatPhone(row.riderPhone) : null, Phone],
                      ]}
                    />
                  </SheetSection>
                </DetailsSheet>
              </td>
              <td className="text-ink-muted">{when(row.createdAt)}</td>
              <td>
                {status}
                {row.flag ? <span className="mt-0.5 block max-w-56 truncate text-xs text-ink-muted">{row.flag}</span> : null}
              </td>
              <td className="text-right font-semibold tabular-nums">
                {peso(row.amountCentavos)}
                <Paid row={row} />
              </td>
              <td className="text-right tabular-nums text-ink-muted">{optionalPeso(row.feeCentavos)}</td>
            </tr>
          );
        })}
      </tbody>
    </TableFrame>
  );
}

/** PayMongo payments in review: confirmed, but with something that didn't match. Not credited until ops decides. */
export function TopupsInReviewTable({ rows }: { rows: OnlineTopupRow[] }) {
  return (
    <TableFrame minWidth={860} label="PayMongo payments to review">
      <thead className={tableHead}>
        <tr>
          <th>Started</th>
          <th>Rider</th>
          <th className="text-right">Amount</th>
          <th>What didn&apos;t match</th>
          <th>
            <span className="sr-only">Actions</span>
          </th>
        </tr>
      </thead>
      <tbody className={tableBody}>
        {rows.map((row) => (
          <tr key={row.id}>
            <td className="text-ink-muted">{when(row.createdAt)}</td>
            <td>
              <Person avatar name={row.riderName} phone={row.riderPhone} />
            </td>
            <td className="text-right font-semibold tabular-nums">
              {peso(row.amountCentavos)}
              <Paid row={row} />
            </td>
            <td className="max-w-64 text-xs text-ink">
              <Badge tone="warning" className="whitespace-normal">
                {row.flag ?? "Not said"}
              </Badge>
              {row.providerPaymentId ? (
                <span className="mt-0.5 block font-mono text-[11px] text-ink-muted">{row.providerPaymentId}</span>
              ) : null}
            </td>
            <td className={rowActions}>
              <TopupResolveControl
                topupId={row.id}
                riderName={row.riderName}
                paidAmountCentavos={row.paidAmountCentavos}
                canCredit={canCreditReview(row)}
              />
            </td>
          </tr>
        ))}
      </tbody>
    </TableFrame>
  );
}

/** What the reconciliation found that nobody has resolved yet. */
export function ReconciliationItemsTable({ rows }: { rows: ReconciliationItemRow[] }) {
  return (
    <TableFrame minWidth={860} label="Reconciliation findings">
      <thead className={tableHead}>
        <tr>
          <th>Found</th>
          <th>Finding</th>
          <th>PayMongo payment</th>
          <th className="text-right">PayMongo</th>
          <th className="text-right">Norte</th>
          <th>
            <span className="sr-only">Actions</span>
          </th>
        </tr>
      </thead>
      <tbody className={tableBody}>
        {rows.map((row) => (
          <tr key={row.id}>
            <td className="text-ink-muted">{when(row.createdAt)}</td>
            <td>
              <Badge tone="warning">{row.kind ? reconciliationItemLabel[row.kind] : row.rawKind}</Badge>
            </td>
            <td className="font-mono text-[11px] text-ink-muted">{row.providerPaymentId ?? "—"}</td>
            <td className="text-right font-semibold tabular-nums">{optionalPeso(row.providerAmountCentavos)}</td>
            <td className="text-right font-semibold tabular-nums">{optionalPeso(row.norteAmountCentavos)}</td>
            <td className={rowActions}>
              <ReconciliationResolveControl
                itemId={row.id}
                finding={row.kind ? reconciliationItemLabel[row.kind] : row.rawKind}
              />
            </td>
          </tr>
        ))}
      </tbody>
    </TableFrame>
  );
}
