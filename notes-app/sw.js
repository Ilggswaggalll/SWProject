const CACHE_NAME = 'todo-cache-v19';
const DYNAMIC_CACHE_NAME = 'dynamic-content-v1';

const ASSETS = [
    './',
    './index.html',
    './styles.css',
    './app.js',
    './manifest.json',
    './icons/favicon.ico',
    './icons/favicon-16x16.png',
    './icons/favicon-32x32.png',
    './icons/favicon-48x48.png',
    './icons/favicon-64x64.png',
    './icons/favicon-128x128.png',
    './icons/favicon-256x256.png',
    './icons/favicon-512x512.png'
];

// ===== INSTALL =====
self.addEventListener('install', event => {
    console.log('[SW] Install');

    event.waitUntil(
        caches.open(CACHE_NAME)
            .then(cache => cache.addAll(ASSETS))
            .then(() => self.skipWaiting())
            .catch(err => console.error('[SW] Cache error:', err))
    );
});

// ===== ACTIVATE =====
self.addEventListener('activate', event => {
    event.waitUntil(
        caches.keys().then(keys =>
            Promise.all(
                keys.map(key => {
                    if (key !== CACHE_NAME && key !== DYNAMIC_CACHE_NAME) {
                        return caches.delete(key);
                    }
                })
            )
        ).then(() => self.clients.claim())
    );
});

// ===== FETCH =====
self.addEventListener('fetch', event => {
    const url = new URL(event.request.url);

    if (url.origin !== self.location.origin) return;
    if (event.request.method !== 'GET') return;

    if (event.request.mode === 'navigate') {
        event.respondWith(
            caches.match('./index.html')
        );
        return;
    }

    // dynamic content
    if (url.pathname.startsWith('/content/')) {
        event.respondWith(
            tch(event.request)
                .then(res => {
                    const clone = res.clone();
                    caches.open(DYNAMIC_CACHE_NAME).then(cache => {
                        cache.put(event.request, clone);
                    });
                    return res;
                })
                .catch(() =>
                    caches.match(event.request)
                        .then(res => res || caches.match('/content/home.html'))
                )
        );
        return;
    }

    // static
    event.respondWith(
        caches.match(event.request)
            .then(res => res || fetch(event.request))
    );
});

// ===== PUSH =====
self.addEventListener('push', (event) => {
    let data = {};

    try {
        data = event.data.json();
    } catch {
        data.body = event.data?.text?.() || '';
    }

    console.log('[SW] PUSH:', data);

    const options = {
        body: data.body,
        icon: '/icons/favicon-128x128.png',
        badge: '/icons/favicon-48x48.png',

        // 🔥 КРИТИЧНО: дублируем в tag
        tag: data.reminderId || 'general',

        data: {
            reminderId: data.reminderId || null,
            url: '/'
        },

        requireInteraction: !!data.reminderId
    };

    // кнопка только если это reminder
    if (data.reminderId) {
        options.actions = [
            { action: 'snooze', title: '⏰ Отложить' },
            { action: 'open', title: 'Открыть' }
        ];
    }

    event.waitUntil(
        self.registration.showNotification(data.title || 'Уведомление', options)
    );
});

// ===== CLICK =====
self.addEventListener('notificationclick', (event) => {
    const notification = event.notification;
    const action = event.action;

    console.log('[SW] CLICK:', action);

    notification.close();

    // 🔥 ВАЖНО: fallback через tag
    const reminderId =
        notification.data?.reminderId ||
        notification.tag;

    console.log('[SW] reminderId:', reminderId);

    if (action === 'snooze') {
        if (!reminderId) {
            console.error('❌ reminderId missing');
            return;
        }

        event.waitUntil(
            fetch('http://localhost:3001/snooze', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ reminderId })
            }).catch(err => {
                console.error('[SW] Snooze error:', err);
            })
        );

        return;
    }

    // открыть приложение
    event.waitUntil(
        clients.matchAll({ type: 'window', includeUncontrolled: true })
            .then(clientsArr => {
                for (let client of clientsArr) {
                    if ('focus' in client) return client.focus();
                }
                return clients.openWindow('/');
            })
    );
});