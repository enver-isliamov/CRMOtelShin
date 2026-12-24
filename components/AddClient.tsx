
import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { Client, OrderServiceItem, Settings, TireGroup, PRICE_BY_DIAMETER, DEFAULT_PRICE, parseDate } from '../types';
import { api } from '../services/api';
import { Button } from './ui/Button';
import { Toast } from './ui/Toast';
import { Input } from './ui/Input';
import { Card } from './ui/Card';
import { MultiTireInput } from './ui/MultiTireInput';
import { ImageUpload } from './ui/ImageUpload';
import { AdditionalServicesSelector } from './ui/AdditionalServicesSelector';
import {
    buildLegacyServiceFlags,
    calculateServicesTotal,
    extractClientServices,
    formatRub,
    formatServicesForTelegram,
    getWashTierFromGroups,
    mergeServicesIntoMetadata,
    WASH_PRICE_BY_TIER,
} from '../utils/additionalServices';

import { UserIcon, TireIcon, CreditCardIcon, ArrowLeftIcon, CheckIcon, PhoneIcon, MapPinIcon, ChatIcon, BanknotesIcon, WarehouseIcon, CalendarDaysIcon, CurrencyRubleIcon, QrCodeIcon } from './icons/Icons';
import { RussianCarPlateBadge } from './ui/CarPlateBadge';
import { TelegramQrScannerModal } from './ui/TelegramQrScannerModal';
import { normalizeTelegramUsername } from '../utils/debtBilling';
import { ParsedTelegramQr } from '../utils/telegramQrParser';

const SpinnerIcon: React.FC<{className?: string}> = ({ className="h-6 w-6" }) => <svg className={`animate-spin ${className}`} xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>;


const CheckboxPill: React.FC<{name: string; checked: boolean; onChange: (e: React.ChangeEvent<HTMLInputElement>) => void; label: React.ReactNode}> = ({ name, checked, onChange, label }) => (
    <label className="flex items-center space-x-3 p-3 bg-white dark:bg-gray-800/60 rounded-lg cursor-pointer border-2 border-gray-200 dark:border-gray-700 has-[:checked]:border-primary-500 has-[:checked]:bg-primary-50 dark:has-[:checked]:bg-primary-900/20 transition-all duration-200">
        <input type="checkbox" name={name} checked={checked} onChange={onChange} className="h-4 w-4 rounded border-gray-300 text-primary-600 focus:ring-primary-500" />
        <span className="text-sm font-medium text-gray-800 dark:text-gray-200">{label}</span>
    </label>
);

const ServiceCheckboxCard: React.FC<{
    name: string;
    checked: boolean;
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
    title: string;
    price: string;
    isFree?: boolean;
    icon: string;
}> = ({ name, checked, onChange, title, price, isFree, icon }) => (
    <label className={`
        relative flex items-center gap-3 p-3 sm:p-3.5 rounded-xl cursor-pointer border transition-all duration-150 select-none shadow-2xs
        ${checked
            ? 'bg-primary-50/70 border-primary-500 dark:bg-primary-950/40 dark:border-primary-500 ring-1 ring-primary-500/20'
            : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 hover:border-gray-300 dark:hover:border-gray-600'
        }
    `}>
        <input 
            type="checkbox" 
            name={name} 
            checked={checked} 
            onChange={onChange} 
            className="h-4 w-4 rounded border-gray-300 dark:border-gray-600 text-primary-600 focus:ring-primary-500" 
        />
        <div className="flex-1 min-w-0 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
                <span className="text-base select-none">{icon}</span>
                <span className="text-sm font-medium text-gray-900 dark:text-white truncate">
                    {title}
                </span>
            </div>
            <span className={`text-xs font-bold px-2 py-0.5 rounded-md flex-shrink-0 ${
                isFree 
                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800' 
                    : 'bg-gray-100 text-gray-800 dark:bg-gray-700 dark:text-gray-200'
            }`}>
                {price}
            </span>
        </div>
    </label>
);

const STORAGE_MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);

const formatDate = (date: any) => {
    if (!date) return '';
    const d = date instanceof Date ? date : new Date(date);
    if (isNaN(d.getTime())) return '';
    const tzOffset = d.getTimezoneOffset() * 60000;
    const localIsoDate = new Date(d.getTime() - tzOffset);
    return localIsoDate.toISOString().split('T')[0];
}

const generateContractNumber = () => {
    const now = new Date();
    const year = String(now.getFullYear()).slice(-2);
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    const hours = String(now.getHours()).padStart(2, '0');
    const minutes = String(now.getMinutes()).padStart(2, '0');
    const seconds = String(now.getSeconds()).padStart(2, '0');
    return `${year}${month}${day}-${hours}${minutes}${seconds}`;
}

const computeAutoMonthlyPrice = (
    tireGroups: TireGroup[],
    draftGroup: TireGroup | null
): { totalMonthlyPrice: number; totalTireCount: number; anyRims: boolean; combinedDot: string } => {
    const calcGroups = [...tireGroups];
    if (draftGroup && draftGroup.diameter) {
        const existingIdx = calcGroups.findIndex(g => g.id === draftGroup.id);
        if (existingIdx > -1) {
            calcGroups[existingIdx] = draftGroup;
        } else {
            calcGroups.push(draftGroup);
        }
    }

    let totalMonthlyPrice = 0;
    let totalTireCount = 0;
    let anyRims = false;
    let combinedDot = '';

    if (calcGroups.length > 0) {
        calcGroups.forEach(group => {
            totalTireCount += group.count;
            if (group.hasRims === 'Да') anyRims = true;

            const pricePerSet = PRICE_BY_DIAMETER[group.diameter] || DEFAULT_PRICE;
            const pricePerTire = pricePerSet / 4;

            let groupCost = pricePerTire * group.count;

            if (group.hasRims === 'Да') {
                groupCost += (100 / 4) * group.count;
            }

            totalMonthlyPrice += groupCost;

            if (group.dot) {
                combinedDot += `${group.brand} R${group.diameter}: ${group.dot}\n`;
            }
        });
    } else if (!draftGroup?.diameter) {
        totalTireCount = 4;
        totalMonthlyPrice = DEFAULT_PRICE;
    }

    return { totalMonthlyPrice, totalTireCount, anyRims, combinedDot };
};

const calculateAllFields = (
    baseData: Partial<Client>,
    tireGroups: TireGroup[],
    draftGroup: TireGroup | null,
    selectedServices: OrderServiceItem[],
    options?: { preserveManualPrice?: boolean }
): Partial<Client> => {
    const nextState = { ...baseData };

    // 1. Calculate dates (if Start date or Duration changes, which are in baseData)
    if (nextState['Начало'] && nextState['Срок']) {
        const startDate = new Date(nextState['Начало']);
        const storageMonths = Number(nextState['Срок']);
        
        if (!isNaN(startDate.getTime()) && storageMonths > 0) {
            const endDate = new Date(startDate);
            endDate.setMonth(startDate.getMonth() + storageMonths);
            nextState['Окончание'] = formatDate(endDate);
            
            const reminderDate = new Date(endDate);
            reminderDate.setDate(endDate.getDate() - 7);
            nextState['Напомнить'] = formatDate(reminderDate);
        }
    }
    
    // 2. Calculate Prices from Groups (or preserve manual/personal monthly rate)
    const storageMonths = Number(nextState['Срок']) || 0;
    const { totalMonthlyPrice, totalTireCount, anyRims, combinedDot } = computeAutoMonthlyPrice(tireGroups, draftGroup);

    const rawManualPrice = baseData['Цена за месяц'] as unknown;
    const effectiveMonthlyPrice = options?.preserveManualPrice
        ? (rawManualPrice === '' || rawManualPrice === undefined || rawManualPrice === null
            ? 0
            : Math.max(0, Number(rawManualPrice) || 0))
        : totalMonthlyPrice;

    nextState['Кол-во шин'] = totalTireCount;
    if (!options?.preserveManualPrice) {
        nextState['Цена за месяц'] = totalMonthlyPrice;
    }
    nextState['Наличие дисков'] = anyRims ? 'Да' : 'Нет';
    if (combinedDot) nextState['DOT-код'] = combinedDot.trim();

    // 3. Total Amount Calculation (Storage + Additional Services)
    const servicesTotal = calculateServicesTotal(selectedServices);
    const totalAmount = effectiveMonthlyPrice * storageMonths + servicesTotal;

    const legacyFlags = buildLegacyServiceFlags(selectedServices);
    nextState['Услуга: Вывоз'] = legacyFlags['Услуга: Вывоз'];
    nextState['Услуга: Мойка'] = legacyFlags['Услуга: Мойка'];
    nextState['Услуга: Упаковка'] = legacyFlags['Услуга: Упаковка'];

    nextState['Общая сумма'] = totalAmount;

    if (!nextState['Договор']) {
        nextState['Договор'] = generateContractNumber();
    }

    return nextState;
};

