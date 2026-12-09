// テスト用：札を 'S5'・'HA'・'CT'（スート＋ランク。T は 10）で書き、局面を組み立てる
import { cardOf, COLUMNS } from '../public/js/game.js';

const SUIT_LETTERS = 'SHDC';
const RANK_LETTERS = 'A23456789TJQK';

export const c = (name) => cardOf(SUIT_LETTERS.indexOf(name[0]), RANK_LETTERS.indexOf(name[1]));
export const cards = (text) => (text.trim() ? text.trim().split(/\s+/).map(c) : []);

/**
 * 局面を組み立てる。columns は列を '|' で区切り、各列は奥から手前の順（最後が一番下の札）：'H6 D7 | C8' なら 0 列が H6・D7、1 列が C8
 * 列の枚数や札の重なりは決まりどおりでなくてよい（テスト用）。waste の最後が捨て札
 */
export function makeGame({ columns = '', waste = 'S7', stock = '', wrap = false }) {
    const lists = columns.split('|').map(cards);
    while (lists.length < COLUMNS) lists.push([]);
    const game = { seed: 0, wrap, columns: lists, waste: cards(waste), stock: cards(stock), commands: [], won: false };
    const all = [...game.columns.flat(), ...game.stock, ...game.waste];
    if (new Set(all).size !== all.length) throw new Error('札がだぶっている');
    return game;
}
