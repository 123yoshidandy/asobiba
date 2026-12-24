/**
 * 四面押し石の決まり（DOM に依存しない）
 *
 * 4×4 の盤が4つ。盤 0・1 は色2（白）の側、盤 2・3 は色1（黒）の側。偶数の盤が濃い盤、奇数が淡い盤
 * 石の置き場所は 16 ビットの数（マス pt のビット）。state.b[色-1][盤]
 * 手番では、(1) 自分の側の盤で石を1〜2マス動かす（通り道に石があると動けない）
 *           (2) 色の違う盤で、同じ向き・同じ距離だけ石を動かす（相手の石を1つだけ押せる）
 * の2つを続けて行う。2つともできる組だけが打てる手
 */

export const COLOR_NAME = { 1: '黒', 2: '白' };
export const MAX_TURNS = 200;
export const COMMAND_FIELDS = { move: ['board', 'from', 'dir', 'dist', 'board2', 'from2'] };
export const REASON_TEXT = { wipe: '1つの盤の相手の石を、すべて押し出しました', blocked: '打てる手がなくなりました', timeout: '時間切れです' };
export const REASON_LOG = { ...REASON_TEXT, repeat: '同じ局面が3回出た', limit: `${MAX_TURNS}番続いた` };
export const LEVELS = {
    easy: { depth: 1, noise: 0 },
    normal: { depth: 1, noise: 22 },
    strong: { depth: 2, maxDepth: 3, nodeLimit: 30000, noise: 2 }
};

export const DIRS = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]];
export const ARROWS = ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖'];
export const DIR_NAMES = ['上', '右上', '右', '右下', '下', '左下', '左', '左上'];

export const isDark = (board) => board % 2 === 0;
export const homeColor = (board) => (board < 2 ? 2 : 1);
export const boardsOf = (color) => (color === 1 ? [2, 3] : [0, 1]);
export const boardName = (board) => `${COLOR_NAME[homeColor(board)]}側の${isDark(board) ? '濃い' : '淡い'}盤`;
export const ptName = (pt) => `${'abcd'[pt % 4]}${4 - Math.floor(pt / 4)}`;

// RAY[pt][dir] = そのマスから向きに1・2・3マス先（盤の外は -1）
export const RAY = Array.from({ length: 16 }, (_, pt) => DIRS.map(([dx, dy]) => [1, 2, 3].map((n) => {
    const x = (pt % 4) + dx * n;
    const y = Math.floor(pt / 4) + dy * n;
    return x < 0 || x > 3 || y < 0 || y > 3 ? -1 : y * 4 + x;
})));

export const has = (mask, pt) => (mask >> pt & 1) === 1;
export const countOf = (mask) => {
    let n = 0;
    for (let m = mask; m; m &= m - 1) n++;
    return n;
};
export const stoneAt = (state, board, pt) => (has(state.b[0][board], pt) ? 1 : has(state.b[1][board], pt) ? 2 : 0);

export function createState() {
    return { b: [[0xF000, 0xF000, 0xF000, 0xF000], [0x000F, 0x000F, 0x000F, 0x000F]], turn: 1, winner: 0, reason: null };
}

// 1つ目の動き：通り道に石がない
function canPassive(state, board, from, dir, dist) {
    const occupied = state.b[0][board] | state.b[1][board];
    const ray = RAY[from][dir];
    for (let i = 0; i < dist; i++) if (ray[i] < 0 || has(occupied, ray[i])) return false;
    return true;
}

// 2つ目の動き：通り道に自分の石がなく、相手の石は1つまで。押した先は、空きか盤の外
function canPush(state, color, board, from, dir, dist) {
    const own = state.b[color - 1][board];
    const opp = state.b[2 - color][board];
    const ray = RAY[from][dir];
    let pushed = 0;
    for (let i = 0; i < dist; i++) {
        if (ray[i] < 0 || has(own, ray[i])) return false;
        if (has(opp, ray[i])) pushed++;
    }
    if (pushed > 1) return false;
    return !(pushed && ray[dist] >= 0 && has(own | opp, ray[dist]));
}

