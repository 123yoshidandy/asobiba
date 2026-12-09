/**
 * 遊び方の図：画面と同じマス（art.js の staticCell）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：goal / number / safeStart / flag / deduce1 / deduce2 / chord / boom
 * 盤は、地雷の置き方（'M' の位置）と開けたマスから、ルール（game.js の countNumbers）で数字を数えて描く
 */

import { boardHtml } from './art.js';
import { countNumbers, neighborsOf } from './game.js';

const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const mark = (ok, text) => `<span class="pic-mark ${ok ? 'ok' : 'ng'}">${ok ? '○' : '✕'} ${text}</span>`;
const withNote = (body, text) => `<div class="pic-block">${body}${text ? `<span class="pic-note">${text}</span>` : ''}</div>`;

// 地雷の置き方：'M' が地雷、'.' がそれ以外
const layoutOf = (rows) => ({ rows: rows.length, cols: rows[0].length, mines: rows.flatMap(row => [...row].map(ch => (ch === 'M' ? 1 : 0))) });
const at = (layout, [y, x]) => y * layout.cols + x;

// 地雷でないマスすべて
const safeCells = (layout) => layout.mines.flatMap((m, i) => (m ? [] : [[Math.floor(i / layout.cols), i % layout.cols]]));

// from を開けたとき、つながって開くマス（0 のマスをたどる）
function floodFrom(layout, from) {
    const numbers = countNumbers(layout.cols, layout.rows, layout.mines);
    const nb = neighborsOf(layout.cols, layout.rows);
    const seen = new Set();
    const stack = [at(layout, from)];
    while (stack.length) {
        const i = stack.pop();
        if (seen.has(i) || layout.mines[i]) continue;
        seen.add(i);
        if (numbers[i] === 0) stack.push(...nb[i]);
    }
    return [...seen].map(i => [Math.floor(i / layout.cols), i % layout.cols]);
}

/**
 * 盤の文字を作る（art.js の boardHtml の形）
 * open：開いたマス・flags：旗のマス・reveal：開いていない地雷を見せる・boom：踏んだ地雷
 */
function boardRows(layout, { open = [], flags = [], reveal = false, boom = [] } = {}) {
    const numbers = countNumbers(layout.cols, layout.rows, layout.mines);
    const key = (cells) => new Set(cells.map(cell => at(layout, cell)));
    const [isOpen, isFlag, isBoom] = [key(open), key(flags), key(boom)];
    return Array.from({ length: layout.rows }, (_, y) => [...Array(layout.cols)].map((__, x) => {
        const i = y * layout.cols + x;
        if (isBoom.has(i)) return 'X';
        if (isOpen.has(i)) return numbers[i] ? String(numbers[i]) : '-';
        if (isFlag.has(i)) return 'F';
        if (reveal && layout.mines[i]) return 'M';
        return '#';
    }).join(''));
}

const mineCells = (layout) => layout.mines.flatMap((m, i) => (m ? [[Math.floor(i / layout.cols), i % layout.cols]] : []));

const GOAL = layoutOf(['...M', '....', '...M']);
const AROUND = layoutOf(['M.M', '...', '.M.']);
const START = layoutOf(['...M.', '....M', '.....', '.....', '.M...']);
const CORNER = layoutOf(['.M', '..']);
const TWO = layoutOf(['...', '..M', '.M.']);
const BOOM = layoutOf(['..M', '...']);

const SCENES = {
    // 目的：地雷でないマスをすべて開ける
    goal: () => pic(`${withNote(boardHtml(boardRows(GOAL)), '最初は全部閉じている')}${arrow}${withNote(boardHtml(boardRows(GOAL, { open: safeCells(GOAL), flags: mineCells(GOAL) })), '地雷以外を全部開ける')}${caption(['旗は、すべて立てなくてもよい', '残りの地雷の数は、上の帯に出る'])}`),

    // 数字：まわり8マスにある地雷の数
    number: () => pic(`${withNote(boardHtml(boardRows(AROUND, { open: [[1, 1]] }), { '1,1': 'on' }), 'この数字は…')}${arrow}${withNote(boardHtml(boardRows(AROUND, { open: [[1, 1]], reveal: true }), { '1,1': 'on' }), 'まわりに地雷が3つ')}${caption(['数字は、<b>まわり8マス</b>（斜めも）にある地雷の数', '数字のないマスは、まわりに地雷がなく、まとめて開く'])}`),

    // 最初の1手：開けたマスとそのまわりは地雷がない
    safeStart: () => pic(`${withNote(boardHtml(boardRows(START), { '2,2': 'on' }), '最初に開ける')}${arrow}${withNote(boardHtml(boardRows(START, { open: floodFrom(START, [2, 2]) })), 'まわりが開く')}${caption(['最初のマスと、そのまわりは<b>必ず安全</b>', '最初の1手で地雷を踏むことはない'])}`),

    // 旗：地雷だと思うマスに立てる
    flag: () => pic(`${withNote(boardHtml(['#']), '閉じたマス')}${arrow}${withNote(boardHtml(['F']), '旗（地雷の印）')}${arrow}${withNote(boardHtml(['Q']), 'はてな（設定で入れる）')}${caption(['旗を立てたマスは、まちがって開かない', '押すたびに、旗 → はてな → なし'])}`),

    // 推理1：閉じたマスが数字と同じ数なら、全部地雷
    deduce1: () => {
        const open = [[0, 0], [1, 0], [1, 1]];
        return pic(`${withNote(boardHtml(boardRows(CORNER, { open }), { '0,0': 'on', '0,1': 'ng' }), '')}${arrow}${withNote(boardHtml(boardRows(CORNER, { open, flags: mineCells(CORNER) }), { '0,0': 'on' }), '地雷だと決まる')}${caption(['左上の 1 のまわりで、閉じたマスは<b>1つだけ</b>', 'そのマスが地雷'])}`);
    },

    // 推理2：旗の数が数字と同じなら、ほかのマスは安全
    deduce2: () => {
        const base = { open: [[1, 1]], flags: mineCells(TWO) };
        const safe = Object.fromEntries(safeCells(TWO).filter(([y, x]) => !(y === 1 && x === 1)).map(([y, x]) => [`${y},${x}`, 'ok']));
        return pic(`${withNote(boardHtml(boardRows(TWO, base), { ...safe, '1,1': 'on' }), '緑のマスは安全')}${caption(['2 のまわりに旗が2つ。数字と旗の数が同じなら、<b>残りのマスは安全</b>'])}`);
    },

    // まわりを開く：数字のマスを押す
    chord: () => {
        const flags = mineCells(TWO);
        return pic(`${withNote(boardHtml(boardRows(TWO, { open: [[1, 1]], flags }), { '1,1': 'on' }), '数字を押す')}${arrow}${withNote(boardHtml(boardRows(TWO, { open: safeCells(TWO), flags })), 'まわりが一度に開く')}${caption(['旗の数が数字と<b>同じとき</b>、数字のマスを押すと、旗のないまわりのマスを一度に開く', mark(false, '旗がまちがっていると地雷を踏む')])}`);
    },

    // 地雷を踏む
    boom: () => pic(`${withNote(boardHtml(boardRows(BOOM, { open: safeCells(BOOM), boom: mineCells(BOOM) }), { '0,2': 'ng' }), '地雷を開けた')}${caption(['地雷を開けると負け', '設定で<b>元に戻す</b>を入れておけば、直前の手を戻せる（記録の対象外）'])}`)
};

export const SCENE_NAMES = Object.keys(SCENES);
export const sceneHtml = (name) => SCENES[name]();

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
