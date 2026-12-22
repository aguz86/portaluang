/**
 * Safely parse a Fetch Response as JSON without throwing `SyntaxError: Unexpected token '<'`
 * if an upstream proxy, CDN, or fallback momentarily returns HTML (`<!doctype html>`).
 * Pesan error generik bahasa awam: kode HTTP mentah tidak ditampilkan ke user.
 */
export async function safeParseJson<T = any>(res: Response): Promise<T> {
  const fail = (error: string): T => ({ success: false, error }) as unknown as T;

  let text: string;
  try {
    text = await res.text();
  } catch {
    // Body sudah terbaca / koneksi putus di tengah: jangan lempar ke pemanggil.
    return fail('Gagal membaca data dari server. Coba lagi sebentar.');
  }
  const trimmed = text.trim();

  if (!trimmed) {
    return (res.ok ? {} : fail('Server sedang bermasalah. Coba lagi sebentar.')) as T;
  }

  const contentType = res.headers.get('content-type') || '';
  if (
    trimmed.startsWith('<') ||
    (!contentType.includes('application/json') && !trimmed.startsWith('{') && !trimmed.startsWith('['))
  ) {
    return fail(
      res.ok
        ? 'Respons server bukan format JSON yang valid.'
        : 'Server sedang bermasalah. Coba lagi sebentar.',
    );
  }

  try {
    const parsed = JSON.parse(trimmed);
    // JSON primitif ("null", "123") membuat pemanggil yang membaca
    // data.success ikut crash; perlakukan sebagai respons tidak valid.
    if (!parsed || typeof parsed !== 'object') {
      return fail('Respons server bukan format JSON yang valid.');
    }
    return parsed as T;
  } catch {
    return fail('Gagal membaca data JSON dari server.');
  }
}
