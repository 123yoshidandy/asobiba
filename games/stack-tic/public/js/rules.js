/**
 * かさね三目の決まり（DOM に依存しない）
 *
 * 盤は n×n（3 か 4）。マスは駒の山（下から順の配列）で、いちばん上の駒だけが効く
 * 駒は「色*10+大きさ」。色 1 が先手、2 が後手
 * 手持ち：3×3 は大きさごとの残り数 [小, 中, 大]。4×4 は3つの重なりの高さ（高さ＝いちばん上の大きさ）
 * 駒を持ち上げて相手の列が出たときは、相手の列を先に見る。行き先でその列の駒にかぶせて崩せなければ、相手の勝ち
 */

export const VARIANT = { key: 'variant', label: '盤の大きさ', default: '3', options: [['3', '3×3 三目'], ['4', '4×4 四目']] };
export const normalizeVariant = (v) => (v === '4' ? '4' : '3');
export const COLOR_NAME = { 1: '赤', 2: '青' };
export const MAX_TURNS = 150;
export const COMMAND_FIELDS = { place: ['size', 'pt'], move: ['from', 'to'] };
export const REASON_TEXT = { line: '一列に並びました', reveal: '駒を持ち上げて、相手の列が出ました', blocked: '打てる手がなくなりました', timeout: '時間切れです' };
export const REASON_LOG = { ...REASON_TEXT, repeat: '同じ局面が3回出た', limit: `${MAX_TURNS}番続いた` };
export const LEVELS = {
    easy: { depth: 1, noise: 0 },
    normal: { depth: 2, noise: 14, slip: 0.3 },
    strong: { depth: 3, maxDepth: 6, nodeLimit: 30000, noise: 0.5 }
};

export const colorOfPiece = (code) => Math.floor(code / 10);
export const sizeOf = (code) => code % 10;
export const sizeName = (n, size) => (n === 4 ? ['極小', '小', '中', '大'] : ['小', '中', '大'])[size - 1];
export const ptName = (n, pt) => `${'abcd'[pt % n]}${n - Math.floor(pt / n)}`;

const linesFor = (n) => {
    const range = [...Array(n).keys()];
    return [
        ...range.map(y => range.map(x => y * n + x)),
        ...range.map(x => range.map(y => y * n + x)),
        range.map(i => i * n + i),
        range.map(i => i * n + (n - 1 - i))
    ];
};
export const LINES = { 3: linesFor(3), 4: linesFor(4) };

export function createState(variant = '3') {
    const n = Number(normalizeVariant(variant));
    const hand = n === 4 ? [4, 4, 4] : [2, 2, 2];
    return { n, cells: Array.from({ length: n * n }, () => []), hand: [[...hand], [...hand]], turn: 1, winner: 0, reason: null };
}

export const topOf = (state, pt) => state.cells[pt][state.cells[pt].length - 1] ?? 0;

// 手持ちから出せる大きさ
export function handSizes(state, color) {
    const hand = state.hand[color - 1];
    if (state.n === 3) return [1, 2, 3].filter(size => hand[size - 1] > 0);
    return [...new Set(hand.filter(h => h > 0))].sort((a, b) => a - b);
}

export const handCount = (state, color) => state.hand[color - 1].reduce((s, v) => s + v, 0);

// そろった列（なければ null）
export function winningLine(state, color) {
    return LINES[state.n].find(line => line.every(pt => colorOfPiece(topOf(state, pt)) === color)) ?? null;
}

// pt が、相手の「あと1つ」の列（n-1 個が上にある列）に入っているか
const inThreat = (state, pt, color) => LINES[state.n].some(line => line.includes(pt)
    && line.filter(p => colorOfPiece(topOf(state, p)) === color).length === state.n - 1);

export function legalCommands(state) {
    const list = [];
    if (state.winner) return list;
    const { turn, n } = state;
    const total = n * n;
    for (const size of handSizes(state, turn)) {
        for (let pt = 0; pt < total; pt++) {
            const top = topOf(state, pt);
            if (top) {
                if (sizeOf(top) >= size) continue;
                // 4×4 では、手持ちの駒は空きマスへ。例外は、相手のあと1つの列の駒にかぶせるとき
                if (n === 4 && (colorOfPiece(top) === turn || !inThreat(state, pt, 3 - turn))) continue;
            }
            list.push({ type: 'place', size, pt });
        }
    }
    for (let from = 0; from < total; from++) {
        const piece = topOf(state, from);
        if (colorOfPiece(piece) !== turn) continue;
        for (let to = 0; to < total; to++) {
            if (to !== from && sizeOf(topOf(state, to)) < sizeOf(piece)) list.push({ type: 'move', from, to });
        }
    }
    return list;
}

export function commandError(state, command) {
    const same = legalCommands(state).some(c => c.type === command.type && COMMAND_FIELDS[c.type].every(k => c[k] === command[k]));
    if (same) return null;
    return command.type === 'move' ? 'そこへは動かせません（自分のいちばん上の駒を、空きか小さい駒の上へ）' : 'そこには置けません';
}

export function applyTo(state, command) {
    const { turn } = state;
    const next = { ...state, cells: state.cells.map(c => c.slice()), hand: [state.hand[0].slice(), state.hand[1].slice()] };
    if (command.type === 'place') {
        const hand = next.hand[turn - 1];
        if (state.n === 3) hand[command.size - 1]--;
        else hand[hand.indexOf(command.size)]--;
        next.cells[command.pt].push(turn * 10 + command.size);
    } else {
        next.cells[command.to].push(next.cells[command.from].pop());
    }
    // 相手の列を先に見る
    if (winningLine(next, 3 - turn)) {
        next.winner = 3 - turn;
        next.reason = 'reveal';
    } else if (winningLine(next, turn)) {
        next.winner = turn;
        next.reason = 'line';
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
export const positionKey = (state) => `${state.cells.map(c => c.join('.')).join('/')}|${state.hand.join(';')}|${state.turn}`;
export const viewOf = (state) => structuredClone(state);

export function describe(state, command) {
    const { n } = state;
    if (command.type === 'place') return `${sizeName(n, command.size)}を${ptName(n, command.pt)}に置く`;
    return `${sizeName(n, sizeOf(topOf(state, command.from)))}を${ptName(n, command.from)}→${ptName(n, command.to)}`;
}

// color から見た局面の点
export function evaluate(state, color) {
    const { n } = state;
    const tops = state.cells.map(c => c[c.length - 1] ?? 0);
    const weight = n === 4 ? [0, 2, 12, 60, 0] : [0, 3, 30, 0];
    let score = 0;
    for (const line of LINES[n]) {
        let mine = 0;
        let theirs = 0;
        let big = 0;
        for (const pt of line) {
            const piece = tops[pt];
            if (!piece) continue;
            if (colorOfPiece(piece) === color) {
                mine++;
                big += sizeOf(piece);
            } else {
                theirs++;
                big -= sizeOf(piece);
            }
        }
        if (mine && !theirs) score += weight[mine] + big;
        else if (theirs && !mine) score -= weight[theirs] - big;
    }
    tops.forEach(piece => { if (piece) score += (colorOfPiece(piece) === color ? 3 : -3) * sizeOf(piece); });
    // 大きい駒を手元に残すほどよい
    const reserve = (c) => handSizes(state, c).reduce((s, v) => s + v, 0);
    return score + 2 * (reserve(color) - reserve(3 - color));
}
