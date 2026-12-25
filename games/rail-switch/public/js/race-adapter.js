/**
 * オンライン（同じ面・同じ電車の順番で得点を競う）のための、solo-race-kit の adapter（DOM に触れない）
 * サーバーのゲームの定義（server/src/game-definition.js）と、画面（online.js）の両方が使う
 *
 * 全員が同じシード（同じ電車の順番）・面・難しさで切り替え、得点で並ぶ。電車が全部着くか残りがなくなったら確定する
 * 記録（race-log.js）の操作は、切り替えた分かれ目の番号（A から）。進行は四則と平方根だけなので、端末とサーバーで同じ結果になる
 * CPU は行き先へ向けて切り替える（弱いほど遅く、見落とす）
 */

import { FPS, LEVELS, LEVEL_LABELS, STAGES, createGame, applyCommand, step, track, speedOf } from './game.js';
import { createRaceLog } from './race-log.js';

export const RACE_MINUTES = 3;   // どの面も 3 分より前に終わる

export const raceSettingsOptions = [
    { key: 'difficulty', label: '難しさ', options: LEVELS.map(id => ({ value: id, label: LEVEL_LABELS[id] })) },
    { key: 'stage', label: '面', options: STAGES.map((stage, i) => ({ value: i, label: `${i + 1}面 ${stage.name}` })) }
];

export const formatMeasure = (measure) => `${measure.score}点 残り${measure.lives}`;

const raceLog = createRaceLog('[A-J]');
const encode = (map) => ([frame, , node]) => [frame, String.fromCharCode(65 + map.switches.indexOf(node))];

// ---- CPU（1手は 15 刻み）----

// delay：向きを変えるまでの秒（短い・長い） / miss：見落として遅れる割合
const CPU = {
    easy: { delay: [1.5, 4], miss: 0.3 },
    normal: { delay: [0.8, 2.4], miss: 0.12 },
    strong: { delay: [0, 0.4], miss: 0.01 }
};
const CPU_TICKS = 15;

// この分かれ目を次に通る電車の向き
function wanted(game, map, node, speed) {
    let want = null;
    let soonest = Infinity;
    for (const train of [...game.trains, ...game.queue.slice(0, 2)]) {
        const pass = map.routes[train.plan].passes.find(p => p.node === node);
        if (!pass) continue;
        const eta = train.spawn === undefined ? (pass.at - train.travel + 1) / speed : (train.spawn - game.frame) / FPS + pass.at / speed;
        if (eta >= 0 && eta < soonest) {
            soonest = eta;
            want = pass.dir;
        }
    }
    return want;
}

function cpuStep(game, { level, random }) {
    if (game.phase !== 'play') return false;
    const { delay, miss } = CPU[level] ?? CPU.normal;
    const map = track(game.stage);
    const speed = speedOf(game);
    const waiting = (game.ai ??= {});
    for (let i = 0; i < CPU_TICKS && game.phase === 'play'; i++) {
        for (const node of map.switches) {
            const want = wanted(game, map, node, speed);
            if (want === null || want === game.switches[node]) {
                delete waiting[node];
                continue;
            }
            if (waiting[node]?.want !== want) {
                const wait = delay[0] + random() * (delay[1] - delay[0]) + (random() < miss ? 2.5 : 0);
                waiting[node] = { want, at: game.frame + Math.round(wait * FPS) };
            }
            if (game.frame >= waiting[node].at) {
                applyCommand(game, { type: 'switch', node });
                delete waiting[node];
            }
        }
        step(game);
    }
    return true;
}

// ---- adapter ----

const adapter = {
    order: 'score',
    diffLog: true,
    maxLogChars: 16000,

    settings: {
        defaults: () => ({ difficulty: 'normal', stage: 2 }),
        validate(next) {
            if (!LEVELS.includes(next.difficulty)) throw new Error('難しさの指定が正しくありません');
            const stage = Number(next.stage);
            if (!Number.isInteger(stage) || !STAGES[stage]) throw new Error('面の指定が正しくありません');
            return { difficulty: next.difficulty, stage };
        }
    },

    timeLimitMs: () => RACE_MINUTES * 60000,

    create: ({ seed, settings }) => createGame({ level: settings.difficulty, stage: settings.stage, seed }),

    logOf: (game) => raceLog.write(game, game.frame, encode(track(game.stage))),

    logBoundary: (log, from, to) => raceLog.boundary(log, from, to),

    replay({ seed, settings, log }) {
        const entries = raceLog.read(log);
        const last = entries.length ? entries[entries.length - 1][0] : 0;
        if (last > RACE_MINUTES * 60 * FPS + 2 * FPS) throw new Error('記録が制限時間より長いです');
        const game = adapter.create({ seed, settings });
        for (const [frame, op] of entries) {
            while (game.frame < frame) {
                if (game.phase !== 'play') throw new Error('記録の時間が合いません');
                step(game);
            }
            if (op === 'S') continue;
            if (!applyCommand(game, { type: 'switch', node: track(game.stage).switches[op.charCodeAt(0) - 65] })) throw new Error('記録の操作が正しくありません');
        }
        raceLog.adopt(game, log, last);
        return game;
    },

    // 点は、着いた電車の点と、終わったときの残りの分
    measure: (game) => ({ score: game.score, correct: game.correct, lives: game.lives, done: game.phase !== 'play', cleared: game.phase === 'over' && game.lives > 0 }),

    cpu: { step: cpuStep, msPerStep: () => (CPU_TICKS / FPS) * 1000 }
};

export default adapter;
