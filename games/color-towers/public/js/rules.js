/**
 * カミサドの決まり（DOM に依存しない）
 *
 * 8×8 の盤のマスは8色。両者は8つずつの塔を持ち、塔の色は自分の端の列のマスの色。マスの番号は 左上 0 〜 右下 63
 * 色1（黒・先手）は下の端から上へ、色2（白）は上の端から下へ進む
 * state.board の値：0 は空き、1〜8 は黒の塔（色 = 値-1）、9〜16 は白の塔（色 = 値-9）。sumo[値] は一度ゴールした塔
 */

export const SIZE = 8;
export const COLOR_NAME = { 1: '黒', 2: '白' };
export const TINT_NAMES = ['橙', '青', '紫', '桃', '黄', '赤', '緑', '茶'];
export const MARKS = ['●', '▲', '■', '◆', '★', '✚', '♥', '☾'];
export const MAX_TURNS = 0;
export const MATCH_CHOICES = [1, 3];
export const SUMO_REACH = 5;
export const COMMAND_FIELDS = { move: ['color', 'to'], push: ['color'], next: [] };
export const REASON_TEXT = { goal: '塔が相手の端の列に着きました', deadlock: 'どちらの塔も動けなくなりました（最後に動かした側の負け）', timeout: '時間切れです' };
export const REASON_LOG = { goal: 'ゴール', deadlock: '手詰まり', timeout: '時間切れ' };
export const LEVELS = {
    easy: { depth: 1, noise: 0 },
    normal: { depth: 2, noise: 14 },
    strong: { depth: 4, maxDepth: 12, nodeLimit: 24000, noise: 1 }
};

// 盤の色（点対称）。値は TINT_NAMES の番号
const ROWS = [
    '01234567', '50361472', '63052741', '32107654',
    '45670123', '14725036', '27416305', '76543210'
];
export const BOARD = ROWS.join('').split('').map(Number);

export const rowOf = (i) => Math.floor(i / SIZE);
export const colOf = (i) => i % SIZE;
export const ownerOf = (piece) => (piece === 0 ? 0 : piece <= 8 ? 1 : 2);
export const tintOf = (piece) => (piece - 1) % 8;
export const pieceFor = (color, tint) => (color - 1) * 8 + tint + 1;
export const forward = (color) => (color === 1 ? -1 : 1);
export const goalRow = (color) => (color === 1 ? 0 : SIZE - 1);
export const cellName = (i) => `${'abcdefgh'[colOf(i)]}${SIZE - rowOf(i)}`;
export const tintLabel = (tint) => `${TINT_NAMES[tint]}${MARKS[tint]}`;

const freshBoard = () => {
    const board = Array(64).fill(0);
    for (let x = 0; x < SIZE; x++) {
        board[56 + x] = pieceFor(1, BOARD[56 + x]);
        board[x] = pieceFor(2, BOARD[x]);
    }
    return board;
};

export function createState(match = 1) {
    return {
        board: freshBoard(), sumo: Array(17).fill(false), turn: 1, color: null,
        match: MATCH_CHOICES.includes(match) ? match : 1, score: [0, 0], round: 1,
        winner: 0, over: false, reason: null, passes: []
    };
}

const DIRS = [0, -1, 1];

// 番の側の、色 tint の塔が打てる手
function movesFor(state, tint, list) {
    const { turn } = state;
    const piece = pieceFor(turn, tint);
    const from = state.board.indexOf(piece);
    const dy = forward(turn);
    const reach = state.sumo[piece] ? SUMO_REACH : SIZE - 1;
    const x0 = colOf(from);
    const y0 = rowOf(from);
    for (const dx of DIRS) {
        for (let n = 1; n <= reach; n++) {
            const x = x0 + dx * n;
            const y = y0 + dy * n;
            if (x < 0 || x >= SIZE || y < 0 || y >= SIZE || state.board[y * SIZE + x]) break;
            list.push({ type: 'move', color: tint, to: y * SIZE + x });
        }
    }
    if (pushOf(state, tint)) list.push({ type: 'push', color: tint });
}

// 一度ゴールした塔は、真ん前の相手の塔（ゴールしていないもの）を1マス押せる。{ at, to }
export function pushOf(state, tint) {
    const { turn, board, sumo } = state;
    const piece = pieceFor(turn, tint);
    if (!sumo[piece]) return null;
    const from = board.indexOf(piece);
    const at = from + forward(turn) * SIZE;
    const to = at + forward(turn) * SIZE;
    if (to < 0 || to > 63 || ownerOf(board[at]) !== 3 - turn || sumo[board[at]] || board[to]) return null;
    return { from, at, to };
}

