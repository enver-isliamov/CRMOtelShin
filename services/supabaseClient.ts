/**
 * Supabase Direct Client Provider (Passwordless Mode).
 * Connects directly to Supabase via Project URL and Anon/Service-Role API Key.
 * No Postgres password or connection strings required!
 */
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { Client, StorageOrder, Master, MessageTemplate, parseCurrency, parseDuration } from '../types';
import { LocalCRMStorage } from './api';
import { offlineStorage } from './offlineStorage';
import { photoStorage } from '../utils/photoStorage';
import { auth, authFetch, isAuthorizedOwner } from './firebaseAuth';

export interface SupabaseConfig {
  url: string;
  key: string;
}

let cachedClient: SupabaseClient | null = null;
let currentConfigHash: string = '';
let cachedServerHasPostgres: boolean | null = null;

export function getServerHasPostgres(): boolean | null {
  return cachedServerHasPostgres;
}

export function setServerHasPostgres(val: boolean): void {
  cachedServerHasPostgres = val;
}

export function saveSupabaseConfig(url: string, key: string) {
  try {
    const cleanUrl = (url || '').trim();
    const cleanKey = (key || '').trim();
    if (!cleanUrl || !cleanKey) return;

    // 1. Save in dedicated localStorage keys
    localStorage.setItem('supabase_direct_url', cleanUrl);
    localStorage.setItem('supabase_direct_key', cleanKey);

    // 2. Also keep crm_settings in sync
    const raw = localStorage.getItem('crm_settings');
    const parsed = raw ? JSON.parse(raw) : {};
    parsed.supabaseUrl = cleanUrl;
    parsed.supabaseKey = cleanKey;
    localStorage.setItem('crm_settings', JSON.stringify(parsed));
  } catch (e) {
    console.warn('[Supabase] Failed to persist config to localStorage:', e);
  }
}

export async function fetchServerPublicConfig(): Promise<{
  supabaseUrl?: string;
  supabaseKey?: string;
  hasPostgres?: boolean;
  hasPostgresUrl?: boolean;
}> {
  try {
    if (!isAuthorizedOwner(auth.currentUser)) {
      return {};
    }
    const res = await authFetch('/api/crm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'get_public_config' }),
    });
    if (res.ok) {
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) return {};
      const data = await res.json();
      if (data.status === 'success') {
        const hasPg = Boolean(data.hasPostgres || data.hasPostgresUrl);
        cachedServerHasPostgres = hasPg;
        if (data.supabaseUrl && data.supabaseKey) {
          saveSupabaseConfig(data.supabaseUrl, data.supabaseKey);
        }
        return {
          ...data,
          hasPostgres: hasPg,
          hasPostgresUrl: hasPg,
        };
      }
    }
  } catch {}
  return {};
}

export function getSupabaseConfig(): SupabaseConfig {
  let url = '';
  let key = '';

  // 1. Try dedicated localStorage keys first
  try {
    const directUrl = localStorage.getItem('supabase_direct_url');
    const directKey = localStorage.getItem('supabase_direct_key');
    if (directUrl) url = directUrl.trim();
    if (directKey) key = directKey.trim();
  } catch {}

  // 2. Try crm_settings
  if (!url || !key) {
    try {
      const raw = localStorage.getItem('crm_settings');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed.supabaseUrl && !url) url = parsed.supabaseUrl.trim();
        if (parsed.supabaseKey && !key) key = parsed.supabaseKey.trim();
      }
    } catch {}
  }

  // 3. Fallback to Vite env variables (literal import.meta.env.* required for Vite static replacement)
  const viteSupabaseUrl = String(import.meta.env.VITE_SUPABASE_URL || '').trim();
  const viteSupabaseKey = String(
    import.meta.env.VITE_SUPABASE_ANON_KEY || import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || ''
  ).trim();
  if (!url && viteSupabaseUrl) {
    url = viteSupabaseUrl;
  }
  if (!key && viteSupabaseKey) {
    key = viteSupabaseKey;
  }

  return { url, key };
}

export function isSupabaseConfigured(): boolean {
  const { url, key } = getSupabaseConfig();
  return Boolean(url && key && url.startsWith('http') && key.length > 10);
}

