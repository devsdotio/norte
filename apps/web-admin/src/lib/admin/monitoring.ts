import "server-only";

import { assertAdmin } from "@/lib/admin/session";
import { createServiceClient } from "@/lib/supabase/server";

import { parseMonitoringSnapshot, type MonitoringSnapshot } from "./monitoring-snapshot";

export type { MonitoringSnapshot };

/** Admin-gated, service role, nothing cached: every page load reads the database again. */
export async function fetchMonitoringSnapshot(): Promise<MonitoringSnapshot> {
  await assertAdmin();
  const supabase = createServiceClient();
  const { data, error } = await supabase.rpc("admin_monitoring_snapshot");
  if (error) throw error;
  return parseMonitoringSnapshot(data);
}
