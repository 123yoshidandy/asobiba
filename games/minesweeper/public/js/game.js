/**
 * マインスイーパーのルール（DOM に触れない。乱数はシード付きだけ）
 *
 * マスは 0〜(cols*rows-1) の整数（行 * cols + 列）。盤は level（初級・中級・上級）で決まる
 * 変わった盤（どちらも別々に選べる。省くと今までの盤）：
 *   torus  端がつながる（左右・上下の端どうしもとなり）
 *   hex    六角の盤。となりは最大6マス（奇数の行が半マス右にずれる並び）。torus とは一緒に選べない（hex を優先する）
 *   multi  1マスに地雷が最大3個。数字はまわりの地雷の合計。旗は 1・2・3 の個数を持つ
 *   path   道をたどる。左上から右下まで進む（path.js）。ほかの変え方とは一緒に選べない（path を優先する）
 *   liar   うそつき。数字はどれも本当の数の +1 か -1（本当が 0 のマスは 1）。まわりを一度には開けられない。ほかの変え方とは一緒に選べない
 *          numbers は見える数字、truth は本当の数（0 の所は、今までどおりまとめて開く）
 * 地雷の置き方は layout（シード）と、最初に開けたマス（start）で決まる。start とそのまわり8マスには地雷を置かない
 *   （六角の盤は、そのマスのとなり6マス）
 *   ふつうのゲーム：最初に開けたマスが start になる（それまで地雷はない。最初の1手で地雷を踏まない）
 *   今日の問題など：作るときに start を渡し、そのマスを開けた状態で始める
 * 操作（command）はすべて applyCommand に通す：
 *   { type: 'open', i, layout? }   マスを開く。最初の1手だけ、地雷の置き方のシード layout を添えられる（省くと game.seed）
 *   { type: 'mark', i, mark }      印を付ける・外す（0 なし・1 旗・2 はてな）
 *   { type: 'chord', i }           数字のマスのまわりを一度に開ける（まわりの旗の数が数字と同じときだけ）
 * 局面は、シード・level・start・layout・操作の列から再現できる（replay）。「元に戻す」は、最後の操作を除いて再現する
 */

import { createRandom, hashSeed, shuffle } from './random.js';
import { buildPath, frontierOf, reachFrom } from './path.js';

export const LEVELS = {
    beginner: { id: 'beginner', label: '初級', cols: 9, rows: 9, mines: 10 },
    intermediate: { id: 'intermediate', label: '中級', cols: 16, rows: 16, mines: 40 },
    expert: { id: 'expert', label: '上級', cols: 30, rows: 16, mines: 99 }
};
export const LEVEL_IDS = Object.keys(LEVELS);
export const normalizeLevel = (id) => (Object.hasOwn(LEVELS, id) ? id : 'beginner');

export const MARK_NONE = 0;
export const MARK_FLAG = 1;
export const MARK_QUESTION = 2;
export const MARK_FLAG2 = 3; // 地雷2個の旗（multi だけ）
export const MARK_FLAG3 = 4; // 地雷3個の旗（multi だけ）
export const MULTI_MAX = 3;
// multi の地雷の総数（地雷のあるマスの数が、今までと同じくらいになるようにする）
export const MULTI_MINES = { beginner: 16, intermediate: 64, expert: 158 };
// 道をたどる盤の地雷の総数
export const PATH_MINES = { beginner: 18, intermediate: 58, expert: 108 };

// うそつきの盤の地雷の総数（上級は、運に頼らず解ける盤が見つかるように少なくする）
export const LIAR_MINES = { beginner: 10, intermediate: 40, expert: 75 };

// 旗が数える地雷の数（旗でなければ 0）
export const flagValue = (mark) => (mark === MARK_FLAG ? 1 : mark === MARK_FLAG2 ? 2 : mark === MARK_FLAG3 ? 3 : 0);
export const isFlag = (mark) => flagValue(mark) > 0;

export const totalMines = (level, multi = false, path = false, liar = false) => {
    const id = normalizeLevel(level);
    if (path) return PATH_MINES[id];
    if (liar) return LIAR_MINES[id];
    return multi ? MULTI_MINES[id] : LEVELS[id].mines;
};

// 変わった盤の呼び名（記録の区別と、画面の表示に使う。今までの盤は ''）
export const variantKey = ({ torus, hex, multi, path, liar } = {}) => (path ? 'path' : liar ? 'liar' : [hex ? 'hex' : torus && 'torus', multi && 'multi'].filter(Boolean).join('+'));
export const variantLabel = ({ torus, hex, multi, path, liar } = {}) => (path ? '道たどり' : liar ? 'うそつき' : [hex ? '六角' : torus && '端つながり', multi && '複数地雷'].filter(Boolean).join('・'));

