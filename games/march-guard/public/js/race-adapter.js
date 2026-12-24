/**
 * オンライン（同じ隊列を撃って得点を競う）のための、solo-race-kit の adapter（DOM に触れない）
 * サーバーのゲームの定義（server/src/game-definition.js）と、画面（online.js）の両方が使う
 *
 * 全員が同じシードと難しさで始め、得点で並ぶ。負けるか全部の隊列を倒したら、その得点で確定する
 * 記録（race-log.js）の操作は、撃つかどうか（F・N）と砲台を向かわせる位置（36 進の2けた）
 * CPU は、低い敵の歩く先をねらって撃ち、落ちてくる弾をよける（弱いほど、ねらいを外し、よけそこねる）
 */

import { FPS, W, CANNON_Y, CANNON_HALF, RULES, LEVELS, LEVEL_LABELS, paceOf, createGame, applyCommand, step } from './game.js';
import { createRaceLog } from './race-log.js';

export const RACE_MINUTES = [3, 4];

export const raceSettingsOptions = [
    { key: 'difficulty', label: '難しさ', options: LEVELS.map(id => ({ value: id, label: LEVEL_LABELS[id] })) },
    { key: 'minutes', label: '時間', options: RACE_MINUTES.map(n => ({ value: n, label: `${n}分` })) }
];

export const formatMeasure = (measure) => `${measure.score}点 第${measure.wave}隊`;

const raceLog = createRaceLog('[FN][0-9a-z]{2}');
const encode = ([frame, x, fire]) => [frame, `${fire ? 'F' : 'N'}${x.toString(36).padStart(2, '0')}`];

// ---- CPU（1手は 8 刻み）----

// wander：ねらいを外す割合 / dodge：弾に気づく割合 / lead：敵の歩く先をねらうか
const CPU = {
    easy: { wander: 0.45, dodge: 0.2, lead: false },
    normal: { wander: 0.2, dodge: 0.55, lead: true },
    strong: { wander: 0.03, dodge: 0.95, lead: true }
};
const CPU_TICKS = 8;

// 砲台を x へ向かわせたら、落ちている弾に当たるか
function hit(game, x) {
    const speed = RULES[game.level].bombSpeed;
    return game.bombs.some(o => [-9, 0, 9].some((dy) => {
        const t = (CANNON_Y + dy - o.y) / speed;
        if (t < 0 || t > 90) return false;
        const at = game.x + Math.max(-6 * t, Math.min(6 * t, x - game.x));
        return Math.abs(o.x - at) < CANNON_HALF + 2;
    }));
}

const inside = (x) => Math.max(16, Math.min(W - 16, Math.round(x)));

function aim(game, setting, random) {
    let goal = game.x;
    let low = Infinity;
    for (const e of game.enemies) {
        const flight = (CANNON_Y - e.y) / 9 + Math.abs(e.x - game.x) / 6;
        const x = inside(setting.lead ? e.x + game.dir * 8 * Math.floor(flight / paceOf(game)) : e.x);
        const cost = Math.abs(x - game.x) - e.y * 4;
        if (cost < low) {
            low = cost;
            goal = x;
        }
    }
    if (random() < setting.wander) goal = inside(random() * W);
    if (random() < setting.dodge && hit(game, goal)) {
        for (let d = 8; d <= W; d += 8) {
            const safe = [goal - d, goal + d].find(x => x >= 16 && x <= W - 16 && !hit(game, x));
            if (safe !== undefined) return safe;
        }
    }
    return inside(goal);
}

function cpuStep(game, { level, random }) {
    if (game.phase !== 'play') return false;
    applyCommand(game, { type: 'input', x: aim(game, CPU[level] ?? CPU.normal, random), fire: true });
    for (let i = 0; i < CPU_TICKS && game.phase === 'play'; i++) step(game);
    return true;
}

// ---- adapter ----

const adapter = {
    order: 'score',
    diffLog: true,
    maxLogChars: 48000,

    settings: {
        defaults: () => ({ difficulty: 'normal', minutes: 4 }),
        validate(next) {
            if (!LEVELS.includes(next.difficulty)) throw new Error('難しさの指定が正しくありません');
            const minutes = Number(next.minutes);
            if (!RACE_MINUTES.includes(minutes)) throw new Error(`時間は ${RACE_MINUTES.join('・')} 分から選んでください`);
            return { difficulty: next.difficulty, minutes };
        }
    },

    timeLimitMs: (settings) => settings.minutes * 60000,

    create: ({ seed, settings }) => createGame({ level: settings.difficulty, seed }),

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
            const command = { type: 'input', x: parseInt(op.slice(1), 36), fire: op[0] === 'F' };
            if (!applyCommand(game, command)) throw new Error('記録の操作が正しくありません');
        }
        raceLog.adopt(game, log, last);
        return game;
    },

    measure: (game) => ({ score: game.score, wave: game.wave, lives: game.lives, done: game.phase !== 'play', cleared: game.cleared }),

    cpu: { step: cpuStep, msPerStep: () => (CPU_TICKS / FPS) * 1000 }
};

export default adapter;
