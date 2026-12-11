import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

const DEFAULT_ALLOWED_EMAILS = ['enverphoto@gmail.com'];

interface CertCache {
  certs: Record<string, string>;
  expiresAt: number;
}

let certCache: CertCache | null = null;

function getFirebaseProjectId(): string {
  const envProjectId = (
    process.env.FIREBASE_PROJECT_ID ||
    process.env.VITE_FIREBASE_PROJECT_ID ||
    ''
  ).trim();
  if (envProjectId) return envProjectId;

  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      if (parsed?.projectId) return String(parsed.projectId);
    }
  } catch {}
  return 'gen-lang-client-0270419717';
}

export function getAllowedServerEmails(): string[] {
  const raw = process.env.ADMIN_EMAILS || process.env.ALLOWED_ADMIN_EMAILS || '';
  const extra = raw
    .split(',')
    .map(s => s.trim().toLowerCase())
    .filter(Boolean);
  return Array.from(new Set([...DEFAULT_ALLOWED_EMAILS, ...extra]));
}

async function fetchGooglePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (certCache && certCache.expiresAt > now) {
    return certCache.certs;
  }

  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!resp.ok) {
    throw new Error(`Failed to fetch Google public certificates (HTTP ${resp.status})`);
  }

  const certs = (await resp.json()) as Record<string, string>;
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeMs = maxAgeMatch ? Number(maxAgeMatch[1]) * 1000 : 3600 * 1000;

  certCache = {
    certs,
    expiresAt: now + Math.max(60_000, maxAgeMs),
  };

  return certs;
}

function base64UrlDecode(str: string): Buffer {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/');
  const padLength = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLength), 'base64');
}

export interface VerifiedAdminToken {
  uid: string;
  email: string;
  emailVerified: boolean;
}

export async function verifyFirebaseAdminRequest(req: any): Promise<VerifiedAdminToken> {
  const authHeader = req?.headers?.authorization || req?.headers?.Authorization || '';
  const match = String(authHeader).match(/^Bearer\s+(.+)$/i);
  if (!match || !match[1]) {
    throw new Error('Требуется авторизация через Google (отсутствует токен доступа).');
  }

  const token = match[1].trim();
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Некорректный формат токена авторизации.');
  }

  const [headerB64, payloadB64, signatureB64] = parts;
  let header: any;
  let payload: any;
  try {
    header = JSON.parse(base64UrlDecode(headerB64).toString('utf8'));
    payload = JSON.parse(base64UrlDecode(payloadB64).toString('utf8'));
  } catch {
    throw new Error('Не удалось декодировать токен авторизации.');
  }

  if (header?.alg !== 'RS256' || !header?.kid) {
    throw new Error('Неподдерживаемый алгоритм подписи токена.');
  }

  const certs = await fetchGooglePublicCerts();
  const certPem = certs[header.kid];
  if (!certPem) {
    // Bust cache once and retry in case Google rotated keys
    certCache = null;
    const freshCerts = await fetchGooglePublicCerts();
    if (!freshCerts[header.kid]) {
      throw new Error('Ключ подписи токена не найден.');
    }
    return verifyTokenWithCert(freshCerts[header.kid], headerB64, payloadB64, signatureB64, payload);
  }

  return verifyTokenWithCert(certPem, headerB64, payloadB64, signatureB64, payload);
}

function verifyTokenWithCert(
  certPem: string,
  headerB64: string,
  payloadB64: string,
  signatureB64: string,
  payload: any
): VerifiedAdminToken {
  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();

  const signature = base64UrlDecode(signatureB64);
  const isValid = verifier.verify(certPem, signature);
  if (!isValid) {
    throw new Error('Подпись токена авторизации недействительна.');
  }

  const projectId = getFirebaseProjectId();
  const nowSec = Math.floor(Date.now() / 1000);

  if (payload?.aud !== projectId) {
    throw new Error('Токен выдан для другого проекта.');
  }
  if (payload?.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error('Неверный издатель токена.');
  }
  if (!payload?.sub || typeof payload.sub !== 'string') {
    throw new Error('Отсутствует идентификатор пользователя.');
  }
  if (typeof payload?.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Срок действия сессии истёк. Обновите вход через Google.');
  }
  if (typeof payload?.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new Error('Некорректное время выдачи токена.');
  }

  const email = typeof payload?.email === 'string' ? payload.email.trim().toLowerCase() : '';
  const emailVerified = Boolean(payload?.email_verified);
  if (!email || !emailVerified) {
    throw new Error('Email пользователя не подтверждён.');
  }

  const allowed = getAllowedServerEmails();
  if (!allowed.includes(email)) {
    throw new Error(`Доступ запрещён для ${email}. Обратитесь к администратору.`);
  }

  return {
    uid: payload.sub,
    email,
    emailVerified,
  };
}

export async function verifyCronOrAdminRequest(req: any): Promise<void> {
  const cronSecret = process.env.CRON_SECRET?.trim();
  const authHeader = String(req?.headers?.authorization || req?.headers?.Authorization || '');
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const bearer = match?.[1]?.trim() || '';

  if (cronSecret && bearer) {
    const expectedBuf = Buffer.from(cronSecret, 'utf8');
    const actualBuf = Buffer.from(bearer, 'utf8');
    if (
      expectedBuf.length === actualBuf.length &&
      crypto.timingSafeEqual(expectedBuf, actualBuf)
    ) {
      return;
    }
  }

  await verifyFirebaseAdminRequest(req);
}

