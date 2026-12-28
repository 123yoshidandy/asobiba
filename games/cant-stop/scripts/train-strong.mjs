/**
 * つよい CPU の評価（public/js/strong-net.js）の重みを、2人の自己対戦で学習して作る（TD(λ)）
 * 使い方:
 *   node scripts/train-strong.mjs train <途中の重み.json> [秒] [学習率] [隠れ層の数]
 *     ファイルがなければ最初から（隠れ層の数はこのときだけ使う）、あれば続きから学習して、同じファイルに保存する
 *   node scripts/train-strong.mjs export <途中の重み.json> <出力先>
 *     strong-weights.js の形で書き出す（今の重みを差し替えるときは public/js/strong-weights.js を指定する）
 * 今の重みは、隠れ層40で、train を 45秒ずつ11回（学習率は 0.1 から 0.01 へ下げた）、約17万局で作った
 * 隠れ層の数を変えて書き出すと、strong-net.js はその数で読む
 */

import fs from 'node:fs';
import { features, passed, advance, rollValue } from '../public/js/strong-net.js';
import { COLUMNS, COLUMN_LENGTH, COLUMNS_TO_WIN, PAIRINGS } from '../public/js/game.js';
import { createRandom } from '../public/js/random.js';

const IN = 80;
const LAMBDA = 0.85;
const SCALE = 1000;
const NONE = COLUMNS.map(() => -1);

function initial(hidden) {
    const random = createRandom(12345);
    const small = n => Array.from({ length: n }, () => (random() - 0.5) * 0.2);
    return { H: hidden, games: 0, w1: small(IN * hidden), b1: Array(hidden).fill(0), w2: small(hidden), b2: 0 };
}

const tops = run => run.reduce((t, pos, c) => t + (pos >= COLUMN_LENGTH[COLUMNS[c]] ? 1 : 0), 0);

// 1つの出目（4つのダイスを 0〜5 で）の進め方：[{ run, n }]
function options(st, run, n, dice) {
    const out = [];
    for (const [a, b] of PAIRINGS) {
        const x = dice[a[0]] + dice[a[1]];
        const y = dice[b[0]] + dice[b[1]];
        const first = advance(st, run, n, x);
        const both = first && advance(st, first[0], first[1], y);
        for (const moved of both ? [both] : [first, advance(st, run, n, y)]) {
            if (moved) out.push({ run: moved[0], n: moved[1] });
        }
    }
    return out;
}

function train(file, seconds, rate, hidden) {
    const saved = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file)) : initial(hidden);
    const H = saved.H;
    const w1 = Float64Array.from(saved.w1), b1 = Float64Array.from(saved.b1), w2 = Float64Array.from(saved.w2);
    let b2 = saved.b2;
    const h = new Float64Array(H), delta = new Float64Array(H);

    const forward = (input) => {
        h.set(b1);
        for (const [i, v] of input) for (let j = 0, base = i * H; j < H; j++) h[j] += w1[base + j] * v;
        let sum = b2;
        for (let j = 0; j < H; j++) {
            h[j] = 1 / (1 + Math.exp(-h[j]));
            sum += w2[j] * h[j];
        }
        return 1 / (1 + Math.exp(-sum));
    };
    const learn = (input, target) => {
        const error = (target - forward(input)) * rate;
        for (let j = 0; j < H; j++) {
            delta[j] = error * w2[j] * h[j] * (1 - h[j]);
            w2[j] += error * h[j];
            b1[j] += delta[j];
        }
        b2 += error;
        for (const [i, v] of input) for (let j = 0, base = i * H; j < H; j++) w1[base + j] += delta[j] * v;
    };
    const evaluate = (st, run, n) => forward(features(st, run, n));

    // 1局を自分どうしで打ち、手番の初めと、進めるたびの局面を返す（終わらなければ null）
    const selfPlay = (random) => {
        let st = { me: COLUMNS.map(() => 0), opp: COLUMNS.map(() => 0), claimed: COLUMNS.map(() => -1), mine: 0, theirs: 0 };
        let who = 0, run = NONE, n = 0;
        const states = [];
        const record = () => states.push({ who, input: features(st, run, n) });
        record();
        for (let step = 0; step < 3000; step++) {
            const dice = [0, 1, 2, 3].map(() => Math.floor(random() * 6));
            let best = null;
            let top = -1;
            for (const option of options(st, run, n, dice)) {
                const v = st.mine + tops(option.run) >= COLUMNS_TO_WIN ? 1 : evaluate(st, option.run, option.n);
                if (v > top) {
                    top = v;
                    best = option;
                }
            }
            let stop = !best;
            if (best) {
                ({ run, n } = best);
                record();
                if (st.mine + tops(run) >= COLUMNS_TO_WIN) return states;
                stop = 1 - evaluate(passed(st, run), NONE, 0) >= rollValue(st, run, n, evaluate);
            }
            if (stop) {
                st = passed(st, best ? run : NONE);
                who = 1 - who;
                run = NONE;
                n = 0;
                record();
            }
        }
        return null;
    };

    const started = Date.now();
    let games = 0;
    while (Date.now() - started < seconds * 1000) {
        const states = selfPlay(createRandom((saved.games + games) * 2654435761 >>> 0));
        games++;
        if (!states) continue;
        // 終局（勝った側の最後の局面が1）から戻り、次の局面の見込みと、その先の目標を混ぜて教える
        let target = 1;
        for (let t = states.length - 1; t >= 0; t--) {
            if (t < states.length - 1) {
                const next = states[t + 1];
                const mix = (1 - LAMBDA) * forward(next.input) + LAMBDA * target;
                target = next.who === states[t].who ? mix : 1 - mix;
            }
            learn(states[t].input, target);
        }
    }
    const result = { H, games: saved.games + games, w1: [...w1], b1: [...b1], w2: [...w2], b2 };
    fs.writeFileSync(file, JSON.stringify(result));
    console.log(`${file}: +${games}局（計${result.games}局）`);
}

function weightsModule(saved) {
    const all = [...saved.w1, ...saved.b1, ...saved.w2, saved.b2];
    if (Math.max(...all.map(Math.abs)) * SCALE > 32767) throw new Error('重みが16ビットに収まりません');
    const buffer = Buffer.alloc(all.length * 2);
    all.forEach((v, i) => buffer.writeInt16LE(Math.round(v * SCALE), i * 2));
    return `/**
 * つよい CPU の評価（strong-net.js）の重み。自己対戦 約${Math.round(saved.games / 10000)}万局の学習で決めた値を、${SCALE}倍して16ビットの整数にしたもの
 * 並びは、入力→隠れ層、隠れ層の定数、隠れ層→出力、出力の定数
 */

export const HIDDEN = ${saved.H};
export const SCALE = ${SCALE};
export const WEIGHTS = [
${buffer.toString('base64').match(/.{1,120}/g).map(line => `    '${line}'`).join(',\n')}
].join('');
`;
}

const [command, file, ...rest] = process.argv.slice(2);
if (command === 'train' && file) {
    train(file, Number(rest[0] ?? 45), Number(rest[1] ?? 0.05), Number(rest[2] ?? 40));
} else if (command === 'export' && file && rest[0]) {
    fs.writeFileSync(rest[0], weightsModule(JSON.parse(fs.readFileSync(file))));
} else {
    process.exitCode = 1;
    console.log('使い方: node scripts/train-strong.mjs train <重み.json> [秒] [学習率] [隠れ層] | export <重み.json> <出力先>');
    process.exitCode = 1;
}
