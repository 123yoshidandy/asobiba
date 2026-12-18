/**
 * オンライン（同じ盤で競う）のための、和菓子ならべのつなぎ（solo-race-kit の adapter。DOM に触れない）
 * サーバーのゲームの定義（server/src/game-definition.js）と、画面（online.js）の両方が使う
 *
 * 全員が同じシードの盤・同じ新しい和菓子の出かた（引いた回数から決まる）で、手数制限のモードを遊び、
 * 決めた手数を使い切るか、制限時間まで進み、そのときの得点の多い順に並ぶ。目標の点はオンラインでは使わない
 * 時間制限（端末の時計）・ゆっくり・今日の問題・ヒントは使わない
 * 記録は入れ替えの列（文字列 'a-b'。マスの番号）。並ばない入れ替え（元に戻る手）は記録に入らない
 * CPU は、1手先でいちばん得点が増える入れ替えを選ぶ（やさしい・ふつうは、でたらめな手が混ざる）
 */

import { createGame, applyCommand, cloneGame, legalMoves, isCleared, COLS, ROWS } from './game.js';

export const RACE_MOVES = [10, 20, 30];
export const RACE_MINUTES = [3, 5, 10];

export const raceSettingsOptions = [
    { key: 'moves', label: '手数', options: RACE_MOVES.map(n => ({ value: n, label: `${n}手` })) },
    { key: 'minutes', label: '時間', options: RACE_MINUTES.map(n => ({ value: n, label: `${n}分` })) }
];

// 結果の短い文（帯と結果の窓）
export const formatMeasure = (measure) => `${measure.score.toLocaleString('ja-JP')}点・${measure.moves}手`;

const CELLS = COLS * ROWS;
const MOVE_PATTERN = /^(\d{1,2})-(\d{1,2})$/;

// 1手先でいちばん点が増える入れ替え（同じなら、盤の上・左のもの）。ヒント（hint.js の suggest）と同じ選び方。
// hint.js は画面用の art.js を読むので、サーバーが読むこのファイルからは使わない
function bestMove(game) {
    let best = null;
    let bestGain = -1;
    for (const move of legalMoves(game)) {
        const trial = cloneGame(game);
        applyCommand(trial, { type: 'swap', ...move });
        const gain = trial.score - game.score;
        if (gain > bestGain) {
            bestGain = gain;
            best = move;
        }
    }
    return best;
}

const adapter = {
    order: 'score',

    settings: {
        defaults: () => ({ moves: 20, minutes: 5 }),
        validate(next) {
            const moves = Number(next.moves);
            const minutes = Number(next.minutes);
            if (!RACE_MOVES.includes(moves)) throw new Error(`手数は ${RACE_MOVES.join('・')} 手から選んでください`);
            if (!RACE_MINUTES.includes(minutes)) throw new Error(`時間は ${RACE_MINUTES.join('・')} 分から選んでください`);
            return { moves, minutes };
        }
    },

    timeLimitMs: (settings) => settings.minutes * 60000,

    create: ({ seed, settings }) => createGame({ seed, mode: 'moves', movesLimit: settings.moves }),

    // 入れ替えの列だけを受ける。形が違う文字・盤の外・隣り合わない／並ばない入れ替え・手数を使い切ったあとの手は断る
    replay({ seed, settings, log }) {
        if (!Array.isArray(log)) throw new Error('記録の形が違います');
        const game = createGame({ seed, mode: 'moves', movesLimit: settings.moves });
        for (const item of log) {
            const match = typeof item === 'string' ? MOVE_PATTERN.exec(item) : null;
            if (!match) throw new Error('知らない操作が含まれています');
            const a = Number(match[1]);
            const b = Number(match[2]);
            if (a >= CELLS || b >= CELLS) throw new Error('記録に正しくない操作があります');
            if (!applyCommand(game, { type: 'swap', a, b }).ok) throw new Error('記録に正しくない操作があります');
        }
        return game;
    },

    logOf: (game) => game.commands.map(({ a, b }) => `${a}-${b}`),

    // 終わりは、決めた手数を使い切ったとき
    measure: (game) => ({ score: game.score, done: game.over, cleared: isCleared(game), moves: game.moves, chain: game.maxChain }),

    cpu: {
        step(game, { level, random }) {
            if (game.over) return false;
            const moves = legalMoves(game);
            if (!moves.length) return false;
            const sloppy = level === 'easy' ? 0.55 : level === 'normal' ? 0.25 : 0;
            const move = random() < sloppy ? moves[Math.floor(random() * moves.length)] : bestMove(game);
            if (!move) return false;
            return applyCommand(game, { type: 'swap', a: move.a, b: move.b }).ok;
        },
        // 1手（入れ替えと、消える・落ちるのあとの次の手）にかかる時間（ミリ秒）
        msPerStep: (level) => ({ easy: 4500, normal: 3200, strong: 2300 })[level] ?? 3200
    }
};

export default adapter;
