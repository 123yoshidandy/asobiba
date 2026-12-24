/**
 * ドット&ボックスのルールの中身（DOM に依存しない。CPU の先読みでも使う）
 *
 * 盤は size×size マスの四角（点は (size+1)×(size+1)）。線（辺）には番号 e を付ける
 *   横線 (行 r は 0〜size、列 c は 0〜size-1)：e = r * size + c
 *   縦線 (行 r は 0〜size-1、列 c は 0〜size)：e = size * (size + 1) + r * (size + 1) + c
 * マスは番号 b = r * size + c。マスの4辺は [上, 下, 左, 右]
 * 手番には、まだ引かれていない線を1本引く。その線で四角が完成したら、その四角をもらって、続けてもう1本引く
 *   （1本で2つ完成することもある）。四角が全部埋まったら終わり、四角の数が最も多い人の勝ち（同数なら同点）
 * 三角の盤（shape: 'triangle'）：1辺が size+1 の大きな三角を、小さな三角に分けた盤。3辺を引いた三角が取れる（四角の代わり）。
 *   線は 横線・左の斜め線（/）・右の斜め線（\）の順の番号。三角は上の行から、左から右へ（上向き・下向きが交互）。
 *   マス（box）の数え方・鎖の考え方は四角の盤と同じで、辺の数（need）だけが違う
 * 六角の盤（shape: 'hex'）：六角のマスを敷いた、1辺が size-1 マス（2・3・4）の大きな六角。6辺を引いたマスが取れる。考え方は同じ
 * 席（seat）の順に手番が回る
 * 逆ルール（state.misere）：勝ち負けだけを逆にする。四角の数が最も少ない人の勝ち（同数なら同点）。四角を取ったら続けて引く決まりは同じ
 *   （取らなければならない決まりはもともとない。取れる四角を残して、別の線を引いてもよい）
 */

export const SIZES = [3, 4, 5];
export const SHAPES = ['square', 'triangle', 'hex'];
export const PLAYER_COUNTS = [2, 3, 4];

const geometries = new Map();

// 盤の形と大きさごとの、線とマスの対応表（何度も使うので覚えておく）。need はマス1つの辺の数
export function geometry(size, shape = 'square') {
    const key = `${shape}:${size}`;
    let g = geometries.get(key);
    if (g) return g;
    g = shape === 'triangle' ? triangleGeometry(size) : shape === 'hex' ? hexGeometry(size) : squareGeometry(size);
    geometries.set(key, g);
    return g;
}

// 三角の盤。点 (r, c) は上から r 段目の左から c 番目（0 <= c <= r <= side）
function triangleGeometry(size) {
    const side = size + 1;
    const per = side * (side + 1) / 2;       // 向きごとの線の数
    const boxes = side * side;
    const h = (r, c) => r * (r - 1) / 2 + c;              // (r,c)-(r,c+1)、r は 1〜side
    const left = (r, c) => per + r * (r + 1) / 2 + c;     // (r,c)-(r+1,c)
    const right = (r, c) => 2 * per + r * (r + 1) / 2 + c; // (r,c)-(r+1,c+1)
    const edgeInfo = new Array(3 * per);
    for (let r = 0; r < side; r++) {
        for (let c = 0; c <= r; c++) {
            edgeInfo[h(r + 1, c)] = { o: 'h', r: r + 1, c };
            edgeInfo[left(r, c)] = { o: 'l', r, c };
            edgeInfo[right(r, c)] = { o: 'r', r, c };
        }
    }
    const boxEdges = [];
    const boxInfo = [];
    for (let r = 0; r < side; r++) {
        for (let c = 0; c <= r; c++) {
            boxEdges.push([left(r, c), right(r, c), h(r + 1, c)]);
            boxInfo.push({ r, c, up: true });
            if (c < r) {
                boxEdges.push([h(r, c), right(r, c), left(r, c + 1)]);
                boxInfo.push({ r, c, up: false });
            }
        }
    }
    const edgeBoxes = Array.from({ length: 3 * per }, () => []);
    boxEdges.forEach((es, b) => es.forEach(e => edgeBoxes[e].push(b)));
    return { size, shape: 'triangle', side, need: 3, edges: 3 * per, boxes, boxEdges, edgeBoxes, edgeInfo, boxInfo };
}

