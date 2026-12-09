/**
 * 麻雀ソリティアのルール。DOM に触れない
 *
 * 牌は、層（z）を重ねた位置（x, y）に置く。位置は半マス単位で、牌は幅2・高さ2のマスを占める（x・y が奇数なら、下の牌の間にまたがる）
 * 「取れる牌」は、上に牌がなく、かつ左か右のどちらかが空いている牌。同じ絵柄の取れる牌を2枚選ぶと消える。全部消したら上がり
 * 取れるペアがなくなったら並べ替える（回数に限りがある）。並べ替えは、残りの牌の絵柄だけを置き直し、必ず消し切れる並びにする
 *
 * 局面：{ seed, layout, maxShuffles, tiles（牌ごとの絵柄。消した牌は -1）, commands, shuffles, remaining, won }
 * 操作：{ type: 'remove', a, b }（牌の番号は、盤の形の positions の並び）・{ type: 'shuffle' }
 * 問題はシードから作る（`generate`）。消す順を先に決めてから絵柄を割り当てるので、必ず消し切れる
 * 操作の列からは `replay` で同じ局面になる（並べ替えの置き方も、シードと回数から決まる）
 *
 * 簡略化：麻雀牌の「花・季節の牌は、同じグループなら絵柄がちがっても消せる」という決まりは省き、36種類の絵柄を、どれも4枚ずつにする
 */

import { createRandom, shuffle as shuffleArray } from './random.js';

export const KIND_COUNT = 36;
export const COPIES = 4; // 1つの絵柄の枚数
export const SHUFFLE_CHOICES = [0, 1, 3, 5];
export const DEFAULT_SHUFFLES = 3;

export const KIND_NAMES = [
    'りんご', 'さくらんぼ', 'レモン', 'ぶどう', 'いちご', 'みかん', 'スイカ', 'さかな', 'ことり', 'ねこ', 'うさぎ', 'きのこ',
    'ほし', 'ハート', 'つき', 'たいよう', 'くも', 'しずく', 'はっぱ', 'はな', 'クローバー', 'ベル', 'かぎ', 'はた',
    'いかり', 'おうかん', 'ほうせき', 'かさ', 'き', 'ゆき', 'いなずま', 'おんぷ', 'てんとうむし', 'まと', 'いえ', 'アイス'
];

// ---- 盤の形 ----

// 牌の位置を並べる小さな部品。層 z に、列 c0〜c1・行 r0〜r1 の牌（1マス = 半マス2つ分）を敷き詰める。dx・dy は半マス単位のずらし
const block = (z, c0, c1, r0, r1, dx = 0, dy = 0) => {
    const out = [];
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) out.push({ x: c * 2 + dx, y: r * 2 + dy, z });
    return out;
};

// タートル：5層・144枚の定番の形
const TURTLE = [
    ...block(0, 1, 12, 0, 0), ...block(0, 3, 10, 1, 1), ...block(0, 2, 11, 2, 2), ...block(0, 1, 12, 3, 4),
    ...block(0, 2, 11, 5, 5), ...block(0, 3, 10, 6, 6), ...block(0, 1, 12, 7, 7),
    { x: 0, y: 7, z: 0 }, { x: 26, y: 7, z: 0 }, { x: 28, y: 7, z: 0 }, // 左に1枚・右に2枚
    ...block(1, 4, 9, 1, 6), ...block(2, 5, 8, 2, 5), ...block(3, 6, 7, 3, 4),
    { x: 13, y: 7, z: 4 }
];

// ピラミッド：4層・108枚
const PYRAMID = [...block(0, 0, 9, 0, 5), ...block(1, 1, 8, 1, 4), ...block(2, 2, 7, 2, 3), ...block(3, 3, 6, 2, 2, 0, 1)];

// 小さな形：3層・48枚
const SMALL = [...block(0, 0, 7, 0, 3), ...block(1, 1, 6, 1, 2), ...block(2, 2, 5, 1, 1, 0, 1)];

/**
 * 盤の形から、牌どうしの上下・左右の関係を調べておく（上：この牌を覆う牌、左・右：同じ層で横に並ぶ牌）
 * 返り値：{ n, pos, above, left, right, size: { w, h, depth } }（w・h は半マス単位、depth は層の数）
 */
