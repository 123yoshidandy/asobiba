/**
 * オンライン（同じ敵の並びで得点を競う）のための、solo-race-kit の adapter（DOM に触れない）
 * サーバーのゲームの定義（server/src/game-definition.js）と、画面（online.js）の両方が使う
 *
 * 全員が同じシードと難しさで遊び、得点で並ぶ。機体がなくなる・全面を抜けたら、その得点で確定する
 * 記録（race-log.js）の操作は、横と縦の動き（整数の px）を1文字ずつ。1刻みの動きは MOVE_RANGE まで
 * 敵の弾の向きは exact-math.js で求める（端末とサーバーで同じ値になる）
 * CPU は、近づく弾をよけながら敵の下へ寄る
 */

import { FPS, W, H, LEVELS, LEVEL_LABELS, ENEMIES, createGame, applyCommand, step } from './game.js';
import { createRaceLog } from './race-log.js';

export const RACE_MINUTES = [1, 2, 3];
const SLACK_FRAMES = 2 * FPS;

export const raceSettingsOptions = [
    { key: 'difficulty', label: '難しさ', options: LEVELS.map(id => ({ value: id, label: LEVEL_LABELS[id] })) },
    { key: 'minutes', label: '時間', options: RACE_MINUTES.map(n => ({ value: n, label: `${n}分` })) }
];

export const formatMeasure = (measure) => `${measure.score}点 ${measure.stage}面`;

// 動きの文字（-25〜25）。数字・英小文字・'S' は使わない
const CHARS = 'ABCDEFGHIJKLMNOPQRTUVWXYZ!#$%&()*+,-./:;=?@[]^_{|}~';
export const MOVE_RANGE = 25;
const CLASS = `[${[...CHARS].map(c => (/[A-Z]/.test(c) ? c : `\\${c}`)).join('')}]`;
const raceLog = createRaceLog(`${CLASS}{2}`);
const encode = ([frame, dx, dy]) => [frame, `${CHARS[dx + MOVE_RANGE]}${CHARS[dy + MOVE_RANGE]}`];

// 指の動いた分を、記録できる整数の1回分にする
export const moveStep = (value) => Math.max(-MOVE_RANGE, Math.min(MOVE_RANGE, Math.round(value))) || 0;

// ---- CPU（1手は 6 刻み）----

const CPU = {
    easy: { horizon: 10, wander: 0.55 },
    normal: { horizon: 20, wander: 0.12 },
    strong: { horizon: 36, wander: 0 }
};
const DIRS = [-2, 0, 2].flatMap(dx => [-2, 0, 2].map(dy => [dx, dy]));
const CPU_TICKS = 6;

// その速さで動き続けたときの危なさ（早く当たるほど大きい）
function danger(game, dx, dy, horizon) {
    const p = game.player;
    let value = 0;
    const threats = [...game.bullets, ...game.enemies.map(e => ({ x: e.x, y: e.y, vx: e.vx, vy: e.vy || 1.8, r: ENEMIES[e.kind].r }))];
    if (game.boss) threats.push({ x: game.boss.x, y: game.boss.y, vx: 0, vy: 0, r: 45 });
    for (const o of threats) {
        if (Math.abs(o.x - p.x) > 140 || Math.abs(o.y - p.y) > 160) continue;
        for (let t = 2; t <= horizon; t += 2) {
            const x = Math.max(10, Math.min(W - 10, p.x + dx * t));
            const y = Math.max(30, Math.min(H - 14, p.y + dy * t));
            const rx = o.x + o.vx * t - x;
            const ry = o.y + o.vy * t - y;
            const reach = o.r + 9;
            if (rx * rx + ry * ry < reach * reach) {
                value += 1000 / t;
                break;
            }
        }
    }
    return value;
}

function cpuStep(game, { level, random }) {
    if (game.phase !== 'play') return false;
    const setting = CPU[level] ?? CPU.normal;
    const p = game.player;
    const target = game.drops[0] ?? game.boss ?? game.enemies.reduce((low, e) => (!low || e.y > low.y ? e : low), null);
    const goalX = target ? target.x : W / 2;
    const goalY = game.drops[0] ? game.drops[0].y : H - 90;
    let move = DIRS[Math.floor(random() * DIRS.length)];
    if (random() >= setting.wander) {
        let best = Infinity;
        for (const [dx, dy] of DIRS) {
            const value = danger(game, dx, dy, setting.horizon)
                + Math.abs(p.x + dx * CPU_TICKS - goalX) * 0.1 + Math.abs(p.y + dy * CPU_TICKS - goalY) * 0.05;
            if (value < best) {
                best = value;
                move = [dx, dy];
            }
        }
    }
    for (let i = 0; i < CPU_TICKS && game.phase === 'play'; i++) {
        applyCommand(game, { type: 'move', dx: move[0], dy: move[1] });
        step(game);
    }
    return true;
}

// ---- adapter ----

const adapter = {
    order: 'score',
    diffLog: true,
    maxLogChars: 48000,

    settings: {
        defaults: () => ({ difficulty: 'normal', minutes: 2 }),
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
        if (last > settings.minutes * 60 * FPS + SLACK_FRAMES) throw new Error('記録が制限時間より長いです');
        const game = createGame(seed, settings.difficulty);
        for (const [frame, op] of entries) {
            while (game.frame < frame) {
                if (game.phase !== 'play') throw new Error('記録の時間が合いません');
                step(game);
            }
            if (op === 'S') continue;
            const [dx, dy] = [...op].map(c => CHARS.indexOf(c) - MOVE_RANGE);
            if (!applyCommand(game, { type: 'move', dx, dy })) throw new Error('記録に正しくない操作があります');
        }
        raceLog.adopt(game, log, last);
        return game;
    },

    measure: (game) => ({ score: game.score, done: game.phase !== 'play', cleared: game.phase === 'clear', stage: game.stage, lives: game.player.lives }),

    cpu: { step: cpuStep, msPerStep: () => CPU_TICKS * 1000 / FPS }
};

export default adapter;
