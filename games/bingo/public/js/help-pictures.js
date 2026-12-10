/**
 * 遊び方の図：画面と同じカード（マス・印・フリー）・玉（art.js）で、小さな場面を描く
 * index.html の [data-pic] の中に描く（docs/help-pictures.md）
 *   場面：card / draw / claim / modes
 * 文言の数字は card.js の定数・関数から計算する
 */

import { ballSvg, starSvg, BALL_COLORS } from './art.js';
import { LETTERS, FREE_CELL, CELLS, patternsOf, completePatterns, needOf, ballLabel } from './card.js';

const panel = (body, note = '') => `<div class="pic-panel">${body}${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;

// 見本のカード：列の範囲の中の、決まった数字（毎回同じ）
const SAMPLE = (() => {
    const cells = Array(CELLS).fill(0);
    const columns = [[3, 7, 9, 12, 14], [18, 21, 25, 27, 30], [33, 36, 0, 41, 44], [47, 52, 55, 58, 60], [62, 66, 69, 72, 75]];
    for (let c = 0; c < 5; c++) for (let r = 0; r < 5; r++) cells[r * 5 + c] = columns[c][r];
    return cells;
})();

const marksOf = (indexes) => Array.from({ length: CELLS }, (_, i) => i === FREE_CELL || indexes.includes(i));

// 見本のカードを、画面と同じ作りで描く。marks：印のマス、line：そろった線として光らせるマス、focus：目立たせるマス
function miniCard({ marks = marksOf([]), line = [], focus = null, cells = SAMPLE } = {}) {
    const head = LETTERS.map(l => `<span style="--c:${BALL_COLORS[l].face};--ink:${l === 'N' ? '#3a3524' : '#fff'}">${l}</span>`).join('');
    const grid = cells.map((n, i) => {
        if (i === FREE_CELL) return `<span class="cell free marked">${starSvg()}</span>`;
        const cls = ['cell', marks[i] ? 'marked' : '', line.includes(i) ? 'line' : '', focus === i ? 'pic-focus' : ''].join(' ');
        return `<span class="${cls}"><span>${n}</span></span>`;
    }).join('');
    return `<div class="mini-card"><div class="card-head">${head}</div><div class="card-grid">${grid}</div></div>`;
}

const SCENES = {
    // カード：列ごとの範囲
    card: () => `<div class="pic">${panel(miniCard(), '5×5のカード。真ん中はフリー')}${caption([
        LETTERS.map((l, c) => `<b style="color:${BALL_COLORS[l].face === '#efe9d6' ? '#8a8268' : BALL_COLORS[l].face}">${l}</b> ${c * 15 + 1}〜${c * 15 + 15}`).join('　'),
        '数字は、列ごとの範囲から5つずつ',
        '<b>フリー</b>は、最初から印がついている'
    ])}</div>`,

    // 玉が出て、印をつける
    draw: () => {
        const target = 12;              // カードの中の数字（B列の12）
        const index = SAMPLE.indexOf(target);
        return `<div class="pic">${panel(`<div class="pic-row">${ballSvg(target, { cls: 'pic-ball' })}<span class="pic-arrow">→</span>${miniCard({ marks: marksOf([index]), focus: index })}</div>`, `${ballLabel(target)} が出たら、その数字のマスをタップ`)}${caption([
            'B列の12を探して、タップで印をつける',
            'まだ出ていない数字には、印をつけられない',
            '見逃しても、あとから印をつけられる'
        ])}</div>`;
    },

    // 形がそろって宣言
    claim: () => {
        const row = patternsOf('line')[1];
        const ok = marksOf(row);
        const missing = marksOf(row.slice(0, 3));
        return `<div class="pic pic-stack">
            ${panel(`<div class="pic-row">${miniCard({ marks: ok, line: row })}<span class="pic-btn">ビンゴ！</span></div>`, 'そろったら、ビンゴ！を押す')}
            ${panel(`<div class="pic-row">${miniCard({ marks: missing })}<span class="pic-btn ng">お手つき</span></div>`, `あと${needOf(missing, 'line')}マス：そろっていない宣言はお手つき`)}
            ${caption([
                '最初に宣言した人が勝ち。<b>1.5秒ほどの間</b>に宣言した人は、同着で勝ち',
                '<b>お手つき</b>をすると、そのゲームでは、もう宣言できない'
            ])}</div>`;
    },

    // 3つの形
    modes: () => {
        const line = patternsOf('line')[0];
        const corners = patternsOf('corners')[0];
        const all = patternsOf('blackout')[0];
        const one = (label, cells) => `<div class="pic-mode">${miniCard({ marks: marksOf(cells), line: cells })}<b>${label}</b></div>`;
        return `<div class="pic pic-stack">${panel(`<div class="pic-row pic-modes">${one('ビンゴ', line)}${one('4隅', corners)}${one('全部', all)}</div>`)}${caption([
            `<b>ビンゴ</b>：縦・横・斜めの${patternsOf('line').length}本のどれか1本`,
            `<b>4隅</b>：四隅の${corners.length}つ`,
            `<b>全部</b>：フリー以外の${all.length - 1}マスすべて`
        ])}</div>`;
    }
};

// root の中の [data-pic] に図を描く
export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const draw = SCENES[node.dataset.pic];
        if (draw) node.innerHTML = draw();
    });
}
