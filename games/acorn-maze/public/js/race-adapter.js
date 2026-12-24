/**
 * オンライン（同じ迷路で得点を競う）のための、solo-race-kit の adapter（DOM に触れない）
 * サーバーのゲームの定義（server/src/game-definition.js）と、画面（online.js）の両方が使う
 *
 * 全員が同じシード（同じ迷路）と難しさで遊び、得点で並ぶ。りすがいなくなるか全部の面を抜けたら、その得点で確定する
 * 記録（race-log.js）の操作は、曲がる向き（U・R・D・L）。進行は整数だけなので、端末とサーバーで同じ結果になる
 * CPU は、追っ手の近くを避けて、いちばん近いどんぐりへ向かう
 */

import { FPS, LEVELS, LEVEL_LABELS, createGame, applyCommand, step } from './game.js';
import { COLS, DIRS, isOpen, distances } from './maze.js';
import { createRaceLog } from './race-log.js';

export const RACE_MINUTES = [3, 5];

export const raceSettingsOptions = [
    { key: 'difficulty', label: '難しさ', options: LEVELS.map(id => ({ value: id, label: LEVEL_LABELS[id] })) },
    { key: 'minutes', label: '時間', options: RACE_MINUTES.map(n => ({ value: n, label: `${n}分` })) }
];

export const formatMeasure = (measure) => `${measure.score}点 ${measure.stage}面`;

const OPS = 'URDL';
const raceLog = createRaceLog('[URDL]');
const encode = ({ frame, dir }) => [frame, OPS[dir]];

// ---- CPU（1手は 8 刻み）----

// wander：気まぐれに曲がる割合 / fear：追っ手を避ける道のり
const CPU = {
    easy: { wander: 0.35, fear: 1 },
    normal: { wander: 0.22, fear: 2 },
    strong: { wander: 0, fear: 2 }
};
const CPU_TICKS = 8;

function chooseDir(game, setting, random) {
    const p = game.player;
    const open = [0, 1, 2, 3].filter(d => isOpen(game.grid, p.x + DIRS[d][0], p.y + DIRS[d][1]));
    if (!open.length) return -1;
    if (random() < setting.wander) return open[Math.floor(random() * open.length)];
    const threats = game.chasers.filter(c => c.wait === 0 && c.sleep === 0).map(c => distances(game.grid, c.x, c.y));
    const nearest = (at) => threats.reduce((low, dist) => Math.min(low, dist[at] < 0 ? Infinity : dist[at]), Infinity);
    // 追っ手の近くを通らずに、どんぐりまで行ける最初の向きを幅優先で探す（なければ、近さの条件をゆるめる）
    const start = p.y * COLS + p.x;
    for (let fear = setting.fear; fear > 0; fear--) {
        const seen = new Set([start]);
        const queue = [[start, -1]];
        for (let i = 0; i < queue.length; i++) {
            const [at, first] = queue[i];
            if (at !== start && game.food[at]) return first;
            const x = at % COLS;
            const y = (at - x) / COLS;
            for (let d = 0; d < 4; d++) {
                const to = (y + DIRS[d][1]) * COLS + x + DIRS[d][0];
                if (!isOpen(game.grid, x + DIRS[d][0], y + DIRS[d][1]) || seen.has(to) || nearest(to) <= fear) continue;
                seen.add(to);
                queue.push([to, first < 0 ? d : first]);
            }
        }
    }
    // 行ける道がなければ、追っ手からいちばん遠い向きへ
    const away = (d) => nearest((p.y + DIRS[d][1]) * COLS + p.x + DIRS[d][0]);
    return open.reduce((best, d) => (away(d) > away(best) ? d : best), open[0]);
}

function cpuStep(game, { level, random }) {
    if (game.phase !== 'play') return false;
    const dir = chooseDir(game, CPU[level] ?? CPU.normal, random);
    if (dir >= 0) applyCommand(game, { type: 'turn', dir });
    for (let i = 0; i < CPU_TICKS && game.phase === 'play'; i++) step(game);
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
            if (!applyCommand(game, { type: 'turn', dir: OPS.indexOf(op) })) throw new Error('記録の操作が正しくありません');
        }
        raceLog.adopt(game, log, last);
        return game;
    },

    measure: (game) => ({ score: game.score, stage: game.stage, lives: game.lives, done: game.phase !== 'play', cleared: game.phase === 'clear' }),

    cpu: { step: cpuStep, msPerStep: () => (CPU_TICKS / FPS) * 1000 }
};

export default adapter;
