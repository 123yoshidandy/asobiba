/**
 * フリーセルのルール（DOM に触れない。乱数は、問題の番号から決まるものだけ）
 *
 * カードは 0〜51 の整数：スートは Math.floor(card / 13)（0 スペード・1 ハート・2 ダイヤ・3 クラブ）、ランクは card % 13（0 が A、12 が K）
 * 場所の名前：'c0'〜'c3' フリーセル・'f0'〜'f3' 組札（スートごと）・'t0'〜't7' 場の列
 *   行き先の 'c' は空いているフリーセルの左から、'f' はその札のスートの組札
 * 操作（command）はすべて applyCommand に通す：
 *   { type: 'move', from, to, count }   from の上から count 枚を to へ動かす（2枚以上は、列から列へだけ）
 * 操作のあと、もう場で使わない札（安全な札）は、自動で組札へ上がる（autoMoves）
 * 遊び方の違い（どちらも指定がなければ今までの決まり）：sameSuit は同じマークだけ重ねる（ベイカーズゲーム）、cells はフリーセルの数（2・3・4）
 * eightOff はエイト・オフ：置き場が8つで、始めから左の4つに1枚ずつ入っている。同じマークだけ重ね、空いた列には K だけ置ける
 * 局面は、問題の番号・遊び方・操作の列から再現できる（replay）。「元に戻す」は、最後の操作を除いて再現する
 */

import { hashSeed } from './random.js';

export const SUITS = 4;
export const RANKS = 13;
export const COLUMNS = 8;
export const CELLS = 4;
export const CELL_CHOICES = [4, 3, 2];
export const EIGHT_CELLS = 8; // エイト・オフの置き場の数（始めに入っている札は EIGHT_DEALT 枚）
export const EIGHT_DEALT = 4;
export const KING = RANKS - 1;
export const cellsOf = (value) => (CELL_CHOICES.includes(Number(value)) ? Number(value) : CELLS);
// 遊び方の名前（記録の行の鍵）。今までの決まりは 'color-4'
export const variantId = ({ sameSuit = false, cells = CELLS, eightOff = false } = {}) => eightOff ? 'eightoff' : `${sameSuit ? 'suit' : 'color'}-${cellsOf(cells)}`;
export const DEFAULT_VARIANT = 'color-4';
// 画面に出す短い名前（今までの決まりは空）
export const variantLabel = ({ sameSuit = false, cells = CELLS, eightOff = false } = {}) => eightOff ? 'エイト・オフ' : [sameSuit && 'ベイカーズ', cellsOf(cells) !== CELLS && `セル${cells}`].filter(Boolean).join('・');
export const CARDS = SUITS * RANKS;
export const MAX_NUMBER = 1000000; // 問題の番号は 1〜

export const suitOf = (card) => Math.floor(card / RANKS);
export const rankOf = (card) => card % RANKS;
export const isRed = (card) => suitOf(card) === 1 || suitOf(card) === 2;
export const cardOf = (suit, rank) => suit * RANKS + rank;

// 問題の番号を、1〜MAX_NUMBER の整数にそろえる（そろえられなければ null）
export function normalizeNumber(value) {
    const number = typeof value === 'string' && value.trim() !== '' ? Number(value.trim()) : value;
    return Number.isInteger(number) && number >= 1 && number <= MAX_NUMBER ? number : null;
}

// seed から問題の番号（1〜MAX_NUMBER）
export const numberOfDeal = (seed) => ((seed >>> 0) % MAX_NUMBER) + 1;

// 場の列で、card を below の上（手前）に重ねられるか：色が違い（sameSuit なら同じマークで）、ランクが1つ小さい
export const stacksOn = (card, below, sameSuit = false) => (sameSuit ? suitOf(card) === suitOf(below) : isRed(card) !== isRed(below)) && rankOf(card) + 1 === rankOf(below);

// 候補を順に作るための混ぜ合わせ（base と番号から決まる。解ける問題を探すときに使う）
export function mixSeed(base, index) {
    let h = (base ^ Math.imul(index + 1, 0x9E3779B1)) >>> 0;
    h = Math.imul(h ^ (h >>> 16), 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 0xC2B2AE35) >>> 0;
    return (h ^ (h >>> 16)) >>> 0;
}

// 文字列（日付など）からシードを作る
export const seedFromText = (text) => hashSeed(text);

