import React, { useState, useEffect, useMemo } from 'react';
import { Settings as SettingsType, MessageTemplate, Client, AppLog, Master } from '../types';
import { api, getClientHeaders } from '../services/api';
import { Card } from './ui/Card';
import { Button } from './ui/Button';
import { Input } from './ui/Input';
import { VisualEditor } from './ui/VisualEditor';
import { ToastContainer } from './ui/Toast';
import { ThemeSwitcher } from './ui/ThemeSwitcher';
import { CRM_CODE, ROUTER_CODE, BOT_CODE } from '../data/gas-scripts';
import { SupabaseDiagnostics } from './ui/SupabaseDiagnostics';
import { SystemSelfTest } from './ui/SystemSelfTest';
import { authFetch } from '../services/firebaseAuth';

// --- Icons ---
const ChevronDownIcon = () => <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" /></svg>;
const ChevronUpIcon = () => <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M4.5 15.75l7.5-7.5 7.5 7.5" /></svg>;
const CopyIcon = () => <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M15.75 17.25v3.375c0 .621-.504 1.125-1.125 1.125h-9.75a1.125 1.125 0 01-1.125-1.125V7.875c0-.621.504-1.125 1.125-1.125H6.75a9.06 9.06 0 011.5.124m7.5 10.376h3.375c.621 0 1.125-.504 1.125-1.125V11.25c0-4.46-3.243-8.161-7.5-8.876a9.06 9.06 0 00-1.5-.124H9.375c-.621 0-1.125.504-1.125 1.125v3.5m7.5 10.375H9.375a1.125 1.125 0 01-1.125-1.125v-9.25m12 6.625v-1.875a3.375 3.375 0 00-3.375-3.375h-1.5a1.125 1.125 0 01-1.125-1.125v-1.5a3.375 3.375 0 00-3.375-3.375H9.75" /></svg>;
const CloudIcon = () => <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M3 15a4 4 0 004 4h9a5 5 0 10-.1-9.999 5.002 5.002 0 10-9.78 2.096A4.001 4.001 0 003 15z" /></svg>;
const ArrowPathIcon = () => <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0l3.181 3.183a8.25 8.25 0 0011.664 0l3.18-3.185m-3.18-3.183l-3.182-3.182a8.25 8.25 0 00-11.664 0l-3.18 3.185" /></svg>;
const BotIcon = () => <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M9 3v2m6-2v2M9 19v2m6-2v2M5 9H3m2 6H3m18-6h-2m2 6h-2M7 19h10a2 2 0 002-2V7a2 2 0 00-2-2H7a2 2 0 00-2 2v10a2 2 0 002 2zM9 9h.01M15 9h.01M9 15h6" /></svg>;

const TabButton: React.FC<{ active: boolean, onClick: () => void, children: React.ReactNode, icon: React.ReactNode }> = ({ active, onClick, children, icon }) => (
    <button
        type="button"
        onClick={onClick}
        className={`flex items-center gap-2 px-3 py-2 text-sm font-medium border-b-2 transition-colors duration-200 focus:outline-none whitespace-nowrap ${
            active
            ? 'border-primary-500 text-primary-600 dark:text-primary-300'
            : 'border-transparent text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200'
        }`}
    >
        {icon}
        {children}
    </button>
);

const CodeViewer: React.FC<{ code: string; title: string; onCopy: (c: string) => void }> = ({ code, title, onCopy }) => {
    const [isExpanded, setIsExpanded] = useState(false);

    return (
        <div className="w-full max-w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-[#1e1e1e] shadow-sm overflow-hidden flex flex-col">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between px-3 py-2 bg-gray-100 dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700 gap-2 sm:gap-0">
                <span className="font-mono text-xs sm:text-sm font-semibold text-gray-700 dark:text-gray-300 truncate">
                    {title}
                </span>
                <div className="flex items-center gap-2 flex-shrink-0 self-end sm:self-auto">
                    <button 
                        onClick={() => onCopy(code)} 
                        className="flex items-center gap-1 text-xs bg-white dark:bg-gray-700 hover:bg-gray-50 dark:hover:bg-gray-600 border border-gray-300 dark:border-gray-600 px-2 py-1.5 rounded text-gray-700 dark:text-gray-200 transition-colors"
                        title="Копировать код"
                    >
                        <CopyIcon />
                        <span className="inline">Копировать</span>
                    </button>
                    <button
                        onClick={() => setIsExpanded(!isExpanded)}
                        className="flex items-center gap-1 text-xs bg-primary-50 dark:bg-primary-900/30 hover:bg-primary-100 dark:hover:bg-primary-900/50 text-primary-700 dark:text-primary-300 px-2 py-1.5 rounded transition-colors font-medium"
                    >
                         {isExpanded ? <ChevronUpIcon/> : <ChevronDownIcon/>}
                         <span>{isExpanded ? 'Свернуть' : 'Код'}</span>
                    </button>
                </div>
            </div>

            {isExpanded && (
                <div className="w-full bg-[#1e1e1e] border-t border-gray-700">
                    <pre className="p-3 text-[10px] sm:text-xs leading-relaxed text-gray-300 font-mono w-full selection:bg-gray-600 whitespace-pre-wrap break-all">
                        <code>{code.trim()}</code>
                    </pre>
                </div>
            )}
        </div>
    );
};

