/** Reads an error passed back by Supabase in the URL (query string or hash). */
export function linkFailedIn(location: { search: string; hash: string }): boolean {
  const query = new URLSearchParams(location.search)
  const hash = new URLSearchParams(location.hash.replace(/^#/, ''))
  return ['error', 'error_description', 'error_code'].some((name) => query.get(name) || hash.get(name))
}