export function getSupabaseClient(overrideUrl?: string, overrideKey?: string): SupabaseClient | null {
  const { url, key } = overrideUrl && overrideKey 
    ? { url: overrideUrl.trim(), key: overrideKey.trim() } 
    : getSupabaseConfig();

  if (!url || !key) return null;

  const hash = `${url}_${key}`;
  if (cachedClient && currentConfigHash === hash) {
    return cachedClient;
  }

  try {
    cachedClient = createClient(url, key, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
    currentConfigHash = hash;
    return cachedClient;
  } catch (e) {
    console.warn('[Supabase] Failed to initialize client:', e);
    return null;
  }
}

/**
 * Health check & diagnostic test for Supabase connection
 */
export async function testSupabaseConnection(overrideUrl?: string, overrideKey?: string): Promise<{
  success: boolean;
  message: string;
  clientsCount?: number;
  tablesFound?: boolean;
}> {
  const client = getSupabaseClient(overrideUrl, overrideKey);
  if (!client) {
    return {
      success: false,
      message: 'Не указан Project URL или API Key. Заполните оба поля.',
    };
  }

  try {
    // 1. Check if 'clients' table exists and query it
    const { count, error } = await client
      .from('clients')
      .select('*', { count: 'exact', head: true });

    if (error) {
      if (error.code === '42P01' || error.message.includes('relation "clients" does not exist') || error.message.includes('not found')) {
        return {
          success: false,
          tablesFound: false,
          message: 'Подключение к Supabase успешно, но таблицы еще не созданы! Скопируйте SQL-схему и запустите её в SQL Editor.',
        };
      }
      if (error.code === '42501' || error.message.toLowerCase().includes('row-level security')) {
        return {
          success: false,
          tablesFound: true,
          message: 'Таблицы существуют, но в Supabase включена защита RLS — прямой доступ из браузера по публичному ключу запрещён. Используйте подключение через сервер Vercel (POSTGRES_URL).',
        };
      }
      return {
        success: false,
        message: `Ошибка Supabase: ${error.message} (код: ${error.code || error.hint || 'UNKNOWN'})`,
      };
    }

    // Auto-save configuration on successful connection
    if (overrideUrl && overrideKey) {
      saveSupabaseConfig(overrideUrl, overrideKey);
    }

    return {
      success: true,
      tablesFound: true,
      clientsCount: count || 0,
      message: `Подключение успешно! Связь с облаком Supabase активна (найдено клиентов: ${count || 0}).`,
    };
  } catch (err: any) {
    return {
      success: false,
      message: `Сетевая ошибка при запросе к Supabase: ${err?.message || err}`,
    };
  }
}

/**
 * Helper: map a raw row from Supabase 'clients' table to CRM Client type
 */
function mapRowToClient(row: any): Client {
  const extra = row.data && typeof row.data === 'object' ? row.data : {};
  const photoUrls = Array.isArray(row.photo_urls)
    ? row.photo_urls
    : typeof row.photo_urls === 'string' && row.photo_urls.trim().length > 0
    ? row.photo_urls.split(',')
    : Array.isArray(extra.photoUrls)
    ? extra.photoUrls
    : [];

  return {
    ...extra,
    id: String(row.id),
    'Имя клиента': row.name || extra['Имя клиента'] || 'Без имени',
    'Телефон': row.phone || extra['Телефон'] || '',
    'Chat ID': row.chat_id || extra['Chat ID'] || '',
    'Номер Авто': row.car_number || extra['Номер Авто'] || '',
    'Договор': row.contract || extra['Договор'] || '',
    'Статус сделки': row.status || extra['Статус сделки'] || 'На складе',
    'Адрес клиента': row.address || extra['Адрес клиента'] || '',
    'Источник трафика': row.traffic_source || extra['Источник трафика'] || '',
    'Дата добавления': row.created_at ? String(row.created_at).split('T')[0] : extra['Дата добавления'] || new Date().toISOString().split('T')[0],
    photoUrls,
    is_archived: Boolean(row.is_archived),
  };
}

/**
 * Helper: format CRM client to Supabase row format
 */
function mapClientToRow(c: Partial<Client>) {
  return {
    id: String(c.id),
    name: c['Имя клиента'] || '',
    phone: c['Телефон'] || '',
    chat_id: c['Chat ID'] || '',
    car_number: c['Номер Авто'] || '',
    contract: c['Договор'] || '',
    status: c['Статус сделки'] || 'На складе',
    address: c['Адрес клиента'] || '',
    traffic_source: c['Источник трафика'] || '',
    notes: c.metadata || '',
    is_archived: Boolean(c.is_archived),
    data: { ...c }, // Store complete CRM object in JSONB so no data is ever lost
    updated_at: new Date().toISOString(),
  };
}

/**
 * Helper: format storage order row
 */
function mapClientToOrderRow(c: Partial<Client>) {
  if (!c['Договор'] && !c.id) return null;
  return {
    id: `ord_${c['Договор'] || c.id}`,
    client_id: String(c.id),
    contract: c['Договор'] || `DOG-${c.id}`,
    qr_code: c['Заказ - QR'] || '',
    start_date: c['Начало'] || null,
    duration_months: Number(c['Срок']) || 6,
    reminder_date: c['Напомнить'] || null,
    expiry_date: c['Окончание'] || null,
    warehouse: c['Склад хранения'] || 'Основной',
    cell: c['Ячейка'] || '',
    price_per_month: parseCurrency(c['Цена за месяц']),
    total_price: parseCurrency(c['Общая сумма']),
    debt: parseCurrency(c['Долг']),
    status: c['Статус сделки'] || 'На складе',
    service_pickup: Boolean(c['Услуга: Вывоз']),
    service_wash: Boolean(c['Услуга: Мойка']),
    service_pack: Boolean(c['Услуга: Упаковка']),
    is_archived: Boolean(c.is_archived),
    photo_urls: Array.isArray(c.photoUrls) ? c.photoUrls : [],
    metadata: {
      brandModel: c['Бренд_Модель'] || '',
      tireSize: c['Размер шин'] || '',
      season: c['Сезон'] || 'Лето',
      tireCount: Number(c['Кол-во шин']) || 4,
      hasRims: c['Наличие дисков'] || 'Нет',
      dotCode: c['DOT-код'] || '',
    },
    updated_at: new Date().toISOString(),
  };
}

export const supabaseService = {
  /**
   * Fetch all clients and archive directly from Supabase
   */
  async fetchClients(): Promise<{ clients: Client[]; archive: Client[] } | null> {
    const client = getSupabaseClient();
    if (!client) return null;

    try {
      const { data, error } = await client
        .from('clients')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) throw error;
      if (!data) return { clients: [], archive: [] };

      const active: Client[] = [];
      const archive: Client[] = [];

      data.forEach((row) => {
        const item = mapRowToClient(row);
        if (item.is_archived || row.is_archived) {
          archive.push(item);
        } else {
          active.push(item);
        }
      });

      return { clients: active, archive };
    } catch (e) {
      console.warn('[Supabase] fetchClients failed:', e);
      return null;
    }
  },

  /**
   * Upsert a client and its active order to Supabase
   */
  async upsertClient(c: Partial<Client>): Promise<boolean> {
    const client = getSupabaseClient();
    if (!client || !c.id) return false;

    try {
      const clientRow = mapClientToRow(c);
      const { error: clientErr } = await client
        .from('clients')
        .upsert(clientRow, { onConflict: 'id' });

      if (clientErr) throw clientErr;

      // Also upsert order
      const orderRow = mapClientToOrderRow(c);
      if (orderRow) {
        try {
          await client
            .from('storage_orders')
            .upsert(orderRow, { onConflict: 'id' });
        } catch (e) {
          console.warn('[Supabase] Order upsert warning:', e);
        }
      }

      return true;
    } catch (e) {
      console.warn('[Supabase] upsertClient error:', e);
      return false;
    }
  },

  /**
   * Archive a client directly in Supabase
   */
  async archiveClient(clientId: string): Promise<boolean> {
    const client = getSupabaseClient();
    if (!client || !clientId) return false;

    try {
      const { error } = await client
        .from('clients')
        .update({ is_archived: true, updated_at: new Date().toISOString() })
        .eq('id', clientId);
      if (error) throw error;

      try {
        await client
          .from('storage_orders')
          .update({ is_archived: true, updated_at: new Date().toISOString() })
          .eq('client_id', clientId);
      } catch {}

      return true;
    } catch (e) {
      console.warn('[Supabase] archiveClient error:', e);
      return false;
    }
  },

  /**
   * Delete a client and their orders from Supabase
   */
  async deleteClient(clientId: string): Promise<boolean> {
    const client = getSupabaseClient();
    if (!client || !clientId) return false;

    try {
      // First delete associated orders
      await client.from('storage_orders').delete().eq('client_id', clientId);
      // Then delete client
      const { error } = await client.from('clients').delete().eq('id', clientId);
      if (error) throw error;
      return true;
    } catch (e) {
      console.warn('[Supabase] deleteClient error:', e);
      return false;
    }
  },

  /**
   * Bulk delete multiple clients in Supabase
   */
  async bulkDeleteClients(clientIds: string[]): Promise<boolean> {
    const client = getSupabaseClient();
    if (!client || !Array.isArray(clientIds) || clientIds.length === 0) return false;

    try {
      await client.from('storage_orders').delete().in('client_id', clientIds);
      const { error } = await client.from('clients').delete().in('id', clientIds);
      if (error) throw error;
      return true;
    } catch (e) {
      console.warn('[Supabase] bulkDeleteClients error:', e);
      return false;
    }
  },

  /**
   * Applies any queued or live CRM mutation directly to Supabase.
   * Returns { ok, error } so callers know whether the remote write truly succeeded.
   */
  async applyActionToSupabase(
    action: string,
    payload: any = {}
  ): Promise<{ ok: boolean; error?: string }> {
    const client = getSupabaseClient();
    if (!client) {
      return { ok: false, error: 'Supabase не настроен (отсутствуют URL или API Key)' };
    }

    try {
      switch (action) {
        case 'add':
        case 'update':
        case 'edit': {
          const clientData = payload.client || payload.updatedClient;
          if (!clientData?.id) return { ok: false, error: 'Отсутствует ID клиента' };
          const ok = await this.upsertClient(clientData);
          return ok ? { ok: true } : { ok: false, error: 'Ошибка записи клиента в Supabase' };
        }

        case 'archive': {
          const cid = payload.clientId || payload.client?.id;
          if (!cid) return { ok: false, error: 'Отсутствует ID клиента для архивации' };
          // Also push latest local client state if available so fields aren't stale
          const localMatch = [...LocalCRMStorage.getClients(), ...LocalCRMStorage.getArchive()].find(
            c => c.id === cid
          );
          if (localMatch) {
            const ok = await this.upsertClient({ ...localMatch, is_archived: true });
            if (ok) return { ok: true };
          }
          const ok = await this.archiveClient(cid);
          return ok ? { ok: true } : { ok: false, error: 'Ошибка архивации клиента в Supabase' };
        }

        case 'payment':
        case 'record_payment': {
          const cid = payload.clientId || payload.client?.id;
          if (!cid) return { ok: false, error: 'Отсутствует ID клиента для оплаты' };
          const localMatch = [...LocalCRMStorage.getClients(), ...LocalCRMStorage.getArchive()].find(
            c => c.id === cid
          );
          if (localMatch) {
            const ok = await this.upsertClient(localMatch);
            return ok ? { ok: true } : { ok: false, error: 'Ошибка записи оплаты в Supabase' };
          }
          // Fallback: fetch from Supabase, decrement debt, upsert
          const { data: row, error: fetchErr } = await client
            .from('clients')
            .select('*')
            .eq('id', cid)
            .single();
          if (fetchErr || !row) {
            return { ok: false, error: fetchErr?.message || 'Клиент не найден в Supabase' };
          }
          const mapped = mapRowToClient(row);
          const nextDebt = Math.max(0, Number(mapped['Долг'] || 0) - Number(payload.amount || 0));
          const ok = await this.upsertClient({ ...mapped, 'Долг': nextDebt });
          return ok ? { ok: true } : { ok: false, error: 'Ошибка обновления долга в Supabase' };
        }

        case 'reorder':
        case 'seasonal_swap': {
          if (payload.oldClientId) {
            await this.archiveClient(payload.oldClientId);
          }
          const fresh = payload.client || payload.updatedClient;
          if (fresh?.id) {
            const ok = await this.upsertClient({ ...fresh, is_archived: false });
            return ok ? { ok: true } : { ok: false, error: 'Ошибка сохранения нового сезона в Supabase' };
          }
          return { ok: true };
        }

        case 'delete': {
          const cid = payload.clientId;
          if (!cid) return { ok: false, error: 'Отсутствует ID клиента для удаления' };
          const ok = await this.deleteClient(cid);
          return ok ? { ok: true } : { ok: false, error: 'Ошибка удаления клиента в Supabase' };
        }

        case 'bulkdelete':
        case 'bulk_delete': {
          const ids: string[] = Array.isArray(payload.clientIds) ? payload.clientIds : [];
          if (ids.length === 0) return { ok: true };
          const ok = await this.bulkDeleteClients(ids);
          return ok ? { ok: true } : { ok: false, error: 'Ошибка массового удаления в Supabase' };
        }

        case 'import': {
          const res = await this.importLocalData();
          return res.success ? { ok: true } : { ok: false, error: res.message };
        }

        default:
          return { ok: false, error: `Действие ${action} требует серверный API` };
      }
    } catch (e: any) {
      return { ok: false, error: e?.message || 'Ошибка Supabase' };
    }
  },

  /**
   * Bulk import all local CRM data into Supabase
   */
  async importLocalData(overrideUrl?: string, overrideKey?: string): Promise<{ success: boolean; count: number; message: string }> {
    if (overrideUrl && overrideKey) {
      saveSupabaseConfig(overrideUrl, overrideKey);
    }

    const client = getSupabaseClient(overrideUrl, overrideKey);
    if (!client) {
      return { success: false, count: 0, message: 'Supabase не настроен. Укажите Project URL и API Key в настройках.' };
    }

    let active = LocalCRMStorage.getClients();
    let archive = LocalCRMStorage.getArchive();

    // Fallback if local storage was somehow cleared
    if (!active || active.length === 0) {
      try {
        active = await offlineStorage.getCachedClients();
        archive = await offlineStorage.getCachedArchive();
      } catch {}
    }

    const all = [...active.map(c => ({ ...c, is_archived: false })), ...archive.map(c => ({ ...c, is_archived: true }))];

    if (all.length === 0) {
      return { success: true, count: 0, message: 'Локальная база пуста. Нечего переносить.' };
    }

    try {
      const rows = all.map(mapClientToRow);
      const orders = all
        .map(mapClientToOrderRow)
        .filter((o): o is NonNullable<ReturnType<typeof mapClientToOrderRow>> => Boolean(o));

      // Insert in chunks of 50
      const chunkSize = 50;
      for (let i = 0; i < rows.length; i += chunkSize) {
        const chunk = rows.slice(i, i + chunkSize);
        const { error } = await client.from('clients').upsert(chunk, { onConflict: 'id' });
        if (error) throw error;
      }

      for (let i = 0; i < orders.length; i += chunkSize) {
        const chunk = orders.slice(i, i + chunkSize);
        try {
          await client.from('storage_orders').upsert(chunk, { onConflict: 'id' });
        } catch {}
      }

      // Also ensure offline IndexedDB cache is hot
      await offlineStorage.cacheClients(active).catch(() => {});
      await offlineStorage.cacheArchive(archive).catch(() => {});

      return {
        success: true,
        count: all.length,
        message: `Успешно перенесено ${all.length} договоров (активных: ${active.length}, архивных: ${archive.length}) в облако Supabase!`,
      };
    } catch (err: any) {
      console.error('[Supabase] importLocalData failed:', err);
      const rawMsg = String(err?.message || err || '');
      const isRlsError = err?.code === '42501' || rawMsg.toLowerCase().includes('row-level security');
      return {
        success: false,
        count: 0,
        message: isRlsError
          ? 'В Supabase включена защита RLS для таблицы clients — браузер по публичному ключу (anon) не может писать напрямую. На Vercel перенос автоматически выполняется через защищённый сервер (POSTGRES_URL), ручные ключи не нужны.'
          : `Ошибка импорта в Supabase: ${rawMsg}. Проверьте, созданы ли таблицы clients и storage_orders через SQL Editor.`,
      };
    }
  },
};
