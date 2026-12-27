/**
 * Compute expiration timestamp (+1 year from created_at) for earned points.
 * Accepts "YYYY-MM-DD HH:mm:ss" or ISO string in Asia/Bangkok time.
 */
export function computePointExpiry(createdAt?: string | null): string | null {
  if (!createdAt) return null;
  const clean = String(createdAt).trim();
  const datePart = clean.split(" ")[0]?.split("T")[0];
  if (!datePart) return null;
  const parts = datePart.split("-").map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return null;
  const [year, month, day] = parts;
  const expYear = year + 1;
  // Handle Feb 29 -> Feb 28 on non-leap years
  const expDate = new Date(Date.UTC(expYear, month - 1, day));
  if (expDate.getUTCMonth() !== month - 1) {
    expDate.setUTCDate(0);
  }
  const yyyy = expDate.getUTCFullYear();
  const mm = String(expDate.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(expDate.getUTCDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

export function isPointExpired(createdAt?: string | null): boolean {
  const exp = computePointExpiry(createdAt);
  if (!exp) return false;
  const todayBkk = new Date(Date.now() + 7 * 3600 * 1000)
    .toISOString()
    .slice(0, 10);
  return exp < todayBkk;
}
