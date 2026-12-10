import {
  AdditionalServiceId,
  Client,
  OrderServiceItem,
  ServiceCategory,
  TireGroup,
  WashDiameterTier,
} from '../types';

export interface WashTierOption {
  tier: WashDiameterTier;
  label: string;
  shortLabel: string;
  price: number;
}

export const WASH_TIER_OPTIONS: WashTierOption[] = [
  { tier: 'R13-R16', label: 'Комплект 4 шины (R13–R16)', shortLabel: 'R13–R16', price: 600 },
  { tier: 'R17-R19', label: 'Комплект 4 шины (R17–R19)', shortLabel: 'R17–R19', price: 800 },
  { tier: 'R20+', label: 'Комплект 4 шины (R20+)', shortLabel: 'R20+', price: 1000 },
];

export const WASH_PRICE_BY_TIER: Record<WashDiameterTier, number> = {
  'R13-R16': 600,
  'R17-R19': 800,
  'R20+': 1000,
};

export interface AdditionalServiceDefinition {
  id: AdditionalServiceId;
  category: ServiceCategory;
  title: string;
  shortTitle: string;
  description: string;
  defaultPrice: number;
  priceUnit?: string;
  isFree: boolean;
  hasDiameterTiers?: boolean;
  supportsNote?: boolean;
  notePlaceholder?: string;
  allowRepeatInCard?: boolean;
}

export const ADDITIONAL_SERVICES_CATALOG: AdditionalServiceDefinition[] = [
  // Category 1: Detailing & Packing
  {
    id: 'wash_complex',
    category: 'detailing',
    title: 'Комплекс «Мойка + Сушка + Чернение»',
    shortTitle: 'Мойка + Сушка + Чернение',
    description: 'Глубокая очистка от тормозной пыли, сушка и консервация полимерным кондиционером',
    defaultPrice: 600,
    priceUnit: 'компл.',
    isFree: false,
    hasDiameterTiers: true,
    allowRepeatInCard: true,
  },
  {
    id: 'bags',
    category: 'detailing',
    title: 'Плотные прочные пакеты',
    shortTitle: 'Плотные пакеты',
    description: 'Комплект прочных защитных пакетов для хранения и перевозки',
    defaultPrice: 350,
    priceUnit: 'компл.',
    isFree: false,
    allowRepeatInCard: true,
  },
  // Category 2: Pickup, Delivery & Safety
  {
    id: 'pickup',
    category: 'logistics',
    title: 'Забор: дом, офис или сервис',
    shortTitle: 'Забор шин курьером',
    description: 'Курьер заберёт шины с вашего адреса — не придётся пачкать багажник',
    defaultPrice: 0,
    isFree: true,
    supportsNote: true,
    notePlaceholder: 'Адрес или время забора (необязательно)',
    allowRepeatInCard: false,
  },
  {
    id: 'tread_photo',
    category: 'logistics',
    title: 'Замер протектора + фотоотчет',
    shortTitle: 'Замер протектора + фотоотчет',
    description: 'Проверка остатка протектора, осмотр и отправка фотоотчёта клиенту',
    defaultPrice: 0,
    isFree: true,
    allowRepeatInCard: false,
  },
  {
    id: 'partner_booking',
    category: 'logistics',
    title: 'Запись к партнерам без очередей',
    shortTitle: 'Запись к партнерам',
    description: 'Приоритетная запись в партнёрский шиномонтаж на удобное время',
    defaultPrice: 0,
    isFree: true,
    supportsNote: true,
    notePlaceholder: 'Партнёр / дата и время записи (необязательно)',
    allowRepeatInCard: true,
  },
  {
    id: 'delivery_tire_shop',
    category: 'logistics',
    title: 'Доставка в любой ваш шиномонтаж',
    shortTitle: 'Доставка в шиномонтаж',
    description: 'Привезём комплект шин прямо в выбранный клиентом шиномонтаж',
    defaultPrice: 500,
    isFree: false,
    supportsNote: true,
    notePlaceholder: 'Адрес или название шиномонтажа (необязательно)',
    allowRepeatInCard: true,
  },
];

