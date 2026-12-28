/**
 * YINSHの決まり（DOM に依存しない）
 *
 * 盤は、線の交点が85個の六角形。各自5つの輪を持ち、印は両面（白と黒）で51個を2人で使う
 * 点の値：0 空き／1 白の輪／2 黒の輪／3 白の印／4 黒の印。色 1（白）が先手
 *
 * - はじめ：交互に、空いている点へ輪を1つずつ置く（5つずつ）
 * - 手番：自分の輪の1つに自分の色の印を置き、その輪を直線に動かす。空いた点はいくつでも通れる。
 *   印の列は飛び越えられるが、飛び越えたら、その直後の空いた点で止まる。輪は飛び越えられない。飛び越えた印は裏返る
 * - 自分の色の印が5つ一直線に並んだら、その5つと自分の輪を1つ取り除く。必要な回数（3か1）取り除いたら勝ち
 * - 両方の5つが同時にできたら、手を打った人が先に取り除く（勝ちが決まれば、相手の5つは関係ない）。そのあと相手が取り除き、相手の番になる
 * - 2つの列が印を共有するときは、1つを選んで取る。残った列がまだ5つ並んでいれば、続けて取る。6つ以上の列は、続く5つを選ぶ
 * - 印がなくなったら（51個がすべて盤の上）、取り除いた輪の多いほうの勝ち。同じなら引き分け
 * - 動かせる輪がない人は手番を飛ばす。2人とも動かせなければ、同じ数え方で終わる
 */

export const VARIANT = { key: 'variant', label: '勝つ回数', default: '3', options: [['3', '3回で勝ち'], ['1', '1回で勝ち']] };
export const normalizeVariant = (v) => (v === '1' ? '1' : '3');
export const COLOR_NAME = { 1: '白', 2: '黒' };
export const MAX_TURNS = 0; // 印の数で必ず終わる
export const COMMAND_FIELDS = { ring: ['pt'], move: ['from', 'to'], row: ['row', 'ring'] };
export const MARKERS = 51;
export const RINGS = 5;
export const REASON_TEXT = { rings: '決めた数の輪を取り除きました', score: '印か手がなくなりました', timeout: '時間切れです' };
export const REASON_LOG = REASON_TEXT;
export const LEVELS = {
    easy: { depth: 1, noise: 0 },
    normal: { depth: 1, noise: 10, slip: 0.3 },
    strong: { depth: 2, maxDepth: 3, nodeLimit: 8000, noise: 0.5 }
};

// ---- 盤の形 ----

// 六角の座標 (q, r)。半径5の六角形から、6つの角を除いた85点
export const COORDS = [];
for (let r = -5; r <= 5; r++) {
    for (let q = -5; q <= 5; q++) {
        const s = -q - r;
        const far = Math.max(Math.abs(q), Math.abs(r), Math.abs(s));
        const corner = far === 5 && [q, r, s].includes(0);
        if (far <= 5 && !corner) COORDS.push([q, r]);
    }
}
export const POINTS = COORDS.length;
const INDEX = new Map(COORDS.map(([q, r], i) => [`${q},${r}`, i]));
const DIRS = [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]];
export const NEXT = COORDS.map(([q, r]) => DIRS.map(([dq, dr]) => INDEX.get(`${q + dq},${r + dr}`) ?? -1));

// 画面の上の位置（点の間隔を1）。縦長になる向き。x：-4.33〜4.33、y：-5〜5
export const PLACE = COORDS.map(([q, r]) => [r * Math.sqrt(3) / 2, -(q + r / 2)]);
// 点の名前：列は左から a〜k、番号は列の下から
export const NAMES = COORDS.map(([, r], i) => {
    const below = COORDS.filter(([, r2], j) => r2 === r && PLACE[j][1] > PLACE[i][1]).length;
    return `${'abcdefghijk'[r + 5]}${below + 1}`;
});
export const ptName = (pt) => NAMES[pt];

// 一直線に続く5点のすべて
export const WINDOWS = (() => {
    const list = [];
    for (let pt = 0; pt < POINTS; pt++) {
        for (let d = 0; d < 3; d++) {
            const row = [pt];
            while (row.length < 5 && NEXT[row[row.length - 1]][d] >= 0) row.push(NEXT[row[row.length - 1]][d]);
            if (row.length === 5) list.push([...row].sort((a, b) => a - b));
        }
    }
    return list;
})();

// ---- 局面 ----

export const createState = (variant = '3') => ({
    target: Number(normalizeVariant(variant)), pts: Array(POINTS).fill(0), turn: 1, mover: 1, phase: 'setup', removed: [0, 0], winner: 0, reason: null
});

export const ringOf = (color) => color;
export const markerOf = (color) => color + 2;
export const poolLeft = (state) => MARKERS - state.pts.reduce((n, v) => n + (v > 2 ? 1 : 0), 0);
export const stepOf = (state) => (state.phase === 'setup' ? 'ring' : state.phase);

export function rowsOf(state, color) {
    const marker = markerOf(color);
    return WINDOWS.filter(row => row.every(pt => state.pts[pt] === marker));
}

