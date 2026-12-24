/**
 * 紙サッカーの決まり（DOM に依存しない）
 * 方眼の交点を、ボールから8方向の隣へ1本ずつ線でつなぐ。引いた線と壁の線は二度と通れない
 * 着いた点に前から線があるか、壁の上なら、同じ人が続けて引く。先手は上、後手は下のゴールへ入れる
 * 状態は { board, ball, lines（[[from, to, color]]）, turn（1・2）, over, winner, reason }
 */

export const SIZES = { standard: { w: 8, h: 10 }, small: { w: 6, h: 8 } };
export const BOARD_CHOICES = Object.keys(SIZES);
export const COLOR_NAMES = { 1: '先手', 2: '後手' };
export const REASON_TEXT = { goal: 'ボールがゴールに入りました', stuck: '線を引けなくなりました' };
export const COMMAND_FIELDS = { line: ['to'] };
export const DIRS = [[0, -1, '上'], [1, -1, '右上'], [1, 0, '右'], [1, 1, '右下'], [0, 1, '下'], [-1, 1, '左下'], [-1, 0, '左'], [-1, -1, '左上']];

const FIELDS = {};

// 盤の大きさごとの点と線の表。点の番号は (y + 1) * (w + 1) + x（y は -1 〜 h + 1。両端はゴールの中）
export function fieldOf(board) {
    const key = SIZES[board] ? board : 'standard';
    if (FIELDS[key]) return FIELDS[key];
    const { w, h } = SIZES[key];
    const width = w + 1;
    const points = width * (h + 3);
    const low = w / 2 - 1;
    const high = w / 2 + 1;
    const mouth = (x) => x >= low && x <= high;
    const xOf = (i) => i % width;
    const yOf = (i) => Math.floor(i / width) - 1;
    const at = (x, y) => (y + 1) * width + x;
    const valid = (x, y) => x >= 0 && x <= w && ((y >= 0 && y <= h) || ((y === -1 || y === h + 1) && mouth(x)));
    const allowed = (x1, y1, x2, y2) => {
        if (!valid(x1, y1) || !valid(x2, y2)) return false;
        if (x1 === x2 && (x1 === 0 || x1 === w) && y1 >= 0 && y1 <= h && y2 >= 0 && y2 <= h) return false;
        for (const line of [0, h]) {
            if (y1 === line && y2 === line && !(mouth(x1) && mouth(x2))) return false;
        }
        const outside = y1 < 0 || y2 < 0 || y1 > h || y2 > h;
        if (outside) {
            if (!mouth(x1) || !mouth(x2) || y1 === y2) return false;
            if (x1 === x2 && (x1 === low || x1 === high)) return false;
        }
        return true;
    };
    const next = Array.from({ length: points }, () => []);
    let edges = 0;
    for (let a = 0; a < points; a++) {
        for (const [dx, dy] of DIRS) {
            const x = xOf(a) + dx;
            const y = yOf(a) + dy;
            if (!allowed(xOf(a), yOf(a), x, y)) continue;
            const b = at(x, y);
            if (b < a) continue;
            next[a].push({ to: b, edge: edges });
            next[b].push({ to: a, edge: edges });
            edges++;
        }
    }
    const wall = Array.from({ length: points }, (_, i) => {
        const x = xOf(i);
        const y = yOf(i);
        if (y < 0 || y > h) return false;
        if (x === 0 || x === w) return true;
        return (y === 0 || y === h) && !(x > low && x < high);
    });
    // 入ると点になる側（1：先手の得点、2：後手の得点、0：ゴールではない）
    const goal = Array.from({ length: points }, (_, i) => (yOf(i) < 0 ? 1 : yOf(i) > h ? 2 : 0));
    FIELDS[key] = { board: key, w, h, low, high, points, edges, next, wall, goal, xOf, yOf, at, center: at(w / 2, h / 2) };
    return FIELDS[key];
}

export function createState(board = 'standard') {
    const field = fieldOf(board);
    return { board: field.board, ball: field.center, lines: [], turn: 1, over: false, winner: 0, reason: null };
}

// 引いた線の番号の印（used）と、線が来ている点の印（touched）
export function marksOf(state) {
    const field = fieldOf(state.board);
    const used = new Uint8Array(field.edges);
    const touched = new Uint8Array(field.points);
    for (const [a, b] of state.lines) {
        const link = field.next[a].find(n => n.to === b);
        if (link) used[link.edge] = 1;
        touched[a] = 1;
        touched[b] = 1;
    }
    return { field, used, touched };
}

export function legalCommands(state) {
    if (state.over) return [];
    const { field, used } = marksOf(state);
    return field.next[state.ball].filter(n => !used[n.edge]).map(n => ({ type: 'line', to: n.to }));
}

// その点へ引くと、続けて引ける（ゴールを除く）
export function bounces(state, to) {
    const { field, touched } = marksOf(state);
    return !field.goal[to] && (field.wall[to] || !!touched[to]);
}

export function commandError(state, { to }) {
    return legalCommands(state).some(c => c.to === to) ? null : 'そこへは線を引けません';
}

export function step(before, { to }) {
    const again = bounces(before, to);
    const state = { ...before, lines: [...before.lines, [before.ball, to, before.turn]], ball: to };
    const scored = fieldOf(state.board).goal[to];
    if (scored) Object.assign(state, { over: true, winner: scored, reason: 'goal' });
    else {
        if (!again) state.turn = 3 - state.turn;
        // 引く番の人が引けなければ、その人の負け
        if (!legalCommands(state).length) Object.assign(state, { over: true, winner: 3 - state.turn, reason: 'stuck' });
    }
    return { state, taken: [] };
}

export function directionName(board, from, to, flip = false) {
    const field = fieldOf(board);
    const sign = flip ? -1 : 1;
    const dx = (field.xOf(to) - field.xOf(from)) * sign;
    const dy = (field.yOf(to) - field.yOf(from)) * sign;
    return DIRS.find(d => d[0] === dx && d[1] === dy)?.[2] ?? '';
}

export function describe(before, { to }) {
    return `${directionName(before.board, before.ball, to)}へ線を引いた${bounces(before, to) ? '（続けて）' : ''}`;
}
