/**
 * カントリーロード（Country Road）のロジック。DOM に触れない（サーバーとテストでもそのまま動く）
 *
 * ルール：盤面は太い線で「国」（部屋）に分かれている。マスの中心を結ぶ縦横の線で、1つの閉じた輪を作る（交わらず、枝分かれしない）
 *   (1) 輪は、すべての国を通る（どの国も1マス以上）
 *   (2) 数字のある国では、輪が通るマスの数がその数字に等しい
 *   (3) 輪が通らないマスは、同じ国の中ではタテヨコにひとつながりになる（国の中で、輪が通らないマスが2つ以上のかたまりに分かれない）
 *   (4) 別の国の、輪が通らないマスどうしは、タテヨコにとなり合わない
 * 問題：{ width, height, rooms: [マスごとの国の番号 …], clues: [国ごとの数字（なければ 0） …] }
 *       マスは左上から行ごとの番号。国の番号は、国のいちばん小さいマスの番号の小さい順（0 から）。数字は、国のいちばん小さいマスに出す
 * 状態：{ edges: [0 未定・1 線・2 × …]（辺ごと）}
 * 入力：{ edges: [辺…], value: 0|1|2 }
 *
 * 辺は、となり合うマスの中心を結ぶ。横の辺（上から r 行目の、左から c 番目と c+1 番目の間）が r * (width - 1) + c、
 * その後に縦の辺（上から r 番目と r+1 番目の行の間の、左から c 列目）が height * (width - 1) + r * width + c
 * 方向は 0 上・1 右・2 下・3 左
 */

import { createRandom, randomInt, shuffle } from '../../random.js';

// 辺の印
export const EMPTY = 0;
export const LINE = 1;
export const CROSS = 2;

export const SIZES = { easy: 5, normal: 7, hard: 9 };
// 解が1つか確かめるときの、場合分けの手数の上限（超えたら、その確かめは「だめ」として扱う）
export const NODE_BUDGET = { easy: 400, normal: 60, hard: 130 };

// ---------- 盤面の形 ----------

const geometryCache = new Map();
export function geometry(width, height) {
    const key = `${width}x${height}`;
    if (geometryCache.has(key)) return geometryCache.get(key);
    const horizontal = height * (width - 1);
    const edgeCount = horizontal + (height - 1) * width;
    const hEdge = (r, c) => (r < 0 || r >= height || c < 0 || c >= width - 1 ? -1 : r * (width - 1) + c);
    const vEdge = (r, c) => (r < 0 || r >= height - 1 || c < 0 || c >= width ? -1 : horizontal + r * width + c);
    const edgeEnds = [];
    for (let r = 0; r < height; r++) for (let c = 0; c < width - 1; c++) edgeEnds.push([r * width + c, r * width + c + 1]);
    for (let r = 0; r < height - 1; r++) for (let c = 0; c < width; c++) edgeEnds.push([r * width + c, (r + 1) * width + c]);
    const cellCount = width * height;
    const cellEdges = []; // cellEdges[マス][方向]：そのマスから出る辺（盤の外なら -1）
    const next = []; // next[マス][方向]：となりのマス（盤の外なら -1）
    for (let r = 0; r < height; r++) {
        for (let c = 0; c < width; c++) {
            cellEdges.push([vEdge(r - 1, c), hEdge(r, c), vEdge(r, c), hEdge(r, c - 1)]);
            next.push([r > 0 ? (r - 1) * width + c : -1, c < width - 1 ? r * width + c + 1 : -1, r < height - 1 ? (r + 1) * width + c : -1, c > 0 ? r * width + c - 1 : -1]);
        }
    }
    const vertexEdges = cellEdges.map(edges => edges.filter(edge => edge >= 0));
    const neighbors = next.map(cells => cells.filter(cell => cell >= 0));
    const geo = { width, height, horizontal, edgeCount, cellCount, edgeEnds, cellEdges, next, vertexEdges, neighbors };
    geometryCache.set(key, geo);
    return geo;
}

export const geometryOf = (puzzle) => geometry(puzzle.width, puzzle.height);

// 問題の形が正しいか（オンラインで届いた問題・状態を扱う前の確かめ）
export function validPuzzle(puzzle) {
    if (!Number.isInteger(puzzle?.width) || !Number.isInteger(puzzle?.height) || puzzle.width < 2 || puzzle.height < 2) return false;
    if (!Array.isArray(puzzle.rooms) || puzzle.rooms.length !== puzzle.width * puzzle.height) return false;
    if (!puzzle.rooms.every(x => Number.isInteger(x) && x >= 0)) return false;
    const count = Math.max(...puzzle.rooms) + 1;
    return Array.isArray(puzzle.clues) && puzzle.clues.length === count && puzzle.clues.every(x => Number.isInteger(x) && x >= 0);
}

