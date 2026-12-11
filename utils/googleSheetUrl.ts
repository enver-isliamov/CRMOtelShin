const ALLOWED_GOOGLE_HOSTS = new Set([
  'docs.google.com',
  'sheets.googleapis.com',
  'drive.google.com',
]);

function isAllowedGoogleHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (ALLOWED_GOOGLE_HOSTS.has(lower)) return true;
  if (lower.endsWith('.googleusercontent.com')) return true;
  return false;
}

export function validateGoogleSheetUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Некорректный формат URL таблицы Google.');
  }

  if (parsed.protocol !== 'https:') {
    throw new Error('Разрешены только защищённые HTTPS-ссылки Google Таблиц.');
  }

  if (parsed.username || parsed.password) {
    throw new Error('Некорректный URL таблицы Google.');
  }

  if (!isAllowedGoogleHost(parsed.hostname)) {
    throw new Error('Разрешена загрузка только с официальных доменов Google (docs.google.com / drive.google.com).');
  }

  return parsed;
}

export async function fetchAllowedGoogleSheetCsv(rawUrl: string): Promise<Response> {
  let currentUrl = validateGoogleSheetUrl(rawUrl);

  for (let hop = 0; hop < 4; hop++) {
    const resp = await fetch(currentUrl.toString(), {
      redirect: 'manual',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      },
    });

    if (resp.status >= 300 && resp.status < 400) {
      const location = resp.headers.get('location');
      if (!location) {
        throw new Error('Сервер вернул перенаправление без адреса.');
      }
      const nextUrl = new URL(location, currentUrl);
      if (nextUrl.hostname.toLowerCase() === 'accounts.google.com') {
        return new Response('<!DOCTYPE html><title>accounts.google.com</title>', { status: 200 });
      }
      currentUrl = validateGoogleSheetUrl(nextUrl.toString());
      continue;
    }

    return resp;
  }

  throw new Error('Слишком много перенаправлений при загрузке таблицы Google.');
}
