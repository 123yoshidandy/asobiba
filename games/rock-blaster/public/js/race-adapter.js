/**
 * オンライン（同じ岩の出方で得点を競う）のための、solo-race-kit の adapter（DOM に触れない）
 * サーバーのゲームの定義（server/src/game-definition.js）と、画面（online.js）の両方が使う
 *
 * 全員が同じシードと難しさで遊び、得点で並ぶ。命がなくなる・6波を抜けたら、その得点で確定する
 * 記録（race-log.js）の操作は、向き（1文字）と推進・射撃（1文字）。変わったときだけ残る
 * 向きや当たりは exact-math.js で求める（端末とサーバーで同じ値になる）
 * CPU は、近い岩へ向いて撃ち、ぶつかりそうなら離れる
 */

import { FPS, W, H, DIRS, LEVELS, LEVEL_LABELS, SIZES, createGame, applyCommand, step, delta, distance } from './game.js';
import { atan2 } from './exact-math.js';
import { createRaceLog } from './race-log.js';

export const RACE_MINUTES = [1, 2, 3];
const SLACK_FRAMES = 2 * FPS;

export const raceSettingsOptions = [
    { key: 'difficulty', label: '難しさ', options: LEVELS.map(id => ({ value: id, label: LEVEL_LABELS[id] })) },
    { key: 'minutes', label: '時間', options: RACE_MINUTES.map(n => ({ value: n, label: `${n}分` })) }
];

export const formatMeasure = (measure) => `${measure.score}点 ${measure.wave}波`;

// 操作の文字。数字・英小文字・'S' は使わない
const CHARS = 'ABCDEFGHIJKLMNOPQRTUVWXYZ!#$%&()*+,-./:;=?@[]^_{|}~';
const CLASS = `[${[...CHARS].map(c => (/[A-Z]/.test(c) ? c : `\\${c}`)).join('')}]`;
const raceLog = createRaceLog(`${CLASS}{2}`);
const encode = ([frame, dir, power, fire]) => [frame, `${CHARS[dir + 1]}${CHARS[power * 2 + fire]}`];

// ---- CPU（1手は 6 刻み）----

const CPU = {
    easy: { wander: 0.5, dodge: 30, lead: 0 },
    normal: { wander: 0.12, dodge: 45, lead: 0.6 },
    strong: { wander: 0, dodge: 60, lead: 1 }
};
const CPU_TICKS = 6;

function cpuInput(game, { level, random }) {
    const setting = CPU[level] ?? CPU.normal;
    const { ship } = game;
    if (random() < setting.wander) return { dir: Math.floor(random() * DIRS), power: random() < 0.2 ? 2 : 1, fire: random() < 0.7 };
    let near = null;
    let gap = Infinity;
    for (const rock of game.rocks) {
        const d = distance(ship, rock) - SIZES[rock.size].r;
        if (d < gap) {
            gap = d;
            near = rock;
        }
    }
    if (!near) return { dir: -1, power: 0, fire: false };
    const dodge = gap < setting.dodge && !ship.safe;
    const t = dodge ? 0 : distance(ship, near) / 6 * setting.lead;
    let angle = atan2(delta(ship.y, near.y + near.vy * t, H), delta(ship.x, near.x + near.vx * t, W));
    if (dodge) angle += Math.PI;
    const dir = (Math.round(angle / (Math.PI * 2) * DIRS) + DIRS * 2) % DIRS;
    return { dir, power: dodge ? 2 : 1, fire: true };
}

function cpuStep(game, context) {
    if (game.phase !== 'play') return false;
    applyCommand(game, { type: 'input', ...cpuInput(game, context) });
    for (let i = 0; i < CPU_TICKS && game.phase === 'play'; i++) step(game);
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

    create: ({ seed, settings }) => createGame({ seed, level: settings.difficulty }),

    logOf: (game) => raceLog.write(game, game.frame, encode),

    logBoundary: (log, from, to) => raceLog.boundary(log, from, to),

    replay({ seed, settings, log }) {
        const entries = raceLog.read(log);
        const last = entries.length ? entries[entries.length - 1][0] : 0;
        if (last > settings.minutes * 60 * FPS + SLACK_FRAMES) throw new Error('記録が制限時間より長いです');
        const game = createGame({ seed, level: settings.difficulty });
        for (const [frame, op] of entries) {
            while (game.frame < frame) {
                if (game.phase !== 'play') throw new Error('記録の時間が合いません');
                step(game);
            }
            if (op === 'S') continue;
            const dir = CHARS.indexOf(op[0]) - 1;
            const code = CHARS.indexOf(op[1]);
            if (!applyCommand(game, { type: 'input', dir, power: code >> 1, fire: (code & 1) === 1 })) throw new Error('記録に正しくない操作があります');
        }
        raceLog.adopt(game, log, last);
        return game;
    },

    measure: (game) => ({ score: game.score, done: game.phase !== 'play', cleared: game.cleared, wave: Math.max(1, game.wave), lives: game.lives }),

    cpu: { step: cpuStep, msPerStep: () => CPU_TICKS * 1000 / FPS }
};

export default adapter;
