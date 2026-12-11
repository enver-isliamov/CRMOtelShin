import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  browserPopupRedirectResolver,
  signOut,
  onAuthStateChanged,
  User,
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDocFromServer,
  setDoc,
  serverTimestamp,
} from 'firebase/firestore';
const configModules = (
  typeof import.meta !== 'undefined' && typeof (import.meta as any).glob === 'function'
    ? (import.meta as any).glob('../firebase-applet-config.json', { eager: true })
    : {}
) as Record<string, { default?: Record<string, string> }>;

const fileConfig: Record<string, string> =
  Object.values(configModules)[0]?.default || {};

const cleanEnv = (v: unknown) => String(v || '').trim().replace(/^["']|["']$/g, '');

const firebaseEnv = {
  apiKey: cleanEnv(import.meta.env.VITE_FIREBASE_API_KEY),
  authDomain: cleanEnv(import.meta.env.VITE_FIREBASE_AUTH_DOMAIN),
  projectId: cleanEnv(import.meta.env.VITE_FIREBASE_PROJECT_ID),
  storageBucket: cleanEnv(import.meta.env.VITE_FIREBASE_STORAGE_BUCKET),
  messagingSenderId: cleanEnv(import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID),
  appId: cleanEnv(import.meta.env.VITE_FIREBASE_APP_ID),
  firestoreDatabaseId: cleanEnv(import.meta.env.VITE_FIREBASE_DATABASE_ID),
  allowedAdminEmails: cleanEnv(import.meta.env.VITE_ALLOWED_ADMIN_EMAILS),
};

const firebaseConfig = {
  apiKey: String(firebaseEnv.apiKey || fileConfig.apiKey || '').trim(),
  authDomain: String(firebaseEnv.authDomain || fileConfig.authDomain || '').trim(),
  projectId: String(firebaseEnv.projectId || fileConfig.projectId || '').trim(),
  storageBucket: String(firebaseEnv.storageBucket || fileConfig.storageBucket || '').trim(),
  messagingSenderId: String(firebaseEnv.messagingSenderId || fileConfig.messagingSenderId || '').trim(),
  appId: String(firebaseEnv.appId || fileConfig.appId || '').trim(),
  firestoreDatabaseId: String(firebaseEnv.firestoreDatabaseId || fileConfig.firestoreDatabaseId || '(default)').trim(),
};

const hasFirebaseConfig = Boolean(firebaseConfig.apiKey && firebaseConfig.projectId);
const app = hasFirebaseConfig ? initializeApp(firebaseConfig) : null;
export const auth: ReturnType<typeof getAuth> = app ? getAuth(app) : ({ currentUser: null } as any);
export const db: ReturnType<typeof getFirestore> | null = app
  ? getFirestore(app, firebaseConfig.firestoreDatabaseId)
  : null;

const DEFAULT_ALLOWED_EMAILS = ['enverphoto@gmail.com'];

export function getAllowedAdminEmails(): string[] {
  const extraRaw = firebaseEnv.allowedAdminEmails;
  const extra = extraRaw
    .split(',')
    .map(e => e.trim().toLowerCase())
    .filter(Boolean);
  return Array.from(new Set([...DEFAULT_ALLOWED_EMAILS, ...extra]));
}

export function isAuthorizedOwner(user: User | null): boolean {
  if (!user || !user.email || !user.emailVerified) return false;
  return getAllowedAdminEmails().includes(user.email.trim().toLowerCase());
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map(provider => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testFirestoreConnection(): Promise<void> {
  if (!db) return;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

export async function syncUserProfile(user: User): Promise<void> {
  if (!db || !user || !user.uid || !user.email || !user.emailVerified) return;
  const path = `users/${user.uid}`;
  try {
    const role = isAuthorizedOwner(user) ? 'admin' : 'viewer';
    await setDoc(
      doc(db, 'users', user.uid),
      {
        uid: user.uid,
        email: user.email,
        displayName: (user.displayName || '').slice(0, 120),
        photoURL: (user.photoURL || '').slice(0, 500),
        role,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (error) {
    // Profile sync is non-blocking for CRM operations; log structured info cleanly
    console.warn('[Auth] User profile sync warning:', path, error);
  }
}

export async function signInWithGoogle(): Promise<User> {
  if (!hasFirebaseConfig || !app) {
    throw new Error(
      'Не настроены переменные Firebase (VITE_FIREBASE_API_KEY, VITE_FIREBASE_PROJECT_ID). Добавьте их в Environment Variables на Vercel и выполните Redeploy.'
    );
  }
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    const cred = await signInWithPopup(auth, provider, browserPopupRedirectResolver);
    return cred.user;
  } catch (err: any) {
    const code = err?.code || '';
    const rawMsg = String(err?.message || '');
    if (code === 'auth/unauthorized-domain') {
      const host = typeof window !== 'undefined' ? window.location.hostname : 'crm.otelshin.ru';
      throw new Error(
        `Домен «${host}» ещё не добавлен в Firebase Authentication → Settings → Authorized domains. Добавьте его в консоли Firebase (проект ${firebaseConfig.projectId}) и повторите вход.`
      );
    }
    if (code === 'auth/popup-closed-by-user') {
      throw new Error('Окно входа Google было закрыто до завершения авторизации.');
    }
    if (code === 'auth/popup-blocked') {
      throw new Error('Браузер заблокировал всплывающее окно Google. Разрешите всплывающие окна для сайта.');
    }
    if (rawMsg.toLowerCase().includes('requested action is invalid') || code === 'auth/internal-error') {
      const host = typeof window !== 'undefined' ? window.location.hostname : 'crm.otelshin.ru';
      throw new Error(
        `Ошибка окна авторизации (${firebaseConfig.authDomain}): «The requested action is invalid». Проверьте 3 пункта: 1) В Firebase Authentication → Settings → Authorized domains добавлен «${host}»; 2) В Sign-in method включён провайдер Google; 3) Если в Google Cloud ограничивали API-ключ по сайтам (Referrers), добавьте туда «https://${firebaseConfig.authDomain}/*» и разрешите Identity Toolkit API.`
      );
    }
    throw new Error(rawMsg || 'Не удалось выполнить вход через Google.');
  }
}

export async function signOutUser(): Promise<void> {
  if (!app) return;
  await signOut(auth);
}

export function subscribeAuthState(callback: (user: User | null) => void) {
  if (!app) {
    callback(null);
    return () => {};
  }
  return onAuthStateChanged(auth, callback);
}

export async function getAuthToken(forceRefresh = false): Promise<string | null> {
  if (!app) return null;
  const current = auth.currentUser;
  if (!current) return null;
  try {
    return await current.getIdToken(forceRefresh);
  } catch {
    return null;
  }
}

export async function authFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const token = await getAuthToken();
  const headers = new Headers(init.headers || {});
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  return fetch(input, { ...init, headers });
}

export interface FirebaseEnvFieldDiagnostic {
  envName: string;
  label: string;
  isPresent: boolean;
  source: 'env' | 'json' | 'missing';
}

export interface FirebaseClientDiagnostics {
  hasFirebaseConfig: boolean;
  projectId: string;
  authDomain: string;
  firestoreDatabaseId: string;
  currentUserEmail: string | null;
  currentUserVerified: boolean;
  isAuthorizedOwner: boolean;
  fields: FirebaseEnvFieldDiagnostic[];
}

export function getFirebaseClientDiagnostics(): FirebaseClientDiagnostics {
  const fieldDefs: Array<{ key: keyof typeof firebaseConfig; envName: string; label: string }> = [
    { key: 'apiKey', envName: 'VITE_FIREBASE_API_KEY', label: 'API Key' },
    { key: 'authDomain', envName: 'VITE_FIREBASE_AUTH_DOMAIN', label: 'Auth Domain' },
    { key: 'projectId', envName: 'VITE_FIREBASE_PROJECT_ID', label: 'Project ID' },
    { key: 'storageBucket', envName: 'VITE_FIREBASE_STORAGE_BUCKET', label: 'Storage Bucket' },
    { key: 'messagingSenderId', envName: 'VITE_FIREBASE_MESSAGING_SENDER_ID', label: 'Messaging Sender ID' },
    { key: 'appId', envName: 'VITE_FIREBASE_APP_ID', label: 'App ID' },
    { key: 'firestoreDatabaseId', envName: 'VITE_FIREBASE_DATABASE_ID', label: 'Firestore Database ID' },
  ];

  const fields: FirebaseEnvFieldDiagnostic[] = fieldDefs.map(({ key, envName, label }) => {
    const fromEnv = Boolean(firebaseEnv[key]);
    const fromJson = Boolean(String(fileConfig[key] || '').trim());
    const source: 'env' | 'json' | 'missing' = fromEnv ? 'env' : fromJson ? 'json' : 'missing';
    return {
      envName,
      label,
      isPresent: fromEnv || fromJson,
      source,
    };
  });

  const user = auth?.currentUser || null;
  return {
    hasFirebaseConfig,
    projectId: firebaseConfig.projectId,
    authDomain: firebaseConfig.authDomain,
    firestoreDatabaseId: firebaseConfig.firestoreDatabaseId,
    currentUserEmail: user?.email || null,
    currentUserVerified: Boolean(user?.emailVerified),
    isAuthorizedOwner: isAuthorizedOwner(user),
    fields,
  };
}

export async function probeFirestoreLive(): Promise<{ ok: boolean; message: string }> {
  if (!db) {
    return { ok: false, message: 'Firestore клиент не инициализирован (проверьте VITE_FIREBASE_*).' };
  }
  const user = auth?.currentUser;
  if (!user) {
    return { ok: false, message: 'Нет активной сессии Google для проверки Firestore.' };
  }
  try {
    await getDocFromServer(doc(db, 'users', user.uid));
    return { ok: true, message: `Firestore отвечает (${firebaseConfig.firestoreDatabaseId}).` };
  } catch (err: any) {
    const msg = err?.message || String(err);
    return { ok: false, message: `Ошибка Firestore: ${msg}` };
  }
}