/**
 * 問題の番号から、8列の配り方を決める（下から上の順の配列を8つ）
 * 広く使われている番号の付け方（線形合同法で1枚ずつ選び、左の列から順に配る）に合わせた。同じ番号なら、いつも同じ配り方になる
 */
export function deal(number) {
    // 並びは A♣ A♦ A♥ A♠ 2♣ … の順（ここのスートの番号に直す：♣3・♦2・♥1・♠0）
    const deck = Array.from({ length: CARDS }, (_, i) => cardOf(3 - (i % 4), Math.floor(i / 4)));
    const columns = Array.from({ length: COLUMNS }, () => []);
    let state = number;
    for (let i = 0; i < CARDS; i++) {
        state = (state * 214013 + 2531011) % 2147483648;
        const j = Math.floor(state / 65536) % (CARDS - i);
        columns[i % COLUMNS].push(deck[j]);
        deck[j] = deck[CARDS - 1 - i];
    }
    return columns;
}

// ---- 局面の中身（ソルバーと共通。場所は数で持つ：0〜3 フリーセル・4〜7 組札・8〜15 場の列） ----

export const CELL0 = 0;
// 置き場の番号は、一番多いエイト・オフの数だけ取る
export const FOUND0 = EIGHT_CELLS;
export const COL0 = EIGHT_CELLS + SUITS;
const PLACE_NAMES = [
    ...Array.from({ length: EIGHT_CELLS }, (_, i) => `c${i}`),
    ...Array.from({ length: SUITS }, (_, i) => `f${i}`),
    ...Array.from({ length: COLUMNS }, (_, i) => `t${i}`)
];
export const placeName = (index) => PLACE_NAMES[index];
export const placeIndex = (name) => PLACE_NAMES.indexOf(name);
const isCell = (place) => place >= CELL0 && place < FOUND0;
const isFoundation = (place) => place >= FOUND0 && place < COL0;
const isColumn = (place) => place >= COL0 && place < COL0 + COLUMNS;

export const emptyCells = (state) => state.cells.reduce((n, card) => n + (card < 0 ? 1 : 0), 0);
export const emptyColumns = (state) => state.cols.reduce((n, col) => n + (col.length ? 0 : 1), 0);

/**
 * まとめて動かせる枚数：(空きのフリーセル + 1) × 2^(空きの列)
 * 1枚ずつ、空きのフリーセルと空きの列を使って運ぶのと同じ。行き先が空きの列なら、その列は数えない
 */
export function maxMovable(state, toEmptyColumn = false) {
    // エイト・オフは、空いた列に K しか置けないので、空いた列は運ぶ助けにならない
    if (state.eightOff) return emptyCells(state) + 1;
    const columns = emptyColumns(state) - (toEmptyColumn ? 1 : 0);
    return (emptyCells(state) + 1) * 2 ** Math.max(0, columns);
}

// 列の上から、順に重なっている枚数（重ねられる条件のまま、1つずつ小さくなる）
export function runLength(col, sameSuit = false) {
    let n = col.length ? 1 : 0;
    while (n < col.length && stacksOn(col[col.length - n], col[col.length - n - 1], sameSuit)) n++;
    return n;
}

// 確かめずに動かす（state を書き換える）
export function moveCards(state, from, to, count) {
    let cards;
    if (isCell(from)) {
        cards = [state.cells[from - CELL0]];
        state.cells[from - CELL0] = -1;
    } else {
        cards = state.cols[from - COL0].splice(-count);
    }
    if (isCell(to)) state.cells[to - CELL0] = cards[0];
    else if (isFoundation(to)) state.found[to - FOUND0]++;
    else state.cols[to - COL0].push(...cards);
    return cards;
}

// どの列も、下から上へ小さくなる順に並んでいるか（こうなれば、あとは上げるだけ）
function allSorted(state) {
    for (const col of state.cols) {
        for (let i = 1; i < col.length; i++) if (rankOf(col[i]) > rankOf(col[i - 1])) return false;
    }
    return true;
}

// card を組札へ上げても困らないか：A と 2、または、色の違う1つ小さい札が2枚とも組札に上がっている
// 同じマークだけ重ねるときは、下に来る札（同じマークの1つ小さい札）がもう組札にあるので、いつでも安全
function isSafe(state, card) {
    if (state.sameSuit) return true;
    const rank = rankOf(card);
    if (rank <= 1) return true;
    const suit = suitOf(card);
    const others = suit === 0 || suit === 3 ? [1, 2] : [0, 3];
    return state.found[others[0]] >= rank && state.found[others[1]] >= rank;
}