// 問題ごとの、解くための道具（解くたびに作らないよう、問題のオブジェクトごとに覚える）
const modelCache = new WeakMap();
export const forgetModel = (puzzle) => { modelCache.delete(puzzle); };
export function modelOf(puzzle) {
    let model = modelCache.get(puzzle);
    if (!model) {
        const geo = geometryOf(puzzle);
        const room = Int32Array.from(puzzle.rooms);
        const roomCount = puzzle.clues.length;
        const roomCells = Array.from({ length: roomCount }, () => []);
        room.forEach((r, cell) => { roomCells[r].push(cell); });
        // 国の境（となり合うマスの国が違う辺）
        const border = new Uint8Array(geo.edgeCount);
        geo.edgeEnds.forEach(([a, b], edge) => { if (room[a] !== room[b]) border[edge] = 1; });
        // 国をまたいでとなり合うマス
        const across = geo.neighbors.map((list, cell) => list.filter(n => room[n] !== room[cell]));
        const within = geo.neighbors.map((list, cell) => list.filter(n => room[n] === room[cell]));
        const cellInts = () => new Int32Array(geo.cellCount);
        const scratch = { deg: new Uint8Array(geo.cellCount), seen: new Uint8Array(geo.edgeCount), disc: cellInts(), low: cellInts(), zc: cellInts(), par: cellInts(), next: cellInts(), stack: cellInts() };
        model = { geo, room, roomCount, roomCells, clue: Int32Array.from(puzzle.clues), border, across, within, scratch };
        modelCache.set(puzzle, model);
    }
    return model;
}

// ---------- 判定 ----------

// 国の中の、状態が bad でないマス（cells のうち ok が真のもの）が、国の中でつながっているか（かたまりの数を返す）
function componentCount(model, cells, ok) {
    const seen = new Set();
    let count = 0;
    for (const start of cells) {
        if (!ok(start) || seen.has(start)) continue;
        count++;
        const stack = [start];
        seen.add(start);
        while (stack.length) {
            const at = stack.pop();
            for (const n of model.within[at]) {
                if (ok(n) && !seen.has(n)) {
                    seen.add(n);
                    stack.push(n);
                }
            }
        }
    }
    return count;
}

// 線の辺（lines が真の辺）が、ルールどおりの解か
export function evaluate(puzzle, lines) {
    const model = modelOf(puzzle);
    const { geo, room, roomCells, clue } = model;
    const degree = new Uint8Array(geo.cellCount);
    let total = 0;
    let startEdge = -1;
    for (let edge = 0; edge < geo.edgeCount; edge++) {
        if (!lines[edge]) continue;
        total++;
        startEdge = edge;
        degree[geo.edgeEnds[edge][0]]++;
        degree[geo.edgeEnds[edge][1]]++;
    }
    if (!total) return false;
    let visitedCount = 0;
    for (let cell = 0; cell < geo.cellCount; cell++) {
        if (degree[cell] !== 0 && degree[cell] !== 2) return false;
        if (degree[cell]) visitedCount++;
    }
    // 1つの輪か：1本からたどって、すべての線を通るか
    let length = 0;
    let at = geo.edgeEnds[startEdge][0];
    let current = startEdge;
    do {
        length++;
        const [a, b] = geo.edgeEnds[current];
        at = a === at ? b : a;
        current = geo.vertexEdges[at].find(edge => edge !== current && lines[edge]);
    } while (current !== startEdge && length <= total);
    if (length !== total || total !== visitedCount) return false;
    // 国ごと：通るマスの数（1つ以上。数字があればその数）と、通らないマスのつながり
    for (let r = 0; r < model.roomCount; r++) {
        let v = 0;
        for (const cell of roomCells[r]) if (degree[cell]) v++;
        if (v < 1 || (clue[r] && v !== clue[r])) return false;
        if (componentCount(model, roomCells[r], cell => !degree[cell]) > 1) return false;
    }
    // 別の国の、通らないマスどうしが、となり合わない
    for (const [a, b] of geo.edgeEnds) {
        if (room[a] !== room[b] && !degree[a] && !degree[b]) return false;
    }
    return true;
}

/**
 * 輪が閉じたのに解答として誤りのとき、どのルールに反するかを1つ返す（解けていれば null）。見る順は次のとおり
 *   branch（枝分かれ）→ stray（輪が1つでない・線の途切れ）→ count（数字と通ったマスの数が合わない）→ unvisited（通らない国）
 *   → split（国の中で、通らないマスが2つ以上に分かれる）→ gap（別の国の、通らないマスどうしがとなり合う）
 * 戻り値：{ rule, text, cells（光らせるマス）, rooms（光らせる国）, rooms の理由（count のとき over / short）}
 */