// 同じ問題の候補を順に作るためのシード（base と番号から決まる。運に頼らず解ける盤を探すときに使う）
export function mixSeed(base, index) {
    let h = (base ^ Math.imul(index + 1, 0x9E3779B1)) >>> 0;
    h = Math.imul(h ^ (h >>> 16), 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 0xC2B2AE35) >>> 0;
    return (h ^ (h >>> 16)) >>> 0;
}

// 文字列（日付など）からシードを作る
export const seedFromText = (text) => hashSeed(text);

// 盤の形ごとの、となりの向き（[横, 縦]）。六角は、行の偶数・奇数で斜めの向きが変わる
const SQUARE_STEPS = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];
const HEX_STEPS = [
    [[-1, -1], [0, -1], [-1, 0], [1, 0], [-1, 1], [0, 1]], // 偶数の行
    [[0, -1], [1, -1], [-1, 0], [1, 0], [0, 1], [1, 1]] // 奇数の行
];
const stepsOf = (y, hex) => (hex ? HEX_STEPS[y % 2] : SQUARE_STEPS);

// 盤の大きさと形ごとの、各マスのとなり。同じ盤では使い回す
const NEIGHBOR_CACHE = new Map();
export function neighborsOf(cols, rows, torus = false, hex = false) {
    const key = `${cols}x${rows}${torus ? 't' : ''}${hex ? 'h' : ''}`;
    let table = NEIGHBOR_CACHE.get(key);
    if (!table) {
        table = [];
        for (let y = 0; y < rows; y++) {
            for (let x = 0; x < cols; x++) {
                const list = [];
                for (const [dx, dy] of stepsOf(y, hex)) {
                    const nx = torus ? (x + dx + cols) % cols : x + dx;
                    const ny = torus ? (y + dy + rows) % rows : y + dy;
                    if (nx >= 0 && nx < cols && ny >= 0 && ny < rows) list.push(ny * cols + nx);
                }
                table.push(list);
            }
        }
        NEIGHBOR_CACHE.set(key, table);
    }
    return table;
}

// シードから決まる、盤の中のマス（今日の問題の、最初に開けるマスを決める）
export function randomCell(level, seed) {
    const { cols, rows } = LEVELS[normalizeLevel(level)];
    return Math.floor(createRandom(seed)() * cols * rows);
}

// 地雷の置き方（マスごとの地雷の数）。start とそのまわりには置かない。layout が同じなら、同じ置き方
export function makeMines(level, layout, start, { torus = false, multi = false, hex = false, liar = false } = {}) {
    const { cols, rows } = LEVELS[normalizeLevel(level)];
    const mines = totalMines(level, multi, false, liar);
    const nb = neighborsOf(cols, rows, torus, hex);
    const safe = new Set([start, ...nb[start]]);
    const pool = [];
    for (let i = 0; i < cols * rows; i++) if (!safe.has(i)) pool.push(i);
    const random = createRandom(layout);
    shuffle(pool, random);
    const out = new Array(cols * rows).fill(0);
    for (let k = 0, left = mines; left > 0; k++) {
        // multi は、1マスに 1個（50%）・2個（35%）・3個（15%）
        const roll = multi ? random() : 0;
        const value = Math.min(left, !multi || roll < 0.5 ? 1 : roll < 0.85 ? 2 : 3);
        out[pool[k]] = value;
        left -= value;
    }
    return out;
}

// 地雷の置き方から、各マスのとなりの地雷の数
export function countNumbers(cols, rows, mines, torus = false, hex = false) {
    const nb = neighborsOf(cols, rows, torus, hex);
    return mines.map((_, i) => nb[i].reduce((sum, j) => sum + mines[j], 0));
}

// うそつきの盤の、見える数字。置き方のシードで +1 か -1 が決まる（本当が 0 なら 1）
export function liarNumbers(truth, layout) {
    const random = createRandom(mixSeed(layout >>> 0, 9973));
    return truth.map(n => (n === 0 ? 1 : n + (random() < 0.5 ? -1 : 1)));
}

// 数字が 0 のマスをたどって開く。開いたマスの番号を返す（旗の付いたマスは開かない）
function flood(game, from, out) {
    const nb = neighborsOf(game.cols, game.rows, game.torus, game.hex);
    const stack = [from];
    while (stack.length) {
        const i = stack.pop();
        if (game.opened[i] || isFlag(game.marks[i]) || game.mines[i]) continue;
        game.opened[i] = 1;
        game.marks[i] = MARK_NONE;
        game.openedCount++;
        out.push(i);
        if ((game.truth ?? game.numbers)[i] === 0) for (const j of nb[i]) if (!game.opened[j]) stack.push(j);
    }
}

