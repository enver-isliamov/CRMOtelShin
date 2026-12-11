
export interface StorageOrder {
  id: string;
  contract: string;
  qrCode?: string;
  startDate: string;
  durationMonths: number;
  reminderDate?: string;
  expiryDate: string;
  warehouse: string;
  cell?: string;
  pricePerMonth: number;
  totalPrice: number;
  debt: number;
  status: string;
  servicePickup?: boolean;
  serviceWash?: boolean;
  servicePack?: boolean;
  isArchived: boolean;
  photoUrls?: string[];
  brandModel?: string;
  tireSize?: string;
  dotCode?: string;
  season?: 'Лето' | 'Зима';
  tireCount?: number;
  hasRims?: 'Да' | 'Нет';
  metadata?: string;
  clientId?: string;
  clientName?: string;
  phone?: string;
  carNumber?: string;
}

export interface Client {
  id: string;
  'Дата добавления'?: string;
  'Chat ID': string | number;
  'Telegram Username'?: string;
  'Имя клиента': string;
  'Телефон': string;
  'Номер Авто': string;
  'Заказ - QR': string;
  'Бренд_Модель'?: string;
  'DOT-код'?: string;
  'Размер шин'?: string;
  'Сезон'?: 'Лето' | 'Зима';
  'Цена за месяц': number;
  'Кол-во шин': number;
  'Наличие дисков': 'Да' | 'Нет';
  'Начало': string; // date
  'Срок': number; // months
  'Напомнить':string; // date
  'Окончание': string; // date
  'Склад хранения': string;
  'Ячейка': string;
  'Общая сумма': number;
  'Долг': number;
  'Договор': string;
  'Адрес клиента': string;
  'Статус сделки': string;
  'Источник трафика': string;
  'Услуга: Вывоз'?: boolean;
  'Услуга: Мойка'?: boolean;
  'Услуга: Упаковка'?: boolean;
  photoUrls?: string[];
  metadata?: string; // New field for JSON data
  is_archived?: boolean;

  // Client-Centric Order Relations
  orders?: StorageOrder[];
  ordersCount?: number;
  hasActiveStorage?: boolean;
  totalSpent?: number;
  activeOrder?: StorageOrder;
  latestOrder?: StorageOrder;

  [key:string]: any;
}

export type ServiceCategory = 'detailing' | 'logistics';
export type WashDiameterTier = 'R13-R16' | 'R17-R19' | 'R20+';
export type AdditionalServiceId =
  | 'wash_complex'
  | 'bags'
  | 'pickup'
  | 'tread_photo'
  | 'partner_booking'
  | 'delivery_tire_shop';

export interface OrderServiceItem {
  id: string;
  serviceId: AdditionalServiceId;
  title: string;
  category: ServiceCategory;
  tier?: WashDiameterTier;
  price: number;
  defaultPrice: number;
  isFree: boolean;
  isPaid?: boolean;
  addedAt?: string;
  note?: string;
  isCustomPrice?: boolean;
}

export type OverdueChargeStatus = 'unpaid' | 'paid' | 'waived';

export interface OverdueChargeItem {
  id: string;
  monthIndex: number;
  periodStart: string; // YYYY-MM-DD
  periodEnd: string;   // YYYY-MM-DD
  baseAmount: number;
  amount: number;
  status: OverdueChargeStatus;
  paidAt?: string;
  waivedAt?: string;
  note?: string;
}

export interface TireGroup {
  id: string;
  brand: string;
  model: string;
  width: string;
  profile: string;
  diameter: string;
  count: number;
  season: 'Лето' | 'Зима';
  hasRims: 'Да' | 'Нет';
  pricePerMonth: number;
  dot: string; 
}

// Price mapping by diameter (R)
export const PRICE_BY_DIAMETER: Record<string, number> = {
    '12': 500,
    '13': 500,
    '14': 500,
    '15': 500,
    '16': 600,
    '17': 600,
    '18': 600,
    '19': 600,
    '20': 700,
    '21': 700,
    '22': 800,
    '22,5': 800,
    '23': 800,
    '24': 800
};

export const DEFAULT_PRICE = 500;

export interface Settings {
  adminIds: string;
  managerIds: string;
  googleSheetId: string;
  sheetName: string;
  apiMode: 'GAS' | 'VERCEL'; // Backend switcher
  cronTime?: string; // Notification time
  supabaseUrl?: string; // Supabase Project URL (e.g. https://xyz.supabase.co)
  supabaseKey?: string; // Supabase Anon/Service-Role API Key (no DB password needed)
}