/**
 * 安全な札を、自動で組札へ上げる（state を書き換える）。上げた札を out に { card, from, to } で足す
 * どの列も順に並んだら、残りもすべて上げる
 */
export function autoMoves(state, out = null) {
    let moved = true;
    let sorted = null;
    while (moved) {
        moved = false;
        for (let place = CELL0; place < COL0 + COLUMNS; place++) {
            if (isFoundation(place)) continue;
            let card;
            if (isCell(place)) card = state.cells[place - CELL0];
            else {
                const col = state.cols[place - COL0];
                card = col.length ? col[col.length - 1] : -1;
            }
            if (card === undefined || card < 0 || state.found[suitOf(card)] !== rankOf(card)) continue;
            if (!isSafe(state, card)) {
                sorted ??= allSorted(state);
                if (!sorted) continue;
            }
            const to = FOUND0 + suitOf(card);
            moveCards(state, place, to, 1);
            out?.push({ card, from: placeName(place), to: placeName(to) });
            moved = true;
            sorted = null;
        }
    }
}

export const isWon = (state) => state.found.every(n => n === RANKS);

// ---- ゲーム ----

export function createGame({ number, sameSuit = false, cells = CELLS, eightOff = false }) {
    const game = {
        number,
        sameSuit: eightOff === true || sameSuit === true,
        ...(eightOff === true && { eightOff: true }),
        cells: new Array(eightOff === true ? EIGHT_CELLS : cellsOf(cells)).fill(-1),
        found: new Array(SUITS).fill(0), // スートごとの枚数（次に置けるランクでもある）
        cols: deal(number), // 最後の要素が一番上（手前）
        commands: [],
        won: false
    };
    // エイト・オフ：同じ配り方の、左の4列の一番上を置き場へ移す（どの列も6枚になる）
    if (eightOff === true) for (let i = 0; i < EIGHT_DEALT; i++) game.cells[i] = game.cols[i].pop();
    // 配ったときに一番上にある A などは、はじめから上げておく
    autoMoves(game);
    return game;
}

export const cloneState = (state) => ({ sameSuit: state.sameSuit === true, ...(state.eightOff && { eightOff: true }), cells: state.cells.slice(), found: state.found.slice(), cols: state.cols.map(col => col.slice()) });

// from の上から count 枚（下から上の順）。取れなければ null
export function cardsAt(game, from, count = 1) {
    const place = placeIndex(from);
    if (!Number.isInteger(count) || count < 1 || place < 0) return null;
    if (isCell(place)) return count === 1 && game.cells[place - CELL0] >= 0 ? [game.cells[place - CELL0]] : null;
    if (isColumn(place)) {
        const col = game.cols[place - COL0];
        return count <= col.length ? col.slice(-count) : null;
    }
    return null;
}

// 行き先の名前を、数の場所に直す（'c' は空きのフリーセルの左から、'f' は札のスートの組札）。なければ -1
function resolveTarget(game, to, card) {
    if (to === 'c') {
        const index = game.cells.indexOf(-1);
        return index < 0 ? -1 : CELL0 + index;
    }
    if (to === 'f') return FOUND0 + suitOf(card);
    return placeIndex(to);
}

export const limitMessage = (max) => `まとめて動かせるのは${max}枚までです`;

// 動かせない理由（動かせるなら null）
export function moveError(game, { from, to, count = 1 }) {
    if (game.won) return '上がっています';
    if (typeof from !== 'string' || typeof to !== 'string') return '場所が正しくありません';
    const cards = cardsAt(game, from, count);
    if (!cards) return '動かせる札がありません';
    const source = placeIndex(from);
    if (isColumn(source) && runLength(game.cols[source - COL0], game.sameSuit) < count) return '順に重なった札だけ、まとめて動かせます';
    if (to === 'c' && !game.cells.includes(-1)) return 'フリーセルが空いていません';
    const target = resolveTarget(game, to, cards[0]);
    if (target < 0 || target === source) return '場所が正しくありません';
    if (isCell(target)) {
        if (target - CELL0 >= game.cells.length) return '場所が正しくありません';
        if (isCell(source)) return 'フリーセルどうしは動かせません';
        if (count !== 1) return 'フリーセルには1枚ずつ置きます';
        return game.cells[target - CELL0] < 0 ? null : 'フリーセルが空いていません';
    }
    if (isFoundation(target)) {
        if (count !== 1) return '組札には1枚ずつ置きます';
        if (target - FOUND0 !== suitOf(cards[0])) return 'スートが違います';
        return game.found[suitOf(cards[0])] === rankOf(cards[0]) ? null : '組札は A から順に置きます';
    }
    const col = game.cols[target - COL0];
    if (col.length && !stacksOn(cards[0], col[col.length - 1], game.sameSuit)) return game.sameSuit ? '同じマークの、1つ小さい札だけ重ねられます' : '色が違う、1つ小さい札だけ重ねられます';
    if (game.eightOff && !col.length && rankOf(cards[0]) !== KING) return 'エイト・オフの空いた列には、K だけ置けます';
    const max = maxMovable(game, !col.length);
    return count <= max ? null : limitMessage(max);
}

