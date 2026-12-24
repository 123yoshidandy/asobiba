/**
 * モンテカルロ（トランプの1人用ソリティア）のルール（DOM に触れない。乱数はシード付きだけ）
 *
 * カードは 0〜51 の整数：スートは Math.floor(card / 13)（0 スペード・1 ハート・2 ダイヤ・3 クラブ）、ランクは card % 13（0 が A、12 が K）
 * 52枚から25枚を5×5に並べる（場）。残りの27枚が山札
 * 場の番号は 0〜24（左上から右へ、上の行から順）。番号 n の札は、行 floor(n / 5)・列 n % 5
 * 隣り合う（縦・横・斜めの8方向）同じ数字の2枚を取り除く。取り除いたら、残りの札を左上へ詰めて（並びの順は変えない）、
 * 空いた場所へ山札の札を順に補充する。山札がなくなったら、補充はしない（場の終わりのほうが空く）
 * 場の札をすべて取れば上がり。取れる組がなくなったら行き詰まり（めくり直しも、並べ替えもない）
 * 操作（command）はすべて applyCommand に通す：
 *   { type: 'remove', a, b }    場の番号 a と b の2枚を取る（a < b）
 * 局面は、シードと操作の列から再現できる（replay）。「元に戻す」は、最後の操作を除いて再現する
 */

import { createRandom, hashSeed, shuffle } from './random.js';

export const SUITS = 4;
export const RANKS = 13;
export const COLS = 5;
export const ROWS = 5;
export const SLOTS = COLS * ROWS; // 25
export const DECK = SUITS * RANKS; // 52

export const suitOf = (card) => Math.floor(card / RANKS);
export const rankOf = (card) => card % RANKS;
export const isRed = (card) => suitOf(card) === 1 || suitOf(card) === 2;
export const cardOf = (suit, rank) => suit * RANKS + rank;

export const slotRow = (index) => Math.floor(index / COLS);
export const slotCol = (index) => index % COLS;
export const slotIndex = (row, col) => row * COLS + col;

// 場の2か所が隣り合うか（縦・横・斜め。同じ場所は隣ではない）
export const isAdjacent = (a, b) => a !== b
    && Number.isInteger(a) && Number.isInteger(b) && a >= 0 && b >= 0 && a < SLOTS && b < SLOTS
    && Math.abs(slotRow(a) - slotRow(b)) <= 1 && Math.abs(slotCol(a) - slotCol(b)) <= 1;

// 同じ問題の候補を順に作るためのシード（base と番号から決まる。解ける配置を探すときに使う）
export function mixSeed(base, index) {
    let h = (base ^ Math.imul(index + 1, 0x9E3779B1)) >>> 0;
    h = Math.imul(h ^ (h >>> 16), 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 0xC2B2AE35) >>> 0;
    return (h ^ (h >>> 16)) >>> 0;
}

// 文字列（日付など）からシードを作る
export const seedFromText = (text) => hashSeed(text);

// 配る：先頭の25枚を場に並べ、残りの27枚が山札
export function createGame({ seed }) {
    const deck = shuffle(Array.from({ length: DECK }, (_, i) => i), createRandom(seed));
    return {
        seed: seed >>> 0,
        grid: deck.splice(0, SLOTS), // 場。空いた場所は -1
        stock: deck.reverse(), // 最後の要素が一番上（次に補充する札）
        commands: [],
        won: false
    };
}

export const cloneGame = (game) => ({
    ...game,
    grid: game.grid.slice(),
    stock: game.stock.slice(),
    commands: game.commands.map(command => ({ ...command }))
});

// 場にある札の数・山札の数・残りの札（場＋山札）の数・取った札の数
export const gridCount = (game) => game.grid.filter(card => card >= 0).length;
export const remaining = (game) => gridCount(game) + game.stock.length;
export const removedCount = (game) => DECK - remaining(game);

// 場の番号の札（空き・範囲の外は null）
export const cardAt = (game, index) => (Number.isInteger(index) && index >= 0 && index < SLOTS && game.grid[index] >= 0 ? game.grid[index] : null);

// 取れない理由（取れるなら null）
export function removeError(game, { a, b }) {
    if (game.won) return '上がっています';
    const first = cardAt(game, a);
    const second = cardAt(game, b);
    if (first === null || second === null) return '札がありません';
    if (a === b) return '同じ札です';
    if (!isAdjacent(a, b)) return '隣り合っていません（縦・横・斜めに隣り合う2枚を選びます）';
    return rankOf(first) === rankOf(second) ? null : '数字が違います';
}

// 2枚を取って、左上へ詰め、山札から補充したあとの場（game は書き換えない）
function compact(grid, stock, a, b) {
    const next = grid.filter((card, index) => card >= 0 && index !== a && index !== b);
    const rest = stock.slice();
    while (next.length < SLOTS && rest.length) next.push(rest.pop());
    while (next.length < SLOTS) next.push(-1);
    return { grid: next, stock: rest };
}

/**
 * 操作を1つ適用する（game を書き換える）
 * 返り値：{ ok: true, events } か { ok: false, error }
 * events：{ type: 'remove', cards, places } | { type: 'win' }
 */
export function applyCommand(game, command) {
    if (command?.type !== 'remove') return { ok: false, error: '操作が正しくありません' };
    const a = Math.min(command.a, command.b);
    const b = Math.max(command.a, command.b);
    const error = removeError(game, { a, b });
    if (error) return { ok: false, error };
    const cards = [game.grid[a], game.grid[b]];
    const next = compact(game.grid, game.stock, a, b);
    game.grid = next.grid;
    game.stock = next.stock;
    game.commands.push({ type: 'remove', a, b });
    const events = [{ type: 'remove', cards, places: [a, b] }];
    if (game.grid.every(card => card < 0)) {
        game.won = true;
        events.push({ type: 'win' });
    }
    return { ok: true, events };
}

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

// 今できる操作の一覧（隣り合う同じ数字の組。a < b の順）
export function legalCommands(game) {
    const commands = [];
    if (game.won) return commands;
    for (let a = 0; a < SLOTS; a++) {
        if (game.grid[a] < 0) continue;
        for (let b = a + 1; b < SLOTS; b++) {
            if (game.grid[b] >= 0 && isAdjacent(a, b) && rankOf(game.grid[a]) === rankOf(game.grid[b])) commands.push({ type: 'remove', a, b });
        }
    }
    return commands;
}

// 動かせる手がない（上がっていないのに、取れる組がない）
export const isStuck = (game) => !game.won && legalCommands(game).length === 0;

// 場の番号 index の札と組にして取れる、相手の場の番号の集合（選んだ札の相手を示すのに使う）
export function partnerSlots(game, index) {
    const set = new Set();
    for (const { a, b } of legalCommands(game)) {
        if (a === index) set.add(b);
        else if (b === index) set.add(a);
    }
    return set;
}

// いま取れる組になっている場の番号の集合（画面で、取れる札を示すのに使う）
export function pairedSlots(game) {
    const set = new Set();
    for (const { a, b } of legalCommands(game)) {
        set.add(a);
        set.add(b);
    }
    return set;
}
