const CACHE_NAME = 'meeqati-v21';
const STATIC_CACHE = 'meeqati-static-v21';
const AUDIO_CACHE = 'meeqati-audio-v21';

const STATIC_FILES = ['./', './index.html', './manifest.json'];
const AUDIO_FILES = ['./morning prayers.mp3', './evening prayers.mp3', './Ruqyah.mp3', './azan1.mp3', './azan2.mp3', './elaa salaty.mp3', './maa Allah.mp3', './asbhna.mp3'];

let prayerSchedule = null;
let preAzanEnabled = false;
let scheduledNotifications = new Set();

async function networkFirst(request) {
    try {
        const networkResponse = await fetch(request);
        if (networkResponse && networkResponse.ok) {
            const cache = await caches.open(STATIC_CACHE);
            cache.put(request, networkResponse.clone());
            return networkResponse;
        }
        throw new Error('Network failed');
    } catch {
        const cachedResponse = await caches.match(request);
        if (cachedResponse) return cachedResponse;
        if (request.url.includes('index.html')) {
            return new Response(`<!DOCTYPE html><html dir="rtl"><head><meta charset="UTF-8"><title>ميقاتي - غير متصل</title><style>body{font-family:'Cairo',sans-serif;text-align:center;padding:50px;background:linear-gradient(135deg,#e6fffa,#c6f6d5)}h1{color:#276749}</style></head><body><h1>🕌 ميقاتي</h1><p>لا يوجد اتصال بالإنترنت</p><button onclick="location.reload()">إعادة المحاولة</button></body></html>`, { headers: { 'Content-Type': 'text/html' } });
        }
        return new Response('Not found', { status: 404 });
    }
}

async function cacheFirst(request, cacheName) {
    const cached = await caches.match(request);
    if (cached) return cached;
    try {
        const networkResponse = await fetch(request);
        if (networkResponse && networkResponse.ok) {
            const cache = await caches.open(cacheName);
            cache.put(request, networkResponse.clone());
            return networkResponse;
        }
    } catch {}
    return new Response('Not found', { status: 404 });
}

self.addEventListener('install', event => {
    event.waitUntil((async () => {
        const staticCache = await caches.open(STATIC_CACHE);
        await staticCache.addAll(STATIC_FILES);
        const audioCache = await caches.open(AUDIO_CACHE);
        await Promise.allSettled(AUDIO_FILES.map(url => audioCache.add(url).catch(() => {})));
        await self.skipWaiting();
    })());
});

self.addEventListener('activate', event => {
    event.waitUntil((async () => {
        const keys = await caches.keys();
        await Promise.all(keys.filter(k => !k.startsWith('meeqati-')).map(k => caches.delete(k)));
        await self.clients.claim();
    })());
});

// ✅ إصلاح ثغرة الـ Fetch: تمت إضافة المستمع
self.addEventListener('fetch', event => {
    const url = new URL(event.request.url);
    
    // استراتيجية خاصة بملف HTML لضمان التحديث
    if (event.request.mode === 'navigate') {
        event.respondWith(networkFirst(event.request));
        return;
    }

    // ملفات الصوت والخطوط تجلب من الكاش أولاً
    if (url.pathname.endsWith('.mp3') || url.pathname.endsWith('.wav') || url.pathname.endsWith('.m4a') || url.pathname.endsWith('.woff2')) {
        event.respondWith(cacheFirst(event.request, AUDIO_CACHE));
        return;
    }

    // باقي الملفات (CSS, JS, Images)
    event.respondWith(cacheFirst(event.request, STATIC_CACHE));
});

