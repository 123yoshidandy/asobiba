/**
 * 玉積みピラミッドの決まり（DOM に依存しない）
 *
 * 盤は4段のピラミッド（下から4×4・3×3・2×2・1）。置き場は30で、各自15個の玉を持つ。色 1（白）が先手
 *
 * - 手番：持ち玉を1個置くか、盤の自分の自由な玉（上に何も載っていない玉）をより高い段へ積み直す
 * - 上の段に置けるのは、下の4つがそろった四角の上だけ
 * - 置いた玉で自分の色だけの四角ができたら、自分の自由な玉を1個か2個、手もとに戻す（1個は必ず戻す）
 *   「列でも戻せる」では、いちばん下の4つ並びと、2段目の3つ並びでも戻せる
 * - 頂上に置いた人の勝ち。持ち玉を使い切って打つ手がなくなったら負け
 * - 同じ局面が3回出るか、手番が200回になったら引き分け
 */

export const VARIANT = { key: 'variant', label: '戻せる形', default: 'square', options: [['square', '四角'], ['line', '四角と列']] };
export const normalizeVariant = (v) => (v === 'line' ? 'line' : 'square');
export const COLOR_NAME = { 1: '白', 2: '黒' };
export const MAX_TURNS = 200;
export const COMMAND_FIELDS = { place: ['pt'], raise: ['from', 'to'], take: ['pt'], done: [] };
export const BALLS = 15;
export const REASON_TEXT = { apex: '頂上に玉が置かれました', empty: '持ち玉を使い切り、打つ手がなくなりました', timeout: '時間切れです' };
export const REASON_LOG = REASON_TEXT;
export const LEVELS = {
    easy: { depth: 1, noise: 0 },
    normal: { depth: 1, noise: 30, slip: 0.3 },
    strong: { depth: 2, maxDepth: 6, nodeLimit: 8000, noise: 1 }
};

// ---- 盤の形 ----

export const SIZES = [4, 3, 2, 1];
export const SPOTS = [];
SIZES.forEach((size, level) => {
    for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) SPOTS.push({ level, r, c });
});
export const POINTS = SPOTS.length;
export const APEX = POINTS - 1;
export const indexOf = (level, r, c) => SPOTS.findIndex(s => s.level === level && s.r === r && s.c === c);
// 上の段の置き場を支える4つ
export const BELOW = SPOTS.map(({ level, r, c }) => (level === 0 ? [] : [[0, 0], [0, 1], [1, 0], [1, 1]].map(([dr, dc]) => indexOf(level - 1, r + dr, c + dc))));
export const ABOVE = SPOTS.map((_, pt) => SPOTS.map((__, i) => i).filter(i => BELOW[i].includes(pt)));
export const SQUARES = BELOW.filter(b => b.length);
export const LINES = (() => {
    const list = [];
    for (const level of [0, 1]) {
        const size = SIZES[level];
        for (let i = 0; i < size; i++) {
            list.push(Array.from({ length: size }, (_, j) => indexOf(level, i, j)));
            list.push(Array.from({ length: size }, (_, j) => indexOf(level, j, i)));
        }
    }
    return list;
})();

export const ptName = (pt) => {
    const { level, r, c } = SPOTS[pt];
    return `${level + 1}段${'abcd'[c]}${r + 1}`;
};

// ---- 局面 ----

export const createState = (variant = 'square') => ({
    lines: normalizeVariant(variant) === 'line', pts: Array(POINTS).fill(0), reserve: [BALLS, BALLS], turn: 1, mover: 1,
    phase: 'move', taken: 0, plies: 0, winner: 0, reason: null
});

export const stepOf = (state) => state.phase;

export const playable = (state, pt) => !state.pts[pt] && BELOW[pt].every(b => state.pts[b]);
export const isFree = (state, pt) => state.pts[pt] > 0 && ABOVE[pt].every(a => !state.pts[a]);
const freeOf = (state, color) => state.pts.reduce((list, v, pt) => (v === color && isFree(state, pt) ? (list.push(pt), list) : list), []);

