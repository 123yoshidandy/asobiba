/**
 * ヘビとはしごの盤（2つ）。DOM に依存しない（ゲームの進行・CPU・画面・テストがここを読む）
 *
 * マスは 1〜goal。0 は「ふりだし」（盤の外）。1 のマスから、下の左から右へ、次の段は右から左へ、と折り返して上へ登る。ゴール（goal）は盤の左上
 * 盤のデータ
 *   ladders: { 下のマス: 上のマス }   はしご：止まると上へ上がる
 *   snakes:  { 頭のマス: しっぽのマス } ヘビ：止まると下へすべり落ちる
 * はしごの上・ヘビのしっぽは、別のはしご・ヘビの入り口にならない（上がった先・落ちた先の効果は起きない。validateBoard が確かめる）
 */

export const BOARD_IDS = ['classic', 'small'];
export const DEFAULT_BOARD = 'classic';

export const BOARDS = {
    classic: {
        id: 'classic',
        title: 'ふつうの盤',
        short: 'ふつう',
        blurb: '10×10の100マス。はしご10・ヘビ8',
        cols: 10,
        rows: 10,
        goal: 100,
        ladders: { 3: 22, 8: 30, 15: 34, 21: 42, 28: 56, 36: 44, 51: 67, 62: 81, 71: 91, 78: 88 },
        snakes: { 25: 5, 46: 13, 49: 11, 58: 38, 64: 60, 73: 53, 86: 23, 93: 68 }
    },
    small: {
        id: 'small',
        title: '小さい盤',
        short: '小さい',
        blurb: '8×8の64マス。はしご6・ヘビ7。短めに決まる',
        cols: 8,
        rows: 8,
        goal: 64,
        ladders: { 3: 19, 8: 26, 14: 33, 22: 41, 36: 49, 45: 58 },
        snakes: { 17: 4, 30: 12, 38: 21, 47: 27, 55: 37, 59: 44, 62: 50 }
    }
};

export const normalizeBoard = (id) => (Object.hasOwn(BOARDS, id) ? id : DEFAULT_BOARD);
export const boardOf = (id) => BOARDS[normalizeBoard(id)];
export const goalIndex = (board) => board.goal;

// ゴールの決まり
//   exact：ちょうどの目で着く（ゴールを越える目が出たら、その手番は動かない）
//   bounce：余った分は戻る（越えた分だけ、ゴールから戻る）
//   free：越えてもゴール（ちょうどでなくてよい）
export const GOAL_RULES = ['exact', 'bounce', 'free'];
export const DEFAULT_GOAL_RULE = 'exact';
export const GOAL_RULE_LABELS = { exact: 'ちょうど', bounce: '余った分は戻る', free: '越えてもゴール' };
export const GOAL_RULE_NOTES = {
    exact: 'ゴールにちょうど着く目だけ進める。越える目は動けない',
    bounce: 'ゴールを越えたら、越えた分だけゴールから戻る',
    free: 'ゴールに届けば、越えてもゴール'
};
export const normalizeGoalRule = (id) => (GOAL_RULES.includes(id) ? id : DEFAULT_GOAL_RULE);

// 目えらび券：はじめに持つ枚数（0 なら券のルールなし。券が3枚以上だと、はしごを狙うだけで勝負が決まってしまうので、2枚まで）。券を1枚使うと、サイコロを振らずに、出したい目（1〜6）を自分で決められる
export const TICKET_CHOICES = [0, 1, 2];
export const DEFAULT_TICKETS = 2;
export const normalizeTickets = (n) => (TICKET_CHOICES.includes(n) ? n : DEFAULT_TICKETS);

// マスの効果：null | { type: 'ladder' | 'snake', to }
export function effectAt(board, cell) {
    if (Object.hasOwn(board.ladders, cell)) return { type: 'ladder', to: board.ladders[cell] };
    if (Object.hasOwn(board.snakes, cell)) return { type: 'snake', to: board.snakes[cell] };
    return null;
}

// サイコロの目 value で pos から進むと、どこに着くか（効果の前）：{ to, path, kind }
//   kind：walk（歩いた）・goal（ゴール）・bounce（ゴールで折り返した）・blocked（動けない）
export function landing(board, pos, value, rule) {
    const goal = board.goal;
    const target = pos + value;
    const walk = (from, to) => Array.from({ length: to - from }, (_, i) => from + 1 + i);
    if (target < goal) return { to: target, path: walk(pos, target), kind: 'walk' };
    if (target === goal || rule === 'free') return { to: goal, path: walk(pos, goal), kind: 'goal' };
    if (rule === 'exact') return { to: pos, path: [], kind: 'blocked' };
    const back = goal - (target - goal);
    const path = walk(pos, goal);
    for (let i = goal - 1; i >= back; i--) path.push(i);
    return { to: back, path, kind: 'bounce' };
}

// 目 value で進んだときの結果をすべて：{ to（最後にいるマス）, landed（サイコロで止まったマス）, path, kind, jump }
//   jump：はしご・ヘビで動いたとき { kind: 'ladder' | 'snake', from, to }
export function previewMove(board, pos, value, rule) {
    const move = landing(board, pos, value, rule);
    const result = { to: move.to, path: move.path, kind: move.kind, landed: move.to, jump: null };
    if (move.kind === 'blocked' || move.kind === 'goal') return result;
    const fx = effectAt(board, move.to);
    if (fx) {
        result.jump = { kind: fx.type, from: move.to, to: fx.to };
        result.to = fx.to;
    }
    return result;
}

// 盤の上のマスの位置（列・行。行は上から数える）。0（ふりだし）は盤の外：一番下の、盤の下の帯
export function gridPos(board, cell) {
    const { cols, rows } = board;
    if (cell <= 0) return { col: 0, row: rows, start: true };
    const idx = cell - 1;
    const r = Math.floor(idx / cols);
    const c = idx % cols;
    return { col: r % 2 === 0 ? c : cols - 1 - c, row: rows - 1 - r, start: false };
}

// 盤の整合性（テストと確かめ用）。問題の一覧を返す（空ならよい）
export function validateBoard(board) {
    const problems = [];
    const { goal, cols, rows } = board;
    if (cols * rows !== goal) problems.push('マスの数が縦×横と合わない');
    const entrances = new Set();
    const exits = new Set();
    const add = (from, to, label) => {
        if (!Number.isInteger(from) || !Number.isInteger(to)) problems.push(`${label}：数が正しくない`);
        if (from < 2 || from >= goal) problems.push(`${label} ${from}：入り口の場所が正しくない（2〜${goal - 1}）`);
        if (to < 1 || to > goal) problems.push(`${label} ${from}→${to}：行き先が盤の外`);
        if (entrances.has(from)) problems.push(`${label} ${from}：ほかの入り口と重なる`);
        entrances.add(from);
        exits.add(to);
    };
    for (const [from, to] of Object.entries(board.ladders)) {
        add(Number(from), to, 'はしご');
        if (!(to > Number(from))) problems.push(`はしご ${from}→${to}：上がらない`);
        if (to === goal) problems.push(`はしご ${from}→${to}：ゴールに直接つながる`);
    }
    for (const [from, to] of Object.entries(board.snakes)) {
        add(Number(from), to, 'ヘビ');
        if (!(to < Number(from))) problems.push(`ヘビ ${from}→${to}：下がらない`);
    }
    for (const out of exits) if (entrances.has(out)) problems.push(`${out}：行き先がほかの入り口になっている（効果が続いてしまう）`);
    return problems;
}
