/**
 * つよい CPU の評価（public/js/strong-net.js）の重みを、自己対戦で学習して作る（TD(λ)）
 * 使い方:
 *   node scripts/train-strong.mjs train <途中の重み.json> [秒] [学習率] [隠れ層の数]
 *     ファイルがなければ最初から（隠れ層の数はこのときだけ使う）、あれば続きから学習して、同じファイルに保存する
 *   node scripts/train-strong.mjs export <途中の重み.json> <出力先>
 *     strong-weights.js の形で書き出す（今の重みを差し替えるときは public/js/strong-weights.js を指定する）
 * 今の重みは、隠れ層80で、train を 45秒ずつ20回（学習率は 0.05 から 0.01 へ下げた）、約23万局で作った
 * 隠れ層の数を変えて書き出すと、strong-net.js はその数で読む
 */

import fs from 'node:fs';
import { features } from '../public/js/strong-net.js';
import { legalPlays, createBoard, winKind, START, CHECKERS } from '../public/js/rules.js';
import { createRandom } from '../public/js/random.js';

const IN = 200;
const OUT = 3; // 勝ち・ギャモン勝ち・ギャモン負け
const LAMBDA = 0.7;
const SCALE = 1000;

function initial(hidden) {
    const random = createRandom(12345);
    const small = n => Array.from({ length: n }, () => (random() - 0.5) * 0.2);
    const w1 = small(IN * hidden);
    return { H: hidden, games: 0, w1, b1: Array(hidden).fill(0), w2: small(hidden * OUT), b2: Array(OUT).fill(0) };
}

function train(file, seconds, rate, hidden) {
    const st = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file)) : initial(hidden);
    const H = st.H;
    const w1 = Float64Array.from(st.w1), b1 = Float64Array.from(st.b1), w2 = Float64Array.from(st.w2), b2 = Float64Array.from(st.b2);
    const h = new Float64Array(H), out = new Float64Array(OUT), delta = new Float64Array(H);

    const forward = (input) => {
        h.set(b1);
        for (const [i, v] of input) for (let j = 0, base = i * H; j < H; j++) h[j] += w1[base + j] * v;
        for (let j = 0; j < H; j++) h[j] = 1 / (1 + Math.exp(-h[j]));
        for (let o = 0; o < OUT; o++) {
            let sum = b2[o];
            for (let j = 0; j < H; j++) sum += w2[o * H + j] * h[j];
            out[o] = 1 / (1 + Math.exp(-sum));
        }
    };
    const learn = (input, target) => {
        forward(input);
        delta.fill(0);
        for (let o = 0; o < OUT; o++) {
            const e = (target[o] - out[o]) * rate;
            for (let j = 0; j < H; j++) {
                delta[j] += e * w2[o * H + j];
                w2[o * H + j] += e * h[j];
            }
            b2[o] += e;
        }
        for (let j = 0; j < H; j++) {
            delta[j] *= h[j] * (1 - h[j]);
            b1[j] += delta[j];
        }
        for (const [i, v] of input) for (let j = 0, base = i * H; j < H; j++) w1[base + j] += delta[j] * v;
    };

    // 1局を自分どうしで打ち、動かすたびの局面（動かした人から見た盤）を返す
    const selfPlay = (random) => {
        const die = () => 1 + Math.floor(random() * 6);
        let board = createBoard(START);
        let p = random() < 0.5 ? 0 : 1;
        const states = [];
        for (let turn = 0; turn < 2000; turn++) {
            const a = die();
            let b = die();
            while (turn === 0 && a === b) b = die();
            const { plays } = legalPlays(board, p, [a, b]);
            let best = null;
            let bestScore = -Infinity;
            for (const play of plays) {
                if (play.board[p][0] === CHECKERS) {
                    best = play;
                    break;
                }
                forward(features(play.board[p], play.board[1 - p]));
                const score = 2 * out[0] - 1 + out[1] - out[2];
                if (score > bestScore) {
                    bestScore = score;
                    best = play;
                }
            }
            if (best) board = best.board;
            states.push({ me: board[p], opp: board[1 - p] });
            if (board[p][0] === CHECKERS) return { states, gammon: winKind(board, p) > 1 ? 1 : 0 };
            p = 1 - p;
        }
        return null;
    };

    const started = Date.now();
    let games = 0;
    while (Date.now() - started < seconds * 1000) {
        const result = selfPlay(createRandom((st.games + games) * 2654435761 >>> 0));
        games++;
        if (!result) continue;
        const { states, gammon } = result;
        // 終局から戻り、次の局面の見込み（相手から見た値を裏返す）と、その先の目標を混ぜて教える
        let target = [1, gammon, 0];
        for (let t = states.length - 1; t >= 0; t--) {
            if (t < states.length - 1) {
                forward(features(states[t + 1].me, states[t + 1].opp));
                const mix = [0, 1, 2].map(o => (1 - LAMBDA) * out[o] + LAMBDA * target[o]);
                target = [1 - mix[0], mix[2], mix[1]];
            }
            learn(features(states[t].me, states[t].opp), target);
        }
    }
    const saved = { H, games: st.games + games, w1: [...w1], b1: [...b1], w2: [...w2], b2: [...b2] };
    fs.writeFileSync(file, JSON.stringify(saved));
    console.log(`${file}: +${games}局（計${saved.games}局）`);
}

function weightsModule(st) {
    const all = [...st.w1, ...st.b1, ...st.w2, ...st.b2];
    if (Math.max(...all.map(Math.abs)) * SCALE > 32767) throw new Error('重みが16ビットに収まりません');
    const buffer = Buffer.alloc(all.length * 2);
    all.forEach((v, i) => buffer.writeInt16LE(Math.round(v * SCALE), i * 2));
    return `/**
 * つよい CPU の評価（strong-net.js）の重み。自己対戦 約${Math.round(st.games / 10000)}万局の学習で決めた値を、${SCALE}倍して16ビットの整数にしたもの
 * 並びは、入力→隠れ層、隠れ層の定数、隠れ層→出力、出力の定数
 */

export const HIDDEN = ${st.H};
export const SCALE = ${SCALE};
export const WEIGHTS = [
${buffer.toString('base64').match(/.{1,120}/g).map(line => `    '${line}'`).join(',\n')}
].join('');
`;
}

const [command, file, ...rest] = process.argv.slice(2);
if (command === 'train' && file) {
    train(file, Number(rest[0] ?? 45), Number(rest[1] ?? 0.05), Number(rest[2] ?? 80));
} else if (command === 'export' && file && rest[0]) {
    fs.writeFileSync(rest[0], weightsModule(JSON.parse(fs.readFileSync(file))));
} else {
    process.exitCode = 1;
    console.log('使い方: node scripts/train-strong.mjs train|export <途中の重み.json> …（先頭のコメントを参照）');
    process.exitCode = 1;
}