export function legalCommands(state) {
    const list = [];
    if (state.over) return list;
    if (state.winner) return [{ type: 'next' }];
    if (state.color === null) for (let t = 0; t < 8; t++) movesFor(state, t, list);
    else movesFor(state, state.color, list);
    return list;
}

export function commandError(state, command) {
    const fields = COMMAND_FIELDS[command.type];
    const same = legalCommands(state).some(c => c.type === command.type && fields.every(k => c[k] === command[k]));
    return same ? null : 'その動かし方はできません';
}

const win = (state, color, points, reason) => {
    state.winner = color;
    state.reason = reason;
    state.score[color - 1] += points;
    state.over = state.score[color - 1] >= state.match;
};

// 打てる手がない間は、その塔は止まったまま、いるマスの色で相手の番にする
function resolvePasses(state, mover) {
    const seen = new Set();
    while (!legalCommands(state).length) {
        const key = state.turn * 8 + state.color;
        if (seen.has(key)) return win(state, 3 - mover, 1, 'deadlock');
        seen.add(key);
        const at = state.board.indexOf(pieceFor(state.turn, state.color));
        state.passes.push({ by: state.turn, color: state.color });
        state.color = BOARD[at];
        state.turn = 3 - state.turn;
    }
    return undefined;
}

export function applyTo(state, command) {
    if (command.type === 'next') {
        const loser = 3 - state.winner;
        return { ...createState(state.match), sumo: state.sumo.slice(), score: state.score.slice(), round: state.round + 1, turn: loser };
    }
    const { turn } = state;
    const next = { ...state, board: state.board.slice(), sumo: state.sumo.slice(), score: state.score.slice(), passes: [] };
    const piece = pieceFor(turn, command.color);
    const from = next.board.indexOf(piece);
    if (command.type === 'push') {
        const { at, to } = pushOf(state, command.color);
        next.board[to] = next.board[at];
        next.board[at] = piece;
        next.board[from] = 0;
        next.color = BOARD[to]; // 押された側は1回休み。押した側が、押された先の色を続けて動かす
    } else {
        next.board[from] = 0;
        next.board[command.to] = piece;
        next.color = BOARD[command.to];
        next.turn = 3 - turn;
    }
    const landed = next.board.indexOf(piece);
    if (rowOf(landed) === goalRow(turn)) {
        next.turn = turn;
        win(next, turn, next.sumo[piece] ? 2 : 1, 'goal');
        next.sumo[piece] = true;
        if (!next.over) next.turn = 3 - turn;
        return next;
    }
    resolvePasses(next, turn);
    if (next.winner && !next.over) next.turn = 3 - next.winner;
    return next;
}

export const stepOf = (state) => (state.winner ? 'next' : 'play');
export const positionKey = () => null; // 塔は前にしか進まないので、同じ局面は繰り返さない
export const viewOf = (state) => structuredClone(state);

export function describe(state, command) {
    if (command.type === 'next') return `${state.round + 1}局目を始めた`;
    const piece = pieceFor(state.turn, command.color);
    const from = state.board.indexOf(piece);
    if (command.type === 'push') return `${tintLabel(command.color)}の塔が、前の塔を押した`;
    return `${tintLabel(command.color)}の塔 ${cellName(from)}→${cellName(command.to)}（次は${tintLabel(BOARD[command.to])}）`;
}

// その塔が、今すぐゴールの列まで進めるか（通り道が空いているか）
function threatens(state, piece, at) {
    const color = ownerOf(piece);
    const dy = forward(color);
    const need = Math.abs(goalRow(color) - rowOf(at));
    if (state.sumo[piece] && need > SUMO_REACH) return false;
    return DIRS.some((dx) => {
        for (let n = 1; n <= need; n++) {
            const x = colOf(at) + dx * n;
            if (x < 0 || x >= SIZE || state.board[(rowOf(at) + dy * n) * SIZE + x]) return false;
        }
        return true;
    });
}

// color から見た局面の点：ゴールをねらえる塔の数、進んだ距離、次に自分が動かす塔の自由さ
export function evaluate(state, color) {
    let score = 0;
    for (let i = 0; i < 64; i++) {
        const piece = state.board[i];
        if (!piece) continue;
        const owner = ownerOf(piece);
        const sign = owner === color ? 1 : -1;
        const advance = owner === 1 ? 7 - rowOf(i) : rowOf(i);
        score += sign * (advance + (threatens(state, piece, i) ? 12 : 0));
    }
    if (state.color !== null && !state.winner) {
        const free = legalCommands(state).length;
        score += (state.turn === color ? 1 : -1) * free * 2;
    }
    return score;
}
