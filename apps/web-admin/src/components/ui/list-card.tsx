import { Notice } from "@/components/ui/notice";
import { TableCard } from "@/components/ui/table";

/** A TableCard for one list: its table, what to say when it is empty, or why it couldn't be read. */
export function ListCard({
  error,
  empty,
  children,
  ...card
}: React.ComponentProps<typeof TableCard> & {
  error?: string | null;
  /** Shown in place of the table when there are no rows. */
  empty?: React.ReactNode;
}) {
  if (error) {
    return (
      <Notice tone="danger" title="Couldn't load this list">
        {error}
      </Notice>
    );
  }
  return <TableCard {...card}>{empty || children}</TableCard>;
}
