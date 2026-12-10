/**
 * 遊び方の図：画面と同じ宝石の絵（render.js）と、ゲームのルール（game.js）で、場面ごとの小さな盤を作る（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：swap / chain / line / bomb / rainbow / ice
 * 消える所・できる宝石・氷が割れる所は、手で書かず、planClear・swapPlan（game.js）に盤を通して求める。
 * 点・手数・秒数・面の数も game.js の定数から引く
 */

import {
    POINTS_PER_GEM, SCORE_MOVES, STAGE_COUNT, TIME_LIMIT_MS,
    boardFromRows, cloneBoard, collapse, planClear, swapPlan
} from './game.js';
import { gemSvg } from './render.js';

export const SCENE_NAMES = ['swap', 'chain', 'line', 'bomb', 'rainbow', 'ice'];

export const HELP_NUMBERS = {
    gem: POINTS_PER_GEM,
    moves: SCORE_MOVES,
    seconds: TIME_LIMIT_MS / 1000,
    stages: STAGE_COUNT
};

const key = ([x, y]) => `${x},${y}`;

/**
 * 小さな盤の HTML。mark：強調する所（[x, y] の並び）・ice：氷のある所・gone：消えた（点線の枠だけ出す）所
 */
function mini(board, { mark = [], ice = [], gone = [], label = '' } = {}) {
    const rows = board.length;
    const cols = board[0].length;
    const marked = new Set(mark.map(key));
    const iced = new Set(ice.map(key));
    const goneSet = new Set(gone.map(key));
    const cells = [];
    for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
            const g = board[y][x];
            const k = key([x, y]);
            const cls = ['pic-cell', marked.has(k) ? 'hl' : '', iced.has(k) ? 'ice' : '', goneSet.has(k) ? 'gone' : ''].filter(Boolean).join(' ');
            cells.push(`<div class="${cls}">${g && !goneSet.has(k) ? gemSvg(g.c, g.s) : ''}</div>`);
        }
    }
    return `<div class="pic-panel"><div class="pic-board" style="--cols:${cols};--rows:${rows}" role="img" aria-label="${label}">${cells.join('')}</div></div>`;
}

const ARROW = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (parts, caption) => `<div class="pic">${parts.join(ARROW)}<p class="pic-cap">${caption}</p></div>`;

// 入れ替えた盤と、その最初の消去の計画
export function trySwap(board, [x1, y1], [x2, y2]) {
    const plan = swapPlan(board, x1, y1, x2, y2);
    const after = cloneBoard(board);
    const a = after[y1][x1];
    after[y1][x1] = after[y2][x2];
    after[y2][x2] = a;
    const planned = planClear(after, {
        forced: plan ? plan.forced : [],
        plain: plan ? plan.plain : [],
        wholeColor: plan ? plan.wholeColor : null,
        prefer: [[x1, y1], [x2, y2]]
    });
    return { plan, after, planned };
}

// 消す・特別な宝石を作る、を済ませた盤（空きは null）
export function applyPlan(board, planned) {
    const out = cloneBoard(board);
    planned.cleared.forEach(([x, y]) => { out[y][x] = null; });
    planned.spawns.forEach(sp => { out[sp.y][sp.x] = { c: sp.c, s: sp.s }; });
    return out;
}

// 場面の盤（文字の行。boardFromRows と同じ書き方。swap は入れ替える 2 つ）
export const BOARDS = {
    swap: { rows: ['12312', '00203', '31121'], swap: [[2, 1], [3, 1]] },
    chain: { rows: ['23232', '31123', '10030'], swap: [[3, 2], [4, 2]] },
    line: { rows: ['323232', '001023', '120312'], swap: [[2, 1], [2, 2]] },
    bomb: { rows: ['31031', '13013', '00202', '23131'], swap: [[2, 2], [3, 2]] },
    rainbow: { rows: ['23232', '00100', '32032'], swap: [[2, 1], [2, 2]] },
    rainbow2: { rows: ['12321', '3*123', '21312'], swap: [[1, 1], [2, 1]] },
    ice: { rows: ['31213', '23023', '10201'], swap: [[2, 1], [2, 2]], ice: [[1, 2], [2, 2], [3, 2], [2, 1]] }
};

// 小さな盤を、8×8 の左上に置いた盤にする（ルールの関数は 8×8 を前提にするため。ほかは空き）
function embed(small) {
    const board = boardFromRows([]);
    small.forEach((row, y) => row.forEach((g, x) => { board[y][x] = g; }));
    return board;
}

// 8×8 の盤から、場面の大きさ（行・列）だけ切り出す
const fit = (board, rows, cols) => board.slice(0, rows).map(row => row.slice(0, cols));
const dims = (def) => ({ rows: def.rows.length, cols: def.rows[0].replace(/[rcb]/g, '').length });

function scene(name) {
    const def = BOARDS[name];
    const { rows, cols } = dims(def);
    const start = fit(boardFromRows(def.rows), rows, cols);
    const swapped = trySwap(boardFromRows(def.rows), def.swap[0], def.swap[1]);
    const after = fit(swapped.after, rows, cols);
    return { def, rows, cols, start, after, planned: swapped.planned, plan: swapped.plan, full: swapped.after };
}

