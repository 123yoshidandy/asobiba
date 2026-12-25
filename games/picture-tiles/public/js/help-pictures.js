/**
 * 遊び方の図：画面と同じ牌（ui.js の tileHtml）で描く。点は game.js の関数で出す
 * index.html の [data-pic] の中に描く。場面：win（あがりの形）/ yaku（役の例）
 */
import { bestWin, kindOf, PICTURES } from './game.js';

// 例にする9枚（3枚ずつ3組）
export const EXAMPLES = {
    win: 'aaadddggg',
    group: 'aaabbbccc',
    pair: 'aaaaaaddd'
};

const threes = (tiles) => [0, 3, 6].map(i => tiles.slice(i, i + 3));
const row = (tiles, tileHtml) => {
    const label = threes([...tiles]).map(set => `${PICTURES[kindOf(set[0])]}3枚`).join('、');
    const groups = threes([...tiles]).map(set => `<span class="pic-group"><span class="pic-row">${set.map(t => tileHtml(t, { cls: 'mini' })).join('')}</span><span class="pic-note">${PICTURES[kindOf(set[0])]}</span></span>`).join('');
    return `<div class="pic-panel" role="img" aria-label="${label}">${groups}</div>`;
};
const score = (tiles) => {
    const best = bestWin([...tiles]);
    return `${best.yaku.map(y => `${y.name} ${y.points}`).join(' ＋ ')} ＝ <b>${best.points}点</b>`;
};

export const SCENES = {
    win: (tileHtml) => `<div class="pic">${row(EXAMPLES.win, tileHtml)}<div class="pic-cap">同じ絵3枚を<b>3組</b>であがり<br>${score(EXAMPLES.win)}</div></div>`,
    yaku: (tileHtml) => `<div class="pic">${row(EXAMPLES.group, tileHtml)}<div class="pic-cap">同じ仲間の3種類：${score(EXAMPLES.group)}</div>${row(EXAMPLES.pair, tileHtml)}<div class="pic-cap">同じ絵が2組：${score(EXAMPLES.pair)}</div></div>`
};

export function renderHelpPictures(root, tileHtml) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const draw = SCENES[node.dataset.pic];
        if (draw) node.innerHTML = draw(tileHtml);
    });
}
