import { HeaderChip } from "@/components/kit";

/**
 * The rider's online status in a header's top-right corner (Jobs, Account): the same chip as Home's logo row, so the
 * rider always sees whether customers can pick them. Going online or offline is on Home (GO, and the status chip).
 */
export function RiderStatusChip({ online, eyebrow = "Status" }: { online: boolean; eyebrow?: string }) {
  return (
    <HeaderChip
      icon={online ? "radio" : "power"}
      tone={online ? "success" : "muted"}
      eyebrow={eyebrow}
      title={online ? "Online" : "Offline"}
    />
  );
}