// 六角の盤。上の辺が平らな六角のマスを敷く。座標は整数の格子（横は辺の 1/2、縦は辺の √3/2 が 1）
// マス (q, r) の中心は (3q, 2r+q)。頂点と線は、左上が (0, 0) になるようにずらして持つ
const HEX_CORNERS = [[2, 0], [1, 1], [-1, 1], [-2, 0], [-1, -1], [1, -1]];

function hexGeometry(size) {
    const radius = size - 2;                 // 中心から外周までのマスの数（1辺は size-1 マス）
    const width = 6 * radius + 4;            // 格子の幅と高さ
    const height = 4 * radius + 2;
    const cells = [];
    for (let r = -radius; r <= radius; r++) {
        for (let q = -radius; q <= radius; q++) {
            if (Math.abs(q + r) <= radius) cells.push({ x: 3 * q + width / 2, y: 2 * r + q + height / 2 });
        }
    }
    cells.sort((a, b) => a.y - b.y || a.x - b.x);
    const points = new Map();
    const lines = new Map();
    const cellLines = cells.map(cell => {
        const corners = HEX_CORNERS.map(([dx, dy]) => [cell.x + dx, cell.y + dy]);
        cell.corners = corners;
        corners.forEach(p => points.set(p.join(), p));
        return corners.map((a, i) => {
            const b = corners[(i + 1) % 6];
            const [from, to] = a[1] - b[1] < 0 || (a[1] === b[1] && a[0] < b[0]) ? [a, b] : [b, a];
            const key = `${from.join()}-${to.join()}`;
            if (!lines.has(key)) lines.set(key, { a: from, b: to });
            return key;
        });
    });
    // 線の番号は、上から、左から
    const ordered = [...lines].sort(([, m], [, n]) => (m.a[1] + m.b[1]) - (n.a[1] + n.b[1]) || (m.a[0] + m.b[0]) - (n.a[0] + n.b[0]));
    const number = new Map(ordered.map(([key], e) => [key, e]));
    const boxEdges = cellLines.map(keys => keys.map(key => number.get(key)));
    const edgeBoxes = Array.from({ length: ordered.length }, () => []);
    boxEdges.forEach((es, b) => es.forEach(e => edgeBoxes[e].push(b)));
    return {
        size, shape: 'hex', side: size - 1, need: 6, edges: ordered.length, boxes: cells.length, boxEdges, edgeBoxes,
        edgeInfo: ordered.map(([, line]) => line), boxInfo: cells, points: [...points.values()], width, height
    };
}

function squareGeometry(size) {
    const hCount = (size + 1) * size;
    const edges = 2 * size * (size + 1);
    const boxes = size * size;
    const boxEdges = [];
    const edgeBoxes = Array.from({ length: edges }, () => []);
    const edgeInfo = new Array(edges);
    for (let r = 0; r <= size; r++) {
        for (let c = 0; c < size; c++) edgeInfo[r * size + c] = { o: 'h', r, c };
    }
    for (let r = 0; r < size; r++) {
        for (let c = 0; c <= size; c++) edgeInfo[hCount + r * (size + 1) + c] = { o: 'v', r, c };
    }
    for (let r = 0; r < size; r++) {
        for (let c = 0; c < size; c++) {
            const b = r * size + c;
            const es = [r * size + c, (r + 1) * size + c, hCount + r * (size + 1) + c, hCount + r * (size + 1) + c + 1];
            boxEdges.push(es);
            es.forEach(e => edgeBoxes[e].push(b));
        }
    }
    return { size, shape: 'square', side: size, need: 4, edges, boxes, hCount, boxEdges, edgeBoxes, edgeInfo };
}

