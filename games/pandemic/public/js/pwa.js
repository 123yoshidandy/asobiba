// packages/pwa 1.1.0 からコピーしたファイル。ここでは直さず、packages/pwa で直してから同期する
/**
 * 画面の側の PWA の手伝い（packages/pwa）
 * 普通の <script> で読み込むと window.Pwa になる。ES モジュールからは pwa.mjs を import する
 *
 *   Pwa.preventZoom();            // ピンチ・ダブルタップで画面を拡大させない（iOS は viewport の user-scalable を無視する）
 *   Pwa.registerServiceWorker();  // sw.js を登録し、読み込み済みのファイルの一覧を渡してキャッシュに入れてもらう
 *   Pwa.openFeedback(url);        // 要望・不具合のページを、画面を移らずにダイアログ（iframe）で開く。読み込むと、a.feedback-link のクリックも自動でこれにつなぐ（#120）
 */

(() => {
    // 画面を拡大させない（ふつうは CSS の touch-action で止まる。古い iOS は2本指の操作を止める）
    // touchmove は止めない（passive でない touchmove があると、スクロールの始まりが遅れるため）
    function preventZoom() {
        document.addEventListener('gesturestart', event => event.preventDefault());
    }

    // ホーム画面に置いて、オフラインでも開けるようにする。登録できなければ null（file:// や対応していないブラウザ）
    // updateViaCache: 'none' … sw.js と、sw.js が読む js/sw-core.js の更新の確認に、HTTP のキャッシュを使わない
    //   （sw-core.js だけを直したときも、次に開いたときに新しい版へ切り替わる）
    // 初めて開いたときは、service worker が動く前に読み込みが終わっているので、読んだファイルの一覧を渡す
    function registerServiceWorker(url = 'sw.js') {
        if (!('serviceWorker' in navigator) || !location.protocol.startsWith('http')) return Promise.resolve(null);
        return navigator.serviceWorker.register(url, { updateViaCache: 'none' })
            .then(() => navigator.serviceWorker.ready)
            .then(registration => {
                const urls = [location.href, ...performance.getEntriesByType('resource').map(entry => entry.name)];
                registration.active?.postMessage({ type: 'cache-urls', urls });
                return registration;
            })
            .catch(() => null);
    }

    // 要望・不具合のページ（../feedback/?game=<名前>）を、プレイ中の画面の上のダイアログで開く。送れたら自動で閉じる。ダイアログが使えない古いブラウザは、新しいタブで開く
    // ページの側（scripts/feedback/）は、?embed=1 で見出しなどを省き、送れたときに親へ postMessage する
    const FEEDBACK_STYLE = `
        dialog.pwa-feedback { width: min(560px, calc(100vw - 16px)); height: min(720px, calc(100dvh - 16px)); max-width: none; max-height: none; padding: 0; border: 1px solid #8884; border-radius: 14px; overflow: hidden; background: #fff; color: #1d2026; }
        dialog.pwa-feedback[open] { display: flex; flex-direction: column; }
        dialog.pwa-feedback::backdrop { background: rgb(0 0 0 / 0.5); }
        .pwa-feedback-head { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 8px 6px 14px; border-bottom: 1px solid #8884; font: 600 15px/1.4 system-ui, sans-serif; }
        .pwa-feedback-head a { font-weight: 400; font-size: 13px; color: inherit; }
        .pwa-feedback-head button { font: inherit; min-height: 44px; min-width: 44px; padding: 0 14px; border-radius: 8px; border: 1px solid #8886; background: transparent; color: inherit; cursor: pointer; }
        .pwa-feedback-frame { flex: 1 1 auto; min-height: 0; width: 100%; border: 0; background: transparent; color-scheme: light dark; }
        @media (prefers-color-scheme: dark) { dialog.pwa-feedback { background: #1e232b; color: #e8eaee; } }
    `;

    function openFeedback(url) {
        if (typeof HTMLDialogElement === 'undefined') {
            window.open(url, '_blank', 'noopener');
            return null;
        }
        const target = new URL(url, location.href);
        target.searchParams.set('embed', '1');
        if (!document.getElementById('pwa-feedback-style')) {
            const style = document.createElement('style');
            style.id = 'pwa-feedback-style';
            style.textContent = FEEDBACK_STYLE;
            document.head.appendChild(style);
        }
        const dialog = document.createElement('dialog');
        dialog.className = 'pwa-feedback';
        dialog.setAttribute('aria-label', '要望・不具合を送る');
        const head = document.createElement('div');
        head.className = 'pwa-feedback-head';
        const title = document.createElement('span');
        title.textContent = '要望・不具合を送る';
        const close = document.createElement('button');
        close.type = 'button';
        close.textContent = '閉じる';
        head.append(title, close);
        const frame = document.createElement('iframe');
        frame.className = 'pwa-feedback-frame';
        frame.title = '要望・不具合を送る';
        frame.src = target.href;
        dialog.append(head, frame);
        const onMessage = event => {
            if (event.source === frame.contentWindow && event.data?.type === 'asobiba-feedback-sent') setTimeout(() => dialog.close(), 1500);
        };
        window.addEventListener('message', onMessage);
        close.addEventListener('click', () => dialog.close());
        dialog.addEventListener('close', () => {
            window.removeEventListener('message', onMessage);
            dialog.remove();
        });
        document.body.appendChild(dialog);
        dialog.showModal();
        return dialog;
    }

    // a.feedback-link を押したら、ページを移らずにダイアログで開く（修飾キー付き・中クリックは、ふだんどおり新しいタブ）
    if (typeof document !== 'undefined') {
        document.addEventListener('click', event => {
            const link = event.target instanceof Element ? event.target.closest('a.feedback-link') : null;
            if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            openFeedback(link.href);
        });
    }

    globalThis.Pwa = { preventZoom, registerServiceWorker, openFeedback };
})();
