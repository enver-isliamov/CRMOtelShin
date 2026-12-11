import React, { useState, useRef } from 'react';
import heroWarehouseImg from '../src/assets/images/hero_tire_warehouse_1796979737424.jpg';
import bentoRacksImg from '../src/assets/images/bento_storage_racks_1796979734216.jpg';
import bentoServiceImg from '../src/assets/images/bento_service_bay_1796979733792.jpg';

type TariffId = 'start' | 'center' | 'enterprise';

interface TariffPlan {
    id: TariffId;
    name: string;
    priceLabel: string;
    pricePeriod: string;
    commissionLabel: string;
    commissionHint: string;
    capacityHint: string;
    defaultScale: string;
    ctaLabel: string;
    features: string[];
    featured?: boolean;
}

const TARIFF_PLANS: TariffPlan[] = [
    {
        id: 'start',
        name: 'Старт',
        priceLabel: '2 900 ₽',
        pricePeriod: '/ мес',
        commissionLabel: '+ 3% от заказов хранения',
        commissionHint: 'Комиссия с оплаченных договоров хранения',
        capacityHint: 'До 300 активных комплектов · 1 склад',
        defaultScale: 'до 300 комплектов',
        ctaLabel: 'Выбрать Старт',
        features: [
            'Учёт клиентов, ячеек и долгов',
            'Фотофиксация и архив сезонов',
            'PWA-приложение для телефона',
        ],
    },
    {
        id: 'center',
        name: 'Шинный центр',
        priceLabel: '5 900 ₽',
        pricePeriod: '/ мес',
        commissionLabel: '+ 1.5% от заказов хранения',
        commissionHint: 'Сниженная ставка при объёме от 300 комплектов',
        capacityHint: 'Без ограничений по базе · до 5 складов',
        defaultScale: '300–1000 комплектов',
        ctaLabel: 'Подключить центр',
        featured: true,
        features: [
            'Всё из тарифа «Старт»',
            'Telegram-бот с личным кабинетом',
            'Автонапоминания и чат с клиентами',
        ],
    },
    {
        id: 'enterprise',
        name: 'Сеть / White-label',
        priceLabel: 'Индивидуально',
        pricePeriod: '',
        commissionLabel: 'от 0.5% или фикс по договору',
        commissionHint: 'Персональные условия под объём сети',
        capacityHint: 'Сеть точек · собственный бренд и домен',
        defaultScale: 'сеть от 1000 комплектов',
        ctaLabel: 'Обсудить проект',
        features: [
            'Отдельный домен и свой бот',
            'Миграция из 1С / таблиц под ключ',
            'Доработка интеграций под процессы',
        ],
    },
];

interface LandingPageProps {
    onSignIn: () => Promise<void>;
    onSwitchAccount?: () => Promise<void>;
    onSignOut?: () => Promise<void>;
    isSigningIn: boolean;
    authError: string | null;
    deniedEmail?: string | null;
}

const GoogleLogo: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
        <path
            fill="#4285F4"
            d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
        />
        <path
            fill="#34A853"
            d="M12 24c3.3 0 6.08-1.09 8.1-2.96l-3.88-3.05c-1.1.74-2.51 1.18-4.22 1.18-3.24 0-5.99-2.19-6.97-5.13H1.03v3.14C3.04 21.17 7.19 24 12 24Z"
        />
        <path
            fill="#FBBC05"
            d="M5.03 14.04A7.19 7.19 0 0 1 4.65 12c0-.71.13-1.4.38-2.04V6.82H1.03A11.98 11.98 0 0 0 0 12c0 1.94.46 3.77 1.03 5.18l4-3.14Z"
        />
        <path
            fill="#EA4335"
            d="M12 4.75c1.8 0 3.41.62 4.68 1.83l3.51-3.51C18.07 1.19 15.3 0 12 0 7.19 0 3.04 2.83 1.03 6.82l4 3.14c.98-2.94 3.73-5.21 6.97-5.21Z"
        />
    </svg>
);

