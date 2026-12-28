/** Signed links for each report's photos, by report id, in the customer's order. A link that can't be made is left out. */
export async function signProblemPhotos(
  reports: { id: string; paths: string[] }[],
  sign: (paths: string[]) => Promise<Map<string, string>>,
): Promise<Map<string, string[]>> {
  const all = [...new Set(reports.flatMap((r) => r.paths))];
  const signed = all.length > 0 ? await sign(all).catch(() => new Map<string, string>()) : new Map<string, string>();
  return new Map(
    reports.map((r) => [r.id, r.paths.map((p) => signed.get(p)).filter((u): u is string => typeof u === "string")]),
  );
}
