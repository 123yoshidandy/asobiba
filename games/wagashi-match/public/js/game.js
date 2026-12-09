/**
 * 和菓子ならべのルール。DOM に触れない
 *
 * 7×7 の盤に、和菓子（kind 0〜5 の6種類）が並ぶ。隣り合う2つを入れ替えて、同じ種類が縦か横に3つ以上並ぶと消える
 * 消えたあとは、上の和菓子が落ち、上から新しい和菓子が落ちてくる。落ちたあとにまた並べば、続けて消える（連鎖）
 *
 * 特別な和菓子（ボーナス）：
 *   4つ消し → ライン（横に4つなら横の1列、縦に4つなら縦の1列を、消えるとき一緒に消す）
 *   L字・T字（横3つ以上と縦3つ以上が交わる）→ 花火（消えるとき、まわりの 3×3 を一緒に消す）
 *   5つ消し → 金平糖（種類を持たない。入れ替えた相手と同じ種類を、盤からすべて消す。金平糖どうしなら盤全部）
 *   特別な和菓子は、ふつうに並べて消すときに働く。消された特別な和菓子が、さらにほかの特別な和菓子を消せば、つられて働く
 *
 * 局面：{ seed, mode, cols, rows, tiles, specials, score, moves, movesLimit, target, over, draws, reshuffles, maxChain, commands }
 *   tiles：マスごとの種類（0〜5。金平糖は KIND_STAR）。specials：マスごとの特別（SPECIAL）
 * 操作：{ type: 'swap', a, b }（マスの番号 = row * cols + col。隣り合う2つ）・{ type: 'end' }（時間切れ・やめる）
 * 乱数はシードと「引いた回数」だけで決まる。操作の列からは `replay` で同じ局面になる
 * 動かせる手がなくなったら、自動でならべ直す（これも乱数から決まるので、記録は要らない）
 */

import { createRandom, shuffle as shuffleArray } from './random.js';

export const COLS = 7;
export const ROWS = 7;
export const KIND_COUNT = 6; // ふつうの和菓子の種類
export const KIND_STAR = 6; // 金平糖の種類の値
export const KIND_NAMES = ['桜餅', '大福', '団子', '羊羹', 'どら焼き', 'きんつば'];
export const SPECIAL = { NONE: 0, ROW: 1, COL: 2, BOMB: 3, STAR: 4 };
export const SPECIAL_NAMES = ['', 'ライン（横）', 'ライン（縦）', '花火', '金平糖'];

export const MODES = {
    moves: { label: '手数制限', moves: 20, target: 2400 },
    time: { label: '時間制限', seconds: 60 },
    relax: { label: 'ゆっくり' }
};
export const MODE_IDS = Object.keys(MODES);
export const DEFAULT_MODE = 'moves';
export const POINTS = { piece: 10, special: 30 }; // 1つ消すごと（× 連鎖の回数）、特別な和菓子を作ったとき（× 連鎖の回数）
const MAX_CHAIN = 40;

export const normalizeMode = (id) => (MODES[id] ? id : DEFAULT_MODE);

// 候補を順に作るための混ぜ合わせ（base と番号から決まる）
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

export const normalizeSeed = (value) => {
    const n = Number(value);
    return Number.isInteger(n) && n >= 0 && n < 2 ** 32 ? n : null;
};

export const rowOf = (cell, cols = COLS) => Math.floor(cell / cols);
export const colOf = (cell, cols = COLS) => cell % cols;

// 隣り合うマスか
export function adjacent(a, b, cols = COLS) {
    const dr = Math.abs(rowOf(a, cols) - rowOf(b, cols));
    const dc = Math.abs(colOf(a, cols) - colOf(b, cols));
    return dr + dc === 1;
}

const isNormal = (kind) => kind >= 0 && kind < KIND_COUNT;

// ---- 並びの検出 ----

/**
 * 3つ以上並んだところを探す。返り値：[{ kind, cells, hLen, vLen, runs }]
 *   つながった並び（同じ種類で、マスを共有する縦横の並び）を1つの組にする。runs は [{ dir: 'h' | 'v', cells }]
 */