export function diagnose(puzzle, lines) {
    if (evaluate(puzzle, lines)) return null;
    const model = modelOf(puzzle);
    const { geo, room, roomCells, clue } = model;
    const degree = new Uint8Array(geo.cellCount);
    geo.edgeEnds.forEach(([a, b], edge) => {
        if (lines[edge]) { degree[a]++; degree[b]++; }
    });
    const cellsWhere = (test) => [...Array(geo.cellCount).keys()].filter(test);
    const branch = cellsWhere(cell => degree[cell] > 2);
    if (branch.length) return { rule: 'branch', text: '3本以上の線が集まるマスがあります。輪は枝分かれしません', cells: branch, rooms: [] };
    // 線でつながったかたまりの数（輪が1つか。端のある線が残っていないか）
    const seen = new Uint8Array(geo.cellCount);
    let pieces = 0;
    for (let start = 0; start < geo.cellCount; start++) {
        if (!degree[start] || seen[start]) continue;
        pieces++;
        const stack = [start];
        seen[start] = 1;
        while (stack.length) {
            const at = stack.pop();
            for (const edge of geo.vertexEdges[at]) {
                if (!lines[edge]) continue;
                const [a, b] = geo.edgeEnds[edge];
                const other = a === at ? b : a;
                if (!seen[other]) { seen[other] = 1; stack.push(other); }
            }
        }
    }
    if (pieces > 1 || cellsWhere(cell => degree[cell] === 1).length) {
        return { rule: 'stray', text: '輪が1つになっていません。ほかにも線があります（輪は1つだけです）', cells: cellsWhere(cell => degree[cell] > 0), rooms: [] };
    }
    const visited = roomCells.map(cells => cells.filter(cell => degree[cell]).length);
    const counted = [];
    for (let r = 0; r < model.roomCount; r++) if (clue[r] && visited[r] !== clue[r]) counted.push(r);
    if (counted.length) {
        const r = counted[0];
        const more = counted.length > 1 ? `（ほか ${counted.length - 1} か国）` : '';
        return {
            rule: 'count',
            text: `数字 ${clue[r]} の国を ${visited[r]} マス通っています。数字と同じ数だけ通ります${more}`,
            cells: [],
            rooms: counted,
            roomKinds: Object.fromEntries(counted.map(x => [x, visited[x] > clue[x] ? 'over' : 'short']))
        };
    }
    const unvisited = roomCells.map((_, r) => r).filter(r => !visited[r]);
    if (unvisited.length) return { rule: 'unvisited', text: '輪が通っていない国があります。どの国も1マス以上通ります', cells: [], rooms: unvisited };
    const split = roomCells.map((_, r) => r).filter(r => componentCount(model, roomCells[r], cell => !degree[cell]) > 1);
    if (split.length) return { rule: 'split', text: '国の中で、輪が通らないマスが2つ以上に分かれています。ひとつながりにします', cells: [], rooms: split };
    const gap = new Set();
    for (const [a, b] of geo.edgeEnds) if (room[a] !== room[b] && !degree[a] && !degree[b]) { gap.add(a); gap.add(b); }
    return { rule: 'gap', text: '別の国の、輪が通らないマスどうしがとなり合っています', cells: [...gap], rooms: [] };
}

// ---------- 理屈で決める（解く・ヒント） ----------
// 解くときの値：辺 e は -1 未定・0 ×・1 線。マス c は -1 未定・0 通らない・1 通る。w はマスが決まった理由（REASON の番号）
const REASON = { none: 0, 'room-full': 1, 'room-need': 2, 'room-any': 3, adjacent: 4, link: 5, line: 6 };
export const REASON_NAMES = Object.keys(REASON);

export function startState(model) {
    return {
        e: new Int8Array(model.geo.edgeCount).fill(-1),
        c: new Int8Array(model.geo.cellCount).fill(-1),
        w: new Uint8Array(model.geo.cellCount)
    };
}

const cloneState = (s) => ({ e: s.e.slice(), c: s.c.slice(), w: s.w.slice() });

// 行き詰まり（contradiction は、どう行き詰まるかの文。ヒントの「先で〜」に続ける）
const dead = (contradiction) => ({ contradiction });
const BRANCH = dead('1つのマスから線が3本出てしまいます');
const THROUGH_EMPTY = dead('通らないはずのマスを、線が通ります');
const DEAD_END = dead('線が行き止まりになります');
const NO_WAY = dead('通るはずのマスに、線を2本通せなくなります');
const ADJACENT = dead('別の国の、通らないマスどうしがとなり合います');
const OVER = dead('国の数字より多くのマスを通ります');
const SHORT = dead('国の数字の数だけ、マスを通れなくなります');
const UNVISITED = dead('1マスも通れない国ができます');
const SPLIT = dead('国の中の、通らないマスが2つに分かれます');
const EARLY_LOOP = dead('ほかのマスを通る前に、輪が閉じます');

// 見つけた決まり found を当てる。found：{ rule, edges, value, cells?（決まったマス）, status? }
export function applyFound(s, found) {
    for (const edge of found.edges) s.e[edge] = found.value;
    if (found.cells) {
        for (const cell of found.cells) {
            s.c[cell] = found.status;
            s.w[cell] = REASON[found.rule] ?? 0;
        }
    }
}

// マスが通らないと決まったとき、そのマスから出る、まだ未定の辺（× にできる）
const unknownEdgesOf = (model, s, cells) => {
    const list = [];
    for (const cell of cells) for (const edge of model.geo.vertexEdges[cell]) if (s.e[edge] < 0 && !list.includes(edge)) list.push(edge);
    return list;
};

