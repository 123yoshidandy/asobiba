/**
 * 遊び方の図：盤と同じ色のマス（.c-blue などの --pc）で、盤の一部とピースの場面を描く
 * index.html の [data-pic] の中に描く（docs/help-pictures.md）
 *   場面：first / touch / others / score / trigon
 */

import { trianglePoints } from './trigon.js';

const COLOR = { B: 'blue', Y: 'yellow', R: 'red', G: 'green' };

// 盤の一部。rows の1文字が1マス：B Y R G 置いてあるピース・b 今置くピース（青。金の枠）・. 空き・* 自分の色の角（盤の隅）
function grid(rows, size = 18) {
    const w = rows[0].length, h = rows.length;
    const cells = rows.flatMap((row, y) => [...row].map((ch, x) => {
        const at = `x="${x + 0.05}" y="${y + 0.05}" width=".9" height=".9"`;
        if (ch === '.') return `<rect class="empty" ${at} rx=".1"/>`;
        if (ch === '*') return `<rect class="empty" ${at} rx=".1"/><circle class="pic-corner" cx="${x + 0.5}" cy="${y + 0.5}" r=".18"/>`;
        if (ch === 'b') return `<rect class="c-blue pic-new" ${at} rx=".14"/>`;
        return `<rect class="c-${COLOR[ch]}" ${at} rx=".14"/>`;
    })).join('');
    return `<svg class="pic-grid" viewBox="0 0 ${w} ${h}" width="${w * size}" height="${h * size}" aria-hidden="true">${cells}</svg>`;
}

// 三角のマス。rows の1文字が1マス（(x + y) が偶数なら上向き）。B 置いてある駒・b 今置く駒・. 空き
function triGrid(rows, half = 11) {
    const h = +(rows.length * Math.sqrt(3)).toFixed(3);
    const w = rows[0].length + 1;
    const cells = rows.flatMap((row, y) => [...row].map((ch, x) => {
        const cls = ch === '.' ? 'empty' : ch === 'b' ? 'c-blue pic-new' : 'c-blue';
        return `<polygon class="${cls}" points="${trianglePoints(x, y, (x + y) % 2 === 0)}"/>`;
    })).join('');
    return `<svg class="pic-grid" viewBox="0 0 ${w} ${h}" width="${w * half}" height="${+(h * half).toFixed(1)}" aria-hidden="true">${cells}</svg>`;
}

const panel = (body) => `<div class="pic-panel">${body}</div>`;
const labeled = (body, note, cls = '') => `<span class="pic-labeled${cls}">${body}<span class="pic-note">${note}</span></span>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;

const SCENES = {
    // 最初のピースは、自分の色の角のマスを覆う
    first: () => `<div class="pic">${panel(
        labeled(grid(['*....', '.....', '.....', '.....']), '盤の左上（青の角）') +
        labeled(grid(['bb...', 'b....', 'b....', '.....']), '最初のピース'))}${caption([
        '最初のピースは、<b>自分の色の角</b>のマスを覆う'
    ])}</div>`,

    // 同じ色とは角で接する（○）。辺で接するのは✕
    touch: () => `<div class="pic">${panel(
        labeled(grid(['BB...', 'B....', '.bbb.', '...b.']), '○ 角で接する', ' ok') +
        labeled(grid(['BB...', 'B....', 'bbb..', '..b..']), '✕ 辺で接する', ' ng'))}${caption([
        '同じ色とは<b>角で</b>接する',
        '同じ色と<b>辺で</b>接してはいけない'
    ])}</div>`,

    // ほかの色とは、辺で接してもよい
    others: () => `<div class="pic">${panel(grid(['..Y...', 'BBYY..', 'B.bbb.', '....b.']))}${caption([
        'ほかの色（黄）とは、<b>辺で接してもよい</b>',
        '青どうしは角でつなぐ'
    ])}</div>`,

    // 三角の盤：頂点で接するのは○、辺で接するのは✕
    trigon: () => `<div class="pic">${panel(
        labeled(triGrid(['BBB....', '...bbb.']), '○ 頂点で接する', ' ok') +
        labeled(triGrid(['BBB....', '..bbb..']), '✕ 辺で接する', ' ng'))}${caption([
        '三角の盤では、同じ色とは<b>頂点で</b>接する'
    ])}</div>`,

    // 上級の得点：残り1マスにつき −1。全部置けたら +15、最後が1マスのピースならさらに +5
    score: () => `<div class="pic">${panel(
        labeled(`<span class="pic-row">${grid(['BBB'], 16)}${grid(['BB'], 16)}</span>`, '残ったピース'))}${caption([
        '上級：残り 3 + 2 マス → <b>−5点</b>',
        '全部置けたら <b>+15点</b>。最後が1マスのピースなら、さらに <b>+5点</b>'
    ])}</div>`
};

// root の中の [data-pic] に図を描く
export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const draw = SCENES[node.dataset.pic];
        if (draw) node.innerHTML = draw();
    });
}
