// テスト用：札を 'S5'・'HA'・'CT'（スート＋ランク。T は 10）で書き、局面を組み立てる
import { cardOf, SLOTS } from '../public/js/game.js';

const SUIT_LETTERS = 'SHDC';
const RANK_LETTERS = 'A23456789TJQK';

export const c = (name) => cardOf(SUIT_LETTERS.indexOf(name[0]), RANK_LETTERS.indexOf(name[1]));
export const cards = (text) => (text.trim() ? text.trim().split(/\s+/).map(c) : []);

/**
 * 局面を組み立てる。ピラミッドは、番号 0 から順に札を並べる（足りない分は取った札）
 * pyramid の札は、'-' と書くと取った札。札の重なりは合わなくてもよい（テスト用）
 */
export function makeGame({ redeals = 2, pyramid = '', stock = '', waste = '', recycled = 0 }) {
    const slots = pyramid.trim() ? pyramid.trim().split(/\s+/) : [];
    const game = {
        seed: 0,
        redeals,
        pyramid: Array.from({ length: SLOTS }, (_, i) => (slots[i] && slots[i] !== '-' ? c(slots[i]) : -1)),
        stock: cards(stock),
        waste: cards(waste),
        recycled,
        commands: [],
        won: false
    };
    const all = [...game.pyramid.filter(card => card >= 0), ...game.stock, ...game.waste];
    if (new Set(all).size !== all.length) throw new Error('札がだぶっている');
    return game;
}

// 一番下の段（21〜27 番）だけに札を並べる（どれも隠されていない）：'H6 C7 H5' なら 21・22・23 番
export const bottomRow = (text, extra = {}) => makeGame({ pyramid: `${'- '.repeat(21)}${text}`, ...extra });
