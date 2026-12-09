/**
 * 遊び方の図：画面と同じクローバー（tiles.js の cloverTile）と庭のマスで、小さな場面を描く
 * index.html の [data-pic] の中に描く（docs/help-pictures.md）。置き方の ○× の見本（.demo-row）は前からのもの
 *   場面：setup / draw / place / swap
 */

import { cloverTile } from './tiles.js';
import { SIZE, validPlacements } from './game.js';

const clover = (number, className = '') => cloverTile(number, { className }).outerHTML;

// 庭（rows[r][c] が null なら空き。marks のマスを金の枠で光らせる）
function garden(rows, marks = []) {
    const marked = (r, c) => marks.some(m => m.row === r && m.col === c);
    const cells = rows.flatMap((row, r) => row.map((n, c) => n === null
        ? `<div class="cell empty${marked(r, c) ? ' placeable' : ''}"></div>`
        : clover(n, `cell${marked(r, c) ? ' placeable' : ''}`)));
    return `<div class="pic-garden"><div class="grid">${cells.join('')}</div></div>`;
}

const empty = () => Array.from({ length: SIZE }, () => Array(SIZE).fill(null));
const row = (numbers, marks = []) => `<div class="pic-row">${numbers.map((n, i) => clover(n, marks.includes(i) ? 'pic-hit' : '')).join('')}</div>`;
const panel = (body, note = '') => `<div class="pic-panel">${note ? `<span class="pic-note">${note}</span>` : ''}${body}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(r => `<div>${r}</div>`).join('')}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';

const SCENES = {
    // 最初の4枚は左上から右下への斜め
    setup: () => {
        const rows = empty();
        [3, 8, 13, 18].forEach((n, i) => { rows[i][i] = n; });
        return `<div class="pic">${panel(garden(rows))}${caption([
            '最初の4枚は、斜めに置いてある',
            `${SIZE * SIZE}マス全部を埋めたら<b>勝ち</b>`
        ])}</div>`;
    },

    // 山札から引くか、場のクローバーを取るか
    draw: () => `<div class="pic"><div class="pic-panel pic-side"><div class="pic-labeled">${clover(null)}<span class="pic-note">山札</span></div>
        <span class="pic-or">か</span>
        <div class="pic-labeled"><div class="pic-row">${clover(6)}${clover(15)}</div><span class="pic-note">場</span></div></div>${caption([
        '山札から1枚引くか、場から1枚取る',
        '引いた札は「場に出す」でもよい'
    ])}</div>`,

    // 持っている10を置けるマスが光る（置いてあるタイルとの入れ替えも含む）
    place: () => {
        const rows = [
            [2, 5, null, null],
            [null, 7, null, 14],
            [null, null, 13, null],
            [null, null, null, 18]
        ];
        return `<div class="pic"><div class="pic-panel pic-side"><div class="pic-labeled">${clover(10, 'held')}<span class="pic-note">持っている</span></div>${garden(rows, validPlacements(rows, 10))}</div>${caption([
            '置けるマスが金の枠で光る',
            '置いてあるタイルとも入れ替えられる'
        ])}</div>`;
    },

    // 入れ替え：12 を外して 9 を置く。外した 12 は場へ
    swap: () => `<div class="pic pic-stack"><div class="pic-panel pic-side">${clover(9, 'held')}${arrow}${row([3, 12, 15, 17], [1])}</div>
        <div class="pic-panel pic-side">${row([3, 9, 15, 17], [1])}<div class="pic-labeled">${clover(12)}<span class="pic-note">場へ</span></div></div>
        ${caption(['外したクローバーは場に出る'])}</div>`
};

// root の中の [data-pic] に図を描く
export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const draw = SCENES[node.dataset.pic];
        if (draw) node.innerHTML = draw();
    });
}
