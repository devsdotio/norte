/**
 * One storage upload per photo per errand. Submitting the same photo again (the rider confirms an over-cap total,
 * the customer approves going over budget, or the save failed and the rider taps again) reuses the file already
 * uploaded instead of leaving a copy behind: riders cannot delete files in these buckets.
 */
const uploaded = new Map<string, string>();

function key(bucket: string, errandId: string, fileUri: string): string {
  return `${bucket}|${errandId}|${fileUri}`;
}

export async function uploadOnce(input: {
  bucket: string;
  errandId: string;
  fileUri: string;
  newPath: () => string;
  upload: (path: string) => Promise<{ error?: string }>;
}): Promise<{ path?: string; error?: string }> {
  const k = key(input.bucket, input.errandId, input.fileUri);
  const existing = uploaded.get(k);
  if (existing) return { path: existing };
  const path = input.newPath();
  const { error } = await input.upload(path);
  if (error) return { error };
  uploaded.set(k, path);
  return { path };
}

/**
 * The photo at `keptPath` is recorded: returns the other photos uploaded for this errand in this bucket (retakes,
 * submits the server refused) so the caller can remove them, and forgets them all. A later submit is a new upload.
 */
export function takeLeftovers(bucket: string, errandId: string, keptPath: string): string[] {
  const prefix = `${bucket}|${errandId}|`;
  const leftovers: string[] = [];
  for (const [k, path] of uploaded) {
    if (!k.startsWith(prefix)) continue;
    uploaded.delete(k);
    if (path !== keptPath && !leftovers.includes(path)) leftovers.push(path);
  }
  return leftovers;
}

/** The photo is recorded: a later submit with the same file is a new upload. */
export function forgetUpload(bucket: string, errandId: string, fileUri: string): void {
  uploaded.delete(key(bucket, errandId, fileUri));
}
