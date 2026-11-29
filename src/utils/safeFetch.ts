/**
 * Safely parse a Fetch Response as JSON without throwing `SyntaxError: Unexpected token '<'`
 * if an upstream proxy, CDN, or fallback momentarily returns HTML (`<!doctype html>`).
 */
export async function safeParseJson<T = any>(res: Response): Promise<T> {
  const contentType = res.headers.get('content-type') || '';
  const text = await res.text();
  const trimmed = text.trim();

  if (!trimmed) {
    return {} as T;
  }

  if (
    trimmed.startsWith('<') ||
    (!contentType.includes('application/json') && !trimmed.startsWith('{') && !trimmed.startsWith('['))
  ) {
    return {
      success: false,
      error: res.ok
        ? 'Respons server bukan format JSON yang valid.'
        : `Server merespons HTTP ${res.status}`,
    } as unknown as T;
  }

  try {
    return JSON.parse(trimmed) as T;
  } catch {
    return {
      success: false,
      error: 'Gagal membaca data JSON dari server.',
    } as unknown as T;
  }
}
