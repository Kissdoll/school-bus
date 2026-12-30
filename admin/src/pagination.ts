export const PAGE_SIZE = 10

export function pageRows<T>(rows: T[], page: number) {
  const start = (page - 1) * PAGE_SIZE
  return rows.slice(start, start + PAGE_SIZE)
}
