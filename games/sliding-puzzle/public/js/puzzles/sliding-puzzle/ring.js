/**
 * 輪ずらし（行と列を輪のようにずらす。空きマスはない）。DOM に触れない
 * 盤：1 〜 size² の数字。完成は左上から順。問題は { size, tiles, ring: true }、状態は { moves: [code …] }
 * code は1マスずらす1手：行か列（0=行 1=列）× 2size + 何本目 × 2 + 向き（0=右・下 1=左・上）
 * 幅が奇数の盤は、どの手も偶置換なので、偶置換の並びだけが解ける（偶数の盤は全部解ける）
 * 解き方：左上から順に、3 枚の入れ替え（行と列を交互にずらす4操作）で 1 枚ずつ置く。最短ではない
 */

export const codeOf = (size, axis, line, dir) => axis * 2 * size + line * 2 + (dir > 0 ? 0 : 1);
export const decode = (size, code) => ({ axis: code >= 2 * size ? 1 : 0, line: Math.floor((code % (2 * size)) / 2), dir: code % 2 ? -1 : 1 });
export const isCode = (size, code) => Number.isInteger(code) && code >= 0 && code < 4 * size;
const inverse = (code) => code ^ 1;

export const lineCells = (size, axis, line) => Array.from({ length: size }, (_, i) => (axis ? i * size + line : line * size + i));

// マス cell にある札が、code のあとに行くマス
export function moveCell(size, cell, code) {
    const { axis, line, dir } = decode(size, code);
    const r = Math.floor(cell / size);
    const c = cell % size;
    if (axis ? c !== line : r !== line) return cell;
    return axis ? ((r + dir + size) % size) * size + c : r * size + (c + dir + size) % size;
}

export function shift(size, tiles, code) {
    const next = tiles.slice();
    tiles.forEach((v, cell) => { next[moveCell(size, cell, code)] = v; });
    return next;
}

export const isRingGoal = (tiles) => tiles.every((v, i) => v === i + 1);

export function isEven(tiles) {
    const seen = new Array(tiles.length).fill(false);
    let swaps = 0;
    for (let i = 0; i < tiles.length; i++) {
        for (let j = i, first = true; !seen[j]; j = tiles[j] - 1, first = false) {
            seen[j] = true;
            if (!first) swaps++;
        }
    }
    return swaps % 2 === 0;
}

export function validRing(puzzle) {
    const size = puzzle?.size;
    const tiles = puzzle?.tiles;
    if (!Number.isInteger(size) || size < 3 || size > 5 || !Array.isArray(tiles) || tiles.length !== size * size) return false;
    if (new Set(tiles).size !== tiles.length || !tiles.every(v => Number.isInteger(v) && v >= 1 && v <= size * size)) return false;
    return size % 2 === 0 || isEven(tiles);
}

export function ringAfter(puzzle, moves) {
    if (!validRing(puzzle) || !Array.isArray(moves)) return null;
    let tiles = puzzle.tiles.slice();
    for (const code of moves) {
        if (!isCode(puzzle.size, code)) return null;
        tiles = shift(puzzle.size, tiles, code);
    }
    return tiles;
}

export function scramble(size, random, shuffle) {
    for (;;) {
        const tiles = shuffle(Array.from({ length: size * size }, (_, i) => i + 1), random);
        if (size % 2 === 1 && !isEven(tiles)) [tiles[0], tiles[1]] = [tiles[1], tiles[0]];
        if (tiles.filter((v, i) => v !== i + 1).length * 2 > tiles.length) return tiles;
    }
}

// ---------- 解き方 ----------

