// テスト用：札を数字（A=1 … K=13）で書き、局面を組み立てる（スートは関係ないので、余っている札から割り当てる）
import { sequenceRank, cardOf, rankOf, RANKS, SUITS, WASTES } from '../public/js/game.js';

// stock：山札（先頭が一番下、最後が今の札）、waste：控え4つ（下から上の順）、found：組札ごとの置いた枚数
export function makeGame({ stock = [], waste = [], found = [1, 1, 1, 1] }) {
    const pool = Array.from({ length: RANKS }, (_, rank) => Array.from({ length: SUITS }, (_, suit) => cardOf(suit, rank)));
    const take = (value) => {
        const card = pool[value - 1].pop();
        if (card === undefined) throw new Error(`${value} が5枚以上ある`);
        return card;
    };
    const foundations = found.map((count, i) => Array.from({ length: count }, (_, n) => take(sequenceRank(i, n) + 1)));
    const piles = Array.from({ length: WASTES }, (_, j) => (waste[j] ?? []).map(take));
    return { seed: 0, stock: stock.map(take), waste: piles, foundations, commands: [], won: false };
}

export const values = (cards) => cards.map(card => rankOf(card) + 1);
