// テスト用：札を 'S5'・'HA'・'CT'（スート＋ランク。T は 10）で書き、局面を組み立てる
import { cardOf, SLOTS } from '../public/js/game.js';

const SUIT_LETTERS = 'SHDC';
const RANK_LETTERS = 'A23456789TJQK';

export const c = (name) => cardOf(SUIT_LETTERS.indexOf(name[0]), RANK_LETTERS.indexOf(name[1]));
export const cards = (text) => (text.trim() ? text.trim().split(/\s+/).map(c) : []);

/**
 * 局面を組み立てる。場札は、番号 0 から順に札を並べる（足りない分は取った札。'-' と書くと取った札）
 * foundation の最後が台札。札の重なりは合わなくてもよい（テスト用）
 */
export function makeGame({ tableau = '', foundation = 'S7', stock = '' }) {
    const slots = tableau.trim() ? tableau.trim().split(/\s+/) : [];
    const game = {
        seed: 0,
        tableau: Array.from({ length: SLOTS }, (_, i) => (slots[i] && slots[i] !== '-' ? c(slots[i]) : -1)),
        foundation: cards(foundation),
        stock: cards(stock),
        score: 0,
        streak: 0,
        peaks: 0,
        bestStreak: 0,
        commands: [],
        won: false
    };
    const all = [...game.tableau.filter(card => card >= 0), ...game.stock, ...game.foundation];
    if (new Set(all).size !== all.length) throw new Error('札がだぶっている');
    return game;
}

// 最下段（18〜27 番）だけに札を並べる（どれも隠されない）：'H6 C7' なら 18・19 番
export const bottomRow = (text, extra = {}) => makeGame({ tableau: `${'- '.repeat(18)}${text}`, ...extra });
