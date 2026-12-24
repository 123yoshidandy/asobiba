/**
 * 2048 スライドのルール（DOM に触れない）
 *
 * 盤は size × size のマスを1次元の配列で持つ（i = 行 * size + 列。0 は空き、ほかはタイルの数字）
 * 上下左右に動かすと、全部のタイルがその向きに滑る。同じ数字がぶつかると合体して2倍になる（1回の操作で、1つのタイルが合体するのは1回だけ）
 * 動いたら、空きマスに 2 か 4 が1つ現れる。目標の数を作ったらクリア（そのまま続けられる）。動かせなくなったらゲームオーバー
 *
 * 変わった遊び方「3の倍数」（variant: 'three'。省くと 'classic'）：
 *   1 と 2 だけが足せて 3 になり、3 以上は同じ数どうしが足せる。1回の操作で、動けるタイルは1マスだけ動く
 *   新しいタイル（1・2・3）は、動いた列の、うしろの端の空きマスに現れる。次の数は見せる
 *   得点は、合体でできた数の合計
 *
 * 「フィボナッチ」（variant: 'fib'）：1 と 1 で 2、あとはフィボナッチ数列の隣どうし（1と2、2と3、3と5…）が足せる。新しいタイルは 1（9割）か 2
 *
 * 盤の形を変える遊び方（合体と出現は 2048 と同じ）：
 *   'wall'：壁のマス（-1）がある四角い盤。タイルは壁を越えない
 *   'hex'：六角の盤。6方向に動かす。(2r+1) × (2r+1) の配列を軸座標（列 = q、行 = r）として使い、盤の外は -1
 *
 * 乱数は、シードと「何個目の出現か」だけから決める（状態を持たない）。同じシードと操作の列からは、同じ展開になる。
 * 1手戻しても、同じ手を打てば同じタイルが現れる
 */

import { createRandom, shuffle } from './random.js';

export const GAME = 'game-2048';

export const LEVELS = {
    easy: { id: 'easy', label: 'やさしい', size: 5, target: 2048, note: '5×5の広い盤。目標は 2048' },
    normal: { id: 'normal', label: 'ふつう', size: 4, target: 2048, note: '4×4の盤。目標は 2048' },
    hard: { id: 'hard', label: 'むずかしい', size: 3, target: 256, note: '3×3の狭い盤。目標は 256' }
};
export const LEVEL_IDS = Object.keys(LEVELS);
export const DEFAULT_LEVEL = 'normal';

export const VARIANTS = { classic: { id: 'classic', label: '2048' }, three: { id: 'three', label: '3の倍数' }, hex: { id: 'hex', label: '六角' }, wall: { id: 'wall', label: '壁' }, fib: { id: 'fib', label: 'フィボナッチ' } };

// フィボナッチ数列（1, 2, 3, 5, …）。fibRank は、何番目か（1 が 1。0 は空き）
export const FIBS = [1, 2];
while (FIBS.length < 30) FIBS.push(FIBS[FIBS.length - 1] + FIBS[FIBS.length - 2]);
export const fibRank = (v) => (v ? FIBS.indexOf(v) + 1 : 0);
export const canFib = (a, b) => (a === 1 && b === 1) || (a > 0 && b > 0 && Math.abs(fibRank(a) - fibRank(b)) === 1);
const FIB_TARGETS = { easy: 987, normal: 610, hard: 89 };
export const normalizeVariant = (id) => (Object.hasOwn(VARIANTS, id) ? id : 'classic');

export const WALL = -1;
// 六角の盤の配列の幅（1辺 4・3・2 マス。37・19・7 マス）と目標
const HEX_SIZES = { easy: 7, normal: 5, hard: 3 };
const HEX_TARGETS = { easy: 2048, normal: 1024, hard: 64 };
// 壁のマス（添字）と目標
const WALLS = { easy: [12], normal: [5], hard: [0] };
const WALL_TARGETS = { easy: 1024, normal: 512, hard: 64 };

