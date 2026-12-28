import type { ErrandListRow } from "@/lib/admin/errands";
import type { ReceiptView } from "@/lib/admin/receipt-row";
import type { SellerProofView } from "@/lib/admin/seller-proof-row";
import {
  errandStatusLabel,
  errandStatusTone,
  isChatOpen,
  opsCanCancel,
  toneFor,
  type ErrandStatus,
} from "@norte/shared";
import {
  Banknote,
  Bike,
  ClipboardList,
  Clock,
  Hourglass,
  Images,
  MessageSquare,
  Receipt,
  ReceiptText,
  ShieldAlert,
  ShoppingBasket,
  TrendingUp,
  Truck,
  UserRound,
  Wallet,
} from "lucide-react";
import Link from "next/link";

import { peso, when } from "@/components/credit/money";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { Details, KeyFacts, PhotoLink, SheetSection, cellLink } from "@/components/ui/details";
import { errandKindIcon, statusIcon } from "@/components/ui/icons";
import { DetailsSheet } from "@/components/ui/modal";
import { EmptyState } from "@/components/ui/notice";
import { TableFrame, rowActions, tableBody, tableHead } from "@/components/ui/table";
import { cn } from "@/lib/utils";

import { ErrandCancelControl } from "./errand-cancel-control";

/** Links a customer's name to their row on the Customers page (F1.2). */
export function CustomerLink({ id, name }: { id: string; name: string }) {
  return (
    <Link
      href={`/customers?highlight=${encodeURIComponent(id)}`}
      className="font-semibold text-ink underline-offset-2 hover:text-info-ink hover:underline"
    >
      {name}
    </Link>
  );
}

/** The rider confirmed a receipt above the new-customer limit (`receipt_over_cap_confirmed_at`). */
export function OverCapBadge() {
  return (
    <Badge tone="warning" icon={ShieldAlert} className="mt-1">
      Over new-customer limit
    </Badge>
  );
}

/** No status change for 2 hours while shopping, heading to a pickup or delivering (`isErrandStuck`): call the rider and the customer. */
export function StuckBadge({ hours }: { hours: number | null }) {
  return (
    <Badge tone="danger" icon={Hourglass}>
      {hours != null && hours >= 2 ? `Stuck · no change for ${hours} h` : "Stuck"}
    </Badge>
  );
}

/** Opens the rider's receipt photo in a new tab; nothing when there is no link. */
export function ReceiptPhotoLink({ url, label }: { url: string | null | undefined; label: string }) {
  if (!url) return null;
  return (
    <a className={cn(cellLink, "mt-1")} href={url} target="_blank" rel="noreferrer">
      <Receipt aria-hidden />
      {label}
    </a>
  );
}

/** The receipt total under the budget, and how far over it went. */
function ReceiptLine({ receipt }: { receipt: ReceiptView }) {
  const total = `Receipt ${peso(receipt.goodsCentavos)}`;
  return (
    <>
      {receipt.url ? (
        <ReceiptPhotoLink url={receipt.url} label={total} />
      ) : (
        <span className="mt-1 block text-xs">{total} (photo couldn&apos;t be loaded)</span>
      )}
      {receipt.overBudgetCentavos > 0 ? (
        <Badge tone="danger" icon={TrendingUp} className="mt-1">
          {peso(receipt.overBudgetCentavos)} over budget
        </Badge>
      ) : null}
    </>
  );
}

/** The customer and rider can write to each other from the accept on; afterwards the chat stays readable. */
function hasChat(status: string): boolean {
  return isChatOpen(status) || status === "delivered" || status === "cancelled";
}

function StatusBadge({ status }: { status: string }) {
  return (
    <Badge tone={toneFor(errandStatusTone, status)} icon={statusIcon[status]}>
      {errandStatusLabel[status as keyof typeof errandStatusLabel] ?? status}
    </Badge>
  );
}

const KIND_LABEL: Record<string, string> = { pabili: "Shop", padeliver: "Delivery" };

function KindBadge({ kind }: { kind: string }) {
  return (
    <Badge icon={errandKindIcon[kind]} className="capitalize">
      {KIND_LABEL[kind] ?? kind}
    </Badge>
  );
}

/**
 * The customer's proof that they paid the shop for a Padeliver (F3.4): what ops check when the shop says it
 * wasn't paid. Shown in the errand sheet; the problem reports list links it too.
 */
export function SellerProofSection({ proof }: { proof: SellerProofView }) {
  return (
    <SheetSection icon={Wallet} title="Paid the shop">
      {proof.url ? (
        <div className="grid grid-cols-2 gap-3">
          <PhotoLink url={proof.url} label="Customer's payment screenshot" />
        </div>
      ) : null}
      {proof.note ? <p className="text-sm">&ldquo;{proof.note}&rdquo;</p> : null}
      {proof.screenshotGone ? (
        <p className="text-sm text-ink-muted">
          The customer sent a payment screenshot, but it can&apos;t be opened now: it may be past the 90 days photos are
          kept. Refresh the page to try again.
        </p>
      ) : null}
    </SheetSection>
  );
}

