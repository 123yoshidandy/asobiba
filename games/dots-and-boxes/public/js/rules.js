/**
 * ドット&ボックスのルールの中身（DOM に依存しない。CPU の先読みでも使う）
 *
 * 盤は size×size マスの四角（点は (size+1)×(size+1)）。線（辺）には番号 e を付ける
 *   横線 (行 r は 0〜size、列 c は 0〜size-1)：e = r * size + c
 *   縦線 (行 r は 0〜size-1、列 c は 0〜size)：e = size * (size + 1) + r * (size + 1) + c
 * マスは番号 b = r * size + c。マスの4辺は [上, 下, 左, 右]
 * 手番には、まだ引かれていない線を1本引く。その線で四角が完成したら、その四角をもらって、続けてもう1本引く
 *   （1本で2つ完成することもある）。四角が全部埋まったら終わり、四角の数が最も多い人の勝ち（同数なら同点）
 * 席（seat）の順に手番が回る
 * 逆ルール（state.misere）：勝ち負けだけを逆にする。四角の数が最も少ない人の勝ち（同数なら同点）。四角を取ったら続けて引く決まりは同じ
 *   （取らなければならない決まりはもともとない。取れる四角を残して、別の線を引いてもよい）
 */

export const SIZES = [3, 4, 5];
export const PLAYER_COUNTS = [2, 3, 4];

const geometries = new Map();

// 盤の大きさごとの、線とマスの対応表（何度も使うので覚えておく）
export function geometry(size) {
    let g = geometries.get(size);
    if (g) return g;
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
    g = { size, edges, boxes, hCount, boxEdges, edgeBoxes, edgeInfo };
    geometries.set(size, g);
    return g;
}

// players: 2〜4、first: 最初の手番の席、misere: 逆ルール（四角が最も少ない人の勝ち）
export function createState({ size = 4, players = 2, first = 0, misere = false } = {}) {
    if (!SIZES.includes(size)) throw new Error('盤の大きさが正しくありません');
    if (!PLAYER_COUNTS.includes(players)) throw new Error('2人から4人で遊びます');
    const g = geometry(size);
    return {
        size,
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

// 線 e を引くと完成するマス（今 3 辺引かれているマス）
export function completes(state, e) {
    return geometry(state.size).edgeBoxes[e].filter(b => state.sides[b] === 3);
}

// 線 e を引くと 3 辺目ができてしまうマスの数（相手に取られるマスを作る）
export function gives(state, e) {
    let n = 0;
    for (const b of geometry(state.size).edgeBoxes[e]) if (state.sides[b] === 2) n++;
    return n;
}

// 今取れる四角（3 辺引かれていて、あと1本で完成するマス）の番号
export function capturableBoxes(state) {
    const out = [];
    state.sides.forEach((s, b) => { if (s === 3 && state.boxes[b] < 0) out.push(b); });
    return out;
}

// 取れる四角を完成させる線（重ならないように）
export function capturingEdges(state) {
    const g = geometry(state.size);
    const set = new Set();
    for (const b of capturableBoxes(state)) {
        for (const e of g.boxEdges[b]) if (state.edges[e] < 0) set.add(e);
    }
    return [...set];
}

export const hasCapture = (state) => state.sides.some((s, b) => s === 3 && state.boxes[b] < 0);

// 線 e を引いた次の状態（元は変えない）
export function applyAction(state, action) {
    const e = action.e;
    const reason = edgeReason(state, e);
    if (reason) throw new Error(`その線は引けません（${reason.code}）`);
    const g = geometry(state.size);
    const edges = state.edges.slice();
    const boxes = state.boxes.slice();
    const sides = state.sides.slice();
    const scores = state.scores.slice();
    const seat = state.current;
    edges[e] = seat;
    let taken = 0;
    for (const b of g.edgeBoxes[e]) {
        sides[b]++;
        if (sides[b] === 4) {
            boxes[b] = seat;
            scores[seat]++;
            taken++;
        }
    }
    const drawn = state.drawn + 1;
    const next = { size: state.size, players: state.players, edges, boxes, sides, scores, drawn, current: seat, ...(state.misere ? { misere: true } : {}), result: null };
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
