/**
 * 遊び方の図：8×8 の盤に形を置く前と後（docs/help-pictures.md）
 *   場面：clear（1列を消す） / double（たてとよこを同時に消す）
 * 置いた後の盤・消える列・点は、ルール（game.js）の placeOn・clearPoints で出す
 */

import { SIZE, SHAPES, placeOn, emptyBoard, clearPoints, canPlace } from './game.js';

const shapeId = (cells) => SHAPES.findIndex(s => JSON.stringify(s.cells) === JSON.stringify(cells));

function boardWith(filled) {
    const board = emptyBoard();
    filled.forEach(([r, c]) => { board[r * SIZE + c] = 2 + ((r + c) % 3); });
    return board;
}

const range = (from, to) => Array.from({ length: to - from }, (_, i) => from + i);

// 置く前の盤と、置く形・場所
export const SAMPLES = {
    clear: {
        board: boardWith([...range(0, 6).map(c => [6, c]), [7, 0], [7, 1], [7, 4], [5, 4], [5, 5]]),
        id: shapeId([[0, 0], [0, 1]]), row: 6, col: 6
    },
    double: {
        board: boardWith([...range(1, 8).map(c => [7, c]), ...range(0, 7).map(r => [r, 0]), [6, 1], [6, 2], [5, 5]]),
        id: shapeId([[0, 0]]), row: 7, col: 0
    }
};

export function result(name) {
    const { board, id, row, col } = SAMPLES[name];
    const placed = canPlace(board, id, row, col);
    const after = placeOn(board, id, row, col);
    const lines = after.rows.length + after.cols.length;
    return { placed, ...after, lines, points: SHAPES[id].cells.length + clearPoints(lines, 1) };
}

function grid(board, put = []) {
    return `<span class="pic-grid">${board.map((v, i) => `<i class="${put.includes(i) ? 'put' : v ? `on c${(v - 1) % 6}` : ''}"></i>`).join('')}</span>`;
}

function scene(name, label, cap) {
    const { board, id, row, col } = SAMPLES[name];
    const put = SHAPES[id].cells.map(([r, c]) => (row + r) * SIZE + col + c);
    return `<span class="pic-panel" role="img" aria-label="${label}">${grid(board, put)}<span class="pic-arrow">→</span>${grid(result(name).board)}</span><span class="pic-cap">${cap}</span>`;
}

const SCENES = {
    clear: () => {
        const { points } = result('clear');
        return scene('clear', 'あと2マスで埋まる横の列に形を置くと、その列が消える',
            `白い点線の所に置くと、<b>横1列</b>が埋まって消えます（置いた2点＋1列10点＝<b>${points}点</b>）。`);
    },
    double: () => {
        const { points } = result('double');
        return scene('double', '角の1マスを置くと、横の列とたての列が同時に消える',
            `たてとよこを<b>同時に</b>消すと高い点（ここは <b>${points}点</b>）。`);
    }
};

export const SCENE_NAMES = Object.keys(SCENES);

export const sceneHtml = (name) => SCENES[name]();

export function renderHelpPictures(root) {
    for (const el of root.querySelectorAll('[data-pic]')) {
        const name = el.dataset.pic;
        if (!SCENES[name]) continue;
        el.classList.add('pic');
        el.innerHTML = sceneHtml(name);
    }
}
