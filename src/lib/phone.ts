/**
 * Normalize Thai phone numbers and restore leading "0" when Google Sheets
 * auto-converts stored phone strings into numbers (e.g. 891234567 -> 0891234567).
 */
export function normalizeThaiPhone(phone?: string | number | null): string {
  if (phone === null || phone === undefined) return "";
  const digits = String(phone).replace(/[^0-9]/g, "");
  if (!digits) return "";
  if (digits.startsWith("0")) return digits;
  // 10-digit Thai mobile number stripped of leading 0 (e.g. 06x/08x/09x -> 9 digits)
  if (digits.length === 9 && /^[689]/.test(digits)) {
    return `0${digits}`;
  }
  // 9-digit Thai landline number stripped of leading 0 (e.g. 02x-07x -> 8 digits)
  if (digits.length === 8 && /^[2-7]/.test(digits)) {
    return `0${digits}`;
  }
  return digits;
}