// 決まりを順に探す。見つけるたびに onFound(found) を呼び、true を返したらそこで止まる（{ stopped: found }）。
// false を返したときは、呼んだ側が found を当てたものとして、探しつづける（ここでは当てない）。
// onFound が null のときは、見つけた決まりをそのまま s に当てる（解くとき用。found は作らない）
// 矛盾していれば { contradiction: true }。最後まで行けば { changed }（changed はこの走査で何かが決まったか）
// マスが通る・通らないだけが決まって、印を付ける辺がない決まりは、found を出さずに s へ直接書く（静かな決まり）
function deduce(model, s, onFound) {
    const { geo, roomCells, clue, scratch } = model;
    const { e, c, w } = s;
    const cellCount = geo.cellCount;
    let changed = false;
    // 静かな決まりを書く
    const setCell = (cell, status, reason) => {
        if (c[cell] >= 0) return;
        c[cell] = status;
        w[cell] = REASON[reason];
        changed = true;
    };
    // 辺に決まりを当てる（見つけたら found にして出す。当てるだけのときは、直接書く）。止まるなら true
    const emit = (rule, focus, edges, value, extra) => {
        if (!onFound) {
            for (let k = 0; k < edges.length; k++) if (e[edges[k]] < 0) e[edges[k]] = value;
            changed = true;
            return null;
        }
        const found = { rule, focus, edges: edges.filter(x => e[x] < 0), value, ...extra };
        changed = true;
        return onFound(found) ? found : null;
    };
    // マスが通らないと決まった（印を付ける辺が出るなら found にする）。止まるなら found
    const emitUnvisited = (rule, room, cells, focus) => {
        if (!onFound) {
            cells.forEach(cell => { if (c[cell] < 0) { c[cell] = 0; w[cell] = REASON[rule]; } });
            changed = true;
            return null;
        }
        const edges = unknownEdgesOf(model, s, cells);
        if (!edges.length) {
            cells.forEach(cell => setCell(cell, 0, rule));
            return null;
        }
        const found = { rule, room, focus, cells, status: 0, edges, value: 0 };
        changed = true;
        if (onFound(found)) return found;
        cells.forEach(cell => { c[cell] = 0; w[cell] = REASON[rule]; });
        return null;
    };

    // マスごとの、線の数に関する決まり
    let visitedCount = 0;
    for (let cell = 0; cell < cellCount; cell++) {
        const edges = geo.vertexEdges[cell];
        let lines = 0;
        let unknown = 0;
        for (let k = 0; k < edges.length; k++) {
            const x = e[edges[k]];
            if (x === 1) lines++;
            else if (x < 0) unknown++;
        }
        if (lines > 2) return BRANCH;
        if (lines > 0) {
            if (c[cell] === 0) return THROUGH_EMPTY;
            setCell(cell, 1, 'line');
        } else if (unknown === 0) {
            if (c[cell] === 1) return NO_WAY;
            setCell(cell, 0, 'line');
        }
        if (c[cell] === 1) visitedCount++;
        if (lines === 1 && unknown === 0) return DEAD_END;
        if (c[cell] === 1 && lines + unknown < 2) return NO_WAY;
        if (!unknown) continue;
        let rule = null;
        let value = 0;
        if (c[cell] === 0) rule = 'cell-empty';
        else if (lines === 2) rule = 'cell-full';
        else if (lines === 1 && unknown === 1) { rule = 'cell-continue'; value = 1; }
        else if (c[cell] === 1 && lines + unknown === 2) { rule = 'cell-forced'; value = 1; }
        else if (c[cell] < 0 && lines === 0 && unknown < 2) rule = 'cell-isolated';
        if (rule) {
            const stopped = emit(rule, cell, edges, value, rule === 'cell-forced' ? { reason: w[cell] } : null);
            if (stopped) return { stopped };
        }
    }

    // となり合う国の、通らないマスどうしはとなり合わない
    for (let cell = 0; cell < cellCount; cell++) {
        if (c[cell] !== 0) continue;
        const across = model.across[cell];
        for (let k = 0; k < across.length; k++) {
            const n = across[k];
            if (c[n] === 0) return ADJACENT;
            if (c[n] < 0) setCell(n, 1, 'adjacent');
        }
    }

    // 国ごとの、通るマスの数
    for (let r = 0; r < model.roomCount; r++) {
        const cells = roomCells[r];
        let v = 0;
        let u = 0;
        for (let k = 0; k < cells.length; k++) {
            const x = c[cells[k]];
            if (x === 1) v++;
            else if (x < 0) u++;
        }
        const need = clue[r];
        if (need) {
            if (v > need) return OVER;
            if (v + u < need) return SHORT;
            if (!u) continue;
            if (v === need) {
                const stopped = emitUnvisited('room-full', r, cells.filter(cell => c[cell] < 0), undefined);
                if (stopped) return { stopped };
            } else if (v + u === need) {
                for (let k = 0; k < cells.length; k++) if (c[cells[k]] < 0) setCell(cells[k], 1, 'room-need');
            }
        } else {
            if (v === 0 && u === 0) return UNVISITED;
            if (v === 0 && u === 1) setCell(cells.find(cell => c[cell] < 0), 1, 'room-any');
        }
    }

    // 国の中の、通らないマスがつながる決まり：通らないマスが2つ以上あるとき、通らないマスどうしが、
    // 通る（と決まった）マスをよけてつなげるように。つながらなければ矛盾。そのマスを通ると、つながらなくなるマスは、通らない
    // 国の中の、通ると決まっていないマスのつながりで、通らないマスのひとつから深さ優先で調べ、関節点（そのマスを外すと分かれるマス）を見つける
    const { disc, low, zc, par, next: iter, stack } = scratch;
    for (let r = 0; r < model.roomCount; r++) {
        const cells = roomCells[r];
        let zeros = 0;
        let root = -1;
        for (let k = 0; k < cells.length; k++) {
            const cell = cells[k];
            disc[cell] = 0;
            if (c[cell] === 0) { zeros++; if (root < 0) root = cell; }
        }
        if (zeros < 2) continue;
        let timer = 1;
        let top = 0;
        let reached = 1;
        stack[0] = root;
        par[root] = -1;
        disc[root] = low[root] = timer++;
        zc[root] = 1;
        iter[root] = 0;
        let cuts = null;
        while (top >= 0) {
            const v = stack[top];
            const near = model.within[v];
            if (iter[v] < near.length) {
                const n = near[iter[v]++];
                if (c[n] === 1) continue;
                if (disc[n] === 0) {
                    par[n] = v;
                    disc[n] = low[n] = timer++;
                    zc[n] = c[n] === 0 ? 1 : 0;
                    if (c[n] === 0) reached++;
                    iter[n] = 0;
                    stack[++top] = n;
                } else if (n !== par[v] && disc[n] < low[v]) low[v] = disc[n];
            } else {
                top--;
                const p = par[v];
                if (p >= 0) {
                    if (low[v] < low[p]) low[p] = low[v];
                    zc[p] += zc[v];
                    if (low[v] >= disc[p] && zc[v] > 0 && p !== root && c[p] < 0) (cuts ??= []).push(p);
                }
            }
        }
        if (reached < zeros) return SPLIT;
        if (cuts) {
            for (const cell of new Set(cuts)) {
                if (c[cell] >= 0) continue;
                const stopped = emitUnvisited('link', r, [cell], cell);
                if (stopped) return { stopped };
            }
        }
    }

    // 線のつながり
    const { deg, seen } = scratch;
    deg.fill(0);
    seen.fill(0);
    let total = 0;
    for (let edge = 0; edge < geo.edgeCount; edge++) {
        if (e[edge] !== 1) continue;
        total++;
        deg[geo.edgeEnds[edge][0]]++;
        deg[geo.edgeEnds[edge][1]]++;
    }
    if (total) {
        const lineEdgeAt = (v, except) => {
            const edges = geo.vertexEdges[v];
            for (let k = 0; k < edges.length; k++) if (edges[k] !== except && e[edges[k]] === 1) return edges[k];
            return -1;
        };
        for (let v = 0; v < cellCount; v++) {
            if (deg[v] !== 1) continue;
            let edge = lineEdgeAt(v, -1);
            if (seen[edge]) continue;
            let at = v;
            let length = 1; // たどったマスの数（端も含む）
            while (edge >= 0) {
                seen[edge] = 1;
                const [a, b] = geo.edgeEnds[edge];
                at = a === at ? b : a;
                length++;
                edge = deg[at] === 2 ? lineEdgeAt(at, edge) : -1;
            }
            const end = at;
            const closing = geo.vertexEdges[v].find(x => e[x] < 0 && (geo.edgeEnds[x][0] === end || geo.edgeEnds[x][1] === end));
            if (closing === undefined) continue;
            // つなぐと、たどったマスの輪ができる。輪のほかに通るマスがあるなら、つなげない（通ると決まったマスは、すべて線の上にある）
            if (visitedCount > length) {
                const stopped = emit('loop', v, [closing], 0, null);
                if (stopped) return { stopped };
            }
        }
        for (let edge = 0; edge < geo.edgeCount; edge++) {
            if (e[edge] !== 1 || seen[edge]) continue;
            // 閉じた輪：ほかに線や、通るマスがあれば矛盾。なければ、残りの辺は ×
            let length = 0;
            let at = geo.edgeEnds[edge][0];
            let current = edge;
            while (current >= 0 && !seen[current]) {
                seen[current] = 1;
                length++;
                const [a, b] = geo.edgeEnds[current];
                at = a === at ? b : a;
                current = lineEdgeAt(at, current);
            }
            if (length < total || visitedCount > length) return EARLY_LOOP;
            const rest = [];
            for (let x = 0; x < geo.edgeCount; x++) if (e[x] < 0) rest.push(x);
            if (rest.length) {
                const stopped = emit('loop-done', undefined, rest, 0, null);
                if (stopped) return { stopped };
            }
            break;
        }
    }
    return { changed };
}