function scheduleNotification(title, body, timestamp, tag, data = {}) {
    if (scheduledNotifications.has(tag)) return;
    scheduledNotifications.add(tag);

    const showNotification = () => {
        self.registration.showNotification(title, {
            body, tag, dir: 'rtl', lang: 'ar', data,
            icon: 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"%3E%3Crect fill="%23276749" width="96" height="96" rx="18"/%3E%3Ctext y=".9em" font-size="72" x="8"%3E🕌%3C/text%3E%3C/svg%3E',
            requireInteraction: true,
            silent: false
        });
    };

    if ('showTrigger' in Notification.prototype) {
        self.registration.showNotification(title, {
            body, tag, dir: 'rtl', lang: 'ar', data,
            showTrigger: new TimestampTrigger(timestamp),
            icon: 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"%3E%3Crect fill="%23276749" width="96" height="96" rx="18"/%3E%3Ctext y=".9em" font-size="72" x="8"%3E🕌%3C/text%3E%3C/svg%3E',
            requireInteraction: true,
            silent: false
        });
    } else {
        const delay = Math.max(0, timestamp - Date.now());
        setTimeout(showNotification, delay);
    }
}

function schedulePrayerNotifications() {
    if (!prayerSchedule) return;
    // ✅ إصلاح تكرار التنبيهات: مسح الإشعارات المجدولة سابقاً
    scheduledNotifications.clear();

    const now = Date.now();
    const prayers = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'];
    const names = { Fajr: 'الفجر', Dhuhr: 'الظهر', Asr: 'العصر', Maghrib: 'المغرب', Isha: 'العشاء' };

    prayers.forEach(prayer => {
        const timeStr = prayerSchedule[prayer];
        if (!timeStr || timeStr === '--:--') return;

        const [hour, minute] = timeStr.split(':').map(Number);
        let target = new Date(); target.setHours(hour, minute, 0, 0);
        if (target.getTime() <= now) target.setDate(target.getDate() + 1);

        scheduleNotification(`🕌 حان وقت صلاة ${names[prayer]}`, `صلاة ${names[prayer]} الساعة ${timeStr}`, target.getTime(), `prayer-${prayer}-${target.toDateString()}`, { type: 'AZAN', prayer });

        if (preAzanEnabled) {
            const preTime = target.getTime() - 15 * 60 * 1000;
            if (preTime > now) {
                scheduleNotification(`⏰ استعد لصلاة ${names[prayer]}`, `باقي 15 دقيقة على صلاة ${names[prayer]}`, preTime, `pre-${prayer}-${target.toDateString()}`, { type: 'PRE_ALERT' });
            }
        }
    });

    const sunriseTime = prayerSchedule.Sunrise;
    if (sunriseTime && sunriseTime !== '--:--') {
        const [hour, minute] = sunriseTime.split(':').map(Number);
        let target = new Date(); target.setHours(hour, minute, 0, 0);
        if (target.getTime() <= now) target.setDate(target.getDate() + 1);
        scheduleNotification(`🌅 موعد الشروق`, `الشروق الساعة ${sunriseTime}`, target.getTime(), `sunrise-${target.toDateString()}`, { type: 'SUNRISE' });
    }
}

self.addEventListener('message', event => {
    if (event.data?.type === 'SCHEDULE') {
        prayerSchedule = event.data.prayers;
        preAzanEnabled = event.data.preAzan;
        schedulePrayerNotifications();
    }
});

self.addEventListener('notificationclick', event => {
    event.notification.close();
    const data = event.notification.data || {};

    event.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(clientList => {
        for (const client of clientList) {
            if (client.url.includes('/index.html') && 'focus' in client) {
                client.focus();
                if (data.type === 'AZAN') client.postMessage({ type: 'PLAY_AZAN', prayer: data.prayer });
                if (data.type === 'PRE_ALERT') client.postMessage({ type: 'PLAY_PRE_ALERT' });
                if (data.type === 'SUNRISE') client.postMessage({ type: 'PLAY_SUNRISE' });
                return;
            }
        }
        clients.openWindow('/index.html').then(client => {
            if (client) {
                setTimeout(() => {
                    if (data.type === 'AZAN') client.postMessage({ type: 'PLAY_AZAN', prayer: data.prayer });
                    if (data.type === 'PRE_ALERT') client.postMessage({ type: 'PLAY_PRE_ALERT' });
                    if (data.type === 'SUNRISE') client.postMessage({ type: 'PLAY_SUNRISE' });
                }, 1000);
            }
        });
    }));
});