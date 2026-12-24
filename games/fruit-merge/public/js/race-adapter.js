/**
 * オンライン（同じ果物の順で得点を競う）のための、solo-race-kit の adapter（DOM に触れない）
 * サーバーのゲームの定義（server/src/game-definition.js）と、画面（online.js）の両方が使う
 *
 * 全員が同じシードで遊び、制限時間のあいだの得点で並ぶ。あふれたら、その得点で確定する
 * 記録（race-log.js）の操作は、D と落とした位置の 36 進 2 桁。箱が静まっている間は刻みが進まない
 * CPU は、同じ果物の上に落とせる位置を選ぶ（やさしいはでたらめ）
 */

import { FPS, FRUITS, W, createGame, applyCommand, step, fruitAt, clampX, landingY, radiusOf } from './game.js';
import { createRaceLog } from './race-log.js';

export const RACE_MINUTES = [2, 3, 5];
const SLACK_FRAMES = 2 * FPS;

export const raceSettingsOptions = [
    { key: 'minutes', label: '時間', options: RACE_MINUTES.map(n => ({ value: n, label: `${n}分` })) }
];

export const formatMeasure = (measure) => `${measure.score}点`;

const raceLog = createRaceLog('D[0-9a-z]{2}');
const encode = ([frame, x]) => [frame, `D${x.toString(36).padStart(2, '0')}`];

// CPU の落とす位置のよさ：同じ果物に触れるほど、低いほどよい。大きい果物は端に寄せる
function rate(game, x, level) {
    const y = landingY(game, x, level);
    let value = y - Math.abs(x - W / 2) * (level >= 3 ? -0.1 : 0.02);
    for (const fruit of game.fruits) {
        const reach = FRUITS[level].r + radiusOf(fruit) + 4;
        const dx = x - fruit.x;
        const dy = y - fruit.y;
        if (dx * dx + dy * dy > reach * reach) continue;
        value += fruit.level === level ? 400 + level * 20 : -Math.abs(fruit.level - level) * 8;
    }
    return value;
}

const adapter = {
    order: 'score',
    diffLog: true,

    settings: {
        defaults: () => ({ minutes: 3 }),
        validate(next) {
            const minutes = Number(next.minutes);
            if (!RACE_MINUTES.includes(minutes)) throw new Error(`時間は ${RACE_MINUTES.join('・')} 分から選んでください`);
            return { minutes };
        }
    },

    timeLimitMs: (settings) => settings.minutes * 60000,

    create: ({ seed }) => createGame(seed),

    logOf: (game) => raceLog.write(game, game.frame, encode),

    logBoundary: (log, from, to) => raceLog.boundary(log, from, to),

    replay({ seed, settings, log }) {
        const entries = raceLog.read(log);
        const last = entries.length ? entries[entries.length - 1][0] : 0;
        if (last > settings.minutes * 60 * FPS + SLACK_FRAMES) throw new Error('記録が制限時間より長いです');
        const game = createGame(seed);
        for (const [frame, op] of entries) {
            while (game.frame < frame) {
                const before = game.frame;
                step(game);
                if (game.frame === before) throw new Error('記録の時間が合いません');
            }
            if (op !== 'S' && !applyCommand(game, { type: 'drop', x: parseInt(op.slice(1), 36) })) throw new Error('記録に正しくない操作があります');
        }
        // 受け付ける位置は整数で、はみ出しは寄せて記録される。寄せる前の値の記録は、書き直すと変わるので断る
        if (game.log.some(([frame, x], i) => encode([frame, x])[1] !== entries.filter(e => e[1] !== 'S')[i][1])) throw new Error('記録に正しくない操作があります');
        raceLog.adopt(game, log, last);
        return game;
    },

    measure: (game) => ({ score: game.score, done: game.phase === 'over', cleared: false, best: game.best, drops: game.n }),

    cpu: {
        step(game, { level, random }) {
            if (game.phase !== 'play' || game.cooldown > 0) return false;
            const fruit = fruitAt(game.seed, game.n);
            let x = clampX(FRUITS[fruit].r + random() * (W - FRUITS[fruit].r * 2), fruit);
            if (level === 'strong' || (level === 'normal' && random() < 0.6)) {
                let best = -Infinity;
                for (let i = 0; i <= 16; i++) {
                    const candidate = clampX(i * W / 16, fruit);
                    const value = rate(game, candidate, fruit) + random() * (level === 'strong' ? 2 : 30);
                    if (value > best) {
                        best = value;
                        x = candidate;
                    }
                }
            }
            if (!applyCommand(game, { type: 'drop', x })) return false;
            while (game.phase === 'play' && !game.still && game.cooldown > 0) step(game);
            return true;
        },
        msPerStep: (level) => ({ easy: 2600, normal: 1900, strong: 1500 }[level] ?? 1900)
    }
};

export default adapter;
