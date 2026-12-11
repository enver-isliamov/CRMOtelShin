import {
  Client,
  OrderServiceItem,
  OverdueChargeItem,
  parseDate,
  formatDateForDisplay,
} from '../types';
import {
  buildLegacyServiceFlags,
  extractClientServices,
  formatRub,
} from './additionalServices';

export const GRACE_PERIOD_DAYS = 7;
const MAX_AUTO_OVERDUE_MONTHS = 36;

export interface ClientDebtBreakdown {
  isTiresOut: boolean;
  daysOverdue: number;
  inGracePeriod: boolean;
  graceDaysUsed: number;
  graceDaysRemaining: number;

  // 1. Base contract storage debt
  baseContractDebt: number;
  isBaseContractPaid: boolean;

  // 2. Overdue monthly charges (after 7-day grace period, billed from expiry date per full month)
  overdueCharges: OverdueChargeItem[];
  unpaidOverdueCharges: OverdueChargeItem[];
  unpaidOverdueSum: number;
  totalOverdueBilled: number;
  newlyAccruedCharges: OverdueChargeItem[];
  newlyAccruedSum: number;
  hasUnpersistedOverdue: boolean;

  // 3. Additional services debt
  unpaidServices: OrderServiceItem[];
  unpaidServicesSum: number;

  // Combined totals
  totalDebt: number;
  effectiveTotalSum: number;
  monthlyRate: number;
  debtNote?: string;
}

