/**
 * マウス・タッチの操作（DOM に触れない）
 *
 *   位置 → パドルの位置：clientX を、盤の幅（論理の大きさ）に直す
 *   タップ（ほとんど動かさず、すぐ離す）：ボールを打ち出す。ドラッグで動かしたあとの離しは、打ち出さない
 */

export const TAP_MS = 320;
export const TAP_DISTANCE = 10;

// 画面の x（clientX）を、盤の論理の x（0〜width）にする。rect は盤の getBoundingClientRect()
export function toFieldX(clientX, rect, width) {
    if (!rect || !rect.width) return width / 2;
    return Math.min(width, Math.max(0, (clientX - rect.left) / rect.width * width));
}

export function createTap() {
    let g = null;
    return {
        get active() { return g !== null; },
        down(x, y, t) { g = { x0: x, y0: y, t0: t, moved: false }; },
        move(x, y) {
            if (g && Math.hypot(x - g.x0, y - g.y0) > TAP_DISTANCE) g.moved = true;
        },
        // 離した。タップなら true
        up(x, y, t) {
            if (!g) return false;
            const tap = !g.moved && Math.hypot(x - g.x0, y - g.y0) <= TAP_DISTANCE && t - g.t0 <= TAP_MS;
            g = null;
            return tap;
        },
        cancel() { g = null; }
    };
}