/**
 * 操作を1つ適用する（game を書き換える）
 * 返り値：{ ok: true, events } か { ok: false, error }
 * events：{ type: 'move', cards, from, to } | { type: 'auto', card, from, to }（自動で上がった札） | { type: 'win' }
 */
export function applyCommand(game, command) {
    if (command?.type !== 'move') return { ok: false, error: '操作が正しくありません' };
    const count = command.count ?? 1;
    const error = moveError(game, { ...command, count });
    if (error) return { ok: false, error };
    const source = placeIndex(command.from);
    const target = resolveTarget(game, command.to, cardsAt(game, command.from, count)[0]);
    const cards = moveCards(game, source, target, count);
    const events = [{ type: 'move', cards, from: command.from, to: placeName(target) }];
    const autos = [];
    autoMoves(game, autos);
    autos.forEach(auto => events.push({ type: 'auto', ...auto }));
    game.commands.push({ type: 'move', from: command.from, to: placeName(target), count });
    if (isWon(game)) {
        game.won = true;
        events.push({ type: 'win' });
    }
    return { ok: true, events };
}

// 問題の番号と操作の列から局面を再現する（正しくない操作があれば投げる）
export function replay({ number, sameSuit, cells, eightOff, commands = [] }) {
    const game = createGame({ number, sameSuit, cells, eightOff });
    for (const command of commands) {
        const result = applyCommand(game, command);
        if (!result.ok) throw new Error(`再現できない操作: ${JSON.stringify(command)}（${result.error}）`);
    }
    return game;
}

// 元に戻す：最後の操作を除いた局面（戻すものがなければ null）
export function undo(game) {
    if (!game.commands.length) return null;
    return replay({ number: game.number, sameSuit: game.sameSuit, cells: game.cells.length, eightOff: game.eightOff, commands: game.commands.slice(0, -1) });
}

// 今できる操作の一覧
export function legalCommands(game) {
    const commands = [];
    if (game.won) return commands;
    const sources = [];
    game.cells.forEach((card, i) => {
        if (card >= 0) sources.push({ from: `c${i}`, max: 1 });
    });
    game.cols.forEach((col, i) => {
        if (col.length) sources.push({ from: `t${i}`, max: runLength(col, game.sameSuit) });
    });
    for (const { from, max } of sources) {
        for (const to of ['f', 'c']) {
            if (!moveError(game, { from, to, count: 1 })) commands.push({ type: 'move', from, to, count: 1 });
        }
        for (let count = 1; count <= max; count++) {
            for (let j = 0; j < COLUMNS; j++) {
                const command = { type: 'move', from, to: `t${j}`, count };
                if (!moveError(game, command)) commands.push(command);
            }
        }
    }
    return commands;
}

/**
 * 札を押したときの行き先（from の上から count 枚）。なければ null
 * 1枚なら組札を先に見る。次に、重ねられる列（札のある列）、空いた列、フリーセルの順
 * 列の札をすべて空いた列へ移すだけの手は選ばない
 */
export function tapCommand(game, from, count = 1) {
    if (!cardsAt(game, from, count)) return null;
    if (count === 1 && !moveError(game, { from, to: 'f', count })) return { type: 'move', from, to: 'f', count };
    let empty = null;
    for (let j = 0; j < COLUMNS; j++) {
        const command = { type: 'move', from, to: `t${j}`, count };
        if (moveError(game, command)) continue;
        if (game.cols[j].length) return command;
        empty ??= command;
    }
    const source = placeIndex(from);
    if (empty && !(isColumn(source) && game.cols[source - COL0].length === count)) return empty;
    if (count === 1 && !moveError(game, { from, to: 'c', count })) return { type: 'move', from, to: 'c', count };
    return null;
}
