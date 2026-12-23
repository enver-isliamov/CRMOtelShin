import React, { useState, useEffect, useCallback } from 'react';
import {
  authFetch,
  getFirebaseClientDiagnostics,
  probeFirestoreLive,
  FirebaseClientDiagnostics,
} from '../../services/firebaseAuth';
import { offlineStorage } from '../../services/offlineStorage';
import { Button } from './Button';

type CheckStatus = 'ok' | 'warn' | 'error';

interface SelfTestCheck {
  id: string;
  title: string;
  status: CheckStatus;
  summary: string;
  details?: string[];
  fixSteps?: string[];
  links?: Array<{ label: string; url: string }>;
  actionButton?: {
    label: string;
    onClick: () => Promise<void>;
  };
}

interface ServerSelfTestPayload {
  status: string;
  checkedAt?: string;
  environment?: {
    isVercel: boolean;
    vercelEnv: string;
    detectedOrigin: string;
  };
  auth?: {
    adminEmail: string;
    firebaseProjectId: string;
    hasServerProjectIdEnv: boolean;
    hasAdminAllowlistEnv: boolean;
  };
  database?: {
    postgresEnvKey: string | null;
    connected: boolean;
    dbName: string;
    error: string;
    missingTables: string[];
    tablesReady: boolean;
    counts: {
      activeClients: number;
      archiveClients: number;
      templates: number;
      history: number;
    };
    hasSupabaseUrl: boolean;
    hasSupabaseServiceKey: boolean;
  };
  telegram?: {
    hasBotToken: boolean;
    tokenValid: boolean;
    botId?: string;
    botUsername: string;
    botFirstName: string;
    hasWebhookSecret: boolean;
    adminChatEnvKey: string | null;
    expectedWebhookUrl: string;
    webhookUrl: string;
    webhookMatches: boolean;
    pendingCount: number;
    lastError: string;
    apiError: string;
  };
  cron?: {
    hasCronSecret: boolean;
    cronTimeSetting: string;
  };
}

const StatusBadge: React.FC<{ status: CheckStatus }> = ({ status }) => {
  if (status === 'ok') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
        OK
      </span>
    );
  }
  if (status === 'warn') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-semibold bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
        <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
        Внимание
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-semibold bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800">
      <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
      Ошибка
    </span>
  );
};

