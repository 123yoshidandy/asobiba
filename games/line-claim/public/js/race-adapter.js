/**
 * オンライン（同じ敵の出かたで得点を競う）のための、solo-race-kit の adapter（DOM に触れない）
 * サーバーのゲームの定義（server/src/game-definition.js）と、画面（online.js）の両方が使う
 *
 * 全員が同じシード（同じ敵の位置と向き）と難しさで遊び、得点で並ぶ。残りがなくなるか全部の面を取るか、時間が切れたら確定する
 * 記録（race-log.js）の操作は向き（A〜E が 止まる・上・右・下・左）。進行は四則と平方根だけなので、端末とサーバーで同じ結果になる
 * CPU は bot.js で切り取り方を選んで打つ（強さで調べる数が違う）
 */

import { FPS, LEVELS, LEVEL_LABELS, H, createGame, applyCommand, step, percentOf } from './game.js';
import { choosePlan } from './bot.js';
import { createRaceLog } from './race-log.js';

export const RACE_MINUTES = [3, 5];

export const raceSettingsOptions = [
    { key: 'difficulty', label: '難しさ', options: LEVELS.map(id => ({ value: id, label: LEVEL_LABELS[id] })) },
    { key: 'minutes', label: '時間', options: RACE_MINUTES.map(n => ({ value: n, label: `${n}分` })) }
];

export const formatMeasure = (measure) => `${measure.score}点 ${measure.stage}面`;

const OPS = 'ABCDE';
const raceLog = createRaceLog('[A-E]');
const encode = ([frame, dir]) => [frame, OPS[dir]];

// ---- CPU（1手は 30 刻み）----

// tries：調べる切り取り方の数 / rest：次の切り取りまで休む刻み
const CPU = {
    easy: { tries: 1, rest: 200 },
    normal: { tries: 4, rest: 60 },
    strong: { tries: 14, rest: 0 }
};
const CPU_TICKS = 30;
const LEG_LIMIT = H * 12;   // 1辺にかける刻みの上限

// 選んだ切り取り方（[向き, マス数] の列）を、1刻みずつ打つ
function drive(game, ai, setting, random) {
    if (!ai.plan && !game.waiting && --ai.rest < 0) {
        const plan = choosePlan(game, setting.tries, Math.floor(random() * 1000));
        Object.assign(ai, { plan, leg: 0, moved: 0, ticks: 0, drawn: false, lives: game.lives, stage: game.stage });
        if (!plan) ai.rest = 20;
    }
    if (ai.plan) applyCommand(game, { type: 'turn', dir: ai.plan[ai.leg][0] });
    const { x, y } = game.player;
    step(game);
    if (!ai.plan) return;
    ai.drawn ||= game.drawing;
    if (game.player.x !== x || game.player.y !== y) ai.moved++;
    const blocked = !game.dir && !game.moveWait;
    if (ai.moved >= ai.plan[ai.leg][1] || blocked || ++ai.ticks > LEG_LIMIT) {
        ai.leg++;
        ai.moved = 0;
        ai.ticks = 0;
    }
    if (game.lives < ai.lives || game.stage !== ai.stage || game.waiting || (ai.drawn && !game.drawing) || ai.leg >= ai.plan.length) {
        ai.plan = null;
        ai.rest = setting.rest;
    }
}

function cpuStep(game, { level, random }) {
    if (game.phase !== 'play') return false;
    const setting = CPU[level] ?? CPU.normal;
    game.ai ??= { plan: null, rest: 0 };
    for (let i = 0; i < CPU_TICKS && game.phase === 'play'; i++) drive(game, game.ai, setting, random);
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
            if (!applyCommand(game, { type: 'turn', dir: OPS.indexOf(op) })) throw new Error('記録の操作が正しくありません');
        }
        raceLog.adopt(game, log, last);
        return game;
    },

    measure: (game) => ({ score: game.score, stage: game.stage, percent: percentOf(game), done: game.phase !== 'play', cleared: game.phase === 'won' }),

    cpu: { step: cpuStep, msPerStep: () => (CPU_TICKS / FPS) * 1000 }
};

export default adapter;
