/**
 * アイソレーションの決まり（DOM に依存しない）
 *
 * 床を敷き詰めた盤（6×8。短い盤は5×6）に、駒が1つずつ。色 1（白）が先手
 *
 * - 手番：自分の駒を、となり（たて・よこ・ななめ）の空いた床へ1歩動かし、続けて、駒のない床を1マス落とす
 * - 落とす床は、盤のどこでもよい（今いた床も落とせる）
 * - 相手の駒の周りに歩ける床がなくなったら勝ち。自分が動けなくなっていても、相手の番が先に来なければ関係ない
 * - 手番のはじめに動けなければ負け
 */

export const VARIANT = { key: 'variant', label: '盤の大きさ', default: 'normal', options: [['normal', '6×8'], ['short', '5×6']] };
export const normalizeVariant = (v) => (v === 'short' ? 'short' : 'normal');
export const COLOR_NAME = { 1: '白', 2: '黒' };
export const MAX_TURNS = 0; // 床が減るので必ず終わる
export const COMMAND_FIELDS = { move: ['to'], drop: ['pt'] };
export const REASON_TEXT = { trapped: '駒が動けなくなりました', timeout: '時間切れです' };
export const REASON_LOG = REASON_TEXT;
export const LEVELS = {
    easy: { depth: 1, noise: 0 },
    normal: { depth: 2, noise: 14, slip: 0.3 },
    strong: { depth: 2, maxDepth: 6, nodeLimit: 9000, noise: 0.5 }
};

// ---- 盤の形 ----

export const around = (state, pt) => {
    const { w, h } = state;
    const x = pt % w;
    const y = Math.floor(pt / w);
    const list = [];
    for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
            if ((dx || dy) && x + dx >= 0 && x + dx < w && y + dy >= 0 && y + dy < h) list.push((y + dy) * w + x + dx);
        }
    }
    return list;
};
export const ptName = (state, pt) => `${'abcdef'[pt % state.w]}${state.h - Math.floor(pt / state.w)}`;

// ---- 局面 ----

export const createState = (variant = 'normal') => {
    const [w, h] = normalizeVariant(variant) === 'short' ? [5, 6] : [6, 8];
    // 2つの駒は、盤の中心を挟んで点対称
    const first = (h - 1) * w + Math.floor((w - 1) / 2);
    return { w, h, cells: Array(w * h).fill(1), pawns: [first, w * h - 1 - first], turn: 1, mover: 1, phase: 'move', winner: 0, reason: null };
};

export const stepOf = (state) => state.phase;

export const openCell = (state, pt) => state.cells[pt] === 1 && pt !== state.pawns[0] && pt !== state.pawns[1];
export const stepsOf = (state, color) => around(state, state.pawns[color - 1]).filter(pt => openCell(state, pt));

export function legalCommands(state) {
    if (state.winner) return [];
    if (state.phase === 'move') return stepsOf(state, state.turn).map(to => ({ type: 'move', to }));
    return state.cells.map((_, pt) => pt).filter(pt => openCell(state, pt)).map(pt => ({ type: 'drop', pt }));
}

// CPU の読みで調べる手：落とす床は、どちらかの駒から2マス以内に絞る
export function searchCommands(state) {
    const list = legalCommands(state);
    if (state.phase === 'move') return list;
    const near = new Set();
    state.pawns.forEach((pawn, i) => around(state, pawn).forEach((pt) => {
        near.add(pt);
        if (i !== state.turn - 1) around(state, pt).forEach(p => near.add(p));
    }));
    const picked = list.filter(c => near.has(c.pt));
    return picked.length ? picked : list;
}

export function commandError(state, command) {
    const same = legalCommands(state).some(c => c.type === command.type && COMMAND_FIELDS[c.type].every(k => c[k] === command[k]));
    if (same) return null;
    return command.type === 'move' ? 'そこへは動けません' : 'その床は落とせません';
}

export function applyTo(state, command) {
    const next = { ...state, cells: state.cells.slice(), pawns: state.pawns.slice() };
    const { turn } = state;
    if (command.type === 'move') {
        next.pawns[turn - 1] = command.to;
        next.phase = 'drop';
        return next;
    }
    next.cells[command.pt] = 0;
    next.phase = 'move';
    if (!stepsOf(next, 3 - turn).length) {
        next.winner = turn;
        next.reason = 'trapped';
    } else {
        next.turn = 3 - turn;
        next.mover = next.turn;
    }
    return next;
}

export const positionKey = () => null; // 床が減るので、同じ局面は繰り返さない
export const viewOf = (state) => structuredClone(state);

export function describe(state, command) {
    return command.type === 'move' ? `${ptName(state, command.to)}へ動く` : `${ptName(state, command.pt)}の床を落とす`;
}

// 駒から歩いて行ける床の数
function reach(state, color) {
    const seen = new Set();
    const queue = [state.pawns[color - 1]];
    while (queue.length) {
        for (const pt of around(state, queue.pop())) {
            if (!seen.has(pt) && openCell(state, pt)) {
                seen.add(pt);
                queue.push(pt);
            }
        }
    }
    return seen.size;
}

export function evaluate(state, color) {
    const foe = 3 - color;
    return 12 * (stepsOf(state, color).length - stepsOf(state, foe).length) + 3 * (reach(state, color) - reach(state, foe));
}
