/**
 * お椀の中のサイコロの置き場所と、転がりの動き（DOM に依存しない）
 * 座標は、お椀の幅を 1 としたときの、お椀の中心からの位置（x は右、y は下）。お椀の底の半径は 0.35、ふちの外は 0.475
 * 置き場所は、最後の1振り（席・回数・出目・お椀から出たか）と何回目かから決める。同じ振りなら、画面を描き直しても、同じ場所に止まる
 * 乱数は、シード付きの乱数（Math.random は使わない）
 */

import { createRandom } from './random.js';

export const FLOOR_R = 0.35;     // お椀の底の半径
export const OUT_R = 0.62;       // お椀の外に落ちたサイコロの、中心からの距離

const hashOf = (last, round) => {
    let h = 0x811C9DC5;
    const mix = (n) => { h = Math.imul(h ^ (n | 0), 0x01000193) >>> 0; };
    mix(round);
    mix(last.seat);
    mix(last.attempt);
    last.dice.forEach(mix);
    mix(last.out ? 1 : 0);
    return h;
};

// お椀から出るサイコロ（出たときだけ）の番号
export function outIndexOf(last) {
    return last.out ? (last.dice[0] + last.dice[1] * 3 + last.dice[2] * 5 + last.attempt) % 3 : -1;
}

// 振りの結果の置き場所：[{ x, y, rot（度）, out }]
export function layoutThrow(last, round = 0) {
    const rnd = createRandom(hashOf(last, round));
    const a0 = rnd() * Math.PI * 2;
    const outIndex = outIndexOf(last);
    return last.dice.map((_, i) => {
        const a = a0 + i * 2 * Math.PI / 3 + (rnd() - 0.5) * 0.5;
        const r = 0.16 + rnd() * 0.08;
        const rot = Math.round((rnd() - 0.5) * 70);
        if (i === outIndex) {
            // お椀の外（下側）に落ちる
            const t = (28 + rnd() * 124) * Math.PI / 180;
            return { x: Math.cos(t) * OUT_R, y: Math.sin(t) * OUT_R, rot, out: true };
        }
        return { x: Math.cos(a) * r, y: Math.sin(a) * r, rot, out: false };
    });
}

// 1個のサイコロの転がり（Web Animations のキーフレーム）。S はお椀の幅（px）、final は止まる場所
// 上から落ちて、お椀の底で弾み、ふちに沿って回り込んで止まる。お椀から出る分は、ふちを越えて外に落ちる
export function dieKeyframes({ index, final, S, seed }) {
    const rnd = createRandom(seed ^ (index * 0x9E3779B1));
    const px = (x, y, rot, scale, opacity, offset) => ({
        transform: `translate(${((x - final.x) * S).toFixed(1)}px, ${((y - final.y) * S).toFixed(1)}px) rotate(${rot.toFixed(0)}deg) scale(${scale})`,
        opacity,
        offset
    });
    const side = index === 1 ? 0 : index === 0 ? -1 : 1;
    const spin = (rnd() < 0.5 ? -1 : 1) * (540 + rnd() * 360);
    const start = [side * 0.32 + (rnd() - 0.5) * 0.3, -0.92 - index * 0.06];
    const hit = [(rnd() - 0.5) * 0.34, (rnd() - 0.5) * 0.3];
    const up = [hit[0] + (rnd() - 0.5) * 0.3, hit[1] - 0.06];
    const hit2 = [-hit[0] * 0.8 + (rnd() - 0.5) * 0.2, -hit[1] * 0.8 + (rnd() - 0.5) * 0.2];
    // 底のふちに沿って、半周ほど回り込む
    const wall = Math.atan2(final.y, final.x) + (rnd() < 0.5 ? -1 : 1) * (0.9 + rnd() * 0.6);
    const edge = [Math.cos(wall) * 0.27, Math.sin(wall) * 0.27];
    if (final.out) {
        // 底で弾んだあと、ふちを越えて外へ。外で1度弾んで止まる
        const dir = Math.atan2(final.y, final.x);
        const rim = [Math.cos(dir) * 0.46, Math.sin(dir) * 0.46];
        return [
            px(...start, spin, 1.9, 0, 0),
            px(...hit, spin * 0.5, 1, 1, 0.28),
            px(...up, spin * 0.3, 1.32, 1, 0.4),
            px(...hit2, spin * 0.2, 1, 1, 0.52),
            px(...rim, spin * 0.1, 1.5, 1, 0.64),
            px(final.x * 1.04, final.y * 1.04, 14, 1.0, 1, 0.78),
            px(final.x, final.y - 0.05, 6, 1.14, 1, 0.88),
            px(final.x, final.y, 0, 1, 1, 1)
        ];
    }
    return [
        px(...start, spin, 1.9, 0, 0),
        px(...hit, spin * 0.5, 1, 1, 0.28),
        px(...up, spin * 0.3, 1.3, 1, 0.42),
        px(...hit2, spin * 0.18, 1, 1, 0.56),
        px(...edge, spin * 0.08, 1.12, 1, 0.7),
        px(final.x + (rnd() - 0.5) * 0.05, final.y + (rnd() - 0.5) * 0.05, 8, 1.06, 1, 0.86),
        px(final.x, final.y, 0, 1, 1, 1)
    ];
}

// お椀のゆれ（サイコロが当たった所で、ちょっと揺れる）
export function bowlShake(seed, S) {
    const rnd = createRandom(seed ^ 0x51ED);
    const d = (n) => `${((rnd() - 0.5) * n * S / 240).toFixed(1)}px`;
    return [
        { transform: 'translate(0, 0) rotate(0)', offset: 0 },
        { transform: `translate(${d(4)}, ${d(4)}) rotate(${((rnd() - 0.5) * 1.6).toFixed(2)}deg)`, offset: 0.3 },
        { transform: `translate(${d(6)}, ${d(6)}) rotate(${((rnd() - 0.5) * 2.4).toFixed(2)}deg)`, offset: 0.56 },
        { transform: `translate(${d(3)}, ${d(3)}) rotate(${((rnd() - 0.5) * 1.2).toFixed(2)}deg)`, offset: 0.8 },
        { transform: 'translate(0, 0) rotate(0)', offset: 1 }
    ];
}

// お椀から出たときの、強めのゆれ
export function bowlShakeOut(seed, S) {
    const frames = bowlShake(seed, S);
    return frames.map(f => ({ ...f, transform: f.transform.replace(/(-?\d+(\.\d+)?)px/g, (_, n) => `${(Number(n) * 1.6).toFixed(1)}px`) }));
}
