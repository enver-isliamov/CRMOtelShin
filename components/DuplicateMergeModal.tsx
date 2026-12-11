import React, { useState, useEffect, useMemo } from 'react';

export interface DuplicateRecordItem {
  id: string;
  name: string;
  phone: string;
  contract: string;
  status?: string;
  is_archived: boolean;
  updated_at?: string | null;
  data: Record<string, any>;
}

export interface DuplicateGroupItem {
  key: string;
  reason: string;
  keep: DuplicateRecordItem;
  duplicates: DuplicateRecordItem[];
}

interface CompareFieldDef {
  key: string;
  label: string;
  isNumeric?: boolean;
}

const COMPARE_FIELDS: CompareFieldDef[] = [
  { key: 'Имя клиента', label: 'Имя клиента' },
  { key: 'Телефон', label: 'Телефон' },
  { key: 'Chat ID', label: 'Telegram Chat ID' },
  { key: 'Telegram Username', label: 'Telegram @username' },
  { key: 'Номер Авто', label: 'Номер авто' },
  { key: 'Адрес клиента', label: 'Адрес' },
  { key: 'Договор', label: 'Договор' },
  { key: 'Статус сделки', label: 'Статус сделки' },
  { key: 'Бренд_Модель', label: 'Бренд / модель' },
  { key: 'Размер шин', label: 'Размер шин' },
  { key: 'Сезон', label: 'Сезон' },
  { key: 'Кол-во шин', label: 'Кол-во шин', isNumeric: true },
  { key: 'Наличие дисков', label: 'Диски' },
  { key: 'DOT-код', label: 'DOT-код' },
  { key: 'Начало', label: 'Начало хранения' },
  { key: 'Срок', label: 'Срок (мес.)', isNumeric: true },
  { key: 'Окончание', label: 'Окончание хранения' },
  { key: 'Напомнить', label: 'Напомнить' },
  { key: 'Склад хранения', label: 'Склад' },
  { key: 'Ячейка', label: 'Ячейка' },
  { key: 'Цена за месяц', label: 'Цена / мес.', isNumeric: true },
  { key: 'Общая сумма', label: 'Общая сумма', isNumeric: true },
  { key: 'Долг', label: 'Долг', isNumeric: true },
  { key: 'Источник трафика', label: 'Источник' },
  { key: 'Услуга: Вывоз', label: 'Вывоз' },
  { key: 'Услуга: Мойка', label: 'Мойка' },
  { key: 'Услуга: Упаковка', label: 'Упаковка' },
];

function isEmpty(val: any): boolean {
  if (val === undefined || val === null) return true;
  if (typeof val === 'string') return val.trim() === '';
  if (Array.isArray(val)) return val.length === 0;
  return false;
}

function formatCellValue(val: any): string {
  if (isEmpty(val)) return '—';
  if (typeof val === 'boolean') return val ? 'Да' : 'Нет';
  if (Array.isArray(val)) return `${val.length} шт.`;
  return String(val);
}

