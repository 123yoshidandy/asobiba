/**
 * 円盤と玉の動き
 * 円盤は時計回りに回って減速し、玉は逆向きに外の溝を回りながら減速して、内側へ寄る。そして、ポケットの縁に当たって跳ねながら、出た目のポケットに入る
 * 玉の位置は、円盤から見た角度（phi）と半径（r）。時刻 u（0〜1）だけから決まる（spinFrame）ので、動きの確かめは、画面がなくてもできる
 * OS の「視差効果を減らす」設定のときは、動かさずに、結果の位置をすぐ出す
 */

import * as Motion from './motion/motion.js';
import { wheelSvg, STEP, BALL, polar, pocketAngle } from './art.js';

export const SPIN_MS = 6200;
const WHEEL_TURN = 560;          // 円盤が回る角度（度）
const BALL_LAPS = 7;             // 玉が円盤から見て回る周回数
const TRACK_UNTIL = 0.52;        // 玉が外の溝を回っている割合
const FALL_UNTIL = 0.78;         // 溝から内側へ落ち切る割合（このあと、ポケットで跳ねる）
const BOUNCES = 3.5;

const easeOut = (u) => 1 - (1 - u) ** 3;
const smooth = (x) => x * x * (3 - 2 * x);
const clamp01 = (x) => Math.max(0, Math.min(1, x));

// 時刻 u（0〜1）の、円盤の回った角度と、玉の位置（円盤から見た角度・半径・大きさ・跳ねの回数）
export function spinFrame(u, number) {
    const target = pocketAngle(number);
    const wheel = WHEEL_TURN * easeOut(u);
    const w = clamp01((u - FALL_UNTIL) / (1 - FALL_UNTIL));         // 落ちたあとの跳ねの進み
    const fall = smooth(clamp01((u - TRACK_UNTIL) / (FALL_UNTIL - TRACK_UNTIL)));
    const bounce = (1 - w) ** 1.4 * Math.abs(Math.sin(w * Math.PI * BOUNCES));
    const hop = STEP * 2.4 * (1 - w) ** 1.6 * Math.sin(w * Math.PI * 4.5);
    const phi = target + 360 * BALL_LAPS * (1 - u) ** 2.3 + hop;
    const r = BALL.track + (BALL.pocket - BALL.track) * fall - 10 * bounce;
    return { wheel, phi, r, scale: 1 + 0.5 * bounce, bounces: u < FALL_UNTIL ? 0 : Math.floor(w * BOUNCES) };
}

export default class Wheel {
    // root：円盤を入れる要素。onSound(name)：玉が当たったとき・始まりに呼ぶ
    constructor(root, { onSound = null } = {}) {
        this.root = root;
        this.onSound = onSound;
        this.angle = 0;
        this.number = null;
        this.frame = 0;
        this.finish = null;
        root.innerHTML = wheelSvg();
        this.rotor = root.querySelector('.w-rotor');
        this.ball = root.querySelector('.w-ball');
        this.dot = this.ball.querySelector('circle');
        this.paint(0, 0, BALL.pocket, 1);
    }

    paint(angle, phi, r, scale) {
        this.rotor.setAttribute('transform', `rotate(${angle.toFixed(2)})`);
        const [x, y] = polar(r, phi);
        this.dot.setAttribute('cx', x);
        this.dot.setAttribute('cy', y);
        this.dot.setAttribute('r', (BALL.r * scale).toFixed(2));
    }

    // 止まった状態にする（number が null なら、玉は出さない）
    rest(number) {
        this.cancel();
        this.number = number;
        this.angle %= 360;
        this.ball.toggleAttribute('hidden', number === null); // SVG の要素には hidden の属性しかない（プロパティはない）
        this.paint(this.angle, number === null ? 0 : pocketAngle(number), BALL.pocket, 1);
    }

    cancel() {
        if (this.frame) cancelAnimationFrame(this.frame);
        this.frame = 0;
        const finish = this.finish;
        this.finish = null;
        finish?.();
    }

    get spinning() {
        return this.finish !== null;
    }

    // 玉を回して、number のポケットに落とす。終わったら解決する Promise
    spin(number, duration = SPIN_MS) {
        this.cancel();
        const total = Motion.ms(duration);
        if (total === 0 || typeof requestAnimationFrame !== 'function') {
            this.angle += WHEEL_TURN;
            this.rest(number);
            return Promise.resolve();
        }
        this.ball.removeAttribute('hidden');
        const start = this.angle;
        let bounces = 0;
        return new Promise(resolve => {
            let began = null;
            const done = () => {
                this.angle = start + WHEEL_TURN;
                this.rest(number);
                resolve();
            };
            this.finish = done;
            const tick = (now) => {
                began ??= now;
                const u = clamp01((now - began) / total);
                if (u >= 1) {
                    this.frame = 0;
                    this.finish = null;
                    done();
                    return;
                }
                const f = spinFrame(u, number);
                this.paint(start + f.wheel, f.phi, f.r, f.scale);
                if (f.bounces > bounces) {
                    bounces = f.bounces;
                    this.onSound?.('clack');
                }
                this.frame = requestAnimationFrame(tick);
            };
            this.frame = requestAnimationFrame(tick);
        });
    }
}
