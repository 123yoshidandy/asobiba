// テスト用：札を 'S5'・'HA'・'ST'（マーク＋ランク。T は 10）で書き、局面を組み立てる
// マーク4種類（suits: 4）の見方：S・H・D・C。同じ札は2枚あるので、2枚目は先頭に ' を付ける（'SK）
import { cardOf, SETS } from '../public/js/game.js';

const SUIT_LETTERS = 'SHDC';
const RANK_LETTERS = 'A23456789TJQK';

export const c = (name) => {
    const copy = name.startsWith("'") ? 1 : 0;
    const text = copy ? name.slice(1) : name;
    return cardOf(SUIT_LETTERS.indexOf(text[0]), RANK_LETTERS.indexOf(text[1]), copy);
};
export const cards = (text) => (text.trim() ? text.trim().split(/\s+/).map(c) : []);

// 列は [伏せた札, 表の札] の文字列の組。山札は stock（最後が一番上）。sets は、取り除いた組の数
export function makeGame({ suits = 4, stock = '', tableau = [], sets = 0 }) {
    const game = {
        seed: 0,
        suits,
        stock: cards(stock),
        tableau: Array.from({ length: 10 }, (_, i) => ({ down: cards(tableau[i]?.[0] ?? ''), up: cards(tableau[i]?.[1] ?? '') })),
        sets: Array.from({ length: sets }, () => []),
        commands: [],
        won: false
    };
    const all = [...game.stock, ...game.tableau.flatMap(pile => [...pile.down, ...pile.up])];
    if (new Set(all).size !== all.length) throw new Error('同じ札が2回出ている');
    if (game.sets.length > SETS) throw new Error('組が多すぎる');
    return game;
}

// 同じマークの K から A まで（13枚。先頭が K）
export const suitRun = (letter, copy = 0) => [...RANK_LETTERS].reverse().map(r => `${copy ? "'" : ''}${letter}${r}`).join(' ');
