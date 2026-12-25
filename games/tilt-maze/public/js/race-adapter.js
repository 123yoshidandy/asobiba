/**
 * オンライン（同じ5面で得点を競う）のための、solo-race-kit の adapter（DOM に触れない）
 * サーバーのゲームの定義（server/src/game-definition.js）と、画面（online.js）の両方が使う
 *
 * 盤は難しさで決まる5面（乱数はないので seedless）。全員が同じ面を転がし、得点で並ぶ。5面をゴールするか時間が切れたら確定する
 * 記録（race-log.js）の操作は傾き2文字（横・縦。A〜Q が -8〜8）。進行は四則と平方根だけなので、端末とサーバーで同じ結果になる
 * CPU は bot.js の打ち手（強さでぶれと速さが違う）
 */

import { FPS, LEVELS, LEVEL_LABELS, TILT_MAX, createGame, applyCommand, step } from './game.js';
import { createBot } from './bot.js';
import { createRaceLog } from './race-log.js';

export const RACE_MINUTES = [3, 5];

export const raceSettingsOptions = [
    { key: 'difficulty', label: '難しさ', options: LEVELS.map(id => ({ value: id, label: LEVEL_LABELS[id] })) },
    { key: 'minutes', label: '時間', options: RACE_MINUTES.map(n => ({ value: n, label: `${n}分` })) }
];

export const formatMeasure = (measure) => `${measure.score}点 ${measure.stage}面`;

const raceLog = createRaceLog('[A-Q][A-Q]');
const letter = (v) => String.fromCharCode(65 + TILT_MAX + v);
const tiltOf = (c) => c.charCodeAt(0) - 65 - TILT_MAX;
const encode = ([frame, x, y]) => [frame, letter(x) + letter(y)];

// ---- CPU（1手は 30 刻み）----

const CPU = {
    easy: { react: 10, noise: 4, speed: 1.4, lag: 8 },
    normal: { react: 8, noise: 2.5, speed: 1.9, lag: 4 },
    strong: { react: 6, noise: 1.2, speed: 2.4, lag: 0 }
};
const CPU_TICKS = 30;

function cpuStep(game, { level, random }) {
    if (game.phase !== 'play') return false;
    game.bot ??= createBot({ seed: Math.floor(random() * 1e9) + 1, ...(CPU[level] ?? CPU.normal) });
    for (let i = 0; i < CPU_TICKS && game.phase === 'play'; i++) {
        const command = game.bot(game);
        if (command) applyCommand(game, command);
        step(game);
    }
    return true;
}

// ---- adapter ----

const adapter = {
    order: 'score',
    seedless: true,
    diffLog: true,
    maxLogChars: 64000,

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

    // 盤は難しさだけで決まるので、シードは使わない
    create: ({ settings }) => createGame({ level: settings.difficulty }),

    logOf: (game) => raceLog.write(game, game.frame, encode),

    logBoundary: (log, from, to) => raceLog.boundary(log, from, to),

    replay({ settings, log }) {
        const entries = raceLog.read(log);
        const last = entries.length ? entries[entries.length - 1][0] : 0;
        if (last > settings.minutes * 60 * FPS + 2 * FPS) throw new Error('記録が制限時間より長いです');
        const game = adapter.create({ settings });
        for (const [frame, op] of entries) {
            while (game.frame < frame) {
                if (game.phase !== 'play') throw new Error('記録の時間が合いません');
                step(game);
            }
            if (op === 'S') continue;
            if (!applyCommand(game, { type: 'tilt', x: tiltOf(op[0]), y: tiltOf(op[1]) })) throw new Error('記録の操作が正しくありません');
        }
        raceLog.adopt(game, log, last);
        return game;
    },

    measure: (game) => ({ score: game.score, stage: game.phase === 'over' ? game.stage + 1 : game.stage, done: game.phase !== 'play', cleared: game.phase === 'over' }),

    cpu: { step: cpuStep, msPerStep: () => (CPU_TICKS / FPS) * 1000 }
};

export default adapter;
