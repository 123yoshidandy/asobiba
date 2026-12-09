// テスト用：札を 'S5'・'HA'・'CT'（スート＋ランク。T は 10）で書き、局面を組み立てる
import { cardOf, rankOf, suitOf, RANKS, CELLS, COLUMNS } from '../public/js/game.js';

const SUIT_LETTERS = 'SHDC';
const RANK_LETTERS = 'A23456789TJQK';

export const c = (name) => cardOf(SUIT_LETTERS.indexOf(name[0]), RANK_LETTERS.indexOf(name[1]));
export const cards = (text) => (text.trim() ? text.trim().split(/\s+/).map(c) : []);

/**
 * 組札の枚数は { S: 4, H: 0, D: 13, C: 13 } のように書く。フリーセルは 'S5 HA'、列は下から上の順の文字列の配列
 * 書いた札に重複がなく、組札に上がった札が場にないことを確かめる。strict なら、52枚そろっていることも確かめる（ソルバーに渡す局面）
 */
export function makeGame({ cells = '', foundations = {}, cols = [], strict = false }) {
    const inCells = cards(cells);
    const game = {
        number: 0,
        cells: Array.from({ length: CELLS }, (_, i) => inCells[i] ?? -1),
        found: [...SUIT_LETTERS].map(letter => foundations[letter] ?? 0),
        cols: Array.from({ length: COLUMNS }, (_, i) => cards(cols[i] ?? '')),
        commands: [],
        won: false
    };
    const all = [...inCells, ...game.cols.flat()];
    if (new Set(all).size !== all.length) throw new Error('札が重なっている');
    if (all.some(card => rankOf(card) < game.found[suitOf(card)])) throw new Error('組札に上がった札が場にある');
    const total = all.length + game.found.reduce((a, b) => a + b, 0);
    if (strict && total !== 4 * RANKS) throw new Error(`札の数が合わない（${total}枚）`);
    return game;
}

// 赤の札だけが残り、フリーセルも列も埋まって、どの札も動かせない局面（A は列の底）
export function stuckGame() {
    const red = (suit) => 'A23456789TJQK'.split('').map(rank => `${suit}${rank}`);
    const rest = [...red('H'), ...red('D')];
    const inCells = ['HK', 'DK', 'HQ', 'DQ'];
    // 小さい札から配るので、A は列の底になる
    const queue = rest.filter(name => !inCells.includes(name)).sort((a, b) => 'A23456789TJQK'.indexOf(a[1]) - 'A23456789TJQK'.indexOf(b[1]));
    const cols = Array.from({ length: 8 }, () => []);
    queue.forEach((name, i) => cols[i % 8].push(name));
    return makeGame({ cells: inCells.join(' '), cols: cols.map(col => col.join(' ')), foundations: { S: 13, C: 13 }, strict: true });
}
