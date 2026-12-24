/**
 * オンライン（同じ並びの形で得点を競う）のための、ブロック詰めのつなぎ（solo-race-kit の adapter。DOM に触れない）
 * サーバーのゲームの定義と、画面（online.js）の両方が使う
 *
 * 全員が同じシードで遊び、制限時間のあいだの得点で並ぶ。置けなくなったら、その得点で確定する
 * 記録は文字列で、1回の置き方が3文字（形の場所・行・列）
 */

import { SIZE, SHAPES, DIFFICULTIES, createGame, applyCommand, positions, placeOn } from './game.js';

export const RACE_MINUTES = [3, 5, 10];

export const raceSettingsOptions = [
    { key: 'difficulty', label: '難しさ', options: DIFFICULTIES.map(d => ({ value: d.id, label: d.label })) },
    { key: 'minutes', label: '時間', options: RACE_MINUTES.map(n => ({ value: n, label: `${n}分` })) }
];

export const formatMeasure = (measure) => `${measure.score}点`;

// CPU の置き方のよさ：列を消せて、壁や形にくっつき、1マスの穴を作らないほどよい
function rate(board, id, row, col) {
    const { board: next, rows, cols } = placeOn(board, id, row, col);
    const filled = (b, r, c) => r < 0 || c < 0 || r >= SIZE || c >= SIZE || Boolean(b[r * SIZE + c]);
    const around = [[-1, 0], [1, 0], [0, -1], [0, 1]];
    let value = (rows.length + cols.length) * 20;
    for (const [dr, dc] of SHAPES[id].cells) {
        value += around.filter(([y, x]) => filled(board, row + dr + y, col + dc + x)).length;
    }
    next.forEach((cell, i) => {
        if (!cell && around.every(([y, x]) => filled(next, Math.floor(i / SIZE) + y, (i % SIZE) + x))) value -= 8;
    });
    return value;
}

const adapter = {
    order: 'score',

    settings: {
        defaults: () => ({ difficulty: 'normal', minutes: 5 }),
        validate(next) {
            const minutes = Number(next.minutes);
            if (!DIFFICULTIES.some(d => d.id === next.difficulty)) throw new Error('難しさの指定が正しくありません');
            if (!RACE_MINUTES.includes(minutes)) throw new Error(`時間は ${RACE_MINUTES.join('・')} 分から選んでください`);
            return { difficulty: next.difficulty, minutes };
        }
    },

    timeLimitMs: (settings) => settings.minutes * 60000,

    create: ({ seed, settings }) => createGame(seed, settings.difficulty),

    replay({ seed, settings, log }) {
        if (typeof log !== 'string' || !/^(?:[0-2][0-7][0-7])*$/.test(log)) throw new Error('記録の形が違います');
        const game = adapter.create({ seed, settings });
        for (let i = 0; i < log.length; i += 3) {
            const [slot, row, col] = [...log.slice(i, i + 3)].map(Number);
            if (!applyCommand(game, { type: 'place', slot, row, col })) throw new Error('記録に正しくない操作があります');
        }
        return game;
    },

    logOf: (game) => game.log.map(entry => entry.join('')).join(''),

    measure: (game) => ({ score: game.score, done: game.phase === 'over', cleared: false, lines: game.lines, placed: game.placed }),

    cpu: {
        step(game, { level, random }) {
            if (game.phase !== 'play') return false;
            const moves = game.tray.flatMap((id, slot) => (id === null ? [] : positions(game.board, id).map(([row, col]) => ({ id, slot, row, col }))));
            if (!moves.length) return false;
            // つよいはいちばんよい置き方、ふつうはときどきでたらめ、やさしいはでたらめ
            let move = moves[Math.floor(random() * moves.length)];
            if (level === 'strong' || (level === 'normal' && random() < 0.85)) {
                let best = -Infinity;
                for (const candidate of moves) {
                    const value = rate(game.board, candidate.id, candidate.row, candidate.col);
                    if (value > best) {
                        best = value;
                        move = candidate;
                    }
                }
            }
            return applyCommand(game, { type: 'place', slot: move.slot, row: move.row, col: move.col });
        },
        msPerStep: (level) => ({ easy: 4500, normal: 3200, strong: 2400 }[level] ?? 3200)
    }
};

export default adapter;
