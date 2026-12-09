/**
 * 四川省のルール。DOM に触れない
 *
 * 盤は cols × rows のマスに、絵柄（kind。0〜35）の牌が並ぶ。同じ絵柄の2枚を、ほかの牌をよけて、折れ曲がりが2回以内の線でつなげられたら消せる
 * 線は、盤のまわりの1周（外側）も通れる。全部消したら上がり
 * 消せるペアがなくなったら並べ替える（回数に限りがある）。並べ替えは、残りの牌の絵柄だけを置き直し、必ず消し切れる並びにする
 *
 * 局面：{ seed, size, maxShuffles, cols, rows, tiles（マスごとの絵柄。消した牌は -1）, commands, shuffles, remaining, won }
 * 操作：{ type: 'remove', a, b }（マスの番号 = row * cols + col）・{ type: 'shuffle' }
 * 問題はシードから作る（`generate`）。消す順を先に決めてから絵柄を割り当てるので、必ず消し切れる
 * 操作の列からは `replay` で同じ局面になる（並べ替えの置き方も、シードと回数から決まる）
 */

import { createRandom, shuffle as shuffleArray } from './random.js';

export const SIZES = {
    small: { label: '小', cols: 6, rows: 6, kinds: 9 },
    medium: { label: '中', cols: 7, rows: 8, kinds: 14 },
    large: { label: '大', cols: 8, rows: 10, kinds: 20 }
};
export const SIZE_IDS = Object.keys(SIZES);
export const DEFAULT_SIZE = 'medium';
export const SHUFFLE_CHOICES = [0, 1, 3, 5];
export const DEFAULT_SHUFFLES = 3;
export const KIND_COUNT = 36;
export const COPIES = 4; // 1つの絵柄の枚数
export const MAX_TURNS = 2; // 線の折れ曲がりの上限

export const KIND_NAMES = [
    'りんご', 'さくらんぼ', 'レモン', 'ぶどう', 'いちご', 'みかん', 'スイカ', 'さかな', 'ことり', 'ねこ', 'うさぎ', 'きのこ',
    'ほし', 'ハート', 'つき', 'たいよう', 'くも', 'しずく', 'はっぱ', 'はな', 'クローバー', 'ベル', 'かぎ', 'はた',
    'いかり', 'おうかん', 'ほうせき', 'かさ', 'き', 'ゆき', 'いなずま', 'おんぷ', 'てんとうむし', 'まと', 'いえ', 'アイス'
];

export const normalizeSize = (id) => (SIZES[id] ? id : DEFAULT_SIZE);
export const normalizeShuffles = (n) => (SHUFFLE_CHOICES.includes(n) ? n : DEFAULT_SHUFFLES);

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

const DIRS = [[-1, 0], [0, -1], [1, 0], [0, 1]];

/**
 * マス a から b へ、折れ曲がり MAX_TURNS 回以内の線を引けるか。引けるなら、折れ曲がる点を並べた配列（始点と終点を含む）を返す
 * occupied(r, c)：そのマスに牌があるか（盤の外は呼ばない）。盤のまわりの1周（行・列が -1 と rows・cols）は、いつも空いている
 * 折れ曲がりが少ない線を選ぶ（同じなら、先に見つかったもの）
 */
function route(cols, rows, occupied, a, b) {
    const ar = Math.floor(a / cols);
    const ac = a % cols;
    const br = Math.floor(b / cols);
    const bc = b % cols;
    const key = (r, c) => (r + 1) * (cols + 2) + (c + 1);
    const parent = new Map([[key(ar, ac), null]]);
    let level = [[ar, ac]];
    for (let turns = 0; turns <= MAX_TURNS; turns++) {
        const next = [];
        for (const [r, c] of level) {
            for (const [dr, dc] of DIRS) {
                let nr = r + dr;
                let nc = c + dc;
                while (nr >= -1 && nr <= rows && nc >= -1 && nc <= cols) {
                    if (nr === br && nc === bc) return buildPath(parent, key, cols, [br, bc], [r, c]);
                    if (nr >= 0 && nr < rows && nc >= 0 && nc < cols && occupied(nr, nc)) break;
                    const k = key(nr, nc);
                    if (!parent.has(k)) {
                        parent.set(k, [r, c]);
                        next.push([nr, nc]);
                    }
                    nr += dr;
                    nc += dc;
                }
            }
        }
        level = next;
    }
    return null;
}

