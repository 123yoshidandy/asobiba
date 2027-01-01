/**
 * クイキシオの決まり（DOM に依存しない）
 *
 * 5×5 の盤に、25個の駒が敷き詰まっている。駒は無印（0）・◯（1）・✕（2）。◯が先手
 * 手番：外周の、無印か自分の印の駒を1つ抜き、自分の印にして、同じ行か列の別の端から押し込む（抜いた場所へは戻せない）
 * 勝ち：自分の印が縦・横・ななめに5つ。相手の5つができる手は、自分の5つが同時にできても相手の勝ち
 */

export const VARIANT = null;
export const normalizeVariant = () => '';
export const COLOR_NAME = { 1: '◯', 2: '✕' };
export const MAX_TURNS = 200;
export const COMMAND_FIELDS = { push: ['from', 'to'] };
export const REASON_TEXT = { line: '5つ並びました', gift: '相手の5つが並ぶ手でした', blocked: '抜ける駒がなくなりました', timeout: '時間切れです' };
export const REASON_LOG = { ...REASON_TEXT, repeat: '同じ局面が3回出た', limit: `${MAX_TURNS}番続いた` };
export const LEVELS = {
    easy: { depth: 1, noise: 0 },
    normal: { depth: 2, noise: 6, slip: 0.5 },
    strong: { depth: 4, maxDepth: 8, nodeLimit: 150000, noise: 0.5 }
};

export const SIZE = 5;
const xy = (pt) => [pt % SIZE, Math.floor(pt / SIZE)];
const at = (x, y) => y * SIZE + x;
export const ptName = (pt) => `${'abcde'[pt % SIZE]}${SIZE - Math.floor(pt / SIZE)}`;
export const isEdge = (pt) => xy(pt).some(v => v === 0 || v === SIZE - 1);

// from の駒を抜いたとき、押し込める場所（行の両端と列の両端のうち、from でないもの）
export function destinations(from) {
    const [x, y] = xy(from);
    return [...new Set([at(0, y), at(SIZE - 1, y), at(x, 0), at(x, SIZE - 1)])].filter(pt => pt !== from);
}

const PUSHES = Array.from({ length: SIZE * SIZE }, (_, pt) => pt).filter(isEdge)
    .flatMap(from => destinations(from).map(to => ({ type: 'push', from, to })));

export const LINES = (() => {
    const r = [0, 1, 2, 3, 4];
    return [...r.map(y => r.map(x => at(x, y))), ...r.map(x => r.map(y => at(x, y))), r.map(i => at(i, i)), r.map(i => at(4 - i, i))];
})();

export const createState = () => ({ cells: Array(SIZE * SIZE).fill(0), turn: 1, winner: 0, reason: null });

// 勝ちの判定と点は CPU の読みが何度も呼ぶので、線のマスを1つの並びにしておく
const LINE_CELLS = Uint8Array.from(LINES.flat());
const EDGES = [...new Set(PUSHES.map(c => c.from))];

export function winningLine(state, mark) {
    const { cells } = state;
    for (let k = 0; k < LINE_CELLS.length; k += SIZE) {
        if (cells[LINE_CELLS[k]] === mark && cells[LINE_CELLS[k + 1]] === mark && cells[LINE_CELLS[k + 2]] === mark
            && cells[LINE_CELLS[k + 3]] === mark && cells[LINE_CELLS[k + 4]] === mark) return LINES[k / SIZE];
    }
    return null;
}

const canTake = (state, pt) => state.cells[pt] === 0 || state.cells[pt] === state.turn;

export const legalCommands = (state) => (state.winner ? [] : PUSHES.filter(c => canTake(state, c.from)).map(c => ({ ...c })));

export function commandError(state, command) {
    const { from, to } = command;
    if (!Number.isInteger(from) || !isEdge(from) || from < 0 || from >= 25) return '抜けるのは外周の駒だけです';
    if (!canTake(state, from)) return '相手の印の駒は抜けません';
    if (!destinations(from).includes(to)) return 'そこからは押し込めません（同じ行か列の、別の端から）';
    return null;
}

export function applyTo(state, { from, to }) {
    const { turn } = state;
    const cells = state.cells.slice();
    // to から from へ向かって、駒を1つずつずらす
    const across = Math.floor(from / SIZE) === Math.floor(to / SIZE);
    const step = (to > from ? 1 : -1) * (across ? 1 : SIZE);
    for (let pt = from; pt !== to; pt += step) cells[pt] = cells[pt + step];
    cells[to] = turn;
    const next = { cells, turn: 3 - turn, winner: 0, reason: null };
    if (winningLine(next, 3 - turn)) {
        next.winner = 3 - turn;
        next.reason = 'gift';
    } else if (winningLine(next, turn)) {
        next.winner = turn;
        next.reason = 'line';
    } else if (!EDGES.some(pt => canTake(next, pt))) {
        next.winner = turn;
        next.reason = 'blocked';
    }
    return next;
}

export const stepOf = () => 'play';
export const positionKey = (state) => `${state.cells.join('')}|${state.turn}`;
export const viewOf = (state) => structuredClone(state);
export const describe = (state, { from, to }) => `${ptName(from)}を抜いて${ptName(to)}から押し込む`;

const WEIGHT = [0, 1, 6, 28, 120, 0];

export function evaluate(state, color) {
    const { cells } = state;
    let score = 0;
    for (let k = 0; k < LINE_CELLS.length; k += SIZE) {
        let mine = 0;
        let theirs = 0;
        for (let i = k; i < k + SIZE; i++) {
            const v = cells[LINE_CELLS[i]];
            if (v === color) mine++;
            else if (v) theirs++;
        }
        if (!theirs) score += WEIGHT[mine];
        else if (!mine) score -= WEIGHT[theirs];
    }
    for (let pt = 0; pt < cells.length; pt++) {
        const v = cells[pt];
        if (v) score += v === color ? 2 : -2;
    }
    return score;
}
