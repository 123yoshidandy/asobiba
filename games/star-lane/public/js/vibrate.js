// packages/ui-parts 0.2.0 からコピーしたファイル。ここでは直さず、packages/ui-parts で直してから同期する
// 当たり・失敗の短い振動。タイトルと一時停止の画面で切れる
// 対応していない端末（iPhone など）と、指で触らない端末では、何もせず、設定も出さない
// ゲームは読み込みの直後に initVibrate('<ゲーム>.vibrate') を1回呼ぶ

let key = null;     // 保存の名前（initVibrate で受ける）
export const HIT = 20;      // 当たり
export const MISS = 70;     // 失敗

export const canVibrate = () => typeof globalThis.navigator?.vibrate === 'function'
    && Boolean(globalThis.matchMedia?.('(pointer: coarse)').matches);

let on = null;      // 保存できない端末でも、開いている間は切り替えを覚える

export function vibrateOn() {
    if (on === null) {
        try { on = globalThis.localStorage.getItem(key) !== 'off'; } catch { on = true; }
    }
    return on;
}

export function setVibrate(value) {
    on = Boolean(value);
    try { globalThis.localStorage.setItem(key, on ? 'on' : 'off'); } catch { /* 保存できなくても切り替わる */ }
}

export function vibrate(pattern = HIT) {
    if (!canVibrate() || !vibrateOn()) return;
    try { navigator.vibrate(pattern); } catch { /* 振動できなくても遊べる */ }
}

const ICON = '<svg class="line-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="4" width="8" height="16" rx="2"/><path d="M4 9v6M20 9v6"/><path class="vibrate-slash" d="M3 3l18 18"/></svg>';

// タイトルの右上と、一時停止の画面（あれば）に、切り替えのボタンを足す
function addToggles() {
    const buttons = [];
    const update = () => buttons.forEach(({ button, icon }) => {
        button.setAttribute('aria-pressed', String(vibrateOn()));
        if (icon) button.querySelector('.vibrate-slash').style.display = vibrateOn() ? 'none' : '';
        else button.textContent = `振動：${vibrateOn() ? 'オン' : 'オフ'}`;
    });
    const make = (className, icon) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = `${className} vibrate-toggle`;
        if (icon) {
            button.innerHTML = ICON;
            button.setAttribute('aria-label', '振動');
            button.title = '振動';
        }
        button.addEventListener('click', () => {
            setVibrate(!vibrateOn());
            update();
            vibrate();
        });
        buttons.push({ button, icon });
        return button;
    };
    const tools = document.querySelector('#screen-title .title-tools');
    if (tools) {
        // サウンドのボタンの前に置く。直接の子でなければ末尾に足す
        const sound = tools.querySelector('.sound-toggle');
        tools.insertBefore(make('icon-btn', true), sound?.parentNode === tools ? sound : null);
    }
    const menu = document.querySelector('#menu-dialog .buttons');
    if (menu) menu.append(make('btn secondary', false));
    update();
}

export function initVibrate(storageKey) {
    if (key !== null) return;
    key = storageKey;
    on = null;
    if (typeof document !== 'undefined' && canVibrate()) addToggles();
}
