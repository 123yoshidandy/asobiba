// テスト用：札を 'S5'・'HA'・'ST'（マーク＋ランク。T は 10）で書き、局面を組み立てる
// マークは S・H・D・C。同じ札は2枚あるので、2枚目は先頭に ' を付ける（'SK）
import { cardOf, PILES, FOUNDATIONS, CARDS } from '../public/js/game.js';

const SUIT_LETTERS = 'SHDC';
const RANK_LETTERS = 'A23456789TJQK';

export const c = (name) => {
    const copy = name.startsWith("'") ? 1 : 0;
    const text = copy ? name.slice(1) : name;
    return cardOf(SUIT_LETTERS.indexOf(text[0]), RANK_LETTERS.indexOf(text[1]), copy);
};
export const cards = (text) => (text.trim() ? text.trim().split(/\s+/).map(c) : []);

// 組札 f（0〜7。マークは f >> 1）の A から count 枚（f が奇数なら2組目の札）
export const foundRun = (f, count) => Array.from({ length: count }, (_, rank) => `${f % 2 ? "'" : ''}${SUIT_LETTERS[f >> 1]}${RANK_LETTERS[rank]}`).join(' ');

// 列は札の文字列（先頭が列の上、最後が一番下の動かせる札）。山札は stock（最後が一番上）、捨て札は waste（最後が一番上）
// found は、組札ごとの札の文字列（A から順）
export function makeGame({ stock = '', waste = '', tableau = [], found = [] }) {
    const game = {
        seed: 0,
        stock: cards(stock),
        waste: cards(waste),
        tableau: Array.from({ length: PILES }, (_, i) => cards(tableau[i] ?? '')),
        found: Array.from({ length: FOUNDATIONS }, (_, f) => cards(found[f] ?? '')),
        commands: [],
        won: false
    };
    const all = [...game.stock, ...game.waste, ...game.tableau.flat(), ...game.found.flat()];
    if (new Set(all).size !== all.length) throw new Error('同じ札が2回出ている');
    if (all.length > CARDS) throw new Error('札が多すぎる');
    return game;
}
