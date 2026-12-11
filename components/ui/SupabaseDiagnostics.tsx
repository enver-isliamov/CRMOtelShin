import React, { useState, useEffect, useMemo } from 'react';
import {
  getSupabaseConfig,
  saveSupabaseConfig,
  testSupabaseConnection,
  fetchServerPublicConfig,
  supabaseService,
  isSupabaseConfigured,
} from '../../services/supabaseClient';
import { LocalCRMStorage } from '../../services/api';
import { syncManager } from '../../services/syncManager';
import { offlineStorage } from '../../services/offlineStorage';
import { authFetch } from '../../services/firebaseAuth';
import { DuplicateMergeModal, DuplicateGroupItem } from '../DuplicateMergeModal';

const DEFAULT_PROJECT_REF = 'jmhtmsptamohfcgsokwc';

interface EnvVarStatus {
  name: string;
  scope: 'Vite' | 'Vercel' | 'Браузер';
  isSet: boolean;
  optionalViaVercel?: boolean;
  masked: string;
}

/**
 * Extracts Supabase Project URL and Publishable/Anon Key from a pasted .env block
 * (e.g. copied from Vercel Storage Integration Settings or Supabase Connect dialog).
 */
function parseSupabaseEnvSnippet(raw: string): { url?: string; key?: string } | null {
  if (!raw || (!raw.includes('\n') && !raw.includes('='))) return null;

  const result: { url?: string; key?: string } = {};
  const lines = raw.split(/\r?\n/);

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;

    const varName = trimmed.slice(0, eqIdx).trim().toUpperCase();
    const val = trimmed
      .slice(eqIdx + 1)
      .trim()
      .replace(/^["']|["']$/g, '');

    if (!val) continue;

    if (
      !result.url &&
      (varName === 'NEXT_PUBLIC_SUPABASE_URL' ||
        varName === 'VITE_SUPABASE_URL' ||
        varName === 'SUPABASE_URL')
    ) {
      result.url = val;
    }

    if (
      !result.key &&
      (varName === 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY' ||
        varName === 'VITE_SUPABASE_PUBLISHABLE_KEY' ||
        varName === 'SUPABASE_PUBLISHABLE_KEY' ||
        varName === 'NEXT_PUBLIC_SUPABASE_ANON_KEY' ||
        varName === 'VITE_SUPABASE_ANON_KEY' ||
        varName === 'SUPABASE_ANON_KEY')
    ) {
      result.key = val;
    }
  }

  if (!result.url) {
    const urlMatch = raw.match(/https:\/\/[a-z0-9-]+\.supabase\.co/i);
    if (urlMatch) result.url = urlMatch[0];
  }
  if (!result.key) {
    const pubMatch = raw.match(/sb_publishable_[A-Za-z0-9_-]+/);
    const jwtMatch = raw.match(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/);
    if (pubMatch) result.key = pubMatch[0];
    else if (jwtMatch) result.key = jwtMatch[0];
  }

  return result.url || result.key ? result : null;
}

function extractProjectRef(url: string): string {
  const match = url.match(/https?:\/\/([a-z0-9-]+)\.supabase\.co/i);
  return match?.[1] || DEFAULT_PROJECT_REF;
}

function maskValue(val: string): string {
  if (!val) return 'Не задано';
  if (val.length <= 12) return '••••••••';
  if (val.startsWith('http')) {
    try {
      const u = new URL(val);
      return `${u.protocol}//${u.hostname.slice(0, 8)}•••${u.hostname.slice(-11)}`;
    } catch {
      return `${val.slice(0, 12)}•••`;
    }
  }
  return `${val.slice(0, 10)}••••${val.slice(-6)}`;
}

export const SupabaseDiagnostics: React.FC<{
  onConfigUpdated?: (url: string, key: string) => void;
  showToast?: (message: string, type: 'success' | 'error') => void;
  className?: string;
  defaultExpanded?: boolean;
}> = ({ onConfigUpdated, showToast, className = '' }) => {
  const [inputUrl, setInputUrl] = useState('');
  const [inputKey, setInputKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [showManualFormInVercel, setShowManualFormInVercel] = useState(false);

  const [isAutoDetecting, setIsAutoDetecting] = useState(true);
  const [isTesting, setIsTesting] = useState(false);
  const [isSyncingQueue, setIsSyncingQueue] = useState(false);
  const [isRunningSetup, setIsRunningSetup] = useState(false);
  const [isCopyingSql, setIsCopyingSql] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [isCheckingDuplicates, setIsCheckingDuplicates] = useState(false);
  const [isCleaningDuplicates, setIsCleaningDuplicates] = useState(false);
  const [isResolvingGroup, setIsResolvingGroup] = useState(false);
  const [activeMergeGroupIndex, setActiveMergeGroupIndex] = useState<number | null>(null);
  const [copiedVar, setCopiedVar] = useState<string | null>(null);
  const [syncQueueCount, setSyncQueueCount] = useState(0);

  const [duplicateReport, setDuplicateReport] = useState<{
    checked: boolean;
    totalRows: number;
    extraDuplicateRowsCount: number;
    groups: DuplicateGroupItem[];
  } | null>(null);

  const [dbStats, setDbStats] = useState<{
    checked: boolean;
    activeCount?: number;
    archiveCount?: number;
    tablesFound?: boolean;
  }>({ checked: false });

  const [serverVars, setServerVars] = useState<{
    supabaseUrl?: string;
    supabaseKey?: string;
    hasPostgresUrl?: boolean;
    checked: boolean;
  }>({ checked: false });

  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error' | 'info';
    message: string;
    tablesMissing?: boolean;
  } | null>(null);

  const probeServerDbStats = async (silent: boolean = true) => {
    try {
      const res = await authFetch('/api/crm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'testconnection' }),
      });
      if (!res.ok) return null;
      const data = await res.json();
      if (data.status === 'success') {
        const stats = {
          checked: true,
          activeCount: typeof data.clientsCount === 'number' ? data.clientsCount : undefined,
          archiveCount: typeof data.archiveCount === 'number' ? data.archiveCount : undefined,
          tablesFound: data.tablesFound !== false,
        };
        setDbStats(stats);
        if (!silent) {
          notify(data.message || 'Связь с базой PostgreSQL активна.', 'success');
        }
        return data;
      }
      if (!silent) {
        notify(data.message || 'Не удалось проверить подключение к базе.', 'error');
      }
    } catch (err: any) {
      if (!silent) {
        notify(`Не удалось проверить связь: ${err?.message || err}`, 'error');
      }
    }
    return null;
  };

  useEffect(() => {
    const cfg = getSupabaseConfig();
    setInputUrl(cfg.url || '');
    setInputKey(cfg.key || '');

    offlineStorage
      .getPendingActions()
      .then((items) => setSyncQueueCount(items.length))
      .catch(() => {});

    const unsub = syncManager.subscribe((status) => {
      setSyncQueueCount(status.pendingCount);
    });

    setIsAutoDetecting(true);
    fetchServerPublicConfig()
      .then(async (data) => {
        const hasPg = Boolean(data.hasPostgres || data.hasPostgresUrl);
        setServerVars({
          supabaseUrl: data.supabaseUrl || '',
          supabaseKey: data.supabaseKey || '',
          hasPostgresUrl: hasPg,
          checked: true,
        });

        const currentCfg = getSupabaseConfig();
        if ((!currentCfg.url || !currentCfg.key) && data.supabaseUrl && data.supabaseKey) {
          setInputUrl(data.supabaseUrl);
          setInputKey(data.supabaseKey);
          saveSupabaseConfig(data.supabaseUrl, data.supabaseKey);
          onConfigUpdated?.(data.supabaseUrl, data.supabaseKey);
        }

        if (hasPg) {
          await probeServerDbStats(true);
        }
      })
      .finally(() => setIsAutoDetecting(false));

    return unsub;
  }, []);

  const projectRef = useMemo(
    () => extractProjectRef(inputUrl || serverVars.supabaseUrl || ''),
    [inputUrl, serverVars.supabaseUrl]
  );

  const supabaseApiUrl = `https://supabase.com/dashboard/project/${projectRef}/settings/api`;
  const supabaseSqlUrl = `https://supabase.com/dashboard/project/${projectRef}/sql/new`;

  const hasVercelPostgres = Boolean(serverVars.hasPostgresUrl);
  const hasDirectConfig = isSupabaseConfigured() || Boolean(inputUrl.trim() && inputKey.trim());
  const isConnected = hasVercelPostgres || hasDirectConfig;

  const notify = (msg: string, type: 'success' | 'error') => {
    setFeedback({ type, message: msg });
    showToast?.(msg, type);
  };

  const handleSmartPaste = (e: React.ClipboardEvent<HTMLInputElement>, target: 'url' | 'key') => {
    const pasted = e.clipboardData.getData('text');
    const parsed = parseSupabaseEnvSnippet(pasted);
    if (parsed && (parsed.url || parsed.key)) {
      e.preventDefault();
      if (parsed.url) setInputUrl(parsed.url);
      if (parsed.key) setInputKey(parsed.key);
      setFeedback({
        type: 'info',
        message:
          parsed.url && parsed.key
            ? 'Оба поля заполнены автоматически из вставленного фрагмента .env. Нажмите «Подключить и синхронизировать».'
            : `Значение ${target === 'url' ? 'URL' : 'ключа'} извлечено из .env.`,
      });
    }
  };

  const handleConnectAndSync = async () => {
    const cleanUrl = inputUrl.trim();
    const cleanKey = inputKey.trim();

    if (!cleanUrl || !cleanKey) {
      setFeedback({
        type: 'error',
        message: 'Вставьте Project URL и Publishable / Anon Key (можно скопировать весь блок .env целиком).',
      });
      return;
    }

    saveSupabaseConfig(cleanUrl, cleanKey);
    onConfigUpdated?.(cleanUrl, cleanKey);
    setIsTesting(true);
    setFeedback(null);

    try {
      const res = await testSupabaseConnection(cleanUrl, cleanKey);
      if (res.success) {
        let msg = res.message;
        const flush = await syncManager.retrySync();
        if (flush.syncedCount > 0) {
          msg = `${msg} Отправлено из офлайн-очереди: ${flush.syncedCount}.`;
        }
        setFeedback({ type: 'success', message: msg, tablesMissing: false });
        showToast?.(msg, 'success');
      } else {
        setFeedback({
          type: 'error',
          message: res.message,
          tablesMissing: res.tablesFound === false,
        });
        showToast?.(res.message, 'error');
      }
    } catch (err: any) {
      notify(`Ошибка подключения: ${err?.message || err}`, 'error');
    } finally {
      setIsTesting(false);
    }
  };

  const handleTestVercelConnection = async () => {
    setIsTesting(true);
    setFeedback(null);
    try {
      await probeServerDbStats(false);
    } finally {
      setIsTesting(false);
    }
  };

  const handleInitTables = async () => {
    setIsRunningSetup(true);
    setFeedback(null);
    try {
      const res = await authFetch('/api/setup');
      const data = await res.json();
      if (res.ok && data.status === 'success') {
        notify(data.message || 'Таблицы в Supabase созданы и готовы к работе.', 'success');
        await probeServerDbStats(true);
      } else {
        throw new Error(data.message || `HTTP ${res.status}`);
      }
    } catch (err: any) {
      notify(`Не удалось обновить таблицы через сервер: ${err?.message || err}`, 'error');
    } finally {
      setIsRunningSetup(false);
    }
  };

  const handleFlushQueue = async () => {
    setIsSyncingQueue(true);
    try {
      const res = await syncManager.retrySync();
      if (res.syncedCount > 0) {
        notify(`Отправлено в базу: ${res.syncedCount} из очереди.`, 'success');
        if (hasVercelPostgres) await probeServerDbStats(true);
      } else if (res.remainingCount === 0) {
        notify('Очередь пуста — все данные уже в базе.', 'success');
      } else {
        notify(`Осталось в очереди: ${res.remainingCount}. Проверьте подключение к Supabase.`, 'error');
      }
    } finally {
      setIsSyncingQueue(false);
    }
  };

  const handleCopySql = async () => {
    setIsCopyingSql(true);
    try {
      const res = await fetch('/schema.sql');
      if (!res.ok) throw new Error('Файл schema.sql недоступен');
      const sqlText = await res.text();
      await navigator.clipboard.writeText(sqlText);
      notify('SQL-схема скопирована. Вставьте её в SQL Editor и нажмите Run.', 'success');
    } catch (err: any) {
      notify(`Ошибка копирования SQL: ${err?.message || err}`, 'error');
    } finally {
      setIsCopyingSql(false);
    }
  };

  /**
   * Imports local clients, archive, masters, and templates into Supabase.
   * BEST PRACTICE: On Vercel (when POSTGRES_URL is connected), routes through
   * server-side `/api/crm` so Supabase RLS stays securely enabled without blocking writes.
   */
  const handleImportLocalClients = async () => {
    setIsImporting(true);
    setFeedback(null);

    try {
      if (hasVercelPostgres) {
        let active = LocalCRMStorage.getClients();
        let archive = LocalCRMStorage.getArchive();
        const masters = LocalCRMStorage.getMasters();
        const templates = LocalCRMStorage.getTemplates();

        if (!active || active.length === 0) {
          try {
            active = await offlineStorage.getCachedClients();
            archive = await offlineStorage.getCachedArchive();
          } catch {}
        }

        if (active.length === 0 && archive.length === 0) {
          notify('Локальная база пуста — нечего переносить.', 'success');
          return;
        }

        const dbAlreadyHasRows =
          dbStats.checked && ((dbStats.activeCount ?? 0) + (dbStats.archiveCount ?? 0) > 0);

        const res = await authFetch('/api/crm', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'import',
            onlyMissing: dbAlreadyHasRows,
            clients: active,
            archive,
            masters,
            templates,
            user: 'Admin',
          }),
        });

        const data = await res.json();
        if (!res.ok || data.status !== 'success') {
          throw new Error(data.message || `Ошибка сервера (HTTP ${res.status})`);
        }

        await offlineStorage.clearQueue();
        await syncManager.notifyQueueChanged();
        await probeServerDbStats(true);
        notify(
          data.message ||
            `Перенесено в Supabase через сервер: ${active.length} активных и ${archive.length} архивных записей.`,
          'success'
        );
        return;
      }

      // Direct browser Data API fallback (when running outside Vercel without POSTGRES_URL)
      const cleanUrl = inputUrl.trim();
      const cleanKey = inputKey.trim();
      if (!cleanUrl || !cleanKey) {
        notify('Сначала укажите Project URL и API Key.', 'error');
        return;
      }
      saveSupabaseConfig(cleanUrl, cleanKey);
      const res = await supabaseService.importLocalData(cleanUrl, cleanKey);
      if (res.success) {
        await offlineStorage.clearQueue();
        await syncManager.notifyQueueChanged();
        notify(res.message, 'success');
      } else {
        notify(res.message, 'error');
      }
    } catch (err: any) {
      notify(`Ошибка переноса: ${err?.message || err}`, 'error');
    } finally {
      setIsImporting(false);
    }
  };

  const runClientSideDuplicateAudit = async (applyCleanup: boolean) => {
    let active = LocalCRMStorage.getClients();
    let archive = LocalCRMStorage.getArchive();
    let sourceLabel = 'локальной базе';

    if (hasDirectConfig) {
      try {
        const remote = await supabaseService.fetchClients();
        if (remote && (remote.clients.length > 0 || remote.archive.length > 0)) {
          active = remote.clients;
          archive = remote.archive;
          sourceLabel = 'Supabase (Data API)';
        }
      } catch {}
    }

    const normPhone = (raw: any) => {
      const firstLine = String(raw || '').split(/[\n,;]/)[0];
      const digits = firstLine.replace(/\D/g, '');
      return digits.length === 11 && (digits.startsWith('7') || digits.startsWith('8')) ? digits.slice(1) : digits;
    };
    const normText = (v: any) => String(v || '').trim().toLowerCase().replace(/\s+/g, ' ');

    const allRows = [
      ...active.map((c) => ({ ...c, is_archived: false })),
      ...archive.map((c) => ({ ...c, is_archived: true })),
    ];

    const groupMap = new Map<string, { reason: string; rows: any[] }>();
    for (const row of allRows) {
      const contract = normText(row['Договор']);
      const name = normText(row['Имя клиента']);
      const phone = normPhone(row['Телефон']);
      const start = normText(row['Начало']);
      const end = normText(row['Окончание']);
      const season = normText(row['Сезон']);
      let key = '';
      let reason = '';
      if (contract) {
        key = `contract::${contract}|${start}|${end}|${season}`;
        const periodLabel = row['Начало'] || row['Окончание']
          ? ` (${row['Начало'] || '—'} → ${row['Окончание'] || '—'})`
          : '';
        reason = `Совпадают договор «${row['Договор']}» и период${periodLabel}`;
      } else if (name || phone) {
        key = `order::${name}|${phone}|${start}|${end}|${normText(row['Бренд_Модель'])}|${normText(row['Размер шин'])}`;
        reason = 'Одинаковые ФИО + телефон + период + шины (без договора)';
      } else {
        continue;
      }
      if (!groupMap.has(key)) groupMap.set(key, { reason, rows: [] });
      groupMap.get(key)!.rows.push(row);
    }

    const dupGroups: Array<{
      key: string;
      reason: string;
      keep: { id: string; name: string; phone: string; contract: string; is_archived: boolean; raw: any };
      duplicates: Array<{ id: string; name: string; phone: string; contract: string; is_archived: boolean; raw: any }>;
    }> = [];

    for (const [key, group] of groupMap.entries()) {
      if (group.rows.length <= 1) continue;
      const sorted = [...group.rows].sort((a, b) => Number(Boolean(a.is_archived)) - Number(Boolean(b.is_archived)));
      const mapEntry = (r: any) => ({
        id: String(r.id),
        name: r['Имя клиента'] || 'Без имени',
        phone: r['Телефон'] || '',
        contract: r['Договор'] || '',
        is_archived: Boolean(r.is_archived),
        raw: r,
      });
      dupGroups.push({
        key,
        reason: group.reason,
        keep: mapEntry(sorted[0]),
        duplicates: sorted.slice(1).map(mapEntry),
      });
    }

    const extraCount = dupGroups.reduce((acc, g) => acc + g.duplicates.length, 0);

    if (applyCleanup && extraCount > 0) {
      const idsToRemove = new Set(dupGroups.flatMap((g) => g.duplicates.map((d) => d.id)));
      const cleanedActive = active.filter((c) => !idsToRemove.has(String(c.id)));
      const cleanedArchive = archive.filter((c) => !idsToRemove.has(String(c.id)));
      LocalCRMStorage.saveClients(cleanedActive);
      LocalCRMStorage.saveArchive(cleanedArchive);
      await offlineStorage.cacheClients(cleanedActive).catch(() => {});
      await offlineStorage.cacheArchive(cleanedArchive).catch(() => {});
      setDuplicateReport({
        checked: true,
        totalRows: cleanedActive.length + cleanedArchive.length,
        extraDuplicateRowsCount: 0,
        groups: [],
      });
      notify(
        `Очищено ${extraCount} дублей в ${sourceLabel}. Осталось: ${cleanedActive.length} активных, ${cleanedArchive.length} в архиве.`,
        'success'
      );
      return;
    }

    setDuplicateReport({
      checked: true,
      totalRows: allRows.length,
      extraDuplicateRowsCount: extraCount,
      groups: dupGroups.slice(0, 30).map((g) => ({
        key: g.key,
        reason: g.reason,
        keep: {
          id: g.keep.id,
          name: g.keep.name,
          phone: g.keep.phone,
          contract: g.keep.contract,
          status: g.keep.raw?.['Статус сделки'] || '',
          is_archived: g.keep.is_archived,
          data: { ...(g.keep.raw || {}), id: g.keep.id },
        },
        duplicates: g.duplicates.map((d) => ({
          id: d.id,
          name: d.name,
          phone: d.phone,
          contract: d.contract,
          status: d.raw?.['Статус сделки'] || '',
          is_archived: d.is_archived,
          data: { ...(d.raw || {}), id: d.id },
        })),
      })),
    });

    notify(
      extraCount > 0
        ? `Найдено ${extraCount} дублей в ${sourceLabel} (всего записей: ${allRows.length}).`
        : `Дубликатов в ${sourceLabel} не найдено (всего уникальных записей: ${allRows.length}).`,
      extraCount > 0 ? 'error' : 'success'
    );
  };

  const handleInspectDuplicates = async () => {
    setIsCheckingDuplicates(true);
    setFeedback(null);
    try {
      if (!hasVercelPostgres) {
        await runClientSideDuplicateAudit(false);
        return;
      }

      const res = await authFetch('/api/crm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'inspect_duplicates' }),
      });
      const data = await res.json();
      if (!res.ok || data.status !== 'success') {
        throw new Error(data.message || `Ошибка сервера (HTTP ${res.status})`);
      }
      setDuplicateReport({
        checked: true,
        totalRows: data.totalRows ?? 0,
        extraDuplicateRowsCount: data.extraDuplicateRowsCount ?? 0,
        groups: Array.isArray(data.groups) ? data.groups : [],
      });
      setDbStats({
        checked: true,
        activeCount: data.activeCount,
        archiveCount: data.archiveCount,
        tablesFound: true,
      });
      notify(data.message, data.extraDuplicateRowsCount > 0 ? 'error' : 'success');
    } catch (err: any) {
      notify(`Ошибка проверки дублей: ${err?.message || err}`, 'error');
    } finally {
      setIsCheckingDuplicates(false);
    }
  };

  const handleCleanupDuplicates = async () => {
    setIsCleaningDuplicates(true);
    setFeedback(null);
    try {
      if (!hasVercelPostgres) {
        await runClientSideDuplicateAudit(true);
        return;
      }

      const res = await authFetch('/api/crm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'cleanup_duplicates' }),
      });
      const data = await res.json();
      if (!res.ok || data.status !== 'success') {
        throw new Error(data.message || `Ошибка сервера (HTTP ${res.status})`);
      }
      setDuplicateReport({
        checked: true,
        totalRows: (data.activeCount ?? 0) + (data.archiveCount ?? 0),
        extraDuplicateRowsCount: 0,
        groups: [],
      });
      setDbStats({
        checked: true,
        activeCount: data.activeCount,
        archiveCount: data.archiveCount,
        tablesFound: true,
      });
      notify(data.message, 'success');
    } catch (err: any) {
      notify(`Ошибка очистки дублей: ${err?.message || err}`, 'error');
    } finally {
      setIsCleaningDuplicates(false);
    }
  };

  const handleResolveDuplicateGroup = async (params: {
    groupKey: string;
    keepId: string;
    deleteIds: string[];
    mergedData: Record<string, any>;
    isArchived: boolean;
  }) => {
    setIsResolvingGroup(true);
    setFeedback(null);
    try {
      if (hasVercelPostgres) {
        const res = await authFetch('/api/crm', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'resolve_duplicate_group',
            keepId: params.keepId,
            deleteIds: params.deleteIds,
            mergedData: params.mergedData,
            isArchived: params.isArchived,
            user: 'Admin',
          }),
        });
        const data = await res.json();
        if (!res.ok || data.status !== 'success') {
          throw new Error(data.message || `Ошибка сервера (HTTP ${res.status})`);
        }
        setDbStats({
          checked: true,
          activeCount: data.activeCount,
          archiveCount: data.archiveCount,
          tablesFound: true,
        });
        notify(data.message || 'Дубли объединены.', 'success');
      } else {
        // Local / Data API preview merge
        const removeSet = new Set([params.keepId, ...params.deleteIds]);
        const mergedRecord = { ...params.mergedData, id: params.keepId, is_archived: params.isArchived } as any;
        const nextActive = LocalCRMStorage.getClients().filter((c) => !removeSet.has(String(c.id)));
        const nextArchive = LocalCRMStorage.getArchive().filter((c) => !removeSet.has(String(c.id)));
        if (params.isArchived) {
          nextArchive.unshift(mergedRecord);
        } else {
          nextActive.unshift(mergedRecord);
        }
        LocalCRMStorage.saveClients(nextActive);
        LocalCRMStorage.saveArchive(nextArchive);
        await offlineStorage.cacheClients(nextActive).catch(() => {});
        await offlineStorage.cacheArchive(nextArchive).catch(() => {});

        if (hasDirectConfig) {
          await supabaseService.upsertClient(mergedRecord).catch(() => {});
          for (const delId of params.deleteIds) {
            await supabaseService.deleteClient(delId).catch(() => {});
          }
        }
        notify(`Записи объединены, удалено дублей: ${params.deleteIds.length}.`, 'success');
      }

      // Remove resolved group from current list and advance to next if present
      setDuplicateReport((prev) => {
        if (!prev) return prev;
        const remainingGroups = prev.groups.filter((g) => g.key !== params.groupKey);
        const remainingExtra = remainingGroups.reduce((acc, g) => acc + g.duplicates.length, 0);
        if (remainingGroups.length === 0) {
          setActiveMergeGroupIndex(null);
        } else if (activeMergeGroupIndex !== null && activeMergeGroupIndex >= remainingGroups.length) {
          setActiveMergeGroupIndex(remainingGroups.length - 1);
        }
        return {
          ...prev,
          totalRows: Math.max(0, prev.totalRows - params.deleteIds.length),
          extraDuplicateRowsCount: remainingExtra,
          groups: remainingGroups,
        };
      });
    } catch (err: any) {
      notify(`Ошибка объединения дублей: ${err?.message || err}`, 'error');
    } finally {
      setIsResolvingGroup(false);
    }
  };

  const envStatuses: EnvVarStatus[] = useMemo(() => {
    const viteUrl = String(import.meta.env.VITE_SUPABASE_URL || '');
    const viteKey = String(
      import.meta.env.VITE_SUPABASE_ANON_KEY || import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || ''
    );

    return [
      {
        name: 'POSTGRES_URL',
        scope: 'Vercel',
        isSet: hasVercelPostgres,
        masked: hasVercelPostgres ? 'postgres://•••@supabase' : 'Не задано',
      },
      {
        name: 'SUPABASE_URL',
        scope: 'Vercel',
        isSet: Boolean(serverVars.supabaseUrl),
        optionalViaVercel: hasVercelPostgres,
        masked: maskValue(serverVars.supabaseUrl || ''),
      },
      {
        name: 'SUPABASE_ANON_KEY',
        scope: 'Vercel',
        isSet: Boolean(serverVars.supabaseKey),
        optionalViaVercel: hasVercelPostgres,
        masked: maskValue(serverVars.supabaseKey || ''),
      },
      {
        name: 'VITE_SUPABASE_URL',
        scope: 'Vite',
        isSet: Boolean(viteUrl),
        optionalViaVercel: hasVercelPostgres,
        masked: maskValue(viteUrl),
      },
      {
        name: 'VITE_SUPABASE_ANON_KEY',
        scope: 'Vite',
        isSet: Boolean(viteKey),
        optionalViaVercel: hasVercelPostgres,
        masked: maskValue(viteKey),
      },
      {
        name: 'Ключи в браузере (Data API)',
        scope: 'Браузер',
        isSet: Boolean(inputUrl && inputKey),
        optionalViaVercel: hasVercelPostgres,
        masked: inputUrl && inputKey ? maskValue(inputUrl) : 'Не задано',
      },
    ];
  }, [hasVercelPostgres, serverVars.supabaseUrl, serverVars.supabaseKey, inputUrl, inputKey]);

  const handleCopyVarName = (name: string) => {
    navigator.clipboard.writeText(name);
    setCopiedVar(name);
    setTimeout(() => setCopiedVar(null), 2000);
  };

  const statusLabel = isAutoDetecting
    ? 'Проверка подключения...'
    : hasVercelPostgres
    ? 'Подключено через Vercel'
    : hasDirectConfig
    ? 'Подключено (Data API)'
    : 'Локальный режим';

  const statusColorClass = isAutoDetecting
    ? 'text-gray-500 dark:text-gray-400'
    : isConnected
    ? 'text-emerald-600 dark:text-emerald-400'
    : 'text-amber-600 dark:text-amber-400';

  const statusDotClass = isAutoDetecting
    ? 'bg-gray-400'
    : isConnected
    ? 'bg-emerald-500'
    : 'bg-amber-500';

  const dbIsEmptyOnVercel =
    hasVercelPostgres &&
    dbStats.checked &&
    dbStats.tablesFound !== false &&
    (dbStats.activeCount ?? 0) === 0 &&
    (dbStats.archiveCount ?? 0) === 0;

  return (
    <section
      className={`bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-800 overflow-hidden ${className}`}
    >
      {/* Top Status Header */}
      <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gray-100 dark:border-gray-800">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h3 className="text-base font-bold text-gray-900 dark:text-white tracking-tight">
              База данных Supabase
            </h3>
            <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ${statusColorClass}`}>
              <span className={`w-2 h-2 rounded-full ${statusDotClass}`} />
              {statusLabel}
            </span>
            {hasVercelPostgres && dbStats.checked && dbStats.tablesFound !== false && (
              <span className="text-xs text-gray-500 dark:text-gray-400 tabular-nums">
                · В базе: <strong className="text-gray-800 dark:text-gray-200">{dbStats.activeCount ?? 0}</strong> активных,{' '}
                <strong className="text-gray-800 dark:text-gray-200">{dbStats.archiveCount ?? 0}</strong> в архиве
              </span>
            )}
          </div>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
            {hasVercelPostgres
              ? 'Сервер Vercel подключён к вашей базе Supabase напрямую (через POSTGRES_URL) — вводить ключи вручную и отключать RLS не нужно.'
              : 'Используется официальный Supabase Data API — нужны только Project URL и публичный ключ без пароля БД.'}
          </p>
        </div>

        {syncQueueCount > 0 && (
          <button
            type="button"
            onClick={handleFlushQueue}
            disabled={isSyncingQueue}
            className="self-start sm:self-auto shrink-0 inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold bg-amber-500 hover:bg-amber-600 text-white transition-colors disabled:opacity-50 tabular-nums"
          >
            {isSyncingQueue ? 'Отправка...' : `Отправить очередь (${syncQueueCount})`}
          </button>
        )}
      </div>

      {/* Main Action Area */}
      <div className="p-5 space-y-5">
        {/* MODE A: Automatic Vercel Integration */}
        {hasVercelPostgres && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleInspectDuplicates}
                disabled={isCheckingDuplicates}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white transition-colors disabled:opacity-50"
              >
                {isCheckingDuplicates ? 'Проверка базы...' : 'Проверить дубли в базе'}
              </button>

              <button
                type="button"
                onClick={handleImportLocalClients}
                disabled={isImporting}
                className="px-3.5 py-2 rounded-lg text-xs font-medium border border-gray-300 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors disabled:opacity-50"
              >
                {isImporting
                  ? 'Синхронизация...'
                  : dbIsEmptyOnVercel
                  ? 'Перенести локальных клиентов в Supabase'
                  : 'Добавить только новых локальных'}
              </button>

              <button
                type="button"
                onClick={handleInitTables}
                disabled={isRunningSetup}
                className="px-3.5 py-2 rounded-lg text-xs font-medium border border-gray-300 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors disabled:opacity-50"
              >
                {isRunningSetup ? 'Обновление таблиц...' : 'Проверить таблицы'}
              </button>

              <button
                type="button"
                onClick={handleTestVercelConnection}
                disabled={isTesting}
                className="px-3.5 py-2 rounded-lg text-xs font-medium border border-gray-300 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors disabled:opacity-50"
              >
                {isTesting ? 'Проверка...' : 'Проверить связь'}
              </button>

              {syncQueueCount === 0 && (
                <span className="text-xs text-gray-500 dark:text-gray-400 ml-auto">
                  Офлайн-очередь пуста
                </span>
              )}
            </div>
          </div>
        )}

        {/* MODE B: Direct Supabase Data API (only when Vercel Postgres is NOT present, or explicitly opened) */}
        {(!hasVercelPostgres || showManualFormInVercel) && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="text-xs text-gray-600 dark:text-gray-300">
                <span className="font-semibold text-gray-900 dark:text-white">Быстрое подключение в 2 шага:</span>{' '}
                вставьте URL и публичный ключ или просто скопируйте блок{' '}
                <code className="font-mono text-[11px] bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded">.env</code> из Vercel в любое поле.
              </div>
              <a
                href={supabaseApiUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="shrink-0 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
              >
                Открыть ключи в Supabase ↗
              </a>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1.5">
                  Project URL
                </label>
                <input
                  type="text"
                  value={inputUrl}
                  onChange={(e) => setInputUrl(e.target.value)}
                  onPaste={(e) => handleSmartPaste(e, 'url')}
                  placeholder={`https://${DEFAULT_PROJECT_REF}.supabase.co`}
                  className="w-full text-xs font-mono px-3 py-2.5 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-950 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-medium text-gray-700 dark:text-gray-300">
                    Publishable / Anon Key
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowKey((prev) => !prev)}
                    className="text-[11px] text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
                  >
                    {showKey ? 'Скрыть' : 'Показать'}
                  </button>
                </div>
                <input
                  type={showKey ? 'text' : 'password'}
                  value={inputKey}
                  onChange={(e) => setInputKey(e.target.value)}
                  onPaste={(e) => handleSmartPaste(e, 'key')}
                  placeholder="sb_publishable_... или eyJhbGci..."
                  className="w-full text-xs font-mono px-3 py-2.5 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-950 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleConnectAndSync}
                disabled={isTesting}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white transition-colors disabled:opacity-50"
              >
                {isTesting ? 'Подключение...' : 'Подключить и синхронизировать'}
              </button>

              {!hasVercelPostgres && (
                <button
                  type="button"
                  onClick={handleInspectDuplicates}
                  disabled={isCheckingDuplicates}
                  className="px-3.5 py-2 rounded-lg text-xs font-medium border border-gray-300 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors disabled:opacity-50"
                >
                  {isCheckingDuplicates ? 'Проверка базы...' : 'Проверить дубли в базе'}
                </button>
              )}

              {hasDirectConfig && syncQueueCount === 0 && (
                <button
                  type="button"
                  onClick={handleFlushQueue}
                  disabled={isSyncingQueue}
                  className="px-3.5 py-2 rounded-lg text-xs font-medium border border-gray-300 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors disabled:opacity-50"
                >
                  {isSyncingQueue ? 'Синхронизация...' : 'Синхронизировать'}
                </button>
              )}
            </div>
          </div>
        )}

        {/* Duplicate Audit Result Table (works in both Vercel Postgres and Local/Data API modes) */}
        {duplicateReport && duplicateReport.extraDuplicateRowsCount > 0 && (
          <div className="rounded-lg border border-amber-200 dark:border-amber-900/70 bg-amber-50/40 dark:bg-amber-950/20 overflow-hidden">
            <div className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-amber-200/70 dark:border-amber-900/60">
              <div className="text-xs font-semibold text-amber-900 dark:text-amber-200 tabular-nums">
                Найдено лишних дублей: {duplicateReport.extraDuplicateRowsCount} (в {duplicateReport.groups.length} группах)
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setActiveMergeGroupIndex(0)}
                  disabled={isCleaningDuplicates}
                  className="px-3 py-1.5 rounded-md text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white transition-colors disabled:opacity-50"
                >
                  Сравнить и разобрать ({duplicateReport.groups.length})
                </button>
                <button
                  type="button"
                  onClick={handleCleanupDuplicates}
                  disabled={isCleaningDuplicates}
                  className="px-3 py-1.5 rounded-md text-xs font-semibold border border-rose-300 dark:border-rose-800 bg-white dark:bg-gray-900 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors disabled:opacity-50 tabular-nums"
                >
                  {isCleaningDuplicates
                    ? 'Очистка...'
                    : `Объединить все авто (${duplicateReport.extraDuplicateRowsCount})`}
                </button>
              </div>
            </div>
            <div className="max-h-60 overflow-y-auto divide-y divide-amber-200/50 dark:divide-amber-900/40">
              {duplicateReport.groups.map((g, idx) => (
                <div key={g.key} className="px-3.5 py-2.5 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-gray-900 dark:text-gray-100">{g.keep.name}</span>
                      {g.keep.contract && (
                        <span className="font-mono text-[11px] text-gray-500 dark:text-gray-400">
                          № {g.keep.contract}
                        </span>
                      )}
                      <span className="text-[11px] text-amber-700 dark:text-amber-300 tabular-nums">
                        {g.duplicates.length + 1} записи
                      </span>
                    </div>
                    <div className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">
                      {g.reason}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setActiveMergeGroupIndex(idx)}
                      className="px-2.5 py-1.5 rounded-md text-xs font-semibold bg-white dark:bg-gray-900 border border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 transition-colors"
                    >
                      Сравнить и объединить
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Inline Feedback Banner */}
        {feedback && (
          <div
            className={`px-3.5 py-3 rounded-lg border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
              feedback.type === 'success'
                ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-200'
                : feedback.type === 'info'
                ? 'bg-blue-50/70 dark:bg-blue-950/30 border-blue-200 dark:border-blue-900 text-blue-800 dark:text-blue-200'
                : 'bg-rose-50/70 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-200'
            }`}
          >
            <span>{feedback.message}</span>
            {feedback.tablesMissing && (
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleCopySql}
                  disabled={isCopyingSql}
                  className="px-2.5 py-1.5 rounded-md bg-white dark:bg-gray-900 border border-current font-semibold hover:opacity-80 transition-opacity"
                >
                  {isCopyingSql ? 'Копирование...' : 'Скопировать SQL'}
                </button>
                <a
                  href={supabaseSqlUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-2.5 py-1.5 rounded-md bg-indigo-600 text-white font-semibold hover:bg-indigo-700 transition-colors"
                >
                  Открыть SQL Editor ↗
                </a>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Collapsible Advanced Diagnostics & Migration */}
      <div className="border-t border-gray-100 dark:border-gray-800">
        <button
          type="button"
          onClick={() => setShowAdvanced((prev) => !prev)}
          className="w-full px-5 py-3 flex items-center justify-between text-xs font-medium text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200 hover:bg-gray-50/70 dark:hover:bg-gray-800/40 transition-colors"
        >
          <span>Диагностика переменных, SQL-схема и перенос данных</span>
          <svg
            className={`w-4 h-4 transition-transform duration-150 ${showAdvanced ? 'rotate-180' : ''}`}
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
          </svg>
        </button>

        {showAdvanced && (
          <div className="px-5 pb-5 pt-2 space-y-4 border-t border-gray-100 dark:border-gray-800 bg-gray-50/40 dark:bg-gray-950/30">
            {/* Compact Env Matrix */}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-gray-200 dark:border-gray-800 text-gray-500 dark:text-gray-400">
                    <th className="py-2 pr-3 font-medium">Переменная</th>
                    <th className="py-2 px-3 font-medium">Источник</th>
                    <th className="py-2 px-3 font-medium">Статус</th>
                    <th className="py-2 pl-3 text-right font-medium">Имя</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-gray-800/80">
                  {envStatuses.map((item) => (
                    <tr key={item.name}>
                      <td className="py-2 pr-3 font-mono text-[11px] text-gray-900 dark:text-gray-100">
                        {item.name}
                      </td>
                      <td className="py-2 px-3 text-gray-500 dark:text-gray-400">{item.scope}</td>
                      <td className="py-2 px-3 font-mono text-[11px] tabular-nums">
                        <span
                          className={
                            item.isSet
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-gray-400 dark:text-gray-500'
                          }
                        >
                          {item.isSet
                            ? item.masked
                            : item.optionalViaVercel
                            ? 'Не требуется (через Vercel)'
                            : 'Не задано'}
                        </span>
                      </td>
                      <td className="py-2 pl-3 text-right">
                        {item.scope !== 'Браузер' && (
                          <button
                            type="button"
                            onClick={() => handleCopyVarName(item.name)}
                            className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
                          >
                            {copiedVar === item.name ? 'Скопировано' : 'Копировать'}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Maintenance Actions */}
            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-gray-200/70 dark:border-gray-800">
              <button
                type="button"
                onClick={handleCopySql}
                disabled={isCopyingSql}
                className="px-3 py-1.5 rounded-lg text-xs font-medium border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
              >
                {isCopyingSql ? 'Копирование...' : 'Скопировать SQL-схему'}
              </button>

              <a
                href={supabaseSqlUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-1.5 rounded-lg text-xs font-medium border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
              >
                SQL Editor ↗
              </a>

              <a
                href="/schema.sql"
                download="schema.sql"
                className="px-3 py-1.5 rounded-lg text-xs font-medium border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
              >
                Скачать schema.sql
              </a>

              {!hasVercelPostgres && (
                <button
                  type="button"
                  onClick={handleImportLocalClients}
                  disabled={isImporting}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium border border-emerald-300 dark:border-emerald-800 bg-white dark:bg-gray-900 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 transition-colors disabled:opacity-50"
                >
                  {isImporting ? 'Перенос...' : 'Перенести локальных клиентов в Supabase'}
                </button>
              )}

              {hasVercelPostgres && (
                <button
                  type="button"
                  onClick={() => setShowManualFormInVercel((prev) => !prev)}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200 ml-auto"
                >
                  {showManualFormInVercel ? 'Скрыть поля Data API' : 'Ввести ключи Data API вручную'}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
      {/* Side-by-side Duplicate Comparison & Smart Merge Modal */}
      {activeMergeGroupIndex !== null &&
        duplicateReport &&
        duplicateReport.groups[activeMergeGroupIndex] && (
          <DuplicateMergeModal
            group={duplicateReport.groups[activeMergeGroupIndex]}
            groupIndex={activeMergeGroupIndex}
            totalGroups={duplicateReport.groups.length}
            isSubmitting={isResolvingGroup}
            onClose={() => setActiveMergeGroupIndex(null)}
            onSkip={
              duplicateReport.groups.length > 1
                ? () =>
                    setActiveMergeGroupIndex((prev) =>
                      prev === null ? null : (prev + 1) % duplicateReport.groups.length
                    )
                : undefined
            }
            onResolve={handleResolveDuplicateGroup}
          />
        )}
    </section>
  );
};
