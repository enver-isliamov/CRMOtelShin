<div align="center">

<img src="src/assets/images/hero_tire_warehouse_1796979737424.jpg" alt="OtelShin CRM — система учёта сезонного хранения шин" width="100%" />

# OtelShin CRM

**Облачная CRM и Telegram-экосистема для центров сезонного хранения шин и шиномонтажей**

Учёт клиентов и ячеек хранения · Авторасчёт договоров · Telegram-бот и Mini App для клиентов · Автоматические напоминания · Защита данных по стандарту SaaS

[![Production](https://img.shields.io/badge/Live-crm.otelshin.ru-0f172a?style=for-the-badge)](https://crm.otelshin.ru/)
[![Stack](https://img.shields.io/badge/React_18_+_TypeScript-3178c6?style=for-the-badge&logo=typescript&logoColor=white)](#стек-и-архитектура)
[![Database](https://img.shields.io/badge/Supabase_PostgreSQL-3ecf8e?style=for-the-badge&logo=supabase&logoColor=white)](#быстрый-деплой-vercel--supabase--firebase)
[![Auth](https://img.shields.io/badge/Firebase_Auth-ffca28?style=for-the-badge&logo=firebase&logoColor=black)](#быстрый-деплой-vercel--supabase--firebase)
[![Telegram](https://img.shields.io/badge/Telegram_Bot_+_Mini_App-26a5e4?style=for-the-badge&logo=telegram&logoColor=white)](#telegram-бот-и-личный-кабинет)

[Возможности](#-возможности-системы) • [Тарифы SaaS](#-тарифы-подключения) • [Архитектура](#-стек-и-архитектура) • [Деплой и секреты](#-быстрый-деплой-vercel--supabase--firebase) • [Автотест и безопасность](#-автотест-и-безопасность)

</div>

---

## Зачем это шинному центру

Бумажные журналы и разрозненные таблицы тормозят выдачу в пик сезона и приводят к потерянным комплектам и просроченным оплатам. **OtelShin CRM** объединяет складской учёт, калькулятор договоров и прямое общение с клиентом в Telegram в одном быстром интерфейсе, который работает и с компьютера, и с телефона как PWA.

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="src/assets/images/bento_storage_racks_1796979734216.jpg" alt="Склад и ячейки хранения" width="100%" />
      <h3>Склад, ячейки и фотофиксация</h3>
      <p>Учёт по комплектам и шинным группам: бренд, модель, размер, DOT, диски, ячейка стеллажа, глубина протектора, фото и полная история сезонов с архивом.</p>
    </td>
    <td width="50%" valign="top">
      <img src="src/assets/images/bento_service_bay_1796979733792.jpg" alt="Быстрая приёмка и расчёт" width="100%" />
      <h3>Гибкий расчёт и быстрая приёмка</h3>
      <p>Автоподстановка цен, персональный тариф за месяц (вплоть до <b>0 ₽</b> для своих авто), перерасчёт допуслуг, контроль долгов и печать договора или наклеек в один клик.</p>
    </td>
  </tr>
</table>

---

## 🚀 Возможности системы

| Модуль | Что умеет |
| :--- | :--- |
| **Публичный SaaS-лендинг + вход** | Для гостей открывается презентация системы, калькулятор тарифов и форма заявки на подключение; для владельца — мгновенный вход по Google. |
| **База клиентов и архив** | Быстрый поиск по телефону, ФИО, номеру договора или размеру шин; разбор и слияние дублей, архивация и восстановление заказов. |
| **Калькулятор договора** | Пересчёт итоговой суммы по сроку хранения (месяцы), индивидуальной ставке ₽/мес и допуслугам с сохранением снимка условий. |
| **Telegram-бот и Mini App (`/tg-lk`)** | Клиенты сами проверяют статус шин, даты выдачи и баланс в личном кабинете Telegram Mini App и оставляют заявки через бота. |
| **Автонапоминания (Vercel Cron)** | Ежедневная проверка истекающих сроков хранения по расписанию и автоматическая отправка уведомлений по HTML-шаблонам. |
| **Офлайн-режим (PWA + IndexedDB)** | Заказы сохраняются локально при пропадании интернета и автоматически досинхронизируются в Supabase при восстановлении связи. |
| **Разовый перенос из таблиц** | Встроенный импорт CSV-выгрузки и массовый перенос локальной базы в PostgreSQL (Google Таблицы больше не требуются в работе). |
| **Автотест системы в админке** | Вкладка **«Настройки → Автотест»** проверяет Firebase, таблицы БД, Webhook бота, `CRON_SECRET` и защиту API в один клик. |

---

## 💼 Тарифы подключения

Гибридная модель SaaS: фиксированная подписка + сниженный процент при росте объёма хранения.

| Тариф | Подписка | Комиссия с заказов хранения | Объём и включённые возможности |
| :--- | :--- | :--- | :--- |
| **Старт** | `2 900 ₽ / мес` | `+ 3%` | До **300** активных комплектов · 1 склад · Карточки, ячейки, фотофиксация, архив и PWA-приложение |
| **Шинный центр** ⭐ | `5 900 ₽ / мес` | `+ 1.5%` | Без ограничений по базе · до **5 складов** · Всё из «Старт» + Telegram-бот с личным кабинетом, чат и автонапоминания |
| **Сеть / White-label** | `Индивидуально` | `от 0.5%` или фикс | От **1000** комплектов · Свой домен и бренд · Отдельный бот · Миграция из 1С / таблиц и доработки под процессы |

---

## 🧱 Стек и архитектура

- **Frontend:** React 18, TypeScript, Vite, Tailwind CSS, React Router v6, Recharts, Service Worker (PWA)
- **Auth & Access Control:** Firebase Authentication (Google Sign-In) + Firestore + серверная верификация JWT
- **Backend / Serverless:** Vercel Functions (`api/crm.ts`, `api/bot.ts`, `api/cron-reminders.ts`, `api/ping.ts`, `api/messages.ts`, `api/setup.ts`)
- **Database:** Supabase / PostgreSQL (`pg` pool + SQL-схема в `schema.sql`)
- **Automation:** Vercel Cron (`vercel.json`) + Telegram Bot API Webhook

```text
├── api/
│   ├── crm.ts              # Единый защищённый API CRM + публичный вход /tg-lk и лиды
│   ├── bot.ts              # Webhook Telegram-бота (с проверкой TELEGRAM_WEBHOOK_SECRET)
│   ├── cron-reminders.ts   # Ежедневная рассылка напоминаний клиентам
│   ├── ping.ts             # Keep-alive пинг БД (защищён CRON_SECRET)
│   ├── messages.ts         # История диалогов с клиентами в Telegram
│   └── setup.ts            # Инициализация таблиц PostgreSQL
├── components/
│   ├── LandingPage.tsx     # SaaS-лендинг, тарифы и форма заявки
│   ├── Settings.tsx        # Настройки, шаблоны, бэкапы и вкладка Автотеста
│   ├── TelegramLK.tsx      # Клиентский кабинет Mini App (/tg-lk)
│   └── ui/
│       ├── SystemSelfTest.tsx      # Живой автотест готовности всех интеграций
│       └── SupabaseDiagnostics.tsx # Диагностика PostgreSQL и объединение дублей
├── services/               # Клиентский API, Firebase Auth, синхронизация и IndexedDB
├── utils/                  # Серверная проверка JWT/Cron, санитайзер HTML и SSRF-защита
├── schema.sql              # Полная SQL-схема таблиц PostgreSQL
└── vercel.json             # SPA-роутинг (/settings, /tg-lk и др.) и расписание Cron
```

---

## ⚙️ Быстрый деплой (Vercel + Supabase + Firebase)

### 1. Локальный запуск

```bash
npm install
cp .env.example .env
npm run dev
```

Приложение запустится на `http://localhost:3000`. В локальном режиме без базы работает встроенный dev-сервер и локальное хранилище.

---

### 2. Переменные окружения на Vercel

> **Важно про типы в Vercel (`Config` vs `Secret`):**
> Переменные с префиксом **`VITE_`** встраиваются в клиентский JS при сборке — в Vercel для них обязательно выбирайте тип **`Config`** (при выборе `Secret` Vercel подсветит поле красным). Тип **`Secret`** используйте только для серверных ключей без `VITE_`.

| Переменная | Тип в Vercel | Обязательна | Откуда брать |
| :--- | :--- | :--- | :--- |
| `POSTGRES_URL` *(или `STOREGE_POSTGRES_URL`)* | **Secret** | Да | [Supabase Dashboard](https://supabase.com/dashboard) → `Connect` → URI (или интеграция Vercel Storage) |
| `TELEGRAM_BOT_TOKEN` | **Secret** | Да | [@BotFather](https://t.me/BotFather) → `/mybots` → `API Token` |
| `ADMIN_CHAT_ID` | **Secret** | Рекомендуется | [@userinfobot](https://t.me/userinfobot) — ваш Telegram ID для получения заявок |
| `TELEGRAM_WEBHOOK_SECRET` | **Secret** | Рекомендуется | Придумайте случайную строку (буквы, цифры, `_`, `-`) |
| `CRON_SECRET` | **Secret** | Да (для Cron) | Сгенерировать на [generate-random.org](https://generate-random.org/api-key-generator) |
| `ADMIN_EMAILS` / `VITE_ALLOWED_ADMIN_EMAILS` | **Config** | Опционально | Почта Google администраторов через запятую |
| `VITE_FIREBASE_API_KEY` | **Config** | Да* | [Firebase Console](https://console.firebase.google.com/) → `Project settings` → Web App |
| `VITE_FIREBASE_AUTH_DOMAIN` | **Config** | Да* | Там же (`*.firebaseapp.com`) |
| `VITE_FIREBASE_PROJECT_ID` | **Config** | Да* | Там же |
| `VITE_FIREBASE_STORAGE_BUCKET` | **Config** | Да* | Там же |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | **Config** | Да* | Там же |
| `VITE_FIREBASE_APP_ID` | **Config** | Да* | Там же |
| `VITE_FIREBASE_DATABASE_ID` | **Config** | Да* | Firebase Console → `Firestore Databases` |

*\* Обязательно на Vercel, если `firebase-applet-config.json` исключён из Git-репозитория.*

### 3. Домен для входа через Google

После привязки своего домена (например, `crm.otelshin.ru`) добавьте его в **Firebase Console → Authentication → Settings → Authorized domains**, иначе Google-авторизация вернёт `auth/unauthorized-domain`. Для клиентского API-ключа Google Cloud рекомендуется настроить ограничение по HTTP-реферерам (`https://ваш-домен/*`).

### 4. Инициализация после первого деплоя

1. Войдите в CRM под аккаунтом администратора через Google.
2. Откройте **Настройки → Автотест** — система автоматически проверит все узлы.
3. Если база новая, нажмите **«Создать таблицы автоматически»**.
4. Нажмите **«Привязать / обновить Webhook сейчас»**, чтобы Telegram-бот начал принимать сообщения по вашему домену.

---

## 🛡️ Автотест и безопасность

- **Серверная авторизация на каждом админ-запросе:** `/api/crm`, `/api/messages`, `/api/setup` проверяют подписанный Firebase ID Token и белый список email-адресов (`401 Unauthorized` без токена).
- **Публичные точки строго ограничены:** гостям доступны только лендинг, отправка заявки (`submit_lead`) и клиентский кабинет Mini App по `chatId` (`get_client_by_chatid`).
- **Fail-closed Cron:** `/api/ping` и `/api/cron-reminders` требуют `Authorization: Bearer <CRON_SECRET>` (или авторизованного админа) — при отсутствии заголовка доступ всегда закрыт.
- **Подпись Telegram Webhook:** `/api/bot` проверяет заголовок `x-telegram-bot-api-secret-token` в постоянном времени (`timingSafeEqual`).
- **Санитизация и защита от SSRF:** HTML-шаблоны и редакторы очищаются перед рендером, а импорт CSV из Google Таблиц разрешает только доверенные HTTPS-домены Google.

<div align="center">
  <sub>Сделано для автоматизации шинного бизнеса · <b>OtelShin CRM</b></sub>
</div>
