/** Supabase/PostgREST returns at most 1,000 rows per request by default. */
export const DEFAULT_PAGE_SIZE = 1_000;
export const DEFAULT_ID_BATCH_SIZE = 500;

export type PagedResult<T> = {
  data: T[] | null;
  error: { message: string } | null;
};

async function assertPageSize(pageSize: number): Promise<void> {
  if (!Number.isInteger(pageSize) || pageSize < 1) {
    throw new RangeError("Page size must be a positive integer");
  }
}

/**
 * Walk a PostgREST query until a short page signals the end. `loadPage` must
 * build a fresh range-scoped query because the builder is mutable.
 */
export async function fetchAllPages<T>(
  loadPage: (from: number, to: number) => PromiseLike<PagedResult<T>>,
  pageSize: number = DEFAULT_PAGE_SIZE,
): Promise<T[]> {
  await assertPageSize(pageSize);
  const rows: T[] = [];

  for (let from = 0; ; from += pageSize) {
    const { data, error } = await loadPage(from, from + pageSize - 1);
    if (error) {
      throw new Error(error.message);
    }
    const page = data ?? [];
    rows.push(...page);
    if (page.length < pageSize) {
      return rows;
    }
  }
}

/** Keep `.in()` filters below URL/query limits when an ID set is large. */
export function chunkIds<T extends string>(
  ids: readonly T[],
  batchSize: number = DEFAULT_ID_BATCH_SIZE,
): T[][] {
  if (!Number.isInteger(batchSize) || batchSize < 1) {
    throw new RangeError("Batch size must be a positive integer");
  }
  const batches: T[][] = [];
  for (let index = 0; index < ids.length; index += batchSize) {
    batches.push(ids.slice(index, index + batchSize));
  }
  return batches;
}