const GeneralSettingsTab: React.FC<{ 
    settings: SettingsType, 
    onChange: (field: keyof SettingsType, value: any) => void,
    showToast: (message: string, type: 'success' | 'error') => void;
}> = ({ settings, onChange, showToast }) => {
    const WEBSITE_CLIENT_BOT_ID = '7736209408';
    const WEBSITE_CLIENT_WEBHOOK_URL = 'https://www.otelshin.ru/api/telegram-webhook';
    const [isUpdatingWebhook, setIsUpdatingWebhook] = useState(false);
    const [confirmOverwriteExternal, setConfirmOverwriteExternal] = useState(false);
    const [showExternalRestore, setShowExternalRestore] = useState(false);
    const [externalWebhookUrl, setExternalWebhookUrl] = useState(WEBSITE_CLIENT_WEBHOOK_URL);
    const [botStatus, setBotStatus] = useState<{
        loading: boolean;
        hasBotToken?: boolean;
        hasAdminChatId?: boolean;
        botId?: string;
        botUsername?: string;
        botFirstName?: string;
        webhookUrl?: string;
        expectedWebhookUrl?: string;
        pendingCount?: number;
        lastError?: string;
        errorMessage?: string;
    }>({ loading: true });

    const currentOriginWebhook =
        typeof window !== 'undefined' && window.location.origin.startsWith('https://')
            ? `${window.location.origin}/api/bot`
            : '';

    const loadBotStatus = async (silent = false) => {
        if (!silent) setIsUpdatingWebhook(true);
        try {
            const res = await authFetch('/api/crm', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    action: 'get_bot_status',
                    webhookUrl: currentOriginWebhook || undefined,
                })
            });
            const result = await res.json();
            if (result.status === 'success') {
                const info = result.info || {};
                const nextStatus = {
                    loading: false,
                    hasBotToken: true,
                    hasAdminChatId: Boolean(result.hasAdminChatId),
                    botId: result.botInfo?.id ? String(result.botInfo.id) : undefined,
                    botUsername: result.botInfo?.username,
                    botFirstName: result.botInfo?.first_name,
                    webhookUrl: info.url || '',
                    expectedWebhookUrl: currentOriginWebhook || result.expectedWebhookUrl || '',
                    pendingCount: info.pending_update_count ?? 0,
                    lastError: info.last_error_message || '',
                    errorMessage: undefined,
                };
                setBotStatus(nextStatus);
                if (!silent) {
                    const msg = `Бот @${nextStatus.botUsername || '?'} · Webhook: ${nextStatus.webhookUrl || 'не задан'} · В очереди: ${nextStatus.pendingCount}${nextStatus.lastError ? ` · Ошибка: ${nextStatus.lastError}` : ''}`;
                    showToast(msg, nextStatus.lastError || !nextStatus.webhookUrl ? 'error' : 'success');
                }
            } else {
                setBotStatus({
                    loading: false,
                    hasBotToken: Boolean(result.hasBotToken),
                    hasAdminChatId: Boolean(result.hasAdminChatId),
                    expectedWebhookUrl: currentOriginWebhook || result.expectedWebhookUrl || '',
                    errorMessage: result.message || 'Не удалось проверить статус бота',
                });
                if (!silent) {
                    showToast(result.message || 'Ошибка проверки бота', 'error');
                }
            }
        } catch (e: any) {
            setBotStatus(prev => ({
                ...prev,
                loading: false,
                errorMessage: e?.message || 'Сервер не отвечает',
            }));
            if (!silent) {
                showToast(`Ошибка проверки: ${e.message}`, 'error');
            }
        } finally {
            if (!silent) setIsUpdatingWebhook(false);
        }
    };

    useEffect(() => {
        loadBotStatus(true);
    }, []);

    const handleUpdateWebhook = async (dropPendingUpdates = false, customUrl?: string) => {
        const targetUrl = customUrl ? customUrl.trim() : currentOriginWebhook || undefined;
        if (customUrl && (!targetUrl || !targetUrl.startsWith('https://'))) {
            showToast('Укажите корректный HTTPS адрес (например, https://otelshin.ru/api/bot)', 'error');
            return;
        }
        setIsUpdatingWebhook(true);
        try {
            const res = await authFetch('/api/crm', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    action: 'set_bot_webhook',
                    webhookUrl: targetUrl,
                    dropPendingUpdates,
                    skipSecretToken: Boolean(customUrl),
                })
            });
            const result = await res.json();
            if (result.status === 'success') {
                const info = result.info || {};
                setBotStatus({
                    loading: false,
                    hasBotToken: true,
                    hasAdminChatId: botStatus.hasAdminChatId,
                    botId: result.botInfo?.id ? String(result.botInfo.id) : botStatus.botId,
                    botUsername: result.botInfo?.username || botStatus.botUsername,
                    botFirstName: result.botInfo?.first_name || botStatus.botFirstName,
                    webhookUrl: info.url || result.webhookUrl || targetUrl || currentOriginWebhook,
                    expectedWebhookUrl: currentOriginWebhook || result.webhookUrl || '',
                    pendingCount: info.pending_update_count ?? 0,
                    lastError: info.last_error_message || '',
                    errorMessage: undefined,
                });
                setConfirmOverwriteExternal(false);
                showToast(result.message, 'success');
            } else {
                throw new Error(result.message);
            }
        } catch (e: any) {
            showToast(`Ошибка Webhook: ${e.message}`, 'error');
        } finally {
            setIsUpdatingWebhook(false);
        }
    };

    const webhookMismatch =
        Boolean(botStatus.expectedWebhookUrl) &&
        botStatus.webhookUrl !== botStatus.expectedWebhookUrl;

    const webhookPointsToOtherSite = Boolean(
        botStatus.webhookUrl &&
        botStatus.expectedWebhookUrl &&
        botStatus.webhookUrl !== botStatus.expectedWebhookUrl
    );

    const isWebsiteClientBot = botStatus.botId === WEBSITE_CLIENT_BOT_ID;

    return (
        <div className="space-y-6">
            
            {/* THEME SELECTION SECTION */}
            <div className="bg-white dark:bg-gray-900 p-4 rounded-xl border border-gray-200 dark:border-gray-800">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                        <h4 className="text-sm font-bold text-gray-900 dark:text-white">Тема оформления</h4>
                        <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                            Переключение между светлой, тёмной и системной темой интерфейса
                        </p>
                    </div>
                    <div className="self-start sm:self-auto">
                        <ThemeSwitcher />
                    </div>
                </div>
            </div>

            {/* UNIFIED SUPABASE CONNECTION & SYNC */}
            <SupabaseDiagnostics
                showToast={showToast}
                onConfigUpdated={(url, key) => {
                    onChange('supabaseUrl', url);
                    onChange('supabaseKey', key);
                }}
            />

                    <div className="p-4 bg-gray-50 dark:bg-gray-800/50 rounded-lg border border-gray-200 dark:border-gray-700">
                        <h4 className="text-sm font-bold text-gray-900 dark:text-white mb-2">Время отправки уведомлений</h4>
                        <p className="text-xs text-gray-500 mb-3">
                            Настройка времени автоматической проверки сроков хранения.
                            <br/>
                            <span className="opacity-70">Формат Cron: <code>Минуты Часы * * *</code> (UTC). Например: <code>5 11 * * *</code> = 11:05 UTC.</span>
                        </p>
                        <Input 
                            label="Cron Expression" 
                            value={settings.cronTime || '5 11 * * *'} 
                            onChange={e => onChange('cronTime', e.target.value)}
                            placeholder="5 11 * * *"
                        />
                    </div>

                    {/* WEBHOOK SETUP SECTION */}
                    <div className="p-4 bg-indigo-50/90 dark:bg-indigo-900/20 rounded-xl border border-indigo-200 dark:border-indigo-800 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <h4 className="text-sm font-bold text-indigo-800 dark:text-indigo-200 flex items-center gap-2">
                                <BotIcon /> Telegram Бот и Webhook
                            </h4>
                            {botStatus.botUsername && (
                                <a
                                    href={`https://t.me/${botStatus.botUsername}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-xs font-semibold px-2 py-0.5 rounded-md bg-white/80 dark:bg-gray-800 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-700 hover:underline"
                                    title="Открыть этого бота в Telegram"
                                >
                                    @{botStatus.botUsername} ↗
                                </a>
                            )}
                        </div>

                        {/* Памятка: 2 разных бота */}
                        <div className="p-3 rounded-lg bg-white/90 dark:bg-gray-900/70 border border-indigo-200/80 dark:border-indigo-800/80 text-xs text-gray-700 dark:text-gray-300 space-y-2">
                            <p className="font-bold text-indigo-900 dark:text-indigo-200">
                                Памятка: у вас 2 разных бота (не путать!)
                            </p>
                            <ul className="space-y-1.5 list-disc list-inside leading-relaxed">
                                <li>
                                    <b>Клиентский бот сайта и ЛК</b> (ID <code>{WEBSITE_CLIENT_BOT_ID}</code>) — отвечает за сайт <b>otelshin.ru</b>, бабл-меню и вход в личный кабинет. Его Webhook: <code>{WEBSITE_CLIENT_WEBHOOK_URL}</code>. <b>Его токен НЕ вставлять в CRM!</b>
                                </li>
                                <li>
                                    <b>Служебный бот CRM</b> (переменная <code>TELEGRAM_BOT_TOKEN</code> в проекте Vercel <code>crm-otel-shin</code>) — отдельный бот только для CRM. Его Webhook: <code>https://crm.otelshin.ru/api/bot</code>.
                                </li>
                            </ul>
                        </div>

                        {isWebsiteClientBot && (
                            <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/50 border-2 border-rose-400 dark:border-rose-700 text-xs text-rose-900 dark:text-rose-100 space-y-2">
                                <p className="font-bold">
                                    Внимание! В CRM сейчас вставлен токен клиентского бота сайта Otelshin.ru (ID {WEBSITE_CLIENT_BOT_ID})!
                                </p>
                                <p>
                                    Привязка к CRM заблокирована, чтобы не сломать сайт. Нажмите кнопку ниже, чтобы вернуть Webhook на сайт, а затем в настройках Vercel проекта <code>crm-otel-shin</code> замените <code>TELEGRAM_BOT_TOKEN</code> на токен служебного бота CRM и сделайте Redeploy.
                                </p>
                                <div className="flex flex-wrap gap-2">
                                    <Button
                                        onClick={() => handleUpdateWebhook(true, WEBSITE_CLIENT_WEBHOOK_URL)}
                                        disabled={isUpdatingWebhook}
                                        className="!bg-rose-600 hover:!bg-rose-700 !text-white text-xs"
                                    >
                                        {isUpdatingWebhook ? 'Возврат...' : 'Вернуть бота на www.otelshin.ru'}
                                    </Button>
                                    <a
                                        href="https://vercel.com/enver-isliamovs-projects/crm-otel-shin/settings/environment-variables"
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center px-3 py-1.5 rounded-lg border border-rose-300 dark:border-rose-700 bg-white dark:bg-gray-900 text-rose-800 dark:text-rose-200 font-semibold hover:bg-rose-100 dark:hover:bg-rose-900/40 transition-colors"
                                    >
                                        Открыть Vercel (crm-otel-shin) ↗
                                    </a>
                                </div>
                            </div>
                        )}

                        {botStatus.loading ? (
                            <p className="text-xs text-indigo-600 dark:text-indigo-400">Проверка токена и статуса Webhook...</p>
                        ) : botStatus.errorMessage ? (
                            <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200 space-y-1">
                                <p className="font-semibold">{botStatus.errorMessage}</p>
                                {!botStatus.hasBotToken && (
                                    <p className="opacity-85">
                                        Если вы добавили <code>TELEGRAM_BOT_TOKEN</code> в секреты/переменные Vercel, сделайте <b>Redeploy</b>, чтобы серверная функция увидела новый токен.
                                    </p>
                                )}
                            </div>
                        ) : (
                            <div className="p-3 rounded-lg bg-white/80 dark:bg-gray-900/60 border border-indigo-100 dark:border-indigo-800/70 text-xs space-y-1.5">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="text-gray-500 dark:text-gray-400">Подключённый к CRM токен:</span>
                                    <span className={`font-semibold ${isWebsiteClientBot ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
                                        {botStatus.botFirstName || 'Бот'}{botStatus.botUsername ? ` (@${botStatus.botUsername})` : ''}{botStatus.botId ? ` · ID ${botStatus.botId}` : ''}
                                    </span>
                                </div>
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="text-gray-500 dark:text-gray-400">Текущий Webhook:</span>
                                    <span className={`font-mono break-all text-right ${botStatus.webhookUrl && !webhookMismatch ? 'text-emerald-700 dark:text-emerald-400 font-semibold' : 'text-amber-700 dark:text-amber-400 font-semibold'}`}>
                                        {botStatus.webhookUrl || 'Не привязан (пусто)'}
                                    </span>
                                </div>
                                {webhookMismatch && !isWebsiteClientBot && (
                                    <div className="p-2.5 mt-1 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-200 space-y-1">
                                        <p className="font-semibold">
                                            {webhookPointsToOtherSite
                                                ? `Осторожно: сейчас @${botStatus.botUsername || 'бот'} привязан к другому адресу (${botStatus.webhookUrl}).`
                                                : `Webhook не привязан к текущему домену (${botStatus.expectedWebhookUrl}).`}
                                        </p>
                                        {webhookPointsToOtherSite && (
                                            <p className="opacity-90">
                                                Убедитесь, что это именно служебный бот CRM, а не бот клиентского сайта.
                                            </p>
                                        )}
                                    </div>
                                )}
                                {(botStatus.pendingCount ?? 0) > 0 && (
                                    <p className="text-amber-700 dark:text-amber-300">
                                        Сообщений в очереди Telegram: <b>{botStatus.pendingCount}</b>
                                    </p>
                                )}
                                {botStatus.lastError && (
                                    <div className="p-2 mt-1 rounded bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300">
                                        <b>Последняя ошибка доставки Telegram:</b> {botStatus.lastError}
                                        {botStatus.lastError.includes('401') && (
                                            <span className="block mt-1 opacity-90">
                                                Подсказка: ошибка 401 обычно означает включённую защиту Vercel Deployment Protection для preview-домена или привязку к старому URL. Нажмите «Привязать бота к этому сайту» на боевом домене или отключите Deployment Protection в настройках Vercel.
                                            </span>
                                        )}
                                    </div>
                                )}
                            </div>
                        )}

                        {confirmOverwriteExternal && webhookPointsToOtherSite && !isWebsiteClientBot && (
                            <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-700 text-xs text-rose-800 dark:text-rose-200 space-y-2">
                                <p className="font-semibold">
                                    Подтвердите перезапись: бот @{botStatus.botUsername || '?'} сейчас работает на <code>{botStatus.webhookUrl}</code>. Привязка переключит его на CRM и отключит от старого сайта!
                                </p>
                                <div className="flex flex-wrap gap-2">
                                    <Button
                                        onClick={() => handleUpdateWebhook(false)}
                                        disabled={isUpdatingWebhook}
                                        className="!bg-rose-600 hover:!bg-rose-700 !text-white text-xs"
                                    >
                                        {isUpdatingWebhook ? 'Привязка...' : 'Да, это служебный бот CRM — переключить'}
                                    </Button>
                                    <Button
                                        onClick={() => setConfirmOverwriteExternal(false)}
                                        disabled={isUpdatingWebhook}
                                        variant="outline"
                                        className="text-xs"
                                    >
                                        Отмена
                                    </Button>
                                </div>
                            </div>
                        )}

                        <div className="flex flex-wrap gap-2">
                            <Button 
                                onClick={() => {
                                    if (webhookPointsToOtherSite && !confirmOverwriteExternal) {
                                        setConfirmOverwriteExternal(true);
                                        return;
                                    }
                                    handleUpdateWebhook(false);
                                }} 
                                disabled={isUpdatingWebhook || isWebsiteClientBot}
                                className="!bg-indigo-600 hover:!bg-indigo-700 !text-white text-sm"
                            >
                                {isUpdatingWebhook ? 'Привязка...' : 'Привязать служебного бота к CRM'}
                            </Button>
                            <Button 
                                onClick={() => loadBotStatus(false)} 
                                disabled={isUpdatingWebhook}
                                variant="outline"
                                className="text-sm"
                            >
                                Проверить статус
                            </Button>
                            {(botStatus.pendingCount ?? 0) > 0 && !isWebsiteClientBot && (
                                <Button
                                    onClick={() => handleUpdateWebhook(true)}
                                    disabled={isUpdatingWebhook}
                                    variant="outline"
                                    className="text-sm"
                                >
                                    Перепривязать и сбросить очередь ({botStatus.pendingCount})
                                </Button>
                            )}
                            <Button
                                onClick={() => setShowExternalRestore(prev => !prev)}
                                disabled={isUpdatingWebhook}
                                variant="outline"
                                className="text-sm"
                            >
                                {showExternalRestore ? 'Скрыть возврат Webhook' : 'Вернуть Webhook другому сайту'}
                            </Button>
                        </div>

                        {showExternalRestore && (
                            <div className="p-3 rounded-lg bg-white/90 dark:bg-gray-900/70 border border-indigo-200 dark:border-indigo-800 space-y-2 text-xs">
                                <p className="font-semibold text-gray-800 dark:text-gray-200">
                                    Возврат Webhook на сайт Otelshin.ru
                                </p>
                                <p className="text-gray-600 dark:text-gray-400">
                                    Адрес сайта: <code>{WEBSITE_CLIENT_WEBHOOK_URL}</code>. После переключения замените <code>TELEGRAM_BOT_TOKEN</code> в Vercel проекта <code>crm-otel-shin</code> на токен служебного бота CRM.
                                </p>
                                <div className="flex flex-col sm:flex-row gap-2">
                                    <input
                                        type="url"
                                        value={externalWebhookUrl}
                                        onChange={e => setExternalWebhookUrl(e.target.value)}
                                        placeholder={WEBSITE_CLIENT_WEBHOOK_URL}
                                        className="flex-1 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 px-3 py-1.5 text-xs font-mono text-gray-900 dark:text-white"
                                    />
                                    <Button
                                        onClick={() => handleUpdateWebhook(true, externalWebhookUrl)}
                                        disabled={isUpdatingWebhook || !externalWebhookUrl.trim()}
                                        className="!bg-amber-600 hover:!bg-amber-700 !text-white text-xs whitespace-nowrap"
                                    >
                                        Переключить @{botStatus.botUsername || 'бота'} на этот URL
                                    </Button>
                                </div>
                            </div>
                        )}

                        {/* Возможности служебного бота CRM */}
                        <details className="p-3 rounded-lg bg-white/80 dark:bg-gray-900/60 border border-indigo-100 dark:border-indigo-800/70 text-xs text-gray-700 dark:text-gray-300">
                            <summary className="font-bold text-indigo-900 dark:text-indigo-200 cursor-pointer select-none">
                                Что умеет служебный бот CRM
                            </summary>
                            <ul className="mt-2 space-y-1 list-disc list-inside leading-relaxed">
                                <li><b>Уведомления админу и менеджерам</b> — присылает в Telegram новые заказы, заявки с лендинга/бота и заявки на выдачу (на <code>ADMIN_CHAT_ID</code> и ID из полей ниже).</li>
                                <li><b>Отправка чеков и шаблонов</b> — отправка персональных сообщений, чеков и квитанций клиенту прямо из карточки заказа.</li>
                                <li><b>Массовые рассылки</b> — рассылка по выбранным клиентам (например, должникам или перед сезоном) через раздел «Клиенты».</li>
                                <li><b>Автонапоминания по расписанию (Cron)</b> — ежедневно проверяет сроки хранения и предупреждает клиентов за 7 дней до окончания и в день просрочки.</li>
                                <li><b>Встроенный «Чат» в CRM</b> — переписка с клиентами прямо в CRM и сохранение истории сообщений в базе.</li>
                                <li><b>Определение <code>@username</code> по Chat ID</b> — автоматически подтягивает Telegram-юзернейм клиента в карточку для открытия личного чата по <code>t.me/username</code>.</li>
                            </ul>
                        </details>
                    </div>

            <hr className="dark:border-gray-700"/>

            <div className="p-4 bg-gray-100 dark:bg-gray-800 rounded-md">
                <p className="text-sm text-gray-700 dark:text-gray-300">
                    <b>Токен Telegram бота</b> задаётся в переменных окружения (<code>TELEGRAM_BOT_TOKEN</code>).
                    {botStatus.hasAdminChatId === false && (
                        <span className="block text-xs text-gray-500 dark:text-gray-400 mt-1">
                            Переменная <code>ADMIN_CHAT_ID</code> не задана — заявки из бота не будут пересылаться администратору, пока она не добавлена в переменные окружения.
                        </span>
                    )}
                </p>
            </div>
            <Input 
                label="Chat ID Администраторов" 
                value={settings.adminIds} 
                onChange={e => onChange('adminIds', e.target.value)}
                helperText="ID чатов для админов, через запятую."
            />
            <Input 
                label="Chat ID Менеджеров" 
                value={settings.managerIds} 
                onChange={e => onChange('managerIds', e.target.value)}
                helperText="ID чатов для менеджеров, через запятую."
            />
        </div>
    );
};

const TemplatesTab: React.FC<{ 
    templates: MessageTemplate[]; 
    setTemplates: React.Dispatch<React.SetStateAction<MessageTemplate[]>>;
    showToast: (message: string, type: 'success' | 'error') => void;
}> = ({ templates, setTemplates, showToast }) => {
    
    const [isFormOpen, setIsFormOpen] = useState(false);
    const [originalName, setOriginalName] = useState<string | null>(null);
    const [formData, setFormData] = useState<MessageTemplate>({ 'Название шаблона': '', 'Содержимое (HTML)': '' });
    const [isSaving, setIsSaving] = useState(false);

    const placeholders = getClientHeaders().filter(h => h !== 'id').map(h => `{{${h}}}`);

    const handleEdit = (template: MessageTemplate) => {
        setOriginalName(template['Название шаблона']);
        setFormData(template);
        setIsFormOpen(true);
    };

    const handleAddNew = () => {
        setOriginalName(null);
        setFormData({ 'Название шаблона': '', 'Содержимое (HTML)': '<p>Текст сообщения...</p>' });
        setIsFormOpen(true);
    };

    const handleCancel = () => {
        setIsFormOpen(false);
        setOriginalName(null);
    };

    const handleSave = async () => {
        if (!formData['Название шаблона']) {
            showToast('Введите название шаблона', 'error');
            return;
        }
        setIsSaving(true);
        try {
            if (originalName && originalName !== formData['Название шаблона']) {
                await api.deleteTemplate(originalName);
                await api.addTemplate(formData);
                setTemplates(prev => {
                    const filtered = prev.filter(t => t['Название шаблона'] !== originalName);
                    return [...filtered, formData];
                });
                showToast('Шаблон переименован и сохранен', 'success');
            } 
            else if (originalName) {
                await api.updateTemplate(formData);
                setTemplates(prev => prev.map(t => t['Название шаблона'] === originalName ? formData : t));
                showToast('Шаблон обновлен', 'success');
            }
            else {
                if (templates.some(t => t['Название шаблона'] === formData['Название шаблона'])) {
                    throw new Error('Шаблон с таким именем уже существует');
                }
                await api.addTemplate(formData);
                setTemplates(prev => [...prev, formData]);
                showToast('Шаблон создан', 'success');
            }
            setIsFormOpen(false);
        } catch (e: any) {
            showToast(`Ошибка сохранения: ${e.message}`, 'error');
        } finally {
            setIsSaving(false);
        }
    };

    const handleDelete = async (name: string, e: React.MouseEvent) => {
        e.stopPropagation();
        if (window.confirm(`Вы уверены, что хотите удалить шаблон "${name}"?`)) {
            try {
                await api.deleteTemplate(name);
                setTemplates(prev => prev.filter(t => t['Название шаблона'] !== name));
                showToast('Шаблон удален', 'success');
                if (isFormOpen && originalName === name) {
                    setIsFormOpen(false);
                }
            } catch (e: any) {
                showToast(`Ошибка удаления: ${e.message}`, 'error');
            }
        }
    };

    return (
        <div className="space-y-4">
            {!isFormOpen && (
                <>
                    {templates.length > 0 ? (
                        <div className="space-y-2">
                            {templates.map((template) => (
                                <div 
                                    key={template['Название шаблона']}
                                    onClick={() => handleEdit(template)}
                                    className="flex items-center justify-between p-3 border rounded-lg bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 cursor-pointer hover:border-primary-500 hover:shadow-sm transition-all"
                                >
                                    <div className="flex items-center gap-3">
                                        <div className="p-2 rounded-full bg-primary-100 text-primary-600 dark:bg-primary-900/30 dark:text-primary-300">
                                            <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" /></svg>
                                        </div>
                                        <span className="font-medium text-gray-900 dark:text-gray-100">{template['Название шаблона']}</span>
                                    </div>
                                    <button 
                                        type="button" 
                                        onClick={(e) => handleDelete(template['Название шаблона'], e)}
                                        className="p-2 text-gray-400 hover:text-red-500 transition-colors"
                                    >
                                        <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg>
                                    </button>
                                </div>
                            ))}
                        </div>
                    ) : (
                        <p className="text-center py-8 text-gray-500">Шаблоны не созданы.</p>
                    )}

                    <button
                        type="button"
                        onClick={handleAddNew}
                        className="w-full py-4 border-2 border-dashed border-gray-300 dark:border-gray-700 rounded-xl text-gray-500 dark:text-gray-400 hover:border-primary-500 hover:text-primary-600 dark:hover:border-primary-500 dark:hover:text-primary-400 transition-all flex items-center justify-center gap-2 font-medium bg-gray-50 dark:bg-gray-800/50 hover:bg-white dark:hover:bg-gray-800"
                    >
                        <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" /></svg>
                        Добавить шаблон
                    </button>
                </>
            )}

            {isFormOpen && (
                <div className="transition-all duration-300 animate-in fade-in slide-in-from-top-2 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 p-4 rounded-xl shadow-lg ring-1 ring-black/5">
                    <div className="flex justify-between items-center mb-4 border-b border-gray-100 dark:border-gray-700 pb-2">
                        <span className="text-sm font-bold uppercase tracking-wider text-primary-600 dark:text-primary-400">
                            {originalName ? "Редактирование шаблона" : "Новый шаблон"}
                        </span>
                        <button type="button" onClick={handleCancel} className="text-xs text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 underline">
                            Отменить
                        </button>
                    </div>

                    <div className="space-y-4">
                        <Input
                            label="Название шаблона"
                            value={formData['Название шаблона']}
                            onChange={e => setFormData({ ...formData, 'Название шаблона': e.target.value })}
                            placeholder="Например: Напоминание о долге"
                        />
                        
                        <div>
                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">Текст сообщения</label>
                            <VisualEditor
                                value={formData['Содержимое (HTML)']}
                                onChange={val => setFormData({ ...formData, 'Содержимое (HTML)': val })}
                                placeholders={placeholders}
                            />
                        </div>
                    </div>

                    <div className="mt-6 flex justify-end gap-2">
                        <Button variant="outline" onClick={handleCancel} disabled={isSaving}>Отмена</Button>
                        <Button onClick={handleSave} disabled={isSaving}>
                            {isSaving ? 'Сохранение...' : 'Сохранить шаблон'}
                        </Button>
                    </div>
                </div>
            )}
        </div>
    );
};

const GasSetupTab: React.FC<{onCopy: (text:string) => void}> = ({ onCopy }) => {
    return (
        <div className="space-y-6 max-w-full overflow-hidden">
            <h3 className="text-xl font-semibold text-gray-900 dark:text-white">Настройка Google Apps Script</h3>
            <div className="p-4 bg-yellow-50 dark:bg-yellow-900/20 border-l-4 border-yellow-400 text-yellow-800 dark:text-yellow-200 rounded-md space-y-2 text-sm">
                <p className="font-bold">⚠️ ВАЖНО: Настройка Токена и ID Админа</p>
                <p>В этой версии токен бота и ID админа не задаются в коде напрямую. Используйте <b>Свойства скрипта</b>:</p>
                <ol className="list-decimal list-inside">
                    <li>В редакторе скриптов нажмите иконку <b>Шестеренки</b> (Project Settings).</li>
                    <li>Прокрутите вниз до раздела <b>Script Properties</b>.</li>
                    <li>Добавьте свойство <code>TELEGRAM_BOT_TOKEN</code> со значением вашего токена.</li>
                    <li>Добавьте свойство <code>ADMIN_CHAT_ID</code> с ID вашего Telegram (для уведомлений от бота).</li>
                </ol>
            </div>
            
            <div className="space-y-6">
                <div>
                    <h4 className="text-lg font-semibold text-gray-800 dark:text-gray-200 mb-2">Файл 1: Code.gs (Основная логика CRM)</h4>
                    <p className="text-sm text-gray-600 dark:text-gray-400 mb-3">Вставьте этот код в файл <code>Code.gs</code>. Он отвечает за работу веб-интерфейса CRM.</p>
                    <CodeViewer code={CRM_CODE} title="Code.gs" onCopy={onCopy} />
                </div>

                <div>
                    <h4 className="text-lg font-semibold text-gray-800 dark:text-gray-200 mb-2">Файл 2: Bot.gs (Телеграм Бот)</h4>
                    <p className="text-sm text-gray-600 dark:text-gray-400 mb-3">Создайте файл <code>Bot.gs</code> и вставьте туда этот код. Он содержит логику кнопок, меню и ЛК.</p>
                    <CodeViewer code={BOT_CODE} title="Bot.gs" onCopy={onCopy} />
                </div>
                
                <div>
                    <h4 className="text-lg font-semibold text-gray-800 dark:text-gray-200 mb-2">Файл 3: Router.gs (Маршрутизатор)</h4>
                    <p className="text-sm text-gray-600 dark:text-gray-400 mb-3">Создайте файл <code>Router.gs</code>. Он перенаправляет запросы либо в CRM, либо в Бота.</p>
                    <CodeViewer code={ROUTER_CODE} title="Router.gs" onCopy={onCopy} />
                </div>

                <div className="pt-4 border-t border-gray-200 dark:border-gray-700">
                     <h4 className="text-lg font-semibold text-gray-800 dark:text-gray-200 mb-3">Финальный шаг: Развертывание</h4>
                     <ol className="list-decimal list-inside space-y-2 text-sm text-gray-700 dark:text-gray-300 pl-2">
                        <li>Сохраните все файлы.</li>
                        <li>В редакторе скриптов нажмите синюю кнопку <b>"Начать развертывание" (Deploy)</b>.</li>
                        <li>Выберите <b>"Новое развертывание" (New deployment)</b>.</li>
                        <li>Тип: <b>Веб-приложение</b>. Доступ: <b>Все (Anyone)</b>.</li>
                        <li>Нажмите кнопку <b>"Развернуть" (Deploy)</b>.</li>
                        <li>Скопируйте полученный URL (Web App URL) и вставьте его в поле на вкладке "Основные".</li>
                        <li>
                            <b>Настройка Webhook для бота:</b><br/>
                            <span className="text-gray-500">Откройте в браузере:</span><br/>
                            <code className="bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 p-2 rounded block w-full break-all whitespace-pre-wrap font-mono text-xs my-2">https://api.telegram.org/bot[ВАШ_ТОКЕН]/setWebhook?url=[ВАШ_WEB_APP_URL]</code>
                        </li>
                    </ol>
                </div>
            </div>
        </div>
    );
};

const LogsTab: React.FC<{showToast: (message: string, type: 'success' | 'error') => void;}> = ({ showToast }) => {
    const [logs, setLogs] = useState<AppLog[]>([]);
    const [isLoading, setIsLoading] = useState(false);

    const fetchLogs = async () => {
        setIsLoading(true);
        try {
            const fetchedLogs = await api.fetchLogs();
            setLogs(fetchedLogs);
            showToast('Логи обновлены', 'success');
        } catch (e: any) {
            showToast(`Ошибка загрузки логов: ${e.message}`, 'error');
        } finally {
            setIsLoading(false);
        }
    };
    
    useEffect(() => {
    }, []);

    return (
        <div className="space-y-4">
            <div className="flex justify-between items-center">
                <h3 className="text-xl font-semibold">Системные логи</h3>
                <Button onClick={fetchLogs} disabled={isLoading} variant="outline" className="text-sm">
                    {isLoading ? 'Загрузка...' : 'Обновить'}
                </Button>
            </div>
            <div className="p-4 bg-blue-50 dark:bg-blue-900/20 border-l-4 border-blue-400 text-blue-800 dark:text-blue-200 rounded-md">
                <p className="text-sm">Здесь отображаются последние 50 событий и ошибок, произошедших на сервере. Самые новые вверху.</p>
            </div>
            <div className="overflow-x-auto border border-gray-200 dark:border-gray-700 rounded-lg">
                <table className="min-w-full divide-y divide-gray-200 dark:divide-gray-700">
                    <thead className="bg-gray-50 dark:bg-gray-800">
                        <tr>
                            <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">Время</th>
                            <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">Уровень</th>
                            <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">Действие</th>
                            <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">Сообщение</th>
                        </tr>
                    </thead>
                    <tbody className="bg-white dark:bg-gray-800/20 divide-y divide-gray-200 dark:divide-gray-700">
                        {isLoading ? (
                            <tr><td colSpan={4} className="text-center p-8 text-gray-500">Загрузка логов...</td></tr>
                        ) : logs.length === 0 ? (
                            <tr><td colSpan={4} className="text-center p-8 text-gray-500">Логи пусты.</td></tr>
                        ) : (
                           logs.map((log, index) => (
                               <tr key={index}>
                                   <td className="px-4 py-4 whitespace-nowrap text-sm text-gray-500 dark:text-gray-400 font-mono">
                                       {new Date(log.timestamp).toLocaleString('ru-RU')}
                                   </td>
                                   <td className="px-4 py-4 whitespace-nowrap text-sm">
                                       <span className={`px-2 inline-flex text-xs leading-5 font-semibold rounded-full ${log.level === 'ERROR' ? 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200' : 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200'}`}>
                                           {log.level}
                                       </span>
                                   </td>
                                   <td className="px-4 py-4 whitespace-nowrap text-sm text-gray-700 dark:text-gray-200 font-mono">{log.action}</td>
                                   <td className="px-4 py-4 text-sm text-gray-700 dark:text-gray-200 break-words max-w-md" title={log.details}>{log.message}</td>
                               </tr>
                           ))
                        )}
                    </tbody>
                </table>
            </div>
        </div>
    );
}

const SyncTab: React.FC<{ showToast: (message: string, type: 'success' | 'error') => void }> = ({ showToast }) => {
    const [fetchedData, setFetchedData] = useState<{ clients: any[], archive: any[], masters: any[], templates: any[] } | null>(null);
    const [isLoading, setIsLoading] = useState(false);
    const [importStatus, setImportStatus] = useState('');

    const handleFetchFromGAS = async () => {
        setIsLoading(true);
        try {
            const data = await api.fetchDataForMigration();
            setFetchedData(data);
            showToast(`Успешно загружено: ${data.clients.length} клиентов, ${data.archive.length} в архиве, ${data.masters.length} мастеров, ${data.templates.length} шаблонов.`, 'success');
        } catch(e: any) {
            showToast(`Ошибка загрузки из Google: ${e.message}`, 'error');
        } finally {
            setIsLoading(false);
        }
    };

    const handleImportToVercel = async () => {
        if (!fetchedData) return;
        setIsLoading(true);
        setImportStatus('Начинаем синхронизацию с Vercel Postgres...');
        try {
            const CHUNK_SIZE = 100;
            const clientChunks = [];
            for (let i = 0; i < fetchedData.clients.length; i += CHUNK_SIZE) {
                clientChunks.push(fetchedData.clients.slice(i, i + CHUNK_SIZE));
            }
            
            let totalImported = 0;
            for (const chunk of clientChunks) {
                await api.importDataToVercel(chunk, []);
                totalImported += chunk.length;
                setImportStatus(`Синхронизировано активных клиентов: ${totalImported} / ${fetchedData.clients.length}`);
            }

            const archiveChunks = [];
            for (let i = 0; i < fetchedData.archive.length; i += CHUNK_SIZE) {
                archiveChunks.push(fetchedData.archive.slice(i, i + CHUNK_SIZE));
            }
            
            let totalArchiveImported = 0;
            for (const chunk of archiveChunks) {
                await api.importDataToVercel([], chunk);
                totalArchiveImported += chunk.length;
                setImportStatus(`Синхронизировано архива: ${totalArchiveImported} / ${fetchedData.archive.length}`);
            }

            setImportStatus('Синхронизация Мастеров и Шаблонов...');
            await api.importDataToVercel([], [], fetchedData.masters, fetchedData.templates);

            showToast('Синхронизация успешно завершена!', 'success');
            setImportStatus('Готово! Данные синхронизированы.');
        } catch(e: any) {
            showToast(`Ошибка синхронизации: ${e.message}`, 'error');
            setImportStatus('Ошибка при синхронизации.');
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <div className="space-y-6">
            <h3 className="text-xl font-semibold text-gray-900 dark:text-white">База данных и резервное копирование (Backup)</h3>
            <div className="p-4 bg-emerald-50 dark:bg-emerald-950/20 border-l-4 border-emerald-500 text-emerald-800 dark:text-emerald-200 rounded-md">
                <p className="text-sm">
                    CRM полностью автономна и независима от Google Таблиц. Все данные хранятся на вашем устройстве или в серверной базе PostgreSQL.
                    <br/>
                    Вы можете в любой момент выгрузить полную резервную копию всех договоров, архива, шаблонов и мастеров в один клик.
                </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* 1. Full Database Snapshot Backup */}
                <div className="border border-gray-200 dark:border-gray-700 rounded-xl p-6 bg-white dark:bg-gray-800 flex flex-col items-center text-center shadow-2xs">
                    <div className="w-12 h-12 rounded-full bg-emerald-100 dark:bg-emerald-900/40 flex items-center justify-center text-emerald-600 dark:text-emerald-300 mb-4 font-bold text-xl">
                        📦
                    </div>
                    <h4 className="font-bold text-lg mb-2 text-gray-900 dark:text-white">Полный бэкап базы данных</h4>
                    <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">
                        Скачать единый архивный JSON-файл со всеми 27 клиентами, архивом, шаблонами и мастерами.
                    </p>
                    <Button 
                        onClick={() => {
                            try {
                                const clients = JSON.parse(localStorage.getItem('crm_clients') || '[]');
                                const archive = JSON.parse(localStorage.getItem('crm_archive') || '[]');
                                const templates = JSON.parse(localStorage.getItem('crm_templates') || '[]');
                                const masters = JSON.parse(localStorage.getItem('crm_masters') || '[]');
                                const backup = {
                                    version: '2.0',
                                    exportDate: new Date().toISOString(),
                                    clientsCount: clients.length,
                                    archiveCount: archive.length,
                                    clients,
                                    archive,
                                    templates,
                                    masters
                                };
                                const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
                                const url = URL.createObjectURL(blob);
                                const a = document.createElement('a');
                                a.href = url;
                                a.download = `tire_crm_backup_${new Date().toISOString().split('T')[0]}.json`;
                                a.click();
                                URL.revokeObjectURL(url);
                                showToast(`Резервная копия успешно скачана (${clients.length + archive.length} заказов)!`, 'success');
                            } catch (e: any) {
                                showToast(`Ошибка создания бэкапа: ${e.message}`, 'error');
                            }
                        }} 
                        className="w-full justify-center !bg-emerald-600 hover:!bg-emerald-700 text-white"
                    >
                        Скачать полный бэкап (JSON)
                    </Button>
                </div>

                {/* 2. Sync to Cloud PostgreSQL */}
                <div className="border border-gray-200 dark:border-gray-700 rounded-xl p-6 bg-white dark:bg-gray-800 flex flex-col items-center text-center shadow-2xs">
                    <div className="w-12 h-12 rounded-full bg-blue-100 dark:bg-blue-900/40 flex items-center justify-center text-blue-600 dark:text-blue-300 mb-4 font-bold text-xl">
                        ⚡
                    </div>
                    <h4 className="font-bold text-lg mb-2 text-gray-900 dark:text-white">Синхронизация в PostgreSQL</h4>
                    <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">
                        Загрузить локальную базу данных на облачный сервер Vercel / Neon при подключении.
                    </p>
                    
                    <div className="w-full space-y-3">
                        <Button 
                            onClick={async () => {
                                setIsLoading(true);
                                setImportStatus('Отправка данных в PostgreSQL...');
                                try {
                                    const clients = JSON.parse(localStorage.getItem('crm_clients') || '[]');
                                    const archive = JSON.parse(localStorage.getItem('crm_archive') || '[]');
                                    const templates = JSON.parse(localStorage.getItem('crm_templates') || '[]');
                                    const masters = JSON.parse(localStorage.getItem('crm_masters') || '[]');
                                    await api.importDataToVercel(clients, archive, masters, templates);
                                    showToast('База данных успешно синхронизирована с PostgreSQL!', 'success');
                                    setImportStatus('Синхронизация завершена успешно.');
                                } catch (e: any) {
                                    showToast(`Сообщение: ${e.message}`, 'error');
                                    setImportStatus('Статус: локальное автономное хранилище активно.');
                                } finally {
                                    setIsLoading(false);
                                }
                            }} 
                            disabled={isLoading} 
                            variant="outline"
                            className="w-full justify-center"
                        >
                            {isLoading ? 'Синхронизация...' : 'Синхронизировать в PostgreSQL'}
                        </Button>
                    </div>

                    {importStatus && (
                        <div className="mt-4 text-xs font-mono text-gray-600 dark:text-gray-300 w-full text-center">
                            {importStatus}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};

const Expander: React.FC<{
    title: string;
    isExpanded: boolean;
    setExpanded: (v: boolean) => void;
    children: React.ReactNode;
}> = ({ title, isExpanded, setExpanded, children }) => (
    <div className="border-t dark:border-gray-700 pt-4 mt-4">
        <button 
            onClick={() => setExpanded(!isExpanded)}
            className="flex justify-between items-center w-full text-left font-semibold text-lg text-gray-800 dark:text-gray-200 hover:text-primary-600 dark:hover:text-primary-300 transition-colors"
        >
            <span>{title}</span>
            <svg xmlns="http://www.w3.org/2000/svg" className={`h-5 w-5 transition-transform ${isExpanded ? 'rotate-180' : ''}`} viewBox="0 0 20 20" fill="currentColor">
                <path fillRule="evenodd" d="M5.293 7.293a1 1 0 011.414 0L10 10.586l3.293-3.293a1 1 0 111.414 1.414l-4 4a1 1 0 01-1.414 0l-4-4a1 1 0 010-1.414z" clipRule="evenodd" /></svg>
        </button>
        {isExpanded && <div className="mt-4 prose prose-sm dark:prose-invert max-w-none animate-slide-in-bottom">{children}</div>}
    </div>
);

const AboutTab: React.FC<{ onCopy: (text: string) => void }> = ({ onCopy }) => {
    const descriptionText = `
### 2.1. Дашборд (Панель мониторинга)
Централизованное представление ключевых бизнес-метрик:
- **Финансовые показатели:** Отображение общей выручки, текущего месячного дохода и общей суммы задолженностей.
- **Живая аналитика:** Виджеты "Доход в реальном времени" и "Всего заработано" с анимацией накопления средств.
- **Клиентская база:** Общее количество активных клиентов.
- **Список должников:** Быстрый доступ к клиентам с просроченной оплатой.
- **Список "напоминаний":** Отображение клиентов, у которых срок хранения подходит к концу в ближайшие 30 дней.

### 2.2. Управление клиентами
- **Единая база:** Просмотр, поиск и фильтрация всех клиентов.
- **Карточка клиента:** Детальная информация, история заказов и фото.
- **Массовые действия:** Возможность выбора нескольких клиентов для массовой рассылки или удаления.
- **Сохраненные виды:** Создание персональных наборов фильтров (по статусу, складу, долгу) для быстрого переключения между сегментами базы.

### 2.3. Продвинутое оформление заказов
- **Мульти-комплекты:** Поддержка **разношироких шин** и разных осей. Возможность добавить несколько групп шин в один заказ (например, 2 передних + 2 задних с разными параметрами).
- **Детализация:** Указание DOT-кода для каждой шины отдельно.
- **Умный ввод:** Автодополнение брендов и моделей шин, визуальный селектор размеров.
- **Авто-расчеты:** Калькуляция стоимости с учетом дисков и доп. услуг для каждой группы шин.
- **Архивация:** При оформлении нового заказа для старого клиента, предыдущий заказ автоматически переносится в архив.

### 2.4. Телеграм Бот и ЛК Клиента (v2.0)
- **Полноценный Бот:** Встроенный скрипт (\`Bot.gs\`) обеспечивает работу Telegram-бота.
- **Личный кабинет:** Клиенты могут видеть статус своих шин, сроки хранения и фото договора прямо в Telegram.
- **Продление и Выдача:** Заявки на продление хранения или выдачу шин оформляются через бота и попадают менеджеру.
- **Мастера:** Уведомления мастерам о новых записях.

### 2.5. Управление Мастерами
- **Справочник сотрудников:** Ведение списка мастеров/партнеров.
- **Запись:** Функционал для записи клиента к конкретному мастеру на определенное время.
- **Уведомления:** Автоматическая отправка деталей записи мастеру в Telegram.

### 2.6. Технологии и Настройки
- **Фото:** Загрузка и хранение фото на Google Drive.
- **Архитектура:** Использование \`metadata\` для хранения сложных структур данных (группы шин) в Google Sheets.
- **WYSIWYG:** Визуальный редактор HTML для настройки шаблонов сообщений.
`;

    const promptText = `
System Prompt:
You are a world-class senior frontend engineer. Build a CRM for a tire storage business.

**App Name:** Tire Storage CRM (CRM-OtelShun.ru)

**Tech Stack:** React 19, TypeScript, Tailwind CSS, Google Sheets (Backend), Google Apps Script.

**Architecture:**
*   **Frontend:** Single Page App.
*   **Backend:** GAS Web App (\`doPost\`).
*   **Files:** \`Code.gs\` (CRM logic), \`Bot.gs\` (Telegram Bot logic), \`Router.gs\` (Entry point).
*   **Data:** Clients stored in 'WebBase' sheet. Complex data (tire groups) stored as JSON string in \`metadata\` column.

**Key Features:**
1.  **Multi-Group Tire Input:** Support for adding multiple groups of tires (e.g., staggered sets) per client. UI handles Brand/Model/Size/DOT per group.
2.  **Masters & Scheduling:** 'Masters' tab to manage employees. Schedule appointments and send Telegram notifications to masters.
3.  **Telegram Bot Integration:** Backend handles webhooks for a client-facing bot (Signup, Personal Cabinet, Extension flows).
4.  **Dashboard:** Real-time income counters, expiration lists.
5.  **Settings:** Config for Scripts, Visual Editor for templates (HTML), Masters management.
6.  **Saved Views:** Filter presets for the client list.

**Data Model:**
*   \`Client\`: Includes \`metadata\` (JSON) for \`TireGroup[]\`.
*   \`TireGroup\`: { brand, model, size, season, rims, dot, price }.
`;

    const [isDescriptionExpanded, setIsDescriptionExpanded] = useState(false);
    const [isPromptExpanded, setIsPromptExpanded] = useState(false);

    const formatMarkdownToHtml = (markdown: string) => {
        let html = markdown
            .replace(/^### (.*$)/gim, '<h3 class="text-lg font-semibold mt-4 mb-2">$1</h3>')
            .replace(/^## (.*$)/gim, '<h2 class="text-xl font-bold mt-6 mb-3 border-b pb-2 dark:border-gray-600">$1</h2>')
            .replace(/^# (.*$)/gim, '<h1 class="text-2xl font-bold mt-6 mb-4 border-b-2 pb-2 dark:border-gray-500">$1</h1>')
            .replace(/\*\*(.*?)\*\*/gim, '<strong>$1</strong>')
            .replace(/__(.*?)__/gim, '<strong>$1</strong>')
            .replace(/`([^`]+)`/gim, '<code class="font-mono bg-gray-200 dark:bg-gray-700 p-1 rounded text-sm">$1</code>');
            
        html = html.replace(/^\s*[-*] (.*)/gim, '<li>$1</li>');
        html = html.replace(/(<li>.*<\/li>)/gs, '<ul class="list-disc list-inside space-y-1 my-2">$1</ul>');

        return html.split('\n\n').map(p => {
             const trimmed = p.trim();
             if (trimmed === '') return '';
             if (trimmed.startsWith('<ul') || trimmed.startsWith('<h')) return p;
             return `<p>${trimmed.replace(/\n/g, '<br/>')}</p>`;
        }).join('');
    };

    const formattedDescription = formatMarkdownToHtml(descriptionText);

    return (
        <div className="space-y-4 text-gray-700 dark:text-gray-300">
            <h3 className="text-xl font-semibold">О проекте Tire Storage CRM</h3>
            <p>Это приложение разработано для упрощения управления клиентской базой шинного хранения.</p>
            <p><b>Версия приложения:</b> 3.6.5 (Vercel Native)</p>
            
            <Expander title="Подробное описание функций" isExpanded={isDescriptionExpanded} setExpanded={setIsDescriptionExpanded}>
                <div dangerouslySetInnerHTML={{ __html: formattedDescription }} />
            </Expander>

            <Expander title="Промт для воссоздания CRM" isExpanded={isPromptExpanded} setExpanded={setIsPromptExpanded}>
                <CodeViewer code={promptText} title="Prompt.txt" onCopy={onCopy} />
            </Expander>
        </div>
    );
};


interface SettingsProps {
  initialSettings: SettingsType;
  initialTemplates: MessageTemplate[];
  initialMasters: Master[]; // Kept for prop compatibility, but unused
  clients: Client[];
  onSave: () => void;
  needsSetup: boolean;
}

export const Settings: React.FC<SettingsProps> = ({ initialSettings, initialTemplates, clients, onSave, needsSetup }) => {
  const [activeTab, setActiveTab] = useState(needsSetup ? 'general' : 'general');
  const [settings, setSettings] = useState(initialSettings);
  const [templates, setTemplates] = useState(initialTemplates);
  const [isSaving, setIsSaving] = useState(false);
  
  const [localToasts, setLocalToasts] = useState<any[]>([]);
  
  const addLocalToast = (message: string, type: 'success' | 'error') => {
       const id = Date.now().toString();
       const duration = type === 'error' ? 0 : 4000;
       setLocalToasts(prev => [...prev, { id, message, type, duration }]);
  };
  
  const removeLocalToast = (id: string) => {
      setLocalToasts(prev => prev.filter(t => t.id !== id));
  };

  useEffect(() => {
    setSettings(initialSettings);
  }, [initialSettings]);
  useEffect(() => {
    setTemplates(initialTemplates);
  }, [initialTemplates]);

  const handleSettingsChange = (field: keyof SettingsType, value: any) => {
    setSettings(prev => ({ ...prev, [field]: value }));
  };
  
  const handleSave = async () => {
    setIsSaving(true);
    try {
      await api.saveSettings(settings);
      addLocalToast('Настройки сохранены!', 'success');
      onSave();
    } catch (e: any) {
      addLocalToast(`Ошибка сохранения: ${e.message}`, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleCopyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text).then(() => {
        addLocalToast('Скопировано в буфер обмена!', 'success');
    }, () => {
        addLocalToast('Не удалось скопировать.', 'error');
    });
  };
  
   const TABS = [
        { 
            id: 'general', 
            label: 'Основные', 
            icon: (
                <svg className="w-5 h-5" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M10.5 6h9.75M10.5 6a1.5 1.5 0 11-3 0m3 0a1.5 1.5 0 10-3 0M3.75 6H7.5m3 12h9.75m-9.75 0a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m-3.75 0H7.5m9-6h3.75m-3.75 0a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m-9.75 0h9.75" />
                </svg>
            ) 
        },
        { 
            id: 'selftest', 
            label: 'Автотест', 
            icon: (
                <svg className="w-5 h-5" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75m-3-7.036A11.959 11.959 0 013.598 6 11.99 11.99 0 003 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285z" />
                </svg>
            ) 
        },
        { 
            id: 'templates', 
            label: 'Шаблоны', 
            icon: (
                <svg className="w-5 h-5" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m0 12.75h7.5m-7.5 3H12M10.5 2.25H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z" />
                </svg>
            ) 
        },
        { 
            id: 'logs', 
            label: 'Логи', 
            icon: (
                <svg className="w-5 h-5" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25H12" />
                </svg>
            ) 
        },
        { 
            id: 'migration', 
            label: 'База данных и бэкап', 
            icon: <ArrowPathIcon /> 
        },
        { 
            id: 'about', 
            label: 'О проекте', 
            icon: (
                <svg className="w-5 h-5" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M11.25 11.25l.041-.02a.75.75 0 011.063.852l-.708 2.836a.75.75 0 001.063.853l.041-.021M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-9-3.75h.008v.008H12V8.25z" />
                </svg>
            ) 
        }
    ];

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6">
      <ToastContainer toasts={localToasts} removeToast={removeLocalToast} />
      
      <div className="border-b border-gray-200 dark:border-gray-700">
        <nav className="-mb-px flex space-x-4 overflow-x-auto pb-1 no-scrollbar" aria-label="Tabs">
            {TABS.map(tab => (
                 <TabButton key={tab.id} active={activeTab === tab.id} onClick={() => setActiveTab(tab.id)} icon={tab.icon}>
                    {tab.label}
                 </TabButton>
            ))}
        </nav>
      </div>
      
      <Card>
        {activeTab === 'general' && <GeneralSettingsTab settings={settings} onChange={handleSettingsChange} showToast={addLocalToast} />}
        {activeTab === 'selftest' && <SystemSelfTest showToast={addLocalToast} />}
        {activeTab === 'templates' && <TemplatesTab templates={templates} setTemplates={setTemplates} showToast={addLocalToast}/>}
        {activeTab === 'migration' && <SyncTab showToast={addLocalToast} />}
        {activeTab === 'logs' && <LogsTab showToast={addLocalToast} />}
        {activeTab === 'about' && <AboutTab onCopy={handleCopyToClipboard} />}
      </Card>
      
      {activeTab === 'general' && (
          <div className="flex justify-end mt-6">
              <Button onClick={handleSave} disabled={isSaving} size="lg" className="w-full sm:w-auto">
                  {isSaving ? 'Сохранение...' : 'Сохранить изменения'}
              </Button>
          </div>
      )}
    </div>
  );
};
