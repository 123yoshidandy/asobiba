/**
 * 三枚そろえのロジック（DOM に触れない）
 *   問題  { tiles: [[x, y, z, 絵], …] } x・y は札の半分を1とする位置、z は段（大きいほど上）。札は 2×2
 *   状態  { moves: '…' } 取った札。2文字（36進）で1枚
 *   入力  { take: 番号 } か { back: true }
 * 上に札が重なっていない札だけを取れる。取った札は置き場（7つ）に入り、同じ絵が3枚そろうと消える
 */

export const SLOTS = 7;
export const KINDS = 14;

export function validPuzzle(puzzle) {
    const tiles = puzzle?.tiles;
    return Array.isArray(tiles) && tiles.length > 0 && tiles.length <= 99
        && tiles.every(t => Array.isArray(t) && t.length === 4 && t.every(n => Number.isInteger(n) && n >= 0 && n <= 40) && t[3] < KINDS);
}

export const overlaps = (a, b) => Math.abs(a[0] - b[0]) < 2 && Math.abs(a[1] - b[1]) < 2;

const coverCache = new WeakMap();
// 札ごとの、上に重なっている札の番号
export function coversOf(tiles) {
    if (!coverCache.has(tiles)) coverCache.set(tiles, tiles.map(a => tiles.flatMap((b, j) => (b[2] > a[2] && overlaps(a, b) ? [j] : []))));
    return coverCache.get(tiles);
}

export const isFree = (tiles, taken, i) => !taken[i] && coversOf(tiles)[i].every(j => taken[j]);

// { taken: [真偽…], tray: [絵…]（入れた順）, count }。おかしい状態は null
export function playedState(puzzle, state) {
    if (!validPuzzle(puzzle)) return null;
    const moves = state?.moves;
    if (typeof moves !== 'string' || moves.length % 2 || moves.length > puzzle.tiles.length * 2) return null;
    const { tiles } = puzzle;
    const taken = new Array(tiles.length).fill(false);
    let tray = [];
    for (let k = 0; k < moves.length; k += 2) {
        const i = parseInt(moves.slice(k, k + 2), 36);
        if (!(i >= 0 && i < tiles.length) || !isFree(tiles, taken, i) || tray.length >= SLOTS) return null;
        taken[i] = true;
        tray = addToTray(tray, tiles[i][3]);
    }
    return { taken, tray, count: moves.length / 2 };
}

// 置き場に入れる。同じ絵は隣に並べ、3枚で消す
export function addToTray(tray, kind) {
    const next = tray.slice();
    const at = next.lastIndexOf(kind);
    next.splice(at < 0 ? next.length : at + 1, 0, kind);
    return next.filter(k => k === kind).length >= 3 ? next.filter(k => k !== kind) : next;
}

export const encodeTake = (i) => i.toString(36).padStart(2, '0');

export function applyMove(puzzle, state, input) {
    const now = playedState(puzzle, state);
    if (!now || !input || typeof input !== 'object') return state;
    if (input.back === true) return state.moves ? { moves: state.moves.slice(0, -2) } : state;
    const i = input.take;
    if (!Number.isInteger(i) || i < 0 || i >= puzzle.tiles.length || now.tray.length >= SLOTS || !isFree(puzzle.tiles, now.taken, i)) return state;
    return { moves: state.moves + encodeTake(i) };
}

/**
 * ここから全部取る順を探す（打ち切りは節の数）。置き場の中身は取った札だけで決まるので、行き止まりは取った札の組で覚える
 * { status: 'solved', order } | { status: 'dead' } | { status: 'limit' }
 */
export function solveFrom(puzzle, start, nodeLimit = 4000) {
    const { tiles } = puzzle;
    const taken = start.taken.slice();
    const failed = new Set();
    const order = [];
    let nodes = 0;
    let limited = false;
    const dfs = (tray, left) => {
        if (!left) return true;
        if (++nodes > nodeLimit) { limited = true; return false; }
        const key = taken.map(t => (t ? '1' : '0')).join('');
        if (failed.has(key)) return false;
        const free = [];
        for (let i = 0; i < tiles.length; i++) if (isFree(tiles, taken, i)) free.push(i);
        const inTray = new Array(KINDS).fill(0);
        for (const kind of tray) inTray[kind]++;
        const inFree = new Array(KINDS).fill(0);
        for (const i of free) inFree[tiles[i][3]]++;
        // 3枚目になる札は、取って損がないので、それだけを調べる
        const third = free.find(i => inTray[tiles[i][3]] === 2);
        const value = (i) => {
            const kind = tiles[i][3];
            return (inTray[kind] + inFree[kind] >= 3 ? 100 : 0) + inTray[kind] * 40 + Math.min(inFree[kind], 3) * 8 + tiles[i][2];
        };
        const choices = third !== undefined ? [third] : free.sort((a, b) => value(b) - value(a));
        for (const i of choices) {
            const next = addToTray(tray, tiles[i][3]);
            if (next.length >= SLOTS) continue;
            taken[i] = true;
            order.push(i);
            if (dfs(next, left - 1)) return true;
            order.pop();
            taken[i] = false;
            if (limited) return false;
        }
        failed.add(key);
        return false;
    };
    const left = taken.filter(t => !t).length;
    if (dfs(start.tray, left)) return { status: 'solved', order };
    return { status: limited ? 'limit' : 'dead' };
}
