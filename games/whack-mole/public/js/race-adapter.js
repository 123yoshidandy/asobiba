/**
 * オンライン（同じシードのもぐらたたきで得点を競う）のための、solo-race-kit の adapter（DOM に触れない）
 * サーバーのゲームの定義（server/src/game-definition.js）と、画面（online.js）の両方が使う
 *
 * 全員が同じシードと難しさで始め、得点で並ぶ。45秒たったら確定する
 * 出方の元は同じだが、空いている穴はたたき方で変わるので、途中からの出方は人ごとに少し違う
 * 記録（race-log.js）の操作は、たたいた穴（H と穴の番号）
 * CPU は、出ている穴を間をおいてたたく（ときどきひよこもたたく）
 */

import { FPS, DURATION, RULES, LEVELS, LEVEL_LABELS, createGame, applyCommand, step } from './game.js';
import { createRaceLog } from './race-log.js';

export const raceSettingsOptions = [
    { key: 'difficulty', label: '難しさ', options: LEVELS.map(id => ({ value: id, label: LEVEL_LABELS[id] })) }
];
// 1回の長さは決まっているので、制限時間は少し長めにする
const SLACK_SECONDS = 30;

export const formatMeasure = (measure) => `${measure.score}点`;

const raceLog = createRaceLog('H[0-8]');
const encode = ([frame, hole]) => [frame, `H${hole}`];

// ---- CPU ----

// frames：1手の刻み / miss：見のがす割合 / chick：ひよこをたたく割合
const CPU = {
    easy: { frames: 32, miss: 0.3, chick: 0.25 },
    normal: { frames: 22, miss: 0.15, chick: 0.1 },
    strong: { frames: 13, miss: 0.04, chick: 0.02 }
};

function cpuStep(game, { level, random }) {
    if (game.phase !== 'play') return false;
    const setting = CPU[level] ?? CPU.normal;
    const up = game.holes.map((h, i) => ({ h, i })).filter(({ h }) => h && !h.hit && (h.type !== 'chick' || random() < setting.chick));
    if (up.length && random() >= setting.miss) applyCommand(game, { type: 'hit', hole: up[Math.floor(random() * up.length)].i });
    for (let i = 0; i < setting.frames && game.phase === 'play'; i++) step(game);
    return true;
}

// ---- adapter ----

const adapter = {
    order: 'score',
    diffLog: true,
    maxLogChars: 16000,

    settings: {
        defaults: () => ({ difficulty: 'normal' }),
        validate(next) {
            if (!LEVELS.includes(next.difficulty)) throw new Error('難しさの指定が正しくありません');
            return { difficulty: next.difficulty };
        }
    },

    timeLimitMs: () => (DURATION / FPS + SLACK_SECONDS) * 1000,

    create: ({ seed, settings }) => createGame({ level: settings.difficulty, seed }),

    logOf: (game) => raceLog.write(game, game.frame, encode),

    logBoundary: (log, from, to) => raceLog.boundary(log, from, to),

    replay({ seed, settings, log }) {
        const entries = raceLog.read(log);
        const last = entries.length ? entries[entries.length - 1][0] : 0;
        if (last > DURATION) throw new Error('記録が制限時間より長いです');
        const game = adapter.create({ seed, settings });
        for (const [frame, op] of entries) {
            while (game.frame < frame) {
                if (game.phase !== 'play') throw new Error('記録の時間が合いません');
                step(game);
            }
            if (op === 'S') continue;
            if (!applyCommand(game, { type: 'hit', hole: Number(op[1]) })) throw new Error('記録の操作が正しくありません');
        }
        raceLog.adopt(game, log, last);
        return game;
    },

    measure: (game) => ({ score: game.score, hits: game.hits, done: game.phase !== 'play', cleared: game.phase !== 'play' && game.score >= RULES[game.level].quota }),

    cpu: { step: cpuStep, msPerStep: (level) => ((CPU[level] ?? CPU.normal).frames / FPS) * 1000 }
};

export default adapter;