function placeMines(game, layout, start) {
    game.start = start;
    game.mines = makeMines(game.level, layout, start, game);
    game.numbers = countNumbers(game.cols, game.rows, game.mines, game.torus, game.hex);
    if (game.liar) {
        game.truth = game.numbers;
        game.numbers = liarNumbers(game.truth, layout);
    }
    game.safeTotal = game.mines.filter(m => !m).length;
    game.status = 'playing';
}

/**
 * 新しい局面。start を渡すと、そのマスを開けた状態で始まる（layout は地雷の置き方のシード。省くと seed）
 * start を渡さなければ、最初の open で地雷を置く（status は 'ready'）
 */
export function createGame({ seed, level = 'beginner', start = null, layout = null, torus = false, multi = false, hex = false, path = false, liar = false }) {
    const id = normalizeLevel(level);
    const { cols, rows } = LEVELS[id];
    if (path) [torus, multi, hex, liar] = [false, false, false, false];
    if (liar) [torus, multi, hex] = [false, false, false];
    const mines = totalMines(id, multi, path, liar);
    const cells = cols * rows;
    const game = {
        seed: seed >>> 0,
        level: id,
        cols,
        rows,
        mineCount: mines,
        torus: Boolean(torus) && !hex,
        hex: Boolean(hex),
        multi: Boolean(multi),
        path: Boolean(path),
        ...(liar ? { liar: true, truth: null } : {}),
        safeTotal: cells - mines, // 地雷でないマスの数（multi は、地雷を置くときに決まる）
        fixedStart: start, // 作るときに渡した start（ふつうのゲームは null）
        start: null, // 地雷を置くときの、最初に開けたマス
        layout: start === null ? null : (layout ?? seed) >>> 0,
        mines: null, // 地雷の置き方（最初の1手まで null）
        numbers: null, // となりの地雷の数
        opened: new Array(cells).fill(0),
        marks: new Array(cells).fill(MARK_NONE),
        openedCount: 0,
        status: 'ready', // 'ready'（地雷はまだない）・'playing'・'won'・'lost'
        lost: -1, // 地雷を踏んだマス
        commands: []
    };
    if (game.path) {
        const board = buildPath(id, game.seed);
        game.mines = board.mines.slice();
        game.numbers = countNumbers(cols, rows, game.mines);
        game.status = 'playing';
        for (const i of board.clues) game.opened[i] = 1; // 見せる数字は、0 でも広げない
        game.openedCount = board.clues.length;
    } else if (start !== null) {
        if (!Number.isInteger(start) || start < 0 || start >= cells) throw new Error('start が盤の外です');
        placeMines(game, game.layout, start);
        flood(game, start, []);
    }
    return game;
}

export const cloneGame = (game) => ({
    ...game,
    mines: game.mines && game.mines.slice(),
    numbers: game.numbers && game.numbers.slice(),
    ...(game.truth ? { truth: game.truth.slice() } : {}),
    opened: game.opened.slice(),
    marks: game.marks.slice(),
    commands: game.commands.slice()
});

// 道をたどる盤で、次に開けられるマス（道のとなりの閉じたマス）
export const frontier = (game) => frontierOf(game.cols, game.rows, (i) => game.opened[i] === 1);
// 道（左上から、開いたマスがたてよこに続いた所）
export const walked = (game) => reachFrom(game.cols, game.rows, (i) => game.opened[i] === 1);

const isCell = (game, i) => Number.isInteger(i) && i >= 0 && i < game.cols * game.rows;