export interface MessageTemplate {
 'Название шаблона': string;
 'Содержимое (HTML)': string;
}

export interface Master {
  id: string;
  'Имя': string;
  'chatId (Telegram)': string;
  'Услуга'?: string;
  'Телефон'?: string;
  'Адрес'?: string;
}

export enum UserRole {
  Admin = 'Admin',
  Manager = 'Manager'
}

export interface User {
  username: string;
  role: UserRole;
}

export interface ClientEvent {
    id: string;
    clientId: string;
    timestamp: string; // ISO 8601 string
    user: string;
    action: string;
    details: string | null;
}

export interface ChatMessage {
  id: number;
  client_id: string;
  chat_id: string;
  direction: 'inbound' | 'outbound';
  type: 'text' | 'image' | 'file';
  content: string;
  status: 'sent' | 'delivered' | 'read' | 'failed';
  external_id?: string;
  created_at: string;
}

export interface AppLog {
    timestamp: string;
    level: 'ERROR' | 'INFO';
    user: string;
    action: string;
    message: string;
    details: string;
}

export interface SavedView {
    id: string;
    name: string;
    filters: {
        status: string;
        warehouse: string;
        debt: boolean;
    };
    sortConfig: {
        key: string;
        direction: 'ascending' | 'descending';
    } | null;
}

export const parseCurrency = (value: any): number => {
  if (typeof value === 'number') return value;
  if (typeof value !== 'string') return 0;
  
  // If the value is an ISO date string (e.g., from Google Sheets date formatting),
  // or a Russian date string (DD.MM.YYYY), it means a date was accidentally entered.
  if (/^\d{4}-\d{2}-\d{2}T/.test(value) || /^\d{2}\.\d{2}\.\d{4}/.test(value)) {
      return 0;
  }

  // Remove everything except digits, comma, dot, and minus sign
  let cleanedString = value.replace(/[^0-9,.-]/g, '');
  
  const lastComma = cleanedString.lastIndexOf(',');
  const lastDot = cleanedString.lastIndexOf('.');
  const lastSeparatorIndex = Math.max(lastComma, lastDot);
  
  if (lastSeparatorIndex !== -1) {
      const before = cleanedString.substring(0, lastSeparatorIndex).replace(/[,.]/g, '');
      const after = cleanedString.substring(lastSeparatorIndex + 1);
      
      // If the part after the last separator has exactly 3 digits, it's likely a thousands separator.
      // e.g. "1.500" -> 1500. "1,500" -> 1500.
      if (after.length === 3) {
          cleanedString = before + after;
      } else {
          cleanedString = before + '.' + after;
      }
  }
  
  const number = parseFloat(cleanedString);
  return isNaN(number) ? 0 : number;
};

export const parseDuration = (value: any): number => {
    if (typeof value === 'number') return value;
    if (typeof value !== 'string') return 0;
    
    if (/^\d{4}-\d{2}-\d{2}T/.test(value) || /^\d{2}\.\d{2}\.\d{4}/.test(value)) {
        return 0;
    }

    let cleanedString = value.replace(/[^0-9,.-]/g, '');
    
    const lastComma = cleanedString.lastIndexOf(',');
    const lastDot = cleanedString.lastIndexOf('.');
    const lastSeparatorIndex = Math.max(lastComma, lastDot);
    
    if (lastSeparatorIndex !== -1) {
        const before = cleanedString.substring(0, lastSeparatorIndex).replace(/[,.]/g, '');
        const after = cleanedString.substring(lastSeparatorIndex + 1);
        
        if (after.length === 3) {
            cleanedString = before + after;
        } else {
            cleanedString = before + '.' + after;
        }
    }
    
    const number = parseFloat(cleanedString);
    return isNaN(number) ? 0 : number;
}


export const parseDate = (dateString: string | undefined | null): Date | null => {
  if (!dateString || typeof dateString !== 'string') return null;

  // Priority 1: ISO 8601 format (e.g., "2024-05-21T10:00:00.000Z")
  if (/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(dateString)) {
      const d = new Date(dateString);
      if (!isNaN(d.getTime())) return d;
  }

  // Priority 2: Russian format DD.MM.YYYY
  const ruParts = dateString.match(/^(\d{2})\.(\d{2})\.(\d{4})/);
  if (ruParts) {
      const d = new Date(Date.UTC(parseInt(ruParts[3], 10), parseInt(ruParts[2], 10) - 1, parseInt(ruParts[1], 10)));
      if (!isNaN(d.getTime())) return d;
  }

  // Priority 3: YYYY-MM-DD format (without time)
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateString)) {
      const parts = dateString.split('-').map(p => parseInt(p, 10));
      const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
      if (!isNaN(d.getTime())) return d;
  }
  
  // Fallback for any other format that JS `new Date()` can understand.
  const genericDate = new Date(dateString);
  if (!isNaN(genericDate.getTime())) {
      return genericDate;
  }

  return null;
};