export const SCENES = {
    // 入れ替えて 3 つそろえる
    swap() {
        const s = scene('swap');
        const n = s.planned.cleared.length;
        return pic([
            mini(s.start, { mark: s.def.swap, label: '入れ替える前' }),
            mini(s.after, { mark: s.planned.cleared, label: '入れ替えたあと。そろった宝石が光っている' })
        ], `光っている 2 つを<b>入れ替える</b>と、横に ${n} つそろって消えます（<b>${n * POINTS_PER_GEM} 点</b>）。`);
    },
    // 連鎖
    chain() {
        const s = scene('chain');
        const first = s.planned;
        const dropped = collapse(fit(applyPlan(s.full, first), s.rows, s.cols));
        const second = planClear(embed(dropped));
        const p1 = first.cleared.length * POINTS_PER_GEM;
        const p2 = second.cleared.length * POINTS_PER_GEM * 2;
        return pic([
            mini(s.start, { mark: s.def.swap, label: '入れ替える前' }),
            mini(s.after, { mark: first.cleared, label: '1 つめの並びが消える' }),
            mini(dropped, { mark: second.cleared, label: '上の宝石が落ちて、また並ぶ' })
        ], `${first.cleared.length} つ消える（${p1} 点）と、上の宝石が落ちて、また ${second.cleared.length} つそろいます。<b>2 連鎖</b>めは 2 倍で <b>${p2} 点</b>。`);
    },
    // 4 つ：ラインボム
    line() {
        const s = scene('line');
        const result = applyPlan(s.full, s.planned);
        const sp = s.planned.spawns[0];
        return pic([
            mini(s.start, { mark: s.def.swap, label: '入れ替える前' }),
            mini(s.after, { mark: s.planned.cleared.concat([[sp.x, sp.y]]), label: '横に 4 つそろう' }),
            mini(fit(result, s.rows, s.cols), { mark: [[sp.x, sp.y]], gone: s.planned.cleared, label: 'ラインボムができる' })
        ], `横に <b>4 つ</b>そろえると、縦向きの<b>ラインボム</b>ができます。消えるとき、<b>1 列</b>をまとめて消します（盤が 8 行なら、8 個）。`);
    },
    // L 字・T 字：爆弾
    bomb() {
        const s = scene('bomb');
        const result = applyPlan(s.full, s.planned);
        const sp = s.planned.spawns[0];
        return pic([
            mini(s.start, { mark: s.def.swap, label: '入れ替える前' }),
            mini(s.after, { mark: s.planned.cleared.concat([[sp.x, sp.y]]), label: 'L 字にそろう' }),
            mini(fit(result, s.rows, s.cols), { mark: [[sp.x, sp.y]], gone: s.planned.cleared, label: '爆弾ができる' })
        ], `<b>L 字か T 字</b>にそろえると<b>爆弾</b>ができます。消えるとき、<b>まわりの 3 × 3</b> を消します。`);
    },
    // 5 つ：レインボー、使うと同じ色を全部消す
    rainbow() {
        const s = scene('rainbow');
        const result = applyPlan(s.full, s.planned);
        const sp = s.planned.spawns[0];
        const d = BOARDS.rainbow2;
        const rows = d.rows.length;
        const cols = d.rows[0].replace(/[rcb]/g, '').length;
        const base = boardFromRows(d.rows);
        const used = trySwap(base, d.swap[0], d.swap[1]);
        const all = used.planned.cleared;
        return pic([
            mini(s.start, { mark: s.def.swap, label: '入れ替える前' }),
            mini(s.after, { mark: s.planned.cleared.concat([[sp.x, sp.y]]), label: '横に 5 つそろう' }),
            mini(fit(result, s.rows, s.cols), { mark: [[sp.x, sp.y]], gone: s.planned.cleared, label: 'レインボーができる' })
        ], `<b>5 つ</b>そろえると、<b>レインボー</b>ができます。`)
            + pic([
                mini(fit(base, rows, cols), { mark: d.swap, label: 'レインボーと隣の宝石を入れ替える' }),
                mini(fit(used.after, rows, cols), { mark: all, label: '同じ色の宝石が全部光る' })
            ], `レインボーを隣の宝石と入れ替えると、その<b>色の宝石を盤から全部</b>消します（ここでは ${all.length - 1} 個）。`);
    },
    // 氷
    ice() {
        const s = scene('ice');
        const iceCells = s.def.ice;
        const cleared = new Set(s.planned.cleared.concat(s.planned.protected).map(key));
        const left = iceCells.filter(cell => !cleared.has(key(cell)));
        const broken = iceCells.length - left.length;
        return pic([
            mini(s.start, { ice: iceCells, mark: s.def.swap, label: '氷の上で入れ替える前' }),
            mini(s.after, { ice: iceCells, mark: s.planned.cleared, label: 'そろった宝石の下の氷が割れる' }),
            mini(fit(applyPlan(s.full, s.planned), s.rows, s.cols), { ice: left, label: '氷が割れた' })
        ], `氷の上の宝石が消えると、その氷が<b>割れます</b>（ここでは ${broken} 枚）。氷を全部割るのがミッションの目標になる面があります。`);
    }
};

export const sceneHtml = (name) => SCENES[name]();

// [data-pic] に場面を入れ、[data-num] に数字を入れる
export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(el => {
        const name = el.dataset.pic;
        if (SCENES[name]) el.innerHTML = sceneHtml(name);
    });
    root.querySelectorAll('[data-num]').forEach(el => {
        const value = HELP_NUMBERS[el.dataset.num];
        if (value !== undefined) el.textContent = String(value);
    });
}
