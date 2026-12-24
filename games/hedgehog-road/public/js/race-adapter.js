/**
 * オンライン（同じ道と川で得点を競う）のための、solo-race-kit の adapter（DOM に触れない）
 * サーバーのゲームの定義（server/src/game-definition.js）と、画面（online.js）の両方が使う
 *
 * 全員が同じシード（同じ車と丸太）と難しさで遊び、得点で並ぶ。命がなくなるか全部を渡りきったら、その得点で確定する
 * 記録（race-log.js）の操作は、進む向き（U・R・D・L）。進行は整数だけなので、端末とサーバーで同じ結果になる
 * CPU は、少し先まで試して、当たらずに前へ進める動きを選ぶ
 */

import { FPS, LEVELS, LEVEL_LABELS, createGame, applyCommand, step } from './game.js';
import { createRaceLog } from './race-log.js';

export const RACE_MINUTES = [3, 5];

export const raceSettingsOptions = [
    { key: 'difficulty', label: '難しさ', options: LEVELS.map(id => ({ value: id, label: LEVEL_LABELS[id] })) },
    { key: 'minutes', label: '時間', options: RACE_MINUTES.map(n => ({ value: n, label: `${n}分` })) }
];

export const formatMeasure = (measure) => `${measure.score}点 ${measure.stage}本目`;

const OPS = 'URDL';
const raceLog = createRaceLog('[URDL]');
const encode = ({ frame, dir }) => [frame, OPS[dir]];

// ---- CPU（1手は 10 刻み）----

// depth：先読みする手数 / wander：気まぐれに動く割合
const CPU = {
    easy: { depth: 1, wander: 0.2 },
    normal: { depth: 3, wander: 0.05 },
    strong: { depth: 6, wander: 0 }
};
const CPU_TICKS = 10;
const MOVES = [0, -1, 3, 1, 2];     // -1 は待つ
const NODES = 150;                  // 読みの打ち切り（節の数）

const copy = (game) => ({ ...game, player: { ...game.player }, log: [] });

function advance(game, dir) {
    if (dir >= 0) applyCommand(game, { type: 'move', dir });
    for (let i = 0; i < CPU_TICKS && game.phase === 'play'; i++) step(game);
}

// depth 手の間、命を減らさずにいられる動きを、前へ進むものから試す
function search(game, depth, budget) {
    for (const dir of MOVES) {
        if (--budget.left < 0) return null;
        const next = copy(game);
        advance(next, dir);
        if (next.lives < game.lives) continue;
        if (depth <= 1 || next.phase !== 'play' || next.stage !== game.stage || search(next, depth - 1, budget) !== null) return dir;
    }
    return null;
}

function cpuStep(game, { level, random }) {
    if (game.phase !== 'play') return false;
    const setting = CPU[level] ?? CPU.normal;
    let dir = -1;
    if (game.ready === 0) {
        if (random() < setting.wander) dir = MOVES[Math.floor(random() * MOVES.length)];
        else dir = search(game, setting.depth, { left: NODES }) ?? 0;
    }
    advance(game, dir);
    return true;
}

// ---- adapter ----

const adapter = {
    order: 'score',
    diffLog: true,
    maxLogChars: 48000,

    settings: {
        defaults: () => ({ difficulty: 'normal', minutes: 3 }),
        validate(next) {
            if (!LEVELS.includes(next.difficulty)) throw new Error('難しさの指定が正しくありません');
            const minutes = Number(next.minutes);
            if (!RACE_MINUTES.includes(minutes)) throw new Error(`時間は ${RACE_MINUTES.join('・')} 分から選んでください`);
            return { difficulty: next.difficulty, minutes };
        }
    },

    timeLimitMs: (settings) => settings.minutes * 60000,

    create: ({ seed, settings }) => createGame(seed, settings.difficulty),

    logOf: (game) => raceLog.write(game, game.frame, encode),

    logBoundary: (log, from, to) => raceLog.boundary(log, from, to),

    replay({ seed, settings, log }) {
        const entries = raceLog.read(log);
        const last = entries.length ? entries[entries.length - 1][0] : 0;
        if (last > settings.minutes * 60 * FPS + 2 * FPS) throw new Error('記録が制限時間より長いです');
        const game = adapter.create({ seed, settings });
        for (const [frame, op] of entries) {
            while (game.frame < frame) {
                if (game.phase !== 'play') throw new Error('記録の時間が合いません');
                step(game);
            }
            if (op === 'S') continue;
            if (!applyCommand(game, { type: 'move', dir: OPS.indexOf(op) })) throw new Error('記録の操作が正しくありません');
        }
        raceLog.adopt(game, log, last);
        return game;
    },

    measure: (game) => ({ score: game.score, stage: game.stage, lives: game.lives, done: game.phase !== 'play', cleared: game.phase === 'clear' }),

    cpu: { step: cpuStep, msPerStep: () => (CPU_TICKS / FPS) * 1000 }
};

export default adapter;
