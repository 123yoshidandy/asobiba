/**
 * オンライン（同じ風で距離と輪の得点を競う）のための、solo-race-kit の adapter（DOM に触れない）
 * サーバーのゲームの定義（server/src/game-definition.js）と、画面（online.js）の両方が使う
 */
// 記録（race-log.js）の操作は、飛ばす（T 強さ_角度;）と、上げ下げ（I と 0〜3）

import { FPS, LEVELS, LEVEL_LABELS, FOLDS, RULES, createGame, applyCommand, step, scoreOf, ringAt } from './game.js';
import { createRaceLog } from './race-log.js';

export const raceSettingsOptions = [
    { key: 'difficulty', label: '難しさ', options: LEVELS.map(id => ({ value: id, label: LEVEL_LABELS[id] })) },
    { key: 'fold', label: '折り方', options: Object.entries(FOLDS).map(([value, fold]) => ({ value, label: fold.name })) }
];
export const formatMeasure = (measure) => `${measure.score}点（${measure.distance}m）`;

const raceLog = createRaceLog('T[0-9]{1,4}_-?[0-9]{1,2};|I[0-3]');
const encode = ([frame, a, angle]) => [frame, angle === undefined ? `I${a}` : `T${a}_${angle};`];
const TIME_LIMIT_MS = 150000;

// ---- CPU ----

// frames：1手の刻み / miss：操り損ねる割合 / throw：飛ばす強さと角度
const CPU = {
    easy: { frames: 20, miss: 0.5, power: 600, angle: 30 },
    normal: { frames: 15, miss: 0.2, power: 800, angle: 18 },
    strong: { frames: 15, miss: 0.03, power: 900, angle: 12 }
};

function cpuStep(game, { level, random }) {
    if (game.phase !== 'play') return false;
    const setting = CPU[level] ?? CPU.normal;
    if (game.sub === 'aim') {
        applyCommand(game, { type: 'throw', power: setting.power + Math.floor(random() * 100), angle: setting.angle + Math.floor(random() * 7) - 3 });
    } else {
        // 次の輪の高さへ寄せる。遅いときは上げない
        const gap = ringAt(game, game.ring).h - game.h;
        let bits = gap > 1.5 && game.v > FOLDS[game.fold].stall + 4 ? 1 : gap < -2.5 && game.h > 8 && game.g > -0.1 ? 2 : 0;
        if (random() < setting.miss) bits = 0;
        applyCommand(game, { type: 'input', bits });
    }
    for (let i = 0; i < setting.frames && game.phase === 'play'; i++) step(game);
    return true;
}

// ---- adapter ----

const adapter = {
    order: 'score',
    diffLog: true,
    maxLogChars: 16000,

    settings: {
        defaults: () => ({ difficulty: 'normal', fold: 'straight' }),
        validate(next) {
            if (!LEVELS.includes(next.difficulty)) throw new Error('難しさの指定が正しくありません');
            if (!Object.hasOwn(FOLDS, next.fold)) throw new Error('折り方の指定が正しくありません');
            return { difficulty: next.difficulty, fold: next.fold };
        }
    },

    timeLimitMs: () => TIME_LIMIT_MS,

    create: ({ seed, settings }) => createGame({ level: settings.difficulty, fold: settings.fold, seed }),

    logOf: (game) => raceLog.write(game, game.frame, encode),

    logBoundary: (log, from, to) => raceLog.boundary(log, from, to),

    replay({ seed, settings, log }) {
        const entries = raceLog.read(log);
        const last = entries.length ? entries[entries.length - 1][0] : 0;
        if (last > TIME_LIMIT_MS / 1000 * FPS) throw new Error('記録が制限時間より長いです');
        const game = adapter.create({ seed, settings });
        for (const [frame, op] of entries) {
            while (game.frame < frame) {
                if (game.phase !== 'play' || game.sub !== 'fly') throw new Error('記録の時間が合いません');
                step(game);
            }
            if (op === 'S') continue;
            const [a, angle] = op.slice(1, -1).split('_').map(Number);
            const command = op[0] === 'T' ? { type: 'throw', power: a, angle } : { type: 'input', bits: Number(op[1]) };
            if (!applyCommand(game, command)) throw new Error('記録の操作が正しくありません');
        }
        raceLog.adopt(game, log, last);
        return game;
    },

    measure: (game) => ({
        score: scoreOf(game), distance: Math.floor(game.x), rings: game.rings, done: game.phase !== 'play',
        cleared: game.phase !== 'play' && game.x >= RULES[game.level].goal
    }),

    cpu: { step: cpuStep, msPerStep: (level) => ((CPU[level] ?? CPU.normal).frames / FPS) * 1000 }
};

export default adapter;