// 決まりを当てられるだけ当てる（s を書き換える）。矛盾すれば false
export const propagate = (model, s) => deadEndOf(model, s) === null;

// propagate と同じ。行き詰まるなら、どう行き詰まるかの文を返す（行き詰まらなければ null）
export function deadEndOf(model, s) {
    for (;;) {
        const result = deduce(model, s, null);
        if (result.contradiction) return result.contradiction;
        if (!result.changed) return null;
    }
}

// 画面に出す決まりを1つさがす（s は書き換える。呼ぶ側は写しを渡す）。印を付ける辺のある決まりだけを出す。なければ null、矛盾していれば { contradiction: true }
export function findDeduction(model, s) {
    for (;;) {
        const result = deduce(model, s, (found) => {
            if (found.edges.length) return true;
            applyFound(s, found);
            return false;
        });
        if (result.contradiction) return result;
        if (result.stopped) {
            // 通らないマスが決まった決まりは、そのまま出す。印を付けられる辺があるので
            return result.stopped;
        }
        if (!result.changed) return null;
    }
}

// ---------- 解く（解の数を limit まで数える） ----------

// 理屈と場合分けで解く。start は始めの状態（{ e, c, w }。省けば何も決まっていない）
export function countSolutions(puzzle, limit = 2, { maxNodes = 200_000, start = null } = {}) {
    const model = modelOf(puzzle);
    const { geo } = model;
    let count = 0;
    let first = null;
    let nodes = 0;
    const s0 = start ? cloneState(start) : startState(model);

    // 場合分け：まず、通るか通らないかが決まっていないマス（数字のある国で、未定のマスが少ない国のものを先に）。
    // すべてのマスが決まったら、辺（線の端のマスから伸びる辺を先に、次に通るマスから出る辺、なければ未定の辺のどれか）
    const pick = (s) => {
        const { e, c } = s;
        let bestCell = -1;
        let bestScore = Infinity;
        for (let r = 0; r < model.roomCount; r++) {
            let u = 0;
            let firstUnknown = -1;
            for (const cell of model.roomCells[r]) if (c[cell] < 0) { u++; if (firstUnknown < 0) firstUnknown = cell; }
            if (!u) continue;
            const score = u + (model.clue[r] ? 0 : 100);
            if (score < bestScore) { bestScore = score; bestCell = firstUnknown; }
        }
        if (bestCell >= 0) return { cell: bestCell };
        let visitedEdge = -1;
        let anyEdge = -1;
        for (let v = 0; v < geo.cellCount; v++) {
            let lines = 0;
            let unknown = -1;
            for (const edge of geo.vertexEdges[v]) {
                if (e[edge] === 1) lines++;
                else if (e[edge] < 0) unknown = edge;
            }
            if (lines === 1 && unknown >= 0) return { edge: unknown };
            if (unknown >= 0) {
                if (c[v] === 1 && visitedEdge < 0) visitedEdge = unknown;
                if (anyEdge < 0) anyEdge = unknown;
            }
        }
        const edge = visitedEdge >= 0 ? visitedEdge : anyEdge;
        return edge >= 0 ? { edge } : null;
    };

    const search = (s) => {
        if (count >= limit || ++nodes > maxNodes) return;
        const choice = pick(s);
        if (!choice) {
            if (!evaluate(puzzle, Array.from(s.e, x => x === 1))) return;
            count++;
            if (!first) first = s.e.slice();
            return;
        }
        for (const value of [1, 0]) {
            const next = cloneState(s);
            if (choice.cell !== undefined) next.c[choice.cell] = value;
            else next.e[choice.edge] = value;
            if (propagate(model, next)) search(next);
            if (count >= limit) return;
        }
    };

    if (propagate(model, s0)) search(s0);
    return {
        count,
        // 答え：辺ごとに 1 線・0 ×
        edges: first ? Array.from(first) : null,
        complete: nodes <= maxNodes,
        nodes
    };
}

