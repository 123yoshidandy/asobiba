/**
 * カップルのルール（DOM に触れない。乱数はシード付きだけ）
 *
 * カードは 0〜51 の整数：スートは Math.floor(card / 13)（0 スペード・1 ハート・2 ダイヤ・3 クラブ）、ランクは card % 13（0 が A、12 が K）
 * 場は、横 COLS（8）× 縦 ROWS（6）の48マス。セルの番号は 行 × COLS + 列。最初に FIELD_START（46）枚を表向きに置き（空きは2マス）、残りの6枚が山札
 * 山札の一番上は、いつも表の「今の札」（山札はめくる操作を持たない。置くか取るかで、次の札が出る）
 * 「空きに接している札」：上下左右のどれかが空きのセルの札（場の外は空きに数えない）。取れるのは、空きに接している札だけ
 * 操作（command）はすべて applyCommand に通す：
 *   { type: 'pair', a, b }       場のセル a と b の札（同じ数字・どちらも空きに接している）を取る。a < b にそろえて記録する
 *   { type: 'take', cell }       今の札と、場のセル cell の札（同じ数字・空きに接している）を取る
 *   { type: 'place', cell }      今の札を、場の空きのセル cell に置く
 * 札を全部取ったら（場も山札も空）上がり。局面は、シードと操作の列から再現できる（replay）。「元に戻す」は、最後の操作を除いて再現する
 */

import { createRandom, shuffle } from './random.js';

export const SUITS = 4;
export const RANKS = 13;
export const CARDS = SUITS * RANKS;
export const COLS = 8;
export const ROWS = 6;
export const CELLS = COLS * ROWS;
export const FIELD_START = 46;

export const suitOf = (card) => Math.floor(card / RANKS);
export const rankOf = (card) => card % RANKS;
export const isRed = (card) => suitOf(card) === 1 || suitOf(card) === 2;
export const cardOf = (suit, rank) => suit * RANKS + rank;

export const rowOf = (cell) => Math.floor(cell / COLS);
export const colOf = (cell) => cell % COLS;

// セルの上下左右のセル（盤の内側だけ。盤は横 cols × 縦 rows。遊び方の図が小さな盤でも使えるように、大きさを渡せる）
export function neighborsOf(cell, cols = COLS, rows = ROWS) {
    const r = Math.floor(cell / cols);
    const c = cell % cols;
    const list = [];
    if (r > 0) list.push(cell - cols);
    if (r < rows - 1) list.push(cell + cols);
    if (c > 0) list.push(cell - 1);
    if (c < cols - 1) list.push(cell + 1);
    return list;
}

export const NEIGHBORS = Array.from({ length: CELLS }, (_, cell) => neighborsOf(cell));

// field（セルごとの札。空きは null）の cell が、空きに接している札か
export const freeIn = (field, cell, cols = COLS, rows = ROWS) => field[cell] !== null && neighborsOf(cell, cols, rows).some(n => field[n] === null);

// 同じ問題の候補を順に作るためのシード（base と番号から決まる。解ける配置を探すときに使う）
export function mixSeed(base, index) {
    let h = (base ^ Math.imul(index + 1, 0x9E3779B1)) >>> 0;
    h = Math.imul(h ^ (h >>> 16), 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 0xC2B2AE35) >>> 0;
    return (h ^ (h >>> 16)) >>> 0;
}

// 文字列（日付など）からシードを作る
export function seedFromText(text) {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0;
    return h >>> 0;
}

// 配る：52枚を混ぜ、FIELD_START 枚を場のランダムなセルに置き、残りを山札にする
export function createGame({ seed }) {
    const random = createRandom(seed);
    const deck = shuffle(Array.from({ length: CARDS }, (_, i) => i), random);
    const cells = shuffle(Array.from({ length: CELLS }, (_, i) => i), random).slice(0, FIELD_START);
    const field = new Array(CELLS).fill(null);
    cells.forEach((cell, i) => { field[cell] = deck[i]; });
    return {
        seed: seed >>> 0,
        field, // セルごとの札（空きは null）
        stock: deck.slice(FIELD_START), // 最後の要素が一番上（今の札）
        commands: [],
        won: false
    };
}

export const cloneGame = (game) => ({ ...game, field: game.field.slice(), stock: game.stock.slice(), commands: game.commands.slice() });

// 今の札（山札の一番上）。なければ undefined
export const currentCard = (game) => game.stock[game.stock.length - 1];

// 場の札の数
export const fieldCount = (game) => game.field.reduce((n, card) => n + (card === null ? 0 : 1), 0);

// 場のセル cell が、空きに接している札か
export const isFree = (game, cell) => freeIn(game.field, cell);

// 場の空きのセル
export const emptyCells = (game) => game.field.reduce((list, card, cell) => (card === null ? [...list, cell] : list), []);

