/**
 * 1打の軌道の再生（DOM に触れない）
 * サーバー（かローカルのゲーム）が計算した軌道 { n, tracks: [{ id, p, out, pocket }], events } を、時刻から位置に直す
 * - p は 1/30 秒ごとの位置（0.1cm 単位の整数。x, y, x, y, …）。コマの間は直線でつなぐ
 * - 動かなかったボールは tracks にない。止まった位置（最終の盤面 finalBalls）にいる
 * - ポケットに落ちたボール（out のコマ以降）は、ポケットの中心へ寄りながら縮んで消える
 */

import { FRAME_RATE, POCKETS } from './physics.js';

export const POCKET_ANIM = 0.28; // 落ちるときの動き（秒）

export default class Playback {
    // shot: 軌道、finalBalls: 打ったあとの盤面 [{ id, x, y, out }]
    constructor(shot, finalBalls) {
        this.shot = shot;
        this.finalBalls = finalBalls;
        this.byId = new Map(shot.tracks.map(t => [t.id, t]));
        this.events = [...shot.events].sort((a, b) => a[0] - b[0]);
        // 全体の長さ：最後のコマ＋落ちる動き
        this.duration = shot.n / FRAME_RATE + POCKET_ANIM + 0.15;
    }

    // 時刻 t（秒）のボールの並び：[{ id, x, y, scale, alpha }]（見えているものだけ）
    at(t) {
        const frame = Math.max(0, t * FRAME_RATE);
        const list = [];
        for (const fb of this.finalBalls) {
            const track = this.byId.get(fb.id);
            if (!track) {
                // 動かなかった。最終の盤面で落ちていても、ここでは見えていない（落ちるのは tracks のあるボールだけ）
                if (!fb.out) list.push({ id: fb.id, x: fb.x, y: fb.y, scale: 1, alpha: 1 });
                continue;
            }
            const b = this.position(track, frame);
            if (b) list.push({ id: fb.id, ...b });
        }
        return list;
    }

    position(track, frame) {
        const p = track.p;
        const count = p.length / 2;
        const i = Math.min(count - 1, Math.floor(frame));
        const j = Math.min(count - 1, i + 1);
        const k = Math.min(1, Math.max(0, frame - i));
        let x = (p[i * 2] + (p[j * 2] - p[i * 2]) * k) / 10;
        let y = (p[i * 2 + 1] + (p[j * 2 + 1] - p[i * 2 + 1]) * k) / 10;
        if (track.out >= 0 && frame >= track.out) {
            const q = (frame - track.out) / (POCKET_ANIM * FRAME_RATE);
            if (q >= 1) return null;
            const P = POCKETS[track.pocket];
            x += (P.x - x) * q * 0.7;
            y += (P.y - y) * q * 0.7;
            return { x, y, scale: 1 - q * 0.55, alpha: 1 - q * q };
        }
        return { x, y, scale: 1, alpha: 1 };
    }

    // 時刻 t0 から t1（秒）の間に起きた音の出来事：[[コマ, 種類, 強さ]]
    eventsBetween(t0, t1) {
        const f0 = t0 * FRAME_RATE;
        const f1 = t1 * FRAME_RATE;
        return this.events.filter(e => e[0] >= f0 && e[0] < f1);
    }
}
