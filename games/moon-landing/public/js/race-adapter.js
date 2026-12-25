/**
 * オンライン（同じ面と風で、燃料を多く残して降りる）のための、solo-race-kit の adapter（DOM に触れない）
 * サーバーのゲームの定義（server/src/game-definition.js）と、画面（online.js）の両方が使う
 */
// 記録（race-log.js）の操作は、押しているボタン（I と 0〜7）

import { FPS, STAGES, LEVELS, LEVEL_LABELS, RULES, createGame, applyCommand, step, padY, fuelPercent } from './game.js';
import { createRaceLog } from './race-log.js';

export const raceSettingsOptions = [
    { key: 'difficulty', label: '難しさ', options: LEVELS.map(id => ({ value: id, label: LEVEL_LABELS[id] })) },
    { key: 'stage', label: '面', options: STAGES.map((stage, i) => ({ value: i, label: `${i + 1} ${stage.name}` })) }
];
export const formatMeasure = (measure) => (measure.cleared ? `着陸・燃料${measure.score}%` : measure.done ? '墜落' : `飛行中・燃料${measure.fuel}%`);

const raceLog = createRaceLog('I[0-7]');
const encode = ([frame, bits]) => [frame, `I${bits}`];
const TIME_LIMIT_MS = 150000;

// ---- CPU ----

// frames：1手の刻み / miss：操作が遅れる割合 / down：降りる速さの目安
const CPU = {
    easy: { frames: 12, miss: 0.3, down: 0.9 },
    normal: { frames: 8, miss: 0.1, down: 0.75 },
    strong: { frames: 5, miss: 0, down: 0.65 }
};

// 台の上まで横へ寄せてから、速さを抑えて降りる
function pilot(game, setting) {
    const rule = RULES[game.level];
    const [left, right] = STAGES[game.stage].pad;
    const dx = (left + right) / 2 - game.x;
    const height = padY(game.stage) - game.y;
    const over = Math.abs(dx) < (right - left) / 4;
    const wantVx = Math.max(-30, Math.min(30, dx * 0.4));
    const tilt = Math.max(-0.35, Math.min(0.35, (wantVx - game.vx) * 0.03));
    const angle = height < 30 ? 0 : tilt;
    // 台の外では高さを保ち、台の上では高さに合わせた速さで降りる
    const wantVy = !over && height < 90 ? -10 : Math.max(rule.down * setting.down, Math.min(45, height * 0.25));
    let bits = 0;
    if (game.a < angle - 0.04) bits |= 2;
    else if (game.a > angle + 0.04) bits |= 1;
    if (game.vy > wantVy || (Math.abs(wantVx - game.vx) > 6 && game.vy > wantVy - 8)) bits |= 4;
    return bits;
}

function cpuStep(game, { level, random }) {
    if (game.phase !== 'play') return false;
    const setting = CPU[level] ?? CPU.normal;
    // 最初の1手は、噴射して始める
    if (!game.started) applyCommand(game, { type: 'input', bits: 4 });
    else if (random() >= setting.miss) applyCommand(game, { type: 'input', bits: pilot(game, setting) });
    for (let i = 0; i < setting.frames && game.phase === 'play'; i++) step(game);
    return true;
}

// ---- adapter ----

const adapter = {
    order: 'score',
    diffLog: true,
    maxLogChars: 16000,

    settings: {
        defaults: () => ({ difficulty: 'normal', stage: 0 }),
        validate(next) {
            const stage = Number(next.stage ?? 0);
            if (!LEVELS.includes(next.difficulty)) throw new Error('難しさの指定が正しくありません');
            if (!Number.isInteger(stage) || !STAGES[stage]) throw new Error('面の指定が正しくありません');
            return { difficulty: next.difficulty, stage };
        }
    },

    timeLimitMs: () => TIME_LIMIT_MS,

    create: ({ seed, settings }) => createGame({ level: settings.difficulty, stage: settings.stage, seed }),

    logOf: (game) => raceLog.write(game, game.frame, encode),

    logBoundary: (log, from, to) => raceLog.boundary(log, from, to),

    replay({ seed, settings, log }) {
        const entries = raceLog.read(log);
        const last = entries.length ? entries[entries.length - 1][0] : 0;
        if (last > TIME_LIMIT_MS / 1000 * FPS) throw new Error('記録が制限時間より長いです');
        const game = adapter.create({ seed, settings });
        for (const [frame, op] of entries) {
            while (game.frame < frame) {
                if (game.phase !== 'play' || !game.started) throw new Error('記録の時間が合いません');
                step(game);
            }
            if (op === 'S') continue;
            if (!applyCommand(game, { type: 'input', bits: Number(op[1]) })) throw new Error('記録の操作が正しくありません');
        }
        raceLog.adopt(game, log, last);
        return game;
    },

    // 点は、着陸できたときに残した燃料（墜落と飛行中は0）
    measure: (game) => ({ score: game.landed ? fuelPercent(game) : 0, fuel: fuelPercent(game), done: game.phase !== 'play', cleared: game.landed }),

    cpu: { step: cpuStep, msPerStep: (level) => ((CPU[level] ?? CPU.normal).frames / FPS) * 1000 }
};

export default adapter;
