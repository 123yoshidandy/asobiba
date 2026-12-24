/**
 * 特別な手（options.cards）：始まるときに、1人1枚の札を種から配る（両者に見える）。1局に1度だけ使える。DOM に依存しない
 * どの札も、置く手に添えて使う（操作は { type: 'move', sq, card }）
 * - anywhere（好きな所）：角以外の好きな空きマスに置く。返せなくてよい（返せる石は返る）
 * - skip（1回休み）：置いたあと、相手を1回休ませて、続けて置く
 * - shield（返されない石）：置いた石は、最後まで返されない。はさむ並びは、その石の所で切れる
 */

import { createRandom } from './random.js';

export const CARDS = {
    anywhere: { name: '好きな所', desc: '角以外の好きな空きマスに置く（返せなくてもよい）' },
    skip: { name: '1回休み', desc: '置いたあと相手を休ませて、もう1回置く（空きが13以上のとき。どちらの手も角は不可）' },
    shield: { name: '返されない石', desc: '置いた石は、最後まで返されない' }
};
export const CARD_FROM = 4;      // この手数が終わるまで（両者が2回ずつ置くまで）は使えない

export const SKIP_EMPTIES = 12;  // 1回休みは、空きがこの数より多い間だけ（終盤の手止まりを作れないように）

export function dealCards(seed, seats = 2) {
    const random = createRandom((seed ^ 0x2c9277b5) >>> 0);
    const ids = Object.keys(CARDS);
    return Array.from({ length: seats }, () => ids[Math.floor(random() * ids.length)]);
}

export const cornersOf = (size) => [0, size - 1, size * (size - 1), size * size - 1];

// 好きな所で置けるマス（角以外の空き）
export function anywhereSquares(board, size) {
    const corners = cornersOf(size);
    return board.map((s, sq) => sq).filter(sq => board[sq] === 0 && !corners.includes(sq));
}

// 返されない石は、盤の値を 色+4 にして持つ（rules.js と engine.js は、下の2ビットを色として読み、返す並びはそこで切れる）
export const SHIELD = 4;
export const colorValue = (value) => (value & SHIELD ? value & 3 : value);
export const shieldsOf = (board) => board.map((v, sq) => sq).filter(sq => board[sq] & SHIELD);
export const withShields = (board, shields = []) => (shields.length ? board.map((v, sq) => (shields.includes(sq) && (v === 1 || v === 2) ? v | SHIELD : v)) : board);