function moveCommands(state) {
    const list = [];
    const open = SPOTS.map((_, pt) => pt).filter(pt => playable(state, pt));
    if (state.reserve[state.turn - 1] > 0) open.forEach(pt => list.push({ type: 'place', pt }));
    for (const from of freeOf(state, state.turn)) {
        for (const to of open) {
            if (SPOTS[to].level > SPOTS[from].level && !BELOW[to].includes(from)) list.push({ type: 'raise', from, to });
        }
    }
    return list;
}

export function legalCommands(state) {
    if (state.winner) return [];
    if (state.phase === 'move') return moveCommands(state);
    const list = freeOf(state, state.turn).map(pt => ({ type: 'take', pt }));
    if (state.taken > 0) list.push({ type: 'done' });
    return list;
}

export function commandError(state, command) {
    const same = legalCommands(state).some(c => c.type === command.type && COMMAND_FIELDS[c.type].every(k => c[k] === command[k]));
    if (same) return null;
    if (command.type === 'take') return 'その玉は戻せません';
    if (command.type === 'raise') return 'その玉は、そこへは積めません';
    return 'そこには置けません';
}

export const completes = (state, pt) => {
    const color = state.pts[pt];
    return (state.lines ? [...SQUARES, ...LINES] : SQUARES).some(group => group.includes(pt) && group.every(i => state.pts[i] === color));
};

function nextTurn(state) {
    const mover = state.turn;
    state.phase = 'move';
    state.taken = 0;
    state.turn = 3 - mover;
    state.mover = state.turn;
    if (!moveCommands(state).length) {
        state.winner = mover;
        state.reason = 'empty';
    }
}

export function applyTo(state, command) {
    const next = { ...state, pts: state.pts.slice(), reserve: state.reserve.slice(), plies: state.plies + 1 };
    const { turn } = state;
    if (command.type === 'take') {
        next.pts[command.pt] = 0;
        next.reserve[turn - 1]++;
        next.taken++;
        if (next.taken >= 2 || !freeOf(next, turn).length) nextTurn(next);
        return next;
    }
    if (command.type === 'done') {
        nextTurn(next);
        return next;
    }
    const to = command.type === 'place' ? command.pt : command.to;
    if (command.type === 'place') next.reserve[turn - 1]--;
    else next.pts[command.from] = 0;
    next.pts[to] = turn;
    if (to === APEX) {
        next.winner = turn;
        next.reason = 'apex';
    } else if (completes(next, to)) {
        next.phase = 'take';
    } else nextTurn(next);
    return next;
}

export const positionKey = (state) => (state.phase === 'move' ? `${state.turn}:${state.pts.join('')}` : null);
export const viewOf = (state) => structuredClone(state);

export function describe(state, command) {
    if (command.type === 'place') return `${ptName(command.pt)}に置く`;
    if (command.type === 'raise') return `${ptName(command.from)}の玉を${ptName(command.to)}へ積む`;
    if (command.type === 'take') return `${ptName(command.pt)}の玉を戻す`;
    return '戻すのを終える';
}

const WEIGHT = [0, 1, 4, 14, 20];

export function evaluate(state, color) {
    const foe = 3 - color;
    let score = 100 * (state.reserve[color - 1] - state.reserve[foe - 1]);
    for (const group of state.lines ? [...SQUARES, ...LINES] : SQUARES) {
        if (group.some(pt => !state.pts[pt] && BELOW[pt].some(b => !state.pts[b])) && group.every(pt => !state.pts[pt])) continue;
        let a = 0;
        let b = 0;
        for (const pt of group) {
            if (state.pts[pt] === color) a++;
            else if (state.pts[pt] === foe) b++;
        }
        // 手番の側は、あと1つの形をすぐに作れる
        if (!b) score += WEIGHT[a] * (a === 3 && state.turn === color ? 4 : 1);
        else if (!a) score -= WEIGHT[b] * (b === 3 && state.turn === foe ? 4 : 1);
    }
    if (state.phase === 'take') score += state.turn === color ? 150 : -150;
    return score;
}
