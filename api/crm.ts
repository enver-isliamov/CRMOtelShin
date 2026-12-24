import { Pool } from 'pg';
import crypto from 'crypto';
import { verifyFirebaseAdminRequest } from '../utils/firebaseServerAuth';
import { fetchAllowedGoogleSheetCsv } from '../utils/googleSheetUrl';

let cachedPool: Pool | null = null;

// Clean connection string to prevent conflicts with JS config
function getCleanConnectionString(url: string) {
  try {
    const connectionUrl = new URL(url);
    connectionUrl.searchParams.delete('sslmode');
    connectionUrl.searchParams.delete('sslrootcert');
    return connectionUrl.toString();
  } catch (e) {
    return url;
  }
}

// Initialize or retrieve the Postgres database pool.
function getDbPool() {
  if (cachedPool) return cachedPool;
  
  const rawConnectionString = 
    process.env.POSTGRES_URL || 
    process.env.POSTGRES_PRISMA_URL ||
    process.env.STOREGE_POSTGRES_URL || 
    process.env.STOREGE_POSTGRES_PRISMA_URL ||
    process.env.POSTGRES_URL_NON_POOLING || 
    process.env.STOREGE_POSTGRES_URL_NON_POOLING ||
    process.env.SUPABASE_DB_URL ||
    process.env.DATABASE_URL;

  if (!rawConnectionString) {
    console.error("DATABASE_ERROR: No connection string found in environment variables.");
    throw new Error("POSTGRES_URL is not defined. Check Vercel Environment Variables.");
  }

  const connectionString = getCleanConnectionString(rawConnectionString);
  
  cachedPool = new Pool({
    connectionString,
    ssl: { rejectUnauthorized: false }, // Обязательно для Vercel/Neon
    max: 10,
    connectionTimeoutMillis: 10000,
  });
  
  return cachedPool;
}

// Log an action to the history table.
async function logHistory(pool: Pool, clientId: string, user: string, action: string, details: string) {
  try {
    await pool.query(
      'INSERT INTO history (client_id, user_name, action, details) VALUES ($1, $2, $3, $4)',
      [clientId, user, action, details]
    );
  } catch (e) {
    console.warn("History log failed:", e);
  }
}

// Send a Telegram message using the bot token from environment variables.
async function crmSendMessage(chatId: string | number, message: string): Promise<{ ok: boolean; description?: string }> {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) {
    throw new Error("TELEGRAM_BOT_TOKEN не задан в переменных окружения (Secrets / Vercel).");
  }
  if (!chatId) {
    throw new Error("Не указан Chat ID получателя.");
  }

  const sanitized = String(message || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<p.*?>/gi, '')
    .replace(/&nbsp;/g, ' ')
    .trim();

  const resp = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: String(chatId),
      text: sanitized,
      parse_mode: 'HTML'
    })
  });
  const data = await resp.json().catch(() => null);
  if (!resp.ok || !data?.ok) {
    throw new Error(data?.description || `Ошибка Telegram API (HTTP ${resp.status})`);
  }
  return data;
}

function resolveWebhookUrl(req: any, payload: any): string {
  const requested = typeof payload?.webhookUrl === 'string' ? payload.webhookUrl.trim() : '';
  if (requested && requested.startsWith('https://') && !requested.includes('localhost') && !requested.includes('127.0.0.1')) {
    return requested;
  }

  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL.replace(/^https?:\/\//, '')}/api/bot`;
  }

  const forwardedHost = req?.headers?.['x-forwarded-host'] || req?.headers?.host || '';
  if (forwardedHost && !String(forwardedHost).includes('localhost') && !String(forwardedHost).includes('127.0.0.1')) {
    return `https://${String(forwardedHost).split(',')[0].trim()}/api/bot`;
  }

  if (process.env.VERCEL_URL) {
    return `https://${process.env.VERCEL_URL.replace(/^https?:\/\//, '')}/api/bot`;
  }

  return '';
}