// 見つけた線の、折れ曲がる点の並び（まっすぐ続く途中の点は省く）
function buildPath(parent, key, cols, end, last) {
    const points = [{ r: end[0], c: end[1] }];
    let cur = last;
    while (cur) {
        points.push({ r: cur[0], c: cur[1] });
        cur = parent.get(key(cur[0], cur[1]));
    }
    points.reverse();
    return points.filter((p, i) => {
        if (i === 0 || i === points.length - 1) return true;
        const q = points[i - 1];
        const n = points[i + 1];
        return (p.r - q.r) * (n.c - p.c) !== (p.c - q.c) * (n.r - p.r);
    });
}

// 折れ曲がりの数（点の数 - 2）
export const turnsOf = (path) => Math.max(0, path.length - 2);

/**
 * 同じ絵柄の2枚 a・b を結ぶ線（なければ null）。board は { cols, rows, tiles }
 */
export function findPath(board, a, b) {
    const { cols, rows, tiles } = board;
    if (a === b || !(tiles[a] >= 0) || tiles[a] !== tiles[b]) return null;
    return route(cols, rows, (r, c) => tiles[r * cols + c] >= 0, a, b);
}

// 消せるペア（同じ絵柄でつなげられる2枚）をすべて：[{ a, b, path }]
export function legalPairs(board) {
    const { tiles } = board;
    const byKind = new Map();
    tiles.forEach((kind, cell) => {
        if (kind < 0) return;
        if (!byKind.has(kind)) byKind.set(kind, []);
        byKind.get(kind).push(cell);
    });
    const pairs = [];
    for (const cells of byKind.values()) {
        for (let i = 0; i < cells.length; i++) {
            for (let j = i + 1; j < cells.length; j++) {
                const path = findPath(board, cells[i], cells[j]);
                if (path) pairs.push({ a: cells[i], b: cells[j], path });
            }
        }
    }
    return pairs;
}

export const legalCommands = (game) => legalPairs(game).map(({ a, b }) => ({ type: 'remove', a, b }));

// 絵柄を無視して、つなげられる2枚の組（盤を作る・並べ替えるときに使う）
function connectableCells(cols, rows, blocked, a) {
    const out = [];
    const ar = Math.floor(a / cols);
    const ac = a % cols;
    // 線を a から伸ばして、たどり着ける牌を集める（折れ曲がり MAX_TURNS 回以内）
    const seen = new Set([a]);
    const free = (r, c) => !blocked[r * cols + c];
    let level = [[ar, ac]];
    const reached = new Set();
    const visited = new Set([`${ar},${ac}`]);
    for (let turns = 0; turns <= MAX_TURNS; turns++) {
        const next = [];
        for (const [r, c] of level) {
            for (const [dr, dc] of DIRS) {
                let nr = r + dr;
                let nc = c + dc;
                while (nr >= -1 && nr <= rows && nc >= -1 && nc <= cols) {
                    if (nr >= 0 && nr < rows && nc >= 0 && nc < cols && !free(nr, nc)) {
                        const cell = nr * cols + nc;
                        if (!seen.has(cell)) {
                            seen.add(cell);
                            reached.add(cell);
                        }
                        break;
                    }
                    const k = `${nr},${nc}`;
                    if (!visited.has(k)) {
                        visited.add(k);
                        next.push([nr, nc]);
                    }
                    nr += dr;
                    nc += dc;
                }
            }
        }
        level = next;
    }
    for (const cell of reached) out.push(cell);
    return out;
}

/**
 * 牌のあるマス cells を、つなげられる2枚ずつ順に消していく順を決める（絵柄は見ない）。行き詰まったら null
 * 返り値：消す順の [a, b] の配列
 */
function planRemoval(cols, rows, cells, random) {
    const blocked = new Uint8Array(cols * rows);
    for (const cell of cells) blocked[cell] = 1;
    const left = [...cells];
    const order = [];
    while (left.length) {
        const starts = shuffleArray([...left], random);
        let pair = null;
        for (const a of starts) {
            const partners = connectableCells(cols, rows, blocked, a);
            if (partners.length) {
                pair = [a, partners[Math.floor(random() * partners.length)]];
                break;
            }
        }
        if (!pair) return null;
        order.push(pair);
        blocked[pair[0]] = 0;
        blocked[pair[1]] = 0;
        left.splice(left.indexOf(pair[0]), 1);
        left.splice(left.indexOf(pair[1]), 1);
    }
    return order;
}

/**
 * シードから問題を作る。{ tiles, solution }（solution は、消し切れる順の [a, b]）
 * 消す順を先に決め、その順に絵柄を割り当てるので、必ず消し切れる
 */
