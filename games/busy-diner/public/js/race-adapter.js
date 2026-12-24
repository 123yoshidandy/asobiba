/**
 * オンライン（同じ客の来る食堂で得点を競う）のための、solo-race-kit の adapter（DOM に触れない）
 * サーバーのゲームの定義（server/src/game-definition.js）と、画面（online.js）の両方が使う
 *
 * 全員が同じシードと難しさで店を開き、得点で並ぶ。3分の営業が終わったら確定する
 * 記録（race-log.js）の操作は、品をのせる（A と品の番号）・下げる（C）・出す（V と席の番号）
 * CPU は、待てる時間の短い客から注文の品をのせて出す（ときどき覚え違える）
 */

import { FPS, DURATION, DISHES, RULES, LEVELS, LEVEL_LABELS, createGame, applyCommand, step } from './game.js';
import { createRaceLog } from './race-log.js';

export const raceSettingsOptions = [
    { key: 'difficulty', label: '難しさ', options: LEVELS.map(id => ({ value: id, label: LEVEL_LABELS[id] })) }
];
// 1回の長さは決まっているので、制限時間は少し長めにする
const SLACK_SECONDS = 45;

export const formatMeasure = (measure) => `${measure.score}点 ${measure.served}組`;

const raceLog = createRaceLog('A[0-5]|C|V[0-2]');
const encode = ([frame, type, value]) => [frame, type === 'add' ? `A${DISHES.indexOf(value)}` : type === 'serve' ? `V${value}` : 'C'];
const commandOf = (op) => (op[0] === 'A' ? { type: 'add', dish: DISHES[Number(op[1])] }
    : op[0] === 'V' ? { type: 'serve', seat: Number(op[1]) } : { type: 'clear' });

// ---- CPU ----

// frames：1手の刻み / slip：品をまちがえる割合
const CPU = {
    easy: { frames: 100, slip: 0.12 },
    normal: { frames: 65, slip: 0.05 },
    strong: { frames: 40, slip: 0.012 }
};

function act(game, setting, random) {
    const target = game.seats.map((s, i) => ({ s, i })).filter(({ s }) => s?.mood === 'wait').sort((a, b) => a.s.left - b.s.left)[0];
    if (!target) return;
    const { order } = target.s;
    if (game.tray.length === order.length) applyCommand(game, { type: 'serve', seat: target.i });
    else if (game.tray.length > order.length) applyCommand(game, { type: 'clear' });
    else if (random() < setting.slip) applyCommand(game, { type: 'add', dish: DISHES[Math.floor(random() * RULES[game.level].kinds)] });
    // 別の客の分がのっていたら下げる
    else if (game.tray.every((d, n) => d === order[n]) || random() < 0.5) applyCommand(game, { type: 'add', dish: order[game.tray.length] });
    else applyCommand(game, { type: 'clear' });
}

function cpuStep(game, { level, random }) {
    if (game.phase !== 'play') return false;
    const setting = CPU[level] ?? CPU.normal;
    act(game, setting, random);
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
            if (!applyCommand(game, commandOf(op))) throw new Error('記録の操作が正しくありません');
        }
        raceLog.adopt(game, log, last);
        return game;
    },

    measure: (game) => ({ score: game.score, served: game.served, done: game.phase !== 'play', cleared: game.phase !== 'play' && game.score >= RULES[game.level].quota }),

    cpu: { step: cpuStep, msPerStep: (level) => ((CPU[level] ?? CPU.normal).frames / FPS) * 1000 }
};

export default adapter;