export function findGroups(tiles, cols = COLS, rows = ROWS) {
    const runs = [];
    for (let r = 0; r < rows; r++) {
        let c = 0;
        while (c < cols) {
            const kind = tiles[r * cols + c];
            let end = c + 1;
            while (end < cols && tiles[r * cols + end] === kind) end++;
            if (isNormal(kind) && end - c >= 3) runs.push({ dir: 'h', kind, cells: Array.from({ length: end - c }, (_, i) => r * cols + c + i) });
            c = end;
        }
    }
    for (let c = 0; c < cols; c++) {
        let r = 0;
        while (r < rows) {
            const kind = tiles[r * cols + c];
            let end = r + 1;
            while (end < rows && tiles[end * cols + c] === kind) end++;
            if (isNormal(kind) && end - r >= 3) runs.push({ dir: 'v', kind, cells: Array.from({ length: end - r }, (_, i) => (r + i) * cols + c) });
            r = end;
        }
    }
    // 同じマスを共有する並びを、1つの組にまとめる
    const owner = new Map();
    const groups = [];
    for (const run of runs) {
        let group = null;
        for (const cell of run.cells) {
            const existing = owner.get(cell);
            if (existing && existing !== group) {
                if (!group) group = existing;
                else {
                    // 2つの組がつながる：あとの組を前の組に取り込む
                    group.runs.push(...existing.runs);
                    existing.cells.forEach(x => { group.cells.add(x); owner.set(x, group); });
                    groups.splice(groups.indexOf(existing), 1);
                }
            }
        }
        if (!group) {
            group = { kind: run.kind, cells: new Set(), runs: [] };
            groups.push(group);
        }
        group.runs.push(run);
        for (const cell of run.cells) {
            group.cells.add(cell);
            owner.set(cell, group);
        }
    }
    return groups.map(group => ({
        kind: group.kind,
        cells: [...group.cells].sort((x, y) => x - y),
        runs: group.runs,
        hLen: Math.max(0, ...group.runs.filter(run => run.dir === 'h').map(run => run.cells.length)),
        vLen: Math.max(0, ...group.runs.filter(run => run.dir === 'v').map(run => run.cells.length))
    })).sort((x, y) => x.cells[0] - y.cells[0]);
}

// 並んだ組から、できる特別な和菓子（なければ SPECIAL.NONE）と、置くマス
function spawnOf(group, preferred) {
    const { hLen, vLen } = group;
    let special = SPECIAL.NONE;
    if (hLen >= 5 || vLen >= 5) special = SPECIAL.STAR;
    else if (hLen >= 3 && vLen >= 3) special = SPECIAL.BOMB;
    else if (hLen === 4) special = SPECIAL.ROW;
    else if (vLen === 4) special = SPECIAL.COL;
    if (special === SPECIAL.NONE) return null;
    let cell = preferred.find(p => group.cells.includes(p));
    if (cell === undefined) {
        const longest = group.runs.filter(run => (special === SPECIAL.STAR ? run.cells.length >= 5 : special === SPECIAL.BOMB ? true : run.cells.length === 4))
            .sort((x, y) => y.cells.length - x.cells.length)[0];
        if (special === SPECIAL.BOMB) {
            const h = group.runs.filter(run => run.dir === 'h').flatMap(run => run.cells);
            cell = group.runs.filter(run => run.dir === 'v').flatMap(run => run.cells).find(x => h.includes(x)) ?? longest.cells[0];
        } else {
            cell = longest.cells[Math.floor(longest.cells.length / 2)];
        }
    }
    return { cell, special };
}

// ---- 盤を作る ----

const drawKind = (game) => mixSeed(game.seed ^ 0x57A61C, game.draws++) % KIND_COUNT;