export function geometryOf(positions) {
    const n = positions.length;
    const above = [];
    const left = [];
    const right = [];
    for (let i = 0; i < n; i++) {
        const p = positions[i];
        above.push([]);
        left.push([]);
        right.push([]);
        for (let j = 0; j < n; j++) {
            const q = positions[j];
            if (i === j) continue;
            if (q.z === p.z + 1 && Math.abs(q.x - p.x) < 2 && Math.abs(q.y - p.y) < 2) above[i].push(j);
            if (q.z === p.z && Math.abs(q.y - p.y) < 2) {
                if (q.x === p.x - 2) left[i].push(j);
                if (q.x === p.x + 2) right[i].push(j);
            }
        }
    }
    const size = {
        w: Math.max(...positions.map(p => p.x)) + 2,
        h: Math.max(...positions.map(p => p.y)) + 2,
        depth: Math.max(...positions.map(p => p.z)) + 1
    };
    return { n, pos: positions, above, left, right, size };
}

export const LAYOUTS = {
    turtle: { label: 'タートル', positions: TURTLE },
    pyramid: { label: 'ピラミッド', positions: PYRAMID },
    small: { label: '小さな形', positions: SMALL }
};
export const LAYOUT_IDS = Object.keys(LAYOUTS);
export const DEFAULT_LAYOUT = 'turtle';
for (const layout of Object.values(LAYOUTS)) {
    layout.geom = geometryOf(layout.positions);
    layout.kinds = layout.positions.length / COPIES;
}

export const normalizeLayout = (id) => (LAYOUTS[id] ? id : DEFAULT_LAYOUT);
export const normalizeShuffles = (n) => (SHUFFLE_CHOICES.includes(n) ? n : DEFAULT_SHUFFLES);
export const geometry = (layout) => LAYOUTS[normalizeLayout(layout)].geom;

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

// ---- 取れる牌 ----

// 牌 i が今あるか（tiles は牌ごとの絵柄。あるときは 0 以上）
const present = (tiles, i) => tiles[i] >= 0;

/**
 * 牌 i が取れるか。上に牌がなく、左か右のどちらかが空いている
 * tiles の代わりに、あるかどうかを返す関数でもよい
 */
export function isFree(geom, tiles, i) {
    if (!present(tiles, i)) return false;
    if (geom.above[i].some(j => present(tiles, j))) return false;
    return !geom.left[i].some(j => present(tiles, j)) || !geom.right[i].some(j => present(tiles, j));
}

// 取れる牌の番号の並び
export function freeTiles(geom, tiles) {
    const out = [];
    for (let i = 0; i < geom.n; i++) if (isFree(geom, tiles, i)) out.push(i);
    return out;
}

// 取れるペア（同じ絵柄の取れる牌2枚）をすべて：[{ a, b }]
export function legalPairs(game) {
    const geom = geometry(game.layout);
    const byKind = new Map();
    for (const i of freeTiles(geom, game.tiles)) {
        const kind = game.tiles[i];
        if (!byKind.has(kind)) byKind.set(kind, []);
        byKind.get(kind).push(i);
    }
    const pairs = [];
    for (const cells of byKind.values()) {
        for (let i = 0; i < cells.length; i++) for (let j = i + 1; j < cells.length; j++) pairs.push({ a: cells[i], b: cells[j] });
    }
    return pairs;
}

export const legalCommands = (game) => legalPairs(game).map(({ a, b }) => ({ type: 'remove', a, b }));

// ---- 問題の作り方 ----

/**
 * 牌のある番号 cells を、取れる2枚ずつ順に消していく順を決める（絵柄は見ない）。行き詰まったら null
 * 最後の1組になるまで、消したあとに取れる牌が2枚以上残る組だけを選ぶ（1枚しか取れないと、組が作れない）
 * 返り値：消す順の [a, b] の配列
 */
function planRemoval(geom, cells, random) {
    const work = new Int8Array(geom.n).fill(-1);
    for (const i of cells) work[i] = 0;
    const order = [];
    for (let left = cells.length; left > 0; left -= 2) {
        const free = shuffleArray(freeTiles(geom, work), random);
        let pair = null;
        for (let i = 0; i < free.length && !pair; i++) {
            for (let j = i + 1; j < free.length && !pair; j++) {
                work[free[i]] = -1;
                work[free[j]] = -1;
                if (left === 2 || freeTiles(geom, work).length >= 2) pair = [free[i], free[j]];
                else {
                    work[free[i]] = 0;
                    work[free[j]] = 0;
                }
            }
        }
        if (!pair) return null;
        order.push(pair);
    }
    return order;
}

/**
 * シードから問題を作る。{ tiles, solution }（solution は、消し切れる順の [a, b]）
 * 消す順を先に決め、その順に絵柄を割り当てるので、必ず消し切れる
 */
