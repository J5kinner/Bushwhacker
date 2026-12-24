/**
 * Whether an email is one of the household accounts in `ALLOWED_EMAILS` (comma-separated).
 * Fails closed: no list, or no email, allows nobody.
 */
export function isAllowedEmail(
  email: string | null | undefined,
  list: string | undefined = process.env.ALLOWED_EMAILS,
): boolean {
  const wanted = email?.trim().toLowerCase();
  if (!wanted) return false;
  return (list ?? "").split(",").some((entry) => entry.trim().toLowerCase() === wanted);
}
