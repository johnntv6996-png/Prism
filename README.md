# PRISM v1.0 — Персональная браузерная мультиагентная студия (DAW/IDE)

Статическое клиентское SPA-приложение (ES2022+, нулевой серверный рантайм) для проектирования, отладки и управления мультиагентными рабочими процессами непосредственно в браузере и на **GitHub Pages**.

## Ключевые возможности (ТЗ v3.0 Production Baseline)

* **Два режима работы поверх единого микроядра (`F10`):**
  * **Simple Mode** — минималистичный интерфейс «открыл и общаешься» с демо-песочницей без API-ключа.
  * **Pro / Studio Mode** — полная студия уровня DAW/IDE с визуальным графом маршрутизации (`Patchbay`), конструктором слоёв `Prompt Rack`, инспектором пакетов `Context X-Ray` и студией `Cloudflare Worker IDE`.
* **Живое управление очередью (Transport Bar):** `Play`, `Pause`, `Step`, мгновенная остановка `Stop` (`< 100 мс`), режим пошаговых точек останова `Breakpoints`, холостой прогон `Dry-Run`, откат в ветке `Rewind` и ответвление новой комнаты `Branch`.
* **Декларативные драйверы протоколов:** OpenAI-Compatible, Google Gemini Native, Anthropic Messages, Custom REST/SSE и автономный `Mock Simulator`.
* **Локальная приватность и безопасность:**
  * Хранение в браузере в 4 изолированных доменах `IndexedDB` (`studio_config`, `workspaces`, `asset_blobs`, `vault_secrets`) с дедупликацией файлов по `SHA-256`.
  * Двухуровневый сейф ключей `Web Crypto Vault` (`AES-GCM 256-bit + PBKDF2`) с расшифровкой строго в RAM текущей вкладки и кнопкой экстренного сброса `Panic Wipe`.
  * Изоляция пользовательских хуков в `Web Worker`, санитайзер Markdown и предпросмотр артефактов строго внутри `<iframe sandbox="allow-scripts">`.
  * DLP-сканер утечек токенов при экспорте и облачной синхронизации с приватным GitHub Gist.

## Структура проекта

```text
├── index.html                        # Точка входа SPA (относительные пути ./)
├── css/                              # Дизайн-токены тем и сетка DAW/IDE
├── js/
│   ├── app.js                        # Инициализация микроядра и модулей
│   ├── core/                         # EventBus, StateStore, CommandRegistry, ModuleRegistry
│   ├── domain/                       # Чистая бизнес-логика без зависимости от DOM
│   ├── storage/                      # IndexedDB (4 домена), миграции, SHA-256 пул, BroadcastChannel
│   ├── security/                     # Web Crypto Vault, Sanitizer, DLP-сканер
│   ├── workers/                      # Фоновый планировщик очереди и песочница хуков
│   ├── engine/                       # Оркестратор, Checkpoint Manager, Execution Trace
│   ├── adapters/                     # Драйверы API, нормализатор параметров, Cloudflare Worker IDE
│   ├── sync/                         # Экспорт/импорт (.json / .prism-agent), 3-Way Merge, GitHub Gist
│   ├── presets/                      # Стартовые шаблоны (Demo, Цепочка, Пустой холст)
│   └── ui/                           # Оболочка Workbench, Transport, Virtual Feed, панели Pro-режима
├── scripts/check-boundaries.mjs      # Линтер архитектурных границ и циклических зависимостей
└── tests/                            # Unit, Chaos и Security тесты на встроенном node:test
```

## Проверка и запуск локально

Для проверки архитектурных границ и запуска всех автотестов требуется только **Node.js 20+**:

```bash
node scripts/check-boundaries.mjs
node --test tests/*.test.mjs
```

Для запуска интерфейса откройте репозиторий через любой статический HTTP-сервер (например, `npx serve .`) или опубликуйте ветку в **GitHub Pages**.
