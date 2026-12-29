export const LEADS_PAGE_SIZE = 50;
export const CRM_PAGE_SIZE = 12;

export function pageNumber(raw: string | undefined) {
  if (!raw || !/^\d{1,7}$/.test(raw)) return 1;
  return Math.min(100000, Math.max(1, Number(raw)));
}

export function pageBounds(total: number, requested: number, size: number) {
  const pages = Math.max(1, Math.ceil(total / size));
  const page = Math.max(1, Math.min(requested, pages));
  return { pages, page, start: total ? (page - 1) * size + 1 : 0, end: Math.min(page * size, total) };
}