export const sizeOf = (level, variant) => (variant === 'hex' ? HEX_SIZES[normalizeLevel(level)] : LEVELS[normalizeLevel(level)].size);

// 六角の盤の外のマスか
const outsideHex = (size, col, row) => Math.abs(col + row - (size - 1)) > (size - 1) / 2;

// 出現がない状態の盤
export function emptyBoard(level, variant) {
    const size = sizeOf(level, variant);
    return Array.from({ length: size * size }, (_, i) => {
        if (variant === 'hex') return outsideHex(size, i % size, Math.floor(i / size)) ? WALL : 0;
        return variant === 'wall' && WALLS[normalizeLevel(level)].includes(i) ? WALL : 0;
    });
}

// 「3の倍数」の目標と、難しさの説明
const THREE_TARGETS = { easy: 768, normal: 384, hard: 96 };
const VARIANT_TARGETS = { three: THREE_TARGETS, hex: HEX_TARGETS, wall: WALL_TARGETS, fib: FIB_TARGETS };
export const targetOf = (level, variant) => VARIANT_TARGETS[variant]?.[normalizeLevel(level)] ?? LEVELS[normalizeLevel(level)].target;
export const levelNote = (level, variant) => {
    const id = normalizeLevel(level);
    const { size, note } = LEVELS[id];
    if (variant === 'three') return `${size}×${size}の盤。目標は ${THREE_TARGETS[id]}。1+2 で 3`;
    if (variant === 'hex') return `1辺 ${(HEX_SIZES[id] + 1) / 2} の六角の盤。目標は ${HEX_TARGETS[id]}`;
    if (variant === 'wall') return `${size}×${size}で壁が${WALLS[id].length}つ。目標は ${WALL_TARGETS[id]}`;
    if (variant === 'fib') return `${size}×${size}の盤。目標は ${FIB_TARGETS[id]}。1・1・2・3・5 と合わせる`;
    return note;
};

// 知らない値は、ふつうに直す（保存の読み込み用）
export const normalizeLevel = (id) => (Object.hasOwn(LEVELS, id) ? id : DEFAULT_LEVEL);

export const DIRS = ['up', 'right', 'down', 'left'];
export const HEX_DIRS = ['upright', 'right', 'downright', 'downleft', 'left', 'upleft'];
export const dirsOf = (variant) => (variant === 'hex' ? HEX_DIRS : DIRS);
export const DIR_LABELS = { up: '上', right: '右', down: '下', left: '左', upright: '右上', downright: '右下', downleft: '左下', upleft: '左上' };
export const DIR_ARROWS = { up: '↑', right: '→', down: '↓', left: '←', upright: '↗', downright: '↘', downleft: '↙', upleft: '↖' };
// 1マス進むときの（列, 行）の差
const SQUARE_STEPS = { up: [0, -1], right: [1, 0], down: [0, 1], left: [-1, 0] };
const HEX_STEPS = { right: [1, 0], left: [-1, 0], upleft: [0, -1], downright: [0, 1], upright: [1, -1], downleft: [-1, 1] };
// 操作の列を文字で持つ（保存を短くする）。Z は「1手戻す」
export const DIR_CODES = { up: 'U', right: 'R', down: 'D', left: 'L', upleft: 'Q', upright: 'E', downleft: 'A', downright: 'C' };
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

// 壁で区切られた列（動く向きの先頭から順）。六角の盤と壁のある盤で使う
function openLines(board, size, dir, hex) {
    const [dc, dr] = (hex ? HEX_STEPS : SQUARE_STEPS)[dir];
    const open = (c, r) => c >= 0 && r >= 0 && c < size && r < size && board[r * size + c] !== WALL;
    const out = [];
    for (let row = 0; row < size; row++) {
        for (let col = 0; col < size; col++) {
            if (!open(col, row) || open(col + dc, row + dr)) continue;
            const line = [];
            for (let c = col, r = row; open(c, r); c -= dc, r -= dr) line.push(r * size + c);
            out.push(line);
        }
    }
    return out;
}

