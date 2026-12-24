/**
 * ルドー（パーチージ系の双六）のルール（DOM にも乱数にも依存しない）
 *
 * 盤：十字の道。外周の道は 52 マスで、時計まわりに 0〜51 の番号を付ける。色 k（0 赤・1 青・2 黄・3 緑）の出口は 13×k 番
 * 駒の進み具合を progress（p）で持つ：
 *   -1：陣地（まだ盤に出ていない）　0〜50：外周（色の出口から数えて p 番目。外周の番号は (13×k + p) % 52）
 *   51〜55：ゴール前の自分の色の道（ほかの色は入れない・取られない）　56：ゴール
 * 外周の安全なマス：4つの出口と、そこから 8 つ先の星（どの色の駒も取られず、同居できる）
 */

export const RING = 52;
export const PIECES = 4;
export const START_STEP = 13;
export const HOME_START = 51;
export const GOAL = 56;
export const YARD = -1;
export const COLOR_NAMES = ['赤', '青', '黄', '緑'];
// 駒の模様（色だけに頼らない）：赤＝丸・青＝三角・黄＝四角・緑＝十字
export const COLOR_MARKS = ['丸', '三角', '四角', '十字'];

// 人数ごとの席の色（2人のときは向かい合う）
export const SEAT_COLORS = { 2: [0, 2], 3: [0, 1, 2], 4: [0, 1, 2, 3] };

export const isSafeRing = (ring) => ring % START_STEP === 0 || ring % START_STEP === 8;
export const ringOf = (color, p) => (START_STEP * color + p) % RING;
export const onRing = (p) => p >= 0 && p <= 50;

export const nextSeat = (state, seat) => (seat + 1) % state.n;
export const other = (state, seat) => nextSeat(state, seat);

export function createState({ n, first }) {
    return {
        n,
        colors: SEAT_COLORS[n].slice(),
        pieces: Array.from({ length: n }, () => Array(PIECES).fill(YARD)),
        first,
        current: first,
        phase: 'roll',      // roll（サイコロを振る）か move（駒を選ぶ）
        dice: null,         // 最後に出た目
        sixes: 0,           // この手番で、続けて出た 6 の数
        tries: 0,           // 盤に駒がないときの、ここまでの振り直しの回数
        result: null        // { winner }
    };
}

export const goalCount = (state, seat) => state.pieces[seat].filter(p => p === GOAL).length;
export const onBoardCount = (state, seat) => state.pieces[seat].filter(p => p >= 0 && p < GOAL).length;

// 1つの駒を dice の目だけ進めたときの行き先（進めなければ null）
export function target(p, dice, options = {}) {
    if (p === YARD) return dice === 6 ? 0 : null;
    if (p >= GOAL) return null;
    const to = p + dice;
    if (to <= GOAL) return to;
    return options.looseGoal ? GOAL : null;
}

// 位置 p の駒が動かせない理由（動かせない駒を押したときの知らせ）
export function blockedReason(p, dice) {
    if (p === YARD) return '出すには6が必要です';
    if (p >= GOAL) return 'ゴールしています';
    if (p + dice > GOAL) return `ぴったりの目が必要です（あと${GOAL - p}）`;
    return 'その駒は動かせません';
}

// 駒 piece を動かしたときに、陣地へ戻される相手の駒 [{ seat, piece }]（行き先が安全なマスなら、取れない）
export function capturesAt(state, seat, to) {
    if (!onRing(to)) return [];
    const ring = ringOf(state.colors[seat], to);
    if (isSafeRing(ring)) return [];
    const list = [];
    for (let s = 0; s < state.n; s++) {
        if (s === seat) continue;
        state.pieces[s].forEach((p, piece) => {
            if (onRing(p) && ringOf(state.colors[s], p) === ring) list.push({ seat: s, piece });
        });
    }
    return list;
}

// seat が dice を出したときに動かせる駒の一覧 [{ piece, from, to, captures }]
export function legalMoves(state, seat, dice, options = {}) {
    const list = [];
    state.pieces[seat].forEach((from, piece) => {
        const to = target(from, dice, options);
        if (to === null) return;
        list.push({ piece, from, to, captures: capturesAt(state, seat, to) });
    });
    return list;
}

// 駒を動かす（合法かどうかは呼ぶ側で確かめる）。取られた駒の一覧を返す
export function applyMove(state, seat, piece, to) {
    const captures = capturesAt(state, seat, to);
    state.pieces[seat][piece] = to;
    captures.forEach(c => { state.pieces[c.seat][c.piece] = YARD; });
    return captures;
}

// 状態を変えずに、動かしたあとの駒の位置だけを返す（CPU の先読み用）
export function afterMove(state, seat, piece, to) {
    const pieces = state.pieces.map(row => row.slice());
    capturesAt(state, seat, to).forEach(c => { pieces[c.seat][c.piece] = YARD; });
    pieces[seat][piece] = to;
    return { ...state, pieces };
}

export function nextTurn(state) {
    state.current = nextSeat(state, state.current);
    state.phase = 'roll';
    state.dice = null;
    state.sixes = 0;
    state.tries = 0;
}

export const hasWon = (state, seat) => goalCount(state, seat) === PIECES;
