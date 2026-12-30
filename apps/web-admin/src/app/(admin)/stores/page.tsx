import { storeCategoryLabel } from "@norte/shared";
import { EyeOff, Inbox, MapPin, Store } from "lucide-react";

import { AdminHeader } from "@/components/admin/header";
import { when } from "@/components/credit/money";
import { StoreFormControl } from "@/components/stores/store-form-control";
import { StoreReviewControl } from "@/components/stores/store-review-control";
import { Badge } from "@/components/ui/badge";
import { cellLink } from "@/components/ui/details";
import { EmptyState, Notice } from "@/components/ui/notice";
import { TableCard, TableFrame, rowActions, tableBody, tableHead } from "@/components/ui/table";
import { mapsLink } from "@/lib/admin/store-form";
import { fetchAdminStores, type AdminStoreRow } from "@/lib/admin/stores";
import { friendlyAdminError } from "@/lib/friendly-error";

export const metadata = { title: "Stores" };

/**
 * F2.7 store directory. Ops add the stores customers pick from in the Pabili form; stores customers add themselves
 * wait in "New stores" (only that customer sees them) until ops list, merge or hide them.
 */
export default async function StoresPage() {
  let rows: AdminStoreRow[] = [];
  let loadError: string | null = null;
  try {
    rows = await fetchAdminStores();
  } catch (e) {
    loadError = friendlyAdminError(e, "We couldn't load the stores. Refresh the page to try again.");
  }

  const pending = rows.filter((r) => r.status === "pending").sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const listed = rows.filter((r) => r.status === "listed").sort((a, b) => a.name.localeCompare(b.name));
  const hidden = rows.filter((r) => r.status === "hidden");
  const targetsFor = (store: AdminStoreRow) => listed.filter((t) => t.zoneName === store.zoneName && t.id !== store.id);

  return (
    <>
      <AdminHeader
        section="Setup"
        title="Stores"
        stats={
          loadError
            ? undefined
            : [
                { label: "Listed", icon: Store, value: String(listed.length), note: "customers can pick" },
                { label: "New stores", icon: Inbox, value: String(pending.length), note: "added by customers" },
                { label: "Hidden", icon: EyeOff, value: String(hidden.length), note: "not shown" },
              ]
        }
      />

      {loadError ? (
        <Notice tone="danger" title="Couldn't load stores">
          {loadError}
        </Notice>
      ) : (
        <>
          <TableCard
            icon={Inbox}
            title="New stores"
            description="Customers added these when theirs wasn't listed. Only that customer sees one until you list it. Merge a duplicate into the listed store."
          >
            {pending.length === 0 ? (
              <EmptyState art="verified" title="Nothing to review">
                Stores customers add show up here.
              </EmptyState>
            ) : (
              <StoreTable rows={pending} targetsFor={targetsFor} pending />
            )}
          </TableCard>

          <TableCard
            icon={Store}
            title="Listed stores"
            description="What customers see on Home and in the Pabili store search. No menus or prices: the rider buys what the customer describes."
            actions={<StoreFormControl />}
          >
            {listed.length === 0 ? (
              <EmptyState art="empty" title="No stores listed yet">
                Add the stores customers ask for most. Customers can still order from anywhere.
              </EmptyState>
            ) : (
              <StoreTable rows={listed} targetsFor={targetsFor} />
            )}
          </TableCard>
        </>
      )}
    </>
  );
}

function StoreTable({
  rows,
  targetsFor,
  pending = false,
}: {
  rows: AdminStoreRow[];
  targetsFor: (store: AdminStoreRow) => AdminStoreRow[];
  pending?: boolean;
}) {
  return (
    <TableFrame minWidth={900} label={pending ? "New stores" : "Listed stores"}>
      <thead className={tableHead}>
        <tr>
          <th>Store</th>
          <th>Kind</th>
          <th>Pin</th>
          <th>{pending ? "Added by" : "Hours"}</th>
          <th>Errands</th>
          <th>
            <span className="sr-only">Actions</span>
          </th>
        </tr>
      </thead>
      <tbody className={tableBody}>
        {rows.map((row) => (
          <tr key={row.id}>
            <td className="max-w-[18rem]">
              <span className="block font-semibold">{row.name}</span>
              {row.note ? <span className="block text-xs text-ink-muted">{row.note}</span> : null}
              <span className="block text-xs text-ink-subtle">{row.zoneName}</span>
            </td>
            <td>
              <Badge tone="neutral">{storeCategoryLabel(row.category)}</Badge>
            </td>
            <td className="text-xs">
              {row.pin ? (
                <a className={cellLink} href={mapsLink(row.pin)} target="_blank" rel="noreferrer">
                  <MapPin aria-hidden />
                  {row.pin.lat.toFixed(5)}, {row.pin.lng.toFixed(5)}
                </a>
              ) : (
                <span className="text-ink-muted">No pin</span>
              )}
            </td>
            <td className="text-xs text-ink-muted">
              {pending ? (
                <>
                  <span className="block text-ink">{row.addedBy ?? "A customer"}</span>
                  {when(row.createdAt)}
                </>
              ) : (
                (row.hours ?? "—")
              )}
            </td>
            <td className="text-ink-muted">{row.errandCount}</td>
            <td className={rowActions}>
              {pending ? null : <StoreFormControl store={row} />}
              <StoreReviewControl
                store={row}
                targets={targetsFor(row)}
                actions={pending ? ["list", "merge", "hide"] : ["hide"]}
              />
            </td>
          </tr>
        ))}
      </tbody>
    </TableFrame>
  );
}
