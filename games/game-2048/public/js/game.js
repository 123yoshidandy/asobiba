/**
 * 2048 スライドのルール（DOM に触れない）
 *
 * 盤は size × size のマスを1次元の配列で持つ（i = 行 * size + 列。0 は空き、ほかはタイルの数字）
 * 上下左右に動かすと、全部のタイルがその向きに滑る。同じ数字がぶつかると合体して2倍になる（1回の操作で、1つのタイルが合体するのは1回だけ）
 * 動いたら、空きマスに 2 か 4 が1つ現れる。目標の数を作ったらクリア（そのまま続けられる）。動かせなくなったらゲームオーバー
 *
 * 乱数は、シードと「何個目の出現か」だけから決める（状態を持たない）。同じシードと操作の列からは、同じ展開になる。
 * 1手戻しても、同じ手を打てば同じタイルが現れる
 */

import { createRandom } from './random.js';

export const GAME = 'game-2048';

export const LEVELS = {
    easy: { id: 'easy', label: 'やさしい', size: 5, target: 2048, note: '5×5の広い盤。目標は 2048' },
    normal: { id: 'normal', label: 'ふつう', size: 4, target: 2048, note: '4×4の盤。目標は 2048' },
    hard: { id: 'hard', label: 'むずかしい', size: 3, target: 256, note: '3×3の狭い盤。目標は 256' }
};
export const LEVEL_IDS = Object.keys(LEVELS);
export const DEFAULT_LEVEL = 'normal';

// 知らない値は、ふつうに直す（保存の読み込み用）
export const normalizeLevel = (id) => (Object.hasOwn(LEVELS, id) ? id : DEFAULT_LEVEL);

export const DIRS = ['up', 'right', 'down', 'left'];
export const DIR_LABELS = { up: '上', right: '右', down: '下', left: '左' };
export const DIR_ARROWS = { up: '↑', right: '→', down: '↓', left: '←' };
// 操作の列を文字で持つ（保存を短くする）。Z は「1手戻す」
export const DIR_CODES = { up: 'U', right: 'R', down: 'D', left: 'L' };
const CODE_DIRS = Object.fromEntries(Object.entries(DIR_CODES).map(([dir, code]) => [code, dir]));
export const UNDO_CODE = 'Z';

// 出るタイル：90% が 2、10% が 4
export const FOUR_RATE = 0.1;

// ===== 滑る・合体する（純粋な関数）=====

// 向きごとに、盤を「動く向きの先頭から順に並んだ列」へ切り分けるための添字の表を作る
function linesFor(size, dir) {
    const lines = [];
    for (let k = 0; k < size; k++) {
        const line = [];
        for (let j = 0; j < size; j++) {
            if (dir === 'left') line.push(k * size + j);
            else if (dir === 'right') line.push(k * size + (size - 1 - j));
            else if (dir === 'up') line.push(j * size + k);
            else line.push((size - 1 - j) * size + k);
        }
        lines.push(line);
    }
    return lines;
}
const lineCache = new Map();
function lines(size, dir) {
    const key = `${size}:${dir}`;
    if (!lineCache.has(key)) lineCache.set(key, linesFor(size, dir));
    return lineCache.get(key);
}

/**
 * 盤を dir の向きに滑らせる。引数の board は書き換えない
 * 返り値：{ board, gained（合体で増えた得点）, moved（盤が変わったか）, moves }
 *   moves：滑ったタイルごとの { from, to, value（動く前の数字）, merged（合体で消えて、to のタイルになる側か） }
 *   動かなかったタイルも入れる（from === to）。合体は、2つのタイルが同じ to を指す。合体後の数字は board[to]
 */
export function slide(board, size, dir) {
    const next = new Array(board.length).fill(0);
    const moves = [];
    let gained = 0;
    for (const line of lines(size, dir)) {
        let write = 0; // 次に置く、line の位置
        let last = -1; // 直前に置いたタイルの位置（まだ合体していないとき。合体したら -1）
        for (const from of line) {
            const value = board[from];
            if (!value) continue;
            if (last >= 0 && next[line[last]] === value) {
                next[line[last]] = value * 2;
                gained += value * 2;
                moves.push({ from, to: line[last], value, merged: true });
                last = -1;
            } else {
                next[line[write]] = value;
                moves.push({ from, to: line[write], value, merged: false });
                last = write;
                write++;
            }
        }
    }
    let moved = false;
    for (let i = 0; i < board.length; i++) if (next[i] !== board[i]) { moved = true; break; }
    return { board: next, gained, moved, moves };
}

export const emptyCells = (board) => {
    const out = [];
    for (let i = 0; i < board.length; i++) if (!board[i]) out.push(i);
    return out;
};

// どれかの向きに動かせるか
export function canMove(board, size) {
    if (board.includes(0)) return true;
    for (let r = 0; r < size; r++) {
        for (let c = 0; c < size; c++) {
            const v = board[r * size + c];
            if (c + 1 < size && board[r * size + c + 1] === v) return true;
            if (r + 1 < size && board[(r + 1) * size + c] === v) return true;
        }
    }
    return false;
}

