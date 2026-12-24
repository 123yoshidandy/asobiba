// 部屋ができたときの通知のための service worker（rooms.js が、通知を使う人だけ登録する。読み込みやキャッシュには関わらない）
// 通知を押したら、開いている入口のページを前に出して部屋へ移す。なければ、部屋を新しく開く
self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    const { url, portal } = event.notification.data ?? {};
    if (!url) return;
    event.waitUntil((async () => {
        const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        const page = windows.find((client) => {
            const address = client.url.split(/[?#]/)[0];
            return address === portal || address === `${portal}index.html`;
        });
        if (page) {
            try {
                await page.focus();
                page.postMessage({ type: 'open-room', url });
                return;
            } catch {
                // 前に出せなければ、新しく開く
            }
        }
        await self.clients.openWindow(url);
    })());
});