// 理屈だけ（場合分けなし）で全部決まるか
export function solvesByLogic(puzzle) {
    const model = modelOf(puzzle);
    const s = startState(model);
    return propagate(model, s) && !s.e.includes(-1) && evaluate(puzzle, Array.from(s.e, x => x === 1));
}

// ---------- 解く手間 ----------

// 理屈で決まらない所を、1本ためして行き詰まる方を消す、で解いていくときの手間（小さいほど考えやすい）
// ためした回数に、ためしても決まらず答えを使った回数の REVEAL_WEIGHT 倍を足す。limit 以上になったら、そこで打ち切って返す
const REVEAL_WEIGHT = 1000;
export function effortOf(puzzle, limit = Infinity) {
    const model = modelOf(puzzle);
    const { geo } = model;
    const s = startState(model);
    let answer = null;
    let effort = 0;
    propagate(model, s);
    while (s.e.includes(-1) && effort < limit) {
        const forced = tryEdges(model, s);
        if (forced) {
            s.e[forced.edge] = forced.value;
            effort += 1;
        } else {
            answer ??= countSolutions(puzzle, 1).edges;
            const edge = s.e.indexOf(-1);
            s.e[edge] = answer[edge];
            effort += REVEAL_WEIGHT;
        }
        propagate(model, s);
    }
    return effort;
}

// 未定の辺を、線の端の近くのものから並べる
function unknownEdges(model, s) {
    const { geo } = model;
    const near = [];
    const far = [];
    for (let edge = 0; edge < geo.edgeCount; edge++) {
        if (s.e[edge] >= 0) continue;
        const [a, b] = geo.edgeEnds[edge];
        (geo.vertexEdges[a].some(x => s.e[x] === 1) || geo.vertexEdges[b].some(x => s.e[x] === 1) ? near : far).push(edge);
    }
    return near.concat(far);
}

// 未定の辺を1本ためして、片方が行き詰まる辺を探す（線の端の近くから）。{ edge, value（行き詰まらない方）, reason }。なければ null
// budget（{ left }）を渡すと、ためす数がそれを超えたところで打ち切る
export function tryEdges(model, s, budget) {
    for (const edge of unknownEdges(model, s)) {
        for (const value of [0, 1]) {
            if (budget && --budget.left < 0) return null;
            const trial = cloneState(s);
            trial.e[edge] = value;
            const reason = deadEndOf(model, trial);
            if (reason !== null) return { edge, value: 1 - value, reason };
        }
    }
    return null;
}

// ---------- ヒントだけで使う調べ方 ----------
// 1本ためしても決まらない所で、答えを見せる代わりに理由を出すためのもの。問題の作り方（effortOf）には使わない（同じシードの問題が変わるので）

// 国の通り方を調べる国の、まだ決まっていないマスの数の上限（組み合わせは 2 のこの数乗まで）
const ROOM_PATTERN_CELLS = 12;

// 1つの国の、通る・通らないの組み合わせをすべて調べて、行き詰まらないどの組み合わせでも同じになるマスを返す
// { room, cells: [[マス, 1 通る | 0 通らない]] }。なければ null
export function roomForced(model, s) {
    for (let room = 0; room < model.roomCount; room++) {
        const cells = model.roomCells[room];
        const unknown = cells.filter(cell => s.c[cell] < 0);
        if (!unknown.length || unknown.length > ROOM_PATTERN_CELLS) continue;
        const visited = cells.filter(cell => s.c[cell] === 1).length;
        // always1・always0：ここまでのどの組み合わせでも、通る・通らないマスのビット
        let always1 = (1 << unknown.length) - 1;
        let always0 = always1;
        let alive = false;
        for (let mask = 0; mask < 1 << unknown.length && (always1 || always0); mask++) {
            if (model.clue[room]) {
                let bits = 0;
                for (let rest = mask; rest; rest &= rest - 1) bits++;
                if (visited + bits !== model.clue[room]) continue;
            }
            const trial = cloneState(s);
            unknown.forEach((cell, i) => { trial.c[cell] = (mask >> i) & 1; });
            if (deadEndOf(model, trial) !== null) continue;
            alive = true;
            always1 &= mask;
            always0 &= ~mask;
        }
        if (!alive || !(always1 || always0)) continue;
        return { room, cells: unknown.flatMap((cell, i) => ((always1 >> i) & 1 ? [[cell, 1]] : (always0 >> i) & 1 ? [[cell, 0]] : [])) };
    }
    return null;
}