// 操作が通らない理由（通るなら null）
export function commandError(game, command) {
    if (!command || typeof command !== 'object') return '操作の形が正しくありません';
    if (game.status === 'won' || game.status === 'lost') return 'ゲームは終わっています';
    if (!isCell(game, command.i)) return 'マスが盤の外です';
    const { i } = command;
    switch (command.type) {
        case 'open':
            if (game.opened[i]) return 'もう開いています';
            if (isFlag(game.marks[i])) return '旗が立っています';
            if (game.path && !frontier(game).has(i)) return '道のとなりのマスから開けます';
            if (command.layout !== undefined && (!Number.isInteger(command.layout) || command.layout < 0)) return '地雷の置き方が正しくありません';
            return null;
        case 'mark':
            if (game.opened[i]) return '開いたマスには印を付けられません';
            if (!(game.multi ? [MARK_NONE, MARK_FLAG, MARK_QUESTION, MARK_FLAG2, MARK_FLAG3] : [MARK_NONE, MARK_FLAG, MARK_QUESTION]).includes(command.mark)) return '印の種類が正しくありません';
            if (game.marks[i] === command.mark) return 'もう同じ印です';
            return null;
        case 'chord': {
            if (game.liar) return 'うそつきの盤では、まわりを一度に開けられません';
            if (!game.opened[i] || !game.numbers[i]) return '数字のマスではありません';
            const around = neighborsOf(game.cols, game.rows, game.torus, game.hex)[i];
            if (around.reduce((sum, j) => sum + flagValue(game.marks[j]), 0) !== game.numbers[i]) return '旗の数が数字と合いません';
            if (!around.some(j => !game.opened[j] && !isFlag(game.marks[j]))) return '開くマスがありません';
            if (game.path) {
                const next = frontier(game);
                if (!around.some(j => next.has(j) && !isFlag(game.marks[j]))) return '道のとなりに、開くマスがありません';
            }
            return null;
        }
        default:
            return '知らない操作です';
    }
}

// 記録に残す形（余計な項目を落とす）
function normalized(command) {
    if (command.type === 'mark') return { type: 'mark', i: command.i, mark: command.mark };
    if (command.type === 'open' && command.layout !== undefined) return { type: 'open', i: command.i, layout: command.layout };
    return { type: command.type, i: command.i };
}

/**
 * 操作を打つ（game を書き換える）。返り値：{ ok: true, events } か { ok: false, error }
 * events：{ type: 'open', cells: [開いたマス] }・{ type: 'mark', i, mark }・{ type: 'boom', i }・{ type: 'win' }
 */
export function applyCommand(game, command) {
    const error = commandError(game, command);
    if (error) return { ok: false, error };
    const events = [];
    const { i } = command;
    if (command.type === 'mark') {
        game.marks[i] = command.mark;
        events.push({ type: 'mark', i, mark: command.mark });
    } else {
        // 最初の open だけ、ここで地雷を置く（chord は、開いたマスにしか打てないので、置いたあと）
        if (game.mines === null) placeMines(game, command.layout ?? game.seed, i);
        const next = game.path ? frontier(game) : null; // 開ける前の道で決める
        const targets = command.type === 'open'
            ? [i]
            : neighborsOf(game.cols, game.rows, game.torus, game.hex)[i].filter(j => !game.opened[j] && !isFlag(game.marks[j]) && (!next || next.has(j)));
        const cells = [];
        for (const target of targets) {
            if (game.opened[target]) continue;
            if (game.mines[target]) {
                if (game.lost < 0) game.lost = target;
                continue;
            }
            flood(game, target, cells);
        }
        events.push({ type: 'open', cells, chord: command.type === 'chord' });
        if (game.lost >= 0) {
            game.status = 'lost';
            events.push({ type: 'boom', i: game.lost });
        } else if (game.path ? walked(game)[game.cols * game.rows - 1] : game.openedCount === game.safeTotal) {
            game.status = 'won';
            events.push({ type: 'win' });
        }
    }
    game.commands.push(normalized(command));
    return { ok: true, events };
}

// 記録（seed・level・start（作るときに渡したもの）・layout・commands）から局面を再現する。正しくない操作があれば投げる
export function replay({ seed, level, start = null, layout = null, torus = false, multi = false, hex = false, path = false, liar = false, commands }) {
    const game = createGame({ seed, level, start, layout, torus, multi, hex, path, liar });
    for (const command of commands) {
        const result = applyCommand(game, command);
        if (!result.ok) throw new Error(`記録の操作が通りません：${result.error}`);
    }
    return game;
}

// 最後の操作を戻した局面（戻す操作がなければ null）
export function undo(game) {
    if (!game.commands.length) return null;
    return replay({ seed: game.seed, level: game.level, start: game.fixedStart, layout: game.layout, torus: game.torus, multi: game.multi, hex: game.hex, path: game.path, liar: game.liar, commands: game.commands.slice(0, -1) });
}

// 旗で数えた地雷の数と、残りの地雷の数（旗を立てすぎると負になる）
export function flagCount(game) {
    return game.marks.reduce((sum, mark) => sum + flagValue(mark), 0);
}
export const minesLeft = (game) => game.mineCount - flagCount(game);

// 遊びの中の問い合わせ：マスの行・列
export const cellRow = (game, i) => Math.floor(i / game.cols);
export const cellCol = (game, i) => i % game.cols;