const ResilientImage: React.FC<{
    src: string;
    alt: string;
    className?: string;
    fallbackTitle: string;
}> = ({ src, alt, className = '', fallbackTitle }) => {
    const [failed, setFailed] = useState(false);

    if (failed) {
        return (
            <div className={`w-full h-full bg-gradient-to-br from-slate-100 to-slate-200 dark:from-slate-800 dark:to-slate-900 flex flex-col items-center justify-center p-6 text-center ${className}`}>
                <svg className="w-10 h-10 text-slate-400 mb-2" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                    <circle cx="12" cy="12" r="9" />
                    <circle cx="12" cy="12" r="3" />
                </svg>
                <span className="text-sm font-semibold text-slate-600 dark:text-slate-300">{fallbackTitle}</span>
            </div>
        );
    }

    return (
        <img
            src={src}
            alt={alt}
            referrerPolicy="no-referrer"
            onError={() => setFailed(true)}
            className={className}
        />
    );
};

export const LandingPage: React.FC<LandingPageProps> = ({
    onSignIn,
    onSwitchAccount,
    onSignOut,
    isSigningIn,
    authError,
    deniedEmail,
}) => {
    const [selectedTariffId, setSelectedTariffId] = useState<TariffId>('center');
    const [leadName, setLeadName] = useState('');
    const [leadPhone, setLeadPhone] = useState('');
    const [leadCity, setLeadCity] = useState('');
    const [leadScale, setLeadScale] = useState('300–1000 комплектов');
    const [leadComment, setLeadComment] = useState('');
    const [leadSubmitting, setLeadSubmitting] = useState(false);
    const [leadSent, setLeadSent] = useState(false);
    const [submittedTariffName, setSubmittedTariffName] = useState<string>('');
    const [leadError, setLeadError] = useState<string | null>(null);

    const leadFormRef = useRef<HTMLDivElement>(null);
    const leadNameInputRef = useRef<HTMLInputElement>(null);

    const activePlan = TARIFF_PLANS.find(p => p.id === selectedTariffId) || TARIFF_PLANS[1];

    const handleSelectTariff = (plan: TariffPlan, scrollToForm: boolean = true) => {
        setSelectedTariffId(plan.id);
        setLeadScale(plan.defaultScale);
        setLeadSent(false);
        setLeadError(null);
        if (scrollToForm) {
            leadFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            setTimeout(() => {
                leadNameInputRef.current?.focus();
            }, 350);
        }
    };

    const handleLeadSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setLeadError(null);

        const cleanPhone = leadPhone.replace(/\D/g, '');
        if (!leadName.trim() || cleanPhone.length < 10) {
            setLeadError('Укажите имя или название шинного центра и корректный телефон.');
            return;
        }

        const tariffLabel = `${activePlan.name} (${activePlan.priceLabel}${activePlan.pricePeriod ? ` ${activePlan.pricePeriod}` : ''} · ${activePlan.commissionLabel})`;

        setLeadSubmitting(true);
        try {
            const resp = await fetch('/api/crm', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    action: 'submit_lead',
                    name: leadName.trim(),
                    phone: leadPhone.trim(),
                    city: leadCity.trim() || 'Не указан',
                    scale: leadScale,
                    tariff: tariffLabel,
                    comment: leadComment.trim(),
                    chatId: 'WEB_SAAS_LANDING',
                }),
            });
            const data = await resp.json().catch(() => null);
            if (!resp.ok || data?.status === 'error') {
                throw new Error(data?.message || 'Не удалось отправить заявку');
            }
            setSubmittedTariffName(activePlan.name);
            setLeadSent(true);
            setLeadName('');
            setLeadPhone('');
            setLeadCity('');
            setLeadComment('');
        } catch (err: any) {
            setLeadError(err?.message || 'Ошибка отправки. Попробуйте ещё раз.');
        } finally {
            setLeadSubmitting(false);
        }
    };

    if (deniedEmail) {
        return (
            <div
                className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col justify-between"
                style={{ fontFamily: "'Plus Jakarta Sans', 'Inter', sans-serif" }}
            >
                <header className="border-b border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-slate-950/90 backdrop-blur-md">
                    <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
                        <a href="#top" className="text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0">
                            OtelShin CRM
                        </a>
                        <div className="flex items-center gap-3 shrink-0">
                            {onSignOut && (
                                <button
                                    type="button"
                                    onClick={onSignOut}
                                    className="px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                                >
                                    На главную
                                </button>
                            )}
                        </div>
                    </div>
                </header>

                <main className="flex-1 flex items-center justify-center px-6 py-16">
                    <div className="max-w-lg w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 space-y-6">
                        <div className="space-y-2">
                            <p className="text-xs font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                                Доступ ограничен
                            </p>
                            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                                Аккаунт не подключён к этой базе
                            </h1>
                            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                                Вы вошли через Google как <span className="font-semibold text-slate-900 dark:text-white">{deniedEmail}</span>.
                                Рабочее пространство <span className="font-medium">crm.otelshin.ru</span> открыто только для владельца базы.
                            </p>
                        </div>

                        {authError && (
                            <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                                {authError}
                            </div>
                        )}

                        <div className="flex flex-col sm:flex-row gap-3 pt-2">
                            {onSwitchAccount && (
                                <button
                                    type="button"
                                    onClick={onSwitchAccount}
                                    disabled={isSigningIn}
                                    className="inline-flex items-center justify-center gap-2.5 px-5 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold transition-colors disabled:opacity-60 whitespace-nowrap"
                                >
                                    <GoogleLogo className="w-4 h-4 bg-white rounded-full p-0.5" />
                                    <span>{isSigningIn ? 'Вход...' : 'Войти другим аккаунтом'}</span>
                                </button>
                            )}
                            {onSignOut && (
                                <button
                                    type="button"
                                    onClick={onSignOut}
                                    className="inline-flex items-center justify-center px-5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                                >
                                    Выйти на лендинг
                                </button>
                            )}
                        </div>
                    </div>
                </main>

                <footer className="border-t border-slate-200 dark:border-slate-800 py-6 text-center text-xs text-slate-500">
                    OtelShin CRM · Платформа автоматизации сезонного хранения шин
                </footer>
            </div>
        );
    }

    return (
        <div
            id="top"
            className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            style={{ fontFamily: "'Plus Jakarta Sans', 'Inter', sans-serif" }}
        >
            {/* Top Bar Contract: Brand wordmark — 4 single-line links — 1 primary CTA */}
            <header className="sticky top-0 z-40 border-b border-slate-200/80 dark:border-slate-800/80 bg-white/95 dark:bg-slate-950/95 backdrop-blur-md">
                <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
                    <a
                        href="#top"
                        className="text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
                    >
                        OtelShin CRM
                    </a>

                    <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600 dark:text-slate-300">
                        <a href="#capabilities" className="hover:text-slate-900 dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0">
                            Возможности
                        </a>
                        <a href="#automation" className="hover:text-slate-900 dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0">
                            Автоматизация
                        </a>
                        <a href="#benefits" className="hover:text-slate-900 dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0">
                            Преимущества
                        </a>
                        <a href="#tariffs" className="hover:text-slate-900 dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0">
                            Тарифы
                        </a>
                    </nav>

                    <div className="flex items-center shrink-0">
                        <button
                            type="button"
                            onClick={onSignIn}
                            disabled={isSigningIn}
                            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-slate-900 dark:bg-indigo-600 hover:bg-slate-800 dark:hover:bg-indigo-500 rounded-lg transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
                        >
                            <GoogleLogo className="w-4 h-4 bg-white rounded-full p-0.5 shrink-0" />
                            <span>{isSigningIn ? 'Вход...' : 'Войти через Google'}</span>
                        </button>
                    </div>
                </div>
            </header>

            <main>
                {/* Hero Section */}
                <section className="max-w-6xl mx-auto px-4 sm:px-6 pt-12 pb-12 lg:pt-16 lg:pb-16">
                    {authError && (
                        <div className="mb-6 p-4 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300">
                            {authError}
                        </div>
                    )}

                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
                        <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
                            <p className="text-xs font-semibold uppercase tracking-widest text-indigo-600 dark:text-indigo-400">
                                Облачная SaaS-система для шинных отелей и автосервисов
                            </p>

                            <h1
                                className="font-bold tracking-tight text-slate-900 dark:text-white leading-[1.08]"
                                style={{
                                    fontSize: 'clamp(2.15rem, 3.8vw, 3.35rem)',
                                    textWrap: 'balance',
                                }}
                            >
                                Сезонное хранение шин под полным контролем
                            </h1>

                            <p className="text-base sm:text-lg text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
                                Учёт клиентов и складских ячеек, фотофиксация состояния колёс, контроль долгов и
                                собственный Telegram-бот с личным кабинетом клиента вместо таблиц и бумажных журналов.
                            </p>

                            <div className="flex flex-wrap items-center gap-3 pt-1">
                                <button
                                    type="button"
                                    onClick={onSignIn}
                                    disabled={isSigningIn}
                                    className="inline-flex items-center gap-2.5 px-6 py-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold transition-colors disabled:opacity-60 whitespace-nowrap"
                                >
                                    <GoogleLogo className="w-4 h-4 bg-white rounded-full p-0.5 shrink-0" />
                                    <span>{isSigningIn ? 'Выполняется вход...' : 'Войти через Google'}</span>
                                </button>
                                <a
                                    href="#lead-form"
                                    className="inline-flex items-center px-5 py-3 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-900 transition-colors whitespace-nowrap"
                                >
                                    Подключить свой шинный центр
                                </a>
                            </div>

                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400 pt-1">
                                <span>Запуск за 1 день</span>
                                <span aria-hidden="true">·</span>
                                <span>Работает с ПК и телефона (PWA)</span>
                                <span aria-hidden="true">·</span>
                                <span>Офлайн-режим на складе</span>
                            </div>
                        </div>

                        <div className="lg:col-span-6">
                            <div className="h-full min-h-[280px] lg:min-h-[420px] rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900">
                                <ResilientImage
                                    src={heroWarehouseImg}
                                    alt="Современный склад сезонного хранения шин со стеллажами и нумерацией ячеек"
                                    className="w-full h-full object-cover"
                                    fallbackTitle="Склад сезонного хранения шин"
                                />
                            </div>
                        </div>
                    </div>

                    {/* Quantified Proof Strip (4 columns below Hero) */}
                    <div className="mt-12 pt-8 border-t border-slate-200 dark:border-slate-800 grid grid-cols-2 lg:grid-cols-4 gap-6 sm:gap-8">
                        <div>
                            <div
                                className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white tabular-nums"
                                style={{ fontFamily: "'JetBrains Mono', monospace" }}
                            >
                                −70%
                            </div>
                            <p className="mt-1 text-xs sm:text-sm text-slate-600 dark:text-slate-400">
                                времени на приёмку и выдачу комплекта на складе
                            </p>
                        </div>
                        <div>
                            <div
                                className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white tabular-nums"
                                style={{ fontFamily: "'JetBrains Mono', monospace" }}
                            >
                                100%
                            </div>
                            <p className="mt-1 text-xs sm:text-sm text-slate-600 dark:text-slate-400">
                                адресный учёт по складам, ячейкам, DOT и разношироким осям
                            </p>
                        </div>
                        <div>
                            <div
                                className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white tabular-nums"
                                style={{ fontFamily: "'JetBrains Mono', monospace" }}
                            >
                                0 ₽
                            </div>
                            <p className="mt-1 text-xs sm:text-sm text-slate-600 dark:text-slate-400">
                                потерь из-за забытых долгов и неучтённой просрочки срока
                            </p>
                        </div>
                        <div>
                            <div
                                className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white tabular-nums"
                                style={{ fontFamily: "'JetBrains Mono', monospace" }}
                            >
                                24/7
                            </div>
                            <p className="mt-1 text-xs sm:text-sm text-slate-600 dark:text-slate-400">
                                личный кабинет клиента и уведомления в Telegram-боте
                            </p>
                        </div>
                    </div>
                </section>

                {/* Core Capabilities Bento Grid */}
                <section id="capabilities" className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/40 py-16 lg:py-20">
                    <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-10">
                        <div className="max-w-2xl space-y-2">
                            <p className="text-xs font-semibold uppercase tracking-widest text-indigo-600 dark:text-indigo-400">
                                Возможности платформы
                            </p>
                            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                                Создано под реальные процессы шинного центра
                            </h2>
                            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300">
                                От момента заезда машины в бокс до сезонной выдачи или продления договора через шесть месяцев.
                            </p>
                        </div>

                        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                            {/* Bento 01 (Wide) */}
                            <article className="lg:col-span-7 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden flex flex-col justify-between">
                                <div className="p-6 sm:p-8 space-y-3">
                                    <h3 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white">
                                        01. Адресное хранение и разноширокие комплекты
                                    </h3>
                                    <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                                        Отдельный учёт передней и задней оси, 2+2, наличия дисков, точных DOT-кодов,
                                        глубины протектора, фотофиксации при приёмке и точной ячейки на нужном складе.
                                    </p>
                                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400 pt-1">
                                        <span>Карта склада</span>
                                        <span aria-hidden="true">·</span>
                                        <span>Штрих-коды и договоры</span>
                                        <span aria-hidden="true">·</span>
                                        <span>Фото дефектов и латок</span>
                                    </div>
                                </div>
                                <div className="h-56 sm:h-64 border-t border-slate-200 dark:border-slate-800">
                                    <ResilientImage
                                        src={bentoRacksImg}
                                        alt="Организованное хранение автомобильных колёс на стеллажах с бирками"
                                        className="w-full h-full object-cover"
                                        fallbackTitle="Складские ячейки и маркировка"
                                    />
                                </div>
                            </article>

                            {/* Bento 02 (Narrow) */}
                            <article className="lg:col-span-5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 flex flex-col justify-between space-y-6">
                                <div className="space-y-3">
                                    <h3 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white">
                                        02. Сезонная замена в один клик
                                    </h3>
                                    <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                                        Когда клиент приезжает переобуваться весной или осенью, мастер за секунду переводит
                                        выданный комплект в архив и принимает сменный комплект с пересчётом ячеек и долга.
                                    </p>
                                </div>

                                <div className="space-y-3 border-t border-slate-200 dark:border-slate-800 pt-5 text-sm">
                                    <div className="flex items-center justify-between py-1">
                                        <span className="text-slate-600 dark:text-slate-400">История по одному клиенту</span>
                                        <span className="font-semibold text-slate-900 dark:text-white">Все сезоны в одной карте</span>
                                    </div>
                                    <div className="flex items-center justify-between py-1 border-t border-slate-200/70 dark:border-slate-800/70">
                                        <span className="text-slate-600 dark:text-slate-400">Доп. услуги при приёмке</span>
                                        <span className="font-semibold text-slate-900 dark:text-white">Мойка, пакеты, вывоз</span>
                                    </div>
                                    <div className="flex items-center justify-between py-1 border-t border-slate-200/70 dark:border-slate-800/70">
                                        <span className="text-slate-600 dark:text-slate-400">Персональные тарифы</span>
                                        <span className="font-semibold text-slate-900 dark:text-white">От 0 ₽/мес до VIP</span>
                                    </div>
                                </div>
                            </article>

                            {/* Bento 03 (Narrow) */}
                            <article id="automation" className="lg:col-span-5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 flex flex-col justify-between space-y-6">
                                <div className="space-y-3">
                                    <h3 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white">
                                        03. Telegram-бот и автонапоминания
                                    </h3>
                                    <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                                        Клиенты сами узнают дату окончания договора, рассчитывают продление или оставляют
                                        заявку на выдачу и шиномонтаж. За 7 дней и в день окончания срока бот отправляет
                                        напоминание автоматически.
                                    </p>
                                </div>

                                <div className="space-y-3 border-t border-slate-200 dark:border-slate-800 pt-5 text-sm">
                                    <div className="flex items-center justify-between py-1">
                                        <span className="text-slate-600 dark:text-slate-400">Авторизация клиента</span>
                                        <span className="font-semibold text-slate-900 dark:text-white">По номеру телефона</span>
                                    </div>
                                    <div className="flex items-center justify-between py-1 border-t border-slate-200/70 dark:border-slate-800/70">
                                        <span className="text-slate-600 dark:text-slate-400">Переписка с клиентом</span>
                                        <span className="font-semibold text-slate-900 dark:text-white">Встроенный чат в CRM</span>
                                    </div>
                                    <div className="flex items-center justify-between py-1 border-t border-slate-200/70 dark:border-slate-800/70">
                                        <span className="text-slate-600 dark:text-slate-400">Назначение мастера</span>
                                        <span className="font-semibold text-slate-900 dark:text-white">Уведомление по заказам</span>
                                    </div>
                                </div>
                            </article>

                            {/* Bento 04 (Wide) */}
                            <article className="lg:col-span-7 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden flex flex-col justify-between">
                                <div className="p-6 sm:p-8 space-y-3">
                                    <h3 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white">
                                        04. Прозрачная касса, долги и единая база
                                    </h3>
                                    <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                                        Частичные и полные оплаты, контроль дебиторской задолженности перед выдачей шин,
                                        дедупликация клиентской базы и работа в офлайн-режиме прямо из приёмного бокса.
                                    </p>
                                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400 pt-1">
                                        <span>Быстрое списание долга</span>
                                        <span aria-hidden="true">·</span>
                                        <span>Аналитика выручки</span>
                                        <span aria-hidden="true">·</span>
                                        <span>Импорт из Google Таблиц</span>
                                    </div>
                                </div>
                                <div className="h-56 sm:h-64 border-t border-slate-200 dark:border-slate-800">
                                    <ResilientImage
                                        src={bentoServiceImg}
                                        alt="Стойка приёмки клиентов в современном шинном центре"
                                        className="w-full h-full object-cover"
                                        fallbackTitle="Приёмка клиентов и кассовый учёт"
                                    />
                                </div>
                            </article>
                        </div>
                    </div>
                </section>

                {/* SaaS Cooperation Benefits */}
                <section id="benefits" className="border-t border-slate-200 dark:border-slate-800 py-16 lg:py-20">
                    <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-10">
                        <div className="max-w-2xl space-y-2">
                            <p className="text-xs font-semibold uppercase tracking-widest text-indigo-600 dark:text-indigo-400">
                                Преимущества сотрудничества
                            </p>
                            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                                Готовая SaaS-платформа вместо долгой разработки с нуля
                            </h2>
                            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300">
                                Подключаем ваш шинный отель под собственным доменом и ботом, переносим текущую базу клиентов из таблиц и сопровождаем запуск.
                            </p>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                            <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
                                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                                    Перенос базы за 15 минут
                                </h3>
                                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                                    Импортируем действующие договоры из Google Таблиц или Excel с автоматической проверкой и объединением дублей.
                                </p>
                            </div>
                            <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
                                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                                    Рост возврата клиентов на второй сезон
                                </h3>
                                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                                    Своевременные напоминания в Telegram возвращают водителей на сезонный шиномонтаж и продление хранения без ручного обзвона.
                                </p>
                            </div>
                            <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
                                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                                    Изолированная база и ваш домен
                                </h3>
                                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                                    Каждый партнёр получает отдельную защищённую базу данных, вход через Google и собственный бренд в Telegram-боте.
                                </p>
                            </div>
                        </div>
                    </div>
                </section>

                {/* SaaS Tariffs + Lead Form */}
                <section id="tariffs" className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/40 py-16 lg:py-20">
                    <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-12">
                        <div className="max-w-2xl space-y-2">
                            <p className="text-xs font-semibold uppercase tracking-widest text-indigo-600 dark:text-indigo-400">
                                Варианты подключения
                            </p>
                            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                                Прозрачные условия: подписка + процент с оборота
                            </h2>
                            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300">
                                Небольшие склады платят минимальную фиксацию, а при росте базы снижается ставка с каждого заказа хранения.
                            </p>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                            {TARIFF_PLANS.map(plan => {
                                const isSelected = selectedTariffId === plan.id;
                                const isDarkCard = Boolean(plan.featured);
                                return (
                                    <div
                                        key={plan.id}
                                        className={`p-6 sm:p-7 rounded-2xl flex flex-col justify-between space-y-6 transition-all ${
                                            isDarkCard
                                                ? `bg-slate-900 dark:bg-indigo-950/60 text-white border-2 ${
                                                      isSelected
                                                          ? 'border-indigo-400 ring-2 ring-indigo-500/25'
                                                          : 'border-slate-900 dark:border-indigo-800'
                                                  }`
                                                : `bg-slate-50 dark:bg-slate-900 border-2 ${
                                                      isSelected
                                                          ? 'border-indigo-600 dark:border-indigo-500 ring-2 ring-indigo-500/20'
                                                          : 'border-slate-200 dark:border-slate-800'
                                                  }`
                                        }`}
                                    >
                                        <div className="space-y-3">
                                            <div className="flex items-center justify-between gap-2">
                                                <h3 className={`text-lg font-bold ${isDarkCard ? 'text-white' : 'text-slate-900 dark:text-white'}`}>
                                                    {plan.name}
                                                </h3>
                                                {isSelected && (
                                                    <span className={`text-[11px] font-semibold uppercase tracking-wider ${isDarkCard ? 'text-indigo-300' : 'text-indigo-600 dark:text-indigo-400'}`}>
                                                        Выбран
                                                    </span>
                                                )}
                                            </div>
                                            <div>
                                                <p className={`text-2xl font-bold tabular-nums ${isDarkCard ? 'text-white' : 'text-slate-900 dark:text-white'}`}>
                                                    {plan.priceLabel}{' '}
                                                    {plan.pricePeriod && (
                                                        <span className={`text-sm font-normal ${isDarkCard ? 'text-slate-300' : 'text-slate-500'}`}>
                                                            {plan.pricePeriod}
                                                        </span>
                                                    )}
                                                </p>
                                                <p className={`mt-1 text-xs font-semibold tabular-nums ${isDarkCard ? 'text-indigo-300' : 'text-indigo-600 dark:text-indigo-400'}`}>
                                                    {plan.commissionLabel}
                                                </p>
                                            </div>
                                            <p className={`text-xs ${isDarkCard ? 'text-slate-300' : 'text-slate-500'}`}>
                                                {plan.capacityHint}
                                            </p>
                                            <ul className={`space-y-2 text-sm pt-2 ${isDarkCard ? 'text-slate-200' : 'text-slate-600 dark:text-slate-300'}`}>
                                                {plan.features.map(feat => (
                                                    <li key={feat}>{feat}</li>
                                                ))}
                                            </ul>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => handleSelectTariff(plan, true)}
                                            className={`inline-flex justify-center px-4 py-2.5 rounded-lg text-sm font-semibold transition-colors ${
                                                isDarkCard
                                                    ? 'bg-indigo-600 hover:bg-indigo-500 text-white'
                                                    : isSelected
                                                    ? 'bg-slate-900 dark:bg-indigo-600 text-white hover:bg-slate-800 dark:hover:bg-indigo-500'
                                                    : 'border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800'
                                            }`}
                                        >
                                            {plan.ctaLabel}
                                        </button>
                                    </div>
                                );
                            })}
                        </div>

                        {/* Interactive Lead Form */}
                        <div
                            id="lead-form"
                            ref={leadFormRef}
                            className="p-6 sm:p-10 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start"
                        >
                            <div className="lg:col-span-5 space-y-4">
                                <h3 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
                                    Заявка на подключение: {activePlan.name}
                                </h3>
                                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                                    Оставьте контакты — покажем систему на примере реального склада, настроим вашу базу в облаке и поможем с запуском без остановки приёмки.
                                </p>

                                <div className="p-4 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
                                    <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                                        <span>Выбранный тариф</span>
                                        <span className="font-semibold text-slate-900 dark:text-white">{activePlan.name}</span>
                                    </div>
                                    <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                                        <span>Подписка</span>
                                        <span className="font-semibold text-slate-900 dark:text-white tabular-nums">
                                            {activePlan.priceLabel}{activePlan.pricePeriod ? ` ${activePlan.pricePeriod}` : ''}
                                        </span>
                                    </div>
                                    <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                                        <span>Процент с клиентов</span>
                                        <span className="font-semibold text-indigo-600 dark:text-indigo-400 tabular-nums">
                                            {activePlan.commissionLabel}
                                        </span>
                                    </div>
                                    <p className="pt-1 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500">
                                        {activePlan.commissionHint}
                                    </p>
                                </div>
                            </div>

                            <div className="lg:col-span-7">
                                {leadSent ? (
                                    <div className="p-6 rounded-xl bg-white dark:bg-slate-950 border border-emerald-200 dark:border-emerald-900 space-y-2">
                                        <p className="text-base font-bold text-emerald-700 dark:text-emerald-400">
                                            Заявка по тарифу «{submittedTariffName || activePlan.name}» отправлена
                                        </p>
                                        <p className="text-sm text-slate-600 dark:text-slate-300">
                                            Мы получили ваши контакты и свяжемся с вами в ближайшее время для демонстрации и настройки подключения.
                                        </p>
                                        <button
                                            type="button"
                                            onClick={() => setLeadSent(false)}
                                            className="mt-2 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                                        >
                                            Выбрать другой тариф или отправить ещё заявку
                                        </button>
                                    </div>
                                ) : (
                                    <form onSubmit={handleLeadSubmit} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                        <div className="sm:col-span-2">
                                            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                                                Тариф подключения
                                            </label>
                                            <div className="grid grid-cols-3 gap-2">
                                                {TARIFF_PLANS.map(plan => {
                                                    const active = selectedTariffId === plan.id;
                                                    return (
                                                        <button
                                                            key={plan.id}
                                                            type="button"
                                                            onClick={() => handleSelectTariff(plan, false)}
                                                            className={`px-3 py-2 rounded-lg text-xs font-semibold border transition-colors text-center ${
                                                                active
                                                                    ? 'bg-indigo-600 border-indigo-600 text-white'
                                                                    : 'bg-white dark:bg-slate-950 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                                                            }`}
                                                        >
                                                            {plan.name}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                        <div>
                                            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                                                Имя или название центра
                                            </label>
                                            <input
                                                ref={leadNameInputRef}
                                                type="text"
                                                required
                                                value={leadName}
                                                onChange={e => setLeadName(e.target.value)}
                                                placeholder="Например: Шинный Двор"
                                                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:border-indigo-500 focus:outline-none"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                                                Телефон или Telegram
                                            </label>
                                            <input
                                                type="tel"
                                                required
                                                value={leadPhone}
                                                onChange={e => setLeadPhone(e.target.value)}
                                                placeholder="+7 (999) 000-00-00"
                                                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:border-indigo-500 focus:outline-none"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                                                Город
                                            </label>
                                            <input
                                                type="text"
                                                value={leadCity}
                                                onChange={e => setLeadCity(e.target.value)}
                                                placeholder="Москва, Казань..."
                                                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:border-indigo-500 focus:outline-none"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                                                Объём хранения
                                            </label>
                                            <select
                                                value={leadScale}
                                                onChange={e => setLeadScale(e.target.value)}
                                                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:border-indigo-500 focus:outline-none"
                                            >
                                                <option value="до 300 комплектов">До 300 комплектов (Старт · +3%)</option>
                                                <option value="300–1000 комплектов">300–1000 комплектов (Шинный центр · +1.5%)</option>
                                                <option value="сеть от 1000 комплектов">Сеть от 1000 комплектов (White-label · от 0.5%)</option>
                                            </select>
                                        </div>

                                        <div className="sm:col-span-2">
                                            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                                                Комментарий или задача (необязательно)
                                            </label>
                                            <input
                                                type="text"
                                                value={leadComment}
                                                onChange={e => setLeadComment(e.target.value)}
                                                placeholder={
                                                    selectedTariffId === 'enterprise'
                                                        ? 'Количество точек, свой домен, перенос из 1С или таблиц...'
                                                        : 'Удобное время для связи или вопросы по подключению'
                                                }
                                                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:border-indigo-500 focus:outline-none"
                                            />
                                        </div>

                                        {leadError && (
                                            <p className="sm:col-span-2 text-xs text-red-600 dark:text-red-400">
                                                {leadError}
                                            </p>
                                        )}

                                        <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-3 pt-1">
                                            <button
                                                type="submit"
                                                disabled={leadSubmitting}
                                                className="px-6 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold transition-colors disabled:opacity-60 whitespace-nowrap"
                                            >
                                                {leadSubmitting ? 'Отправка...' : `${activePlan.ctaLabel} →`}
                                            </button>
                                            <span className="text-xs text-slate-500">
                                                Ответим в Telegram или по телефону в течение дня
                                            </span>
                                        </div>
                                    </form>
                                )}
                            </div>
                        </div>
                    </div>
                </section>
            </main>

            {/* Quiet Footer */}
            <footer className="border-t border-slate-200 dark:border-slate-800 py-8 bg-slate-50 dark:bg-slate-950">
                <div className="max-w-6xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
                    <div className="flex items-center gap-3">
                        <span className="font-semibold text-slate-700 dark:text-slate-200">OtelShin CRM</span>
                        <span aria-hidden="true">·</span>
                        <span>Система автоматизации сезонного хранения шин</span>
                    </div>
                    <div className="flex items-center gap-5">
                        <a href="#capabilities" className="hover:text-slate-800 dark:hover:text-slate-200">Возможности</a>
                        <a href="#tariffs" className="hover:text-slate-800 dark:hover:text-slate-200">Тарифы</a>
                        <button
                            type="button"
                            onClick={onSignIn}
                            className="font-semibold text-slate-700 dark:text-slate-200 hover:underline"
                        >
                            Вход для владельца
                        </button>
                    </div>
                </div>
            </footer>
        </div>
    );
};
