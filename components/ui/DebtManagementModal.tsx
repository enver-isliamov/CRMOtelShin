import React, { useState, useEffect, useMemo } from 'react';
import { Client, OrderServiceItem, OverdueChargeItem } from '../../types';
import { api, LocalCRMStorage } from '../../services/api';
import { extractClientServices, formatRub } from '../../utils/additionalServices';
import {
  buildClientWithDebtState,
  computeClientDebtBreakdown,
  formatOverduePeriod,
} from '../../utils/debtBilling';
import { XMarkIcon, CheckIcon } from '../icons/Icons';

interface DebtManagementModalProps {
  isOpen: boolean;
  onClose: () => void;
  client: Client;
  onDebtUpdated: (updatedClient: Client, message: string) => void;
}

export const DebtManagementModal: React.FC<DebtManagementModalProps> = ({
  isOpen,
  onClose,
  client,
  onDebtUpdated,
}) => {
  const initialBreakdown = useMemo(() => computeClientDebtBreakdown(client), [client]);

  const [baseDebt, setBaseDebt] = useState<number>(0);
  const [overdueCharges, setOverdueCharges] = useState<OverdueChargeItem[]>([]);
  const [services, setServices] = useState<OrderServiceItem[]>([]);
  const [reasonNote, setReasonNote] = useState<string>('');
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      const bd = computeClientDebtBreakdown(client);
      setBaseDebt(bd.baseContractDebt);
      setOverdueCharges(bd.overdueCharges.map(c => ({ ...c })));
      setServices(extractClientServices(client).map(s => ({ ...s })));
      setReasonNote('');
      setErrorMsg(null);
      setIsSaving(false);
    }
  }, [isOpen, client]);

  if (!isOpen) return null;

  const unpaidServices = services.filter(s => !s.isFree && s.price > 0 && s.isPaid === false);
  const nextOverdueDebt = overdueCharges
    .filter(c => c.status === 'unpaid')
    .reduce((sum, c) => sum + Math.max(0, Math.round(c.amount)), 0);
  const nextServicesDebt = unpaidServices.reduce((sum, s) => sum + s.price, 0);
  const nextTotalDebt = Math.max(0, Math.round(baseDebt)) + nextOverdueDebt + nextServicesDebt;

  const handleOverdueAmountChange = (id: string, rawVal: string) => {
    const val = rawVal === '' ? 0 : Math.max(0, Math.round(Number(rawVal) || 0));
    setOverdueCharges(prev =>
      prev.map(c =>
        c.id === id
          ? {
              ...c,
              amount: val,
              status: val === 0 ? 'waived' : c.status === 'waived' ? 'unpaid' : c.status,
              waivedAt: val === 0 ? new Date().toISOString() : undefined,
            }
          : c
      )
    );
  };

  const handleToggleOverdueWaive = (id: string) => {
    const nowIso = new Date().toISOString();
    setOverdueCharges(prev =>
      prev.map(c => {
        if (c.id !== id) return c;
        if (c.status === 'waived') {
          return {
            ...c,
            status: 'unpaid',
            amount: c.amount > 0 ? c.amount : c.baseAmount,
            waivedAt: undefined,
          };
        }
        return {
          ...c,
          status: 'waived',
          waivedAt: nowIso,
        };
      })
    );
  };

  const handleServicePriceChange = (id: string, rawVal: string) => {
    const val = rawVal === '' ? 0 : Math.max(0, Math.round(Number(rawVal) || 0));
    setServices(prev =>
      prev.map(s =>
        s.id === id
          ? {
              ...s,
              price: val,
              isCustomPrice: true,
              isPaid: val === 0 ? true : s.isPaid,
            }
          : s
      )
    );
  };

  const handleWaiveService = (id: string) => {
    setServices(prev =>
      prev.map(s =>
        s.id === id
          ? {
              ...s,
              price: 0,
              isPaid: true,
              isCustomPrice: true,
              note: s.note ? `${s.note} (списано)` : 'Списано менеджером',
            }
          : s
      )
    );
  };

  const handleWaiveAllDebt = () => {
    const nowIso = new Date().toISOString();
    setBaseDebt(0);
    setOverdueCharges(prev =>
      prev.map(c =>
        c.status === 'unpaid'
          ? { ...c, status: 'waived', waivedAt: nowIso, note: reasonNote || 'Списано менеджером' }
          : c
      )
    );
    setServices(prev =>
      prev.map(s =>
        !s.isFree && s.price > 0 && s.isPaid === false
          ? {
              ...s,
              isPaid: true,
              note: s.note ? `${s.note} (долг списан)` : 'Долг списан менеджером',
            }
          : s
      )
    );
  };

  const handleSave = async () => {
    if (isSaving) return;
    setIsSaving(true);
    setErrorMsg(null);

    try {
      const finalOverdue = overdueCharges.map(c =>
        c.status === 'waived' && reasonNote && !c.note ? { ...c, note: reasonNote } : c
      );

      // Keep total sum aligned with any change in debt due to write-offs / manual edits
      const debtDelta = nextTotalDebt - initialBreakdown.totalDebt;
      const nextTotalSum = Math.max(0, initialBreakdown.effectiveTotalSum + debtDelta);

      const updatedClient = buildClientWithDebtState(client, {
        baseContractDebt: baseDebt,
        overdueCharges: finalOverdue,
        services,
        totalSumOverride: nextTotalSum,
        debtNote: reasonNote.trim() || undefined,
      });

      await api.updateClient(updatedClient);

      const actionLabel =
        nextTotalDebt === 0 && initialBreakdown.totalDebt > 0
          ? 'Списание долга'
          : 'Корректировка долга';

      const details = [
        `Долг изменён: ${formatRub(initialBreakdown.totalDebt)} → ${formatRub(nextTotalDebt)}`,
        reasonNote.trim() ? `Причина: ${reasonNote.trim()}` : null,
      ]
        .filter(Boolean)
        .join(' · ');

      LocalCRMStorage.logHistory(client.id, 'Admin', actionLabel, details);

      onDebtUpdated(
        updatedClient,
        nextTotalDebt === 0
          ? 'Долг полностью списан (0 ₽)'
          : `Сумма долга обновлена: ${formatRub(nextTotalDebt)}`
      );
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Не удалось сохранить изменения долга');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-xl bg-white dark:bg-gray-900 rounded-t-2xl sm:rounded-2xl shadow-2xl border border-gray-200 dark:border-gray-800 max-h-[92vh] flex flex-col overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-gray-200 dark:border-gray-800 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h3 className="text-base font-bold text-gray-900 dark:text-white truncate">
              Управление долгом и списание
            </h3>
            <p className="text-xs text-gray-500 dark:text-gray-400 truncate mt-0.5">
              {client['Имя клиента']} · Договор #{client['Договор']}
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
        <div className="p-4 sm:p-5 overflow-y-auto space-y-4 flex-1">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs font-medium text-rose-700 dark:text-rose-300">
              {errorMsg}
            </div>
          )}

          {/* Quick Write-Off All Bar */}
          {nextTotalDebt > 0 && (
            <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200/80 dark:border-amber-800/70 flex items-center justify-between gap-3 flex-wrap">
              <div className="text-xs text-amber-900 dark:text-amber-200">
                Можно изменить сумму по отдельным статьям ниже или списать весь долг целиком.
              </div>
              <button
                type="button"
                onClick={handleWaiveAllDebt}
                className="px-3 py-1.5 rounded-lg bg-white dark:bg-gray-900 border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/40 text-xs font-bold transition-colors whitespace-nowrap"
              >
                Списать весь долг (0 ₽)
              </button>
            </div>
          )}

          {/* 1. Base Storage Contract Debt */}
          <div className="rounded-xl border border-gray-200 dark:border-gray-700/80 p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-gray-900 dark:text-white">
                  Основное хранение (договор)
                </div>
                <div className="text-[11px] text-gray-500 dark:text-gray-400">
                  {baseDebt === 0 ? 'Оплачено полностью' : 'Неоплаченный остаток по основному сроку'}
                </div>
              </div>
              <div className="flex items-center gap-2">
                {baseDebt > 0 && (
                  <button
                    type="button"
                    onClick={() => setBaseDebt(0)}
                    className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:underline whitespace-nowrap"
                  >
                    Списать
                  </button>
                )}
                <div className="relative w-28">
                  <input
                    type="number"
                    min={0}
                    step={50}
                    inputMode="numeric"
                    value={baseDebt}
                    onChange={e =>
                      setBaseDebt(e.target.value === '' ? 0 : Math.max(0, Math.round(Number(e.target.value) || 0)))
                    }
                    className="block w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-right pr-7 pl-2.5 py-1.5 text-sm font-mono font-semibold tabular-nums text-gray-900 dark:text-white focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20"
                  />
                  <span className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center text-xs text-gray-400">
                    ₽
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* 2. Overdue Monthly Charges */}
          <div className="rounded-xl border border-gray-200 dark:border-gray-700/80 overflow-hidden">
            <div className="px-3.5 py-2.5 bg-gray-50 dark:bg-gray-800/60 border-b border-gray-200/80 dark:border-gray-700/80 flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-gray-800 dark:text-gray-200">
                Просрочка хранения (после льготных 7 дн.)
              </span>
              <span className="text-xs font-mono tabular-nums font-bold text-gray-900 dark:text-white">
                {formatRub(nextOverdueDebt)}
              </span>
            </div>

            {overdueCharges.length === 0 ? (
              <div className="p-3.5 text-xs text-gray-500 dark:text-gray-400">
                {initialBreakdown.inGracePeriod
                  ? `Сейчас идёт льготный период (${initialBreakdown.graceDaysUsed} из 7 дн.). Автоначислений за просрочку нет.`
                  : 'Начислений за просрочку хранения нет.'}
              </div>
            ) : (
              <div className="divide-y divide-gray-100 dark:divide-gray-800">
                {overdueCharges.map(charge => {
                  const isPaid = charge.status === 'paid';
                  const isWaived = charge.status === 'waived';
                  return (
                    <div
                      key={charge.id}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-3 flex-wrap"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold text-gray-900 dark:text-white">
                          Месяц {charge.monthIndex} · {formatOverduePeriod(charge)}
                        </div>
                        <div className="text-[11px] mt-0.5 flex items-center gap-1.5 flex-wrap">
                          {isPaid ? (
                            <span className="font-medium text-emerald-600 dark:text-emerald-400">
                              Оплачено
                            </span>
                          ) : isWaived ? (
                            <span className="font-medium text-gray-500 dark:text-gray-400 line-through">
                              Списано (не начислится повторно)
                            </span>
                          ) : (
                            <span className="font-medium text-rose-600 dark:text-rose-400">
                              Не оплачено · тариф {formatRub(charge.baseAmount)}
                            </span>
                          )}
                        </div>
                      </div>

                      {!isPaid && (
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleToggleOverdueWaive(charge.id)}
                            className={`text-[11px] font-semibold hover:underline whitespace-nowrap ${
                              isWaived
                                ? 'text-primary-600 dark:text-primary-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {isWaived ? 'Вернуть' : 'Списать'}
                          </button>

                          <div className="relative w-24">
                            <input
                              type="number"
                              min={0}
                              step={50}
                              disabled={isWaived}
                              inputMode="numeric"
                              value={isWaived ? 0 : charge.amount}
                              onChange={e => handleOverdueAmountChange(charge.id, e.target.value)}
                              className="block w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 disabled:opacity-50 text-right pr-6 pl-2 py-1 text-xs font-mono font-semibold tabular-nums text-gray-900 dark:text-white focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20"
                            />
                            <span className="pointer-events-none absolute inset-y-0 right-2 flex items-center text-[11px] text-gray-400">
                              ₽
                            </span>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* 3. Unpaid Additional Services */}
          {unpaidServices.length > 0 && (
            <div className="rounded-xl border border-gray-200 dark:border-gray-700/80 overflow-hidden">
              <div className="px-3.5 py-2.5 bg-gray-50 dark:bg-gray-800/60 border-b border-gray-200/80 dark:border-gray-700/80 flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-gray-800 dark:text-gray-200">
                  Дополнительные услуги (в долг)
                </span>
                <span className="text-xs font-mono tabular-nums font-bold text-gray-900 dark:text-white">
                  {formatRub(nextServicesDebt)}
                </span>
              </div>
              <div className="divide-y divide-gray-100 dark:divide-gray-800">
                {unpaidServices.map(srv => (
                  <div
                    key={srv.id}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-3 flex-wrap"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-gray-900 dark:text-white truncate">
                        {srv.title}
                      </div>
                      {srv.note && (
                        <div className="text-[11px] text-gray-500 dark:text-gray-400 truncate">
                          {srv.note}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleWaiveService(srv.id)}
                        className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:underline whitespace-nowrap"
                      >
                        Списать
                      </button>
                      <div className="relative w-24">
                        <input
                          type="number"
                          min={0}
                          step={50}
                          inputMode="numeric"
                          value={srv.price}
                          onChange={e => handleServicePriceChange(srv.id, e.target.value)}
                          className="block w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-right pr-6 pl-2 py-1 text-xs font-mono font-semibold tabular-nums text-gray-900 dark:text-white focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20"
                        />
                        <span className="pointer-events-none absolute inset-y-0 right-2 flex items-center text-[11px] text-gray-400">
                          ₽
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Reason Note */}
          <div>
            <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">
              Комментарий / причина корректировки (для истории)
            </label>
            <input
              type="text"
              value={reasonNote}
              onChange={e => setReasonNote(e.target.value)}
              placeholder="Например: скидка постоянному клиенту, договорённость с руководителем..."
              className="block w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 px-3 py-2 text-xs text-gray-900 dark:text-white placeholder:text-gray-400 focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20"
            />
          </div>

          {/* Live Summary */}
          <div className="p-3.5 rounded-xl bg-gray-50 dark:bg-gray-800/60 border border-gray-200 dark:border-gray-700 flex items-center justify-between gap-3">
            <span className="text-xs font-semibold text-gray-600 dark:text-gray-300">
              Итоговый долг клиента
            </span>
            <div className="text-right font-mono tabular-nums">
              <span className="text-xs text-gray-400 mr-2 line-through">
                {initialBreakdown.totalDebt !== nextTotalDebt
                  ? formatRub(initialBreakdown.totalDebt)
                  : ''}
              </span>
              <span
                className={`text-base font-black ${
                  nextTotalDebt > 0
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {formatRub(nextTotalDebt)}
              </span>
            </div>
          </div>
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
            disabled={isSaving}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white text-xs sm:text-sm font-bold shadow-xs transition-all whitespace-nowrap"
          >
            <CheckIcon className="w-4 h-4" />
            <span>{isSaving ? 'Сохранение...' : 'Сохранить изменения'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