// マスが通るか通らないかを1つためして、片方が行き詰まるマスを探す。{ cell, value（行き詰まらない方）, reason }。なければ null
export function tryCells(model, s) {
    for (let cell = 0; cell < model.geo.cellCount; cell++) {
        if (s.c[cell] >= 0) continue;
        for (const value of [0, 1]) {
            const trial = cloneState(s);
            trial.c[cell] = value;
            const reason = deadEndOf(model, trial);
            if (reason !== null) return { cell, value: 1 - value, reason };
        }
    }
    return null;
}

// 数手先までためすときに、ヒント1回で調べる数の上限（時間でなく数で区切る。超えたら、答えの線を示す）
export const DEEP_BUDGET = 25000;

// 1本仮に決めて、そのあと1本ためし（tryEdges）を重ねると行き詰まる辺を探す（線の端の近くから）
// { edge, value（行き詰まらない方）, reason }。なければ、または budget を使い切ったら null
export function tryEdgesDeep(model, s, budget) {
    for (const edge of unknownEdges(model, s)) {
        for (const value of [0, 1]) {
            if (--budget.left < 0) return null;
            const trial = cloneState(s);
            trial.e[edge] = value;
            let reason = deadEndOf(model, trial);
            for (let forced; reason === null && (forced = tryEdges(model, trial, budget));) {
                trial.e[forced.edge] = forced.value;
                reason = deadEndOf(model, trial);
            }
            if (reason !== null) return { edge, value: 1 - value, reason };
        }
    }
    return null;
}

// ---------- 生成 ----------

// ふつうは、この数の候補から、解く手間がいちばん小さいものを選ぶ
export const NORMAL_CANDIDATES = 10;
// 問題の作り方の版。入力に付けて記録し、版のない保存は、版 1 の問題で再生する（index.js の applyInput）
export const GENERATOR_VERSION = 2;

// 小さい輪から、辺を外側へ2マス押し出して広げていく（目標のマスの数になるか、押し出せなくなるまで）。輪のマスの並びを返す
function growLoop(width, height, random, geo, target) {
    const used = new Uint8Array(geo.cellCount);
    const r0 = randomInt(random, height - 1);
    const c0 = randomInt(random, width - 1);
    const loop = [r0 * width + c0, r0 * width + c0 + 1, (r0 + 1) * width + c0 + 1, (r0 + 1) * width + c0];
    loop.forEach(cell => { used[cell] = 1; });
    // 押し出した2マスは、押し出し元のほかの輪のマスにとなり合わせない（輪の通るマスのつながりが、輪そのものだけになる）
    const touches = (cell, anchor) => geo.neighbors[cell].some(n => used[n] && n !== anchor);
    for (;;) {
        const moves = [];
        for (let i = 0; i < loop.length; i++) {
            const p = loop[i];
            const q = loop[(i + 1) % loop.length];
            for (let d = 0; d < 4; d++) {
                const p2 = geo.next[p][d];
                const q2 = geo.next[q][d];
                if (p2 < 0 || q2 < 0 || p2 === q || q2 === p || used[p2] || used[q2]) continue;
                if (touches(p2, p) || touches(q2, q)) continue;
                moves.push([i, p2, q2]);
            }
        }
        if (!moves.length || loop.length >= target) return loop;
        const [i, p2, q2] = moves[randomInt(random, moves.length)];
        loop.splice(i + 1, 0, p2, q2);
        used[p2] = used[q2] = 1;
    }
}