// players: 2〜4、first: 最初の手番の席、misere: 逆ルール（四角が最も少ない人の勝ち）
export function createState({ size = 4, players = 2, first = 0, misere = false, shape = 'square' } = {}) {
    if (!SHAPES.includes(shape)) throw new Error('盤の形が正しくありません');
    if (!SIZES.includes(size)) throw new Error('盤の大きさが正しくありません');
    if (!PLAYER_COUNTS.includes(players)) throw new Error('2人から4人で遊びます');
    const g = geometry(size, shape);
    return {
        size,
        ...(shape !== 'square' ? { shape } : {}),
        players,
        edges: new Array(g.edges).fill(-1),     // 引いた人の席（まだなら -1）
        boxes: new Array(g.boxes).fill(-1),     // 取った人の席（まだなら -1）
        sides: new Array(g.boxes).fill(0),      // 各マスの、引かれた辺の数
        scores: new Array(players).fill(0),
        drawn: 0,
        current: first,
        ...(misere ? { misere: true } : {}),
        result: null                            // 決着したら { winners: [席...], scores }
    };
}

export const actionKey = (a) => `line:${a.e}`;

export function legalActions(state) {
    const out = [];
    if (state.result) return out;
    state.edges.forEach((owner, e) => { if (owner < 0) out.push({ type: 'line', e }); });
    return out;
}

// その線を引けない理由（引けるなら null）
export function edgeReason(state, e) {
    if (state.result) return { code: 'over' };
    if (!Number.isInteger(e) || e < 0 || e >= state.edges.length) return { code: 'range' };
    if (state.edges[e] >= 0) return { code: 'drawn' };
    return null;
}

// 盤の形と大きさの表
export const geometryOf = (state) => geometry(state.size, state.shape);

// 線 e を引くと完成するマス（残りの辺が1本のマス）
export function completes(state, e) {
    const g = geometryOf(state);
    return g.edgeBoxes[e].filter(b => state.sides[b] === g.need - 1);
}

// 線 e を引くと、残りが1辺になってしまうマスの数（相手に取られるマスを作る）
export function gives(state, e) {
    const g = geometryOf(state);
    let n = 0;
    for (const b of g.edgeBoxes[e]) if (state.sides[b] === g.need - 2) n++;
    return n;
}

// 今取れるマス（あと1本で完成するマス）の番号
export function capturableBoxes(state) {
    const { need } = geometryOf(state);
    const out = [];
    state.sides.forEach((s, b) => { if (s === need - 1 && state.boxes[b] < 0) out.push(b); });
    return out;
}

// 取れる四角を完成させる線（重ならないように）
export function capturingEdges(state) {
    const g = geometryOf(state);
    const set = new Set();
    for (const b of capturableBoxes(state)) {
        for (const e of g.boxEdges[b]) if (state.edges[e] < 0) set.add(e);
    }
    return [...set];
}

export const hasCapture = (state) => {
    const { need } = geometryOf(state);
    return state.sides.some((s, b) => s === need - 1 && state.boxes[b] < 0);
};

// 線 e を引いた次の状態（元は変えない）
export function applyAction(state, action) {
    const e = action.e;
    const reason = edgeReason(state, e);
    if (reason) throw new Error(`その線は引けません（${reason.code}）`);
    const g = geometryOf(state);
    const edges = state.edges.slice();
    const boxes = state.boxes.slice();
    const sides = state.sides.slice();
    const scores = state.scores.slice();
    const seat = state.current;
    edges[e] = seat;
    let taken = 0;
    for (const b of g.edgeBoxes[e]) {
        sides[b]++;
        if (sides[b] === g.need) {
            boxes[b] = seat;
            scores[seat]++;
            taken++;
        }
    }
    const drawn = state.drawn + 1;
    const next = { size: state.size, ...(state.shape ? { shape: state.shape } : {}), players: state.players, edges, boxes, sides, scores, drawn, current: seat, ...(state.misere ? { misere: true } : {}), result: null };
    if (drawn === g.edges) {
        const best = state.misere ? Math.min(...scores) : Math.max(...scores);
        next.result = { winners: scores.map((s, i) => (s === best ? i : -1)).filter(i => i >= 0), scores: scores.slice() };
    } else if (taken === 0) {
        next.current = (seat + 1) % state.players;
    }
    return next;
}

// 引いた線で取れた四角の番号（applyAction の前の状態 state と線 e から）
export function boxesTakenBy(state, e) {
    return completes(state, e);
}

// 状態を、線の並びの文字列にする（同じ局面の見分け・メモ用）
export const positionKey = (state) => `${state.current}|${state.edges.map(o => (o < 0 ? 0 : 1)).join('')}`;