export function ErrandsTable({
  rows,
  photoUrls = {},
  receipts = {},
  sellerProofs = {},
}: {
  rows: ErrandListRow[];
  /** Signed drop-off photo links by errand id (ADR-031). */
  photoUrls?: Record<string, string>;
  /** Store receipts by errand id. */
  receipts?: Record<string, ReceiptView>;
  /** Padeliver seller-paid proofs by errand id (F3.4). */
  sellerProofs?: Record<string, SellerProofView>;
}) {
  if (rows.length === 0) {
    return (
      <EmptyState icon={ClipboardList} title="No errands yet">
        Customer requests from the mobile app appear here.
      </EmptyState>
    );
  }

  return (
    <TableFrame minWidth={980} label="Errands">
      <thead className={tableHead}>
        <tr>
          <th>Errand</th>
          <th>Status</th>
          <th>Customer</th>
          <th>Rider</th>
          <th className="text-right">Goods budget</th>
          <th className="text-right">Delivery fee</th>
          <th>
            <span className="sr-only">Actions</span>
          </th>
        </tr>
      </thead>
      <tbody className={tableBody}>
        {rows.map((row) => {
          const receipt = receipts[row.id];
          const photo = photoUrls[row.id];
          const sellerProof = sellerProofs[row.id];
          const KindIcon = errandKindIcon[row.kind] ?? ClipboardList;
          const over = receipt != null && receipt.overBudgetCentavos > 0;
          const chat = row.riderName !== null && hasChat(row.status);
          const cancel = opsCanCancel(row.status as ErrandStatus) ? (
            <ErrandCancelControl errandId={row.id} summary={`${row.customerName} · ${row.dropoffLandmark}`} />
          ) : null;
          return (
            <tr key={row.id}>
              <td className="max-w-72">
                <DetailsSheet
                  trigger={
                    <span className="flex items-center gap-3">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-info-soft text-info-ink">
                        <KindIcon aria-hidden className="h-4 w-4" />
                      </span>
                      <span className="min-w-0">
                        <span className="block font-semibold">{row.dropoffLandmark}</span>
                        <span className="block text-xs text-ink-muted">
                          <span className="capitalize">{KIND_LABEL[row.kind] ?? row.kind}</span> · {when(row.createdAt)}
                        </span>
                      </span>
                    </span>
                  }
                  icon={<KindIcon />}
                  title={row.dropoffLandmark}
                  description={
                    <span className="flex flex-wrap gap-1.5">
                      <StatusBadge status={row.status} />
                      {row.stuck ? <StuckBadge hours={row.hoursSinceStatusChange} /> : null}
                      <KindBadge kind={row.kind} />
                    </span>
                  }
                  footer={
                    chat || cancel ? (
                      <>
                        {chat ? (
                          <Link className={buttonClass("outline", "sm")} href={`/errands/${row.id}/chat`}>
                            <MessageSquare aria-hidden />
                            Read the chat
                          </Link>
                        ) : null}
                        {cancel}
                      </>
                    ) : null
                  }
                >
                  <SheetSection icon={Banknote} title="Money">
                    <KeyFacts
                      items={[
                        { icon: ShoppingBasket, label: "Goods budget", value: peso(row.estimatedGoodsCentavos) },
                        ...(receipt
                          ? [
                              {
                                icon: ReceiptText,
                                label: "Receipt",
                                value: peso(receipt.goodsCentavos),
                                note: over ? `${peso(receipt.overBudgetCentavos)} over budget` : "within budget",
                                tone: over ? ("danger" as const) : ("success" as const),
                              },
                            ]
                          : []),
                        { icon: Truck, label: "Delivery fee", value: peso(row.deliveryFeeCentavos) },
                      ]}
                    />
                    {row.overCapConfirmedAt ? <OverCapBadge /> : null}
                  </SheetSection>
                  <SheetSection icon={ClipboardList} title="Errand">
                    <Details
                      items={[
                        ["Customer", <CustomerLink key="c" id={row.customerId} name={row.customerName} />, UserRound],
                        ["Rider", row.riderName ?? <Badge key="r" tone="warning">Not assigned</Badge>, Bike],
                        ["Ordered", when(row.createdAt), Clock],
                        ["Last status change", row.statusChangedAt ? when(row.statusChangedAt) : null, Hourglass],
                      ]}
                    />
                  </SheetSection>
                  {sellerProof ? <SellerProofSection proof={sellerProof} /> : null}
                  {receipt || photo ? (
                    <SheetSection icon={Images} title="Photos">
                      <div className="grid grid-cols-2 gap-3">
                        {receipt?.url ? <PhotoLink url={receipt.url} label="Receipt" /> : null}
                        {photo ? <PhotoLink url={photo} label="At the drop-off" /> : null}
                      </div>
                      {receipt && !receipt.url ? (
                        <p className="text-sm text-ink-muted">
                          The receipt photo couldn&apos;t be loaded. Refresh the page to try again.
                        </p>
                      ) : null}
                    </SheetSection>
                  ) : null}
                </DetailsSheet>
              </td>
              <td>
                <span className="flex flex-col items-start gap-1">
                  <StatusBadge status={row.status} />
                  {row.stuck ? <StuckBadge hours={row.hoursSinceStatusChange} /> : null}
                </span>
              </td>
              <td>
                <CustomerLink id={row.customerId} name={row.customerName} />
              </td>
              <td>{row.riderName ?? <span className="text-ink-muted">Not assigned</span>}</td>
              <td className="text-right tabular-nums text-ink-muted">
                <span className="font-semibold text-ink">{peso(row.estimatedGoodsCentavos)}</span>
                {receipt ? (
                  <span className="flex flex-col items-end">
                    <ReceiptLine receipt={receipt} />
                  </span>
                ) : null}
                {row.overCapConfirmedAt ? <OverCapBadge /> : null}
              </td>
              <td className="text-right tabular-nums">{peso(row.deliveryFeeCentavos)}</td>
              <td className={rowActions}>{cancel}</td>
            </tr>
          );
        })}
      </tbody>
    </TableFrame>
  );
}