// from の輪が動ける点
export function ringMoves(state, from) {
    const list = [];
    for (let d = 0; d < 6; d++) {
        let jumped = false;
        for (let pt = NEXT[from][d]; pt >= 0; pt = NEXT[pt][d]) {
            const v = state.pts[pt];
            if (v === 1 || v === 2) break;
            if (v) {
                jumped = true;
                continue;
            }
            list.push(pt);
            if (jumped) break;
        }
    }
    return list;
}

// from から to へ進む向き
const directionOf = (from, to) => [0, 1, 2, 3, 4, 5].find((d) => {
    for (let pt = NEXT[from][d]; pt >= 0; pt = NEXT[pt][d]) if (pt === to) return true;
    return false;
});

const ringsOf = (state, color) => state.pts.reduce((list, v, pt) => (v === ringOf(color) ? (list.push(pt), list) : list), []);
const canMove = (state, color) => ringsOf(state, color).some(pt => ringMoves(state, pt).length);

export function legalCommands(state) {
    const list = [];
    if (state.winner) return list;
    const { turn, pts } = state;
    if (state.phase === 'setup') {
        pts.forEach((v, pt) => { if (!v) list.push({ type: 'ring', pt }); });
    } else if (state.phase === 'move') {
        for (const from of ringsOf(state, turn)) {
            for (const to of ringMoves(state, from)) list.push({ type: 'move', from, to });
        }
    } else {
        const rings = ringsOf(state, turn);
        for (const row of rowsOf(state, turn)) {
            for (const ring of rings) list.push({ type: 'row', row: [...row], ring });
        }
    }
    return list;
}

export function commandError(state, command) {
    const same = legalCommands(state).some(c => c.type === command.type
        && COMMAND_FIELDS[c.type].every(k => (k === 'row' ? Array.isArray(command.row) && command.row.join() === c.row.join() : c[k] === command[k])));
    if (same) return null;
    if (command.type === 'ring') return 'そこには輪を置けません';
    if (command.type === 'move') return 'その輪は、そこへは動かせません';
    return '取り除く5つの印と、自分の輪を選んでください';
}

function endByScore(state) {
    const [a, b] = state.removed;
    state.winner = a === b ? 3 : a > b ? 1 : 2;
    state.reason = 'score';
}

// 5つ並びがあれば取り除く番にし、なければ相手の番にする
function resolve(state) {
    const { mover } = state;
    for (const color of [mover, 3 - mover]) {
        if (rowsOf(state, color).length) {
            state.turn = color;
            state.phase = 'row';
            return;
        }
    }
    state.phase = 'move';
    if (poolLeft(state) <= 0) return endByScore(state);
    for (const color of [3 - mover, mover]) {
        if (canMove(state, color)) {
            state.turn = color;
            state.mover = color;
            return;
        }
    }
    endByScore(state);
}

export function applyTo(state, command) {
    const next = { ...state, pts: state.pts.slice(), removed: state.removed.slice() };
    const { turn } = state;
    const { pts } = next;
    if (command.type === 'ring') {
        pts[command.pt] = ringOf(turn);
        const rings = pts.reduce((n, v) => n + (v === 1 || v === 2 ? 1 : 0), 0);
        if (rings === RINGS * 2) {
            next.phase = 'move';
            next.turn = 1;
            next.mover = 1;
        } else {
            next.turn = 3 - turn;
            next.mover = next.turn;
        }
    } else if (command.type === 'move') {
        const { from, to } = command;
        const d = directionOf(from, to);
        pts[from] = markerOf(turn);
        pts[to] = ringOf(turn);
        for (let pt = NEXT[from][d]; pt !== to; pt = NEXT[pt][d]) {
            if (pts[pt] === 3) pts[pt] = 4;
            else if (pts[pt] === 4) pts[pt] = 3;
        }
        resolve(next);
    } else {
        command.row.forEach(pt => { pts[pt] = 0; });
        pts[command.ring] = 0;
        next.removed[turn - 1]++;
        if (next.removed[turn - 1] >= next.target) {
            next.winner = turn;
            next.reason = 'rings';
        } else resolve(next);
    }
    return next;
}

export const positionKey = () => null; // 印が増えていくので、同じ局面は繰り返さない
export const viewOf = (state) => structuredClone(state);

export function describe(state, command) {
    if (command.type === 'ring') return `輪を${ptName(command.pt)}に置く`;
    if (command.type === 'move') return `輪を${ptName(command.from)}→${ptName(command.to)}`;
    return `${ptName(command.row[0])}〜${ptName(command.row[4])}の5つと、${ptName(command.ring)}の輪を取り除く`;
}

const WEIGHT = [0, 1, 5, 14, 40, 200];

export function evaluate(state, color) {
    const { pts } = state;
    const foe = 3 - color;
    let score = 100000 * (state.removed[color - 1] - state.removed[foe - 1]);
    const mine = markerOf(color);
    const theirs = markerOf(foe);
    for (const row of WINDOWS) {
        let a = 0;
        let b = 0;
        for (const pt of row) {
            if (pts[pt] === mine) a++;
            else if (pts[pt] === theirs) b++;
        }
        if (!b) score += WEIGHT[a];
        else if (!a) score -= WEIGHT[b];
    }
    // 輪は、動ける先が多いほどよい
    for (let pt = 0; pt < POINTS; pt++) {
        const v = pts[pt];
        if (v === 1 || v === 2) score += (v === color ? 1 : -1) * ringMoves(state, pt).length;
    }
    return score;
}