// 動かせない理由（動かせるなら null）
export function commandError(game, command) {
    if (game.won) return '上がっています';
    const { type } = command ?? {};
    const validCell = (cell) => Number.isInteger(cell) && cell >= 0 && cell < CELLS;
    if (type === 'pair') {
        const { a, b } = command;
        if (!validCell(a) || !validCell(b) || a >= b) return '場所が正しくありません';
        if (game.field[a] === null || game.field[b] === null) return '札がありません';
        if (rankOf(game.field[a]) !== rankOf(game.field[b])) return '同じ数字ではありません';
        if (!isFree(game, a) || !isFree(game, b)) return '空きに接していない札は取れません';
        return null;
    }
    if (type === 'take') {
        const { cell } = command;
        const card = currentCard(game);
        if (card === undefined) return '山札がありません';
        if (!validCell(cell) || game.field[cell] === null) return '札がありません';
        if (rankOf(game.field[cell]) !== rankOf(card)) return '同じ数字ではありません';
        if (!isFree(game, cell)) return '空きに接していない札は取れません';
        return null;
    }
    if (type === 'place') {
        const { cell } = command;
        if (currentCard(game) === undefined) return '山札がありません';
        if (!validCell(cell)) return '場所が正しくありません';
        if (game.field[cell] !== null) return '空きではありません';
        return null;
    }
    return '操作が正しくありません';
}

/**
 * 操作を1つ適用する（game を書き換える）
 * 返り値：{ ok: true, events } か { ok: false, error }
 * events：{ type: 'pair', cards: [札, 札], cells: [a, b] } | { type: 'take', cards: [今の札, 場の札], cell } | { type: 'place', card, cell } | { type: 'win' }
 */
export function applyCommand(game, command) {
    const error = commandError(game, command);
    if (error) return { ok: false, error };
    const events = [];
    if (command.type === 'pair') {
        const { a, b } = command;
        events.push({ type: 'pair', cards: [game.field[a], game.field[b]], cells: [a, b] });
        game.field[a] = null;
        game.field[b] = null;
        game.commands.push({ type: 'pair', a, b });
    } else if (command.type === 'take') {
        const { cell } = command;
        const current = game.stock.pop();
        events.push({ type: 'take', cards: [current, game.field[cell]], cell });
        game.field[cell] = null;
        game.commands.push({ type: 'take', cell });
    } else {
        const { cell } = command;
        const card = game.stock.pop();
        game.field[cell] = card;
        events.push({ type: 'place', card, cell });
        game.commands.push({ type: 'place', cell });
    }
    if (!game.stock.length && game.field.every(card => card === null)) {
        game.won = true;
        events.push({ type: 'win' });
    }
    return { ok: true, events };
}

// 場の札を2枚取る操作（a・b はどちらの順でもよい）
export const pairCommand = (a, b) => ({ type: 'pair', a: Math.min(a, b), b: Math.max(a, b) });

// シードと操作の列から局面を再現する（正しくない操作があれば投げる）
export function replay({ seed, commands = [] }) {
    const game = createGame({ seed });
    for (const command of commands) {
        const result = applyCommand(game, command);
        if (!result.ok) throw new Error(`再現できない操作: ${JSON.stringify(command)}（${result.error}）`);
    }
    return game;
}

// 元に戻す：最後の操作を除いた局面（戻すものがなければ null）
export function undo(game) {
    if (!game.commands.length) return null;
    return replay({ seed: game.seed, commands: game.commands.slice(0, -1) });
}

// 場の札のうち、取れるペア（どちらも空きに接している同じ数字）の一覧
export function freePairs(game) {
    const byRank = new Map();
    for (let cell = 0; cell < CELLS; cell++) {
        if (!isFree(game, cell)) continue;
        const rank = rankOf(game.field[cell]);
        if (!byRank.has(rank)) byRank.set(rank, []);
        byRank.get(rank).push(cell);
    }
    const pairs = [];
    for (const cells of byRank.values()) {
        for (let i = 0; i < cells.length; i++) for (let j = i + 1; j < cells.length; j++) pairs.push(pairCommand(cells[i], cells[j]));
    }
    return pairs;
}

// 今できる操作の一覧
export function legalCommands(game) {
    const commands = [];
    if (game.won) return commands;
    const card = currentCard(game);
    if (card !== undefined) {
        for (let cell = 0; cell < CELLS; cell++) {
            if (game.field[cell] !== null && rankOf(game.field[cell]) === rankOf(card) && isFree(game, cell)) commands.push({ type: 'take', cell });
        }
    }
    commands.push(...freePairs(game));
    if (card !== undefined) {
        for (let cell = 0; cell < CELLS; cell++) if (game.field[cell] === null) commands.push({ type: 'place', cell });
    }
    return commands;
}