// 3つ並ばないように、順に和菓子を置いた盤
function randomTiles(random, cols, rows) {
    const tiles = new Array(cols * rows).fill(-1);
    for (let cell = 0; cell < tiles.length; cell++) {
        const r = rowOf(cell, cols);
        const c = colOf(cell, cols);
        const banned = new Set();
        if (c >= 2 && tiles[cell - 1] === tiles[cell - 2]) banned.add(tiles[cell - 1]);
        if (r >= 2 && tiles[cell - cols] === tiles[cell - 2 * cols]) banned.add(tiles[cell - cols]);
        const options = Array.from({ length: KIND_COUNT }, (_, k) => k).filter(k => !banned.has(k));
        tiles[cell] = options[Math.floor(random() * options.length)];
    }
    return tiles;
}

// 動かせる手があるか
export const hasMove = (game) => legalMoves(game).length > 0;

export function createGame({ seed, mode = DEFAULT_MODE, movesLimit, target } = {}) {
    const id = normalizeMode(mode);
    const spec = MODES[id];
    const game = {
        seed, mode: id, cols: COLS, rows: ROWS, tiles: [], specials: new Array(COLS * ROWS).fill(SPECIAL.NONE),
        score: 0, moves: 0, movesLimit: id === 'moves' ? (movesLimit ?? spec.moves) : null, target: id === 'moves' ? (target ?? spec.target) : null,
        over: false, draws: 0, reshuffles: 0, maxChain: 0, commands: []
    };
    for (let attempt = 0; attempt < 200; attempt++) {
        game.tiles = randomTiles(createRandom(mixSeed(seed, attempt)), COLS, ROWS);
        if (hasMove(game)) return game;
    }
    return game;
}

export const movesLeft = (game) => (game.movesLimit === null ? null : Math.max(0, game.movesLimit - game.moves));
export const isCleared = (game) => game.target !== null && game.score >= game.target;

// ---- 入れ替えと消える処理 ----

const swapAt = (game, a, b) => {
    [game.tiles[a], game.tiles[b]] = [game.tiles[b], game.tiles[a]];
    [game.specials[a], game.specials[b]] = [game.specials[b], game.specials[a]];
};

// 入れ替えられる手か（隣り合い、入れ替えると並ぶか、金平糖が入っている）
export function isLegalSwap(game, a, b) {
    const { cols, rows, tiles } = game;
    const n = tiles.length;
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0 || a >= n || b >= n || !adjacent(a, b, cols)) return false;
    if (tiles[a] === KIND_STAR || tiles[b] === KIND_STAR) return true;
    swapAt(game, a, b);
    const ok = findGroups(game.tiles, cols, rows).length > 0;
    swapAt(game, a, b);
    return ok;
}

// 動かせる手をすべて：[{ a, b }]（a < b）
export function legalMoves(game) {
    const moves = [];
    const { cols, rows } = game;
    for (let cell = 0; cell < cols * rows; cell++) {
        if (colOf(cell, cols) < cols - 1 && isLegalSwap(game, cell, cell + 1)) moves.push({ a: cell, b: cell + 1 });
        if (rowOf(cell, cols) < rows - 1 && isLegalSwap(game, cell, cell + cols)) moves.push({ a: cell, b: cell + cols });
    }
    return moves;
}

export const legalCommands = (game) => legalMoves(game).map(({ a, b }) => ({ type: 'swap', a, b }));

// 盤にいちばん多い種類（金平糖が盤のどこかで消されたときに消す種類。同数なら小さい番号）
function commonestKind(tiles) {
    const counts = new Array(KIND_COUNT).fill(0);
    tiles.forEach(kind => { if (isNormal(kind)) counts[kind]++; });
    return counts.indexOf(Math.max(...counts));
}

/**
 * 消えるマスの集合から、特別な和菓子が働いた分をつけ足す（つられて働く分も、順に）
 * extra：金平糖が入れ替えで働いたとき、消す種類
 */
