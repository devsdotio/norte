/** Longest wait for an ordinary request; React Native sets no limit of its own, so a dead connection would spin forever. */
export const REQUEST_TIMEOUT_MS = 20_000;
/** Photo uploads and Edge Functions on slow mobile data. */
export const UPLOAD_TIMEOUT_MS = 90_000;

const SLOW = /\/(storage|functions)\/v1\//;

/** `fetch` that gives up. The message reads as a timeout to `classifyNetworkError`, so people see "No connection". */
export const fetchWithTimeout: typeof fetch = async (input, init) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const controller = new AbortController();
  const forward = () => controller.abort();
  if (init?.signal?.aborted) forward();
  init?.signal?.addEventListener("abort", forward);
  let timedOut = false;
  const timer = setTimeout(
    () => {
      timedOut = true;
      controller.abort();
    },
    SLOW.test(url) ? UPLOAD_TIMEOUT_MS : REQUEST_TIMEOUT_MS,
  );
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } catch (error) {
    if (timedOut) throw new TypeError("Network request timed out");
    throw error;
  } finally {
    clearTimeout(timer);
    init?.signal?.removeEventListener("abort", forward);
  }
};
