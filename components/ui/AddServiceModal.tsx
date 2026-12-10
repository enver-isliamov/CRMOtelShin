import React, { useState, useMemo, useEffect } from 'react';
import {
  AdditionalServiceId,
  Client,
  OrderServiceItem,
  TireGroup,
  WashDiameterTier,
} from '../../types';
import {
  ADDITIONAL_SERVICES_CATALOG,
  SERVICE_CATEGORY_META,
  WASH_PRICE_BY_TIER,
  WASH_TIER_OPTIONS,
  buildLegacyServiceFlags,
  calculateServicesTotal,
  createOrderServiceItem,
  formatRub,
  getWashTierFromGroups,
  mergeServicesIntoMetadata,
} from '../../utils/additionalServices';
import { api, LocalCRMStorage } from '../../services/api';
import { XMarkIcon, CheckIcon } from '../icons/Icons';

interface AddServiceModalProps {
  isOpen: boolean;
  onClose: () => void;
  client: Client;
  existingServices: OrderServiceItem[];
  tireGroups: TireGroup[];
  onServicesAdded: (
    updatedClient: Client,
    addedItems: OrderServiceItem[],
    paymentMode: 'paid' | 'debt'
  ) => void;
}

export const AddServiceModal: React.FC<AddServiceModalProps> = ({
  isOpen,
  onClose,
  client,
  existingServices,
  tireGroups,
  onServicesAdded,
}) => {
  const [draftServices, setDraftServices] = useState<OrderServiceItem[]>([]);
  const [paymentMode, setPaymentMode] = useState<'paid' | 'debt'>('debt');
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const washInfo = useMemo(
    () => getWashTierFromGroups(tireGroups, null, client['Размер шин']),
    [tireGroups, client]
  );

  // Reset modal state whenever opened
  useEffect(() => {
    if (isOpen) {
      setDraftServices([]);
      setPaymentMode('debt');
      setErrorMsg(null);
      setIsSaving(false);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const findDraft = (serviceId: AdditionalServiceId) =>
    draftServices.find(s => s.serviceId === serviceId);

  const existingCountById = (serviceId: AdditionalServiceId) =>
    existingServices.filter(s => s.serviceId === serviceId).length;

  const handleToggle = (serviceId: AdditionalServiceId) => {
    const existing = findDraft(serviceId);
    if (existing) {
      setDraftServices(prev => prev.filter(s => s.serviceId !== serviceId));
      return;
    }
    const item = createOrderServiceItem(serviceId, {
      tier: serviceId === 'wash_complex' ? washInfo.tier : undefined,
      isCustomPrice: false,
    });
    setDraftServices(prev => [...prev, item]);
  };

  const handleTierChange = (tier: WashDiameterTier) => {
    const tierPrice = WASH_PRICE_BY_TIER[tier];
    setDraftServices(prev =>
      prev.map(s =>
        s.serviceId === 'wash_complex'
          ? {
              ...s,
              tier,
              title: `Комплекс «Мойка + Сушка + Чернение» (${tier.replace('-', '–')})`,
              defaultPrice: tierPrice,
              price: tierPrice,
              isCustomPrice: tier !== washInfo.tier,
            }
          : s
      )
    );
  };

  const handlePriceChange = (serviceId: AdditionalServiceId, rawVal: string) => {
    const parsed = rawVal === '' ? 0 : Math.max(0, Math.round(Number(rawVal) || 0));
    setDraftServices(prev =>
      prev.map(s =>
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

  const handleNoteChange = (serviceId: AdditionalServiceId, note: string) => {
    setDraftServices(prev =>
      prev.map(s =>
        s.serviceId === serviceId
          ? {
              ...s,
              note: note || undefined,
            }
          : s
      )
    );
  };

  const addedTotal = calculateServicesTotal(draftServices);
  const currentTotal = Number(client['Общая сумма'] || 0);
  const currentDebt = Number(client['Долг'] || 0);
  const nextTotal = currentTotal + addedTotal;
  const nextDebt = currentDebt + (addedTotal > 0 && paymentMode === 'debt' ? addedTotal : 0);

  const handleSave = async () => {
    if (draftServices.length === 0 || isSaving) return;
    setIsSaving(true);
    setErrorMsg(null);

    try {
      const nowIso = new Date().toISOString();
      const stampedItems: OrderServiceItem[] = draftServices.map(item => ({
        ...item,
        addedAt: nowIso,
        isPaid: item.isFree || item.price === 0 ? true : paymentMode === 'paid',
      }));

      const combinedServices = [...existingServices, ...stampedItems];
      const legacyFlags = buildLegacyServiceFlags(combinedServices);
      const updatedMetadata = mergeServicesIntoMetadata(client.metadata, combinedServices);

      // Update deal status only if debt increased on a previously paid order
      let nextStatus = client['Статус сделки'];
      if (addedTotal > 0 && paymentMode === 'debt' && nextStatus === 'Оплачено') {
        nextStatus = 'Частичная оплата';
      }

      const updatedClient: Client = {
        ...client,
        'Общая сумма': nextTotal,
        'Долг': nextDebt,
        'Статус сделки': nextStatus,
        'Услуга: Вывоз': legacyFlags['Услуга: Вывоз'],
        'Услуга: Мойка': legacyFlags['Услуга: Мойка'],
        'Услуга: Упаковка': legacyFlags['Услуга: Упаковка'],
        metadata: updatedMetadata,
      };

      await api.updateClient(updatedClient);

      // Log clear history record
      const summaryNames = stampedItems
        .map(s => `${s.title} (${s.isFree || s.price === 0 ? 'Бесплатно' : formatRub(s.price)})`)
        .join(', ');
      const payLabel =
        addedTotal === 0
          ? 'Бесплатно'
          : paymentMode === 'paid'
          ? 'Оплачено сразу'
          : 'Добавлено в долг';

      LocalCRMStorage.logHistory(
        client.id,
        'Admin',
        'Добавлены доп. услуги',
        `${summaryNames} · ${payLabel}`
      );

      onServicesAdded(updatedClient, stampedItems, paymentMode);
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Не удалось сохранить дополнительные услуги');
    } finally {
      setIsSaving(false);
    }
  };

  const detailingServices = ADDITIONAL_SERVICES_CATALOG.filter(s => s.category === 'detailing');
  const logisticsServices = ADDITIONAL_SERVICES_CATALOG.filter(s => s.category === 'logistics');

  const renderItem = (def: typeof ADDITIONAL_SERVICES_CATALOG[number]) => {
    const draft = findDraft(def.id);
    const isSelected = Boolean(draft);
    const alreadyCount = existingCountById(def.id);
    const activeTier = draft?.tier || washInfo.tier;
    const displayPrice = def.hasDiameterTiers
      ? (draft ? draft.price : WASH_PRICE_BY_TIER[washInfo.tier])
      : (draft ? draft.price : def.defaultPrice);

    return (
      <div
        key={def.id}
        className={`rounded-xl border transition-colors duration-150 ${
          isSelected
            ? 'border-primary-500 bg-primary-50/40 dark:bg-primary-950/25 dark:border-primary-500/80'
            : 'border-gray-200 dark:border-gray-700/80 bg-white dark:bg-gray-800/60 hover:border-gray-300 dark:hover:border-gray-600'
        }`}
      >
        <label className="flex items-start gap-3 p-3 cursor-pointer select-none min-h-[44px]">
          <input
            type="checkbox"
            checked={isSelected}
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
                {def.isFree ? 'Бесплатно' : formatRub(displayPrice)}
              </span>
            </div>
            <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 mt-0.5 text-xs text-gray-500 dark:text-gray-400">
              <span>{def.description}</span>
              {alreadyCount > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-medium text-primary-600 dark:text-primary-400 whitespace-nowrap">
                    Уже в заказе{alreadyCount > 1 ? ` (${alreadyCount})` : ''}
                  </span>
                </>
              )}
            </div>
          </div>
        </label>

        {isSelected && draft && (
          <div className="px-3 pb-3 pt-2 border-t border-gray-200/70 dark:border-gray-700/70 space-y-2.5">
            {def.hasDiameterTiers && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-gray-500 dark:text-gray-400">
                  <span>Тариф по диаметру</span>
                  {washInfo.detectedDiameter !== null && (
                    <span className="font-mono tabular-nums text-primary-700 dark:text-primary-300">
                      Шины клиента: R{washInfo.detectedDiameter}
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-gray-100 dark:bg-gray-900/70 border border-gray-200/80 dark:border-gray-700/80">
                  {WASH_TIER_OPTIONS.map(opt => (
                    <button
                      key={opt.tier}
                      type="button"
                      onClick={() => handleTierChange(opt.tier)}
                      className={`py-1.5 px-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap tabular-nums ${
                        activeTier === opt.tier
                          ? 'bg-white dark:bg-gray-800 text-gray-900 dark:text-white shadow-2xs border border-gray-200/80 dark:border-gray-600'
                          : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200'
                      }`}
                    >
                      {opt.shortLabel} · {opt.price} ₽
                    </button>
                  ))}
                </div>
              </div>
            )}

            {!def.isFree && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-gray-600 dark:text-gray-300">
                  Стоимость услуги
                </span>
                <div className="relative w-28">
                  <input
                    type="number"
                    min={0}
                    step={50}
                    inputMode="numeric"
                    value={draft.price}
                    onChange={e => handlePriceChange(def.id, e.target.value)}
                    className="block w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-right pr-7 pl-2.5 py-1.5 text-sm font-mono font-semibold tabular-nums text-gray-900 dark:text-white focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20"
                  />
                  <span className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center text-xs font-medium text-gray-400">
                    ₽
                  </span>
                </div>
              </div>
            )}

            {def.supportsNote && (
              <input
                type="text"
                value={draft.note || ''}
                onChange={e => handleNoteChange(def.id, e.target.value)}
                placeholder={def.notePlaceholder || 'Комментарий...'}
                className="block w-full rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900/70 px-3 py-1.5 text-xs text-gray-900 dark:text-white placeholder:text-gray-400 focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20"
              />
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-2xl bg-white dark:bg-gray-900 rounded-t-2xl sm:rounded-2xl shadow-2xl border border-gray-200 dark:border-gray-800 max-h-[92vh] flex flex-col overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-gray-200 dark:border-gray-800 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h3 className="text-base font-bold text-gray-900 dark:text-white truncate">
              Добавить услуги в заказ
            </h3>
            <p className="text-xs text-gray-500 dark:text-gray-400 truncate mt-0.5">
              {client['Имя клиента']} · Договор #{client['Договор']}
              {washInfo.detectedDiameter ? ` · R${washInfo.detectedDiameter}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-500 dark:text-gray-400 transition-colors shrink-0"
            aria-label="Закрыть"
          >
            <XMarkIcon className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-5 flex-1">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs font-medium text-rose-700 dark:text-rose-300">
              {errorMsg}
            </div>
          )}

          {/* Category 1 */}
          <div className="space-y-2.5">
            <div>
              <h4 className="text-xs font-bold text-gray-800 dark:text-gray-200">
                {SERVICE_CATEGORY_META.detailing.title}
              </h4>
              <p className="text-[11px] text-gray-500 dark:text-gray-400">
                {SERVICE_CATEGORY_META.detailing.subtitle}
              </p>
            </div>
            <div className="space-y-2">
              {detailingServices.map(renderItem)}
            </div>
          </div>

          {/* Category 2 */}
          <div className="space-y-2.5">
            <div>
              <h4 className="text-xs font-bold text-gray-800 dark:text-gray-200">
                {SERVICE_CATEGORY_META.logistics.title}
              </h4>
              <p className="text-[11px] text-gray-500 dark:text-gray-400">
                {SERVICE_CATEGORY_META.logistics.subtitle}
              </p>
            </div>
            <div className="space-y-2">
              {logisticsServices.map(renderItem)}
            </div>
          </div>

          {/* Payment mode prompt when paid services are selected */}
          {addedTotal > 0 && (
            <div className="pt-4 border-t border-gray-200 dark:border-gray-800 space-y-3">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs font-bold text-gray-800 dark:text-gray-200">
                  Как учесть оплату за новые услуги?
                </span>
                <span className="text-sm font-bold font-mono tabular-nums text-gray-900 dark:text-white">
                  + {formatRub(addedTotal)}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-gray-100 dark:bg-gray-800/80 border border-gray-200 dark:border-gray-700">
                <button
                  type="button"
                  onClick={() => setPaymentMode('paid')}
                  className={`py-2.5 px-3 rounded-lg text-xs font-bold transition-all text-center ${
                    paymentMode === 'paid'
                      ? 'bg-white dark:bg-gray-900 text-emerald-700 dark:text-emerald-400 shadow-xs border border-emerald-200 dark:border-emerald-800'
                      : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200'
                  }`}
                >
                  Оплачено сразу
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentMode('debt')}
                  className={`py-2.5 px-3 rounded-lg text-xs font-bold transition-all text-center ${
                    paymentMode === 'debt'
                      ? 'bg-white dark:bg-gray-900 text-amber-700 dark:text-amber-400 shadow-xs border border-amber-200 dark:border-amber-800'
                      : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200'
                  }`}
                >
                  Добавить в долг
                </button>
              </div>

              {/* Financial preview */}
              <div className="grid grid-cols-2 gap-3 p-3 rounded-xl bg-gray-50 dark:bg-gray-800/50 border border-gray-200/80 dark:border-gray-700/80 text-xs">
                <div>
                  <span className="text-gray-500 dark:text-gray-400 block">Сумма заказа</span>
                  <div className="mt-0.5 font-mono tabular-nums font-bold text-gray-900 dark:text-white">
                    {formatRub(currentTotal)} → {formatRub(nextTotal)}
                  </div>
                </div>
                <div>
                  <span className="text-gray-500 dark:text-gray-400 block">Долг клиента</span>
                  <div
                    className={`mt-0.5 font-mono tabular-nums font-bold ${
                      paymentMode === 'debt'
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-emerald-700 dark:text-emerald-400'
                    }`}
                  >
                    {paymentMode === 'debt'
                      ? `${formatRub(currentDebt)} → ${formatRub(nextDebt)}`
                      : `${formatRub(currentDebt)} (без изменений)`}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-5 py-3.5 bg-gray-50 dark:bg-gray-800/50 border-t border-gray-200 dark:border-gray-800 flex items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            className="px-4 py-2.5 rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-xs sm:text-sm font-semibold text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors whitespace-nowrap"
          >
            Отмена
          </button>

          <button
            type="button"
            onClick={handleSave}
            disabled={draftServices.length === 0 || isSaving}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white text-xs sm:text-sm font-bold shadow-xs transition-all whitespace-nowrap"
          >
            <CheckIcon className="w-4 h-4" />
            <span>
              {isSaving
                ? 'Сохранение...'
                : draftServices.length === 0
                ? 'Выберите услуги'
                : addedTotal > 0
                ? `Добавить (${draftServices.length}) · +${formatRub(addedTotal)}`
                : `Добавить (${draftServices.length}) · Бесплатно`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