// 「3の倍数」で足せる組：1 と 2、または 3 以上の同じ数
export const canCombine = (a, b) => (a + b === 3 && a > 0 && b > 0) || (a === b && a >= 3);

// 「3の倍数」の滑り方：向きの先頭から順に、1マス前が空きなら進み、足せる数なら合体する
function slideOne(board, size, dir) {
    const next = board.slice();
    const moves = [];
    const movedLines = []; // 動いた列の、うしろの端のマス（新しいタイルが現れる場所の候補）
    let gained = 0;
    for (const line of lines(size, dir)) {
        let changed = false;
        if (next[line[0]]) moves.push({ from: line[0], to: line[0], value: next[line[0]], merged: false });
        const done = new Set(); // 合体してできたマス（続けては合体しない）
        for (let j = 1; j < size; j++) {
            const from = line[j];
            const to = line[j - 1];
            const value = next[from];
            if (!value) continue;
            if (!next[to]) {
                next[to] = value;
                next[from] = 0;
                moves.push({ from, to, value, merged: false });
                changed = true;
            } else if (!done.has(to) && canCombine(next[to], value)) {
                next[to] += value;
                next[from] = 0;
                gained += next[to];
                done.add(to);
                moves.push({ from, to, value, merged: true });
                changed = true;
            } else moves.push({ from, to: from, value, merged: false });
        }
        if (changed) movedLines.push(line[size - 1]);
    }
    return { board: next, gained, moved: movedLines.length > 0, moves, entries: movedLines };
}

/**
 * 盤を dir の向きに滑らせる。引数の board は書き換えない
 * 返り値：{ board, gained（合体で増えた得点）, moved（盤が変わったか）, moves }
 *   moves：滑ったタイルごとの { from, to, value（動く前の数字）, merged（合体で消えて、to のタイルになる側か） }
 *   動かなかったタイルも入れる（from === to）。合体は、2つのタイルが同じ to を指す。合体後の数字は board[to]
 */
