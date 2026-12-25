/**
 * ことばなぞり：対局の状態（DOM に依存しない。画面・サーバー・テストで共通）
 * となり（斜めを含む）の字をつないで言葉を見つける。同じマスは1つの言葉で1回だけ
 *
 * 記録は文字列の列：見つけた道は '0.1.6'（マスの番号）、終わりは 'end'
 */

import { createSeed } from './random.js';
import { getDictionary, makePuzzle, neighbors, MIN_LENGTH, SIZES } from './puzzle.js';

export { MIN_LENGTH, SIZES };
export const SIZE_LABELS = { small: '4×4', normal: '5×5' };
export const MODES = ['free', 'timed'];
export const MODE_LABELS = { free: 'じっくり', timed: '3分' };
export const TIMED_MS = 180000;

export const normalizeSize = (value) => (Object.hasOwn(SIZES, value) ? value : 'normal');
export const normalizeMode = (value) => (MODES.includes(value) ? value : 'free');

export function createGame({ seed = createSeed(), size = 'normal' } = {}) {
    const puzzle = makePuzzle(seed >>> 0, normalizeSize(size));
    return {
        seed: seed >>> 0,
        size: normalizeSize(size),
        n: puzzle.n,
        cells: [...puzzle.cells],
        answers: puzzle.answers,
        found: [],          // 見つけた読み（見つけた順）
        log: [],
        done: false
    };
}

export const keyOf = (game, path) => path.map(i => game.cells[i]).join('');
export const wordOf = (key) => getDictionary().words.get(key)?.join('・') ?? key;
export const totalOf = (game) => Object.keys(game.answers).length;

export function validPath(n, path) {
    if (!Array.isArray(path) || path.length < 1 || new Set(path).size !== path.length) return false;
    const next = neighbors(n);
    return path.every((cell, i) => Number.isInteger(cell) && cell >= 0 && cell < n * n && (i === 0 || next[path[i - 1]].includes(cell)));
}

// command: { type: 'find', path } | { type: 'finish' }。{ ok, error, word } を返す。断るときは状態を変えない
export function applyCommand(game, command) {
    const fail = (error) => ({ ok: false, error });
    if (game.done) return fail('もう終わっています');
    if (command?.type === 'finish') {
        game.done = true;
        game.log.push('end');
        return { ok: true };
    }
    if (command?.type !== 'find' || !validPath(game.n, command.path)) return fail('となりの字をつないでください');
    if (command.path.length < MIN_LENGTH) return fail(`${MIN_LENGTH}文字以上の言葉を作ります`);
    const key = keyOf(game, command.path);
    if (!Object.hasOwn(game.answers, key)) return fail('言葉の一覧にありません');
    if (game.found.includes(key)) return fail('もう見つけています');
    game.found.push(key);
    game.log.push(command.path.join('.'));
    if (game.found.length === totalOf(game)) game.done = true;
    return { ok: true, word: wordOf(key) };
}

export const commandOf = (entry) => {
    if (entry === 'end') return { type: 'finish' };
    return typeof entry === 'string' && /^\d{1,2}(\.\d{1,2}){0,24}$/.test(entry) ? { type: 'find', path: entry.split('.').map(Number) } : null;
};

export function replay({ seed, size, log }) {
    if (!Array.isArray(log)) throw new Error('記録の形が違います');
    const game = createGame({ seed, size });
    for (const entry of log) {
        const command = commandOf(entry);
        if (!command || !applyCommand(game, command).ok) throw new Error('記録に正しくない操作があります');
    }
    return game;
}

// まだ見つけていない言葉のうち、短いもの（ヒント。始めの2マスを教える）
export function suggest(game) {
    if (game.done) return null;
    const left = Object.keys(game.answers).filter(key => !game.found.includes(key)).sort((a, b) => a.length - b.length || (a < b ? -1 : 1));
    return left.length ? { type: 'find', path: [...game.answers[left[0]]] } : null;
}