function expand(game, seeds, { starKind = null } = {}) {
    const { cols, rows, tiles, specials } = game;
    const cleared = new Set(seeds);
    const queue = [...seeds];
    const add = (cell) => {
        if (cell < 0 || cleared.has(cell) || tiles[cell] < 0) return;
        cleared.add(cell);
        queue.push(cell);
    };
    const fired = new Set();
    while (queue.length) {
        const cell = queue.shift();
        const special = specials[cell];
        if (!special || fired.has(cell)) continue;
        fired.add(cell);
        const r = rowOf(cell, cols);
        const c = colOf(cell, cols);
        if (special === SPECIAL.ROW) for (let x = 0; x < cols; x++) add(r * cols + x);
        else if (special === SPECIAL.COL) for (let y = 0; y < rows; y++) add(y * cols + c);
        else if (special === SPECIAL.BOMB) {
            for (let y = Math.max(0, r - 1); y <= Math.min(rows - 1, r + 1); y++) {
                for (let x = Math.max(0, c - 1); x <= Math.min(cols - 1, c + 1); x++) add(y * cols + x);
            }
        } else if (special === SPECIAL.STAR) {
            const kind = starKind ?? commonestKind(tiles);
            tiles.forEach((k, i) => { if (k === kind) add(i); });
        }
    }
    return cleared;
}

// 消えたあとの穴に、上の和菓子を落とし、上から新しい和菓子を入れる。返り値：{ moves: [{ from, to }]（from が負なら、盤の上から）, fresh: [{ to, from }] }
function settle(game) {
    const { cols, rows, tiles, specials } = game;
    const moves = [];
    const fresh = [];
    for (let c = 0; c < cols; c++) {
        let write = rows - 1;
        for (let r = rows - 1; r >= 0; r--) {
            const cell = r * cols + c;
            if (tiles[cell] < 0) continue;
            if (r !== write) {
                const to = write * cols + c;
                tiles[to] = tiles[cell];
                specials[to] = specials[cell];
                tiles[cell] = -1;
                specials[cell] = SPECIAL.NONE;
                moves.push({ from: cell, to });
            }
            write--;
        }
        for (let r = write; r >= 0; r--) {
            const cell = r * cols + c;
            tiles[cell] = -1;
        }
        // 上から順に引く（引く順は、左の列から、上の段から）
        for (let r = 0; r <= write; r++) {
            const cell = r * cols + c;
            tiles[cell] = drawKind(game);
            specials[cell] = SPECIAL.NONE;
            fresh.push({ to: cell, from: r - (write + 1) });
        }
    }
    return { moves, fresh };
}

const snapshot = (game) => ({ tiles: game.tiles.slice(), specials: game.specials.slice() });

// 動かせる手がなくなったら、残っている和菓子を並べ直す（並びも、動かせる手もある形にする）。並べ直したら true
export function reshuffleIfStuck(game, events) {
    if (hasMove(game)) return false;
    const pieces = game.tiles.map((kind, i) => ({ kind, special: game.specials[i] }));
    for (let attempt = 0; attempt < 200; attempt++) {
        const random = createRandom(mixSeed(game.seed ^ 0xBEEF, game.reshuffles * 1000 + attempt));
        const next = shuffleArray(pieces.slice(), random);
        game.tiles = next.map(p => p.kind);
        game.specials = next.map(p => p.special);
        if (!findGroups(game.tiles, game.cols, game.rows).length && hasMove(game)) {
            game.reshuffles++;
            events.push({ type: 'reshuffle', ...snapshot(game) });
            return true;
        }
    }
    // 並べ直しても見つからないとき：新しい和菓子で盤を作り直す
    for (let attempt = 0; attempt < 200; attempt++) {
        game.tiles = randomTiles(createRandom(mixSeed(game.seed ^ 0xFACE, game.reshuffles * 1000 + attempt)), game.cols, game.rows);
        game.specials = new Array(game.cols * game.rows).fill(SPECIAL.NONE);
        if (hasMove(game)) break;
    }
    game.reshuffles++;
    events.push({ type: 'reshuffle', ...snapshot(game) });
    return true;
}

/**
 * 操作を1つ進める。返り値：{ ok, error?, events }
 * events（動きを見せるための記録。tiles・specials は、その出来事のあとの盤）：
 *   { type: 'swap', a, b, tiles, specials }（入れ替え）
 *   { type: 'clear', chain, cells, points, spawns: [{ cell, kind, special }], tiles, specials, score }（消える）
 *   { type: 'fall', moves, fresh, tiles, specials }（落ちる）
 *   { type: 'reshuffle', tiles, specials }・{ type: 'end', cleared }
 */