// Helper to deserialize existing client data into groups
const parseGroupsFromClient = (client?: Partial<Client>): TireGroup[] => {
    if (!client) return [];
    
    // 1. Try Metadata (Structured JSON) - Most reliable
    if (client.metadata) {
        try {
            const parsed = JSON.parse(client.metadata);
            if (parsed.groups && Array.isArray(parsed.groups)) {
                return parsed.groups;
            }
        } catch (e) {
            console.warn("Failed to parse metadata JSON", e);
        }
    }

    // 2. Try QR JSON - Fallback
    const qrData = client['Заказ - QR'] || '';
    const jsonMatch = qrData.match(/\|\|JSON:(.*)$/);
    if (jsonMatch) {
        try {
            const parsed = JSON.parse(jsonMatch[1]);
            if (parsed.groups && Array.isArray(parsed.groups)) {
                return parsed.groups;
            }
        } catch (e) {
            console.warn("Failed to parse legacy JSON groups", e);
        }
    }

    // 3. Smart String Parsing (For "2x 275/40R21 \n 2x ...")
    const sizeString = client['Размер шин'] || '';
    if (!sizeString) return [];

    const sizeLines = sizeString.split('\n').map(s => s.trim()).filter(Boolean);
    const brandLines = (client['Бренд_Модель'] || '').split('\n').map(s => s.trim()).filter(Boolean);
    
    // Attempt to map each line to a TireGroup
    return sizeLines.map((line, index) => {
        let count = 4; // Default
        
        // Check for "2x " prefix
        const countMatch = line.match(/^(\d+)x/i);
        if (countMatch) {
            count = parseInt(countMatch[1], 10);
        } else if (sizeLines.length > 1) {
            count = 2; // Heuristic: if multiple lines, likely 2 per line.
        }

        const sizeMatch = line.match(/(\d{3})\/?(\d{2})[R]?(\d{2})/i);
        const width = sizeMatch ? sizeMatch[1] : '';
        const profile = sizeMatch ? sizeMatch[2] : '';
        const diameter = sizeMatch ? sizeMatch[3] : '';

        // Try to match brand line-by-line, or use the first one for all
        let brandStr = brandLines[index] || brandLines[0] || '';
        let brand = 'Не указан';
        let model = '';
        
        if (brandStr) {
            const parts = brandStr.split(' ');
            brand = parts[0];
            model = parts.slice(1).join(' ');
        }

        return {
            id: `restored-${index}-${Date.now()}`,
            brand,
            model,
            width,
            profile,
            diameter,
            count: count,
            season: client['Сезон'] || 'Лето',
            hasRims: client['Наличие дисков'] || 'Нет',
            pricePerMonth:
                client['Цена за месяц'] !== undefined &&
                client['Цена за месяц'] !== null &&
                String(client['Цена за месяц']) !== ''
                    ? Math.max(0, Number(client['Цена за месяц']) || 0)
                    : DEFAULT_PRICE, 
            dot: '' 
        };
    });
};

const getInitialState = (mode: 'create' | 'edit' | 'reorder', sourceClient?: Client): Partial<Client> => {
    const currentMonth = new Date().getMonth(); 
    const defaultSeason = (currentMonth >= 10 || currentMonth <= 1) ? 'Лето' : 'Зима';
    // Generate a truly unique ID to avoid collision issues in React Key or List finding
    const uniqueId = `c${Date.now()}_${Math.floor(Math.random() * 1000)}`;

    const defaultOrderState: Partial<Client> = {
        'Склад хранения': 'AYU-46', 'Ячейка': '', 'Источник трафика': '', 'Заказ - QR': '', 'Бренд_Модель': '',
        'Кол-во шин': 4, 'Наличие дисков': 'Нет', 
        'Сезон': defaultSeason,
        'Срок': 6, 'Цена за месяц': DEFAULT_PRICE, 'Начало': formatDate(new Date()),
        'Статус сделки': 'На складе', 'Размер шин': '', 'Долг': 0,
        'DOT-код': '',
        'Услуга: Вывоз': false, 'Услуга: Мойка': false, 'Услуга: Упаковка': false,
        'photoUrls': [],
        'id': uniqueId,
        'metadata': '',
        'Договор': generateContractNumber()
    };
    
    if (mode === 'edit' && sourceClient) {
        // Prepare dates for HTML input type="date" (YYYY-MM-DD)
        const safeFormat = (dateVal: any) => {
            const parsed = parseDate(dateVal);
            return parsed ? formatDate(parsed) : '';
        };
        
        const rawPhone = String(sourceClient['Телефон'] || '');
        const phone = rawPhone.startsWith('+7') ? rawPhone.substring(2) : rawPhone;

        return {
            ...sourceClient,
            'Телефон': phone,
            'Начало': safeFormat(sourceClient['Начало']),
            'Окончание': safeFormat(sourceClient['Окончание']),
            'Напомнить': safeFormat(sourceClient['Напомнить']),
        };
    }

    if (mode === 'reorder' && sourceClient) {
        const rawPhone = String(sourceClient['Телефон'] || '');
        const phone = rawPhone.startsWith('+7') 
            ? rawPhone.substring(2) 
            : rawPhone;

        const clonedPhotos = Array.isArray(sourceClient.photoUrls) ? [...sourceClient.photoUrls] : [];

        return {
            ...defaultOrderState, 
            'Имя клиента': sourceClient['Имя клиента'],
            'Телефон': phone,
            'Адрес клиента': sourceClient['Адрес клиента'],
            'Chat ID': sourceClient['Chat ID'],
            'Telegram Username': sourceClient['Telegram Username'] || '',
            'Номер Авто': sourceClient['Номер Авто'],
            'Источник трафика': sourceClient['Источник трафика'],
            'Склад хранения': sourceClient['Склад хранения'] || defaultOrderState['Склад хранения'],
            'photoUrls': clonedPhotos,
            'metadata': sourceClient['metadata'] || ''
        };
    }
    
    return {
        ...defaultOrderState,
        'Имя клиента': '', 'Телефон': '', 'Адрес клиента': '', 'Chat ID': '', 'Telegram Username': '', 'Номер Авто': '',
    };
};

