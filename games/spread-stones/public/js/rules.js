/**
 * 染めひろげの決まり（DOM に依存しない）
 * 7×7 の盤。石を隣へ写す（増える）か、2マス先へ跳ばし、着いた先のまわり8マスの相手の石を自分の色にする
 * 状態は { board（盤の形）, cells（-1 穴・0 空き・1 先手・2 後手）, turn（1・2）, plies, over, winner, reason }
 */

export const SIZE = 7;
export const COUNT = SIZE * SIZE;
export const MAX_PLIES = 200;
export const HOLES = {
    plain: [],
    four: ['c3', 'e3', 'c5', 'e5'],
    cross: ['d2', 'd3', 'b4', 'c4', 'e4', 'f4', 'd5', 'd6']
};
export const BOARD_CHOICES = Object.keys(HOLES);
export const COLOR_NAMES = { 1: '白', 2: '橙' };
export const REASON_TEXT = { full: '盤が埋まりました', wiped: '石がなくなりました', stuck: 'どちらも動かせなくなりました', limit: '手数の上限になりました' };
export const COMMAND_FIELDS = { move: ['from', 'to'] };

export const colOf = (i) => i % SIZE;
export const rowOf = (i) => Math.floor(i / SIZE);
export const cellName = (i) => `${'abcdefg'[colOf(i)]}${SIZE - rowOf(i)}`;
export const distance = (a, b) => Math.max(Math.abs(colOf(a) - colOf(b)), Math.abs(rowOf(a) - rowOf(b)));

// 隣（距離1）と、2マス先（距離2）のマス
export const NEAR = [];
export const FAR = [];
for (let a = 0; a < COUNT; a++) {
    NEAR.push([]);
    FAR.push([]);
    for (let b = 0; b < COUNT; b++) {
        const d = distance(a, b);
        if (d === 1) NEAR[a].push(b);
        else if (d === 2) FAR[a].push(b);
    }
}

export function createState(board = 'plain') {
    const key = HOLES[board] ? board : 'plain';
    const cells = Array(COUNT).fill(0);
    for (let i = 0; i < COUNT; i++) if (HOLES[key].includes(cellName(i))) cells[i] = -1;
    cells[0] = 1;
    cells[COUNT - 1] = 1;
    cells[SIZE - 1] = 2;
    cells[COUNT - SIZE] = 2;
    return { board: key, cells, turn: 1, plies: 0, over: false, winner: 0, reason: null };
}

export function canMove(cells, color) {
    for (let i = 0; i < COUNT; i++) {
        if (cells[i] !== color) continue;
        for (const to of NEAR[i]) if (cells[to] === 0) return true;
        for (const to of FAR[i]) if (cells[to] === 0) return true;
    }
    return false;
}

export function legalCommands(state) {
    if (state.over) return [];
    const list = [];
    for (let from = 0; from < COUNT; from++) {
        if (state.cells[from] !== state.turn) continue;
        for (const to of NEAR[from]) if (state.cells[to] === 0) list.push({ type: 'move', from, to });
        for (const to of FAR[from]) if (state.cells[to] === 0) list.push({ type: 'move', from, to });
    }
    return list;
}

export function commandError(state, { from, to }) {
    if (!Number.isInteger(from) || state.cells[from] !== state.turn) return '自分の石を選びます';
    if (!Number.isInteger(to) || state.cells[to] !== 0) return 'そこは空いていません';
    return distance(from, to) <= 2 ? null : '2マス先までしか動けません';
}

export const countOf = (cells, color) => cells.reduce((n, c) => n + (c === color ? 1 : 0), 0);

// 手を打った後の状態と、染めた石の場所。手は合法であること
export function step(before, command) {
    const state = { ...before, cells: before.cells.slice() };
    const { cells } = state;
    const me = state.turn;
    const { from, to } = command;
    if (distance(from, to) === 2) cells[from] = 0;
    cells[to] = me;
    const taken = [];
    for (const n of NEAR[to]) {
        if (cells[n] === 3 - me) {
            cells[n] = me;
            taken.push(n);
        }
    }
    state.plies++;
    const mine = countOf(cells, me);
    const theirs = countOf(cells, 3 - me);
    let reason = null;
    if (!theirs) reason = 'wiped';
    else if (!cells.includes(0)) reason = 'full';
    else if (state.plies >= MAX_PLIES) reason = 'limit';
    // 相手が動かせなければ、もう一度自分の番
    else if (canMove(cells, 3 - me)) state.turn = 3 - me;
    else if (!canMove(cells, me)) reason = 'stuck';
    if (reason) Object.assign(state, { over: true, reason, winner: mine === theirs ? 0 : mine > theirs ? me : 3 - me });
    return { state, taken };
}

export function describe(before, { from, to }, taken) {
    const verb = distance(from, to) === 1 ? '増えた' : '跳んだ';
    const got = taken.length ? `（${taken.length}個を染めた）` : '';
    return `${cellName(from)}から${cellName(to)}へ${verb}${got}`;
}
