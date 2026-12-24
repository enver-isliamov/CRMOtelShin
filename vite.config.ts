import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

function crmApiDevPlugin() {
  return {
    name: 'crm-api-dev-plugin',
    configureServer(server: any) {
      server.middlewares.use((req: any, res: any, next: any) => {
        const url = req.url?.split('?')[0];

        if (url === '/api/crm' && req.method === 'POST') {
          let body = '';
          req.on('data', (chunk: any) => { body += chunk; });
          req.on('end', async () => {
            let parsed: any = {};
            try { parsed = JSON.parse(body); } catch (_) {}

            const action = parsed?.action;
            const isPublicAction = action === 'get_client_by_chatid' || action === 'submit_lead';

            if (!isPublicAction) {
              try {
                const { verifyFirebaseAdminRequest } = await import('./utils/firebaseServerAuth');
                await verifyFirebaseAdminRequest({ headers: req.headers });
              } catch (authErr: any) {
                res.statusCode = 401;
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify({
                  status: 'error',
                  code: 'UNAUTHORIZED',
                  message: authErr?.message || 'Требуется авторизация администратора через Google.',
                }));
                return;
              }
            }

            if (action === 'submit_lead') {
              res.statusCode = 200;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ status: 'success', message: 'Заявка успешно отправлена!' }));
              return;
            }

            // Google Sheets CSV proxy does not require Postgres
            if (parsed && parsed.action === 'fetch_google_sheet_csv' && parsed.url) {
              try {
                const { fetchAllowedGoogleSheetCsv } = await import('./utils/googleSheetUrl');
                const resp = await fetchAllowedGoogleSheetCsv(String(parsed.url));
                if (!resp.ok) {
                  res.statusCode = 200;
                  res.setHeader('Content-Type', 'application/json');
                  res.end(JSON.stringify({
                    status: 'error',
                    message: `Ошибка загрузки таблицы Google (HTTP ${resp.status}: ${resp.statusText})`
                  }));
                  return;
                }
                const text = await resp.text();
                if (text.includes('<html') || text.includes('<!DOCTYPE') || text.includes('accounts.google.com') || text.includes('ServiceLogin')) {
                  res.statusCode = 200;
                  res.setHeader('Content-Type', 'application/json');
                  res.end(JSON.stringify({
                    status: 'error',
                    code: 'PRIVATE_SHEET',
                    message: 'Таблица закрыта настройками приватности Google. Откройте доступ по ссылке: в таблице нажмите «Поделиться» ➔ выберите «Все, у кого есть ссылка: Читатель».'
                  }));
                  return;
                }
                res.statusCode = 200;
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify({
                  status: 'success',
                  csv: text
                }));
                return;
              } catch (err: any) {
                res.statusCode = 200;
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify({
                  status: 'error',
                  message: `Сетевая ошибка при загрузке таблицы: ${err?.message || err}`
                }));
                return;
              }
            }

            const hasPostgres = Boolean(
              process.env.POSTGRES_URL || 
              process.env.POSTGRES_PRISMA_URL ||
              process.env.STOREGE_POSTGRES_URL || 
              process.env.STOREGE_POSTGRES_PRISMA_URL ||
              process.env.POSTGRES_URL_NON_POOLING || 
              process.env.STOREGE_POSTGRES_URL_NON_POOLING ||
              process.env.SUPABASE_DB_URL ||
              process.env.DATABASE_URL
            );

            if (parsed && parsed.action === 'get_public_config') {
              res.statusCode = 200;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({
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
                hasPostgres,
                hasPostgresUrl: hasPostgres,
                hasBotToken: Boolean(process.env.TELEGRAM_BOT_TOKEN?.trim()),
                hasAdminChatId: Boolean(process.env.ADMIN_CHAT_ID?.trim() || process.env.TELEGRAM_CHAT_ID?.trim()),
              }));
              return;
            }

            const isNoDbRequiredAction = Boolean(
              parsed &&
              [
                'get_bot_status',
                'get_webhook_info',
                'set_bot_webhook',
                'sendMessage',
                'resolve_telegram_username',
                'resolve_telegram_chat_id',
                'system_self_test',
              ].includes(parsed.action)
            );

            if (hasPostgres || isNoDbRequiredAction) {
              try {
                const { default: handler } = await import('./api/crm');
                const mockReq = { method: 'POST', body: parsed, headers: req.headers };
                let responseSent = false;
                const mockRes = {
                  status(code: number) {
                    res.statusCode = code;
                    return this;
                  },
                  json(data: any) {
                    if (responseSent) return;
                    responseSent = true;
                    res.setHeader('Content-Type', 'application/json');
                    res.end(JSON.stringify(data));
                  },
                  send(data: any) {
                    if (responseSent) return;
                    responseSent = true;
                    res.end(typeof data === 'string' ? data : JSON.stringify(data));
                  },
                  end() {
                    if (responseSent) return;
                    responseSent = true;
                    res.end();
                  }
                };
                await handler(mockReq, mockRes);
                return;
              } catch (e: any) {
                console.warn('[Vite Dev Server] API handler error, falling back:', e?.message);
              }
            }

            // Return clean JSON indicating local fallback should be used (avoids 404 in dev console)
            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({
              status: 'error',
              code: 'NO_DATABASE_URL',
              message: 'POSTGRES_URL is not defined in this environment. Local storage fallback active.'
            }));
          });
          return;
        }

        if (url === '/api/bot') {
          let body = '';
          req.on('data', (chunk: any) => { body += chunk; });
          req.on('end', async () => {
            let parsed: any = {};
            if (body) {
              try { parsed = JSON.parse(body); } catch (_) { parsed = body; }
            }
            try {
              const { default: botHandler } = await import('./api/bot');
              const mockReq = { method: req.method, body: parsed, headers: req.headers };
              let responseSent = false;
              const mockRes = {
                status(code: number) {
                  res.statusCode = code;
                  return this;
                },
                json(data: any) {
                  if (responseSent) return;
                  responseSent = true;
                  res.setHeader('Content-Type', 'application/json');
                  res.end(JSON.stringify(data));
                },
                send(data: any) {
                  if (responseSent) return;
                  responseSent = true;
                  res.end(typeof data === 'string' ? data : JSON.stringify(data));
                },
                end() {
                  if (responseSent) return;
                  responseSent = true;
                  res.end();
                }
              };
              await botHandler(mockReq, mockRes);
            } catch (e: any) {
              res.statusCode = 500;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ ok: false, error: e?.message || 'Bot handler error' }));
            }
          });
          return;
        }

        if (url === '/api/setup') {
          (async () => {
            try {
              const { default: setupHandler } = await import('./api/setup');
              const mockReq = { method: req.method, headers: req.headers };
              let responseSent = false;
              const mockRes = {
                status(code: number) {
                  res.statusCode = code;
                  return this;
                },
                json(data: any) {
                  if (responseSent) return;
                  responseSent = true;
                  res.setHeader('Content-Type', 'application/json');
                  res.end(JSON.stringify(data));
                },
                end() {
                  if (responseSent) return;
                  responseSent = true;
                  res.end();
                }
              };
              await setupHandler(mockReq, mockRes);
            } catch (e: any) {
              res.statusCode = 500;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ status: 'error', message: e?.message || 'Setup handler error' }));
            }
          })();
          return;
        }

        if (url === '/api/messages') {
          (async () => {
            try {
              const { verifyFirebaseAdminRequest } = await import('./utils/firebaseServerAuth');
              await verifyFirebaseAdminRequest({ headers: req.headers });
            } catch (authErr: any) {
              res.statusCode = 401;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({
                status: 'error',
                code: 'UNAUTHORIZED',
                error: authErr?.message || 'Требуется авторизация администратора через Google.',
              }));
              return;
            }
            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify([]));
          })();
          return;
        }

        if (url === '/api/ping') {
          (async () => {
            try {
              const { verifyCronOrAdminRequest } = await import('./utils/firebaseServerAuth');
              await verifyCronOrAdminRequest({ headers: req.headers });
            } catch {
              res.statusCode = 401;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'Unauthorized' }));
              return;
            }
            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ status: 'success', uptime: process.uptime() }));
          })();
          return;
        }

        next();
      });
    }
  };
}

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), crmApiDevPlugin()],
  server: {
    port: 3000,
  },
  build: {
    outDir: 'dist',
  },
});