// --- Smart Duration Selector ---
const SmartDurationSelector: React.FC<{
    value: number;
    onChange: (val: number) => void;
    minimal?: boolean;
}> = ({ value, onChange, minimal = false }) => {
    const [isActive, setIsActive] = useState(false);
    const wrapperRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
                setIsActive(false);
            }
        };
        document.addEventListener("mousedown", handleClickOutside);
        return () => document.removeEventListener("mousedown", handleClickOutside);
    }, []);

    return (
        <div className="relative flex flex-col items-center group w-full" ref={wrapperRef}>
            {!minimal && <span className="text-[10px] uppercase text-gray-400 font-medium tracking-wider mb-1 select-none">Срок</span>}
            <button
                type="button"
                onClick={() => setIsActive(!isActive)}
                className={`w-full text-center font-medium transition-all duration-200 ${minimal ? 'text-lg text-gray-900 dark:text-white' : 'text-2xl sm:text-3xl font-black tracking-tight leading-none border-b-2 pb-1'} ${
                    isActive 
                    ? minimal ? '' : 'text-primary-600 border-primary-500 scale-110' 
                    : minimal ? '' : 'text-gray-800 dark:text-gray-100 border-transparent hover:border-gray-300 dark:hover:border-gray-600'
                }`}
            >
                {value}<span className={`text-gray-500 ${minimal ? 'text-sm font-normal ml-1' : 'text-sm font-normal ml-1'}`}>мес</span>
            </button>
            
            {isActive && (
                <div className={`
                    fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-[100] w-[90vw] max-w-[320px] 
                    sm:absolute sm:top-full sm:left-1/2 sm:-translate-x-1/2 sm:translate-y-0 sm:mt-2 sm:z-50 sm:w-[320px]
                    bg-white dark:bg-gray-800 rounded-xl shadow-2xl border border-gray-200 dark:border-gray-700 p-2 
                    animate-in fade-in zoom-in-95 duration-100
                `}>
                    <div className="grid grid-cols-4 gap-2 no-scrollbar">
                        {STORAGE_MONTHS.map((opt) => (
                            <button
                                key={opt}
                                type="button"
                                onClick={() => { onChange(opt); setIsActive(false); }}
                                className={`py-3 rounded-lg text-lg font-bold transition-colors ${
                                    value === opt
                                    ? 'bg-primary-600 text-white'
                                    : 'bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-200 hover:bg-primary-100 dark:hover:bg-primary-900/30'
                                }`}
                            >
                                {opt}
                            </button>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
}


export const AddClient: React.FC<{ 
    settings?: Settings, 
    onClientAdd: () => void,
    showToast: (msg: string, type: 'success' | 'error') => void 
}> = ({ settings, onClientAdd, showToast }) => {
    const location = useLocation();
    const navigate = useNavigate();
    
    // Determine Mode
    const clientToEdit = location.state?.clientToEdit as Client | undefined;
    const clientToReorder = location.state?.clientToReorder as Client | undefined;
    
    const mode: 'create' | 'edit' | 'reorder' = clientToEdit ? 'edit' : clientToReorder ? 'reorder' : 'create';
    const sourceClient = clientToEdit || clientToReorder;

    // State
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [tireGroups, setTireGroups] = useState<TireGroup[]>([]);
    const [draftGroup, setDraftGroup] = useState<TireGroup | null>(null);
    const [selectedServices, setSelectedServices] = useState<OrderServiceItem[]>([]);
    
    const [formData, setFormData] = useState<Partial<Client>>(() => {
        return getInitialState(mode, sourceClient);
    });
    
    const [isInitialized, setIsInitialized] = useState(false);
    const [isManualMonthlyPrice, setIsManualMonthlyPrice] = useState(false);
    const justLoadedRef = useRef(false);

    const autoMonthlyPrice = useMemo(
        () => computeAutoMonthlyPrice(tireGroups, draftGroup).totalMonthlyPrice,
        [tireGroups, draftGroup]
    );

    // Recommended wash tier auto-detected from entered tire groups
    const washInfo = useMemo(
        () => getWashTierFromGroups(tireGroups, draftGroup, formData['Размер шин']),
        [tireGroups, draftGroup, formData['Размер шин']]
    );

    // Auto-sync wash complex price/tier when tire diameter changes (unless user overrode price manually)
    useEffect(() => {
        setSelectedServices(prev => {
            const washIdx = prev.findIndex(s => s.serviceId === 'wash_complex');
            if (washIdx === -1) return prev;
            const currentWash = prev[washIdx];
            if (currentWash.isCustomPrice) return prev;
            const targetPrice = WASH_PRICE_BY_TIER[washInfo.tier];
            if (currentWash.tier === washInfo.tier && currentWash.price === targetPrice) return prev;

            const next = [...prev];
            next[washIdx] = {
                ...currentWash,
                tier: washInfo.tier,
                title: `Комплекс «Мойка + Сушка + Чернение» (${washInfo.tier.replace('-', '–')})`,
                defaultPrice: targetPrice,
                price: targetPrice,
            };
            return next;
        });
    }, [washInfo.tier]);

    // CRITICAL FIX: Reset form when switching between clients (e.g. creating new order for A then B)
    useEffect(() => {
        setFormData(getInitialState(mode, sourceClient));
        setTireGroups([]);
        setDraftGroup(null);
        setSelectedServices([]);
        setIsManualMonthlyPrice(false);
        setIsInitialized(false);
        justLoadedRef.current = false;
    }, [mode, sourceClient?.id]);

    useEffect(() => {
        // If we are editing or reordering, we try to restore tire groups from the source client
        if (sourceClient && tireGroups.length === 0 && !isInitialized) {
            const extractedGroups = parseGroupsFromClient(sourceClient);
            const restoredServices = mode === 'edit' ? extractClientServices(sourceClient) : [];
            if (restoredServices.length > 0) {
                setSelectedServices(restoredServices);
            }

            if (extractedGroups.length > 0) {
                setTireGroups(extractedGroups);
                
                if (mode === 'edit') {
                    // Preserve personal monthly price (including 0 RUB) if it differs from standard tariff
                    const autoPriceForClient = computeAutoMonthlyPrice(extractedGroups, null).totalMonthlyPrice;
                    const storedMonthly = Number(sourceClient['Цена за месяц']);
                    if (
                        sourceClient['Цена за месяц'] !== undefined &&
                        sourceClient['Цена за месяц'] !== null &&
                        (storedMonthly === 0 || storedMonthly !== autoPriceForClient)
                    ) {
                        setIsManualMonthlyPrice(true);
                    }
                    justLoadedRef.current = true;
                } else {
                    // For reorder, we want to recalc immediately based on the restored tires + new defaults
                    setFormData(prev => calculateAllFields(prev, extractedGroups, null, restoredServices));
                }
            } else if (mode === 'edit') {
                const storedMonthly = Number(sourceClient['Цена за месяц']);
                if (
                    sourceClient['Цена за месяц'] !== undefined &&
                    sourceClient['Цена за месяц'] !== null &&
                    (storedMonthly === 0 || storedMonthly !== DEFAULT_PRICE)
                ) {
                    setIsManualMonthlyPrice(true);
                }
                justLoadedRef.current = true;
            }
            
            // Restore description note if present in metadata
            if (sourceClient.metadata) {
                try {
                    const parsed = JSON.parse(sourceClient.metadata);
                    if (parsed.note) setDescription(parsed.note);
                } catch(e) {}
            }
            setIsInitialized(true);
        }
    }, [sourceClient, mode, isInitialized]);

    // Recalculate fields whenever tire groups, dates, monthly price, or additional services change
    useEffect(() => {
        // Skip recalculation if we just loaded the data in Edit mode (preserving existing DB values)
        if (justLoadedRef.current) {
            justLoadedRef.current = false;
            return;
        }

        setFormData(prev =>
            calculateAllFields(prev, tireGroups, draftGroup, selectedServices, {
                preserveManualPrice: isManualMonthlyPrice,
            })
        );
    }, [tireGroups, draftGroup, formData['Срок'], formData['Начало'], formData['Цена за месяц'], selectedServices, isManualMonthlyPrice]);

    const [description, setDescription] = useState('');
    const [filesToUpload, setFilesToUpload] = useState<File[]>([]);
    
    // Keep local toast for VALIDATION errors that prevent the process from starting
    const [validationToast, setValidationToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
    const [isResolvingTgUsername, setIsResolvingTgUsername] = useState(false);
    const [isQrScannerOpen, setIsQrScannerOpen] = useState(false);
    
    // Handlers
    const handleChange = useCallback((updates: Partial<Client>) => {
        setFormData(prev => ({ ...prev, ...updates }));
    }, []);

    const handleGroupsChange = useCallback((newGroups: TireGroup[]) => {
        setTireGroups(newGroups);
    }, []);
    
    const handleDraftChange = useCallback((newDraft: TireGroup | null) => {
        setDraftGroup(newDraft);
    }, []);

    const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
        const { name, value, type } = e.target;
        const isCheckbox = type === 'checkbox';
        const { checked } = isCheckbox ? (e.target as HTMLInputElement) : { checked: false };

        if (name === 'Цена за месяц') {
            setIsManualMonthlyPrice(true);
            const numericPrice = value === '' ? 0 : Math.max(0, Number(value) || 0);
            const months = Number(formData['Срок']) || 0;
            const servicesTotal = calculateServicesTotal(selectedServices);
            handleChange({
                'Цена за месяц': (value === '' ? '' : numericPrice) as any,
                'Общая сумма': numericPrice * months + servicesTotal,
            });
            return;
        }

        handleChange({ [name]: isCheckbox ? checked : value });
    };

    const handleCarNumberChange = (value: string) => {
        const formattedValue = value.toUpperCase().replace(/[^А-ЯA-Z0-9]/g, '');
        handleChange({ 'Номер Авто': formattedValue });
    };

    const handleResolveUsernameFromChatId = async () => {
        const chatId = String(formData['Chat ID'] || '').trim();
        if (!chatId || chatId === '0' || !/^\d+$/.test(chatId)) {
            setValidationToast({ message: 'Введите числовой Telegram Chat ID для поиска @username', type: 'error' });
            return;
        }
        setIsResolvingTgUsername(true);
        try {
            const res = await api.resolveTelegramUsername(chatId, sourceClient?.id);
            if (res.found && res.username) {
                handleChange({ 'Telegram Username': res.username });
                setValidationToast({ message: `Найден ${res.username}`, type: 'success' });
            } else {
                setValidationToast({
                    message: res.message || 'У пользователя в Telegram не указан @username',
                    type: 'error',
                });
            }
        } catch (err: any) {
            setValidationToast({
                message: err?.message || 'Не удалось получить @username из Telegram',
                type: 'error',
            });
        } finally {
            setIsResolvingTgUsername(false);
        }
    };

    const handleTelegramQrDetected = async (parsed: ParsedTelegramQr) => {
        const updates: Partial<Client> = {};
        const recognizedParts: string[] = [];

        if (parsed.chatId) {
            updates['Chat ID'] = parsed.chatId;
            recognizedParts.push(`ID ${parsed.chatId}`);
        }
        if (parsed.username) {
            updates['Telegram Username'] = parsed.username;
            recognizedParts.push(parsed.username);
        }
        if (parsed.phone && !String(formData['Телефон'] || '').trim()) {
            const localPhone = parsed.phone.startsWith('+7') ? parsed.phone.slice(2) : parsed.phone;
            updates['Телефон'] = localPhone;
            recognizedParts.push(parsed.phone);
        }
        if (parsed.name && !String(formData['Имя клиента'] || '').trim()) {
            updates['Имя клиента'] = parsed.name;
        }

        if (Object.keys(updates).length > 0) {
            handleChange(updates);
            setValidationToast({
                message: `QR распознан: ${recognizedParts.join(' · ')}`,
                type: 'success',
            });
        }

        // Case 1: QR gave numeric Chat ID without @username -> resolve @username via bot
        if (parsed.chatId && !parsed.username) {
            setIsResolvingTgUsername(true);
            try {
                const res = await api.resolveTelegramUsername(parsed.chatId, sourceClient?.id);
                if (res.found && res.username) {
                    handleChange({ 'Telegram Username': res.username });
                    setValidationToast({
                        message: `QR распознан: ID ${parsed.chatId} и ${res.username}`,
                        type: 'success',
                    });
                }
            } catch {
                // Silent fallback — Chat ID is already filled
            } finally {
                setIsResolvingTgUsername(false);
            }
            return;
        }

        // Case 2: QR gave @username (or phone) without numeric Chat ID -> search existing CRM/Telegram Chat ID
        if (!parsed.chatId && (parsed.username || parsed.phone || formData['Телефон'])) {
            setIsResolvingTgUsername(true);
            try {
                const res = await api.resolveTelegramChatId(
                    parsed.username,
                    parsed.phone || String(formData['Телефон'] || '')
                );
                if (res.found && res.chatId) {
                    handleChange({ 'Chat ID': res.chatId });
                    setValidationToast({
                        message: `QR распознан: ${parsed.username || parsed.phone || ''} и ID ${res.chatId}`,
                        type: 'success',
                    });
                } else if (parsed.username) {
                    setValidationToast({
                        message: `Заполнен ${parsed.username}. Chat ID подтянется сам, когда клиент напишет боту.`,
                        type: 'success',
                    });
                }
            } catch {
                // Non-fatal — @username is already filled
            } finally {
                setIsResolvingTgUsername(false);
            }
        }
    };

    const handleCancel = () => {
        if (mode === 'edit' && sourceClient) {
            navigate(`/clients/${sourceClient.id}`);
        } else {
            navigate('/clients');
        }
    };
    
    const formatManagerMessage = (client: Partial<Client>): string => {
        const startDate = client['Начало'] ? new Date(client['Начало']).toLocaleDateString('ru-RU') : '-';
        const endDate = client['Окончание'] ? new Date(client['Окончание']).toLocaleDateString('ru-RU') : '-';
        const formatCurrency = (val: number | undefined) => new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB', minimumFractionDigits: 0 }).format(val || 0);
        
        let tiresDetails = '';
        if (tireGroups.length > 0) {
            tiresDetails = tireGroups.map((g, i) => {
                const rimText = g.hasRims === 'Да' ? 'Есть' : 'Нет';
                const dotText = g.dot ? `\nDOT: ${g.dot}` : '';
                return `<b>📦 Группа ${i + 1}:</b>
${g.count}шт • ${g.brand} ${g.model}
Размер: <b>${g.width}/${g.profile} R${g.diameter}</b>
Сезон: ${g.season} | Диски: ${rimText}${dotText}`;
            }).join('\n\n');
        } else {
            tiresDetails = (client['Заказ - QR'] || '').split('||JSON:')[0];
        }

        const servicesBlock = formatServicesForTelegram(selectedServices);
        const servicesLine = servicesBlock ? `\n\n<b>Дополнительные услуги:</b>\n${servicesBlock}` : '';

        const title = mode === 'edit' ? '✏️ ИЗМЕНЕНИЕ ЗАКАЗА' : '✅✅✅ НОВЫЙ ЗАКАЗ ✅✅✅';

        return `
<b>${title}</b>
${mode === 'reorder' ? '<i>(повторный заказ клиента)</i>\n' : ''}
👤 <b>${client['Имя клиента']}</b>
📞 <code>${client['Телефон']}</code>
🚗 ${client['Номер Авто']}
${client['Адрес клиента'] ? `📍 ${client['Адрес клиента']}` : ''}

- - - - - <b>ШИНЫ И ДИСКИ</b> - - - - -
<blockquote>${tiresDetails}
${servicesLine}</blockquote>
- - - - - - - - - - - - - -
🏭 <b>Склад:</b> ${client['Склад хранения']} ${client['Ячейка'] ? `/ ${client['Ячейка']}` : ''}
🗓 <b>Хранение:</b> ${client['Срок']} мес.
(${startDate} ➝ ${endDate})
- - - - - - - - - - - - - -
💰 <b>Итого:</b> ${formatCurrency(client['Общая сумма'])}
(Тариф: ${formatCurrency(client['Цена за месяц'])}/мес)
${Number(client['Долг']) > 0 ? `❗️ <b>Долг:</b> ${formatCurrency(client['Долг'])}` : ''}
- - - - - - - - - - - - - -
📑 <b>Договор:</b> ${client['Договор']}

<i>Приём и хранение осуществляется на условиях публичной оферты otelshin.ru/dogovor</i>
`.trim().replace(/^\s+/gm, '');
    };
    
    const handleSubmit = async (e?: React.FormEvent) => {
        if (e) e.preventDefault();
        
        if (isSubmitting) return;

        // 1. Validation (Blocking UI)
        if (!formData['Имя клиента']?.trim()) {
            setValidationToast({ message: 'Укажите ФИО клиента!', type: 'error' });
            return;
        }

        if (tireGroups.length === 0) {
             setValidationToast({ message: 'Добавьте хотя бы одну группу шин в заказ!', type: 'error' });
             return;
        }

        setIsSubmitting(true);

        // 2. Prepare Payload (Blocking UI)
        const normalizedMonthly = Math.max(0, Number(formData['Цена за месяц']) || 0);
        const normalizedDebt = Math.max(0, Number(formData['Долг']) || 0);
        const normalizedTotal = Math.max(0, Number(formData['Общая сумма']) || 0);
        let dataForSubmission: Partial<Client> = {
            ...formData,
            'Цена за месяц': normalizedMonthly,
            'Долг': normalizedDebt,
            'Общая сумма': normalizedTotal,
        };
        if (!dataForSubmission.id) {
             dataForSubmission.id = `c${Date.now()}_${Math.floor(Math.random() * 1000)}`;
        }
        
        let phone = String(dataForSubmission['Телефон'] || '').trim();
        if (phone && !phone.startsWith('+7')) {
            dataForSubmission['Телефон'] = '+7' + phone;
        }
        
        const brands = Array.from(new Set(tireGroups.map(g => {
            const b = g.brand === 'Не указан' ? '' : g.brand;
            return `${b} ${g.model}`.trim();
        }))).filter(Boolean);
        dataForSubmission['Бренд_Модель'] = brands.join('\n');

        const sizes = tireGroups.map(g => `${g.count}x ${g.width}/${g.profile}R${g.diameter}`);
        dataForSubmission['Размер шин'] = sizes.join('\n');

        const readableDesc = tireGroups.map(g => {
            const brandStr = g.brand === 'Не указан' ? '' : g.brand;
            return `${g.count}x ${brandStr} ${g.model} ${g.width}/${g.profile}R${g.diameter}`.replace(/\s+/g, ' ').trim();
        }).join('\n');
        
        let fullReadable = readableDesc;
        if (description) fullReadable += `\n>> ${description}`;

        dataForSubmission['Заказ - QR'] = fullReadable;

        const legacyFlags = buildLegacyServiceFlags(selectedServices);
        dataForSubmission['Услуга: Вывоз'] = legacyFlags['Услуга: Вывоз'];
        dataForSubmission['Услуга: Мойка'] = legacyFlags['Услуга: Мойка'];
        dataForSubmission['Услуга: Упаковка'] = legacyFlags['Услуга: Упаковка'];

        dataForSubmission.metadata = mergeServicesIntoMetadata(
            dataForSubmission.metadata,
            selectedServices,
            { groups: tireGroups, note: description }
        );

        if (!dataForSubmission['DOT-код']) {
             dataForSubmission['DOT-код'] = tireGroups.map(g => g.dot).filter(Boolean).join(' / ');
        }

        const cleanTgUsername = normalizeTelegramUsername(dataForSubmission['Telegram Username']);
        dataForSubmission['Telegram Username'] = cleanTgUsername ? `@${cleanTgUsername}` : '';
        
        // 3. Initiate Background Process
        showToast('Сохранение запущено в фоне...', 'success');
        
        // Navigate immediately
        if (mode === 'edit' && sourceClient) {
            navigate(`/clients/${sourceClient.id}`);
        } else {
            navigate('/clients');
        }

        // 4. Run Async Operations (Fire & Forget)
        (async () => {
            try {
                // Step A: Upload Files
                const uploadedUrls: string[] = [];
                if (filesToUpload.length > 0) {
                    for (const file of filesToUpload) {
                        const { fileUrl } = await api.uploadFile(file, dataForSubmission);
                        uploadedUrls.push(fileUrl);
                    }
                }

                const existingUrls = formData.photoUrls || sourceClient?.photoUrls || [];
                const finalClientData = { 
                    ...dataForSubmission,
                    photoUrls: [...new Set([...existingUrls, ...uploadedUrls])]
                };

                // Step B: Save to DB
                if (mode === 'edit') {
                    await api.updateClient(finalClientData as Client);
                } else if (mode === 'reorder' && sourceClient) {
                    await api.reorderClient(sourceClient.id, finalClientData);
                } else {
                    await api.addClient(finalClientData);
                }

                // Step C: Refresh & Notify Success
                onClientAdd(); // Trigger global refresh in App.tsx
                showToast('Успешно сохранено!', 'success');

                // Step D: Send Telegram Notifications (Optional, Skip for Edit to be non-intrusive)
                if (mode !== 'edit' && settings) {
                    const allRecipientIds = [
                        ...(settings.adminIds?.split(',').map(id => id.trim()).filter(Boolean) || []),
                        ...(settings.managerIds?.split(',').map(id => id.trim()).filter(Boolean) || [])
                    ];
                    const uniqueIds = [...new Set(allRecipientIds)];

                    if (uniqueIds.length > 0) {
                        const message = formatManagerMessage(finalClientData);
                        Promise.all(uniqueIds.map(id => api.sendMessage(id, message))).catch(console.error);
                    }
                }

            } catch (error: any) {
                console.error("Background Save Error:", error);
                // User is already on another page, but the global toast will show this error.
                showToast(`Ошибка сохранения: ${error.message}`, 'error');
            } finally {
                setIsSubmitting(false);
            }
        })();
    };
    
    const pageTitle = formData['Имя клиента'] || 'Новый Клиент';
    
    const modeDescription = mode === 'edit' 
        ? 'Редактирование профиля' 
        : mode === 'reorder' 
            ? 'Создание нового заказа' 
            : 'Добавление нового клиента';

    return (
        <div className="flex flex-col h-full bg-gray-100 dark:bg-gray-950">
            {validationToast && <Toast message={validationToast.message} type={validationToast.type} onClose={() => setValidationToast(null)} />}
            
            {/* Sticky Header with Back Button (Same refined style as ClientDetailsPage) */}
            <header className="sticky top-0 z-40 bg-white/95 dark:bg-gray-900/95 backdrop-blur-md border-b border-gray-200 dark:border-gray-800 px-3 sm:px-4 py-2.5 shadow-xs">
                <div className="max-w-5xl mx-auto flex items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                        <button 
                            type="button"
                            onClick={handleCancel} 
                            className="p-1.5 -ml-1 rounded-xl hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-600 dark:text-gray-300 transition-colors shrink-0"
                            title="Назад"
                        >
                            <ArrowLeftIcon className="w-5 h-5" />
                        </button>

                        <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                                <h1 className="text-sm sm:text-base font-black text-gray-900 dark:text-white leading-snug truncate">
                                    {pageTitle}
                                </h1>
                                <span className="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-primary-50 text-primary-700 dark:bg-primary-950/60 dark:text-primary-300 border border-primary-200 dark:border-primary-800 whitespace-nowrap shadow-2xs">
                                    {modeDescription}
                                </span>
                            </div>
                        </div>
                    </div>

                    {/* Right side: Car plate badge (if entered) + Save CTA */}
                    <div className="flex items-center gap-2 shrink-0">
                        {formData['Номер Авто'] && (
                            <div className="hidden sm:block">
                                <RussianCarPlateBadge plate={formData['Номер Авто']} />
                            </div>
                        )}
                        <button
                            type="button"
                            onClick={() => handleSubmit()}
                            disabled={isSubmitting}
                            className="inline-flex items-center justify-center gap-1.5 py-2 px-3.5 sm:px-4 rounded-xl bg-primary-600 hover:bg-primary-700 active:scale-98 text-white font-bold text-xs sm:text-sm shadow-xs transition-all disabled:opacity-50 min-h-[38px]"
                            title="Сохранить заказ"
                        >
                            {isSubmitting ? (
                                <SpinnerIcon className="w-4 h-4 text-white" />
                            ) : (
                                <CheckIcon className="w-4 h-4 text-white" />
                            )}
                            <span className="hidden xs:inline">{mode === 'edit' ? 'Сохранить' : 'Создать заказ'}</span>
                        </button>
                    </div>
                </div>
            </header>

            <div className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8">
                <form onSubmit={handleSubmit} className="space-y-6 max-w-5xl mx-auto pb-6">
                    
                    {/* ENHANCED CONTACT DETAILS CARD */}
                    <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-xs border border-gray-200/80 dark:border-gray-700/80 overflow-hidden transition-all">
                        
                        {/* Header with Contract Number Badge & User Icon */}
                        <div className="px-4 sm:px-6 py-4 bg-gradient-to-r from-gray-50/80 via-white to-gray-50/80 dark:from-gray-800/80 dark:via-gray-800 dark:to-gray-800/80 border-b border-gray-100 dark:border-gray-700 flex flex-wrap items-center justify-between gap-3">
                            <div className="flex items-center gap-3">
                                <div className="p-2.5 rounded-xl bg-primary-50 dark:bg-primary-950/60 text-primary-600 dark:text-primary-400 border border-primary-100 dark:border-primary-900 shadow-2xs shrink-0">
                                    <UserIcon className="w-5 h-5" />
                                </div>
                                <div>
                                    <h3 className="text-base sm:text-lg font-extrabold text-gray-900 dark:text-white leading-tight">
                                        Контактные данные клиента
                                    </h3>
                                    <p className="text-xs text-gray-500 dark:text-gray-400">
                                        Основные реквизиты, автомобиль и способы связи
                                    </p>
                                </div>
                            </div>

                            {/* Pinned Contract Pill */}
                            <div className="flex items-center gap-2">
                                <span className="text-[11px] font-bold uppercase text-gray-400 hidden sm:inline">Договор:</span>
                                <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gray-100/90 dark:bg-gray-900/60 border border-gray-200 dark:border-gray-700 font-mono shadow-2xs">
                                    <span className="text-primary-600 dark:text-primary-400 font-black text-xs">#</span>
                                    <span className="text-xs sm:text-sm font-bold text-gray-800 dark:text-gray-200 tracking-tight">
                                        {formData['Договор']}
                                    </span>
                                </div>
                            </div>
                        </div>

                        {/* Card Content with Grouped Fields */}
                        <div className="p-4 sm:p-6 space-y-5">
                            
                            {/* SECTION 1: ОСНОВНЫЕ РЕКВИЗИТЫ (ФИО + ТЕЛЕФОН) */}
                            <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                                
                                {/* 1. ФИО КЛИЕНТА (Col span 7 on desktop) */}
                                <div className="md:col-span-7">
                                    <label className="block text-xs font-bold uppercase tracking-wider text-gray-600 dark:text-gray-300 mb-1.5 flex items-center justify-between">
                                        <span className="flex items-center gap-1.5">
                                            <span>ФИО Клиента</span>
                                            <span className="text-rose-500 font-black">*</span>
                                        </span>
                                        <span className="text-[10px] font-normal text-gray-400 lowercase">обязательно</span>
                                    </label>
                                    <div className="relative">
                                        <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-gray-400">
                                            <UserIcon className="w-4 h-4" />
                                        </div>
                                        <input
                                            type="text"
                                            name="Имя клиента"
                                            value={formData['Имя клиента']}
                                            onChange={handleInputChange}
                                            placeholder="Иванов Иван Иванович"
                                            required
                                            className="block w-full rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50/50 dark:bg-gray-900/40 text-gray-900 dark:text-white py-2.5 pl-10 pr-3.5 text-sm placeholder:text-gray-400 focus:bg-white dark:focus:bg-gray-800 focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 transition-all font-medium"
                                        />
                                    </div>
                                </div>

                                {/* 2. ТЕЛЕФОН (Col span 5 on desktop) */}
                                <div className="md:col-span-5">
                                    <label className="block text-xs font-bold uppercase tracking-wider text-gray-600 dark:text-gray-300 mb-1.5 flex items-center gap-1.5">
                                        <PhoneIcon className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                                        <span>Телефон</span>
                                    </label>
                                    <div className="relative">
                                        <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none">
                                            <span className="text-xs font-bold text-gray-500 dark:text-gray-400 bg-gray-200/60 dark:bg-gray-700/60 px-1.5 py-0.5 rounded">
                                                +7
                                            </span>
                                        </div>
                                        <input
                                            type="tel"
                                            name="Телефон"
                                            value={formData['Телефон']}
                                            onChange={handleInputChange}
                                            placeholder="(999) 000-00-00"
                                            className="block w-full rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50/50 dark:bg-gray-900/40 text-gray-900 dark:text-white py-2.5 pl-12 pr-3.5 text-sm font-mono placeholder:text-gray-400 focus:bg-white dark:focus:bg-gray-800 focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 transition-all font-medium"
                                        />
                                    </div>
                                </div>

                            </div>

                            {/* SECTION 2: АВТОМОБИЛЬ И TELEGRAM */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 pt-1">
                                
                                {/* 3. ГОСНОМЕР АВТО С REAL-TIME ПРЕВЬЮ НОМЕРА */}
                                <div>
                                    <div className="flex items-center justify-between mb-1.5 min-h-[22px]">
                                        <label className="block text-xs font-bold uppercase tracking-wider text-gray-600 dark:text-gray-300 flex items-center gap-1.5">
                                            <span>🚗 Госномер Авто</span>
                                        </label>
                                        {/* Real-time Russian Plate Preview */}
                                        {formData['Номер Авто'] && (
                                            <RussianCarPlateBadge plate={formData['Номер Авто']} />
                                        )}
                                    </div>
                                    <div className="relative">
                                        <input
                                            type="text"
                                            name="Номер Авто"
                                            value={formData['Номер Авто']}
                                            onChange={(e) => handleCarNumberChange(e.target.value)}
                                            placeholder="А123ВС777"
                                            maxLength={10}
                                            className="block w-full rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50/50 dark:bg-gray-900/40 text-gray-900 dark:text-white py-2.5 px-3.5 text-sm font-mono font-bold tracking-wider placeholder:text-gray-400 uppercase focus:bg-white dark:focus:bg-gray-800 focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 transition-all"
                                        />
                                    </div>
                                    <span className="text-[10px] text-gray-400 mt-1 block">
                                        Буквы (А, В, Е, К, М, Н, О, Р, С, Т, У, Х) и цифры региона
                                    </span>
                                </div>

                                {/* 4. TELEGRAM CHAT ID */}
                                <div>
                                    <label className="block text-xs font-bold uppercase tracking-wider text-gray-600 dark:text-gray-300 mb-1.5 flex items-center justify-between min-h-[22px]">
                                        <span className="flex items-center gap-1.5">
                                            <ChatIcon className="w-3.5 h-3.5 text-blue-500" />
                                            <span>Telegram Chat ID</span>
                                        </span>
                                        <span className="text-[10px] text-blue-600 dark:text-blue-400 font-medium">для бота и чеков</span>
                                    </label>
                                    <div className="relative">
                                        <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-blue-500">
                                            <span className="font-bold text-xs">#</span>
                                        </div>
                                        <input
                                            type="text"
                                            name="Chat ID"
                                            value={formData['Chat ID']}
                                            onChange={handleInputChange}
                                            placeholder="123456789"
                                            className="block w-full rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50/50 dark:bg-gray-900/40 text-gray-900 dark:text-white py-2.5 pl-8 pr-10 text-sm font-mono placeholder:text-gray-400 focus:bg-white dark:focus:bg-gray-800 focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 transition-all font-medium"
                                        />
                                        <button
                                            type="button"
                                            onClick={() => setIsQrScannerOpen(true)}
                                            className="absolute inset-y-0 right-0 pr-2.5 flex items-center text-blue-500 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300 transition-colors"
                                            title="Сканировать QR-код из камеры или галереи"
                                            aria-label="Сканировать QR-код Telegram"
                                        >
                                            <QrCodeIcon className="w-4 h-4" />
                                        </button>
                                    </div>
                                    <span className="text-[10px] text-gray-400 mt-1 block">
                                        ID для бота или нажмите иконку QR для сканирования
                                    </span>
                                </div>

                                {/* 4B. TELEGRAM @USERNAME */}
                                <div>
                                    <div className="flex items-center justify-between mb-1.5 min-h-[22px] gap-1">
                                        <label className="block text-xs font-bold uppercase tracking-wider text-gray-600 dark:text-gray-300 flex items-center gap-1">
                                            <span>Telegram @username</span>
                                        </label>
                                        {/^\d+$/.test(String(formData['Chat ID'] || '').trim()) && String(formData['Chat ID'] || '').trim() !== '0' && (
                                            <button
                                                type="button"
                                                onClick={handleResolveUsernameFromChatId}
                                                disabled={isResolvingTgUsername}
                                                className="text-[10px] font-semibold text-sky-600 dark:text-sky-400 hover:underline disabled:opacity-50"
                                            >
                                                {isResolvingTgUsername ? 'Поиск...' : 'Получить по Chat ID'}
                                            </button>
                                        )}
                                    </div>
                                    <div className="relative">
                                        <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-sky-500">
                                            <span className="font-bold text-xs">@</span>
                                        </div>
                                        <input
                                            type="text"
                                            name="Telegram Username"
                                            value={String(formData['Telegram Username'] || '').replace(/^@+/, '')}
                                            onChange={(e) => {
                                                const raw = e.target.value.replace(/^@+/, '').trim();
                                                handleChange({ 'Telegram Username': raw ? `@${raw}` : '' });
                                            }}
                                            placeholder="username"
                                            className="block w-full rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50/50 dark:bg-gray-900/40 text-gray-900 dark:text-white py-2.5 pl-8 pr-3.5 text-sm font-mono placeholder:text-gray-400 focus:bg-white dark:focus:bg-gray-800 focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 transition-all font-medium"
                                        />
                                    </div>
                                    <span className="text-[10px] text-gray-400 mt-1 block">
                                        Открывает личный чат по t.me/username без переписки
                                    </span>
                                </div>

                            </div>

                            {/* SECTION 3: АДРЕС И ИСТОЧНИК ТРАФИКА */}
                            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 pt-1">
                                
                                {/* 5. АДРЕС КЛИЕНТА (Col span 7 on desktop) */}
                                <div className="md:col-span-7">
                                    <label className="block text-xs font-bold uppercase tracking-wider text-gray-600 dark:text-gray-300 mb-1.5 flex items-center gap-1.5">
                                        <MapPinIcon className="w-3.5 h-3.5 text-rose-500" />
                                        <span>Адрес клиента</span>
                                    </label>
                                    <div className="relative">
                                        <input
                                            type="text"
                                            name="Адрес клиента"
                                            value={formData['Адрес клиента']}
                                            onChange={handleInputChange}
                                            placeholder="Город, улица, дом, квартира / бокс"
                                            className="block w-full rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50/50 dark:bg-gray-900/40 text-gray-900 dark:text-white py-2.5 px-3.5 text-sm placeholder:text-gray-400 focus:bg-white dark:focus:bg-gray-800 focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 transition-all font-medium"
                                        />
                                    </div>
                                    <span className="text-[10px] text-gray-400 mt-1 block">
                                        Используется для курьера и услуги «Вывоз шин»
                                    </span>
                                </div>

                                {/* 6. ИСТОЧНИК ТРАФИКА С БЫСТРЫМИ ЧИПАМИ (Col span 5 on desktop) */}
                                <div className="md:col-span-5">
                                    <label className="block text-xs font-bold uppercase tracking-wider text-gray-600 dark:text-gray-300 mb-1.5 flex items-center justify-between">
                                        <span>Источник трафика</span>
                                        <span className="text-[10px] font-normal text-gray-400">откуда клиент</span>
                                    </label>
                                    <input
                                        type="text"
                                        name="Источник трафика"
                                        value={formData['Источник трафика']}
                                        onChange={handleInputChange}
                                        placeholder="Авито, Яндекс, Рекомендация..."
                                        className="block w-full rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50/50 dark:bg-gray-900/40 text-gray-900 dark:text-white py-2.5 px-3.5 text-sm placeholder:text-gray-400 focus:bg-white dark:focus:bg-gray-800 focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 transition-all font-medium"
                                    />
                                    {/* Fast Chip Suggestions */}
                                    <div className="flex items-center gap-1.5 mt-2 flex-wrap">
                                        {['Авито', 'Сайт', 'Рекомендация', 'Постоянный', '2ГИС / Карты'].map(tag => (
                                            <button
                                                key={tag}
                                                type="button"
                                                onClick={() => handleChange({ 'Источник трафика': tag })}
                                                className={`text-[10px] font-semibold px-2 py-0.5 rounded-md border transition-all ${
                                                    formData['Источник трафика'] === tag
                                                        ? 'bg-primary-50 dark:bg-primary-950/60 text-primary-700 dark:text-primary-300 border-primary-300 dark:border-primary-800'
                                                        : 'bg-gray-100/80 dark:bg-gray-800 text-gray-600 dark:text-gray-400 border-transparent hover:border-gray-300 dark:hover:border-gray-700'
                                                }`}
                                            >
                                                {tag}
                                            </button>
                                        ))}
                                    </div>
                                </div>

                            </div>

                        </div>
                    </div>

                    <Card 
                        title="Шины и Услуги" 
                        actions={
                            <div className="flex items-center gap-2">
                                {Number(formData['Кол-во шин'] || 0) > 0 && (
                                    <span className="text-xs font-semibold px-2 py-0.5 rounded-md bg-primary-50 dark:bg-primary-950/40 text-primary-700 dark:text-primary-300 border border-primary-200 dark:border-primary-800">
                                        {formData['Кол-во шин']} шт
                                    </span>
                                )}
                                <TireIcon className="text-gray-400"/>
                            </div>
                        }
                    >
                        <div className="space-y-6">
                            <MultiTireInput 
                                groups={tireGroups}
                                onGroupsChange={handleGroupsChange}
                                onDraftChange={handleDraftChange}
                            />
                            
                            <div>
                                <label htmlFor="description" className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1.5">
                                    Описание состояния и дефектов
                                </label>
                                <textarea
                                    id="description"
                                    value={description}
                                    onChange={(e) => setDescription(e.target.value)}
                                    rows={3}
                                    placeholder="Особые отметки: глубина протектора, латки, износ, состояние шипов, царапины на дисках..."
                                    className="block w-full rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 shadow-2xs focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 py-2.5 px-3 text-sm dark:text-white placeholder:text-gray-400 dark:placeholder:text-gray-500 transition-colors"
                                />
                            </div>
                            
                            <ImageUpload 
                                onFilesChange={setFilesToUpload} 
                                existingPhotos={formData.photoUrls || []}
                                onRemoveExisting={(urlToRemove) => setFormData(prev => ({
                                    ...prev,
                                    photoUrls: (prev.photoUrls || []).filter(u => u !== urlToRemove)
                                }))}
                            />

                            <AdditionalServicesSelector
                                selectedServices={selectedServices}
                                onChange={setSelectedServices}
                                recommendedWashTier={washInfo.tier}
                                detectedDiameter={washInfo.detectedDiameter}
                            />
                        </div>
                    </Card>

                    {/* ENHANCED FINANCES, WAREHOUSE & DATES CARD */}
                    <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-xs border border-gray-200/80 dark:border-gray-700/80 overflow-hidden transition-all">
                        {/* Card Header */}
                        <div className="px-4 sm:px-6 py-4 bg-gradient-to-r from-emerald-50/60 via-white to-gray-50/80 dark:from-emerald-950/20 dark:via-gray-800 dark:to-gray-800/80 border-b border-gray-100 dark:border-gray-700 flex flex-wrap items-center justify-between gap-3">
                            <div className="flex items-center gap-3">
                                <div className="w-9 h-9 rounded-xl bg-emerald-500/10 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-400 flex items-center justify-center font-bold shadow-2xs">
                                    <BanknotesIcon className="w-5 h-5" />
                                </div>
                                <div>
                                    <h3 className="text-base font-bold text-gray-900 dark:text-white leading-tight">
                                        Финансы, склад и сроки
                                    </h3>
                                    <p className="text-xs text-gray-500 dark:text-gray-400">
                                        Сроки договора, размещение на складе и расчет стоимости
                                    </p>
                                </div>
                            </div>

                            {/* Header Live Total Badge */}
                            <div className="flex items-center gap-2">
                                <div className="text-right px-3 py-1.5 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/50 border border-emerald-200/70 dark:border-emerald-800/60 shadow-2xs">
                                    <span className="text-[10px] uppercase font-bold text-emerald-700 dark:text-emerald-300 tracking-wider block">
                                        Итого к оплате
                                    </span>
                                    <span className="text-base sm:text-lg font-black text-emerald-700 dark:text-emerald-300 leading-tight">
                                        {new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB', minimumFractionDigits: 0 }).format(formData['Общая сумма'] || 0)}
                                    </span>
                                </div>
                            </div>
                        </div>

                        <div className="p-4 sm:p-6 space-y-6">
                            {/* SECTION 1: STORAGE PERIOD & DATES */}
                            <div className="space-y-3">
                                <div className="flex items-center justify-between flex-wrap gap-2">
                                    <span className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400 flex items-center gap-1.5">
                                        <CalendarDaysIcon className="w-4 h-4 text-primary-500" />
                                        Период и даты хранения
                                    </span>
                                    {/* Quick chips for duration */}
                                    <div className="flex items-center gap-1.5">
                                        <span className="text-xs text-gray-400 hidden sm:inline">Быстрый выбор:</span>
                                        {[1, 6, 7, 12].map(months => (
                                            <button
                                                key={months}
                                                type="button"
                                                onClick={() => handleChange({ 'Срок': months })}
                                                className={`px-2 py-0.5 text-xs font-semibold rounded-md border transition-all ${
                                                    Number(formData['Срок']) === months
                                                        ? 'bg-primary-600 text-white border-primary-600 shadow-2xs'
                                                        : 'bg-gray-50 dark:bg-gray-800 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-gray-700 hover:border-primary-400'
                                                }`}
                                            >
                                                {months} {months === 1 ? 'мес' : months < 5 ? 'мес' : 'мес'}
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                                    <Input 
                                        label="Дата начала" 
                                        name="Начало" 
                                        type="date" 
                                        value={formData['Начало']} 
                                        onChange={handleInputChange} 
                                    />
                                    
                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">
                                            Срок хранения
                                        </label>
                                        <div className="relative h-[46px] flex items-center justify-start px-3 rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 shadow-xs transition-all hover:border-primary-500 focus-within:ring-2 focus-within:ring-primary-500">
                                            <SmartDurationSelector 
                                                value={Number(formData['Срок'])} 
                                                onChange={(val) => handleChange({ 'Срок': val })} 
                                                minimal={true}
                                            />
                                        </div>
                                    </div>

                                    <Input 
                                        label="Дата окончания" 
                                        name="Окончание" 
                                        type="date" 
                                        value={formData['Окончание']} 
                                        readOnly 
                                        className="bg-gray-50 dark:bg-gray-800/60 cursor-not-allowed text-gray-600 dark:text-gray-300 font-medium"
                                        helperText="Рассчитывается автоматически"
                                    />

                                    <Input 
                                        label="Дата напоминания" 
                                        name="Напомнить" 
                                        type="date" 
                                        value={formData['Напомнить']} 
                                        readOnly 
                                        className="bg-gray-50 dark:bg-gray-800/60 cursor-not-allowed text-gray-600 dark:text-gray-300 font-medium"
                                        helperText="За 7 дней до окончания"
                                    />
                                </div>
                            </div>

                            <hr className="border-gray-100 dark:border-gray-700/80" />

                            {/* SECTION 2: WAREHOUSE PLACEMENT & DEAL STATUS */}
                            <div className="space-y-3">
                                <span className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400 flex items-center gap-1.5">
                                    <WarehouseIcon className="w-4 h-4 text-primary-500" />
                                    Размещение на складе и статус
                                </span>

                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
                                    <div>
                                        <Input 
                                            label="Склад хранения" 
                                            name="Склад хранения" 
                                            value={formData['Склад хранения']} 
                                            onChange={handleInputChange} 
                                            placeholder="AYU-46" 
                                        />
                                        {/* Quick warehouse chips */}
                                        <div className="flex items-center gap-1.5 mt-1.5">
                                            <span className="text-[11px] text-gray-400">Частые:</span>
                                            {['AYU-46', 'Основной', 'Склад-2'].map(wh => (
                                                <button
                                                    key={wh}
                                                    type="button"
                                                    onClick={() => handleChange({ 'Склад хранения': wh })}
                                                    className="text-[11px] px-1.5 py-0.5 rounded bg-gray-100 dark:bg-gray-700/60 text-gray-600 dark:text-gray-300 hover:text-primary-600 transition-colors"
                                                >
                                                    {wh}
                                                </button>
                                            ))}
                                        </div>
                                    </div>

                                    <div>
                                        <Input 
                                            label="Складская ячейка" 
                                            name="Ячейка" 
                                            value={formData['Ячейка']} 
                                            onChange={handleInputChange} 
                                            placeholder="E-43" 
                                            helperText="Назначается мастером склада"
                                        />
                                    </div>

                                    <div>
                                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">
                                            Статус сделки
                                        </label>
                                        <select 
                                            name="Статус сделки" 
                                            value={formData['Статус сделки']} 
                                            onChange={handleInputChange} 
                                            className="block w-full rounded-md border-gray-300 shadow-xs focus:border-primary-500 focus:ring-primary-500 py-2.5 px-3 dark:bg-gray-800 dark:border-gray-600 dark:text-white font-medium transition-colors"
                                        >
                                            <option>На складе</option>
                                            <option>Без оплаты</option>
                                            <option>Частичная оплата</option>
                                            <option>Оплачено</option>
                                            <option>Завершено</option>
                                        </select>

                                        {/* Status quick switch buttons */}
                                        <div className="flex items-center gap-1 mt-1.5 flex-wrap">
                                            {[
                                                { label: 'Оплачено', status: 'Оплачено', dot: 'bg-emerald-500' },
                                                { label: 'В долг', status: 'Без оплаты', dot: 'bg-amber-500' },
                                                { label: 'На складе', status: 'На складе', dot: 'bg-blue-500' },
                                            ].map(item => (
                                                <button
                                                    key={item.status}
                                                    type="button"
                                                    onClick={() => handleChange({ 'Статус сделки': item.status })}
                                                    className={`inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-md border transition-colors ${
                                                        formData['Статус сделки'] === item.status
                                                            ? 'border-primary-500 bg-primary-50/60 dark:bg-primary-950/40 text-primary-700 dark:text-primary-300 font-bold'
                                                            : 'border-gray-200 dark:border-gray-700 text-gray-500 dark:text-gray-400 hover:border-gray-300'
                                                    }`}
                                                >
                                                    <span className={`w-1.5 h-1.5 rounded-full ${item.dot}`}></span>
                                                    <span>{item.label}</span>
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                </div>
                            </div>

                            <hr className="border-gray-100 dark:border-gray-700/80" />

                            {/* SECTION 3: ITEMIZED BREAKDOWN & PRICING */}
                            <div className="bg-gradient-to-br from-gray-50/90 via-emerald-50/20 to-gray-50/80 dark:from-gray-900/50 dark:via-emerald-950/10 dark:to-gray-900/50 rounded-xl p-4 sm:p-5 border border-emerald-100/70 dark:border-emerald-900/30 space-y-4">
                                <div className="flex items-center justify-between border-b border-gray-200/60 dark:border-gray-700/60 pb-3">
                                    <div className="flex items-center gap-2">
                                        <CurrencyRubleIcon className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                                        <h4 className="text-sm font-bold text-gray-900 dark:text-white uppercase tracking-wider">
                                            Расчёт стоимости и смета
                                        </h4>
                                    </div>
                                    <span className="text-xs text-gray-500 dark:text-gray-400">
                                        {formData['Срок']} мес. хранения
                                    </span>
                                </div>

                                {/* Line items */}
                                <div className="space-y-2 text-sm text-gray-700 dark:text-gray-300">
                                    <div className="flex justify-between items-center py-1 border-b border-gray-100/80 dark:border-gray-800/80">
                                        <span className="flex items-center gap-1.5">
                                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                                            <span>Хранение ({formData['Срок']} мес. × {formData['Цена за месяц'] || 0} ₽)</span>
                                        </span>
                                        <span className="font-semibold text-gray-900 dark:text-white">
                                            {new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB', minimumFractionDigits: 0 }).format(
                                                (Number(formData['Цена за месяц']) || 0) * (Number(formData['Срок']) || 0)
                                            )}
                                        </span>
                                    </div>

                                    {formData['Наличие дисков'] === 'Да' && (
                                        <div className="flex justify-between items-center py-1 border-b border-gray-100/80 dark:border-gray-800/80 text-xs text-gray-500 dark:text-gray-400">
                                            <span className="pl-3">↳ Колёса в сборе с дисками</span>
                                            <span className="text-emerald-600 dark:text-emerald-400 font-medium">включено в тариф (+25 ₽/мес за колесо)</span>
                                        </div>
                                    )}

                                    {selectedServices.map(srv => (
                                        <div
                                            key={srv.id}
                                            className="flex justify-between items-baseline gap-3 py-1.5 border-b border-gray-100/80 dark:border-gray-800/80"
                                        >
                                            <div className="min-w-0">
                                                <span className="text-gray-800 dark:text-gray-200 font-medium">
                                                    {srv.title}
                                                </span>
                                                {srv.note && (
                                                    <span className="block text-xs text-gray-500 dark:text-gray-400 truncate">
                                                        {srv.note}
                                                    </span>
                                                )}
                                            </div>
                                            {srv.isFree || srv.price === 0 ? (
                                                <span className="font-semibold text-emerald-600 dark:text-emerald-400 text-xs whitespace-nowrap shrink-0">
                                                    Бесплатно
                                                </span>
                                            ) : (
                                                <span className="font-semibold text-gray-900 dark:text-white font-mono tabular-nums whitespace-nowrap shrink-0">
                                                    + {formatRub(srv.price)}
                                                </span>
                                            )}
                                        </div>
                                    ))}
                                </div>

                                {/* Big Total Banner */}
                                <div className="p-3.5 sm:p-4 rounded-xl bg-white dark:bg-gray-800 border border-emerald-200/80 dark:border-emerald-800/60 shadow-2xs flex flex-wrap items-center justify-between gap-3">
                                    <div>
                                        <span className="text-xs uppercase font-bold text-gray-500 dark:text-gray-400 block tracking-wider">
                                            Итоговая сумма договора
                                        </span>
                                        <span className="text-xs text-gray-400 dark:text-gray-500">
                                            Включает весь срок хранения и выбранные услуги
                                        </span>
                                    </div>
                                    <div className="text-right">
                                        <span className="text-2xl sm:text-3xl font-black text-emerald-600 dark:text-emerald-400 leading-none">
                                            {new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB', minimumFractionDigits: 0 }).format(formData['Общая сумма'] || 0)}
                                        </span>
                                    </div>
                                </div>

                                {/* Price Adjustments & Debt Controls */}
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                                    <div>
                                        <Input 
                                            label="Цена за месяц, ₽" 
                                            name="Цена за месяц" 
                                            type="number" 
                                            min={0}
                                            inputMode="numeric" 
                                            value={formData['Цена за месяц'] ?? 0} 
                                            onChange={handleInputChange}
                                            onBlur={() => {
                                                if ((formData['Цена за месяц'] as unknown) === '') {
                                                    handleChange({ 'Цена за месяц': 0 });
                                                }
                                            }}
                                            className="!bg-emerald-50/50 dark:!bg-emerald-950/20 !border-emerald-300 dark:!border-emerald-800 focus:!ring-emerald-500 text-emerald-800 dark:text-emerald-200 font-bold text-base"
                                            helperText={
                                                isManualMonthlyPrice
                                                    ? 'Персональный тариф (итого пересчитано вручную)'
                                                    : 'Авторасчет (можно указать 0 ₽ или любую цену)'
                                            }
                                        />
                                        {isManualMonthlyPrice && (
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setIsManualMonthlyPrice(false);
                                                    setFormData(prev =>
                                                        calculateAllFields(prev, tireGroups, draftGroup, selectedServices, {
                                                            preserveManualPrice: false,
                                                        })
                                                    );
                                                }}
                                                className="mt-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                                            >
                                                Вернуть авторасчет ({autoMonthlyPrice} ₽/мес)
                                            </button>
                                        )}
                                    </div>

                                    <div>
                                        <Input 
                                            label="Текущий долг, ₽" 
                                            name="Долг" 
                                            type="number" 
                                            inputMode="numeric" 
                                            value={formData['Долг']} 
                                            onChange={handleInputChange}
                                            className={Number(formData['Долг']) > 0 
                                                ? "!bg-red-50/60 dark:!bg-red-950/20 !border-red-300 dark:!border-red-800 focus:!ring-red-500 text-red-700 dark:text-red-300 font-bold text-base"
                                                : "!bg-gray-50/50 dark:!bg-gray-800/40 font-semibold text-base"
                                            }
                                        />
                                        {/* Quick Debt Action Buttons */}
                                        <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                                            <button
                                                type="button"
                                                onClick={() => handleChange({ 'Долг': 0, 'Статус сделки': 'Оплачено' })}
                                                className="text-xs px-2.5 py-1 rounded-md bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 font-semibold hover:bg-emerald-100 transition-colors shadow-2xs"
                                            >
                                                Оплачено (долг 0 ₽)
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => handleChange({ 'Долг': formData['Общая сумма'] || 0, 'Статус сделки': 'Без оплаты' })}
                                                className="text-xs px-2.5 py-1 rounded-md bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300 border border-amber-200 dark:border-amber-800 font-semibold hover:bg-amber-100 transition-colors shadow-2xs"
                                            >
                                                В долг (вся сумма)
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Bottom Action Bar for Mobile & Desktop */}
                    <div className="pt-2 pb-6 flex flex-col sm:flex-row gap-3">
                        <Button
                            type="submit"
                            variant="primary"
                            size="lg"
                            disabled={isSubmitting}
                            className="w-full justify-center !py-3.5 text-base font-bold shadow-md active:scale-[0.99] transition-transform"
                        >
                            {isSubmitting ? (
                                <span className="flex items-center gap-2">
                                    <SpinnerIcon className="w-5 h-5 text-white" />
                                    <span>Сохранение...</span>
                                </span>
                            ) : (
                                <span className="flex items-center gap-2">
                                    <CheckIcon className="w-5 h-5" />
                                    <span>{mode === 'edit' ? 'Сохранить изменения' : 'Создать и сохранить заказ'}</span>
                                </span>
                            )}
                        </Button>
                        <Button
                            type="button"
                            variant="outline"
                            size="lg"
                            onClick={handleCancel}
                            className="w-full sm:w-auto justify-center"
                        >
                            Отмена
                        </Button>
                    </div>
                </form>
            </div>
            <TelegramQrScannerModal
                isOpen={isQrScannerOpen}
                onClose={() => setIsQrScannerOpen(false)}
                onDetected={handleTelegramQrDetected}
            />
        </div>
    );
};
