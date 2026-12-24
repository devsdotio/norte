/**
 * PostgREST answers at most 1,000 rows a request and cuts the rest without an error (`max_rows`). Anything that
 * must see every row — totals, duplicate checks — reads in pages through `allRows`. The query given must have a
 * stable order (a unique column last), or rows can be skipped or repeated between pages.
 */
export const PAGE_ROWS = 1000;

export type PageResult<T> = { data: T[] | null; error: { message: string } | null };

export async function allRows<T>(page: (from: number, to: number) => PromiseLike<PageResult<T>>): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_ROWS) {
    const { data, error } = await page(from, from + PAGE_ROWS - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE_ROWS) return rows;
  }
}