export function generate(seed, layout = DEFAULT_LAYOUT) {
    const id = normalizeLayout(layout);
    const { geom, kinds } = LAYOUTS[id];
    const all = Array.from({ length: geom.n }, (_, i) => i);
    for (let attempt = 0; attempt < 200; attempt++) {
        const random = createRandom(mixSeed(seed, attempt));
        const order = planRemoval(geom, all, random);
        if (!order) continue;
        const picked = shuffleArray(Array.from({ length: KIND_COUNT }, (_, i) => i), random).slice(0, kinds);
        const pairKinds = shuffleArray(picked.flatMap(kind => Array(COPIES / 2).fill(kind)), random);
        const tiles = new Array(geom.n).fill(-1);
        order.forEach(([a, b], i) => {
            tiles[a] = pairKinds[i];
            tiles[b] = pairKinds[i];
        });
        return { tiles, solution: order };
    }
    throw new Error('問題を作れませんでした');
}

// 残りの牌の絵柄を、消し切れる並びに置き直す（並べ替え）。返り値：新しい tiles
export function reshuffle(game, seed) {
    const geom = geometry(game.layout);
    const cells = [];
    const counts = new Map();
    game.tiles.forEach((kind, i) => {
        if (kind < 0) return;
        cells.push(i);
        counts.set(kind, (counts.get(kind) ?? 0) + 1);
    });
    for (let attempt = 0; attempt < 200; attempt++) {
        const random = createRandom(mixSeed(seed, attempt));
        const order = planRemoval(geom, cells, random);
        if (!order) continue;
        const pairKinds = shuffleArray([...counts].flatMap(([kind, n]) => Array(n / 2).fill(kind)), random);
        const next = new Array(geom.n).fill(-1);
        order.forEach(([a, b], i) => {
            next[a] = pairKinds[i];
            next[b] = pairKinds[i];
        });
        return next;
    }
    return game.tiles.slice();
}

export function createGame({ seed, layout = DEFAULT_LAYOUT, maxShuffles = DEFAULT_SHUFFLES }) {
    const id = normalizeLayout(layout);
    const { tiles } = generate(seed, id);
    return { seed, layout: id, maxShuffles, tiles, commands: [], shuffles: 0, remaining: tiles.length, won: false };
}

export const shufflesLeft = (game) => game.maxShuffles - game.shuffles;

/**
 * 操作を1つ進める。返り値：{ ok, error?, events }
 * events：{ type: 'remove', a, b, kind }・{ type: 'shuffle' }・{ type: 'win' }
 */
export function applyCommand(game, command) {
    if (game.won) return { ok: false, error: '上がっています', events: [] };
    if (command?.type === 'remove') {
        const { a, b } = command;
        const valid = Number.isInteger(a) && Number.isInteger(b) && a !== b && a >= 0 && b >= 0 && a < game.tiles.length && b < game.tiles.length;
        if (!valid || !present(game.tiles, a) || !present(game.tiles, b)) return { ok: false, error: 'その牌はありません', events: [] };
        if (game.tiles[a] !== game.tiles[b]) return { ok: false, error: '絵柄がちがいます', events: [] };
        const geom = geometry(game.layout);
        if (!isFree(geom, game.tiles, a) || !isFree(geom, game.tiles, b)) return { ok: false, error: '取れない牌があります', events: [] };
        const kind = game.tiles[a];
        game.tiles[a] = -1;
        game.tiles[b] = -1;
        game.remaining -= 2;
        game.commands.push({ type: 'remove', a, b });
        const events = [{ type: 'remove', a, b, kind }];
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

// 問題（seed・layout・maxShuffles）と操作の列から、局面を作り直す。正しくない操作があれば投げる
export function replay({ seed, layout, maxShuffles, commands = [] }) {
    const game = createGame({ seed, layout, maxShuffles });
    for (const command of commands) {
        if (!applyCommand(game, command).ok) throw new Error('記録に正しくない操作があります');
    }
    return game;
}

// 1手戻した局面（戻せなければ null）。並べ替えも1手として戻る
export function undo(game) {
    if (!game.commands.length) return null;
    return replay({ seed: game.seed, layout: game.layout, maxShuffles: game.maxShuffles, commands: game.commands.slice(0, -1) });
}

// 局面の写し（探索で使う）
export const cloneGame = (game) => ({ ...game, tiles: game.tiles.slice(), commands: game.commands.slice() });
