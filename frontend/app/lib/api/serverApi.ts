/**
 * The API as seen by the Next server. Inside Docker the browser URL (/api) means
 * nothing to it: it calls the backend container directly when API_INTERNAL_URL
 * is set.
 */
export function serverApi(): string {
  return (
    process.env.API_INTERNAL_URL || process.env.NEXT_PUBLIC_API_BACK_END || ""
  );
}
