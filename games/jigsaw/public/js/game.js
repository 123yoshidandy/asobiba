/**
 * ジグソーパズルのルール。DOM に触れない
 *
 * 絵（art.js の PICTURE_COUNT 枚のうちの1枚）を、cols × rows のピースに切り分ける。切り口はシードから作る（shape.js）
 * ピースを、正しい場所の近くに置くとはまる。全部はまったら上がり
 *
 * 局面：{ seed, count, picture, cols, rows, order（トレイに並ぶ順のピース番号）, placed（ピースごとのはまったか）, commands, remaining, won,
 *        rotate（回転ありか）, rot（ピースごとの向き。時計回りに 90 度の何回分か。0 が正しい向き） }
 * ピースの番号 = row * cols + col
 * 操作：{ type: 'place', piece }（はめる。置く場所の近さは画面が確かめる：nearSlot）
 * 回転ありでは、向きが 0 のピースだけはまる。向きは turnPiece で変え、操作の列には入れない（保存には rot を別に持つ）
 * 操作の列からは `replay` で同じ局面になる
 */

import { createRandom, hashSeed, shuffle as shuffleArray } from './random.js';
import { createCut, PIC_W, PIC_H } from './shape.js';

// 絵は 400×300（4:3）。12・48 ピースは正方形、24・96 ピースは縦が1割ほど長いピースになる
export const SIZES = {
    12: { cols: 4, rows: 3 },
    24: { cols: 6, rows: 4 },
    48: { cols: 8, rows: 6 },
    96: { cols: 12, rows: 8 }
};
export const COUNTS = [12, 24, 48, 96];
export const DEFAULT_COUNT = 24;
export const PICTURE_COUNT = 10;
// 正しい場所からどれだけずれていても、はめてよいか（ピースの1辺に対する割合。中心どうしの距離）
export const SNAP = 0.6;

export const normalizeCount = (n) => (COUNTS.includes(Number(n)) ? Number(n) : DEFAULT_COUNT);
// 絵の番号。範囲外・知らない値は null（おまかせ）
export const normalizePicture = (n) => (n !== null && n !== undefined && n !== '' && Number.isInteger(Number(n)) && Number(n) >= 0 && Number(n) < PICTURE_COUNT ? Number(n) : null);

// 候補を順に作るための混ぜ合わせ（base と番号から決まる）
export function mixSeed(base, index) {
    let h = (base ^ Math.imul(index + 1, 0x9E3779B1)) >>> 0;
    h = Math.imul(h ^ (h >>> 16), 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 0xC2B2AE35) >>> 0;
    return (h ^ (h >>> 16)) >>> 0;
}

// 文字列（日付など）からシードを作る
export const seedFromText = (text) => hashSeed(text);

export const normalizeSeed = (value) => {
    const n = Number(value);
    return Number.isInteger(n) && n >= 0 && n < 2 ** 32 ? n : null;
};

// シードから決まる絵の番号（おまかせのとき）
export const pictureOfSeed = (seed) => mixSeed(seed, 7) % PICTURE_COUNT;

export function createGame({ seed, count = DEFAULT_COUNT, picture, rotate = false }) {
    const n = normalizeCount(count);
    const { cols, rows } = SIZES[n];
    const order = shuffleArray(Array.from({ length: n }, (_, i) => i), createRandom(mixSeed(seed, 3)));
    const turn = createRandom(mixSeed(seed, 5));
    const rot = Array.from({ length: n }, () => (rotate === true ? Math.floor(turn() * 4) : 0));
    return {
        seed, count: n, picture: normalizePicture(picture) ?? pictureOfSeed(seed), cols, rows, order, rotate: rotate === true, rot,
        placed: Array(n).fill(false), commands: [], remaining: n, won: false
    };
}

// 切り口（局面ごとに1回だけ作る）
const cuts = new WeakMap();
export function cutOf(game) {
    let cut = cuts.get(game);
    if (!cut) {
        cut = createCut({ seed: mixSeed(game.seed, 1), cols: game.cols, rows: game.rows });
        cuts.set(game, cut);
    }
    return cut;
}