export function generate(seed, size = DEFAULT_SIZE) {
    const { cols, rows, kinds } = SIZES[normalizeSize(size)];
    const all = Array.from({ length: cols * rows }, (_, i) => i);
    for (let attempt = 0; attempt < 200; attempt++) {
        const random = createRandom(mixSeed(seed, attempt));
        const order = planRemoval(cols, rows, all, random);
        if (!order) continue;
        const picked = shuffleArray(Array.from({ length: KIND_COUNT }, (_, i) => i), random).slice(0, kinds);
        const pairKinds = shuffleArray(picked.flatMap(kind => Array(COPIES / 2).fill(kind)), random);
        const tiles = new Array(cols * rows).fill(-1);
        order.forEach(([a, b], i) => {
            tiles[a] = pairKinds[i];
            tiles[b] = pairKinds[i];
        });
        return { tiles, solution: order };
    }
    throw new Error('問題を作れませんでした');
}

// 残りの牌の絵柄を、消し切れる並びに置き直す（並べ替え）。返り値：新しい tiles
export function reshuffle(board, seed) {
    const { cols, rows, tiles } = board;
    const cells = [];
    const counts = new Map();
    tiles.forEach((kind, cell) => {
        if (kind < 0) return;
        cells.push(cell);
        counts.set(kind, (counts.get(kind) ?? 0) + 1);
    });
    for (let attempt = 0; attempt < 200; attempt++) {
        const random = createRandom(mixSeed(seed, attempt));
        const order = planRemoval(cols, rows, cells, random);
        if (!order) continue;
        const pairKinds = shuffleArray([...counts].flatMap(([kind, n]) => Array(n / 2).fill(kind)), random);
        const next = new Array(cols * rows).fill(-1);
        order.forEach(([a, b], i) => {
            next[a] = pairKinds[i];
            next[b] = pairKinds[i];
        });
        return next;
    }
    return tiles.slice();
}

export function createGame({ seed, size = DEFAULT_SIZE, maxShuffles = DEFAULT_SHUFFLES }) {
    const id = normalizeSize(size);
    const { cols, rows } = SIZES[id];
    const { tiles } = generate(seed, id);
    return { seed, size: id, maxShuffles, cols, rows, tiles, commands: [], shuffles: 0, remaining: tiles.length, won: false };
}

export const shufflesLeft = (game) => game.maxShuffles - game.shuffles;

/**
 * 操作を1つ進める。返り値：{ ok, error?, events }
 * events：{ type: 'remove', a, b, kind, path }・{ type: 'shuffle' }・{ type: 'win' }
 */
export function applyCommand(game, command) {
    if (game.won) return { ok: false, error: '上がっています', events: [] };
    if (command?.type === 'remove') {
        const { a, b } = command;
        const valid = Number.isInteger(a) && Number.isInteger(b) && a >= 0 && b >= 0 && a < game.tiles.length && b < game.tiles.length;
        if (!valid || !(game.tiles[a] >= 0) || !(game.tiles[b] >= 0)) return { ok: false, error: 'そのマスに牌がありません', events: [] };
        if (game.tiles[a] !== game.tiles[b]) return { ok: false, error: '絵柄がちがいます', events: [] };
        const path = findPath(game, a, b);
        if (!path) return { ok: false, error: '2回までの折れ線でつなげません', events: [] };
        const kind = game.tiles[a];
        game.tiles[a] = -1;
        game.tiles[b] = -1;
        game.remaining -= 2;
        game.commands.push({ type: 'remove', a, b });
        const events = [{ type: 'remove', a, b, kind, path }];
        if (game.remaining === 0) {
            game.won = true;
            events.push({ type: 'win' });
        }
        return { ok: true, events };
    }
    if (command?.type === 'shuffle') {
        if (game.shuffles >= game.maxShuffles) return { ok: false, error: '並べ替えの回数がありません', events: [] };
        game.tiles = reshuffle(game, mixSeed(game.seed, 1000 + game.shuffles));
        game.shuffles++;
        game.commands.push({ type: 'shuffle' });
        return { ok: true, events: [{ type: 'shuffle' }] };
    }
    return { ok: false, error: '操作がわかりません', events: [] };
}

// 問題（seed・size・maxShuffles）と操作の列から、局面を作り直す。正しくない操作があれば投げる
export function replay({ seed, size, maxShuffles, commands = [] }) {
    const game = createGame({ seed, size, maxShuffles });
    for (const command of commands) {
        if (!applyCommand(game, command).ok) throw new Error('記録に正しくない操作があります');
    }
    return game;
}

// 1手戻した局面（戻せなければ null）。並べ替えも1手として戻る
export function undo(game) {
    if (!game.commands.length) return null;
    return replay({ seed: game.seed, size: game.size, maxShuffles: game.maxShuffles, commands: game.commands.slice(0, -1) });
}

// 局面の写し（探索で使う）
export const cloneGame = (game) => ({ ...game, tiles: game.tiles.slice(), commands: game.commands.slice() });
