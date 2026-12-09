// テスト用：札を 'S5'・'HA'・'CT'（スート＋ランク。T は 10）で書き、局面を組み立てる
import { cardOf, RANKS } from '../public/js/game.js';

const SUIT_LETTERS = 'SHDC';
const RANK_LETTERS = 'A23456789TJQK';

export const c = (name) => cardOf(SUIT_LETTERS.indexOf(name[0]), RANK_LETTERS.indexOf(name[1]));
export const cards = (text) => (text.trim() ? text.trim().split(/\s+/).map(c) : []);

// 組札の枚数は { S: 4, H: 0, D: 13, C: 13 } のように書く。列は [伏せた札, 表の札] の文字列の組
export function makeGame({ draw = 1, stock = '', waste = '', foundations = {}, tableau = [] }) {
    const game = {
        seed: 0,
        draw,
        stock: cards(stock),
        waste: cards(waste),
        foundations: [...SUIT_LETTERS].map(letter => foundations[letter] ?? 0),
        tableau: Array.from({ length: 7 }, (_, i) => ({ down: cards(tableau[i]?.[0] ?? ''), up: cards(tableau[i]?.[1] ?? '') })),
        commands: [],
        won: false
    };
    const all = [...game.stock, ...game.waste, ...game.tableau.flatMap(pile => [...pile.down, ...pile.up])];
    const total = all.length + game.foundations.reduce((a, b) => a + b, 0);
    if (new Set(all).size !== all.length || total !== 4 * RANKS) throw new Error(`札の数が合わない（${total}枚）`);
    return game;
}

// 5♠ を組札に置けば上がれるが、めくった札の 4♥ を 5♠ に重ねると動かせる札がなくなる局面
export const trapGame = () => makeGame({
    waste: 'H4',
    foundations: { S: 4, D: 13, C: 13 },
    tableau: [
        ['HA', 'S5'],
        ['H2', 'S6'],
        ['H3', 'S7'],
        ['H6 H5', 'S8'],
        ['H8 H7', 'S9'],
        ['HT H9', 'ST'],
        ['SK SQ HK HQ HJ', 'SJ']
    ]
});

// 動かせる札が1つもない局面（表の札がすべて黒で、山札もない）
export const stuckGame = () => makeGame({
    tableau: [
        ['SA HA DA CA H2 H3 H4', 'S2'],
        ['H5 H6 H7 H8 H9 HT HJ', 'S3'],
        ['HQ HK D2 D3 D4 D5 D6', 'S4'],
        ['D7 D8 D9 DT DJ DQ DK', 'S5'],
        ['C2 C3 C4 C5 C6 C7', 'S6'],
        ['C8 C9 CT CJ CQ CK', 'S7'],
        ['S9 ST SJ SQ SK', 'S8']
    ]
});