export const maxTile = (board) => board.reduce((a, b) => (b > a ? b : a), 0);

// ===== 出現（シードと番号だけで決まる）=====

// n 個目の出現：{ i（空きマスの番号）, value }。空きがなければ null
export function spawnAt(seed, n, board) {
    const empty = emptyCells(board);
    if (!empty.length) return null;
    // n ごとに別の乱数列にする（番号を混ぜてから乱数を作る）
    const random = createRandom((seed ^ Math.imul(n + 1, 0x9E3779B1)) >>> 0);
    const i = empty[Math.floor(random() * empty.length)];
    const value = random() < FOUR_RATE ? 4 : 2;
    return { i, value };
}

// ===== ゲーム =====

/**
 * ゲームを作る
 * game：{ seed, level, size, target, board, score, moves（動かした回数）, spawns（出現した数）, won（目標を作ったか）, over, undos, hints,
 *         prev（1手前の状態。戻せるときだけ）, commands（操作の列の文字）, log（履歴）}
 */
export function createGame({ seed, level = DEFAULT_LEVEL }) {
    const id = normalizeLevel(level);
    const { size, target } = LEVELS[id];
    const game = {
        seed: seed >>> 0, level: id, size, target,
        board: new Array(size * size).fill(0),
        score: 0, moves: 0, spawns: 0, won: false, over: false, undos: 0, hints: 0,
        prev: null, commands: '', log: []
    };
    for (let k = 0; k < 2; k++) spawn(game);
    return game;
}

function spawn(game) {
    const tile = spawnAt(game.seed, game.spawns, game.board);
    if (!tile) return null;
    game.board[tile.i] = tile.value;
    game.spawns++;
    return tile;
}

// 戻すために、いまの状態を覚える（盤・得点・数え）
const snapshot = (game) => ({
    board: game.board.slice(), score: game.score, moves: game.moves, spawns: game.spawns, won: game.won, over: game.over, log: game.log.slice()
});

export const LOG_KEEP = 200;

/**
 * 操作を1つ実行する（ゲームを書き換える）
 *   { type: 'move', dir }：滑らせる。盤が変わらないときは何も起きない（{ ok: false }）
 *   { type: 'undo' }：1手戻す（戻せるのは直前の1手だけ。連続では戻せない）
 * move の返り値：{ ok: true, gained, moves（slide の moves）, spawn（現れたタイル）, merges（合体した数）, biggest（今回できた最大の数字）, newlyWon, over }
 */
export function applyCommand(game, command) {
    if (command.type === 'undo') {
        if (!game.prev) return { ok: false, reason: 'no-undo' };
        Object.assign(game, game.prev, { prev: null });
        game.undos++;
        game.commands += UNDO_CODE;
        return { ok: true, undone: true };
    }
    if (command.type !== 'move' || !DIRS.includes(command.dir)) return { ok: false, reason: 'bad-command' };
    if (game.over) return { ok: false, reason: 'over' };

    const result = slide(game.board, game.size, command.dir);
    if (!result.moved) return { ok: false, reason: 'no-move' };

    game.prev = snapshot(game);
    game.board = result.board;
    game.score += result.gained;
    game.moves++;
    const spawned = spawn(game);
    const mergedMoves = result.moves.filter(m => m.merged);
    const biggest = mergedMoves.reduce((a, m) => Math.max(a, m.value * 2), 0);
    let newlyWon = false;
    if (!game.won && maxTile(game.board) >= game.target) {
        game.won = true;
        newlyWon = true;
    }
    game.over = !canMove(game.board, game.size);
    game.commands += DIR_CODES[command.dir];
    game.log.push({ n: game.moves, dir: command.dir, gained: result.gained, merges: mergedMoves.length, biggest });
    if (game.log.length > LOG_KEEP) game.log.shift();
    return { ok: true, gained: result.gained, moves: result.moves, spawn: spawned, merges: mergedMoves.length, biggest, newlyWon, over: game.over };
}

// 操作の列の文字（'ULRZ…'）から、ゲームを再現する。知らない文字は飛ばす
export function replay({ seed, level, commands }) {
    const game = createGame({ seed, level });
    for (const code of String(commands ?? '')) {
        if (code === UNDO_CODE) applyCommand(game, { type: 'undo' });
        else if (CODE_DIRS[code]) applyCommand(game, { type: 'move', dir: CODE_DIRS[code] });
    }
    return game;
}

// 動かせる向き
export const legalDirs = (board, size) => DIRS.filter(dir => slide(board, size, dir).moved);

// 画面に出す履歴の1行
export function logText(entry) {
    const parts = [`${entry.n}手目　${DIR_ARROWS[entry.dir]} ${DIR_LABELS[entry.dir]}`];
    if (entry.merges) parts.push(`合体 ${entry.merges}　+${entry.gained}`);
    return parts.join('　');
}
