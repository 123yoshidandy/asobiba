/**
 * スワイプの操作（スマホ）。DOM に触れない。指の動きを渡すと、ゲームへの操作（applyCommand に渡す形）の配列が返る
 *
 *   指を、ある距離（threshold ピクセル）以上動かすと、その向き（動きの大きい軸）に向きを変える。
 *   向きを変えたら、そこを新しい起点にして、指を離さないまま続けてなぞれる（右 → 上 → 左 のように、続けて曲がれる）
 *   タップ（動かさずに離す）は、何もしない
 */

export const SWIPE_DISTANCE = 22;

export function directionOf(dx, dy) {
    if (Math.abs(dx) >= Math.abs(dy)) return dx > 0 ? 'right' : 'left';
    return dy > 0 ? 'down' : 'up';
}

export function createSwipe({ threshold = SWIPE_DISTANCE } = {}) {
    let anchor = null;

    return {
        setThreshold(value) { threshold = Math.max(8, value); },
        get active() { return anchor !== null; },
        down(x, y) {
            anchor = { x, y };
            return [];
        },
        move(x, y) {
            if (!anchor) return [];
            const dx = x - anchor.x;
            const dy = y - anchor.y;
            if (Math.max(Math.abs(dx), Math.abs(dy)) < threshold) return [];
            anchor = { x, y };
            return [{ type: 'turn', dir: directionOf(dx, dy) }];
        },
        up() {
            anchor = null;
            return [];
        },
        cancel() {
            anchor = null;
            return [];
        }
    };
}