// Legacy GAS sync neutralized to ensure full independence from Google Apps Script
async function syncToGas(_googleSheetId: string | undefined, _action: string, _payload: any) {
  // No-op: CRM operates independently without Google Apps Script
  return;
}

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') return res.status(405).end();

  // ROBUST BODY PARSING
  let payload = req.body;
  if (typeof payload === 'string') {
      try {
          payload = JSON.parse(payload);
      } catch (e) {
          console.error("Failed to parse string body:", payload);
      }
  }

  if (!payload || typeof payload !== 'object') {
      return res.status(400).json({ status: 'error', message: 'Invalid request body (JSON expected)' });
  }

  const action = payload.action;
  const PUBLIC_CRM_ACTIONS = new Set(['get_client_by_chatid', 'submit_lead']);
  let verifiedAdminEmail = '';

  if (!PUBLIC_CRM_ACTIONS.has(String(action || ''))) {
    try {
      const admin = await verifyFirebaseAdminRequest(req);
      verifiedAdminEmail = admin.email;
      if (!payload.user) {
        payload.user = admin.email;
      }
    } catch (authErr: any) {
      return res.status(401).json({
        status: 'error',
        code: 'UNAUTHORIZED',
        message: authErr?.message || 'Требуется авторизация администратора через Google.',
      });
    }
  }

  if (action === 'submit_lead') {
    const rawName = String(payload.name || '').trim().slice(0, 180);
    const rawPhone = String(payload.phone || '').trim().slice(0, 40);
    const rawChatId = String(payload.chatId || '').trim().slice(0, 64);
    const rawUsername = String(payload.username || '').trim().replace(/^@/, '').slice(0, 64);
    const rawTariff = String(payload.tariff || '').trim().slice(0, 80);
    const rawCity = String(payload.city || '').trim().slice(0, 80);
    const rawScale = String(payload.scale || '').trim().slice(0, 80);
    const rawComment = String(payload.comment || '').trim().slice(0, 500);

    if (!rawName || !rawPhone) {
      return res.status(400).json({ status: 'error', message: 'Укажите имя и контактный телефон.' });
    }

    const escHtml = (s: string) =>
      s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

    const isMiniApp = rawChatId && rawChatId !== 'WEB_SAAS_LANDING';
    const title = isMiniApp ? '🔥 <b>НОВЫЙ ЛИД ИЗ MINI APP</b>' : '🚀 <b>ЗАЯВКА НА ПОДКЛЮЧЕНИЕ OTELSHIN CRM</b>';
    const extraLines = [
      rawTariff ? `💼 <b>Тариф:</b> ${escHtml(rawTariff)}` : '',
      rawCity ? `📍 <b>Город:</b> ${escHtml(rawCity)}` : '',
      rawScale ? `📦 <b>Объём:</b> ${escHtml(rawScale)}` : '',
      rawComment ? `💬 <b>Комментарий:</b> ${escHtml(rawComment)}` : '',
    ].filter(Boolean).join('\n');

    const adminMsg = `${title}\n\n👤 <b>Имя / Компания:</b> ${escHtml(rawName)}\n📞 <b>Тел:</b> <code>${escHtml(rawPhone)}</code>${
      extraLines ? `\n${extraLines}` : ''
    }${rawUsername ? `\n🔗 <b>TG:</b> @${escHtml(rawUsername)}` : ''}${
      isMiniApp ? `\n🆔 <b>ID:</b> <code>${escHtml(rawChatId)}</code>` : ''
    }`;

    const adminTarget =
      process.env.ADMIN_CHAT_ID?.trim() ||
      process.env.TELEGRAM_CHAT_ID?.trim() ||
      (/^-?\d+$/.test(rawChatId) ? rawChatId : '');
    if (adminTarget && process.env.TELEGRAM_BOT_TOKEN?.trim()) {
      try {
        await crmSendMessage(adminTarget, adminMsg);
      } catch (tgErr) {
        console.warn('[submit_lead] Telegram delivery failed:', tgErr);
      }
    }

    try {
      const optionalPool = getDbPool();
      const leadSummary = [
        `Лид: ${rawName}, ${rawPhone}`,
        rawTariff ? `Тариф: ${rawTariff}` : '',
        rawCity ? `Город: ${rawCity}` : '',
        rawScale ? `Объём: ${rawScale}` : '',
        rawComment ? `Комментарий: ${rawComment}` : '',
      ].filter(Boolean).join(' · ');
      await logHistory(
        optionalPool,
        'LEAD',
        isMiniApp ? 'Mini App' : 'SaaS Landing',
        isMiniApp ? 'Новая заявка (Mini App)' : `Заявка SaaS (${rawTariff || 'Демо'})`,
        leadSummary
      );
    } catch {
      // Optional DB logging should not block lead acceptance
    }

    return res.status(200).json({ status: 'success', message: 'Заявка успешно отправлена!' });
  }

  // SPECIAL ACTION: Proxy Google Sheet CSV (no DB required)
  if (action === 'fetch_google_sheet_csv') {
    const targetUrl = payload.url;
    if (!targetUrl || typeof targetUrl !== 'string') {
      return res.status(400).json({ status: 'error', message: 'Не указан URL таблицы Google' });
    }

    try {
      const resp = await fetchAllowedGoogleSheetCsv(targetUrl);

      if (!resp.ok) {
        return res.status(200).json({
          status: 'error',
          message: `Ошибка загрузки таблицы (код ${resp.status}: ${resp.statusText}). Проверьте правильность ссылки.`
        });
      }

      const text = await resp.text();

      // Check if Google redirected to a login or private view HTML page
      if (text.includes('<html') || text.includes('<!DOCTYPE') || text.includes('accounts.google.com') || text.includes('ServiceLogin')) {
        return res.status(200).json({
          status: 'error',
          code: 'PRIVATE_SHEET',
          message: 'Таблица закрыта настройками приватности Google. Откройте к ней доступ: в таблице нажмите «Настройки доступа» (или «Поделиться») ➔ выберите «Все, у кого есть ссылка» (Читатель).'
        });
      }

      return res.status(200).json({
        status: 'success',
        csv: text
      });
    } catch (fetchErr: any) {
      return res.status(200).json({
        status: 'error',
        message: `Ошибка при скачивании таблицы: ${fetchErr?.message || fetchErr}`
      });
    }
  }

  // ACTION: Return public Supabase & Bot configuration flags
  if (action === 'get_public_config') {
    const hasPg = Boolean(
      process.env.POSTGRES_URL ||
      process.env.POSTGRES_PRISMA_URL ||
      process.env.STOREGE_POSTGRES_URL ||
      process.env.STOREGE_POSTGRES_PRISMA_URL ||
      process.env.POSTGRES_URL_NON_POOLING ||
      process.env.STOREGE_POSTGRES_URL_NON_POOLING ||
      process.env.SUPABASE_DB_URL ||
      process.env.DATABASE_URL
    );
    return res.status(200).json({
      status: 'success',
      supabaseUrl:
        process.env.VITE_SUPABASE_URL ||
        process.env.SUPABASE_URL ||
        process.env.STOREGE_SUPABASE_URL ||
        process.env.NEXT_PUBLIC_SUPABASE_URL ||
        process.env.NEXT_PUBLIC_STOREGE_SUPABASE_URL ||
        '',
      supabaseKey:
        process.env.VITE_SUPABASE_ANON_KEY ||
        process.env.SUPABASE_ANON_KEY ||
        process.env.STOREGE_SUPABASE_ANON_KEY ||
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
        process.env.NEXT_PUBLIC_STOREGE_SUPABASE_ANON_KEY ||
        process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
        process.env.SUPABASE_PUBLISHABLE_KEY ||
        process.env.STOREGE_SUPABASE_PUBLISHABLE_KEY ||
        process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
        process.env.NEXT_PUBLIC_STOREGE_SUPABASE_PUBLISHABLE_KEY ||
        process.env.SUPABASE_KEY ||
        '',
      hasPostgres: hasPg,
      hasPostgresUrl: hasPg,
      hasBotToken: Boolean(process.env.TELEGRAM_BOT_TOKEN?.trim()),
      hasAdminChatId: Boolean(process.env.ADMIN_CHAT_ID?.trim() || process.env.TELEGRAM_CHAT_ID?.trim())
    });
  }

  // TELEGRAM BOT ACTIONS (do not require Postgres connection)
  if (action === 'get_bot_status' || action === 'get_webhook_info') {
    const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
    const expectedWebhookUrl = resolveWebhookUrl(req, payload);
    if (!botToken) {
      return res.status(200).json({
        status: 'error',
        code: 'NO_BOT_TOKEN',
        hasBotToken: false,
        hasAdminChatId: Boolean(process.env.ADMIN_CHAT_ID?.trim()),
        expectedWebhookUrl,
        message: 'Переменная TELEGRAM_BOT_TOKEN не найдена на сервере (Vercel Secrets / Environment Variables). После добавления токена сделайте Redeploy.'
      });
    }
    try {
      const [meRes, infoRes] = await Promise.all([
        fetch(`https://api.telegram.org/bot${botToken}/getMe`),
        fetch(`https://api.telegram.org/bot${botToken}/getWebhookInfo`)
      ]);
      const meData = await meRes.json();
      const infoData = await infoRes.json();
      if (!meData?.ok) {
        return res.status(200).json({
          status: 'error',
          code: 'INVALID_BOT_TOKEN',
          hasBotToken: true,
          hasAdminChatId: Boolean(process.env.ADMIN_CHAT_ID?.trim()),
          expectedWebhookUrl,
          message: `Токен Telegram недействителен: ${meData?.description || 'Ошибка проверки getMe'}`
        });
      }
      return res.status(200).json({
        status: 'success',
        hasBotToken: true,
        hasAdminChatId: Boolean(process.env.ADMIN_CHAT_ID?.trim()),
        expectedWebhookUrl,
        botInfo: meData.result,
        info: infoData.result
      });
    } catch (tgErr: any) {
      return res.status(200).json({
        status: 'error',
        hasBotToken: true,
        hasAdminChatId: Boolean(process.env.ADMIN_CHAT_ID?.trim()),
        expectedWebhookUrl,
        message: `Ошибка связи с Telegram API: ${tgErr?.message || tgErr}`
      });
    }
  }

  if (action === 'set_bot_webhook') {
    const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
    if (!botToken) {
      return res.status(200).json({
        status: 'error',
        code: 'NO_BOT_TOKEN',
        message: 'TELEGRAM_BOT_TOKEN не задан на сервере. Добавьте токен в Secrets / Vercel и переразверните проект.'
      });
    }
    const webhookUrl = resolveWebhookUrl(req, payload);
    if (!webhookUrl) {
      return res.status(200).json({
        status: 'error',
        message: 'Не удалось определить публичный HTTPS URL домена (Vercel / Host). Откройте приложение по боевому домену и повторите попытку.'
      });
    }
    const tokenBotId = botToken.split(':')[0]?.trim() || '';
    const isWebsiteClientBot = tokenBotId === '7736209408';
    const isRestoringWebsiteWebhook = webhookUrl.includes('otelshin.ru/api/telegram-webhook');
    if (isWebsiteClientBot && !isRestoringWebsiteWebhook) {
      return res.status(200).json({
        status: 'error',
        code: 'WEBSITE_BOT_PROTECTED',
        message: 'Стоп! В TELEGRAM_BOT_TOKEN сейчас стоит клиентский бот сайта Otelshin.ru (ID 7736209408). Его нельзя привязывать к CRM — замените токен в Vercel (crm-otel-shin) на служебного бота CRM.'
      });
    }
    try {
      const webhookPayload: Record<string, any> = {
        url: webhookUrl,
        allowed_updates: ['message', 'callback_query'],
        drop_pending_updates: Boolean(payload?.dropPendingUpdates)
      };
      const webhookSecret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
      if (webhookSecret && !payload?.skipSecretToken) {
        webhookPayload.secret_token = webhookSecret;
      }
      const hookResponse = await fetch(`https://api.telegram.org/bot${botToken}/setWebhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(webhookPayload)
      });
      const hookData = await hookResponse.json();
      if (!hookData?.ok) {
        return res.status(200).json({
          status: 'error',
          message: `Telegram отклонил Webhook (${webhookUrl}): ${hookData?.description || 'Неизвестная ошибка'}`
        });
      }
      const [meRes, infoRes] = await Promise.all([
        fetch(`https://api.telegram.org/bot${botToken}/getMe`),
        fetch(`https://api.telegram.org/bot${botToken}/getWebhookInfo`)
      ]);
      const meData = await meRes.json().catch(() => null);
      const infoData = await infoRes.json().catch(() => null);

      return res.status(200).json({
        status: 'success',
        message: `Webhook привязан к ${webhookUrl}`,
        webhookUrl,
        botInfo: meData?.result || null,
        info: infoData?.result || null
      });
    } catch (hookErr: any) {
      return res.status(200).json({
        status: 'error',
        message: `Ошибка привязки Webhook: ${hookErr?.message || hookErr}`
      });
    }
  }

  if (action === 'sendMessage') {
    try {
      await crmSendMessage(payload.chatId, payload.message);
      return res.status(200).json({ status: 'success', message: 'Сообщение отправлено' });
    } catch (msgErr: any) {
      return res.status(200).json({ status: 'error', message: msgErr?.message || 'Ошибка отправки в Telegram' });
    }
  }

  if (action === 'resolve_telegram_username') {
    const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
    if (!botToken) {
      return res.status(200).json({
        status: 'error',
        code: 'NO_BOT_TOKEN',
        message: 'TELEGRAM_BOT_TOKEN не задан на сервере.',
      });
    }

    const rawChatId = String(payload.chatId || '').trim();
    const clientId = String(payload.clientId || '').trim();
    if (!rawChatId || !/^-?\d+$/.test(rawChatId)) {
      return res.status(200).json({
        status: 'error',
        message: 'Укажите числовой Telegram Chat ID для получения @username.',
      });
    }

    try {
      const tgResp = await fetch(
        `https://api.telegram.org/bot${botToken}/getChat?chat_id=${encodeURIComponent(rawChatId)}`
      );
      const tgData = await tgResp.json().catch(() => null);
      if (!tgResp.ok || !tgData?.ok) {
        return res.status(200).json({
          status: 'error',
          code: 'TELEGRAM_CHAT_NOT_FOUND',
          message:
            tgData?.description ||
            'Бот не смог получить данные этого Chat ID (пользователь должен хотя бы раз написать боту).',
        });
      }

      const chatResult = tgData.result || {};
      const candidate = String(
        chatResult.username ||
          (Array.isArray(chatResult.active_usernames) ? chatResult.active_usernames[0] : '') ||
          ''
      )
        .trim()
        .replace(/^@+/, '');

      const cleanUsername = /^[a-zA-Z0-9_]{3,64}$/.test(candidate) ? candidate : '';
      const formattedUsername = cleanUsername ? `@${cleanUsername}` : '';
      let persisted = false;

      if (formattedUsername) {
        try {
          const optionalPool = getDbPool();
          if (clientId) {
            await optionalPool.query(
              `UPDATE clients
               SET data = jsonb_set(COALESCE(data, '{}'::jsonb), '{"Telegram Username"}', to_jsonb($1::text), true),
                   updated_at = NOW()
               WHERE id = $2 OR data->>'Chat ID' = $3`,
              [formattedUsername, clientId, rawChatId]
            );
          } else {
            await optionalPool.query(
              `UPDATE clients
               SET data = jsonb_set(COALESCE(data, '{}'::jsonb), '{"Telegram Username"}', to_jsonb($1::text), true),
                   updated_at = NOW()
               WHERE data->>'Chat ID' = $2`,
              [formattedUsername, rawChatId]
            );
          }
          persisted = true;
        } catch (dbErr) {
          console.warn('[resolve_telegram_username] DB persist skipped:', (dbErr as any)?.message || dbErr);
        }
      }

      return res.status(200).json({
        status: 'success',
        found: Boolean(cleanUsername),
        username: formattedUsername,
        cleanUsername,
        firstName: String(chatResult.first_name || ''),
        lastName: String(chatResult.last_name || ''),
        persisted,
        message: cleanUsername
          ? `Найден Telegram username: ${formattedUsername}`
          : 'У этого пользователя в Telegram не задан публичный @username.',
      });
    } catch (err: any) {
      return res.status(200).json({
        status: 'error',
        message: `Ошибка запроса к Telegram API: ${err?.message || err}`,
      });
    }
  }

  if (action === 'resolve_telegram_chat_id') {
    const cleanUsername = String(payload.username || '')
      .trim()
      .replace(/^@+/, '')
      .toLowerCase();
    const phoneDigits = String(payload.phone || '').replace(/\D/g, '');
    const phoneTail = phoneDigits.length >= 10 ? phoneDigits.slice(-10) : '';

    if (!cleanUsername && !phoneTail) {
      return res.status(200).json({
        status: 'error',
        message: 'Не передан @username или телефон для поиска Chat ID.',
      });
    }

    let foundChatId = '';
    let foundSource: 'database' | 'telegram' | null = null;

    // 1. Check CRM PostgreSQL clients (active + archived) by Telegram Username or phone tail
    try {
      const optionalPool = getDbPool();
      if (cleanUsername) {
        const byUserRes = await optionalPool.query(
          `SELECT COALESCE(NULLIF(TRIM(chat_id), ''), NULLIF(TRIM(data->>'Chat ID'), '')) AS cid
           FROM clients
           WHERE LOWER(REPLACE(COALESCE(data->>'Telegram Username', ''), '@', '')) = $1
             AND COALESCE(NULLIF(TRIM(chat_id), ''), NULLIF(TRIM(data->>'Chat ID'), '')) ~ '^[0-9]{5,15}$'
           ORDER BY updated_at DESC NULLS LAST
           LIMIT 1`,
          [cleanUsername]
        );
        const cid = String(byUserRes.rows[0]?.cid || '').trim();
        if (/^\d{5,15}$/.test(cid)) {
          foundChatId = cid;
          foundSource = 'database';
        }
      }

      if (!foundChatId && phoneTail) {
        const byPhoneRes = await optionalPool.query(
          `SELECT COALESCE(NULLIF(TRIM(chat_id), ''), NULLIF(TRIM(data->>'Chat ID'), '')) AS cid
           FROM clients
           WHERE RIGHT(regexp_replace(COALESCE(phone, data->>'Телефон', ''), '\\D', '', 'g'), 10) = $1
             AND COALESCE(NULLIF(TRIM(chat_id), ''), NULLIF(TRIM(data->>'Chat ID'), '')) ~ '^[0-9]{5,15}$'
           ORDER BY updated_at DESC NULLS LAST
           LIMIT 1`,
          [phoneTail]
        );
        const cid = String(byPhoneRes.rows[0]?.cid || '').trim();
        if (/^\d{5,15}$/.test(cid)) {
          foundChatId = cid;
          foundSource = 'database';
        }
      }
    } catch (dbErr) {
      console.warn('[resolve_telegram_chat_id] DB lookup skipped:', (dbErr as any)?.message || dbErr);
    }

    // 2. Fallback: Telegram Bot API getChat?chat_id=@username (works for public chats/channels)
    if (!foundChatId && cleanUsername) {
      const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
      if (botToken) {
        try {
          const tgResp = await fetch(
            `https://api.telegram.org/bot${botToken}/getChat?chat_id=${encodeURIComponent(`@${cleanUsername}`)}`
          );
          const tgData = await tgResp.json().catch(() => null);
          const tgId = tgData?.ok && tgData?.result?.id ? String(tgData.result.id) : '';
          if (/^-?\d{5,15}$/.test(tgId)) {
            foundChatId = tgId;
            foundSource = 'telegram';
          }
        } catch {
          // Ignore Telegram API error (Telegram hides private user numeric IDs from @username lookups)
        }
      }
    }

    return res.status(200).json({
      status: 'success',
      found: Boolean(foundChatId),
      chatId: foundChatId,
      source: foundSource,
      message: foundChatId
        ? `Найден Chat ID: ${foundChatId}`
        : 'Telegram не отдаёт числовой Chat ID по @username для новых пользователей — он заполнится автоматически, когда клиент запустит бота.',
    });
  }

  if (action === 'system_self_test') {
    const pgKeyCandidates = [
      'POSTGRES_URL',
      'POSTGRES_PRISMA_URL',
      'STOREGE_POSTGRES_URL',
      'STOREGE_POSTGRES_PRISMA_URL',
      'POSTGRES_URL_NON_POOLING',
      'STOREGE_POSTGRES_URL_NON_POOLING',
      'SUPABASE_DB_URL',
      'DATABASE_URL',
    ];
    const postgresEnvKey = pgKeyCandidates.find((k) => Boolean(process.env[k]?.trim())) || null;

    const requiredTables = ['clients', 'templates', 'settings', 'history', 'messages', 'masters'];
    let dbConnected = false;
    let dbName = '';
    let dbError = '';
    let missingTables: string[] = [...requiredTables];
    let counts = { activeClients: 0, archiveClients: 0, templates: 0, history: 0 };
    let cronTimeSetting = '';

    if (postgresEnvKey) {
      try {
        const testPool = getDbPool();
        const dbInfo = await testPool.query('SELECT NOW() as now, current_database() as db');
        dbConnected = true;
        dbName = String(dbInfo.rows[0]?.db || '');

        const tablesRes = await testPool.query(
          `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name = ANY($1::text[])`,
          [requiredTables]
        );
        const existingSet = new Set(tablesRes.rows.map((r: any) => String(r.table_name)));
        missingTables = requiredTables.filter((t) => !existingSet.has(t));

        if (existingSet.has('clients')) {
          const cRes = await testPool.query(
            'SELECT COUNT(*) FILTER (WHERE is_archived = FALSE)::int AS active_count, COUNT(*) FILTER (WHERE is_archived = TRUE)::int AS archive_count FROM clients'
          );
          counts.activeClients = cRes.rows[0]?.active_count ?? 0;
          counts.archiveClients = cRes.rows[0]?.archive_count ?? 0;
        }
        if (existingSet.has('templates')) {
          const tRes = await testPool.query('SELECT COUNT(*)::int AS cnt FROM templates');
          counts.templates = tRes.rows[0]?.cnt ?? 0;
        }
        if (existingSet.has('history')) {
          const hRes = await testPool.query('SELECT COUNT(*)::int AS cnt FROM history');
          counts.history = hRes.rows[0]?.cnt ?? 0;
        }
        if (existingSet.has('settings')) {
          const sRes = await testPool.query(`SELECT value FROM settings WHERE key = 'cronTime' LIMIT 1`);
          cronTimeSetting = String(sRes.rows[0]?.value || '').trim();
        }
      } catch (err: any) {
        dbConnected = false;
        dbError = err?.message || 'Ошибка подключения к PostgreSQL';
      }
    } else {
      dbError = 'Не найдена строка подключения к PostgreSQL (POSTGRES_URL / STOREGE_POSTGRES_URL).';
    }

    const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim() || '';
    const hasWebhookSecret = Boolean(process.env.TELEGRAM_WEBHOOK_SECRET?.trim());
    const adminChatEnvKey = process.env.ADMIN_CHAT_ID?.trim()
      ? 'ADMIN_CHAT_ID'
      : process.env.TELEGRAM_CHAT_ID?.trim()
      ? 'TELEGRAM_CHAT_ID'
      : null;

    const expectedWebhookUrl = resolveWebhookUrl(req, payload);
    let tgValid = false;
    let tgBotId = botToken ? (botToken.split(':')[0]?.trim() || '') : '';
    let tgUsername = '';
    let tgFirstName = '';
    let tgWebhookUrl = '';
    let tgPendingCount = 0;
    let tgLastError = '';
    let tgApiError = '';

    if (botToken) {
      try {
        const [meRes, infoRes] = await Promise.all([
          fetch(`https://api.telegram.org/bot${botToken}/getMe`),
          fetch(`https://api.telegram.org/bot${botToken}/getWebhookInfo`),
        ]);
        const meData = await meRes.json().catch(() => null);
        const infoData = await infoRes.json().catch(() => null);
        if (meData?.ok) {
          tgValid = true;
          tgBotId = String(meData.result?.id || tgBotId);
          tgUsername = String(meData.result?.username || '');
          tgFirstName = String(meData.result?.first_name || '');
          tgWebhookUrl = String(infoData?.result?.url || '');
          tgPendingCount = Number(infoData?.result?.pending_update_count ?? 0);
          tgLastError = String(infoData?.result?.last_error_message || '');
        } else {
          tgApiError = String(meData?.description || 'Токен отклонён Telegram API');
        }
      } catch (e: any) {
        tgApiError = e?.message || 'Не удалось связаться с api.telegram.org';
      }
    }

    return res.status(200).json({
      status: 'success',
      checkedAt: new Date().toISOString(),
      environment: {
        isVercel: Boolean(process.env.VERCEL),
        vercelEnv: process.env.VERCEL_ENV || (process.env.VERCEL ? 'production' : 'local-dev'),
        detectedOrigin: expectedWebhookUrl ? expectedWebhookUrl.replace(/\/api\/bot$/, '') : '',
      },
      auth: {
        adminEmail: verifiedAdminEmail,
        firebaseProjectId:
          (process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID || 'gen-lang-client-0270419717').trim(),
        hasServerProjectIdEnv: Boolean(process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID),
        hasAdminAllowlistEnv: Boolean(process.env.ADMIN_EMAILS || process.env.ALLOWED_ADMIN_EMAILS),
      },
      database: {
        postgresEnvKey,
        connected: dbConnected,
        dbName,
        error: dbError,
        missingTables,
        tablesReady: dbConnected && missingTables.length === 0,
        counts,
        hasSupabaseUrl: Boolean(
          process.env.SUPABASE_URL ||
            process.env.VITE_SUPABASE_URL ||
            process.env.STOREGE_SUPABASE_URL ||
            process.env.NEXT_PUBLIC_STOREGE_SUPABASE_URL
        ),
        hasSupabaseServiceKey: Boolean(
          process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.STOREGE_SUPABASE_SERVICE_ROLE_KEY
        ),
      },
      telegram: {
        hasBotToken: Boolean(botToken),
        tokenValid: tgValid,
        botId: tgBotId,
        botUsername: tgUsername,
        botFirstName: tgFirstName,
        hasWebhookSecret,
        adminChatEnvKey,
        expectedWebhookUrl,
        webhookUrl: tgWebhookUrl,
        webhookMatches: Boolean(expectedWebhookUrl && tgWebhookUrl === expectedWebhookUrl),
        pendingCount: tgPendingCount,
        lastError: tgLastError,
        apiError: tgApiError,
      },
      cron: {
        hasCronSecret: Boolean(process.env.CRON_SECRET?.trim()),
        cronTimeSetting: cronTimeSetting || '5 11 * * *',
      },
    });
  }
  
  let pool;
  try {
    pool = getDbPool();
  } catch (e: any) {
    return res.status(500).json({ status: 'error', message: "Configuration Error: " + e.message });
  }

  const user = payload.user || 'System';
  
  let result: any = { status: 'success' };
  
  try {
    switch (action) {
      case 'testconnection': {
        const dbRes = await pool.query('SELECT NOW() as now, current_database() as db');
        let activeCount = 0;
        let archiveCount = 0;
        let tablesFound = true;
        try {
          const countRes = await pool.query(
            'SELECT COUNT(*) FILTER (WHERE is_archived = FALSE)::int AS active_count, COUNT(*) FILTER (WHERE is_archived = TRUE)::int AS archive_count FROM clients'
          );
          activeCount = countRes.rows[0]?.active_count ?? 0;
          archiveCount = countRes.rows[0]?.archive_count ?? 0;
        } catch (tblErr: any) {
          if (tblErr?.code === '42P01') {
            tablesFound = false;
          }
        }
        result.message = tablesFound
          ? `Подключение к Supabase PostgreSQL активно (в базе: ${activeCount} активных, ${archiveCount} в архиве).`
          : 'Подключение к PostgreSQL есть, но таблицы еще не созданы. Нажмите «Создать / обновить таблицы».';
        result.details = `Database: ${dbRes.rows[0].db}, Server Time: ${dbRes.rows[0].now}`;
        result.clientsCount = activeCount;
        result.archiveCount = archiveCount;
        result.tablesFound = tablesFound;
        break;
      }

      case 'getclients':
        const clientsRes = await pool.query('SELECT data FROM clients WHERE is_archived = FALSE ORDER BY created_at DESC');
        const archiveRes = await pool.query('SELECT data FROM clients WHERE is_archived = TRUE ORDER BY updated_at DESC');
        result.clients = clientsRes.rows.map(r => r.data);
        result.archive = archiveRes.rows.map(r => r.data);
        break;

      case 'add': {
        const newClient = payload.client;
        if (!newClient || !newClient.id) {
          throw new Error('Не переданы данные клиента для добавления');
        }
        await pool.query(
          `INSERT INTO clients (id, contract, name, phone, status, is_archived, data)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           ON CONFLICT (id) DO UPDATE SET
             contract = COALESCE(EXCLUDED.contract, clients.contract),
             name = COALESCE(EXCLUDED.name, clients.name),
             phone = COALESCE(EXCLUDED.phone, clients.phone),
             status = COALESCE(EXCLUDED.status, clients.status),
             is_archived = EXCLUDED.is_archived,
             data = EXCLUDED.data,
             updated_at = NOW()`,
          [newClient.id, newClient['Договор'], newClient['Имя клиента'], newClient['Телефон'], newClient['Статус сделки'], Boolean(newClient.is_archived), JSON.stringify(newClient)]
        );
        await logHistory(pool, newClient.id, user, 'Клиент создан', 'Добавлен через CRM');
        await syncToGas(payload.googleSheetId, 'sync_client', { client: newClient, user });
        result.newId = newClient.id;
        break;
      }

      case 'update':
      case 'edit': {
        const updatedClient = payload.client || payload.updatedClient;
        if (!updatedClient || !updatedClient.id) {
          throw new Error('Не передан ID клиента для обновления');
        }
        const existingRes = await pool.query('SELECT data, contract, name, phone, status, is_archived FROM clients WHERE id = $1', [updatedClient.id]);
        let mergedData = updatedClient;
        let contract = updatedClient['Договор'];
        let name = updatedClient['Имя клиента'];
        let phone = updatedClient['Телефон'];
        let status = updatedClient['Статус сделки'];
        let isArchived = Boolean(updatedClient.is_archived);

        if (existingRes.rowCount && existingRes.rowCount > 0) {
          const oldRow = existingRes.rows[0];
          mergedData = { ...(oldRow.data || {}), ...updatedClient };
          contract = contract || oldRow.contract || mergedData['Договор'];
          name = name || oldRow.name || mergedData['Имя клиента'];
          phone = phone || oldRow.phone || mergedData['Телефон'];
          status = status || oldRow.status || mergedData['Статус сделки'];
          isArchived = updatedClient.is_archived !== undefined ? Boolean(updatedClient.is_archived) : Boolean(oldRow.is_archived);

          await pool.query(
            'UPDATE clients SET contract = COALESCE($1, contract), name = COALESCE($2, name), phone = COALESCE($3, phone), status = COALESCE($4, status), is_archived = $5, data = $6, updated_at = NOW() WHERE id = $7',
            [contract, name, phone, status, isArchived, JSON.stringify(mergedData), updatedClient.id]
          );
        } else {
          await pool.query(
            'INSERT INTO clients (id, contract, name, phone, status, is_archived, data) VALUES ($1, $2, $3, $4, $5, $6, $7)',
            [updatedClient.id, contract || '', name || '', phone || '', status || 'На складе', isArchived, JSON.stringify(mergedData)]
          );
        }
        await logHistory(pool, updatedClient.id, user, 'Данные обновлены', 'Изменено в CRM');
        await syncToGas(payload.googleSheetId, 'sync_client', { client: mergedData, user });
        result.client = mergedData;
        break;
      }

      case 'delete':
        await pool.query('DELETE FROM clients WHERE id = $1', [payload.clientId]);
        await syncToGas(payload.googleSheetId, 'sync_delete_client', { clientId: payload.clientId, user });
        break;

      case 'archive':
        await pool.query('UPDATE clients SET is_archived = TRUE, updated_at = NOW() WHERE id = $1', [payload.clientId]);
        await logHistory(pool, payload.clientId, user, 'Заказ завершен', 'Переведен в архив');
        await syncToGas(payload.googleSheetId, 'archive', { clientId: payload.clientId, user });
        break;

      case 'payment':
      case 'record_payment': {
        const clientRes = await pool.query('SELECT data FROM clients WHERE id = $1', [payload.clientId]);
        if (clientRes.rowCount === 0) {
          throw new Error('Клиент не найден');
        }
        const clientData = clientRes.rows[0].data;
        const currentDebt = Number(clientData['Долг'] || 0);
        const paidAmount = Number(payload.amount) || 0;
        const newDebt = Math.max(0, currentDebt - paidAmount);
        clientData['Долг'] = newDebt;

        await pool.query(
          'UPDATE clients SET data = $1, updated_at = NOW() WHERE id = $2',
          [JSON.stringify(clientData), payload.clientId]
        );
        const methodStr = payload.paymentMethod ? ` (${payload.paymentMethod})` : '';
        const commentStr = payload.comment ? `. ${payload.comment}` : '';
        const details = `Принята оплата: ${paidAmount} ₽${methodStr}. Остаток долга: ${newDebt} ₽${commentStr}`;
        await logHistory(pool, payload.clientId, user, 'Оплата', details);
        await syncToGas(payload.googleSheetId, 'sync_client', { client: clientData, user });
        result.client = clientData;
        result.newDebt = newDebt;
        result.message = details;
        break;
      }

      case 'bulkdelete':
      case 'bulk_delete':
        await pool.query('DELETE FROM clients WHERE id = ANY($1)', [payload.clientIds]);
        for (const id of payload.clientIds) {
          await syncToGas(payload.googleSheetId, 'sync_delete_client', { clientId: id, user });
        }
        break;

      case 'reorder':
      case 'seasonal_swap': {
        const oldId = payload.oldClientId;
        const freshData = payload.client;
        if (oldId) {
          await pool.query('UPDATE clients SET is_archived = TRUE, updated_at = NOW() WHERE id = $1', [oldId]);
        }
        if (freshData && freshData.id) {
          await pool.query(
            `INSERT INTO clients (id, contract, name, phone, status, is_archived, data)
             VALUES ($1, $2, $3, $4, $5, $6, $7)
             ON CONFLICT (id) DO UPDATE SET
               contract = COALESCE(EXCLUDED.contract, clients.contract),
               name = COALESCE(EXCLUDED.name, clients.name),
               phone = COALESCE(EXCLUDED.phone, clients.phone),
               status = COALESCE(EXCLUDED.status, clients.status),
               is_archived = FALSE,
               data = EXCLUDED.data,
               updated_at = NOW()`,
            [freshData.id, freshData['Договор'], freshData['Имя клиента'], freshData['Телефон'], freshData['Статус сделки'], false, JSON.stringify(freshData)]
          );
          await logHistory(pool, freshData.id, user, payload.newAction || 'Новый заказ создан', payload.newDetails || 'Повторный заказ');
          result.newId = freshData.id;
        }
        if (oldId) {
          await logHistory(pool, oldId, user, payload.archiveAction || 'Заказ архивирован', payload.archiveDetails || 'Перенос в архив');
        }
        await syncToGas(payload.googleSheetId, 'reorder', { oldClientId: oldId, client: freshData, user });
        break;
      }

      case 'getarchived':
        const clientLookupRes = await pool.query('SELECT phone, name, data->>\'Телефон\' as d_phone, data->>\'Имя клиента\' as d_name FROM clients WHERE id = $1', [payload.clientId]);
        if (clientLookupRes.rowCount && clientLookupRes.rowCount > 0) {
            const row = clientLookupRes.rows[0];
            const phone = row.phone || row.d_phone;
            const name = row.name || row.d_name;
            const archRes = await pool.query(
                `SELECT data FROM clients 
                 WHERE is_archived = TRUE 
                   AND (
                     (phone IS NOT NULL AND phone = $1) OR 
                     (data->>'Телефон' IS NOT NULL AND data->>'Телефон' = $1) OR
                     (name IS NOT NULL AND name = $2) OR
                     (data->>'Имя клиента' IS NOT NULL AND data->>'Имя клиента' = $2)
                   )
                 ORDER BY created_at DESC`,
                [phone, name]
            );
            result.orders = archRes.rows.map(r => r.data);
        } else {
            result.orders = [];
        }
        break;

      case 'gettemplates':
        const tRes = await pool.query('SELECT name as "Название шаблона", content as "Содержимое (HTML)" FROM templates');
        result.templates = tRes.rows;
        break;

      case 'addtemplate':
        await pool.query('INSERT INTO templates (name, content) VALUES ($1, $2)', [payload.template['Название шаблона'], payload.template['Содержимое (HTML)']]);
        await syncToGas(payload.googleSheetId, 'sync_template', { template: payload.template, user });
        break;

      case 'updatetemplate':
        await pool.query('UPDATE templates SET content = $1, updated_at = NOW() WHERE name = $2', [payload.template['Содержимое (HTML)'], payload.template['Название шаблона']]);
        await syncToGas(payload.googleSheetId, 'sync_template', { template: payload.template, user });
        break;

      case 'deletetemplate':
        await pool.query('DELETE FROM templates WHERE name = $1', [payload.templateName]);
        await syncToGas(payload.googleSheetId, 'sync_delete_template', { templateName: payload.templateName, user });
        break;

      case 'get_client_by_chatid':
        const gcRes2 = await pool.query(`
            SELECT data FROM clients 
            WHERE (data->>'Chat ID' = $1 OR data->>'Chat ID' = $2)
            AND is_archived = FALSE 
            LIMIT 1
        `, [payload.chatId, String(payload.chatId)]);
        result.client = gcRes2.rows[0]?.data;
        break;

      case 'getmasters':
        const mRes = await pool.query('SELECT id, name as "Имя", chat_id as "chatId (Telegram)", services as "Услуга", phone as "Телефон", address as "Адрес" FROM masters');
        result.masters = mRes.rows;
        break;

      case 'addmaster':
        const masterToAdd = payload.master;
        await pool.query('INSERT INTO masters (id, name, chat_id, services, phone, address) VALUES ($1, $2, $3, $4, $5, $6)', [masterToAdd.id, masterToAdd['Имя'], masterToAdd['chatId (Telegram)'], masterToAdd['Услуга'], masterToAdd['Телефон'], masterToAdd['Адрес']]);
        await syncToGas(payload.googleSheetId, 'sync_master', { master: masterToAdd, user });
        break;

      case 'updatemaster':
        const masterToUpdate = payload.master;
        await pool.query('UPDATE masters SET name = $1, chat_id = $2, services = $3, phone = $4, address = $5 WHERE id = $6', [masterToUpdate['Имя'], masterToUpdate['chatId (Telegram)'], masterToUpdate['Услуга'], masterToUpdate['Телефон'], masterToUpdate['Адрес'], masterToUpdate.id]);
        await syncToGas(payload.googleSheetId, 'sync_master', { master: masterToUpdate, user });
        break;

      case 'deletemaster':
        await pool.query('DELETE FROM masters WHERE id = $1', [payload.masterId]);
        await syncToGas(payload.googleSheetId, 'sync_delete_master', { masterId: payload.masterId, user });
        break;

      case 'gethistory':
        const hRes = await pool.query('SELECT * FROM history WHERE client_id = $1 ORDER BY created_at DESC', [payload.clientId]);
        result.history = hRes.rows.map(r => ({
            id: String(r.id),
            clientId: r.client_id,
            timestamp: r.created_at.toISOString(),
            user: r.user_name,
            action: r.action,
            details: r.details
        }));
        break;

      case 'getlogs':
        const lRes = await pool.query('SELECT created_at as timestamp, \'INFO\' as level, user_name as user, action, details as message, details FROM history ORDER BY created_at DESC LIMIT 50');
        result.logs = lRes.rows;
        break;

      case 'reset_db':
        await pool.query('TRUNCATE clients, history, masters, templates, bot_sessions');
        result.message = "Database reset successful";
        break;

      case 'uploadfile':
        const { mimeType, fileData, filename, client } = payload;
        if (payload.googleSheetId) {
          try {
            const gasUpload: any = await syncToGas(payload.googleSheetId, 'uploadfile', payload);
            if (gasUpload && gasUpload.fileUrl) {
              result.fileUrl = gasUpload.fileUrl;
              result.status = 'success';
              break;
            }
          } catch (e) {
            console.warn("GAS file upload error, fallback to data URI:", e);
          }
        }
        result.fileUrl = `data:${mimeType || 'image/jpeg'};base64,${fileData}`;
        result.status = 'success';
        break;

      case 'getphotos': {
        const { contractNumber, clientId } = payload;
        let clientRow = null;
        if (clientId) {
          clientRow = await pool.query('SELECT data FROM clients WHERE id = $1', [clientId]);
        } else if (contractNumber) {
          clientRow = await pool.query('SELECT data FROM clients WHERE contract = $1 OR data->>\'Договор\' = $1', [contractNumber]);
        }
        if (clientRow && clientRow.rowCount && clientRow.rowCount > 0) {
          const cData = clientRow.rows[0].data;
          const photos = cData?.photoUrls;
          result.photoUrls = Array.isArray(photos) ? photos : (typeof photos === 'string' && photos.length > 0 ? photos.split(',') : []);
        } else {
          result.photoUrls = [];
        }
        result.status = 'success';
        break;
      }

      case 'import': {
        const onlyMissing = Boolean(payload.onlyMissing);

        // 1. Fetch existing records to build lookup maps for strict deduplication
        const existingClientsRes = await pool.query('SELECT id, contract, name, phone FROM clients');
        const existingIds = new Set<string>();
        const clientByContract = new Map<string, string>();
        const clientByNamePhoneNoContract = new Map<string, string>();

        const normalizePhoneDigits = (raw: any): string => {
            const digits = String(raw || '').replace(/\D/g, '');
            if (digits.length === 11 && (digits.startsWith('7') || digits.startsWith('8'))) {
                return digits.slice(1);
            }
            return digits;
        };
        
        for (const row of existingClientsRes.rows) {
            if (row.id) existingIds.add(String(row.id));
            const rowContract = row.contract ? String(row.contract).trim().toLowerCase() : '';
            const rowName = row.name ? String(row.name).trim().toLowerCase() : '';
            const rowPhone = normalizePhoneDigits(row.phone);

            if (rowContract) clientByContract.set(rowContract, row.id);
            if (!rowContract && rowName && rowPhone) {
                clientByNamePhoneNoContract.set(`${rowName}_${rowPhone}`, row.id);
            }
        }

        const existingMastersRes = await pool.query('SELECT id, name FROM masters');
        const masterByName = new Map<string, string>();
        for (const row of existingMastersRes.rows) {
            if (row.name) masterByName.set(String(row.name).trim().toLowerCase(), row.id);
        }

        // Helper to generate deterministic ID if missing
        const generateDeterministicId = (prefix: string, data: any, keys: string[]) => {
            const uniqueString = keys.map(k => data[k] || '').join('_').toLowerCase().trim();
            const hash = crypto.createHash('md5').update(uniqueString).digest('hex').substring(0, 12);
            return `${prefix}_${hash}`;
        };

        let addedCount = 0;
        let updatedCount = 0;
        let skippedCount = 0;
        const processedContractsInPayload = new Set<string>();

        const processClient = async (c: any, isArchived: boolean) => {
            const contract = c['Договор'] ? String(c['Договор']).trim().toLowerCase() : '';
            const name = c['Имя клиента'] ? String(c['Имя клиента']).trim().toLowerCase() : '';
            const phoneNorm = normalizePhoneDigits(c['Телефон']);
            const rawId = c.id ? String(c.id).trim() : '';

            // Prevent archive entry in same payload from flipping an already-processed active contract
            if (isArchived && contract && processedContractsInPayload.has(contract)) {
                skippedCount++;
                return;
            }
            
            let clientId = '';
            if (rawId && existingIds.has(rawId)) {
                clientId = rawId;
            } else if (contract && clientByContract.has(contract)) {
                clientId = clientByContract.get(contract)!;
            } else if (!contract && name && phoneNorm && clientByNamePhoneNoContract.has(`${name}_${phoneNorm}`)) {
                clientId = clientByNamePhoneNoContract.get(`${name}_${phoneNorm}`)!;
            } else if (rawId) {
                clientId = rawId;
            } else {
                clientId = generateDeterministicId(isArchived ? 'a' : 'c', c, ['Договор', 'Имя клиента', 'Телефон']);
            }

            const alreadyExists = existingIds.has(clientId);

            // In safe mode, NEVER overwrite existing DB rows or flip their is_archived flag
            if (onlyMissing && alreadyExists) {
                skippedCount++;
                if (contract) processedContractsInPayload.add(contract);
                return;
            }

            const clientData = { ...c, id: clientId };
            
            await pool.query(
              'INSERT INTO clients (id, contract, name, phone, status, is_archived, data) VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, contract = EXCLUDED.contract, name = EXCLUDED.name, phone = EXCLUDED.phone, status = EXCLUDED.status, is_archived = EXCLUDED.is_archived, updated_at = CURRENT_TIMESTAMP',
              [clientId, c['Договор'], c['Имя клиента'], c['Телефон'], c['Статус сделки'], isArchived, JSON.stringify(clientData)]
            );
            
            if (alreadyExists) {
                updatedCount++;
            } else {
                addedCount++;
                existingIds.add(clientId);
            }

            if (contract) {
                clientByContract.set(contract, clientId);
                processedContractsInPayload.add(contract);
            }
            if (!contract && name && phoneNorm) clientByNamePhoneNoContract.set(`${name}_${phoneNorm}`, clientId);
        };

        let importedClients = 0;
        let importedArchive = 0;
        if (payload.clients && Array.isArray(payload.clients)) {
            for (const c of payload.clients) {
                await processClient(c, false);
                importedClients++;
            }
        }
        if (payload.archive && Array.isArray(payload.archive)) {
            for (const c of payload.archive) {
                await processClient(c, true);
                importedArchive++;
            }
        }
        if (payload.masters && Array.isArray(payload.masters)) {
            for (const m of payload.masters) {
                const name = m['Имя'] ? String(m['Имя']).trim().toLowerCase() : '';
                let masterId = '';
                
                if (name && masterByName.has(name)) {
                    masterId = masterByName.get(name)!;
                } else if (m.id) {
                    masterId = m.id;
                } else {
                    masterId = generateDeterministicId('m', m, ['Имя', 'Телефон']);
                }
                
                await pool.query('INSERT INTO masters (id, name, chat_id, services, phone, address) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, chat_id = EXCLUDED.chat_id, services = EXCLUDED.services, phone = EXCLUDED.phone, address = EXCLUDED.address',
                [masterId, m['Имя'], m['chatId (Telegram)'], m['Услуга'], m['Телефон'], m['Адрес']]);
                
                if (name) masterByName.set(name, masterId);
            }
        }
        if (payload.templates && Array.isArray(payload.templates)) {
            for (const t of payload.templates) {
                await pool.query('INSERT INTO templates (name, content) VALUES ($1, $2) ON CONFLICT (name) DO UPDATE SET content = EXCLUDED.content',
                [t['Название шаблона'], t['Содержимое (HTML)']]);
            }
        }

        result.importedClients = importedClients;
        result.importedArchive = importedArchive;
        result.addedCount = addedCount;
        result.updatedCount = updatedCount;
        result.skippedCount = skippedCount;
        result.totalCount = importedClients + importedArchive;
        result.message = onlyMissing
          ? `Синхронизация завершена: добавлено ${addedCount} новых, пропущено ${skippedCount} уже существующих в базе.`
          : `Готово (без дублей): добавлено ${addedCount} новых, обновлено ${updatedCount} существующих записей.`;

        if (payload.googleSheetId) {
            try {
                const activeRes = await pool.query('SELECT data FROM clients WHERE is_archived = FALSE');
                const archivedRes = await pool.query('SELECT data FROM clients WHERE is_archived = TRUE');
                
                await syncToGas(payload.googleSheetId, 'sync_batch', { 
                    clients: activeRes.rows.map(r => r.data),
                    archive: archivedRes.rows.map(r => r.data),
                    user 
                });
            } catch(e) {
                console.error("Failed to batch sync to GAS after import", e);
            }
        }
        break;
      }

      case 'inspect_duplicates':
      case 'cleanup_duplicates': {
        const allRes = await pool.query(
          'SELECT id, contract, name, phone, status, is_archived, data, created_at, updated_at FROM clients ORDER BY updated_at DESC NULLS LAST, created_at DESC NULLS LAST'
        );

        const normalizePhone = (raw: any): string => {
          const firstLine = String(raw || '').split(/[\n,;]/)[0];
          const digits = firstLine.replace(/\D/g, '');
          if (digits.length === 11 && (digits.startsWith('7') || digits.startsWith('8'))) {
            return digits.slice(1);
          }
          return digits;
        };

        const normText = (v: any) => String(v || '').trim().toLowerCase().replace(/\s+/g, ' ');

        // Build deterministic duplicate key:
        // 1. If contract is non-empty -> group by normalized contract + start_date + expiry_date + season
        //    (so seasonal renewals / contract extensions with different dates or seasons are NOT treated as duplicates)
        // 2. Otherwise -> group by name + normalized phone + start_date + expiry_date + tire_brand + tire_size
        const groupMap = new Map<string, { reason: string; rows: any[] }>();
        for (const row of allRes.rows) {
          const d = row.data && typeof row.data === 'object' ? row.data : {};
          const contract = normText(row.contract || d['Договор']);
          const name = normText(row.name || d['Имя клиента']);
          const phone = normalizePhone(row.phone || d['Телефон']);
          const start = normText(d['Начало']);
          const end = normText(d['Окончание']);
          const season = normText(d['Сезон']);

          let key = '';
          let reason = '';
          if (contract) {
            key = `contract::${contract}|${start}|${end}|${season}`;
            const periodLabel = d['Начало'] || d['Окончание']
              ? ` (${d['Начало'] || '—'} → ${d['Окончание'] || '—'})`
              : '';
            reason = `Совпадают договор «${row.contract || d['Договор']}» и период${periodLabel}`;
          } else if (name || phone) {
            const brand = normText(d['Бренд_Модель']);
            const size = normText(d['Размер шин']);
            key = `order::${name}|${phone}|${start}|${end}|${brand}|${size}`;
            reason = `Одинаковые ФИО + телефон + период + шины (без договора)`;
          } else {
            continue;
          }

          if (!groupMap.has(key)) {
            groupMap.set(key, { reason, rows: [] });
          }
          groupMap.get(key)!.rows.push(row);
        }

        // Also detect exact-same name + phone + start_date + brand + size even when one row had a contract and another didn't
        const duplicateGroups: Array<{
          key: string;
          reason: string;
          keep: any;
          duplicates: any[];
        }> = [];

        const scoreRow = (row: any): number => {
          const d = row.data && typeof row.data === 'object' ? row.data : {};
          let score = 0;
          // Prefer records with richer data, chat_id, photos, and newer updated_at
          if (d['Chat ID']) score += 20;
          if (Array.isArray(d.photoUrls) && d.photoUrls.length > 0) score += 15;
          if (d['metadata'] && Object.keys(d['metadata']).length > 0) score += 10;
          if (d['Адрес клиента']) score += 5;
          if (d['Номер Авто']) score += 5;
          if (!row.is_archived) score += 8;
          // Avoid preferring mock IDs (c_real_ / arc_) over real production IDs when equal
          if (String(row.id).startsWith('c_real_') || String(row.id).startsWith('arc_')) {
            score -= 2;
          }
          return score;
        };

        for (const [key, group] of groupMap.entries()) {
          if (group.rows.length <= 1) continue;
          const sorted = [...group.rows].sort((a, b) => {
            const diff = scoreRow(b) - scoreRow(a);
            if (diff !== 0) return diff;
            const ta = new Date(a.updated_at || a.created_at || 0).getTime();
            const tb = new Date(b.updated_at || b.created_at || 0).getTime();
            return tb - ta;
          });
          duplicateGroups.push({
            key,
            reason: group.reason,
            keep: sorted[0],
            duplicates: sorted.slice(1),
          });
        }

        const extraDuplicateRowsCount = duplicateGroups.reduce((acc, g) => acc + g.duplicates.length, 0);
        const activeCount = allRes.rows.filter(r => !r.is_archived).length;
        const archiveCount = allRes.rows.filter(r => r.is_archived).length;

        const formatRowForInspect = (row: any) => {
          const d = row.data && typeof row.data === 'object' ? row.data : {};
          return {
            id: String(row.id),
            name: row.name || d['Имя клиента'] || 'Без имени',
            phone: row.phone || d['Телефон'] || '',
            contract: row.contract || d['Договор'] || '',
            status: row.status || d['Статус сделки'] || '',
            is_archived: Boolean(row.is_archived),
            updated_at: row.updated_at || row.created_at || null,
            data: {
              ...d,
              id: String(row.id),
              'Имя клиента': d['Имя клиента'] || row.name || '',
              'Телефон': d['Телефон'] || row.phone || '',
              'Договор': d['Договор'] || row.contract || '',
              'Статус сделки': d['Статус сделки'] || row.status || '',
            },
          };
        };

        if (action === 'inspect_duplicates') {
          result.totalRows = allRes.rows.length;
          result.activeCount = activeCount;
          result.archiveCount = archiveCount;
          result.duplicateGroupsCount = duplicateGroups.length;
          result.extraDuplicateRowsCount = extraDuplicateRowsCount;
          result.groups = duplicateGroups.slice(0, 30).map(g => ({
            key: g.key,
            reason: g.reason,
            keep: formatRowForInspect(g.keep),
            duplicates: g.duplicates.map(formatRowForInspect),
          }));
          result.message =
            extraDuplicateRowsCount > 0
              ? `Найдено ${extraDuplicateRowsCount} дублирующихся записей в ${duplicateGroups.length} группах (всего в базе: ${allRes.rows.length}).`
              : `Дубликатов в базе Supabase не найдено (всего уникальных записей: ${allRes.rows.length}).`;
          break;
        }

        // action === 'cleanup_duplicates' (auto smart-merge all empty fields + photos + Chat ID)
        if (extraDuplicateRowsCount === 0) {
          result.deletedCount = 0;
          result.activeCount = activeCount;
          result.archiveCount = archiveCount;
          result.message = 'Дубликатов в базе не обнаружено — удалять нечего.';
          break;
        }

        const isEmptyVal = (v: any) =>
          v === undefined || v === null || (typeof v === 'string' && v.trim() === '');

        const dbClient = await pool.connect();
        let deletedCount = 0;
        try {
          await dbClient.query('BEGIN');
          for (const g of duplicateGroups) {
            const keepRow = g.keep;
            const mergedData: Record<string, any> = { ...(keepRow.data || {}) };
            const photoSet = new Set<string>(
              Array.isArray(mergedData.photoUrls) ? mergedData.photoUrls : []
            );

            for (const dup of g.duplicates) {
              const dupData = dup.data && typeof dup.data === 'object' ? dup.data : {};
              // Fill any missing/empty fields in kept record from duplicate record
              for (const [k, v] of Object.entries(dupData)) {
                if (k === 'id' || k === 'photoUrls' || k === 'is_archived') continue;
                if (isEmptyVal(mergedData[k]) && !isEmptyVal(v)) {
                  mergedData[k] = v;
                }
              }
              if (Array.isArray(dupData.photoUrls)) {
                dupData.photoUrls.forEach((p: string) => {
                  if (p) photoSet.add(p);
                });
              }

              // Reassign child references safely before deleting duplicate row
              for (const relSql of [
                'UPDATE storage_orders SET client_id = $1 WHERE client_id = $2',
                'UPDATE history SET client_id = $1 WHERE client_id = $2',
                'UPDATE messages SET client_id = $1 WHERE client_id = $2',
              ]) {
                await dbClient.query('SAVEPOINT sp_rel');
                try {
                  await dbClient.query(relSql, [keepRow.id, dup.id]);
                  await dbClient.query('RELEASE SAVEPOINT sp_rel');
                } catch {
                  await dbClient.query('ROLLBACK TO SAVEPOINT sp_rel');
                }
              }

              await dbClient.query('DELETE FROM clients WHERE id = $1', [dup.id]);
              deletedCount++;
            }

            mergedData.id = keepRow.id;
            if (photoSet.size > 0) mergedData.photoUrls = Array.from(photoSet);

            await dbClient.query(
              `UPDATE clients
               SET contract = COALESCE($1, contract),
                   name = COALESCE($2, name),
                   phone = COALESCE($3, phone),
                   status = COALESCE($4, status),
                   data = $5,
                   updated_at = CURRENT_TIMESTAMP
               WHERE id = $6`,
              [
                mergedData['Договор'] || keepRow.contract,
                mergedData['Имя клиента'] || keepRow.name,
                mergedData['Телефон'] || keepRow.phone,
                mergedData['Статус сделки'] || keepRow.status,
                JSON.stringify(mergedData),
                keepRow.id,
              ]
            );
          }
          await dbClient.query('COMMIT');
        } catch (txErr) {
          await dbClient.query('ROLLBACK');
          throw txErr;
        } finally {
          dbClient.release();
        }

        const afterRes = await pool.query(
          'SELECT COUNT(*) FILTER (WHERE is_archived = FALSE)::int AS active_count, COUNT(*) FILTER (WHERE is_archived = TRUE)::int AS archive_count FROM clients'
        );
        result.deletedCount = deletedCount;
        result.activeCount = afterRes.rows[0]?.active_count ?? 0;
        result.archiveCount = afterRes.rows[0]?.archive_count ?? 0;
        result.message = `Очистка завершена: объединено и удалено ${deletedCount} дублей. В базе осталось ${result.activeCount} активных и ${result.archiveCount} архивных записей.`;
        break;
      }

      case 'resolve_duplicate_group': {
        const { keepId, deleteIds, mergedData, isArchived } = payload;
        if (!keepId || !Array.isArray(deleteIds) || deleteIds.length === 0) {
          throw new Error('Не указаны ID записей для объединения');
        }

        const cleanDeleteIds = deleteIds.map(String).filter((id: string) => id && id !== String(keepId));
        if (cleanDeleteIds.length === 0) {
          throw new Error('Список удаляемых дублей пуст');
        }

        const finalData = { ...(mergedData || {}), id: String(keepId) };
        const archivedFlag = Boolean(isArchived);

        const dbClient = await pool.connect();
        try {
          await dbClient.query('BEGIN');

          for (const dupId of cleanDeleteIds) {
            for (const relSql of [
              'UPDATE storage_orders SET client_id = $1 WHERE client_id = $2',
              'UPDATE history SET client_id = $1 WHERE client_id = $2',
              'UPDATE messages SET client_id = $1 WHERE client_id = $2',
            ]) {
              await dbClient.query('SAVEPOINT sp_rel_merge');
              try {
                await dbClient.query(relSql, [String(keepId), dupId]);
                await dbClient.query('RELEASE SAVEPOINT sp_rel_merge');
              } catch {
                await dbClient.query('ROLLBACK TO SAVEPOINT sp_rel_merge');
              }
            }

            await dbClient.query('DELETE FROM clients WHERE id = $1', [dupId]);
          }

          await dbClient.query(
            `UPDATE clients
             SET contract = $1,
                 name = $2,
                 phone = $3,
                 status = $4,
                 is_archived = $5,
                 data = $6,
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = $7`,
            [
              finalData['Договор'] || null,
              finalData['Имя клиента'] || null,
              finalData['Телефон'] || null,
              finalData['Статус сделки'] || null,
              archivedFlag,
              JSON.stringify(finalData),
              String(keepId),
            ]
          );

          await dbClient.query('COMMIT');
        } catch (txErr) {
          await dbClient.query('ROLLBACK');
          throw txErr;
        } finally {
          dbClient.release();
        }

        await logHistory(
          pool,
          String(keepId),
          user,
          'Объединение дублей',
          `Объединены и удалены дубли: ${cleanDeleteIds.join(', ')}`
        );

        const afterRes = await pool.query(
          'SELECT COUNT(*) FILTER (WHERE is_archived = FALSE)::int AS active_count, COUNT(*) FILTER (WHERE is_archived = TRUE)::int AS archive_count FROM clients'
        );
        result.deletedCount = cleanDeleteIds.length;
        result.activeCount = afterRes.rows[0]?.active_count ?? 0;
        result.archiveCount = afterRes.rows[0]?.archive_count ?? 0;
        result.message = `Записи объединены, удалено дублей: ${cleanDeleteIds.length}.`;
        break;
      }
        
      default:
        result.status = 'error';
        result.message = 'Unknown action: ' + action;
    }

    return res.status(200).json(result);
  } catch (e: any) {
    console.error("CRM Handler Error:", e);
    return res.status(500).json({ status: 'error', message: e.message });
  }
}
