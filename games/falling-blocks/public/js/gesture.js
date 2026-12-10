/**
 * スワイプの操作（スマホ）。DOM に触れない。指の動きを渡すと、ゲームへの操作（applyCommand に渡す形）の配列が返る
 *
 *   指を左右に動かす：cell ピクセル動くごとに 1 マス、左右にずらす
 *   タップ（ほとんど動かさず、すぐ離す）：右回りに回す
 *   下へ動かす：指を離すまでソフトドロップ
 *   上へ素早くはじく（フリック）：ハードドロップ
 */

export const TAP_MS = 260;
export const TAP_DISTANCE = 12;
export const FLICK_MS = 360;

export function createSwipe({ cell = 24 } = {}) {
    let g = null;

    return {
        setCell(value) { cell = Math.max(8, value); },
        get active() { return g !== null; },
        down(x, y, t) {
            g = { x0: x, y0: y, t0: t, anchor: x, moved: false, soft: false };
            return [];
        },
        move(x, y, t) {
            if (!g) return [];
            const out = [];
            while (Math.abs(x - g.anchor) >= cell) {
                const dir = x > g.anchor ? 1 : -1;
                out.push({ type: 'move', dir });
                g.anchor += dir * cell;
                g.moved = true;
            }
            const dx = x - g.x0;
            const dy = y - g.y0;
            if (!g.soft && dy >= cell * 1.5 && dy > Math.abs(dx)) {
                g.soft = true;
                g.moved = true;
                out.push({ type: 'soft', down: true });
            } else if (g.soft && dy < cell) {
                g.soft = false;
                out.push({ type: 'soft', down: false });
            }
            return out;
        },
        up(x, y, t) {
            if (!g) return [];
            const out = [];
            const dx = x - g.x0;
            const dy = y - g.y0;
            const dt = t - g.t0;
            if (g.soft) out.push({ type: 'soft', down: false });
            else if (dy <= -cell * 2 && dt <= FLICK_MS && Math.abs(dx) < -dy) out.push({ type: 'hard' });
            else if (!g.moved && Math.hypot(dx, dy) <= TAP_DISTANCE && dt <= TAP_MS) out.push({ type: 'rotate', dir: 1 });
            g = null;
            return out;
        },
        cancel() {
            const out = g?.soft ? [{ type: 'soft', down: false }] : [];
            g = null;
            return out;
        }
    };
}
