// テスト用：札を 'S5'・'HA'・'CT'（スート＋ランク。T は 10）で書き、局面を組み立てる
import { cardOf, SLOTS } from '../public/js/game.js';

const SUIT_LETTERS = 'SHDC';
const RANK_LETTERS = 'A23456789TJQK';

export const c = (name) => cardOf(SUIT_LETTERS.indexOf(name[0]), RANK_LETTERS.indexOf(name[1]));
export const cards = (text) => (text.trim() ? text.trim().split(/\s+/).map(c) : []);

/**
 * 局面を組み立てる。場は、番号 0 から順に札を並べる（足りない分は空き。'-' と書くと空き）
 * stock は、補充する順に書く（左から先に出る）。札の並びは詰まっていなくてもよい（テスト用）
 */
export function makeGame({ grid = '', stock = '' }) {
    const slots = grid.trim() ? grid.trim().split(/\s+/) : [];
    const game = {
        seed: 0,
        grid: Array.from({ length: SLOTS }, (_, i) => (slots[i] && slots[i] !== '-' ? c(slots[i]) : -1)),
        stock: cards(stock).reverse(),
        commands: [],
        won: false
    };
    const all = [...game.grid.filter(card => card >= 0), ...game.stock];
    if (new Set(all).size !== all.length) throw new Error('札がだぶっている');
    return game;
}