// ピースの行・列
export const rowColOf = (game, piece) => ({ r: Math.floor(piece / game.cols), c: piece % game.cols });

// 縁のピースか・角のピースか
export const isEdgePiece = (game, piece) => {
    const { r, c } = rowColOf(game, piece);
    return r === 0 || c === 0 || r === game.rows - 1 || c === game.cols - 1;
};

// 隣のピースの番号（上・右・下・左のうち、盤の中にあるもの）
export function neighborsOf(game, piece) {
    const { r, c } = rowColOf(game, piece);
    const list = [];
    if (r > 0) list.push(piece - game.cols);
    if (c < game.cols - 1) list.push(piece + 1);
    if (r < game.rows - 1) list.push(piece + game.cols);
    if (c > 0) list.push(piece - 1);
    return list;
}

// ピースが正しくはまったときの中心（絵の座標）
export function slotCenter(game, piece) {
    const { r, c } = rowColOf(game, piece);
    return { x: (c + 0.5) * (PIC_W / game.cols), y: (r + 0.5) * (PIC_H / game.rows) };
}

// 絵の座標 (x, y) にピースの中心を置いたとき、はまるほど近いか
export function nearSlot(game, piece, x, y) {
    const center = slotCenter(game, piece);
    return Math.hypot(center.x - x, center.y - y) <= Math.min(PIC_W / game.cols, PIC_H / game.rows) * SNAP;
}

// トレイに残っているピース（並ぶ順）
export const trayPieces = (game) => game.order.filter(piece => !game.placed[piece]);

/**
 * 操作を1つ進める。返り値：{ ok, error?, events }
 * events：{ type: 'place', piece, joined（このピースの隣で、すでにはまっているピース） }・{ type: 'win' }
 */
export function applyCommand(game, command) {
    if (game.won) return { ok: false, error: '上がっています', events: [] };
    if (command?.type !== 'place') return { ok: false, error: '操作がわかりません', events: [] };
    const { piece } = command;
    if (!Number.isInteger(piece) || piece < 0 || piece >= game.count) return { ok: false, error: 'そのピースはありません', events: [] };
    if (game.placed[piece]) return { ok: false, error: 'すでにはまっています', events: [] };
    if (game.rot[piece] !== 0) return { ok: false, error: '向きが違います', events: [] };
    game.placed[piece] = true;
    game.remaining--;
    game.commands.push({ type: 'place', piece });
    const events = [{ type: 'place', piece, joined: neighborsOf(game, piece).filter(p => game.placed[p]) }];
    if (game.remaining === 0) {
        game.won = true;
        events.push({ type: 'win' });
    }
    return { ok: true, events };
}

// トレイのピースを、時計回りに 90 度回す（回せなければ false）
export function turnPiece(game, piece) {
    if (!game.rotate || game.won || game.placed[piece] !== false) return false;
    game.rot[piece] = (game.rot[piece] + 1) % 4;
    return true;
}

// 問題（seed・count・picture・rotate）と操作の列から、局面を作り直す。正しくない操作があれば投げる
// rot：保存しておいた向き（回転ありのときだけ。はめたピースは正しい向きになる）
export function replay({ seed, count, picture, rotate, rot, commands = [] }) {
    const game = createGame({ seed, count, picture, rotate });
    if (game.rotate && Array.isArray(rot) && rot.length === game.count) game.rot = rot.map(v => ([1, 2, 3].includes(v) ? v : 0));
    for (const command of commands) {
        if (game.placed[command?.piece] === false) game.rot[command.piece] = 0;
        if (!applyCommand(game, command).ok) throw new Error('記録に正しくない操作があります');
    }
    return game;
}

// 1手戻した局面（戻せなければ null）
export function undo(game) {
    if (!game.commands.length) return null;
    return replay({ seed: game.seed, count: game.count, picture: game.picture, rotate: game.rotate, rot: game.rot, commands: game.commands.slice(0, -1) });
}

export const PICTURE_SIZE = { w: PIC_W, h: PIC_H };