export function applyCommand(game, command) {
    if (game.over) return { ok: false, error: '終わっています', events: [] };
    if (command?.type === 'end') {
        game.over = true;
        game.commands.push({ type: 'end' });
        return { ok: true, events: [{ type: 'end', cleared: isCleared(game) }] };
    }
    if (command?.type !== 'swap') return { ok: false, error: '操作がわかりません', events: [] };
    const { a, b } = command;
    if (!isLegalSwap(game, a, b)) return { ok: false, error: 'その入れ替えでは、並びません', events: [] };

    const events = [];
    swapAt(game, a, b);
    events.push({ type: 'swap', a, b, ...snapshot(game) });
    game.commands.push({ type: 'swap', a, b });
    game.moves++;

    let chain = 0;
    let first = true;
    for (; chain < MAX_CHAIN;) {
        let seeds = [];
        const spawns = [];
        let starKind = null;
        if (first && (game.tiles[a] === KIND_STAR || game.tiles[b] === KIND_STAR)) {
            // 金平糖を入れ替えた：相手と同じ種類を、盤からすべて消す（金平糖どうしなら、盤全部）
            const bothStars = game.tiles[a] === KIND_STAR && game.tiles[b] === KIND_STAR;
            const other = game.tiles[a] === KIND_STAR ? b : a;
            seeds = game.tiles[a] === KIND_STAR ? [a] : [];
            if (game.tiles[b] === KIND_STAR) seeds.push(b);
            if (bothStars) game.tiles.forEach((_, i) => seeds.push(i));
            else starKind = isNormal(game.tiles[other]) ? game.tiles[other] : commonestKind(game.tiles);
        } else {
            const groups = findGroups(game.tiles, game.cols, game.rows);
            if (!groups.length) break;
            for (const group of groups) {
                const spawn = spawnOf(group, first ? [a, b] : []);
                if (spawn) spawns.push({ ...spawn, kind: spawn.special === SPECIAL.STAR ? KIND_STAR : group.kind });
                seeds.push(...group.cells);
            }
        }
        first = false;
        chain++;
        const cleared = expand(game, seeds, { starKind });
        // 作る特別な和菓子は、消さずに置く
        const spawnCells = new Set(spawns.map(s => s.cell));
        const gone = [...cleared].filter(cell => !spawnCells.has(cell)).sort((x, y) => x - y);
        const points = (gone.length * POINTS.piece + spawns.length * POINTS.special) * chain;
        for (const cell of gone) {
            game.tiles[cell] = -1;
            game.specials[cell] = SPECIAL.NONE;
        }
        for (const spawn of spawns) {
            game.tiles[spawn.cell] = spawn.kind;
            game.specials[spawn.cell] = spawn.special;
        }
        game.score += points;
        events.push({ type: 'clear', chain, cells: gone, points, spawns, ...snapshot(game), score: game.score });
        const { moves, fresh } = settle(game);
        events.push({ type: 'fall', moves, fresh, ...snapshot(game) });
    }
    game.maxChain = Math.max(game.maxChain, chain);

    if (game.movesLimit !== null && game.moves >= game.movesLimit) {
        game.over = true;
        events.push({ type: 'end', cleared: isCleared(game) });
    } else {
        reshuffleIfStuck(game, events);
    }
    return { ok: true, events };
}

// 問題（seed・mode など）と操作の列から、局面を作り直す。正しくない操作があれば投げる
export function replay({ seed, mode, movesLimit, target, commands = [] }) {
    const game = createGame({ seed, mode, movesLimit, target });
    for (const command of commands) {
        if (!applyCommand(game, command).ok) throw new Error('記録に正しくない操作があります');
    }
    return game;
}

// 局面の写し（探索で使う）
export const cloneGame = (game) => ({ ...game, tiles: game.tiles.slice(), specials: game.specials.slice(), commands: game.commands.slice() });
