// テスト用：札を数字（A=1 … K=13）で書き、局面を組み立てる（スートは関係ないので、余っている札から割り当てる）
import { cardOf, rankOf, RANKS, SUITS, CELLS, COLS } from '../public/js/game.js';

// field：{ セル番号: 数字 }（書かないセルは空き）。stock：山札（先頭が一番下、最後が今の札）
export function makeGame({ field = {}, stock = [] }) {
    const pool = Array.from({ length: RANKS }, (_, rank) => Array.from({ length: SUITS }, (_, suit) => cardOf(suit, rank)));
    const take = (value) => {
        const card = pool[value - 1].pop();
        if (card === undefined) throw new Error(`${value} が5枚以上ある`);
        return card;
    };
    const cells = new Array(CELLS).fill(null);
    for (const [cell, value] of Object.entries(field)) cells[Number(cell)] = take(value);
    return { seed: 0, field: cells, stock: stock.map(take), commands: [], won: false };
}

// 行・列（0 始まり）からセル番号
export const at = (row, col) => row * COLS + col;

export const values = (cards) => cards.map(card => (card === null ? null : rankOf(card) + 1));