function toIsoDateOnly(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function toLocalMidnight(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/**
 * Adds calendar months while clamping day-of-month cleanly (e.g. Jan 31 + 1m => Feb 28/29).
 */
export function addCalendarMonths(baseDate: Date, months: number): Date {
  const targetYear = baseDate.getFullYear();
  const targetMonth = baseDate.getMonth() + months;
  const originalDay = baseDate.getDate();

  const firstOfTarget = new Date(targetYear, targetMonth, 1);
  const lastDayOfTargetMonth = new Date(
    firstOfTarget.getFullYear(),
    firstOfTarget.getMonth() + 1,
    0
  ).getDate();

  return new Date(
    firstOfTarget.getFullYear(),
    firstOfTarget.getMonth(),
    Math.min(originalDay, lastDayOfTargetMonth)
  );
}

export function isClientTiresOut(client?: Partial<Client> | null): boolean {
  if (!client) return true;
  if (client.is_archived === true) return true;
  if (client.hasActiveStorage === false) return true;
  if (client['Склад хранения'] === 'У Клиента') return true;
  const st = String(client['Статус сделки'] || '').trim();
  return (
    st === 'Шины у клиента' ||
    st === 'Выдано' ||
    st === 'Закрыта' ||
    st === 'Завершено'
  );
}

function parseClientMetadataObject(client?: Partial<Client> | null): Record<string, any> {
  if (!client?.metadata) return {};
  try {
    const parsed =
      typeof client.metadata === 'string' ? JSON.parse(client.metadata) : client.metadata;
    return parsed && typeof parsed === 'object' ? { ...parsed } : {};
  } catch {
    return {};
  }
}

/**
 * Computes the complete, transparent debt breakdown for a client:
 *  - Grace period: 7 days after expiry date (0 RUB charge).
 *  - From day 8 onwards: billed per full calendar month starting from the expiry date.
 *  - Separates debt cleanly into:
 *      1) Основной договор хранения (baseContractDebt)
 *      2) Просрочка хранения по месяцам (overdueCharges)
 *      3) Неоплаченные дополнительные услуги (unpaidServices)
 */
export function computeClientDebtBreakdown(
  client?: Partial<Client> | null,
  referenceDate: Date = new Date()
): ClientDebtBreakdown {
  if (!client) {
    return {
      isTiresOut: true,
      daysOverdue: 0,
      inGracePeriod: false,
      graceDaysUsed: 0,
      graceDaysRemaining: GRACE_PERIOD_DAYS,
      baseContractDebt: 0,
      isBaseContractPaid: true,
      overdueCharges: [],
      unpaidOverdueCharges: [],
      unpaidOverdueSum: 0,
      totalOverdueBilled: 0,
      newlyAccruedCharges: [],
      newlyAccruedSum: 0,
      hasUnpersistedOverdue: false,
      unpaidServices: [],
      unpaidServicesSum: 0,
      totalDebt: 0,
      effectiveTotalSum: 0,
      monthlyRate: 0,
    };
  }

  const isTiresOut = isClientTiresOut(client);
  const meta = parseClientMetadataObject(client);
  const monthlyRate = Math.max(0, Math.round(Number(client['Цена за месяц'] || 0)));

  // 1. Parse persisted overdue charges (preserves paid/waived/custom amounts!)
  const persistedOverdue: OverdueChargeItem[] = Array.isArray(meta.overdueCharges)
    ? meta.overdueCharges
        .filter((c: any) => c && typeof c === 'object' && Number(c.monthIndex) > 0)
        .map((c: any) => ({
          id: String(c.id || `overdue_m${c.monthIndex}`),
          monthIndex: Number(c.monthIndex),
          periodStart: String(c.periodStart || ''),
          periodEnd: String(c.periodEnd || ''),
          baseAmount: Math.max(0, Math.round(Number(c.baseAmount ?? c.amount ?? monthlyRate))),
          amount: Math.max(0, Math.round(Number(c.amount ?? c.baseAmount ?? monthlyRate))),
          status:
            c.status === 'paid' || c.status === 'waived' ? c.status : 'unpaid',
          paidAt: c.paidAt ? String(c.paidAt) : undefined,
          waivedAt: c.waivedAt ? String(c.waivedAt) : undefined,
          note: c.note ? String(c.note) : undefined,
        }))
    : [];

  // 2. Calculate days overdue & required overdue months
  const todayMid = toLocalMidnight(referenceDate);
  const parsedEnd = parseDate(client['Окончание']);
  const endMid = parsedEnd ? toLocalMidnight(parsedEnd) : null;

  let daysOverdue = 0;
  if (endMid && !isTiresOut) {
    const diffMs = todayMid.getTime() - endMid.getTime();
    daysOverdue = Math.round(diffMs / (1000 * 60 * 60 * 24));
  }

  const inGracePeriod = !isTiresOut && daysOverdue >= 1 && daysOverdue <= GRACE_PERIOD_DAYS;
  const graceDaysUsed = inGracePeriod ? daysOverdue : 0;
  const graceDaysRemaining = inGracePeriod ? Math.max(0, GRACE_PERIOD_DAYS - daysOverdue) : 0;

  let requiredMonthsCount = 0;
  if (!isTiresOut && endMid && daysOverdue > GRACE_PERIOD_DAYS && monthlyRate > 0) {
    // Day 8+ triggers Month 1 starting directly from endMid.
    // Subsequent months trigger as soon as today passes the previous period's end date.
    requiredMonthsCount = 1;
    while (requiredMonthsCount < MAX_AUTO_OVERDUE_MONTHS) {
      const nextPeriodStart = addCalendarMonths(endMid, requiredMonthsCount);
      if (todayMid.getTime() > nextPeriodStart.getTime()) {
        requiredMonthsCount++;
      } else {
        break;
      }
    }
  }

  // 3. Reconcile persisted overdue charges with requiredMonthsCount
  const chargesByMonth = new Map<number, OverdueChargeItem>();
  persistedOverdue.forEach(item => {
    chargesByMonth.set(item.monthIndex, item);
  });

  const newlyAccruedCharges: OverdueChargeItem[] = [];
  if (endMid && requiredMonthsCount > 0) {
    for (let m = 1; m <= requiredMonthsCount; m++) {
      if (!chargesByMonth.has(m)) {
        const pStart = addCalendarMonths(endMid, m - 1);
        const pEnd = addCalendarMonths(endMid, m);
        const startIso = toIsoDateOnly(pStart);
        const endIso = toIsoDateOnly(pEnd);
        const fresh: OverdueChargeItem = {
          id: `overdue_m${m}_${startIso}`,
          monthIndex: m,
          periodStart: startIso,
          periodEnd: endIso,
          baseAmount: monthlyRate,
          amount: monthlyRate,
          status: 'unpaid',
        };
        chargesByMonth.set(m, fresh);
        newlyAccruedCharges.push(fresh);
      }
    }
  }

  const overdueCharges = Array.from(chargesByMonth.values()).sort(
    (a, b) => a.monthIndex - b.monthIndex
  );
  const unpaidOverdueCharges = overdueCharges.filter(c => c.status === 'unpaid' && c.amount > 0);
  const unpaidOverdueSum = unpaidOverdueCharges.reduce((s, c) => s + c.amount, 0);
  const totalOverdueBilled = overdueCharges
    .filter(c => c.status !== 'waived')
    .reduce((s, c) => s + c.amount, 0);

  const newlyAccruedSum = newlyAccruedCharges.reduce((s, c) => s + c.amount, 0);
  const persistedUnpaidOverdueSum = persistedOverdue
    .filter(c => c.status === 'unpaid')
    .reduce((s, c) => s + c.amount, 0);

  // 4. Additional services unpaid items
  const allServices = extractClientServices(client);
  const unpaidServices = allServices.filter(
    s => !s.isFree && s.price > 0 && s.isPaid === false
  );
  const unpaidServicesSum = unpaidServices.reduce((s, item) => s + item.price, 0);

  // 5. Base storage contract debt
  const storedDebt = Math.max(0, Math.round(Number(client['Долг'] || 0)));
  let baseContractDebt = 0;
  if (typeof meta.baseStorageDebt === 'number' && !isNaN(meta.baseStorageDebt)) {
    baseContractDebt = Math.max(0, Math.round(meta.baseStorageDebt));
  } else {
    // Derive cleanly from existing DB debt minus already-tracked unpaid services and persisted overdue charges
    baseContractDebt = Math.max(0, storedDebt - unpaidServicesSum - persistedUnpaidOverdueSum);
  }

  const totalDebt = baseContractDebt + unpaidOverdueSum + unpaidServicesSum;
  const effectiveTotalSum = Math.max(0, Math.round(Number(client['Общая сумма'] || 0))) + newlyAccruedSum;

  return {
    isTiresOut,
    daysOverdue: Math.max(0, daysOverdue),
    inGracePeriod,
    graceDaysUsed,
    graceDaysRemaining,
    baseContractDebt,
    isBaseContractPaid: baseContractDebt === 0,
    overdueCharges,
    unpaidOverdueCharges,
    unpaidOverdueSum,
    totalOverdueBilled,
    newlyAccruedCharges,
    newlyAccruedSum,
    hasUnpersistedOverdue: newlyAccruedCharges.length > 0,
    unpaidServices,
    unpaidServicesSum,
    totalDebt,
    effectiveTotalSum,
    monthlyRate,
    debtNote: meta.debtNote ? String(meta.debtNote) : undefined,
  };
}

/**
 * Produces an updated Client snapshot with all newly accrued overdue months merged into
 * metadata, Долг, and Общая сумма.
 */
export function buildClientWithDebtState(
  client: Client,
  updates: {
    baseContractDebt: number;
    overdueCharges: OverdueChargeItem[];
    services?: OrderServiceItem[];
    totalSumOverride?: number;
    debtNote?: string;
  }
): Client {
  const meta = parseClientMetadataObject(client);
  const services = updates.services ?? extractClientServices(client);
  const legacyFlags = buildLegacyServiceFlags(services);

  const unpaidServicesSum = services
    .filter(s => !s.isFree && s.price > 0 && s.isPaid === false)
    .reduce((sum, s) => sum + s.price, 0);

  const unpaidOverdueSum = updates.overdueCharges
    .filter(c => c.status === 'unpaid')
    .reduce((sum, c) => sum + Math.max(0, Math.round(c.amount)), 0);

  const cleanBaseDebt = Math.max(0, Math.round(updates.baseContractDebt));
  const nextTotalDebt = cleanBaseDebt + unpaidOverdueSum + unpaidServicesSum;

  const nextMeta = {
    ...meta,
    baseStorageDebt: cleanBaseDebt,
    overdueCharges: updates.overdueCharges,
    additionalServices: services,
    services: legacyFlags.legacyServicesObj,
    ...(updates.debtNote !== undefined ? { debtNote: updates.debtNote } : {}),
  };

  let nextStatus = client['Статус сделки'];
  if (nextTotalDebt === 0 && (nextStatus === 'Частичная оплата' || nextStatus === 'Без оплаты' || nextStatus === 'Просрочен')) {
    nextStatus = 'Оплачено';
  } else if (nextTotalDebt > 0 && nextStatus === 'Оплачено') {
    nextStatus = 'Частичная оплата';
  }

  return {
    ...client,
    'Общая сумма':
      updates.totalSumOverride !== undefined
        ? Math.max(0, Math.round(updates.totalSumOverride))
        : Number(client['Общая сумма'] || 0),
    'Долг': nextTotalDebt,
    'Статус сделки': nextStatus,
    'Услуга: Вывоз': legacyFlags['Услуга: Вывоз'],
    'Услуга: Мойка': legacyFlags['Услуга: Мойка'],
    'Услуга: Упаковка': legacyFlags['Услуга: Упаковка'],
    metadata: JSON.stringify(nextMeta),
  };
}

/**
 * Applies a payment amount across unpaid debt buckets (overdue -> unpaid services -> base storage)
 * and returns the updated Client snapshot + summary of settled items.
 */
export function applyPaymentToClientDebt(
  client: Client,
  paidAmount: number
): {
  updatedClient: Client;
  settledSummary: string[];
  newDebt: number;
} {
  const breakdown = computeClientDebtBreakdown(client);
  const services = extractClientServices(client);
  let remaining = Math.max(0, Math.round(paidAmount));
  const settledSummary: string[] = [];
  const nowIso = new Date().toISOString();

  // 1. Settle unpaid overdue months first (oldest first)
  const nextOverdueCharges = breakdown.overdueCharges.map(charge => {
    if (charge.status !== 'unpaid' || remaining <= 0) return charge;
    if (remaining >= charge.amount) {
      remaining -= charge.amount;
      settledSummary.push(
        `Просрочка мес. ${charge.monthIndex} (${formatDateForDisplay(charge.periodStart)}–${formatDateForDisplay(charge.periodEnd)}): ${formatRub(charge.amount)}`
      );
      return { ...charge, status: 'paid' as const, paidAt: nowIso };
    } else {
      // Partial payment towards this overdue month: reduce remaining amount on this charge
      const paidPart = remaining;
      remaining = 0;
      settledSummary.push(
        `Частично просрочка мес. ${charge.monthIndex}: ${formatRub(paidPart)}`
      );
      return {
        ...charge,
        amount: Math.max(0, charge.amount - paidPart),
        note: charge.note
          ? `${charge.note}; частично оплачено ${formatRub(paidPart)}`
          : `Частично оплачено ${formatRub(paidPart)}`,
      };
    }
  });

  // 2. Settle unpaid additional services
  const nextServices = services.map(srv => {
    if (srv.isFree || srv.price <= 0 || srv.isPaid !== false || remaining <= 0) return srv;
    if (remaining >= srv.price) {
      remaining -= srv.price;
      settledSummary.push(`Услуга «${srv.title}»: ${formatRub(srv.price)}`);
      return { ...srv, isPaid: true };
    }
    return srv;
  });

  // 3. Settle base storage contract debt (and if any leftover partial payment remained from services)
  let nextBaseDebt = breakdown.baseContractDebt;
  if (remaining > 0 && nextBaseDebt > 0) {
    const applied = Math.min(nextBaseDebt, remaining);
    nextBaseDebt -= applied;
    remaining -= applied;
    settledSummary.push(`Основной договор: ${formatRub(applied)}`);
  }

  // If payment was partial and didn't fully cover an unpaid service, reduce base/remaining gracefully
  // by deducting any leftover remaining from the first unpaid service price? No, keep service price intact
  // and instead mark service paid only when fully covered; if client paid partial specifically on service,
  // deduct from stored total cleanly via note if needed.
  const updatedClient = buildClientWithDebtState(client, {
    baseContractDebt: nextBaseDebt,
    overdueCharges: nextOverdueCharges,
    services: nextServices,
    totalSumOverride: breakdown.effectiveTotalSum,
  });

  return {
    updatedClient,
    settledSummary,
    newDebt: Number(updatedClient['Долг'] || 0),
  };
}

/**
 * Formats an overdue period concisely, e.g. "01.11.2026 — 01.12.2026".
 */
export function formatOverduePeriod(charge: OverdueChargeItem): string {
  return `${formatDateForDisplay(charge.periodStart)} — ${formatDateForDisplay(charge.periodEnd)}`;
}

/**
 * Normalizes a Telegram username (strips leading @ and validates format).
 */
export function normalizeTelegramUsername(raw?: string | null): string {
  const cleaned = String(raw || '').trim().replace(/^@+/, '').trim();
  if (cleaned && /^[a-zA-Z0-9_]{3,64}$/.test(cleaned) && !/^\d+$/.test(cleaned)) {
    return cleaned;
  }
  return '';
}

/**
 * Returns clean Telegram username (without @) if available on the client record.
 */
export function getClientTelegramUsername(client?: Partial<Client> | null): string {
  if (!client) return '';
  const direct = normalizeTelegramUsername(client['Telegram Username']);
  if (direct) return direct;
  const fromChatId = normalizeTelegramUsername(String(client['Chat ID'] || ''));
  if (fromChatId) return fromChatId;
  return '';
}

/**
 * Builds a Telegram deep link for a client:
 *  1. @username -> https://t.me/<username> (works even without prior personal chat)
 *  2. numeric Chat ID -> tg://user?id=<chatId>
 *  3. fallback (no username / Chat ID) -> https://t.me/+<phone>
 */
export function getTelegramExternalUrl(client?: Partial<Client> | null): string | null {
  if (!client) return null;
  const username = getClientTelegramUsername(client);
  if (username) {
    return `https://t.me/${username}`;
  }
  const chatId = String(client['Chat ID'] || '').trim();
  if (chatId && chatId !== '0' && /^\d+$/.test(chatId)) {
    return `tg://user?id=${chatId}`;
  }
  const digits = String(client['Телефон'] || '').replace(/\D/g, '');
  if (digits.length >= 10) {
    const normalized =
      digits.length === 10
        ? `7${digits}`
        : digits.length === 11 && digits.startsWith('8')
        ? `7${digits.slice(1)}`
        : digits;
    return `https://t.me/+${normalized}`;
  }
  return null;
}
