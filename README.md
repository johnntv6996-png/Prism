# Prism — AI Chat Aggregator

Модульный PWA-агрегатор нейросетей с поддержкой нескольких провайдеров, режимов «Команда» и «Консилиум», а также синхронизацией с GitHub и живым предпросмотром.

## ✨ Возможности

- **Три режима работы:**
  - `Solo` — общение с одной моделью.
  - `Команда` — Архитектор ставит ТЗ, Разработчик пишет код.
  - `Консилиум` — несколько моделей отвечают параллельно для сравнения.
- **Универсальные провайдеры:** подключение любых OpenAI-совместимых API (Z.ai, OpenRouter, Groq, Gemini).
- **Управление моделями:** загрузка списка моделей с провайдера или ручной ввод ID.
- **Работа с файлами:** загрузка, редактирование, удаление, скачивание ZIP.
- **GitHub-синхронизация:** Pull/Push, история коммитов, откат к любому коммиту.
- **Живой предпросмотр (Песочница):** проверка HTML/CSS/JS прямо в приложении с перехватом ошибок.
- **Пулы API-ключей:** ротация ключей при ошибках (429/401) для каждого провайдера.
- **Профили правил:** разные наборы правил для разных проектов.
- **Тёмная и светлая тема:** авто-режим (следует за системой), ручное переключение.

## 🚀 Быстрый старт

1. Открой приложение по ссылке (GitHub Pages или локальный сервер).
2. Перейди в **Настройки → Провайдеры**.
3. Добавь провайдера (например, Z.ai, OpenRouter или Groq).
4. Введи API-ключ и Base URL.
5. Нажми «Загрузить модели» (или добавь модель вручную).
6. Выбери модель в шапке и напиши сообщение — готово!

## 🔧 Настройка провайдеров

| Провайдер | Base URL | Прокси |
|-----------|----------|--------|
| Z.ai (GLM) | `https://api.z.ai/api/paas/v4` | ✅ Да |
| OpenRouter | `https://openrouter.ai/api/v1` | ❌ Нет |
| Groq Cloud | `https://api.groq.com/openai/v1` | ❌ Нет |
| Google Gemini | `https://generativelanguage.googleapis.com/v1beta/openai` | ❌ Нет |

> 💡 Для Z.ai обязательно включи галочку «Через прокси» и укажи URL Cloudflare Worker (см. ниже).

## 🌐 CORS-прокси (Cloudflare Worker)

Некоторые API (например, Z.ai) блокируют прямые запросы из браузера. Чтобы обойти это, создай бесплатный Cloudflare Worker:

1. Зайди на [workers.cloudflare.com](https://workers.cloudflare.com/).
2. Создай новый Worker.
3. Вставь этот код:

```javascript
export default {
  async fetch(request) {
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': '*',
          'Access-Control-Max-Age': '86400'
        }
      });
    }

    const url = new URL(request.url);
    const targetUrl = url.searchParams.get('url');
    if (!targetUrl) return new Response('CORS Bridge Active. Pass ?url=...', { status: 400 });

    const cleanHeaders = new Headers();
    for (const [k, v] of request.headers.entries()) {
      if (!['host', 'origin', 'referer', 'cf-connecting-ip', 'cf-ipcountry', 'cf-ray', 'cf-visitor'].includes(k.toLowerCase())) {
        cleanHeaders.set(k, v);
      }
    }

    const response = await fetch(targetUrl, {
      method: request.method,
      headers: cleanHeaders,
      body: request.method !== 'GET' && request.method !== 'HEAD' ? request.body : null
    });

    const outHeaders = new Headers(response.headers);
    outHeaders.set('Access-Control-Allow-Origin', '*');
    outHeaders.set('Access-Control-Allow-Headers', '*');

    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers: outHeaders
    });
  }
}; 
