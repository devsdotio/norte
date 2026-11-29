import { assertAdmin } from "@/lib/admin/session";
import { createServiceClient } from "@/lib/supabase/server";

export type ZoneListRow = {
  id: string;
  slug: string;
  name: string;
  municipalityCode: string;
  enabled: boolean;
  phase: number;
  deliveryFeeCentavos: number;
};

type ZoneDbRow = {
  id: string;
  slug: string;
  name: string;
  municipality_code: string;
  enabled: boolean;
  phase: number;
  delivery_fee_base_centavos: number;
};

/** Service zones with their fee overrides — service role, admin-gated. */
export async function fetchZones(): Promise<ZoneListRow[]> {
  await assertAdmin();
  const supabase = createServiceClient();

  const { data, error } = await supabase
    .from("service_zones")
    .select(
      "id, slug, name, municipality_code, enabled, phase, delivery_fee_base_centavos",
    )
    .order("slug", { ascending: true });

  if (error) {
    throw new Error(error.message);
  }

  return ((data ?? []) as ZoneDbRow[]).map((row) => ({
    id: row.id,
    slug: row.slug,
    name: row.name,
    municipalityCode: row.municipality_code,
    enabled: row.enabled,
    phase: Number(row.phase),
    deliveryFeeCentavos: Number(row.delivery_fee_base_centavos),
  }));
}
