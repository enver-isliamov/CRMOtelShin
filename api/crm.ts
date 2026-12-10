import { Pool } from 'pg';
import crypto from 'crypto';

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
    process.env.POSTGRES_URL_NON_POOLING || 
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
async function crmSendMessage(chatId: string | number, message: string) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return;
  
  const sanitized = message
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<p.*?>/gi, '')
    .replace(/&nbsp;/g, ' ')
    .trim();

  try {
    await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: String(chatId),
        text: sanitized,
        parse_mode: 'HTML'
      })
    });
  } catch (e) {
    console.error("TG Send failed:", e);
  }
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

  // SPECIAL ACTION: Proxy Google Sheet CSV (no DB required)
  if (action === 'fetch_google_sheet_csv') {
    const targetUrl = payload.url;
    if (!targetUrl || typeof targetUrl !== 'string') {
      return res.status(400).json({ status: 'error', message: 'Не указан URL таблицы Google' });
    }

    try {
      const resp = await fetch(targetUrl, {
        redirect: 'follow',
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
        }
      });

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

  // ACTION: Return public Supabase configuration if defined in Vercel Environment Variables
  if (action === 'get_public_config') {
    const hasPg = Boolean(
      process.env.POSTGRES_URL ||
      process.env.POSTGRES_PRISMA_URL ||
      process.env.STOREGE_POSTGRES_URL ||
      process.env.POSTGRES_URL_NON_POOLING ||
      process.env.DATABASE_URL
    );
    return res.status(200).json({
      status: 'success',
      supabaseUrl:
        process.env.VITE_SUPABASE_URL ||
        process.env.SUPABASE_URL ||
        process.env.NEXT_PUBLIC_SUPABASE_URL ||
        '',
      supabaseKey:
        process.env.VITE_SUPABASE_ANON_KEY ||
        process.env.SUPABASE_ANON_KEY ||
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
        process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
        process.env.SUPABASE_PUBLISHABLE_KEY ||
        process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
        process.env.SUPABASE_KEY ||
        '',
      hasPostgres: hasPg,
      hasPostgresUrl: hasPg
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

      case 'submit_lead':
        const { phone: leadPhone, name: leadName, chatId: leadChatId, username: leadUsername } = payload;
        const adminMsg = `🔥 <b>НОВЫЙ ЛИД ИЗ MINI APP</b>\n\n👤 <b>Имя:</b> ${leadName}\n📞 <b>Тел:</b> <code>${leadPhone}</code>\n🔗 <b>TG:</b> @${leadUsername || '—'}\n🆔 <b>ID:</b> <code>${leadChatId}</code>`;
        await crmSendMessage(process.env.ADMIN_CHAT_ID || leadChatId, adminMsg);
        await logHistory(pool, 'LEAD', user, 'Новая заявка (Mini App)', `Лид: ${leadName}, ${leadPhone}`);
        result.message = 'Lead submitted';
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

      case 'sendMessage':
        await crmSendMessage(payload.chatId, payload.message);
        result.message = "Сообщение отправлено";
        break;

      case 'reset_db':
        await pool.query('TRUNCATE clients, history, masters, templates, bot_sessions');
        result.message = "Database reset successful";
        break;

      case 'set_bot_webhook':
        const botToken = process.env.TELEGRAM_BOT_TOKEN;
        const webhookUrl = `https://${process.env.VERCEL_URL}/api/bot`;
        const hookResponse = await fetch(`https://api.telegram.org/bot${botToken}/setWebhook?url=${webhookUrl}`);
        const hookData = await hookResponse.json();
        result.message = hookData.description || "Webhook updated";
        break;

      case 'get_webhook_info':
        const tokenInfo = process.env.TELEGRAM_BOT_TOKEN;
        if (!tokenInfo) throw new Error("TELEGRAM_BOT_TOKEN is not set");
        const infoRes = await fetch(`https://api.telegram.org/bot${tokenInfo}/getWebhookInfo`);
        const infoData = await infoRes.json();
        result.info = infoData.result;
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

        const processClient = async (c: any, isArchived: boolean) => {
            const contract = c['Договор'] ? String(c['Договор']).trim().toLowerCase() : '';
            const name = c['Имя клиента'] ? String(c['Имя клиента']).trim().toLowerCase() : '';
            const phoneNorm = normalizePhoneDigits(c['Телефон']);
            const rawId = c.id ? String(c.id).trim() : '';
            
            // PRIORITY:
            // 1. Existing record with exact same ID
            // 2. Existing record with exact same contract number
            // 3. If no contract number, existing contract-less record with same name + normalized phone
            // 4. Otherwise use provided ID or deterministic hash ID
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

            // Update maps so duplicates within the same import payload are also collapsed
            if (contract) clientByContract.set(contract, clientId);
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
        result.totalCount = importedClients + importedArchive;
        result.message = `Готово (без дублей): добавлено ${addedCount} новых, обновлено ${updatedCount} существующих записей.`;

        // 2. Двусторонняя синхронизация: выгружаем актуальные данные из БД Vercel и отправляем их обратно в GAS (Batch Sync)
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