export function slide(board, size, dir, variant = 'classic') {
    if (variant === 'three') return slideOne(board, size, dir);
    const next = new Array(board.length).fill(0);
    const moves = [];
    let gained = 0;
    const shaped = variant === 'hex' || variant === 'wall';
    if (shaped) for (let i = 0; i < board.length; i++) if (board[i] === WALL) next[i] = WALL;
    for (const line of shaped ? openLines(board, size, dir, variant === 'hex') : lines(size, dir)) {
        let write = 0; // 次に置く、line の位置
        let last = -1; // 直前に置いたタイルの位置（まだ合体していないとき。合体したら -1）
        for (const from of line) {
            const value = board[from];
            if (!value) continue;
            if (last >= 0 && (variant === 'fib' ? canFib(next[line[last]], value) : next[line[last]] === value)) {
                next[line[last]] += value;
                gained += next[line[last]];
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
export function canMove(board, size, variant = 'classic') {
    if (variant === 'three') return DIRS.some(dir => slideOne(board, size, dir).moved);
    // 壁の向こうの空きには動けないので、実際に滑らせて確かめる
    if (variant !== 'classic') return dirsOf(variant).some(dir => slide(board, size, dir, variant).moved);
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
export function spawnAt(seed, n, board, variant = 'classic') {
    const empty = emptyCells(board);
    if (!empty.length) return null;
    // n ごとに別の乱数列にする（番号を混ぜてから乱数を作る）
    const random = createRandom((seed ^ Math.imul(n + 1, 0x9E3779B1)) >>> 0);
    const i = empty[Math.floor(random() * empty.length)];
    const value = (random() < FOUR_RATE ? 2 : 1) * (variant === 'fib' ? 1 : 2);
    return { i, value };
}

// 「3の倍数」の n 個目のタイルの数。12個ごとに 1・2・3 が4個ずつ（シードで混ぜる）
export function threeValue(seed, n) {
    const bag = [1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3];
    shuffle(bag, createRandom((seed ^ Math.imul(Math.floor(n / 12) + 1, 0x85EBCA6B)) >>> 0));
    return bag[n % 12];
}

// 次に現れる数（「3の倍数」だけ。2048 は null）
export const nextValue = (game) => (game.variant === 'three' ? threeValue(game.seed, game.spawns) : null);

// ===== ゲーム =====

/**
 * ゲームを作る
 * game：{ seed, level, size, target, board, score, moves（動かした回数）, spawns（出現した数）, won（目標を作ったか）, over, undos, hints,
 *         prev（1手前の状態。戻せるときだけ）, commands（操作の列の文字）, log（履歴）}
 */
export function createGame({ seed, level = DEFAULT_LEVEL, variant = 'classic' }) {
    const id = normalizeLevel(level);
    const kind = normalizeVariant(variant);
    const size = sizeOf(id, kind);
    const game = {
        seed: seed >>> 0, level: id, variant: kind, size, target: targetOf(id, kind),
        board: emptyBoard(id, kind),
        score: 0, moves: 0, spawns: 0, won: false, over: false, undos: 0, hints: 0,
        prev: null, commands: '', log: []
    };
    // 「3の倍数」は、盤の4割ほどを埋めて始める
    const first = kind === 'three' ? Math.round(size * size * 0.4) : 2;
    for (let k = 0; k < first; k++) spawn(game);
    return game;
}

// cells：「3の倍数」で現れる場所の候補（省くと、すべての空きマス）
function spawn(game, cells = null) {
    let tile;
    if (game.variant === 'three') {
        const open = cells ?? emptyCells(game.board);
        const random = createRandom((game.seed ^ Math.imul(game.spawns + 1, 0x9E3779B1)) >>> 0);
        tile = open.length ? { i: open[Math.floor(random() * open.length)], value: threeValue(game.seed, game.spawns) } : null;
    } else tile = spawnAt(game.seed, game.spawns, game.board, game.variant);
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
    if (command.type !== 'move' || !dirsOf(game.variant).includes(command.dir)) return { ok: false, reason: 'bad-command' };
    if (game.over) return { ok: false, reason: 'over' };

    const result = slide(game.board, game.size, command.dir, game.variant);
    if (!result.moved) return { ok: false, reason: 'no-move' };

    game.prev = snapshot(game);
    game.board = result.board;
    game.score += result.gained;
    game.moves++;
    const spawned = spawn(game, result.entries);
    const mergedMoves = result.moves.filter(m => m.merged);
    const biggest = mergedMoves.reduce((a, m) => Math.max(a, result.board[m.to]), 0);
    let newlyWon = false;
    if (!game.won && maxTile(game.board) >= game.target) {
        game.won = true;
        newlyWon = true;
    }
    game.over = !canMove(game.board, game.size, game.variant);
    game.commands += DIR_CODES[command.dir];
    game.log.push({ n: game.moves, dir: command.dir, gained: result.gained, merges: mergedMoves.length, biggest });
    if (game.log.length > LOG_KEEP) game.log.shift();
    return { ok: true, gained: result.gained, moves: result.moves, spawn: spawned, merges: mergedMoves.length, biggest, newlyWon, over: game.over };
}

// 操作の列の文字（'ULRZ…'）から、ゲームを再現する。知らない文字は飛ばす
export function replay({ seed, level, commands, variant }) {
    const game = createGame({ seed, level, variant });
    for (const code of String(commands ?? '')) {
        if (code === UNDO_CODE) applyCommand(game, { type: 'undo' });
        else if (CODE_DIRS[code]) applyCommand(game, { type: 'move', dir: CODE_DIRS[code] });
    }
    return game;
}

// 動かせる向き
export const legalDirs = (board, size, variant = 'classic') => dirsOf(variant).filter(dir => slide(board, size, dir, variant).moved);

// 画面に出す履歴の1行
export function logText(entry) {
    const parts = [`${entry.n}手目　${DIR_ARROWS[entry.dir]} ${DIR_LABELS[entry.dir]}`];
    if (entry.merges) parts.push(`合体 ${entry.merges}　+${entry.gained}`);
    return parts.join('　');
}
