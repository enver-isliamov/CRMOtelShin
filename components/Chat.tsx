import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ChatMessage, Client } from '../types';
import { api } from '../services/api';
import { getClientTelegramUsername, getTelegramExternalUrl } from '../utils/debtBilling';
import { ArrowLeftIcon, ArrowTopRightOnSquareIcon, SearchIcon } from './icons/Icons';
import { authFetch } from '../services/firebaseAuth';

interface ChatProps {
    clients: Client[];
}

interface ChatSession {
    chat_id: string;
    client_id: string | null;
    client_name: string;
    content: string; // last message or summary
    created_at: string;
    direction: 'inbound' | 'outbound';
    hasTelegramId?: boolean;
}

const LOCAL_CHAT_STORAGE_PREFIX = 'crm_chat_messages_v1_';
const attemptedChatUsernameLookups = new Set<string>();

function loadLocalMessages(chatKey: string): ChatMessage[] {
    try {
        const raw = localStorage.getItem(`${LOCAL_CHAT_STORAGE_PREFIX}${chatKey}`);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

function saveLocalMessages(chatKey: string, list: ChatMessage[]): void {
    try {
        localStorage.setItem(`${LOCAL_CHAT_STORAGE_PREFIX}${chatKey}`, JSON.stringify(list.slice(-200)));
    } catch {
        // ignore storage quota errors
    }
}

function mergeMessages(serverList: ChatMessage[], localList: ChatMessage[]): ChatMessage[] {
    const byKey = new Map<string, ChatMessage>();
    const pushItem = (msg: ChatMessage) => {
        const key = `${msg.direction}_${msg.content}_${String(msg.created_at || '').slice(0, 16)}`;
        if (!byKey.has(key)) {
            byKey.set(key, msg);
        }
    };
    serverList.forEach(pushItem);
    localList.forEach(pushItem);
    return Array.from(byKey.values()).sort(
        (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
    );
}

export function Chat({ clients }: ChatProps) {
    const [searchParams, setSearchParams] = useSearchParams();
    const urlChatId = searchParams.get('chatId');
    const urlClientId = searchParams.get('clientId');

    const [serverSessions, setServerSessions] = useState<ChatSession[]>([]);
    const [selectedChatId, setSelectedChatId] = useState<string | null>(null);
    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [inputText, setInputText] = useState('');
    const [searchQuery, setSearchQuery] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const [isSending, setIsSending] = useState(false);
    const [sendFeedback, setSendFeedback] = useState<string | null>(null);
    const [resolvedUsernames, setResolvedUsernames] = useState<Record<string, string>>({});
    const [isResolvingUsername, setIsResolvingUsername] = useState(false);
    const messagesEndRef = useRef<HTMLDivElement>(null);

    // Fetch backend chat sessions
    useEffect(() => {
        authFetch('/api/messages?mode=chats')
            .then(res => {
                if (res.ok && res.headers.get('content-type')?.includes('application/json')) {
                    return res.json();
                }
                return [];
            })
            .then(data => {
                if (Array.isArray(data)) {
                    setServerSessions(data);
                }
            })
            .catch(() => {});
    }, []);

    // Build unified sessions list (backend sessions + clients with Chat ID + deep-linked client)
    const sessions = useMemo<ChatSession[]>(() => {
        const map = new Map<string, ChatSession>();

        serverSessions.forEach(s => {
            if (!s?.chat_id) return;
            const key = String(s.chat_id);
            map.set(key, { ...s, chat_id: key, hasTelegramId: true });
        });

        clients.forEach(c => {
            const rawChatId = String(c['Chat ID'] || '').trim();
            if (!rawChatId) return;
            if (!map.has(rawChatId)) {
                const localMsgs = loadLocalMessages(rawChatId);
                const lastLocal = localMsgs[localMsgs.length - 1];
                map.set(rawChatId, {
                    chat_id: rawChatId,
                    client_id: c.id,
                    client_name: c['Имя клиента'] || 'Клиент',
                    content:
                        lastLocal?.content ||
                        `Договор: ${c['Договор'] || 'Б/Н'}${c['Номер Авто'] ? ` · ${c['Номер Авто']}` : ''}`,
                    created_at: lastLocal?.created_at || new Date().toISOString(),
                    direction: lastLocal?.direction || 'inbound',
                    hasTelegramId: true,
                });
            } else {
                const existing = map.get(rawChatId)!;
                if (!existing.client_id) {
                    existing.client_id = c.id;
                }
                if (!existing.client_name || existing.client_name === 'Клиент') {
                    existing.client_name = c['Имя клиента'] || existing.client_name;
                }
            }
        });

        // Ensure deep-linked client from ?clientId=... or ?chatId=... is always present in list
        if (urlClientId) {
            const matched = clients.find(c => String(c.id) === String(urlClientId));
            if (matched) {
                const key = String(matched['Chat ID'] || '').trim() || `client_${matched.id}`;
                if (!map.has(key)) {
                    const localMsgs = loadLocalMessages(key);
                    const lastLocal = localMsgs[localMsgs.length - 1];
                    map.set(key, {
                        chat_id: key,
                        client_id: matched.id,
                        client_name: matched['Имя клиента'] || 'Клиент',
                        content:
                            lastLocal?.content ||
                            `Договор: ${matched['Договор'] || 'Б/Н'}${matched['Номер Авто'] ? ` · ${matched['Номер Авто']}` : ''}`,
                        created_at: lastLocal?.created_at || new Date().toISOString(),
                        direction: lastLocal?.direction || 'inbound',
                        hasTelegramId: Boolean(String(matched['Chat ID'] || '').trim()),
                    });
                }
            }
        } else if (urlChatId && !map.has(urlChatId)) {
            map.set(urlChatId, {
                chat_id: urlChatId,
                client_id: null,
                client_name: `Telegram ${urlChatId}`,
                content: 'Новый диалог',
                created_at: new Date().toISOString(),
                direction: 'inbound',
                hasTelegramId: true,
            });
        }

        return Array.from(map.values()).sort(
            (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
        );
    }, [serverSessions, clients, urlChatId, urlClientId]);

    // Auto-select session from URL parameters (?chatId=...&clientId=...)
    useEffect(() => {
        if (urlChatId) {
            setSelectedChatId(urlChatId);
            return;
        }
        if (urlClientId) {
            const matched = clients.find(c => String(c.id) === String(urlClientId));
            if (matched) {
                const key = String(matched['Chat ID'] || '').trim() || `client_${matched.id}`;
                setSelectedChatId(key);
            }
        }
    }, [urlChatId, urlClientId, clients]);

    const filteredSessions = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        if (!q) return sessions;
        return sessions.filter(s => {
            const clientObj = clients.find(
                c => String(c.id) === String(s.client_id) || String(c['Chat ID'] || '') === s.chat_id
            );
            return (
                s.client_name.toLowerCase().includes(q) ||
                s.chat_id.toLowerCase().includes(q) ||
                s.content.toLowerCase().includes(q) ||
                String(clientObj?.['Телефон'] || '').toLowerCase().includes(q) ||
                String(clientObj?.['Номер Авто'] || '').toLowerCase().includes(q)
            );
        });
    }, [sessions, searchQuery, clients]);

    const activeSession = useMemo(
        () => sessions.find(s => s.chat_id === selectedChatId) || null,
        [sessions, selectedChatId]
    );

    const activeClient = useMemo(() => {
        if (!selectedChatId) return null;
        if (activeSession?.client_id) {
            const byId = clients.find(c => String(c.id) === String(activeSession.client_id));
            if (byId) return byId;
        }
        return (
            clients.find(
                c =>
                    String(c['Chat ID'] || '').trim() === selectedChatId ||
                    `client_${c.id}` === selectedChatId
            ) || null
        );
    }, [selectedChatId, activeSession, clients]);

    const rawActiveChatId = String(
        activeClient?.['Chat ID'] || (activeSession?.hasTelegramId ? selectedChatId : '') || ''
    ).trim();
    const numericActiveChatId =
        rawActiveChatId && rawActiveChatId !== '0' && /^\d+$/.test(rawActiveChatId)
            ? rawActiveChatId
            : '';

    const effectiveActiveClient = useMemo<Partial<Client> | null>(() => {
        const resolved = numericActiveChatId ? resolvedUsernames[numericActiveChatId] : '';
        if (!activeClient) {
            if (!numericActiveChatId) return null;
            return {
                'Chat ID': numericActiveChatId,
                ...(resolved ? { 'Telegram Username': resolved } : {}),
            };
        }
        if (resolved && !activeClient['Telegram Username']) {
            return { ...activeClient, 'Telegram Username': resolved };
        }
        return activeClient;
    }, [activeClient, numericActiveChatId, resolvedUsernames]);

    const activeTelegramUsername = useMemo(
        () => getClientTelegramUsername(effectiveActiveClient),
        [effectiveActiveClient]
    );

    const telegramExternalUrl = useMemo(
        () => getTelegramExternalUrl(effectiveActiveClient),
        [effectiveActiveClient]
    );

    const hasBoundTelegramId = Boolean(
        activeClient ? String(activeClient['Chat ID'] || '').trim() : activeSession?.hasTelegramId
    );

    // Auto-resolve @username from numeric Chat ID when opening a chat
    useEffect(() => {
        if (!numericActiveChatId || activeTelegramUsername) return;
        if (attemptedChatUsernameLookups.has(numericActiveChatId)) return;
        attemptedChatUsernameLookups.add(numericActiveChatId);

        let cancelled = false;
        api.resolveTelegramUsername(numericActiveChatId, activeClient?.id)
            .then(res => {
                if (!cancelled && res.found && res.username) {
                    setResolvedUsernames(prev => ({
                        ...prev,
                        [numericActiveChatId]: res.username!,
                    }));
                }
            })
            .catch(() => {});

        return () => {
            cancelled = true;
        };
    }, [numericActiveChatId, activeTelegramUsername, activeClient?.id]);

    const handleResolveChatUsername = async () => {
        if (!numericActiveChatId || isResolvingUsername) return;
        setIsResolvingUsername(true);
        try {
            const res = await api.resolveTelegramUsername(numericActiveChatId, activeClient?.id);
            if (res.found && res.username) {
                setResolvedUsernames(prev => ({
                    ...prev,
                    [numericActiveChatId]: res.username!,
                }));
                setSendFeedback(`Найден ${res.username} и сохранён в карточку клиента.`);
            } else {
                setSendFeedback(res.message || 'У клиента в Telegram не указан @username.');
            }
        } catch (err: any) {
            setSendFeedback(err?.message || 'Не удалось получить @username из Telegram.');
        } finally {
            setIsResolvingUsername(false);
        }
    };

    // Fetch messages for selected chat
    useEffect(() => {
        if (!selectedChatId) return;

        setSendFeedback(null);
        const localInitial = loadLocalMessages(selectedChatId);
        setMessages(localInitial);

        const isSyntheticLocalOnly = selectedChatId.startsWith('client_');
        if (isSyntheticLocalOnly) {
            setIsLoading(false);
            return;
        }

        setIsLoading(true);
        const loadMessages = () =>
            authFetch(`/api/messages?chat_id=${encodeURIComponent(selectedChatId)}`)
                .then(res => {
                    if (res.ok && res.headers.get('content-type')?.includes('application/json')) {
                        return res.json();
                    }
                    return [];
                })
                .then(data => {
                    const serverArr = Array.isArray(data) ? data : [];
                    const merged = mergeMessages(serverArr, loadLocalMessages(selectedChatId));
                    setMessages(merged);
                    setIsLoading(false);
                    scrollToBottom();
                })
                .catch(() => {
                    setIsLoading(false);
                });

        loadMessages();

        const interval = setInterval(() => {
            authFetch(`/api/messages?chat_id=${encodeURIComponent(selectedChatId)}`)
                .then(res => {
                    if (res.ok && res.headers.get('content-type')?.includes('application/json')) {
                        return res.json();
                    }
                    return null;
                })
                .then(data => {
                    if (Array.isArray(data)) {
                        const merged = mergeMessages(data, loadLocalMessages(selectedChatId));
                        setMessages(prev => {
                            if (merged.length !== prev.length) {
                                scrollToBottom();
                                return merged;
                            }
                            return prev;
                        });
                    }
                })
                .catch(() => {});
        }, 8000);

        return () => clearInterval(interval);
    }, [selectedChatId]);

    const scrollToBottom = () => {
        setTimeout(() => {
            messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
        }, 80);
    };

    const handleSelectSession = (session: ChatSession) => {
        setSelectedChatId(session.chat_id);
        const nextParams = new URLSearchParams();
        if (session.hasTelegramId !== false && !session.chat_id.startsWith('client_')) {
            nextParams.set('chatId', session.chat_id);
        }
        if (session.client_id) {
            nextParams.set('clientId', session.client_id);
        }
        setSearchParams(nextParams, { replace: true });
    };

    const handleSendMessage = async () => {
        if (!inputText.trim() || !selectedChatId || isSending) return;

        const clientId = activeClient?.id || activeSession?.client_id || '';
        const msgText = inputText.trim();
        const telegramTargetId = activeClient
            ? String(activeClient['Chat ID'] || '').trim()
            : selectedChatId.startsWith('client_')
            ? ''
            : selectedChatId;

        const newMsg: ChatMessage = {
            id: Date.now(),
            chat_id: selectedChatId,
            client_id: clientId,
            direction: 'outbound',
            type: 'text',
            content: msgText,
            status: 'sent',
            created_at: new Date().toISOString(),
        };

        const updatedLocal = [...messages, newMsg];
        setMessages(updatedLocal);
        saveLocalMessages(selectedChatId, updatedLocal);
        setInputText('');
        setSendFeedback(null);
        scrollToBottom();

        if (!telegramTargetId) {
            setSendFeedback('Chat ID не привязан: сообщение сохранено в истории чата. Используйте кнопку «Открыть в Telegram» выше.');
            return;
        }

        setIsSending(true);
        try {
            const resp = await authFetch('/api/messages', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    chat_id: telegramTargetId,
                    text: msgText,
                    client_id: clientId,
                }),
            });

            if (!resp.ok) {
                const fallback = await api.sendMessage(telegramTargetId, msgText);
                if (!fallback.success) {
                    setSendFeedback(fallback.message || 'Сохранено локально (Telegram Bot не ответил).');
                }
            }
        } catch {
            try {
                const fallback = await api.sendMessage(telegramTargetId, msgText);
                if (!fallback.success) {
                    setSendFeedback(fallback.message || 'Сохранено локально.');
                }
            } catch {
                setSendFeedback('Сообщение сохранено в истории чата.');
            }
        } finally {
            setIsSending(false);
        }
    };

    return (
        <div className="flex h-[calc(100vh-4rem)] bg-white dark:bg-gray-900 overflow-hidden">
            {/* Sidebar List (Hidden on mobile if a chat is active) */}
            <div className={`${selectedChatId ? 'hidden md:flex' : 'flex w-full'} md:w-80 lg:w-96 flex-col border-r border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900`}>
                <div className="p-3.5 border-b border-gray-200 dark:border-gray-800 space-y-2.5">
                    <div className="flex justify-between items-center">
                        <h2 className="text-base font-bold text-gray-900 dark:text-white">Переписка Telegram</h2>
                        <span className="text-xs bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 py-0.5 px-2 rounded-md font-mono font-semibold tabular-nums">
                            {filteredSessions.length}
                        </span>
                    </div>
                    <div className="relative">
                        <SearchIcon className="w-4 h-4 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                            type="text"
                            value={searchQuery}
                            onChange={e => setSearchQuery(e.target.value)}
                            placeholder="Поиск по имени, авто, телефону..."
                            className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-primary-500"
                        />
                    </div>
                </div>
                <ul className="flex-1 overflow-y-auto divide-y divide-gray-100 dark:divide-gray-800">
                    {filteredSessions.map(session => {
                        const isSelected = selectedChatId === session.chat_id;
                        return (
                            <li
                                key={session.chat_id}
                                onClick={() => handleSelectSession(session)}
                                className={`p-3.5 cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-800/70 transition-colors ${
                                    isSelected ? 'bg-primary-50/80 dark:bg-primary-900/20 border-l-2 border-l-primary-600' : ''
                                }`}
                            >
                                <div className="flex justify-between items-start gap-2 mb-1">
                                    <span className="font-semibold text-sm text-gray-900 dark:text-gray-100 truncate">
                                        {session.client_name}
                                    </span>
                                    <span className="text-[11px] text-gray-400 whitespace-nowrap tabular-nums">
                                        {new Date(session.created_at).toLocaleDateString('ru-RU')}
                                    </span>
                                </div>
                                <p className="text-xs text-gray-500 dark:text-gray-400 truncate">
                                    {session.direction === 'outbound' && (
                                        <span className="text-primary-600 dark:text-primary-400 font-medium">Вы: </span>
                                    )}
                                    {session.content}
                                </p>
                            </li>
                        );
                    })}
                    {filteredSessions.length === 0 && (
                        <li className="p-8 text-center text-xs text-gray-400">
                            Нет активных диалогов
                        </li>
                    )}
                </ul>
            </div>

            {/* Chat Area */}
            <div className={`${!selectedChatId ? 'hidden md:flex' : 'flex'} flex-1 flex-col min-w-0`}>
                {selectedChatId ? (
                    <>
                        {/* Conversation Header */}
                        <div className="px-3.5 py-3 border-b border-gray-200 dark:border-gray-800 flex items-center justify-between gap-2.5 bg-gray-50/80 dark:bg-gray-900 shrink-0">
                            <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                <button
                                    type="button"
                                    onClick={() => setSelectedChatId(null)}
                                    className="md:hidden p-2 -ml-1 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-800 text-gray-600 dark:text-gray-300 transition-colors shrink-0"
                                    title="Назад к списку"
                                >
                                    <ArrowLeftIcon className="w-5 h-5" />
                                </button>
                                <div className="min-w-0 flex-1">
                                    <h3 className="font-bold text-sm sm:text-base text-gray-900 dark:text-white truncate">
                                        {activeClient?.['Имя клиента'] || activeSession?.client_name || 'Чат'}
                                    </h3>
                                    <div className="flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400 truncate">
                                        {activeTelegramUsername && (
                                            <>
                                                <a
                                                    href={`https://t.me/${activeTelegramUsername}`}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="font-mono font-semibold text-sky-600 dark:text-sky-400 hover:underline"
                                                    title={`Открыть @${activeTelegramUsername} в Telegram`}
                                                >
                                                    @{activeTelegramUsername}
                                                </a>
                                                <span>·</span>
                                            </>
                                        )}
                                        {hasBoundTelegramId ? (
                                            <span className="font-mono">
                                                ID: {activeClient?.['Chat ID'] || selectedChatId}
                                            </span>
                                        ) : (
                                            <span className="text-amber-600 dark:text-amber-400">
                                                Chat ID не привязан
                                            </span>
                                        )}
                                        {numericActiveChatId && !activeTelegramUsername && (
                                            <button
                                                type="button"
                                                onClick={handleResolveChatUsername}
                                                disabled={isResolvingUsername}
                                                className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 hover:bg-sky-100 dark:hover:bg-sky-900/60 transition-colors disabled:opacity-50"
                                                title="Получить @username из Telegram по Chat ID"
                                            >
                                                {isResolvingUsername ? '...' : 'Узнать @'}
                                            </button>
                                        )}
                                        {activeClient?.['Номер Авто'] && (
                                            <>
                                                <span>·</span>
                                                <span className="font-mono font-semibold text-gray-700 dark:text-gray-300">
                                                    {activeClient['Номер Авто']}
                                                </span>
                                            </>
                                        )}
                                        {activeClient?.['Договор'] && (
                                            <>
                                                <span className="hidden sm:inline">·</span>
                                                <span className="hidden sm:inline font-mono">
                                                    #{activeClient['Договор']}
                                                </span>
                                            </>
                                        )}
                                    </div>
                                </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                                {activeClient && (
                                    <Link
                                        to={`/clients/${activeClient.id}`}
                                        className="px-2.5 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 text-xs font-semibold text-gray-700 dark:text-gray-200 transition-colors whitespace-nowrap"
                                    >
                                        Карточка
                                    </Link>
                                )}
                                {telegramExternalUrl && (
                                    <a
                                        href={telegramExternalUrl}
                                        target={telegramExternalUrl.startsWith('tg://') ? undefined : '_blank'}
                                        rel={telegramExternalUrl.startsWith('tg://') ? undefined : 'noopener noreferrer'}
                                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors whitespace-nowrap"
                                        title={
                                            activeTelegramUsername
                                                ? `Открыть @${activeTelegramUsername} в Telegram`
                                                : telegramExternalUrl.startsWith('tg://')
                                                ? `Открыть в Telegram по Chat ID (${numericActiveChatId || activeClient?.['Chat ID']})`
                                                : 'Открыть чат напрямую в Telegram'
                                        }
                                    >
                                        <span>{activeTelegramUsername ? `@${activeTelegramUsername}` : 'Telegram'}</span>
                                        <ArrowTopRightOnSquareIcon className="w-3.5 h-3.5" />
                                    </a>
                                )}
                            </div>
                        </div>

                        {/* Messages Thread */}
                        <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-gray-100/80 dark:bg-gray-950">
                            {isLoading && messages.length === 0 && (
                                <div className="text-center text-xs text-gray-400 py-8">
                                    Загрузка сообщений...
                                </div>
                            )}
                            {!isLoading && messages.length === 0 && (
                                <div className="max-w-sm mx-auto mt-10 p-4 rounded-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 text-center space-y-2">
                                    <p className="text-sm font-semibold text-gray-800 dark:text-gray-200">
                                        Переписка с {activeClient?.['Имя клиента'] || activeSession?.client_name || 'клиентом'}
                                    </p>
                                    <p className="text-xs text-gray-500 dark:text-gray-400 leading-relaxed">
                                        {hasBoundTelegramId
                                            ? 'Напишите сообщение ниже — оно отправится клиенту в Telegram и сохранится в истории.'
                                            : 'Telegram Chat ID пока не привязан к боту. Вы можете открыть диалог напрямую в Telegram по номеру телефона или оставить заметку в переписке.'}
                                    </p>
                                </div>
                            )}
                            {messages.map((msg, idx) => (
                                <div
                                    key={msg.id || idx}
                                    className={`flex ${msg.direction === 'outbound' ? 'justify-end' : 'justify-start'}`}
                                >
                                    <div
                                        className={`max-w-[78%] rounded-2xl px-3.5 py-2.5 shadow-xs ${
                                            msg.direction === 'outbound'
                                                ? 'bg-blue-600 text-white rounded-br-none'
                                                : 'bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-200 rounded-bl-none border border-gray-200/70 dark:border-gray-700/70'
                                        }`}
                                    >
                                        <p className="text-sm whitespace-pre-wrap break-words leading-relaxed">
                                            {msg.content}
                                        </p>
                                        <div
                                            className={`text-[10px] mt-1 text-right tabular-nums ${
                                                msg.direction === 'outbound' ? 'text-blue-200' : 'text-gray-400'
                                            }`}
                                        >
                                            {new Date(msg.created_at).toLocaleTimeString('ru-RU', {
                                                hour: '2-digit',
                                                minute: '2-digit',
                                            })}
                                        </div>
                                    </div>
                                </div>
                            ))}
                            <div ref={messagesEndRef} />
                        </div>

                        {/* Input Composer */}
                        <div className="p-3 sm:p-4 bg-white dark:bg-gray-900 border-t border-gray-200 dark:border-gray-800 space-y-2 shrink-0">
                            {sendFeedback && (
                                <p className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 px-3 py-1.5 rounded-lg">
                                    {sendFeedback}
                                </p>
                            )}
                            <div className="flex gap-2">
                                <input
                                    type="text"
                                    value={inputText}
                                    onChange={e => setInputText(e.target.value)}
                                    onKeyDown={e => e.key === 'Enter' && handleSendMessage()}
                                    placeholder="Напишите сообщение клиенту..."
                                    className="flex-1 px-3.5 py-2.5 text-sm border border-gray-300 dark:border-gray-700 rounded-xl bg-gray-50 dark:bg-gray-800 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none"
                                />
                                <button
                                    type="button"
                                    onClick={handleSendMessage}
                                    disabled={!inputText.trim() || isSending}
                                    className="px-4 py-2.5 bg-blue-600 text-white rounded-xl hover:bg-blue-700 disabled:opacity-50 transition-colors text-sm font-semibold whitespace-nowrap"
                                >
                                    {isSending ? 'Отправка...' : 'Отправить'}
                                </button>
                            </div>
                        </div>
                    </>
                ) : (
                    <div className="flex-1 flex items-center justify-center text-sm text-gray-400 p-6 text-center">
                        Выберите клиента слева, чтобы открыть переписку
                    </div>
                )}
            </div>
        </div>
    );
}
