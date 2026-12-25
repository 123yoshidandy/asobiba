/**
 * 遊び方の図：画面と同じ盤（art.js の boardSvg）で描く
 * index.html の [data-pic] の中に描く。場面：win（上下がつながった形）/ block（橋は交われない）
 */
import { boardSvg } from './art.js';
import { board, winPath } from './board.js';

export const SIZE = 5;
// 橋を架けた場所 [x, y]。赤は上から下までつながる
export const RED = [[3, 1], [3, 3], [4, 4], [5, 5], [5, 7], [5, 9]];
export const BLUE = [[2, 4], [6, 4], [3, 5], [7, 7]];
export const CROSS = [4, 4];

export const spotAt = ([x, y]) => board(SIZE).points.findIndex(p => p.x === x && p.y === y);
export function ownerOf(red, blue = []) {
    const owner = board(SIZE).points.map(() => null);
    red.forEach(p => { owner[spotAt(p)] = 0; });
    blue.forEach(p => { owner[spotAt(p)] = 1; });
    return owner;
}

export const SCENES = {
    win: () => {
        const owner = ownerOf(RED, BLUE);
        const svg = boardSvg(SIZE, owner, { path: winPath(owner, 0, SIZE), pathColor: 0, width: 220 });
        return `<div class="fig"><div class="fig-panel" role="img" aria-label="丸い点の赤い橋が、上の辺から下の辺までつながった盤">${svg}</div>
            <div class="fig-cap">丸い点の<b>赤が上から下まで</b>つながって勝ち（黄色の線）<br>四角い点の青は、左から右を目指します</div></div>`;
    },
    block: () => {
        const svg = boardSvg(SIZE, ownerOf([CROSS]), { width: 130 }).replace(/viewBox="[^"]*"/, 'viewBox="2 2 4 4"');
        return `<div class="fig"><div class="fig-panel" role="img" aria-label="横の赤い橋が、上下の青い点の間をふさいでいる">${svg}</div>
            <div class="fig-cap">赤の橋がある所には、青は上下の橋を架けられません</div></div>`;
    }
};

export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const draw = SCENES[node.dataset.pic];
        if (draw) node.innerHTML = draw();
    });
}
