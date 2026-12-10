import React from 'react';
import {
  AdditionalServiceId,
  OrderServiceItem,
  WashDiameterTier,
} from '../../types';
import {
  ADDITIONAL_SERVICES_CATALOG,
  SERVICE_CATEGORY_META,
  WASH_PRICE_BY_TIER,
  WASH_TIER_OPTIONS,
  createOrderServiceItem,
  formatRub,
} from '../../utils/additionalServices';

interface AdditionalServicesSelectorProps {
  selectedServices: OrderServiceItem[];
  onChange: (services: OrderServiceItem[]) => void;
  recommendedWashTier: WashDiameterTier;
  detectedDiameter: number | null;
}

export const AdditionalServicesSelector: React.FC<AdditionalServicesSelectorProps> = ({
  selectedServices,
  onChange,
  recommendedWashTier,
  detectedDiameter,
}) => {
  const findSelected = (serviceId: AdditionalServiceId) =>
    selectedServices.find(s => s.serviceId === serviceId);

  const handleToggle = (serviceId: AdditionalServiceId) => {
    const existing = findSelected(serviceId);
    if (existing) {
      onChange(selectedServices.filter(s => s.serviceId !== serviceId));
      return;
    }

    const newItem = createOrderServiceItem(serviceId, {
      tier: serviceId === 'wash_complex' ? recommendedWashTier : undefined,
      isCustomPrice: false,
    });
    onChange([...selectedServices, newItem]);
  };

  const handleTierChange = (tier: WashDiameterTier) => {
    const tierPrice = WASH_PRICE_BY_TIER[tier];
    const existing = findSelected('wash_complex');
    if (!existing) {
      const newItem = createOrderServiceItem('wash_complex', {
        tier,
        price: tierPrice,
        isCustomPrice: false,
      });
      onChange([...selectedServices, newItem]);
      return;
    }

    onChange(
      selectedServices.map(s =>
        s.serviceId === 'wash_complex'
          ? {
              ...s,
              tier,
              title: `Комплекс «Мойка + Сушка + Чернение» (${tier.replace('-', '–')})`,
              defaultPrice: tierPrice,
              price: tierPrice,
              isCustomPrice: true, // User explicitly picked tier; keep until manually changed or reset
            }
          : s
      )
    );
  };

  const handlePriceChange = (serviceId: AdditionalServiceId, rawVal: string) => {
    const parsed = rawVal === '' ? 0 : Math.max(0, Math.round(Number(rawVal) || 0));
    onChange(
      selectedServices.map(s =>
        s.serviceId === serviceId
          ? {
              ...s,
              price: parsed,
              isCustomPrice: true,
            }
          : s
      )
    );
  };

  const handleResetPrice = (serviceId: AdditionalServiceId) => {
    onChange(
      selectedServices.map(s => {
        if (s.serviceId !== serviceId) return s;
        if (serviceId === 'wash_complex') {
          const tierPrice = WASH_PRICE_BY_TIER[recommendedWashTier];
          return {
            ...s,
            tier: recommendedWashTier,
            title: `Комплекс «Мойка + Сушка + Чернение» (${recommendedWashTier.replace('-', '–')})`,
            defaultPrice: tierPrice,
            price: tierPrice,
            isCustomPrice: false,
          };
        }
        return {
          ...s,
          price: s.defaultPrice,
          isCustomPrice: false,
        };
      })
    );
  };

  const handleNoteChange = (serviceId: AdditionalServiceId, note: string) => {
    onChange(
      selectedServices.map(s =>
        s.serviceId === serviceId
          ? {
              ...s,
              note: note || undefined,
            }
          : s
      )
    );
  };

  const detailingServices = ADDITIONAL_SERVICES_CATALOG.filter(s => s.category === 'detailing');
  const logisticsServices = ADDITIONAL_SERVICES_CATALOG.filter(s => s.category === 'logistics');

  const servicesSum = selectedServices.reduce((acc, s) => acc + (s.isFree ? 0 : s.price), 0);

  const renderServiceRow = (def: typeof ADDITIONAL_SERVICES_CATALOG[number]) => {
    const selected = findSelected(def.id);
    const isChecked = Boolean(selected);
    const activeTier = selected?.tier || recommendedWashTier;
    const displayPrice = def.hasDiameterTiers
      ? (selected ? selected.price : WASH_PRICE_BY_TIER[recommendedWashTier])
      : (selected ? selected.price : def.defaultPrice);

    return (
      <div
        key={def.id}
        className={`rounded-xl border transition-colors duration-150 ${
          isChecked
            ? 'border-primary-500/80 bg-primary-50/40 dark:bg-primary-950/25 dark:border-primary-500/70'
            : 'border-gray-200 dark:border-gray-700/80 bg-white dark:bg-gray-800/60 hover:border-gray-300 dark:hover:border-gray-600'
        }`}
      >
        <label className="flex items-start gap-3 p-3.5 cursor-pointer select-none min-h-[44px]">
          <input
            type="checkbox"
            checked={isChecked}
            onChange={() => handleToggle(def.id)}
            className="mt-0.5 h-4 w-4 rounded border-gray-300 dark:border-gray-600 text-primary-600 focus:ring-primary-500 shrink-0"
          />
          <div className="flex-1 min-w-0">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-sm font-semibold text-gray-900 dark:text-white leading-snug">
                {def.title}
              </span>
              <span
                className={`text-sm font-bold whitespace-nowrap tabular-nums shrink-0 ${
                  def.isFree
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-gray-900 dark:text-white'
                }`}
              >
                {def.isFree
                  ? 'Бесплатно'
                  : `${formatRub(displayPrice)}${def.priceUnit && !isChecked ? `/${def.priceUnit}` : ''}`}
              </span>
            </div>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5 leading-relaxed">
              {def.description}
            </p>
            {def.hasDiameterTiers && !isChecked && (
              <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 mt-1.5 text-[11px] text-gray-500 dark:text-gray-400 tabular-nums">
                {WASH_TIER_OPTIONS.map((opt, idx) => (
                  <React.Fragment key={opt.tier}>
                    <span
                      className={
                        opt.tier === recommendedWashTier
                          ? 'font-semibold text-primary-700 dark:text-primary-300'
                          : ''
                      }
                    >
                      {opt.shortLabel}: {formatRub(opt.price)}
                    </span>
                    {idx < WASH_TIER_OPTIONS.length - 1 && (
                      <span aria-hidden="true" className="text-gray-300 dark:text-gray-600">·</span>
                    )}
                  </React.Fragment>
                ))}
              </div>
            )}
          </div>
        </label>

        {/* Expanded controls when checked */}
        {isChecked && selected && (
          <div className="px-3.5 pb-3.5 pt-2 border-t border-gray-200/70 dark:border-gray-700/70 space-y-2.5">
            {/* Diameter tier segmented switcher for Wash Complex */}
            {def.hasDiameterTiers && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-[11px] text-gray-500 dark:text-gray-400">
                  <span>Тариф по диаметру комплекта</span>
                  {detectedDiameter !== null && (
                    <span className="font-mono tabular-nums text-primary-700 dark:text-primary-300">
                      По шинам: R{detectedDiameter} ({recommendedWashTier.replace('-', '–')})
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-gray-100 dark:bg-gray-900/70 border border-gray-200/80 dark:border-gray-700/80">
                  {WASH_TIER_OPTIONS.map(opt => {
                    const isActive = activeTier === opt.tier;
                    return (
                      <button
                        key={opt.tier}
                        type="button"
                        onClick={() => handleTierChange(opt.tier)}
                        className={`py-1.5 px-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap tabular-nums ${
                          isActive
                            ? 'bg-white dark:bg-gray-800 text-gray-900 dark:text-white shadow-2xs border border-gray-200/80 dark:border-gray-600'
                            : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200'
                        }`}
                      >
                        {opt.shortLabel} · {opt.price} ₽
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Inline custom price adjustment for paid services */}
            {!def.isFree && (
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <span className="text-xs text-gray-600 dark:text-gray-300">
                  Стоимость в заказе
                </span>
                <div className="flex items-center gap-2">
                  {selected.isCustomPrice && (
                    <button
                      type="button"
                      onClick={() => handleResetPrice(def.id)}
                      className="text-[11px] font-medium text-primary-600 dark:text-primary-400 hover:underline whitespace-nowrap"
                    >
                      По прайсу ({formatRub(def.hasDiameterTiers ? WASH_PRICE_BY_TIER[recommendedWashTier] : def.defaultPrice)})
                    </button>
                  )}
                  <div className="relative w-28">
                    <input
                      type="number"
                      min={0}
                      step={50}
                      inputMode="numeric"
                      value={selected.price}
                      onChange={e => handlePriceChange(def.id, e.target.value)}
                      aria-label={`Цена услуги ${def.title}`}
                      className="block w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-right pr-7 pl-2.5 py-1.5 text-sm font-mono font-semibold tabular-nums text-gray-900 dark:text-white focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20"
                    />
                    <span className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center text-xs font-medium text-gray-400">
                      ₽
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Optional note for pickup / delivery / partner booking */}
            {def.supportsNote && (
              <input
                type="text"
                value={selected.note || ''}
                onChange={e => handleNoteChange(def.id, e.target.value)}
                placeholder={def.notePlaceholder || 'Комментарий к услуге...'}
                className="block w-full rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900/70 px-3 py-1.5 text-xs text-gray-900 dark:text-white placeholder:text-gray-400 focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20"
              />
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="pt-4 border-t border-gray-200/80 dark:border-gray-700/80 space-y-4">
      <div className="flex items-baseline justify-between gap-2 flex-wrap">
        <div>
          <h4 className="text-sm font-bold text-gray-900 dark:text-white">
            Дополнительные услуги и детейлинг
          </h4>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
            Прайс otelshin.ru · цену любой платной услуги можно скорректировать для заказа
          </p>
        </div>
        {selectedServices.length > 0 && (
          <div className="text-xs text-gray-600 dark:text-gray-300 tabular-nums whitespace-nowrap">
            Выбрано: <span className="font-semibold text-gray-900 dark:text-white">{selectedServices.length}</span>
            <span aria-hidden="true" className="mx-1.5 text-gray-300 dark:text-gray-600">·</span>
            Доплата: <span className="font-bold text-emerald-600 dark:text-emerald-400">{formatRub(servicesSum)}</span>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
        {/* Column 1: Detailing & Packing */}
        <div className="space-y-2.5">
          <div className="pb-1.5 border-b border-gray-100 dark:border-gray-800">
            <h5 className="text-xs font-bold text-gray-800 dark:text-gray-200">
              {SERVICE_CATEGORY_META.detailing.title}
            </h5>
            <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">
              {SERVICE_CATEGORY_META.detailing.subtitle}
            </p>
          </div>
          <div className="space-y-2.5">
            {detailingServices.map(renderServiceRow)}
          </div>
        </div>

        {/* Column 2: Pickup, Delivery & Safety */}
        <div className="space-y-2.5">
          <div className="pb-1.5 border-b border-gray-100 dark:border-gray-800">
            <h5 className="text-xs font-bold text-gray-800 dark:text-gray-200">
              {SERVICE_CATEGORY_META.logistics.title}
            </h5>
            <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">
              {SERVICE_CATEGORY_META.logistics.subtitle}
            </p>
          </div>
          <div className="space-y-2.5">
            {logisticsServices.map(renderServiceRow)}
          </div>
        </div>
      </div>
    </div>
  );
};