// 輪（visited が 1 のマス）から、国の分け方を作る。輪の通らないマスのかたまり1つが、1つの国の中に入るようにし、
// 輪のマスを、国へ振り分ける（どの国も、輪のマスを1つ以上持つ）。作れなければ null
function makeRooms(width, height, geo, visited, random, roomTarget) {
    const cells = geo.cellCount;
    const room = new Int32Array(cells).fill(-1);
    let count = 0;
    // 輪の通らないマスのかたまり
    for (let start = 0; start < cells; start++) {
        if (visited[start] || room[start] >= 0) continue;
        const stack = [start];
        room[start] = count;
        while (stack.length) {
            const at = stack.pop();
            for (const n of geo.neighbors[at]) {
                if (!visited[n] && room[n] < 0) {
                    room[n] = count;
                    stack.push(n);
                }
            }
        }
        count++;
    }
    const empty = count;
    if (empty > Math.max(roomTarget + 2, 3)) return null;
    // かたまりの国は、輪のマスを1つずつ先に取る
    const order = shuffle(Array.from({ length: empty }, (_, i) => i), random);
    for (const r of order) {
        const options = [];
        for (let cell = 0; cell < cells; cell++) {
            if (room[cell] !== r) continue;
            for (const n of geo.neighbors[cell]) if (visited[n] && room[n] < 0 && !options.includes(n)) options.push(n);
        }
        if (!options.length) return null;
        room[options[randomInt(random, options.length)]] = r;
    }
    // 輪のマスだけの国のタネ
    const loopCells = [];
    for (let cell = 0; cell < cells; cell++) if (visited[cell] && room[cell] < 0) loopCells.push(cell);
    shuffle(loopCells, random);
    const extra = Math.max(0, roomTarget - empty);
    for (let i = 0; i < extra && i < loopCells.length; i++) room[loopCells[i]] = count++;
    // 残りの輪のマスを、となりの国へ振り分ける（ランダムな国から順に、となりの空きマスを1つずつ）
    for (;;) {
        const rooms = [];
        for (let r = 0; r < count; r++) rooms.push(r);
        shuffle(rooms, random);
        let assigned = false;
        let remaining = 0;
        for (let cell = 0; cell < cells; cell++) if (room[cell] < 0) remaining++;
        if (!remaining) break;
        for (const r of rooms) {
            const options = [];
            for (let cell = 0; cell < cells; cell++) {
                if (room[cell] >= 0) continue;
                if (geo.neighbors[cell].some(n => room[n] === r)) options.push(cell);
            }
            if (!options.length) continue;
            const pick = options[randomInt(random, options.length)];
            room[pick] = r;
            assigned = true;
        }
        if (!assigned) return null;
    }
    // 国の番号を、いちばん小さいマスの順に振り直す
    const renumber = new Map();
    const rooms = Array.from(room, (r) => {
        if (!renumber.has(r)) renumber.set(r, renumber.size);
        return renumber.get(r);
    });
    return rooms;
}

// 同じシードと難しさからは、同じ問題になる
// 輪を作り、輪の通らないマスのかたまりを、それぞれ1つの国に入れ、輪のマスを国へ振り分ける。すべての国に、通るマスの数を書いて解が1つか確かめ、
// 解が1つのままなら数字を減らしていく（数字が少ないほど手がかりが少なく、難しい）。
// やさしいは、場合分けなしの理屈だけで解ける問題。むずかしいは、場合分けがいる問題を選ぶ。時計は使わず、確かめる回数と場合分けの手数で区切る
export function generate(seed, difficulty = 'normal') {
    const next = puzzleMaker(seed, difficulty);
    const choices = difficulty === 'normal' ? NORMAL_CANDIDATES : 1;
    let best = next();
    if (choices === 1) return best;
    let effort = effortOf(best);
    for (let i = 1; i < choices && effort > 0; i++) {
        const puzzle = next();
        const found = effortOf(puzzle, effort);
        if (found < effort) {
            best = puzzle;
            effort = found;
        }
    }
    return best;
}

// 版 1 の作り方（候補を選ばず、最初にできた問題）。版のない保存の続きを、同じ問題で再生するために残す
export const generateFirst = (seed, difficulty = 'normal') => puzzleMaker(seed, difficulty)();

// 呼ぶたびに、解が1つの問題を1つ作る（同じシードからは、同じ順で同じ問題）
function puzzleMaker(seed, difficulty) {
    const size = SIZES[difficulty] ?? SIZES.normal;
    const random = createRandom(seed);
    const geo = geometry(size, size);
    const cells = geo.cellCount;
    const roomTarget = { easy: 7, normal: 9, hard: 13 }[difficulty] ?? 9;
    const keepRatio = { easy: 0.8, normal: 0.55, hard: 0.3 }[difficulty] ?? 0.55;
    // 段階：はじめは難しさどおりの条件。作れなければ（まれ）、やさしいも場合分けを許し、場合分けの手数の上限を広げる
    const phases = [
        { attempts: difficulty === 'easy' ? 3000 : 400, budget: NODE_BUDGET[difficulty] ?? NODE_BUDGET.normal, logicOnly: difficulty === 'easy' },
        { attempts: 600, budget: 1500, logicOnly: false }
    ];
    return () => {
        let fallback = null;
        for (const { attempts, budget, logicOnly } of phases) {
            for (let attempt = 0; attempt < attempts; attempt++) {
                const loop = growLoop(size, size, random, geo, Math.round(cells * (0.42 + random() * 0.2)));
                const visited = new Uint8Array(cells);
                loop.forEach(cell => { visited[cell] = 1; });
                const rooms = makeRooms(size, size, geo, visited, random, roomTarget);
                if (!rooms) continue;
                const roomCount = Math.max(...rooms) + 1;
                const clues = new Array(roomCount).fill(0);
                rooms.forEach((r, cell) => { if (visited[cell]) clues[r]++; });
                const unique = (p) => {
                    if (logicOnly) return solvesByLogic(p);
                    const result = countSolutions(p, 2, { maxNodes: budget });
                    return result.complete && result.count === 1;
                };
                if (!unique({ width: size, height: size, rooms, clues })) continue;
                // 数字を減らす
                const order = shuffle(Array.from({ length: roomCount }, (_, i) => i), random);
                let remaining = roomCount;
                const floor = Math.ceil(roomCount * keepRatio);
                for (const r of order) {
                    if (remaining <= floor) break;
                    const saved = clues[r];
                    clues[r] = 0;
                    if (unique({ width: size, height: size, rooms, clues: clues.slice() })) remaining--;
                    else clues[r] = saved;
                }
                const result = { width: size, height: size, rooms, clues };
                if (difficulty === 'hard' && phases[0].budget === budget && solvesByLogic(result)) {
                    fallback ??= result;
                    continue;
                }
                return result;
            }
            if (fallback) return fallback;
        }
        throw new Error('カントリーロードの問題を作れませんでした');
    };
}
