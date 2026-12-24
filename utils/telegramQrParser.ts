import { normalizeTelegramUsername } from './debtBilling';

export interface ParsedTelegramQr {
  chatId?: string;
  username?: string; // normalized with leading '@'
  phone?: string;    // normalized Russian 10-digit or +7... string
  name?: string;
  raw: string;
}

function normalizeQrPhone(raw: string): string | undefined {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 10) return `+7${digits}`;
  if (digits.length === 11 && digits.startsWith('8')) return `+7${digits.slice(1)}`;
  if (digits.length === 11 && digits.startsWith('7')) return `+${digits}`;
  if (digits.length >= 10 && digits.length <= 15) return `+${digits}`;
  return undefined;
}

/**
 * Parses QR code text from Telegram profile QR codes, tg:// links,
 * plain @username / numeric Chat ID, JSON, or vCard payloads.
 */
export function parseTelegramQrPayload(rawText: string): ParsedTelegramQr {
  const raw = String(rawText || '').trim();
  const result: ParsedTelegramQr = { raw };
  if (!raw) return result;

  // 1. JSON payload (e.g. {"chatId": "123456789", "username": "@ivan", "phone": "+7..."})
  if (raw.startsWith('{') && raw.endsWith('}')) {
    try {
      const obj = JSON.parse(raw);
      const rawId = obj.chatId ?? obj.chat_id ?? obj['Chat ID'] ?? obj.id ?? obj.userId;
      if (rawId !== undefined && /^\d{5,15}$/.test(String(rawId).trim())) {
        result.chatId = String(rawId).trim();
      }
      const rawUser = obj.username ?? obj.tgUsername ?? obj['Telegram Username'] ?? obj.handle;
      const cleanUser = normalizeTelegramUsername(rawUser);
      if (cleanUser) {
        result.username = `@${cleanUser}`;
      }
      const rawPhone = obj.phone ?? obj['Телефон'] ?? obj.tel;
      if (rawPhone) {
        result.phone = normalizeQrPhone(String(rawPhone));
      }
      const rawName = obj.name ?? obj['Имя клиента'] ?? obj.fullName;
      if (rawName && typeof rawName === 'string') {
        result.name = rawName.trim();
      }
      if (result.chatId || result.username || result.phone) {
        return result;
      }
    } catch {
      // Not valid JSON — continue with text/URL parsing
    }
  }

  // 2. vCard payload
  if (/^BEGIN:VCARD/i.test(raw)) {
    const fnMatch = raw.match(/^FN(?:;[^:]*)?:(.+)$/im);
    if (fnMatch?.[1]) result.name = fnMatch[1].trim();
    const telMatch = raw.match(/^TEL(?:;[^:]*)?:(.+)$/im);
    if (telMatch?.[1]) result.phone = normalizeQrPhone(telMatch[1].trim());
    const tgUrlMatch = raw.match(/(?:https?:\/\/)?(?:t\.me|telegram\.me)\/([a-zA-Z0-9_+]+)/i);
    if (tgUrlMatch?.[1]) {
      const seg = tgUrlMatch[1];
      if (seg.startsWith('+')) {
        const ph = normalizeQrPhone(seg);
        if (ph) result.phone = ph;
      } else {
        const clean = normalizeTelegramUsername(seg);
        if (clean) result.username = `@${clean}`;
      }
    }
    if (result.chatId || result.username || result.phone || result.name) {
      return result;
    }
  }

  // 3. tg:// deep links
  // e.g. tg://user?id=123456789 | tg://resolve?domain=ivan | tg://resolve?phone=79991234567
  if (/^tg:\/\//i.test(raw)) {
    try {
      const normalizedUrl = raw.replace(/^tg:\/\//i, 'https://tg.local/');
      const parsed = new URL(normalizedUrl);
      const idParam = parsed.searchParams.get('id');
      if (idParam && /^\d{5,15}$/.test(idParam.trim())) {
        result.chatId = idParam.trim();
      }
      const domainParam = parsed.searchParams.get('domain');
      const cleanDomain = normalizeTelegramUsername(domainParam);
      if (cleanDomain) {
        result.username = `@${cleanDomain}`;
      }
      const phoneParam = parsed.searchParams.get('phone');
      if (phoneParam) {
        result.phone = normalizeQrPhone(phoneParam);
      }
      if (result.chatId || result.username || result.phone) {
        return result;
      }
    } catch {
      // Fallback regex below
    }
  }

  // 4. Web Telegram links: https://t.me/username, https://t.me/+79991234567, https://telegram.me/username
  const urlCandidate = /^(?:t\.me|telegram\.me|telegram\.dog)\//i.test(raw)
    ? `https://${raw}`
    : raw;
  if (/^https?:\/\/(?:www\.)?(?:t\.me|telegram\.me|telegram\.dog)\//i.test(urlCandidate)) {
    try {
      const parsed = new URL(urlCandidate);
      const idParam = parsed.searchParams.get('id');
      if (idParam && /^\d{5,15}$/.test(idParam.trim())) {
        result.chatId = idParam.trim();
      }

      const pathSegments = parsed.pathname.split('/').filter(Boolean);
      const firstSeg = pathSegments[0] || '';
      if (firstSeg) {
        if (firstSeg.startsWith('+')) {
          // Phone number link like t.me/+79991234567 (not random invite hash like t.me/+AbC123)
          const afterPlus = firstSeg.slice(1);
          if (/^\d{10,15}$/.test(afterPlus)) {
            result.phone = normalizeQrPhone(afterPlus);
          }
        } else if (firstSeg.toLowerCase() !== 'joinchat' && firstSeg.toLowerCase() !== 'addstickers' && firstSeg.toLowerCase() !== 'user') {
          const clean = normalizeTelegramUsername(firstSeg);
          if (clean) {
            result.username = `@${clean}`;
          }
        }
      }

      if (result.chatId || result.username || result.phone) {
        return result;
      }
    } catch {
      // Continue
    }
  }

  // 5. Pure numeric Chat ID
  if (/^\d{5,15}$/.test(raw)) {
    result.chatId = raw;
    return result;
  }

  // 6. Plain @username or bare username
  if (/^@[a-zA-Z0-9_]{3,64}$/.test(raw)) {
    const clean = normalizeTelegramUsername(raw);
    if (clean) {
      result.username = `@${clean}`;
      return result;
    }
  }

  // 7. Free-form text containing Chat ID and/or @username / t.me link
  const idMatch = raw.match(/(?:chat[\s_-]*id|user[\s_-]*id|tg[\s_-]*id|id)\s*[:=#]?\s*(\d{5,15})/i);
  if (idMatch?.[1]) {
    result.chatId = idMatch[1];
  }
  const atMatch = raw.match(/(?:^|\s)@([a-zA-Z0-9_]{3,64})\b/);
  if (atMatch?.[1]) {
    const clean = normalizeTelegramUsername(atMatch[1]);
    if (clean) result.username = `@${clean}`;
  } else {
    const linkMatch = raw.match(/(?:t\.me|telegram\.me)\/([a-zA-Z0-9_]{3,64})/i);
    if (linkMatch?.[1]) {
      const clean = normalizeTelegramUsername(linkMatch[1]);
      if (clean) result.username = `@${clean}`;
    }
  }

  return result;
}
