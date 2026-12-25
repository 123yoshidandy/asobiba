// packages/ui-parts 0.2.0 からコピーしたファイル。ここでは直さず、packages/ui-parts で直してから同期する
/**
 * 縦持ちのときの、地図の拡大・縮小と移動
 * 地図は横に広く、縦持ちの幅には全体を入れると文字が小さくなる。そこで、縦持ちのあいだだけ SVG の viewBox を動かして、
 * 2本指のピンチ・ボタンで拡大縮小し、1本指のドラッグで動かす。横持ちでは何もしない（描いたままの全体を見せる）
 * 地図は描き直すたびに SVG が作り直されるので、拡大の度合いと中心はここに覚え、描くたびに当て直す
 */

const portrait = window.matchMedia('(orientation: portrait)');
const MIN_ZOOM = 1;
const DRAG_SLOP = 8; // これ以上動いたら、押したのではなく動かしたとみなす（px）

// ゲームごとの値（initMapZoom で受ける）。maxZoom は拡大の上限、defaultZoom は最初の拡大の度合い
const config = { maxZoom: 4, defaultZoom: 1.7 };
// 見ている範囲：zoom と、中心（SVG の座標）。null のあいだは、zoom は最初の度合い、中心は地図の真ん中
const state = { zoom: null, cx: null, cy: null };

const readBase = (svg) => {
    if (!svg.dataset.base) svg.dataset.base = svg.getAttribute('viewBox');
    const [x, y, w, h] = svg.dataset.base.split(/\s+/).map(Number);
    return { x, y, w, h };
};

// いまの見ている範囲を、SVG の viewBox に当てる（返す値は、1pxあたりの SVG の長さ）
function apply(map) {
    const svg = map.querySelector('svg');
    if (!svg) return 1;
    const base = readBase(svg);
    if (!portrait.matches) {
        svg.setAttribute('viewBox', svg.dataset.base);
        return base.w / Math.max(1, map.clientWidth);
    }
    const rect = map.getBoundingClientRect();
    if (!rect.width || !rect.height) return 1;
    state.zoom ??= config.defaultZoom;
    const w = base.w / state.zoom;
    const h = w * (rect.height / rect.width);
    const clamp = (center, size, lo, span) => (size >= span ? lo + span / 2 : Math.min(lo + span - size / 2, Math.max(lo + size / 2, center)));
    state.cx = clamp(state.cx ?? base.x + base.w / 2, w, base.x, base.w);
    state.cy = clamp(state.cy ?? base.y + base.h / 2, h, base.y, base.h);
    svg.setAttribute('viewBox', `${state.cx - w / 2} ${state.cy - h / 2} ${w} ${h}`);
    return w / rect.width;
}

// 対局を始めるときに呼ぶ（前の対局で見ていた場所を残さない）
export function resetMapZoom() {
    state.zoom = null;
    state.cx = null;
    state.cy = null;
}

// 描き直したあとに呼ぶ
export function applyMapZoom(map) {
    apply(map);
}

export function initMapZoom(map, controls, options = {}) {
    Object.assign(config, options);
    const zoomBy = (factor, px = null, py = null) => {
        const svg = map.querySelector('svg');
        if (!svg || !portrait.matches) return;
        const rect = map.getBoundingClientRect();
        const before = apply(map);
        // 指（ボタンなら真ん中）の下の点を動かさずに拡大する
        const fx = px === null ? rect.width / 2 : px - rect.left;
        const fy = py === null ? rect.height / 2 : py - rect.top;
        const ux = state.cx + (fx - rect.width / 2) * before;
        const uy = state.cy + (fy - rect.height / 2) * before;
        state.zoom = Math.min(config.maxZoom, Math.max(MIN_ZOOM, state.zoom * factor));
        const after = (readBase(svg).w / state.zoom) / rect.width;
        state.cx = ux - (fx - rect.width / 2) * after;
        state.cy = uy - (fy - rect.height / 2) * after;
        apply(map);
    };

    controls?.addEventListener('click', e => {
        const button = e.target.closest('[data-zoom]');
        if (!button) return;
        if (button.dataset.zoom === 'in') zoomBy(1.4);
        else if (button.dataset.zoom === 'out') zoomBy(1 / 1.4);
        else {
            state.zoom = MIN_ZOOM;
            state.cx = null;
            state.cy = null;
            apply(map);
        }
    });

    // 指を追う。1本は移動、2本はピンチ
    const pointers = new Map();
    let moved = 0;
    let last = null; // 2本のときの、前の指の間隔
    const spread = () => {
        const [a, b] = [...pointers.values()];
        return Math.hypot(a.x - b.x, a.y - b.y);
    };
    map.addEventListener('pointerdown', e => {
        // 横持ちでも数え直す（縦持ちで動かした分が残ると、最初のタップが止まる）
        if (!portrait.matches || pointers.size === 0) moved = 0;
        if (!portrait.matches || (e.pointerType === 'mouse' && e.button !== 0)) return;
        pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        last = pointers.size === 2 ? spread() : null;
    });
    map.addEventListener('pointermove', e => {
        const p = pointers.get(e.pointerId);
        if (!p) return;
        const dx = e.clientX - p.x;
        const dy = e.clientY - p.y;
        p.x = e.clientX;
        p.y = e.clientY;
        moved += Math.abs(dx) + Math.abs(dy);
        if (pointers.size === 1 && moved > DRAG_SLOP) {
            const scale = apply(map);
            state.cx -= dx * scale;
            state.cy -= dy * scale;
            apply(map);
        } else if (pointers.size === 2) {
            const now = spread();
            const [a, b] = [...pointers.values()];
            if (last) zoomBy(now / last, (a.x + b.x) / 2, (a.y + b.y) / 2);
            last = now;
        }
    });
    const lift = (e) => {
        pointers.delete(e.pointerId);
        last = pointers.size === 2 ? spread() : null;
    };
    map.addEventListener('pointerup', lift);
    map.addEventListener('pointercancel', lift);
    map.addEventListener('pointerleave', lift);
    // 動かしたあとの指を離したときに、下にあった都市や道を押したことにしない
    map.addEventListener('click', e => {
        if (moved > DRAG_SLOP) {
            e.stopPropagation();
            e.preventDefault();
            moved = 0;
        }
    }, true);

    const refit = () => apply(map);
    portrait.addEventListener('change', refit);
    // 画面が出たとき・向きや大きさが変わったときも、当て直す
    new ResizeObserver(refit).observe(map);
}
