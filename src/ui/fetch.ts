/**
 * Reading the files next to the page (ROMs, games, examples) and saying what
 * went wrong. DOM-free: the page, the scripts and the tests share it.
 */

/** The message of an error, whatever was thrown. */
export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Fetches a file, and throws an error naming it and the HTTP status when the server does not send it. */
export async function fetchOk(url: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(url, init);
  if (!response.ok) throw new Error(`${url}: ${response.status} ${response.statusText}`.trimEnd());
  return response;
}