function getPhotos(record: DuplicateRecordItem): string[] {
  const raw = record.data?.photoUrls;
  if (Array.isArray(raw)) return raw.filter(Boolean);
  if (typeof raw === 'string' && raw.trim()) {
    return raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}

interface DuplicateMergeModalProps {
  group: DuplicateGroupItem | null;
  groupIndex?: number;
  totalGroups?: number;
  isSubmitting: boolean;
  onClose: () => void;
  onSkip?: () => void;
  onResolve: (params: {
    groupKey: string;
    keepId: string;
    deleteIds: string[];
    mergedData: Record<string, any>;
    isArchived: boolean;
  }) => Promise<void>;
}

export const DuplicateMergeModal: React.FC<DuplicateMergeModalProps> = ({
  group,
  groupIndex = 0,
  totalGroups = 1,
  isSubmitting,
  onClose,
  onSkip,
  onResolve,
}) => {
  const records = useMemo<DuplicateRecordItem[]>(() => {
    if (!group) return [];
    return [group.keep, ...group.duplicates];
  }, [group]);

  const [primaryId, setPrimaryId] = useState<string>('');
  const [mergeMode, setMergeMode] = useState<'merge' | 'keep_only'>('merge');
  const [targetArchived, setTargetArchived] = useState<boolean>(false);
  const [fieldSourceByKey, setFieldSourceByKey] = useState<Record<string, string>>({});
  const [onlyDiffs, setOnlyDiffs] = useState<boolean>(false);

  // Initialize state whenever the active duplicate group changes
  useEffect(() => {
    if (!group || records.length === 0) return;
    const defaultPrimary = records[0];
    setPrimaryId(defaultPrimary.id);
    setMergeMode('merge');
    setTargetArchived(Boolean(defaultPrimary.is_archived));
    setOnlyDiffs(false);

    // Pre-populate smart field choices: take primary if non-empty, else first non-empty duplicate
    const initialSources: Record<string, string> = {};
    for (const field of COMPARE_FIELDS) {
      if (!isEmpty(defaultPrimary.data?.[field.key])) {
        initialSources[field.key] = defaultPrimary.id;
      } else {
        const donor = records.find((r) => !isEmpty(r.data?.[field.key]));
        initialSources[field.key] = donor ? donor.id : defaultPrimary.id;
      }
    }
    setFieldSourceByKey(initialSources);
  }, [group?.key]);

  // When user switches primary record, re-apply smart defaults
  const handleSelectPrimary = (newPrimaryId: string) => {
    setPrimaryId(newPrimaryId);
    const chosen = records.find((r) => r.id === newPrimaryId);
    if (!chosen) return;
    setTargetArchived(Boolean(chosen.is_archived));

    const nextSources: Record<string, string> = {};
    for (const field of COMPARE_FIELDS) {
      if (mergeMode === 'keep_only' || !isEmpty(chosen.data?.[field.key])) {
        nextSources[field.key] = newPrimaryId;
      } else {
        const donor = records.find((r) => !isEmpty(r.data?.[field.key]));
        nextSources[field.key] = donor ? donor.id : newPrimaryId;
      }
    }
    setFieldSourceByKey(nextSources);
  };

  const handleModeChange = (mode: 'merge' | 'keep_only') => {
    setMergeMode(mode);
    const chosen = records.find((r) => r.id === primaryId) || records[0];
    if (!chosen) return;

    const nextSources: Record<string, string> = {};
    for (const field of COMPARE_FIELDS) {
      if (mode === 'keep_only' || !isEmpty(chosen.data?.[field.key])) {
        nextSources[field.key] = chosen.id;
      } else {
        const donor = records.find((r) => !isEmpty(r.data?.[field.key]));
        nextSources[field.key] = donor ? donor.id : chosen.id;
      }
    }
    setFieldSourceByKey(nextSources);
  };

  const handlePickCell = (fieldKey: string, recordId: string) => {
    if (mergeMode !== 'merge') setMergeMode('merge');
    setFieldSourceByKey((prev) => ({ ...prev, [fieldKey]: recordId }));
  };

  // Build rows to display in comparison table
  const fieldRows = useMemo(() => {
    return COMPARE_FIELDS.map((field) => {
      const values = records.map((r) => r.data?.[field.key]);
      const normalized = values.map((v) => formatCellValue(v));
      const allEmpty = values.every((v) => isEmpty(v));
      const hasDiff = new Set(normalized).size > 1;
      const selectedRecordId = fieldSourceByKey[field.key] || primaryId;
      const selectedRec = records.find((r) => r.id === selectedRecordId) || records[0];
      const mergedValue = selectedRec ? selectedRec.data?.[field.key] : undefined;
      return {
        ...field,
        values,
        allEmpty,
        hasDiff,
        selectedRecordId,
        mergedValue,
      };
    }).filter((row) => !row.allEmpty && (!onlyDiffs || row.hasDiff));
  }, [records, fieldSourceByKey, primaryId, onlyDiffs]);

  const diffCount = useMemo(() => {
    return COMPARE_FIELDS.filter((field) => {
      const normalized = records.map((r) => formatCellValue(r.data?.[field.key]));
      return new Set(normalized).size > 1;
    }).length;
  }, [records]);

  const totalUniquePhotos = useMemo(() => {
    const set = new Set<string>();
    records.forEach((r) => getPhotos(r).forEach((p) => set.add(p)));
    return Array.from(set);
  }, [records]);

  const primaryPhotos = useMemo(() => {
    const primary = records.find((r) => r.id === primaryId);
    return primary ? getPhotos(primary) : [];
  }, [records, primaryId]);

  if (!group || records.length < 2) return null;

  const handleConfirm = async () => {
    const primary = records.find((r) => r.id === primaryId) || records[0];
    const deleteIds = records.filter((r) => r.id !== primary.id).map((r) => r.id);

    let mergedData: Record<string, any>;

    if (mergeMode === 'keep_only') {
      mergedData = { ...(primary.data || {}), id: primary.id };
    } else {
      mergedData = { ...(primary.data || {}) };

      // Apply user's field-by-field selection for all compared fields
      for (const field of COMPARE_FIELDS) {
        const srcId = fieldSourceByKey[field.key] || primary.id;
        const srcRec = records.find((r) => r.id === srcId);
        if (srcRec && srcRec.data && field.key in srcRec.data) {
          mergedData[field.key] = srcRec.data[field.key];
        }
      }

      // Fill any non-listed extra keys (like metadata, custom notes) if missing on primary
      for (const rec of records) {
        if (rec.id === primary.id) continue;
        const extra = rec.data || {};
        for (const [k, v] of Object.entries(extra)) {
          if (k === 'id' || k === 'photoUrls' || k === 'is_archived') continue;
          if (COMPARE_FIELDS.some((f) => f.key === k)) continue;
          if (isEmpty(mergedData[k]) && !isEmpty(v)) {
            mergedData[k] = v;
          }
        }
        // Merge metadata objects safely (preserve additionalServices, overdue adjustments, etc.)
        if (extra.metadata && typeof extra.metadata === 'object') {
          const baseMeta =
            mergedData.metadata && typeof mergedData.metadata === 'object'
              ? { ...mergedData.metadata }
              : {};
          for (const [mk, mv] of Object.entries(extra.metadata)) {
            if (isEmpty(baseMeta[mk]) && !isEmpty(mv)) {
              baseMeta[mk] = mv;
            }
          }
          mergedData.metadata = baseMeta;
        }
      }

      // Union all photos across merged duplicates
      if (totalUniquePhotos.length > 0) {
        mergedData.photoUrls = totalUniquePhotos;
      }

      mergedData.id = primary.id;
    }

    await onResolve({
      groupKey: group.key,
      keepId: primary.id,
      deleteIds,
      mergedData,
      isArchived: targetArchived,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/60 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl max-h-[90vh] flex flex-col rounded-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="px-5 py-4 border-b border-gray-200 dark:border-gray-800 flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-base font-bold text-gray-900 dark:text-white">
                Сравнение и объединение дублей
              </h3>
              {totalGroups > 1 && (
                <span className="text-xs font-mono text-gray-500 dark:text-gray-400 tabular-nums">
                  ({groupIndex + 1} из {totalGroups})
                </span>
              )}
            </div>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
              {group.reason} · Найдено записей: <strong className="text-gray-700 dark:text-gray-200">{records.length}</strong>
              {diffCount > 0 && (
                <>
                  {' · '}Различающихся полей: <strong className="text-amber-600 dark:text-amber-400">{diffCount}</strong>
                </>
              )}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
            aria-label="Закрыть"
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Mode & Controls Bar */}
        <div className="px-5 py-3 bg-gray-50/70 dark:bg-gray-950/50 border-b border-gray-200 dark:border-gray-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleModeChange('merge')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                mergeMode === 'merge'
                  ? 'bg-indigo-600 text-white border-indigo-600'
                  : 'bg-white dark:bg-gray-900 text-gray-700 dark:text-gray-300 border-gray-300 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800'
              }`}
            >
              Объединить данные (выбор по полям)
            </button>
            <button
              type="button"
              onClick={() => handleModeChange('keep_only')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                mergeMode === 'keep_only'
                  ? 'bg-indigo-600 text-white border-indigo-600'
                  : 'bg-white dark:bg-gray-900 text-gray-700 dark:text-gray-300 border-gray-300 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800'
              }`}
            >
              Оставить только выбранную запись
            </button>
          </div>

          <div className="flex items-center gap-3 text-xs">
            <label className="inline-flex items-center gap-1.5 cursor-pointer text-gray-600 dark:text-gray-300 select-none">
              <input
                type="checkbox"
                checked={onlyDiffs}
                onChange={(e) => setOnlyDiffs(e.target.checked)}
                className="rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
              />
              <span>Только различия ({diffCount})</span>
            </label>

            <div className="flex items-center gap-1 border-l border-gray-200 dark:border-gray-700 pl-3">
              <span className="text-gray-500 dark:text-gray-400">Итог:</span>
              <button
                type="button"
                onClick={() => setTargetArchived(false)}
                className={`px-2 py-1 rounded text-[11px] font-semibold transition-colors ${
                  !targetArchived
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                    : 'text-gray-500 hover:text-gray-800 dark:text-gray-400'
                }`}
              >
                Активен
              </button>
              <button
                type="button"
                onClick={() => setTargetArchived(true)}
                className={`px-2 py-1 rounded text-[11px] font-semibold transition-colors ${
                  targetArchived
                    ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                    : 'text-gray-500 hover:text-gray-800 dark:text-gray-400'
                }`}
              >
                Архив
              </button>
            </div>
          </div>
        </div>

        {/* Comparison Table */}
        <div className="flex-1 overflow-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="sticky top-0 z-10 bg-white dark:bg-gray-900 border-b border-gray-200 dark:border-gray-800">
              <tr>
                <th className="py-3 px-4 w-44 font-semibold text-gray-500 dark:text-gray-400 align-top">
                  Поле
                  {mergeMode === 'merge' && (
                    <div className="text-[10px] font-normal text-gray-400 mt-0.5">
                      Кликните ячейку, чтобы взять её значение
                    </div>
                  )}
                </th>

                {records.map((rec, idx) => {
                  const isPrimary = rec.id === primaryId;
                  return (
                    <th key={rec.id} className="py-3 px-3 min-w-[200px] align-top border-l border-gray-100 dark:border-gray-800">
                      <button
                        type="button"
                        onClick={() => handleSelectPrimary(rec.id)}
                        className={`w-full text-left p-2.5 rounded-lg border transition-colors ${
                          isPrimary
                            ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/30'
                            : 'border-gray-200 dark:border-gray-700 hover:border-gray-300 dark:hover:border-gray-600'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-gray-900 dark:text-white">
                            Запись #{idx + 1}
                          </span>
                          <span
                            className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                              rec.is_archived
                                ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                                : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                            }`}
                          >
                            {rec.is_archived ? 'Архив' : 'Активен'}
                          </span>
                        </div>
                        <div className="mt-1 font-mono text-[10px] text-gray-500 dark:text-gray-400 truncate">
                          ID: {rec.id}
                        </div>
                        <div className="mt-1.5 text-[11px] font-semibold">
                          {isPrimary ? (
                            <span className="text-indigo-600 dark:text-indigo-400">● Основная (останется)</span>
                          ) : (
                            <span className="text-rose-500 dark:text-rose-400">○ Будет удалена после переноса</span>
                          )}
                        </div>
                      </button>
                    </th>
                  );
                })}

                <th className="py-3 px-4 min-w-[190px] align-top border-l border-gray-200 dark:border-gray-800 bg-emerald-50/40 dark:bg-emerald-950/15">
                  <div className="font-bold text-emerald-800 dark:text-emerald-300">Итоговая карточка</div>
                  <div className="text-[10px] font-normal text-emerald-700/80 dark:text-emerald-400/80 mt-0.5">
                    {mergeMode === 'merge'
                      ? 'Объединённый результат'
                      : 'Копия основной записи'}
                  </div>
                </th>
              </tr>
            </thead>

            <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
              {fieldRows.length === 0 ? (
                <tr>
                  <td colSpan={records.length + 2} className="py-8 text-center text-gray-500 dark:text-gray-400">
                    Все заполненные поля у этих дублей полностью совпадают.
                  </td>
                </tr>
              ) : (
                fieldRows.map((row) => (
                  <tr
                    key={row.key}
                    className={
                      row.hasDiff
                        ? 'bg-amber-50/25 dark:bg-amber-950/10'
                        : 'hover:bg-gray-50/50 dark:hover:bg-gray-800/30'
                    }
                  >
                    <td className="py-2.5 px-4 font-medium text-gray-700 dark:text-gray-300">
                      <div className="flex items-center gap-1.5">
                        {row.hasDiff && (
                          <span
                            className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0"
                            title="Значения различаются"
                          />
                        )}
                        <span>{row.label}</span>
                      </div>
                    </td>

                    {records.map((rec, idx) => {
                      const val = row.values[idx];
                      const isSelected = row.selectedRecordId === rec.id;
                      const formatted = formatCellValue(val);
                      const empty = isEmpty(val);

                      return (
                        <td
                          key={rec.id}
                          onClick={() => handlePickCell(row.key, rec.id)}
                          className={`py-2.5 px-3 border-l border-gray-100 dark:border-gray-800 cursor-pointer transition-colors ${
                            row.isNumeric ? 'tabular-nums' : ''
                          } ${
                            isSelected
                              ? 'bg-indigo-50/80 dark:bg-indigo-950/35 text-indigo-950 dark:text-indigo-100 font-medium'
                              : empty
                              ? 'text-gray-400 dark:text-gray-600 hover:bg-gray-100/60 dark:hover:bg-gray-800/50'
                              : 'text-gray-700 dark:text-gray-300 hover:bg-gray-100/60 dark:hover:bg-gray-800/50'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="whitespace-pre-wrap break-words">{formatted}</span>
                            {isSelected && (
                              <span className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 shrink-0">
                                ✓
                              </span>
                            )}
                          </div>
                        </td>
                      );
                    })}

                    <td
                      className={`py-2.5 px-4 border-l border-gray-200 dark:border-gray-800 bg-emerald-50/30 dark:bg-emerald-950/10 font-medium text-gray-900 dark:text-gray-100 ${
                        row.isNumeric ? 'tabular-nums' : ''
                      }`}
                    >
                      <span className="whitespace-pre-wrap break-words">
                        {formatCellValue(row.mergedValue)}
                      </span>
                    </td>
                  </tr>
                ))
              )}

              {/* Photos summary row */}
              {totalUniquePhotos.length > 0 && (
                <tr className="border-t border-gray-200 dark:border-gray-800">
                  <td className="py-2.5 px-4 font-medium text-gray-700 dark:text-gray-300">
                    Фотографии
                  </td>
                  {records.map((rec) => {
                    const cnt = getPhotos(rec).length;
                    return (
                      <td
                        key={rec.id}
                        className="py-2.5 px-3 border-l border-gray-100 dark:border-gray-800 text-gray-600 dark:text-gray-300 tabular-nums"
                      >
                        {cnt > 0 ? `${cnt} фото` : '—'}
                      </td>
                    );
                  })}
                  <td className="py-2.5 px-4 border-l border-gray-200 dark:border-gray-800 bg-emerald-50/30 dark:bg-emerald-950/10 font-medium text-emerald-700 dark:text-emerald-300 tabular-nums">
                    {mergeMode === 'merge'
                      ? `${totalUniquePhotos.length} фото (все объединены)`
                      : `${primaryPhotos.length} фото (только из основной)`}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Modal Footer */}
        <div className="px-5 py-3.5 border-t border-gray-200 dark:border-gray-800 bg-gray-50/60 dark:bg-gray-950/50 flex flex-wrap items-center justify-between gap-3">
          <div className="text-[11px] text-gray-500 dark:text-gray-400">
            История, сообщения чата и заказы из удаляемых дублей автоматически привяжутся к основной карточке.
          </div>

          <div className="flex items-center gap-2 ml-auto">
            {onSkip && totalGroups > 1 && (
              <button
                type="button"
                onClick={onSkip}
                disabled={isSubmitting}
                className="px-3.5 py-2 rounded-lg text-xs font-medium border border-gray-300 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors disabled:opacity-50"
              >
                Пропустить
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-3.5 py-2 rounded-lg text-xs font-medium text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors disabled:opacity-50"
            >
              Отмена
            </button>

            <button
              type="button"
              onClick={handleConfirm}
              disabled={isSubmitting}
              className="px-4 py-2 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white transition-colors disabled:opacity-50"
            >
              {isSubmitting
                ? 'Сохранение...'
                : mergeMode === 'merge'
                ? `Объединить и удалить дубли (${records.length - 1})`
                : `Оставить выбранную и удалить (${records.length - 1})`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