export const SystemSelfTest: React.FC<{
  showToast?: (message: string, type: 'success' | 'error') => void;
}> = ({ showToast }) => {
  const [isRunning, setIsRunning] = useState(false);
  const [isActionRunning, setIsActionRunning] = useState<string | null>(null);
  const [lastRunAt, setLastRunAt] = useState<string | null>(null);
  const [checks, setChecks] = useState<SelfTestCheck[]>([]);
  const [fbDiag, setFbDiag] = useState<FirebaseClientDiagnostics | null>(null);
  const [fatalError, setFatalError] = useState<string | null>(null);

  const runSelfTest = useCallback(async () => {
    setIsRunning(true);
    setFatalError(null);

    try {
      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      const host = typeof window !== 'undefined' ? window.location.hostname : '';
      const expectedWebhookUrl = origin.startsWith('https://') ? `${origin}/api/bot` : '';

      const clientFb = getFirebaseClientDiagnostics();
      setFbDiag(clientFb);

      const [
        serverRes,
        firestoreRes,
        unauthCrmRes,
        unauthMsgRes,
        unauthPingRes,
        authPingRes,
        publicLkRes,
        spaRouteRes,
        pendingActions,
      ] = await Promise.all([
        authFetch('/api/crm', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'system_self_test',
            webhookUrl: expectedWebhookUrl || undefined,
          }),
        })
          .then(async (r) => ({ ok: r.ok, status: r.status, data: (await r.json().catch(() => null)) as ServerSelfTestPayload | null }))
          .catch((e) => ({ ok: false, status: 0, data: null, err: e?.message })),

        probeFirestoreLive(),

        fetch('/api/crm', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'getclients' }),
        })
          .then((r) => ({ status: r.status }))
          .catch(() => ({ status: 0 })),

        fetch('/api/messages')
          .then((r) => ({ status: r.status }))
          .catch(() => ({ status: 0 })),

        fetch('/api/ping')
          .then((r) => ({ status: r.status }))
          .catch(() => ({ status: 0 })),

        authFetch('/api/ping')
          .then((r) => ({ status: r.status, ok: r.ok }))
          .catch(() => ({ status: 0, ok: false })),

        fetch('/api/crm', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'get_client_by_chatid', chatId: '0' }),
        })
          .then((r) => ({ status: r.status }))
          .catch(() => ({ status: 0 })),

        origin
          ? fetch(`${origin}/settings`, { headers: { Accept: 'text/html' } })
              .then((r) => ({ status: r.status, contentType: r.headers.get('content-type') || '' }))
              .catch(() => ({ status: 0, contentType: '' }))
          : Promise.resolve({ status: 0, contentType: '' }),

        offlineStorage.getPendingActions().catch(() => []),
      ]);

      if (!serverRes.ok || !serverRes.data || serverRes.data.status !== 'success') {
        const errMsg =
          serverRes.status === 401
            ? 'Сервер отклонил запрос диагностики (401). Выйдите и заново войдите через Google.'
            : `Не удалось получить диагностику сервера (HTTP ${serverRes.status}).`;
        setFatalError(errMsg);
        setChecks([]);
        return;
      }

      const srv = serverRes.data;
      const projectId = srv.auth?.firebaseProjectId || clientFb.projectId || 'gen-lang-client-0270419717';
      const firebaseSettingsUrl = `https://console.firebase.google.com/project/${projectId}/settings/general`;
      const firebaseAuthDomainsUrl = `https://console.firebase.google.com/project/${projectId}/authentication/settings`;
      const vercelEnvUrl = 'https://vercel.com/dashboard';

      const handleAutoSetupTables = async () => {
        setIsActionRunning('setup_tables');
        try {
          const r = await authFetch('/api/setup');
          const d = await r.json().catch(() => ({}));
          if (r.ok && d.status === 'success') {
            showToast?.(d.message || 'Таблицы базы данных успешно созданы.', 'success');
            await runSelfTest();
          } else {
            showToast?.(d.message || `Ошибка создания таблиц (HTTP ${r.status})`, 'error');
          }
        } catch (e: any) {
          showToast?.(e?.message || 'Ошибка запроса /api/setup', 'error');
        } finally {
          setIsActionRunning(null);
        }
      };

      const handleBindWebhook = async (dropPending = false) => {
        setIsActionRunning('bind_webhook');
        try {
          const r = await authFetch('/api/crm', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'set_bot_webhook',
              webhookUrl: expectedWebhookUrl || undefined,
              dropPendingUpdates: dropPending,
            }),
          });
          const d = await r.json().catch(() => ({}));
          if (d.status === 'success') {
            showToast?.(d.message || 'Webhook успешно обновлён!', 'success');
            await runSelfTest();
          } else {
            showToast?.(d.message || 'Не удалось обновить Webhook', 'error');
          }
        } catch (e: any) {
          showToast?.(e?.message || 'Ошибка привязки Webhook', 'error');
        } finally {
          setIsActionRunning(null);
        }
      };

      const nextChecks: SelfTestCheck[] = [];

      // 1. Firebase Auth & Client Env Vars
      const missingClientFields = clientFb.fields.filter((f) => !f.isPresent);
      const jsonOnlyFields = clientFb.fields.filter((f) => f.source === 'json');
      const isProdVercel = Boolean(srv.environment?.isVercel);

      let fbStatus: CheckStatus = 'ok';
      let fbSummary = `Авторизация активна (${srv.auth?.adminEmail || clientFb.currentUserEmail || 'администратор'})`;
      const fbDetails: string[] = [
        `Проект Firebase: ${projectId}`,
        `База Firestore: ${clientFb.firestoreDatabaseId}`,
        firestoreRes.ok ? firestoreRes.message : `Firestore: ${firestoreRes.message}`,
      ];
      const fbFixSteps: string[] = [];

      if (!clientFb.hasFirebaseConfig || missingClientFields.length > 0) {
        fbStatus = 'error';
        fbSummary = `Не хватает переменных Firebase: ${missingClientFields.map((f) => f.envName).join(', ')}`;
        fbFixSteps.push(
          'Откройте Vercel → Project → Settings → Environment Variables.',
          `Добавьте недостающие переменные с типом Config (не Secret!): ${missingClientFields.map((f) => f.envName).join(', ')}.`,
          'После сохранения сделайте Deployments → ... → Redeploy.'
        );
      } else if (!firestoreRes.ok) {
        fbStatus = 'warn';
        fbSummary = 'Вход через Google работает, но Firestore клиент вернул предупреждение';
        fbFixSteps.push(
          'Убедитесь, что в Vercel задана переменная VITE_FIREBASE_DATABASE_ID (Type: Config) = ai-studio-crmotelshunru-5d3b8bdb-061c-4734-86d6-8b1bbb2f7266.',
          `Проверьте, что домен ${host} добавлен в Firebase Authentication → Settings → Authorized domains.`
        );
      } else if (isProdVercel && jsonOnlyFields.length > 0) {
        fbStatus = 'warn';
        fbSummary = `Работает через локальный конфиг-файл (в Vercel env не заданы ${jsonOnlyFields.length} шт.)`;
        fbFixSteps.push(
          'Если планируете удалить firebase-applet-config.json из GitHub для закрытия предупреждения безопасности — заранее добавьте все 7 переменных VITE_FIREBASE_* в Vercel с типом Config и сделайте Redeploy.'
        );
      }

      nextChecks.push({
        id: 'firebase',
        title: '1. Авторизация Google и Firebase',
        status: fbStatus,
        summary: fbSummary,
        details: fbDetails,
        fixSteps: fbFixSteps.length > 0 ? fbFixSteps : undefined,
        links: [
          { label: 'Настройки Firebase (ключи)', url: firebaseSettingsUrl },
          { label: 'Authorized domains', url: firebaseAuthDomainsUrl },
          { label: 'Переменные Vercel', url: vercelEnvUrl },
        ],
      });

      // 2. Database (Supabase / PostgreSQL)
      const db = srv.database;
      let dbStatus: CheckStatus = 'ok';
      let dbSummary = '';
      const dbDetails: string[] = [];
      const dbFixSteps: string[] = [];
      let dbAction: SelfTestCheck['actionButton'] | undefined;

      if (!db?.postgresEnvKey) {
        dbStatus = 'error';
        dbSummary = 'Не найдена переменная подключения к PostgreSQL (POSTGRES_URL / STOREGE_POSTGRES_URL)';
        dbFixSteps.push(
          'Откройте Vercel → Settings → Environment Variables и проверьте наличие POSTGRES_URL или STOREGE_POSTGRES_URL (Type: Secret).',
          'Либо подключите Supabase во вкладке Vercel → Integrations / Storage и сделайте Redeploy.'
        );
      } else if (!db.connected) {
        dbStatus = 'error';
        dbSummary = `Переменная ${db.postgresEnvKey} найдена, но база данных не отвечает`;
        dbDetails.push(`Ошибка БД: ${db.error}`);
        dbFixSteps.push(
          'Проверьте в Supabase Dashboard, что проект не поставлен на паузу (Resume Project).',
          `Проверьте корректность строки подключения в переменной ${db.postgresEnvKey} на Vercel и сделайте Redeploy.`
        );
      } else if (!db.tablesReady) {
        dbStatus = 'warn';
        dbSummary = `Связь с PostgreSQL есть (${db.postgresEnvKey}), но отсутствуют таблицы: ${db.missingTables.join(', ')}`;
        dbFixSteps.push('Нажмите кнопку «Создать таблицы автоматически» ниже или выполните schema.sql в Supabase SQL Editor.');
        dbAction = {
          label: isActionRunning === 'setup_tables' ? 'Создание таблиц...' : 'Создать таблицы автоматически',
          onClick: handleAutoSetupTables,
        };
      } else {
        dbStatus = 'ok';
        dbSummary = `Подключено (${db.postgresEnvKey}) · Активных: ${db.counts.activeClients}, в архиве: ${db.counts.archiveClients}`;
        dbDetails.push(
          `База: ${db.dbName || 'postgres'} · Шаблонов: ${db.counts.templates} · Записей истории: ${db.counts.history}`
        );
        if (pendingActions.length > 0) {
          dbStatus = 'warn';
          dbSummary += ` · В офлайн-очереди: ${pendingActions.length}`;
          dbFixSteps.push('Откройте вкладку «Основные» -> «Отправить очередь» в блоке базы данных Supabase.');
        }
      }

      nextChecks.push({
        id: 'database',
        title: '2. База данных Supabase (PostgreSQL)',
        status: dbStatus,
        summary: dbSummary,
        details: dbDetails,
        fixSteps: dbFixSteps.length > 0 ? dbFixSteps : undefined,
        links: [{ label: 'Supabase Dashboard', url: 'https://supabase.com/dashboard' }],
        actionButton: dbAction,
      });

      // 3. Telegram Bot & Webhook
      const tg = srv.telegram;
      let tgStatus: CheckStatus = 'ok';
      let tgSummary = '';
      const tgDetails: string[] = [];
      const tgFixSteps: string[] = [];
      let tgAction: SelfTestCheck['actionButton'] | undefined;

      if (!tg?.hasBotToken) {
        tgStatus = 'error';
        tgSummary = 'Переменная TELEGRAM_BOT_TOKEN не найдена на сервере';
        tgFixSteps.push(
          'Получите токен у @BotFather в Telegram.',
          'Добавьте в Vercel → Environment Variables переменную TELEGRAM_BOT_TOKEN (Type: Secret) и сделайте Redeploy.'
        );
      } else if (!tg.tokenValid) {
        tgStatus = 'error';
        tgSummary = `Токен TELEGRAM_BOT_TOKEN задан, но Telegram его отклонил: ${tg.apiError}`;
        tgFixSteps.push(
          'Проверьте в @BotFather актуальный API Token (не скопирован ли с лишним пробелом или не перевыпущен ли).',
          'Обновите TELEGRAM_BOT_TOKEN в Vercel и сделайте Redeploy.'
        );
      } else if (String(tg.botId || '') === '7736209408') {
        tgStatus = 'error';
        tgSummary = `В CRM вставлен клиентский бот сайта Otelshin.ru (@${tg.botUsername || '?'}, ID 7736209408) вместо служебного бота CRM`;
        tgDetails.push(`Бот в TELEGRAM_BOT_TOKEN: @${tg.botUsername || '?'} (ID 7736209408 — бот сайта otelshin.ru)`);
        tgDetails.push(`Текущий Webhook: ${tg.webhookUrl || 'не привязан'}`);
        tgDetails.push('Webhook сайта: https://www.otelshin.ru/api/telegram-webhook');
        tgFixSteps.push(
          'В разделе «Опции → Основные → Telegram Бот и Webhook» нажмите «Вернуть бота на www.otelshin.ru».',
          'Откройте Vercel проекта crm-otel-shin → Environment Variables и замените TELEGRAM_BOT_TOKEN на токен отдельного служебного бота CRM.',
          'Сделайте Redeploy на Vercel и привяжите служебного бота к https://crm.otelshin.ru/api/bot.'
        );
      } else {
        tgDetails.push(`Бот: ${tg.botFirstName || 'Бот'} (@${tg.botUsername || '?'}${tg.botId ? `, ID ${tg.botId}` : ''})`);
        tgDetails.push(`Webhook в Telegram: ${tg.webhookUrl || 'не привязан'}`);
        tgDetails.push(
          `Секрет подписи (TELEGRAM_WEBHOOK_SECRET): ${tg.hasWebhookSecret ? 'включён' : 'не задан (опционально)'}`
        );
        tgDetails.push(
          `Chat ID для заявок (${tg.adminChatEnvKey || 'ADMIN_CHAT_ID'}): ${tg.adminChatEnvKey ? 'задан' : 'НЕ ЗАДАН'}`
        );
        tgDetails.push(
          'Памятка: клиентский бот сайта (ID 7736209408 → www.otelshin.ru/api/telegram-webhook) и служебный бот CRM (→ crm.otelshin.ru/api/bot) должны быть разными.'
        );

        const problems: string[] = [];
        if (tg.expectedWebhookUrl && !tg.webhookMatches) {
          problems.push('Webhook не привязан к текущему домену');
        }
        if (tg.lastError) {
          problems.push(`ошибка доставки Telegram: ${tg.lastError}`);
        }
        if (!tg.adminChatEnvKey) {
          problems.push('не задан ADMIN_CHAT_ID для получения заявок с лендинга/бота');
        }

        if (problems.length > 0) {
          tgStatus = tg.lastError ? 'error' : 'warn';
          tgSummary = `@${tg.botUsername || '?'} подключён, но: ${problems.join('; ')}`;
          if (tg.expectedWebhookUrl && (!tg.webhookMatches || tg.lastError)) {
            if (tg.webhookUrl && !tg.webhookMatches) {
              tgFixSteps.push(
                `Сначала убедитесь, что @${tg.botUsername || '?'} — это именно служебный бот CRM, а не клиентский бот сайта (сейчас его Webhook ведёт на ${tg.webhookUrl}).`
              );
            }
            tgFixSteps.push('Нажмите кнопку «Привязать / обновить Webhook сейчас» только для служебного бота CRM — она привяжет бота к этому домену и передаст TELEGRAM_WEBHOOK_SECRET.');
            tgAction = {
              label:
                isActionRunning === 'bind_webhook'
                  ? 'Обновление Webhook...'
                  : tg.pendingCount > 0
                  ? `Обновить Webhook и сбросить очередь (${tg.pendingCount})`
                  : 'Привязать / обновить Webhook сейчас',
              onClick: () => handleBindWebhook(tg.pendingCount > 0),
            };
          }
          if (!tg.adminChatEnvKey) {
            tgFixSteps.push('Узнайте свой Telegram ID через @userinfobot и добавьте ADMIN_CHAT_ID в Vercel → Environment Variables.');
          }
        } else {
          tgStatus = 'ok';
          tgSummary = `Бот @${tg.botUsername} активен, Webhook привязан, заявок в очереди: ${tg.pendingCount}`;
        }
      }

      nextChecks.push({
        id: 'telegram',
        title: '3. Telegram-бот, Webhook и заявки',
        status: tgStatus,
        summary: tgSummary,
        details: tgDetails,
        fixSteps: tgFixSteps.length > 0 ? tgFixSteps : undefined,
        links: [
          { label: '@BotFather', url: 'https://t.me/BotFather' },
          { label: '@userinfobot (узнать Chat ID)', url: 'https://t.me/userinfobot' },
        ],
        actionButton: tgAction,
      });

      // 4. Cron & Reminders
      const cronHasSecret = Boolean(srv.cron?.hasCronSecret);
      const pingUnauthLocked = unauthPingRes.status === 401;
      const pingAuthOk = authPingRes.ok || (!db?.postgresEnvKey && authPingRes.status === 500);
      let cronStatus: CheckStatus = 'ok';
      let cronSummary = '';
      const cronDetails = [
        `CRON_SECRET на сервере: ${cronHasSecret ? 'задан' : 'НЕ ЗАДАН'}`,
        `Расписание напоминаний в БД: ${srv.cron?.cronTimeSetting || '5 11 * * *'} (UTC)`,
        `Проверка без пароля (/api/ping): HTTP ${unauthPingRes.status} (${pingUnauthLocked ? 'доступ закрыт' : 'ОЖИДАЛСЯ 401'})`,
        `Проверка от имени админа (/api/ping): HTTP ${authPingRes.status}`,
      ];
      const cronFixSteps: string[] = [];

      if (!cronHasSecret) {
        cronStatus = 'error';
        cronSummary = 'Переменная CRON_SECRET не задана — автоматические напоминания Vercel Cron не смогут авторизоваться';
        cronFixSteps.push(
          'Сгенерируйте случайную строку (32+ символа) по ссылке ниже.',
          'Добавьте в Vercel → Environment Variables переменную с точным именем CRON_SECRET и типом Secret, затем сделайте Redeploy.'
        );
      } else if (!pingUnauthLocked) {
        cronStatus = 'error';
        cronSummary = `Endpoint /api/ping открыт без пароля (вернул HTTP ${unauthPingRes.status} вместо 401)`;
        cronFixSteps.push('Выполните Redeploy актуального кода и проверьте переменную CRON_SECRET.');
      } else if (!pingAuthOk) {
        cronStatus = 'warn';
        cronSummary = `CRON_SECRET задан, но /api/ping вернул HTTP ${authPingRes.status}`;
        cronFixSteps.push('Проверьте подключение к PostgreSQL (пункт 2 выше).');
      } else {
        cronStatus = 'ok';
        cronSummary = 'CRON_SECRET настроен, автонапоминания защищены и готовы к запуску по расписанию';
      }

      nextChecks.push({
        id: 'cron',
        title: '4. Автонапоминания (Vercel Cron + CRON_SECRET)',
        status: cronStatus,
        summary: cronSummary,
        details: cronDetails,
        fixSteps: cronFixSteps.length > 0 ? cronFixSteps : undefined,
        links: [
          { label: 'Сгенерировать CRON_SECRET', url: 'https://generate-random.org/api-key-generator' },
          { label: 'Переменные Vercel', url: vercelEnvUrl },
        ],
      });

      // 5. Security & Public/SPA Routing live checks
      const crmLocked = unauthCrmRes.status === 401;
      const msgLocked = unauthMsgRes.status === 401;
      const lkReachable = publicLkRes.status !== 401 && publicLkRes.status !== 404 && publicLkRes.status !== 0;
      const spaOk = spaRouteRes.status === 200 && spaRouteRes.contentType.includes('text/html');

      const secProblems: string[] = [];
      if (!crmLocked) secProblems.push(`/api/crm открыт без входа (HTTP ${unauthCrmRes.status})`);
      if (!msgLocked) secProblems.push(`/api/messages открыт без входа (HTTP ${unauthMsgRes.status})`);
      if (!lkReachable) secProblems.push(`Mini App (/api/crm get_client_by_chatid) недоступен (HTTP ${publicLkRes.status})`);
      if (!spaOk) secProblems.push(`прямая ссылка /settings вернула HTTP ${spaRouteRes.status}`);

      const secFixSteps: string[] = [];
      if (!crmLocked || !msgLocked) {
        secFixSteps.push('Сделайте Redeploy на Vercel с последним коммитом — серверные роуты должны требовать токен Google.');
      }
      if (!spaOk) {
        secFixSteps.push('Проверьте наличие файла vercel.json с правилом rewrites на /index.html и перезапустите деплой.');
      }

      nextChecks.push({
        id: 'security_routes',
        title: '5. Безопасность API и прямые ссылки (/settings, /tg-lk)',
        status: secProblems.length === 0 ? 'ok' : 'error',
        summary:
          secProblems.length === 0
            ? 'Чужие запросы к базе блокируются (401), клиентский кабинет /tg-lk и прямые ссылки работают'
            : `Обнаружены проблемы: ${secProblems.join('; ')}`,
        details: [
          `Анонимный запрос к /api/crm (getclients): HTTP ${unauthCrmRes.status} ${crmLocked ? '(заблокирован ✓)' : '(ОШИБКА)'}`,
          `Анонимный запрос к /api/messages: HTTP ${unauthMsgRes.status} ${msgLocked ? '(заблокирован ✓)' : '(ОШИБКА)'}`,
          `Публичный вход для клиентов /tg-lk: HTTP ${publicLkRes.status} ${lkReachable ? '(доступен ✓)' : '(ОШИБКА)'}`,
          `Прямое обновление страницы /settings: HTTP ${spaRouteRes.status} ${spaOk ? '(HTML отдан ✓)' : '(ОШИБКА 404)'}`,
        ],
        fixSteps: secFixSteps.length > 0 ? secFixSteps : undefined,
      });

      setChecks(nextChecks);
      setLastRunAt(new Date().toLocaleTimeString('ru-RU'));
    } catch (e: any) {
      setFatalError(e?.message || 'Неожиданная ошибка при выполнении автотеста');
    } finally {
      setIsRunning(false);
    }
  }, [isActionRunning, showToast]);

  useEffect(() => {
    runSelfTest();
    // Run once on tab mount; manual button triggers re-runs
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const okCount = checks.filter((c) => c.status === 'ok').length;
  const warnCount = checks.filter((c) => c.status === 'warn').length;
  const errorCount = checks.filter((c) => c.status === 'error').length;

  return (
    <div className="space-y-5">
      {/* Header Summary Card */}
      <div className="p-4 sm:p-5 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50/70 dark:bg-gray-800/40 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="text-base font-bold text-gray-900 dark:text-white">
            Автотест готовности системы
          </h3>
          <p className="text-xs text-gray-600 dark:text-gray-400 mt-1">
            Проверяет все ключевые узлы: переменные Firebase, базу Supabase и таблицы, Telegram Webhook, CRON_SECRET и защиту API от посторонних.
          </p>
          {checks.length > 0 && !isRunning && (
            <div className="flex flex-wrap items-center gap-3 mt-2.5 text-xs font-medium tabular-nums">
              <span className="text-emerald-700 dark:text-emerald-400">Пройдено: {okCount}</span>
              {warnCount > 0 && (
                <span className="text-amber-700 dark:text-amber-400">Предупреждений: {warnCount}</span>
              )}
              {errorCount > 0 && (
                <span className="text-rose-700 dark:text-rose-400">Ошибок: {errorCount}</span>
              )}
              {lastRunAt && (
                <span className="text-gray-400 dark:text-gray-500">Обновлено в {lastRunAt}</span>
              )}
            </div>
          )}
        </div>

        <Button
          onClick={runSelfTest}
          disabled={isRunning}
          className="shrink-0"
        >
          {isRunning ? 'Выполняется проверка...' : 'Запустить автотест заново'}
        </Button>
      </div>

      {fatalError && (
        <div className="p-4 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 text-sm text-rose-800 dark:text-rose-200">
          <b>Не удалось выполнить автотест:</b> {fatalError}
        </div>
      )}

      {/* Checklist Items */}
      <div className="space-y-3">
        {checks.map((item) => (
          <div
            key={item.id}
            className="p-4 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 space-y-2.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-bold text-gray-900 dark:text-white">{item.title}</h4>
              <StatusBadge status={item.status} />
            </div>

            <p className="text-xs sm:text-sm text-gray-700 dark:text-gray-300 font-medium">
              {item.summary}
            </p>

            {item.details && item.details.length > 0 && (
              <ul className="text-xs text-gray-500 dark:text-gray-400 space-y-1 pl-4 list-disc">
                {item.details.map((line, i) => (
                  <li key={i} className="break-words">{line}</li>
                ))}
              </ul>
            )}

            {item.fixSteps && item.fixSteps.length > 0 && (
              <div className="mt-2 p-3 rounded-lg bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/80 space-y-1.5">
                <div className="text-xs font-bold text-amber-900 dark:text-amber-200">
                  Как исправить:
                </div>
                <ol className="text-xs text-amber-900/90 dark:text-amber-100/90 space-y-1 pl-4 list-decimal">
                  {item.fixSteps.map((step, i) => (
                    <li key={i}>{step}</li>
                  ))}
                </ol>
              </div>
            )}

            {(item.actionButton || (item.links && item.links.length > 0)) && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {item.actionButton && (
                  <Button
                    size="sm"
                    onClick={item.actionButton.onClick}
                    disabled={Boolean(isActionRunning) || isRunning}
                  >
                    {item.actionButton.label}
                  </Button>
                )}
                {item.links?.map((link) => (
                  <a
                    key={link.url + link.label}
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-gray-300 dark:border-gray-700 text-indigo-600 dark:text-indigo-400 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
                  >
                    {link.label} ↗
                  </a>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Firebase Browser Env Matrix */}
      {fbDiag && (
        <div className="p-4 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 space-y-3">
          <div>
            <h4 className="text-sm font-bold text-gray-900 dark:text-white">
              Карта переменных Firebase в браузере (должны быть Type: Config в Vercel)
            </h4>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
              Показывает, какие переменные подхвачены из сборки Vercel (<code>VITE_FIREBASE_*</code>), а какие — только из локального файла.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {fbDiag.fields.map((f) => (
              <div
                key={f.envName}
                className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-gray-100 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-800/40 text-xs"
              >
                <span className="font-mono text-gray-800 dark:text-gray-200 truncate" title={f.envName}>
                  {f.envName}
                </span>
                <span
                  className={`shrink-0 font-semibold ${
                    f.source === 'env'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : f.source === 'json'
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {f.source === 'env'
                    ? 'Vercel Env ✓'
                    : f.source === 'json'
                    ? 'Из JSON-файла'
                    : 'Не задано ✗'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
