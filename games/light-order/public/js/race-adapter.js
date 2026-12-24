/**
 * オンライン（同じ順番をどこまで覚えられるかを競う）のための、solo-race-kit の adapter（DOM に触れない）
 * サーバーのゲームの定義（server/src/game-definition.js）と、画面（online.js）の両方が使う
 *
 * 全員が同じシード（同じ光る順）・難しさ・枚数で遊び、覚えた長さで並ぶ。同じ長さなら、先にできた人が上
 * まちがえられる回数を使い切るか、目標の長さまでできたら確定する（CPU と勝負の遊び方は使わない）
 * 記録は、押したパネルの番号を並べた文字列。進行は押した順だけで決まる（お手本の時間は結果に関わらない）
 * CPU は、長くなるほど覚え違える
 */

import { LEVELS, LEVEL_LABELS, PANEL_COUNTS, createGame, applyCommand, expectedOrder, step } from './game.js';

export const RACE_MINUTES = [3, 5];
const MAX_TAPS = 600;

export const raceSettingsOptions = [
    { key: 'difficulty', label: '難しさ', options: LEVELS.map(id => ({ value: id, label: LEVEL_LABELS[id] })) },
    { key: 'panels', label: 'パネル', options: PANEL_COUNTS.map(n => ({ value: n, label: `${n}枚` })) },
    { key: 'reverse', label: '順番', options: [{ value: false, label: '光った順' }, { value: true, label: '逆の順' }] },
    { key: 'minutes', label: '時間', options: RACE_MINUTES.map(n => ({ value: n, label: `${n}分` })) }
];

export const formatMeasure = (measure) => `${measure.score}個`;

const isTurn = (game) => game.step === 'input' || game.step === 'add';

// 押せる番まで進める
function toTurn(game, emit) {
    while (game.phase === 'play' && !isTurn(game)) step(game, emit);
}

// ---- CPU（1手は1回押す）----

// free：まちがえない長さ / miss：そこから1つ長くなるごとに増える、まちがえる割合
const CPU = {
    easy: { free: 2, miss: 0.05, ms: 1700 },
    normal: { free: 4, miss: 0.025, ms: 1400 },
    strong: { free: 6, miss: 0.012, ms: 1200 }
};

function cpuStep(game, { level, random }) {
    toTurn(game);
    if (game.phase !== 'play') return false;
    const { free, miss } = CPU[level] ?? CPU.normal;
    let panel = expectedOrder(game)[game.input];
    if (random() < miss * Math.max(0, game.seq.length - free)) panel = (panel + 1) % game.panels;
    return applyCommand(game, { type: 'tap', panel });
}

// ---- adapter ----

const adapter = {
    order: 'score',
    maxLogChars: 1000,

    settings: {
        defaults: () => ({ difficulty: 'normal', panels: 4, reverse: false, minutes: 3 }),
        validate(next) {
            if (!LEVELS.includes(next.difficulty)) throw new Error('難しさの指定が正しくありません');
            const panels = Number(next.panels);
            if (!PANEL_COUNTS.includes(panels)) throw new Error('パネルの枚数が正しくありません');
            if (typeof next.reverse !== 'boolean') throw new Error('順番の指定が正しくありません');
            const minutes = Number(next.minutes);
            if (!RACE_MINUTES.includes(minutes)) throw new Error(`時間は ${RACE_MINUTES.join('・')} 分から選んでください`);
            return { difficulty: next.difficulty, panels, reverse: next.reverse, minutes };
        }
    },

    timeLimitMs: (settings) => settings.minutes * 60000,

    create: ({ seed, settings }) => createGame({ level: settings.difficulty, panels: settings.panels, reverse: settings.reverse, seed }),

    logOf: (game) => game.log.map(([, , panel]) => panel).join(''),

    // 最後に押したところで止める（続きから遊ぶとき、次のお手本を見られるように）
    replay({ seed, settings, log }) {
        if (typeof log !== 'string' || log.length > MAX_TAPS || !/^[0-5]*$/.test(log)) throw new Error('記録の形が違います');
        const game = adapter.create({ seed, settings });
        for (const ch of log) {
            toTurn(game);
            if (!applyCommand(game, { type: 'tap', panel: Number(ch) })) throw new Error('記録の操作が正しくありません');
        }
        return game;
    },

    measure: (game) => ({ score: game.score, lives: game.lives, done: game.phase !== 'play', cleared: game.won }),

    cpu: { step: cpuStep, msPerStep: (level) => (CPU[level] ?? CPU.normal).ms }
};

export default adapter;
