/**
 * オンライン（同じ問題で競う）のための、ことば十字のつなぎ（solo-race-kit の adapter。DOM に触れない）
 * サーバーのゲームの定義と、画面（online.js）の両方が使う
 *
 * 解き終えた人を早い順に、ほかは正しく埋まった（見つけた）言葉の数の多い順に並ぶ。確かめ・ヒント・待ったは使わない
 * 記録は文字列の列（クロスワードは '<マス>:<文字>'（消すと文字なし）、言葉探しは '行,列,行,列'）
 */

import { MODES, MODE_LABELS, LEVELS, LEVEL_LABELS, createGame, applyCommand, replay } from './game.js';
import { wordCells } from './crossword.js';

export const RACE_MINUTES = [5, 10, 15];

export const raceSettingsOptions = [
    { key: 'mode', label: '遊び方', options: MODES.map(id => ({ value: id, label: MODE_LABELS[id] })) },
    { key: 'level', label: '難しさ', options: LEVELS.map(id => ({ value: id, label: LEVEL_LABELS[id] })) },
    { key: 'minutes', label: '時間', options: RACE_MINUTES.map(n => ({ value: n, label: `${n}分` })) }
];

export const formatMeasure = (measure) => (measure.cleared ? '解けた' : `${measure.score}/${measure.total}語`);

// 問題を作るのは重いので、同じ問題は覚えておく（サーバーは記録を受け取るたびに作り直すため）
const puzzles = new Map();
function puzzleOf(mode, level, seed) {
    const key = `${mode}:${level}:${seed}`;
    if (!puzzles.has(key)) {
        if (puzzles.size >= 20) puzzles.delete(puzzles.keys().next().value);
        puzzles.set(key, createGame({ mode, level, seed }).puzzle);
    }
    return puzzles.get(key);
}

const solved = (game) => (game.mode === 'search'
    ? game.found.length
    : game.puzzle.words.filter(word => wordCells(game.puzzle.size, word).every(i => game.values[i] === game.puzzle.cells[i])).length);

function commandOf(mode, entry) {
    if (typeof entry !== 'string') return null;
    if (mode === 'search') {
        const match = /^(\d),(\d),(\d),(\d)$/.exec(entry);
        return match && { type: 'find', from: [Number(match[1]), Number(match[2])], to: [Number(match[3]), Number(match[4])] };
    }
    const match = /^(\d{1,3}):(.?)$/u.exec(entry);
    return match && { type: 'put', cell: Number(match[1]), ch: match[2] };
}

const adapter = {
    order: 'clear',

    settings: {
        defaults: () => ({ mode: 'cross', level: 'normal', minutes: 10 }),
        validate(next) {
            const minutes = Number(next.minutes);
            if (!MODES.includes(next.mode)) throw new Error('遊び方の指定が正しくありません');
            if (!LEVELS.includes(next.level)) throw new Error('難しさの指定が正しくありません');
            if (!RACE_MINUTES.includes(minutes)) throw new Error(`時間は ${RACE_MINUTES.join('・')} 分から選んでください`);
            return { mode: next.mode, level: next.level, minutes };
        }
    },

    timeLimitMs: (settings) => settings.minutes * 60000,

    create: ({ seed, settings }) => replay(settings.mode, settings.level, puzzleOf(settings.mode, settings.level, seed), []),

    replay({ seed, settings, log }) {
        if (!Array.isArray(log)) throw new Error('記録の形が違います');
        const game = adapter.create({ seed, settings });
        for (const entry of log) {
            const command = commandOf(game.mode, entry);
            if (!command || !applyCommand(game, command)) throw new Error('記録に正しくない操作があります');
        }
        return game;
    },

    logOf: (game) => game.log.map(command => (command.type === 'find' ? [...command.from, ...command.to].join(',') : `${command.cell}:${command.ch}`)),

    measure: (game) => ({ score: solved(game), done: game.done, cleared: game.done, total: game.puzzle.words.length }),

    cpu: {
        // 1手は言葉1つ
        step(game, { random }) {
            if (game.done) return false;
            const { puzzle } = game;
            if (game.mode === 'search') {
                const found = new Set(game.found.map(f => f.index));
                const left = puzzle.words.filter((_, i) => !found.has(i));
                const { from, to } = left[Math.floor(random() * left.length)];
                return applyCommand(game, { type: 'find', from, to });
            }
            const open = puzzle.words.map(word => wordCells(puzzle.size, word).filter(i => game.values[i] !== puzzle.cells[i]))
                .filter(cells => cells.length);
            for (const cell of open[Math.floor(random() * open.length)]) applyCommand(game, { type: 'put', cell, ch: puzzle.cells[cell] });
            return true;
        },
        msPerStep: (level, settings) => (settings?.mode === 'search'
            ? { easy: 20000, normal: 13000, strong: 8000 }
            : { easy: 40000, normal: 28000, strong: 18000 })[level] ?? 28000
    }
};

export default adapter;
