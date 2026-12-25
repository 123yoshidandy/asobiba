/**
 * 遊び方の図：画面と同じ駒の絵で、小さな場面を描く。index.html の [data-pic] の中に描く
 * 場面：order / give / drop / mate
 */

import { pieceSvg, symbolsSvg } from './art.js';

const panel = (body, note = '') => `<div class="pic-panel">${note ? `<span class="pic-note">${note}</span>` : ''}${body}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;

// 小さな盤。rows は上から、'.' が空き。marks は光らせる升の添え字
const mini = (rows, marks = []) => `<div class="pic-board" style="--cols:${rows[0].length}">${rows.join('').split('').map((code, i) =>
    `<span class="pic-sq ${(Math.floor(i / rows[0].length) + (i % rows[0].length)) % 2 ? 'dark' : ''}${marks.includes(i) ? ' mark' : ''}">${code === '.' ? '' : pieceSvg(code)}</span>`).join('')}</div>`;

const hand = (codes) => `<span class="pic-hand">${codes.map(c => `<span>${pieceSvg(c)}</span>`).join('')}</span>`;

const SCENES = {
    order: () => `<div class="pic pic-stack"><div class="pic-order"><span>① Aの白<small>あなた</small></span><i>→</i><span>② Bの白</span><i>→</i><span>③ Bの黒<small>相棒</small></span><i>→</i><span>④ Aの黒</span></div>
        ${caption(['この順にぐるぐる回る', 'あなた（Aの白）の相棒は、Bの黒'])}</div>`,
    give: () => `<div class="pic pic-stack"><div class="pic-row">${panel(mini(['..n.', '....', '.B..'], [2]), 'A面：ナイトを取ると…')}<span class="pic-arrow">→</span>${panel(hand(['n']), '相棒の持ち駒に')}</div>
        ${caption(['取った駒は、相棒（もう一方の面の、反対の色）の持ち駒', '成った駒は、ポーンになって渡る'])}</div>`,
    drop: () => `<div class="pic pic-stack"><div class="pic-row">${panel(hand(['N']), '持ち駒')}<span class="pic-arrow">→</span>${panel(mini(['.k..', '....', '..N.'], [10]), '空いた升に打つ')}</div>
        ${caption(['自分の番に、盤の手の代わりに打てる', '王手や詰みになる所にも打てる', 'ポーンは、いちばん上と下の段には打てない'])}</div>`,
    mate: () => `<div class="pic pic-stack">${panel(mini(['R..k', '..pp', '....']), '離れたルークの王手')}
        ${caption(['持ち駒がなくても、あいだに打てる升があれば詰みではない', '相棒から駒が届くのを待つ（番を飛ばす。3回まで）', 'となりからの王手やナイトの王手で逃げ場がなければ、詰み'])}</div>`
};

export function renderHelpPictures(root) {
    if (!document.querySelector('#p-symbols')) {
        const holder = document.createElement('div');
        holder.id = 'p-symbols';
        holder.innerHTML = symbolsSvg();
        document.body.prepend(holder);
    }
    root.querySelectorAll('[data-pic]').forEach(node => {
        const draw = SCENES[node.dataset.pic];
        if (draw) node.innerHTML = draw();
    });
}