// 4操作（行 a を k、列 b を l、行を戻す、列を戻す）の 3 枚の巡回。key は「どこの札がどこへ行くか」
const tables = new Map();
function commutators(size) {
    if (tables.has(size)) return tables.get(size);
    const table = new Map();
    const repeat = (axis, line, k) => Array.from({ length: Math.min(k, size - k) }, () => codeOf(size, axis, line, k * 2 <= size ? 1 : -1));
    for (let r = 0; r < size; r++) {
        for (let c = 0; c < size; c++) {
            for (let k = 1; k < size; k++) {
                for (let l = 1; l < size; l++) {
                    for (const [first, second] of [[0, 1], [1, 0]]) {
                        const a = first === 0 ? r : c;
                        const b = second === 0 ? r : c;
                        const path = [...repeat(first, a, k), ...repeat(second, b, l), ...repeat(first, a, size - k), ...repeat(second, b, size - l)];
                        const moved = [];
                        for (let cell = 0; cell < size * size; cell++) {
                            const to = path.reduce((p, code) => moveCell(size, p, code), cell);
                            if (to !== cell) moved.push([cell, to]);
                        }
                        if (moved.length !== 3) continue;
                        for (const [from, to] of moved) {
                            const third = moved.find(m => m[0] === to)[1];
                            const key = `${from},${to},${third}`;
                            if (!table.has(key) || table.get(key).length > path.length) table.set(key, path);
                        }
                    }
                }
            }
        }
    }
    tables.set(size, table);
    return table;
}

// マス [a, b, c] の札を a→b→c→a と回す手順。準備の手で L 字の位置へ運び、回して、準備を戻す
function cycle(size, start, table) {
    const key = (p) => p.join(',');
    const seen = new Set([key(start)]);
    let frontier = [{ pos: start, path: [] }];
    while (frontier.length) {
        const next = [];
        for (const { pos, path } of frontier) {
            const found = table.get(key(pos));
            if (found) return [...path, ...found, ...path.map(inverse).reverse()];
            for (let code = 0; code < 4 * size; code++) {
                const moved = pos.map(p => moveCell(size, p, code));
                if (seen.has(key(moved))) continue;
                seen.add(key(moved));
                next.push({ pos: moved, path: [...path, code] });
            }
        }
        frontier = next;
    }
    return null;
}

// 打ち消し合う手と、1周ぶんの手を除く
function tidy(size, path) {
    const out = [];
    for (const code of path) {
        if (out.length && out[out.length - 1] === inverse(code)) out.pop();
        else {
            out.push(code);
            if (out.length >= size && out.slice(-size).every(m => m === code)) out.length -= size;
        }
    }
    return out;
}

/** 並べ終える手順（最短ではない）。解けない並びなら null */
export function ringPath(size, start) {
    if (!validRing({ size, tiles: start })) return null;
    let tiles = start.slice();
    const path = [];
    const apply = (codes) => codes.forEach(code => { tiles = shift(size, tiles, code); path.push(code); });
    if (!isEven(tiles)) apply([codeOf(size, 0, 0, 1)]);
    const table = commutators(size);
    for (let target = 0; target < size * size; target++) {
        if (tiles[target] === target + 1) continue;
        const source = tiles.indexOf(target + 1);
        // 3 枚目は、まだ置いていないマス。今の札の行き先があれば、それを先に
        const home = tiles[target] - 1;
        const others = home !== source ? [home] : [];
        for (let u = target + 1; u < size * size; u++) if (u !== source && !others.includes(u)) others.push(u);
        let best = null;
        for (const u of others.slice(0, 4)) {
            const found = cycle(size, [source, target, u], table);
            if (found && (!best || found.length < best.length)) best = found;
        }
        apply(best);
    }
    return tidy(size, path);
}

const cache = new Map();
export function ringPathFrom(size, tiles) {
    const keyOf = (t) => `${size}:${t.join(',')}`;
    const hit = cache.get(keyOf(tiles));
    if (hit) return hit;
    const path = ringPath(size, tiles);
    if (!path) return null;
    if (cache.size > 20000) cache.clear();
    let walk = tiles.slice();
    path.forEach((code, i) => {
        cache.set(keyOf(walk), path.slice(i));
        walk = shift(size, walk, code);
    });
    return cache.get(keyOf(tiles)) ?? [];
}
