/**
 * Network Sync Manager for TireCRM.
 * Handles online/offline detection, Vercel–Supabase auto-discovery,
 * background sync queue processing, and automatic retries for pending mutations.
 */
import { offlineStorage, SyncAction } from './offlineStorage';
import {
  fetchServerPublicConfig,
  getServerHasPostgres,
  isSupabaseConfigured,
  setServerHasPostgres,
  supabaseService,
} from './supabaseClient';
import { auth, authFetch, isAuthorizedOwner } from './firebaseAuth';

export type DatabaseSyncMode = 'postgres' | 'supabase' | 'offline';

export interface SyncStatus {
  isOnline: boolean;
  isSyncing: boolean;
  pendingCount: number;
  lastSyncTime: number | null;
  lastError: string | null;
  failedActions: SyncAction[];
  dbMode: DatabaseSyncMode;
}

type SyncListener = (status: SyncStatus) => void;

class SyncManager {
  private isOnline: boolean = typeof navigator !== 'undefined' ? navigator.onLine : true;
  private isSyncing: boolean = false;
  private lastSyncTime: number | null = null;
  private lastError: string | null = null;
  private listeners: Set<SyncListener> = new Set();
  private configBootstrapped: boolean = false;
  private bootstrapPromise: Promise<void> | null = null;

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => this.handleOnline());
      window.addEventListener('offline', () => this.handleOffline());

      // Periodic queue check every 20 seconds (only when signed in as owner)
      setInterval(() => {
        if (this.isOnline && !this.isSyncing && isAuthorizedOwner(auth.currentUser)) {
          this.checkAndProcessQueue();
        }
      }, 20000);

      // Immediate bootstrap + queue flush on boot only if already authenticated
      setTimeout(() => {
        if (isAuthorizedOwner(auth.currentUser)) {
          this.ensureServerConfig().then(() => this.checkAndProcessQueue());
        }
      }, 600);
    }
  }

  public async ensureServerConfig(): Promise<void> {
    if (!isAuthorizedOwner(auth.currentUser)) return;
    if (this.configBootstrapped) return;
    if (!this.bootstrapPromise) {
      this.bootstrapPromise = fetchServerPublicConfig()
        .then(() => {
          this.configBootstrapped = true;
          this.notifyListeners();
        })
        .catch(() => {
          this.configBootstrapped = true;
        })
        .finally(() => {
          this.bootstrapPromise = null;
        });
    }
    return this.bootstrapPromise;
  }

  public getDatabaseMode(): DatabaseSyncMode {
    if (getServerHasPostgres() === true) return 'postgres';
    if (isSupabaseConfigured()) return 'supabase';
    return 'offline';
  }

  public subscribe(listener: SyncListener): () => void {
    this.listeners.add(listener);
    this.getStatus().then(status => listener(status));
    return () => this.listeners.delete(listener);
  }

  private async notifyListeners() {
    const status = await this.getStatus();
    this.listeners.forEach(fn => fn(status));
  }

  public async getStatus(): Promise<SyncStatus> {
    const pending = await offlineStorage.getPendingActions();
    return {
      isOnline: this.isOnline,
      isSyncing: this.isSyncing,
      pendingCount: pending.length,
      lastSyncTime: this.lastSyncTime,
      lastError: this.lastError,
      failedActions: pending.filter(a => a.status === 'failed' || a.retryCount > 0),
      dbMode: this.getDatabaseMode(),
    };
  }

  private handleOnline() {
    this.isOnline = true;
    this.lastError = null;
    this.notifyListeners();
    this.ensureServerConfig().then(() => this.checkAndProcessQueue());
  }

  private handleOffline() {
    this.isOnline = false;
    this.notifyListeners();
  }

  public async notifyQueueChanged() {
    await this.notifyListeners();
    if (this.isOnline && !this.isSyncing) {
      this.checkAndProcessQueue();
    }
  }

  /**
   * Process all queued offline actions against PostgreSQL (/api/crm) and/or Supabase Direct.
   * Only removes an item from IndexedDB once a real remote database write succeeds.
   */
  public async checkAndProcessQueue(): Promise<{
    success: boolean;
    syncedCount: number;
    remainingCount: number;
  }> {
    if (this.isSyncing) {
      const pending = await offlineStorage.getPendingActions();
      return { success: false, syncedCount: 0, remainingCount: pending.length };
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      const pending = await offlineStorage.getPendingActions();
      return { success: false, syncedCount: 0, remainingCount: pending.length };
    }

    if (!isAuthorizedOwner(auth.currentUser)) {
      const pending = await offlineStorage.getPendingActions();
      return { success: false, syncedCount: 0, remainingCount: pending.length };
    }

    await this.ensureServerConfig();

    const queue = await offlineStorage.getPendingActions();
    if (queue.length === 0) {
      await this.notifyListeners();
      return { success: true, syncedCount: 0, remainingCount: 0 };
    }

    this.isSyncing = true;
    await this.notifyListeners();

    let syncedCount = 0;
    const userJson = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('user') : null;
    const user = userJson ? JSON.parse(userJson) : { username: 'Admin' };

    try {
      for (const item of queue) {
        let wroteToPostgres = false;
        let wroteToSupabase = false;
        let lastItemError = '';

        // 1. Try server PostgreSQL API (/api/crm) if Vercel Postgres / Supabase Postgres is available
        if (getServerHasPostgres() !== false) {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 10000);
          try {
            const response = await authFetch('/api/crm', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                action: item.action,
                ...item.payload,
                user: user.username,
                _syncQueueId: item.id,
              }),
              signal: controller.signal,
            });
            clearTimeout(timeoutId);

            const contentType = response.headers.get('content-type') || '';
            if (response.status === 401 || response.status === 403) {
              lastItemError = 'Требуется авторизация через Google';
            } else if (response.ok && contentType.includes('application/json')) {
              const result = await response.json();
              if (result.status === 'success') {
                wroteToPostgres = true;
                setServerHasPostgres(true);
              } else if (
                result.code === 'NO_DATABASE_URL' ||
                (result.message &&
                  (result.message.includes('POSTGRES_URL') ||
                    result.message.includes('Configuration Error')))
              ) {
                setServerHasPostgres(false);
                lastItemError = 'POSTGRES_URL не задан в текущей среде';
              } else {
                lastItemError = result.message || 'Ошибка PostgreSQL';
              }
            } else {
              const errorText = await response.text().catch(() => '');
              if (errorText.includes('POSTGRES_URL') || errorText.includes('Configuration Error')) {
                setServerHasPostgres(false);
              }
              lastItemError = `Сервер вернул ${response.status}`;
            }
          } catch (pgErr: any) {
            clearTimeout(timeoutId);
            lastItemError = pgErr?.message || 'Сервер /api/crm недоступен';
          }
        }

        // 2. Write directly to Supabase if configured (either as primary when POSTGRES_URL is absent,
        //    or as mirror if Postgres didn't complete the write)
        if (!wroteToPostgres && isSupabaseConfigured()) {
          const supaRes = await supabaseService.applyActionToSupabase(item.action, item.payload);
          if (supaRes.ok) {
            wroteToSupabase = true;
          } else if (supaRes.error) {
            lastItemError = supaRes.error;
          }
        }

        // 3. Only dequeue if a real remote DB write succeeded
        if (wroteToPostgres || wroteToSupabase) {
          await offlineStorage.removeAction(item.id);
          syncedCount++;
          this.lastSyncTime = Date.now();
          this.lastError = null;
        } else {
          const msg =
            lastItemError ||
            'База данных не подключена: добавьте ключи Supabase в Настройках или выполните Redeploy на Vercel.';
          await offlineStorage.markActionFailed(item.id, msg);
          this.lastError = msg;
          // Stop sequential processing so actions stay in chronological order
          break;
        }
      }
    } finally {
      this.isSyncing = false;
      const remaining = await offlineStorage.getPendingActions();
      await this.notifyListeners();
      return {
        success: remaining.length === 0,
        syncedCount,
        remainingCount: remaining.length,
      };
    }
  }

  /**
   * Manual retry trigger (re-checks Vercel/Supabase env config first!)
   */
  public async retrySync(): Promise<{
    success: boolean;
    syncedCount: number;
    remainingCount: number;
  }> {
    this.configBootstrapped = false;
    await this.ensureServerConfig();
    return this.checkAndProcessQueue();
  }
}

export const syncManager = new SyncManager();