// 2つ目の動きで相手の石を押すなら { at（いまの場所）, to（押した先。盤の外は -1） }
export function pushOf(state, color, board, from, dir, dist) {
    const opp = state.b[2 - color][board];
    const ray = RAY[from][dir];
    for (let i = 0; i < dist; i++) if (ray[i] >= 0 && has(opp, ray[i])) return { at: ray[i], to: ray[dist] };
    return null;
}

const stonesOf = (mask) => {
    const list = [];
    for (let pt = 0; pt < 16; pt++) if (has(mask, pt)) list.push(pt);
    return list;
};

export function legalCommands(state) {
    const list = [];
    if (state.winner) return list;
    const color = state.turn;
    const stones = state.b[color - 1].map(stonesOf);
    for (let dir = 0; dir < 8; dir++) {
        for (let dist = 1; dist <= 2; dist++) {
            const pushes = [0, 1, 2, 3].map(k => stones[k].filter(from => canPush(state, color, k, from, dir, dist)));
            for (const board of boardsOf(color)) {
                for (const from of stones[board]) {
                    if (!canPassive(state, board, from, dir, dist)) continue;
                    for (let board2 = 0; board2 < 4; board2++) {
                        if (isDark(board2) === isDark(board)) continue;
                        for (const from2 of pushes[board2]) list.push({ type: 'move', board, from, dir, dist, board2, from2 });
                    }
                }
            }
        }
    }
    return list;
}

export function commandError(state, command) {
    const same = legalCommands(state).some(c => COMMAND_FIELDS.move.every(k => c[k] === command[k]));
    return same ? null : 'その動かし方はできません';
}

export function applyTo(state, command) {
    const { turn } = state;
    const { board, from, dir, dist, board2, from2 } = command;
    const b = [state.b[0].slice(), state.b[1].slice()];
    const own = b[turn - 1];
    const opp = b[2 - turn];
    own[board] = own[board] & ~(1 << from) | 1 << RAY[from][dir][dist - 1];
    const push = pushOf(state, turn, board2, from2, dir, dist);
    own[board2] = own[board2] & ~(1 << from2) | 1 << RAY[from2][dir][dist - 1];
    if (push) {
        opp[board2] &= ~(1 << push.at);
        if (push.to >= 0) opp[board2] |= 1 << push.to;
    }
    const next = { b, turn, winner: 0, reason: null };
    if (opp[board2] === 0) {
        next.winner = turn;
        next.reason = 'wipe';
    } else {
        next.turn = 3 - turn;
        if (!legalCommands(next).length) {
            next.winner = turn;
            next.reason = 'blocked';
        }
    }
    return next;
}

export const stepOf = () => 'play';
export const positionKey = (state) => `${state.b.map(c => c.join('.')).join('/')}|${state.turn}`;
export const viewOf = (state) => structuredClone(state);

export function describe(state, command) {
    const { board, from, dir, dist, board2, from2 } = command;
    const push = pushOf(state, state.turn, board2, from2, dir, dist);
    const tail = !push ? '' : push.to < 0 ? '（相手の石を押し出した）' : '（相手の石を押した）';
    return `${boardName(board)} ${ptName(from)}→${ptName(RAY[from][dir][dist - 1])}、${boardName(board2)} ${ptName(from2)}→${ptName(RAY[from2][dir][dist - 1])}${tail}`;
}

// color から見た局面の点：盤ごとの石の数（少ない盤ほど1つが重い）と、内側にいる石
const WORTH = [-600, 0, 70, 112, 140];
const INNER = 1 << 5 | 1 << 6 | 1 << 9 | 1 << 10;
export function evaluate(state, color) {
    const mine = state.b[color - 1];
    const theirs = state.b[2 - color];
    let score = 0;
    for (let k = 0; k < 4; k++) {
        const a = mine[k];
        const c = theirs[k];
        score += WORTH[countOf(a)] - WORTH[countOf(c)];
        score += 6 * (countOf(a & INNER) - countOf(c & INNER));
    }
    return score;
}
