/**
 * 盤の上の指の操作。DOM に触れない。指の動きを渡すと、ゲームへの操作（applyCommand に渡す形）の配列が返る
 *
 *   左右になぞる：cell ピクセル動くごとに 1 マス、左右にずらす
 *   タップ：右回りに回す
 *   下へなぞる：指を離すまで速く落とす
 *   下へ素早くはじく：一気に落とす
 */

export const TAP_MS = 260;
export const TAP_DISTANCE = 12;
export const FLICK_MS = 260;
export const SOFT_DELAY_MS = 120;   // はじく動きを、速く落とすと取り違えないための待ち

export function createSwipe({ cell = 32 } = {}) {
    let g = null;

    return {
        setCell(value) { cell = Math.max(16, value); },
        get active() { return g !== null; },
        down(x, y, t) {
            g = { x0: x, y0: y, t0: t, anchor: x, moved: false, soft: false };
            return [];
        },
        move(x, y, t) {
            if (!g) return [];
            const out = [];
            const dy = y - g.y0;
            const dx = x - g.x0;
            const downward = dy > cell && dy > Math.abs(dx) * 1.5;
            while (!downward && !g.soft && Math.abs(x - g.anchor) >= cell) {
                const dir = x > g.anchor ? 1 : -1;
                out.push({ type: 'move', dir });
                g.anchor += dir * cell;
                g.moved = true;
            }
            if (!g.soft && downward && t - g.t0 > SOFT_DELAY_MS) {
                g.soft = true;
                g.moved = true;
                out.push({ type: 'soft', down: true });
            } else if (g.soft && dy < cell * 0.5) {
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
            if (dy >= cell * 1.5 && dt <= FLICK_MS && Math.abs(dx) < dy) out.push({ type: 'hard' });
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
