/**
 * オンライン（同じ盤で得点を競う）のための、色玉うちのつなぎ（solo-race-kit の adapter。DOM に触れない）
 * サーバーのゲームの定義と、画面（online.js）の両方が使う
 *
 * 全員が同じシードの「終わりなし」の盤で始め、制限時間のあいだの得点で並ぶ。線を超えたら、その得点で確定する
 * 撃った結果は、足し算・掛け算・割り算・平方根だけで決まるので、どの端末でも同じになる
 * 記録は列で、撃つ向き（整数）と入れ替え 's'
 */

import { MAX_A, createGame, applyCommand, groupAt, neighbors, colorAt } from './game.js';

export const RACE_MINUTES = [2, 3, 5];

export const raceSettingsOptions = [
    { key: 'minutes', label: '時間', options: RACE_MINUTES.map(n => ({ value: n, label: `${n}分` })) }
];

export const formatMeasure = (measure) => `${measure.score}点`;

const copy = (game) => ({ ...game, rows: game.rows.map(row => row.slice()), queue: game.queue.slice(), log: [] });

// 1発の得：消せるほどよい。消せないときは、同じ色のそばの高い所に置く
function value(after, event) {
    if (after.over === 'lose') return -1e9;
    const removed = event.popped.length + event.dropped.length;
    if (removed) return 1000 + event.popped.length * 10 + event.dropped.length * 30 - event.cell.r;
    const { r, c } = event.cell;
    const around = neighbors(after, r, c).filter(([nr, nc]) => colorAt(after, nr, nc) >= 0).length;
    return groupAt(after, r, c).length * 40 + around - r * 12;
}

// 向きを step ごとに試して、いちばん得な1発（今の玉と、入れ替えた次の玉）
function bestShot(game, step) {
    let best = null;
    const swaps = game.queue[0] === game.queue[1] ? [false] : [false, true];
    for (const swap of swaps) {
        for (let a = -MAX_A + 50; a <= MAX_A; a += step) {
            const next = copy(game);
            if (swap) applyCommand(next, { type: 'swap' });
            const event = applyCommand(next, { type: 'shoot', a });
            const score = value(next, event) - (swap ? 1 : 0);
            if (!best || score > best.score) best = { a, swap, score };
        }
    }
    return best;
}

const adapter = {
    order: 'score',

    settings: {
        defaults: () => ({ minutes: 3 }),
        validate(next) {
            const minutes = Number(next.minutes);
            if (!RACE_MINUTES.includes(minutes)) throw new Error(`時間は ${RACE_MINUTES.join('・')} 分から選んでください`);
            return { minutes };
        }
    },

    timeLimitMs: (settings) => settings.minutes * 60000,

    create: ({ seed }) => createGame({ mode: 'endless', seed }),

    replay({ seed, settings, log }) {
        if (!Array.isArray(log)) throw new Error('記録の形が違います');
        const game = adapter.create({ seed, settings });
        for (const entry of log) {
            const command = entry === 's' ? { type: 'swap' } : { type: 'shoot', a: entry };
            if (!applyCommand(game, command)) throw new Error('記録に正しくない操作があります');
        }
        return game;
    },

    logOf: (game) => game.log.map(command => (command.type === 'swap' ? 's' : command.a)),

    measure: (game) => ({ score: game.score, done: Boolean(game.over), cleared: false, shots: game.shots }),

    cpu: {
        step(game, { level, random, cache }) {
            if (game.over) return false;
            // やさしいはでたらめ、ふつうは粗く、つよいは細かく向きを試す
            if (level === 'easy' || (level === 'normal' && random() < 0.3)) {
                return Boolean(applyCommand(game, { type: 'shoot', a: Math.round((random() * 2 - 1) * MAX_A) }));
            }
            const step = level === 'strong' ? 400 : 1200;
            const key = JSON.stringify([step, game.rows, game.parity, game.queue, game.rng, game.sinceDrop, game.added]);
            let shot = cache?.get(key);
            if (!shot) {
                shot = bestShot(game, step);
                cache?.set(key, shot);
            }
            if (shot.swap) applyCommand(game, { type: 'swap' });
            return Boolean(applyCommand(game, { type: 'shoot', a: shot.a }));
        },
        msPerStep: (level) => ({ easy: 5000, normal: 3800, strong: 3000 }[level] ?? 3800)
    }
};

export default adapter;