export const formatDateForDisplay = (dateString: string | undefined | null): string => {
  if (!dateString) return '-';
  
  // Attempt to parse the date string. This is robust and handles full ISO strings (like ...T...Z), YYYY-MM-DD etc.
  const date = new Date(dateString);
  
  // Check if the parsed date is valid
  if (!isNaN(date.getTime())) {
    // If it's a valid date, format it to DD.MM.YYYY
    const day = String(date.getUTCDate()).padStart(2, '0');
    const month = String(date.getUTCMonth() + 1).padStart(2, '0');
    const year = date.getUTCFullYear();
    return `${day}.${month}.${year}`;
  }

  // If new Date() failed, it might be in DD.MM.YYYY format which JS sometimes misinterprets.
  // Check for this format specifically.
  const ruMatch = dateString.match(/^(\d{2})\.(\d{2})\.(\d{4})/);
  if (ruMatch) {
    return ruMatch[0]; // It's already in the correct format, return as is.
  }

  // Fallback: return the original string if all parsing fails.
  return dateString;
};

export interface StorageExpiryStatus {
  daysLeft: number;
  isUrgent: boolean;     // <= 7 days left (including today and expired)
  isExpired: boolean;    // < 0 days left
  isToday: boolean;      // 0 days left
  isTomorrow: boolean;   // 1 day left
  statusText: string;    // e.g. "Истекает через 3 дня", "Срок истёк 2 дня назад", "Истекает сегодня!"
  shortText: string;     // e.g. "3 дн.", "Сегодня!", "Истёк 2 дн."
  severity: 'danger' | 'warning' | 'normal';
}

function pluralizeDays(n: number): string {
  const abs = Math.abs(n) % 100;
  const last = abs % 10;
  if (abs > 10 && abs < 20) return 'дней';
  if (last > 1 && last < 5) return 'дня';
  if (last === 1) return 'день';
  return 'дней';
}

/**
 * Checks tire storage expiration date against current date.
 * Highlights clients expiring in less than 7 days (or already overdue).
 */
export const checkStorageExpiry = (endDateString?: string | null): StorageExpiryStatus | null => {
  if (!endDateString) return null;
  const endDate = parseDate(endDateString);
  if (!endDate) return null;

  const now = new Date();
  // Midnight comparison in local time
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const endMidnight = new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate()).getTime();
  
  const diffMs = endMidnight - todayMidnight;
  const daysLeft = Math.round(diffMs / (1000 * 60 * 60 * 24));

  const isExpired = daysLeft < 0;
  const isToday = daysLeft === 0;
  const isTomorrow = daysLeft === 1;
  const isUrgent = daysLeft <= 7; // Less than or equal to 7 days, or overdue

  let statusText = '';
  let shortText = '';
  let severity: 'danger' | 'warning' | 'normal' = 'normal';

  if (isExpired) {
    const abs = Math.abs(daysLeft);
    statusText = `Срок истёк ${abs} ${pluralizeDays(abs)} назад`;
    shortText = `Истёк ${abs} дн.`;
    severity = 'danger';
  } else if (isToday) {
    statusText = 'Срок хранения истекает сегодня!';
    shortText = 'Сегодня!';
    severity = 'danger';
  } else if (isTomorrow) {
    statusText = 'Срок хранения истекает завтра!';
    shortText = 'Завтра';
    severity = 'danger';
  } else if (daysLeft <= 7) {
    statusText = `Истекает через ${daysLeft} ${pluralizeDays(daysLeft)}`;
    shortText = `${daysLeft} дн.`;
    severity = 'danger';
  } else if (daysLeft <= 14) {
    statusText = `Осталось ${daysLeft} ${pluralizeDays(daysLeft)}`;
    shortText = `${daysLeft} дн.`;
    severity = 'warning';
  } else {
    statusText = `Осталось ${daysLeft} ${pluralizeDays(daysLeft)}`;
    shortText = `${daysLeft} дн.`;
    severity = 'normal';
  }

  return {
    daysLeft,
    isUrgent,
    isExpired,
    isToday,
    isTomorrow,
    statusText,
    shortText,
    severity
  };
};

