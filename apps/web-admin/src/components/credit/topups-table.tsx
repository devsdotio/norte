import { topupStatusAdminLabel } from "@norte/shared";
import { Banknote, CalendarCheck, Clock, Hash, Phone, UserRound, Wallet } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Details, KeyFacts, Person, SheetSection } from "@/components/ui/details";
import { statusIcon } from "@/components/ui/icons";
import { DetailsSheet } from "@/components/ui/modal";
import { Notice } from "@/components/ui/notice";
import { TableFrame, rowActions, tableBody, tableHead } from "@/components/ui/table";
import type { TopupRow } from "@/lib/admin/credit";
import { formatPhone } from "@/lib/utils";

import { peso, when } from "./money";
import { TopupReviewControl } from "./topup-review-control";

/** Waiting top-ups, oldest first, each with approve / reject. */
export function PendingTopupsTable({ rows }: { rows: TopupRow[] }) {
  return (
    <TableFrame minWidth={760} label="Top-ups waiting for approval">
      <thead className={tableHead}>
        <tr>
          <th>Sent</th>
          <th>Rider</th>
          <th className="text-right">Amount</th>
          <th>GCash reference</th>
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
            <td className="text-right font-semibold tabular-nums">{peso(row.amountCentavos)}</td>
            <td className="font-mono tabular-nums">{row.gcashReference ?? "—"}</td>
            <td className={rowActions}>
              <TopupReviewControl
                topupId={row.id}
                riderName={row.riderName}
                amountCentavos={row.amountCentavos}
                gcashReference={row.gcashReference}
              />
            </td>
          </tr>
        ))}
      </tbody>
    </TableFrame>
  );
}

/** Recently approved / rejected top-ups. */
export function ReviewedTopupsTable({ rows }: { rows: TopupRow[] }) {
  return (
    <TableFrame minWidth={760} label="Recently reviewed top-ups">
      <thead className={tableHead}>
        <tr>
          <th>Rider</th>
          <th>Reviewed</th>
          <th>GCash reference</th>
          <th className="text-right">Amount</th>
          <th>Result</th>
        </tr>
      </thead>
      <tbody className={tableBody}>
        {rows.map((row) => {
          const result = (
            <Badge tone={row.status === "approved" ? "success" : "danger"} icon={statusIcon[row.status]}>{topupStatusAdminLabel[row.status]}</Badge>
          );
          return (
            <tr key={row.id}>
              <td>
                <DetailsSheet
                  trigger={<Person avatar name={row.riderName} phone={row.riderPhone} />}
                  icon={<Wallet />}
                  title={`${peso(row.amountCentavos)} from ${row.riderName}`}
                  description={result}
                >
                  {row.reviewNote ? (
                    <Notice tone={row.status === "approved" ? "info" : "danger"} title="Note" className="mb-5">
                      {row.reviewNote}
                    </Notice>
                  ) : null}
                  <SheetSection icon={Banknote} title="Payment">
                    <KeyFacts
                      items={[
                        {
                          icon: Banknote,
                          label: "Amount",
                          value: peso(row.amountCentavos),
                          tone: row.status === "approved" ? "success" : "danger",
                          note: row.status === "approved" ? "added to their credit" : "no credit added",
                        },
                      ]}
                    />
                    <Details
                      className="mt-4"
                      items={[
                        ["GCash reference", <span key="ref" className="font-mono">{row.gcashReference ?? "—"}</span>, Hash],
                        ["Sent", when(row.createdAt), Clock],
                        ["Reviewed", row.reviewedAt ? when(row.reviewedAt) : "—", CalendarCheck],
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
              <td className="text-ink-muted">{row.reviewedAt ? when(row.reviewedAt) : "—"}</td>
              <td className="font-mono tabular-nums">{row.gcashReference ?? "—"}</td>
              <td className="text-right font-semibold tabular-nums">{peso(row.amountCentavos)}</td>
              <td>{result}</td>
            </tr>
          );
        })}
      </tbody>
    </TableFrame>
  );
}