export const SERVICE_CATEGORY_META: Record<
  ServiceCategory,
  { title: string; subtitle: string }
> = {
  detailing: {
    title: 'Комплекс «Мойка + Сушка + Чернение» и упаковка',
    subtitle: 'Глубокая очистка от тормозной пыли, сушка, консервация и прочные пакеты',
  },
  logistics: {
    title: 'Забор, доставка и безопасность',
    subtitle: 'Забор с адреса, замер протектора, запись к партнёрам и доставка в шиномонтаж',
  },
};

export function getServiceDefinition(id: AdditionalServiceId): AdditionalServiceDefinition | undefined {
  return ADDITIONAL_SERVICES_CATALOG.find(item => item.id === id);
}

/**
 * Parses numeric wheel diameter from string like "17", "R18", "22,5", "245/45 R19".
 */
export function parseDiameterNumber(raw?: string | number | null): number | null {
  if (raw === null || raw === undefined) return null;
  const str = String(raw).replace(',', '.').trim();
  if (!str) return null;

  // Match explicit R-diameter first (e.g. 225/50 R17 or 225/50R17)
  const rMatch = str.match(/R\s*(\d{2}(?:\.\d+)?)/i);
  if (rMatch) {
    const val = parseFloat(rMatch[1]);
    if (!isNaN(val) && val >= 10 && val <= 30) return val;
  }

  // Fallback to standalone diameter number (e.g. "18" or "22.5")
  const numMatch = str.match(/^(\d{2}(?:\.\d+)?)$/);
  if (numMatch) {
    const val = parseFloat(numMatch[1]);
    if (!isNaN(val) && val >= 10 && val <= 30) return val;
  }

  return null;
}

/**
 * Determines wash pricing tier from a numeric wheel diameter.
 * R13-R16 => 600, R17-R19 => 800, R20+ => 1000
 */
export function getWashTierByDiameter(diameter?: number | null): WashDiameterTier {
  if (!diameter || isNaN(diameter)) return 'R13-R16';
  if (diameter >= 20) return 'R20+';
  if (diameter >= 17) return 'R17-R19';
  return 'R13-R16';
}

/**
 * Detects recommended wash tier based on the largest tire diameter across TireGroups.
 */
export function getWashTierFromGroups(
  groups: TireGroup[],
  draftGroup?: TireGroup | null,
  fallbackSizeString?: string
): { tier: WashDiameterTier; price: number; detectedDiameter: number | null } {
  const diameters: number[] = [];

  groups.forEach(g => {
    const d = parseDiameterNumber(g.diameter);
    if (d !== null) diameters.push(d);
  });

  if (draftGroup?.diameter) {
    const d = parseDiameterNumber(draftGroup.diameter);
    if (d !== null) diameters.push(d);
  }

  if (diameters.length === 0 && fallbackSizeString) {
    const regex = /R\s*(\d{2}(?:[.,]\d+)?)/gi;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(fallbackSizeString)) !== null) {
      const val = parseFloat(match[1].replace(',', '.'));
      if (!isNaN(val) && val >= 10 && val <= 30) diameters.push(val);
    }
  }

  const maxDiameter = diameters.length > 0 ? Math.max(...diameters) : null;
  const tier = getWashTierByDiameter(maxDiameter);
  return {
    tier,
    price: WASH_PRICE_BY_TIER[tier],
    detectedDiameter: maxDiameter,
  };
}

/**
 * Creates a fresh OrderServiceItem from catalog definition.
 */
