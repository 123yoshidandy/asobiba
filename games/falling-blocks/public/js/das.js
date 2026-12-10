/**
 * 長押しの連続移動（DAS）。DOM に触れない。1 フレームごとに step() を呼ぶと、そのフレームで動かす向きが出る
 *
 *   押した瞬間に 1 マス動き、DAS フレーム押し続けると、そのあとは ARR フレームごとに 1 マスずつ動く
 *   左と右を同時に押しているときは、あとから押した向き。あとから押した方を離すと、残っている向きが続きから動く
 */

export const DAS_FRAMES = 10;   // 押してから連続で動き出すまで（約 0.17 秒）
export const ARR_FRAMES = 2;    // 連続で動くときの間隔

export function createRepeater({ das = DAS_FRAMES, arr = ARR_FRAMES } = {}) {
    let held = [];       // 押している向き（押した順）
    let charge = 0;
    let fresh = false;   // 押した直後（最初の 1 マスがまだ）

    return {
        press(dir) {
            if (held.includes(dir)) return;
            held.push(dir);
            charge = 0;
            fresh = true;
        },
        release(dir) {
            const was = held[held.length - 1];
            held = held.filter(d => d !== dir);
            if (!held.length) { charge = 0; fresh = false; return; }
            if (was === dir) { charge = Math.max(0, das - 1); fresh = false; } // 残っている向きが、すぐ続きから動く
        },
        clear() { held = []; charge = 0; fresh = false; },
        get active() { return held.length > 0; },
        // このフレームで動かす向き（-1・1）か、0
        step() {
            const dir = held[held.length - 1];
            if (!dir) return 0;
            if (fresh) { fresh = false; charge = 0; return dir; }
            charge++;
            if (charge >= das && (charge - das) % Math.max(1, arr) === 0) return dir;
            return 0;
        }
    };
}