export function createOrderServiceItem(
  serviceId: AdditionalServiceId,
  options?: {
    tier?: WashDiameterTier;
    price?: number;
    isPaid?: boolean;
    note?: string;
    addedAt?: string;
    isCustomPrice?: boolean;
  }
): OrderServiceItem {
  const def = getServiceDefinition(serviceId);
  if (!def) {
    throw new Error(`Unknown serviceId: ${serviceId}`);
  }

  const tier = def.hasDiameterTiers ? (options?.tier || 'R13-R16') : undefined;
  const defaultPrice = def.hasDiameterTiers && tier ? WASH_PRICE_BY_TIER[tier] : def.defaultPrice;
  const price = def.isFree ? 0 : (options?.price !== undefined ? Math.max(0, Number(options.price) || 0) : defaultPrice);

  const title = def.hasDiameterTiers && tier
    ? `${def.title} (${tier.replace('-', '–')})`
    : def.title;

  return {
    id: `srv_${serviceId}_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
    serviceId,
    title,
    category: def.category,
    tier,
    price,
    defaultPrice,
    isFree: def.isFree,
    isPaid: options?.isPaid,
    addedAt: options?.addedAt || new Date().toISOString(),
    note: options?.note?.trim() || undefined,
    isCustomPrice: options?.isCustomPrice ?? (!def.isFree && price !== defaultPrice),
  };
}

/**
 * Extracts structured OrderServiceItem[] from a Client object, with seamless fallback
 * for legacy records that only stored boolean flags (Услуга: Мойка / Упаковка / Вывоз).
 */
export function extractClientServices(client?: Partial<Client> | null): OrderServiceItem[] {
  if (!client) return [];

  let parsedMeta: any = null;
  if (client.metadata) {
    try {
      parsedMeta = typeof client.metadata === 'string' ? JSON.parse(client.metadata) : client.metadata;
    } catch {
      parsedMeta = null;
    }
  }

  // 1. Structured additionalServices array (canonical)
  if (parsedMeta && Array.isArray(parsedMeta.additionalServices)) {
    return parsedMeta.additionalServices
      .filter((s: any) => s && typeof s === 'object' && s.serviceId)
      .map((s: any, idx: number) => {
        const def = getServiceDefinition(s.serviceId);
        const tier: WashDiameterTier | undefined = s.tier;
        const defaultPrice = def?.hasDiameterTiers && tier
          ? WASH_PRICE_BY_TIER[tier]
          : (def?.defaultPrice ?? Number(s.defaultPrice || 0));
        const isFree = def ? def.isFree : Boolean(s.isFree);
        const price = isFree ? 0 : Math.max(0, Number(s.price ?? defaultPrice) || 0);
        return {
          id: String(s.id || `srv_${s.serviceId}_${idx}`),
          serviceId: s.serviceId as AdditionalServiceId,
          title: String(s.title || def?.title || s.serviceId),
          category: (s.category || def?.category || 'detailing') as ServiceCategory,
          tier,
          price,
          defaultPrice,
          isFree,
          isPaid: s.isPaid !== undefined ? Boolean(s.isPaid) : undefined,
          addedAt: s.addedAt || undefined,
          note: s.note ? String(s.note) : undefined,
          isCustomPrice: Boolean(s.isCustomPrice ?? (!isFree && price !== defaultPrice)),
        };
      });
  }

  // 2. Fallback for legacy orders with boolean flags only
  const legacy: OrderServiceItem[] = [];
  const metaGroups: TireGroup[] = Array.isArray(parsedMeta?.groups) ? parsedMeta.groups : [];
  const washInfo = getWashTierFromGroups(metaGroups, null, client['Размер шин']);

  const hasWash = Boolean(client['Услуга: Мойка'] || parsedMeta?.services?.wash);
  const hasPack = Boolean(client['Услуга: Упаковка'] || parsedMeta?.services?.package);
  const hasPickup = Boolean(client['Услуга: Вывоз'] || parsedMeta?.services?.delivery);

  if (hasWash) {
    legacy.push(
      createOrderServiceItem('wash_complex', {
        tier: washInfo.tier,
        price: washInfo.price,
        isCustomPrice: false,
        addedAt: client['Дата добавления'] || client['Начало'] || undefined,
      })
    );
  }
  if (hasPack) {
    legacy.push(
      createOrderServiceItem('bags', {
        price: 350,
        isCustomPrice: false,
        addedAt: client['Дата добавления'] || client['Начало'] || undefined,
      })
    );
  }
  if (hasPickup) {
    legacy.push(
      createOrderServiceItem('pickup', {
        addedAt: client['Дата добавления'] || client['Начало'] || undefined,
      })
    );
  }

  return legacy;
}

/**
 * Syncs legacy boolean flags for backward compatibility with Supabase columns & CSV export.
 */
export function buildLegacyServiceFlags(services: OrderServiceItem[]): {
  'Услуга: Вывоз': boolean;
  'Услуга: Мойка': boolean;
  'Услуга: Упаковка': boolean;
  legacyServicesObj: { delivery: boolean; wash: boolean; package: boolean };
} {
  const hasDelivery = services.some(
    s => s.serviceId === 'pickup' || s.serviceId === 'delivery_tire_shop'
  );
  const hasWash = services.some(s => s.serviceId === 'wash_complex');
  const hasPack = services.some(s => s.serviceId === 'bags');

  return {
    'Услуга: Вывоз': hasDelivery,
    'Услуга: Мойка': hasWash,
    'Услуга: Упаковка': hasPack,
    legacyServicesObj: {
      delivery: hasDelivery,
      wash: hasWash,
      package: hasPack,
    },
  };
}

/**
 * Merges updated additionalServices into existing client metadata JSON without losing groups/note.
 */
export function mergeServicesIntoMetadata(
  existingMetadata: string | undefined,
  services: OrderServiceItem[],
  overrides?: { groups?: TireGroup[]; note?: string }
): string {
  let base: Record<string, any> = {};
  if (existingMetadata) {
    try {
      const parsed = typeof existingMetadata === 'string' ? JSON.parse(existingMetadata) : existingMetadata;
      if (parsed && typeof parsed === 'object') {
        base = { ...parsed };
      }
    } catch {
      base = {};
    }
  }

  const { legacyServicesObj } = buildLegacyServiceFlags(services);

  const nextMeta: Record<string, any> = {
    ...base,
    services: legacyServicesObj,
    additionalServices: services,
  };

  if (overrides?.groups !== undefined) {
    nextMeta.groups = overrides.groups;
  }
  if (overrides?.note !== undefined) {
    nextMeta.note = overrides.note;
  }

  return JSON.stringify(nextMeta);
}

/**
 * Calculates total RUB cost of a list of additional services.
 */
export function calculateServicesTotal(services: OrderServiceItem[]): number {
  return services.reduce((sum, s) => sum + (s.isFree ? 0 : Math.max(0, Number(s.price) || 0)), 0);
}

/**
 * Formats currency cleanly in Russian locale without decimals.
 */
export function formatRub(amount: number): string {
  return `${Math.round(amount).toLocaleString('ru-RU')} ₽`;
}

/**
 * Formats services for Telegram HTML messages (manager notifications & client receipts).
 */
export function formatServicesForTelegram(services: OrderServiceItem[]): string {
  if (!services || services.length === 0) return '';
  return services
    .map(s => {
      const priceText = s.isFree || s.price === 0 ? 'Бесплатно' : formatRub(s.price);
      const noteSuffix = s.note ? ` <i>(${s.note})</i>` : '';
      return `• ${s.title} — <b>${priceText}</b>${noteSuffix}`;
    })
    .join('\n');
}

/**
 * Formats services as clean plain text for template placeholder {{Доп. услуги}}.
 */
export function formatServicesPlainText(services: OrderServiceItem[]): string {
  if (!services || services.length === 0) return 'Без дополнительных услуг';
  return services
    .map(s => {
      const priceText = s.isFree || s.price === 0 ? 'Бесплатно' : formatRub(s.price);
      const noteSuffix = s.note ? ` (${s.note})` : '';
      return `${s.title} — ${priceText}${noteSuffix}`;
    })
    .join('; ');
}
