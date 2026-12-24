/**
 * 遊び方の図：当たりの見え方と、張りの目盛り（docs/help-pictures.md）
 *   場面：bite（合わせる時） / gauge（張り）
 */

import { BLUE, RED } from './game.js';

const bobber = (under) => `<svg viewBox="0 0 80 60" width="80" height="60" aria-hidden="true"><path d="M0 34h80v26H0z" fill="#2a7aa6"/>`
    + (under ? '<ellipse cx="40" cy="38" rx="28" ry="7" fill="none" stroke="#fff" stroke-width="3"/><text x="40" y="28" text-anchor="middle" font-size="30" font-weight="bold" fill="#ffe34d">！</text>'
        : '<circle cx="40" cy="30" r="9" fill="#f6f1e4"/><path d="M31 30a9 9 0 0 1 18 0z" fill="#e2463c"/>') + '</svg>';

const SCENES = {
    bite: () => `<span class="pic-panel" role="img" aria-label="うきが浮いている間は待ち、沈んで！が出たら合わせる">${bobber(false)}<b>待つ →</b>${bobber(true)}<b>合わせる</b></span>`
        + '<span class="pic-cap">ちょんと揺れるだけのときは<b>まだ</b>です。沈んだら押します。</span>',
    gauge: () => `<span class="pic-panel pic-gauge" role="img" aria-label="張りの目盛り。左の端はゆるみすぎ、まん中はよい、右の端は切れる">`
        + `<span class="gauge"><span class="zone blue" style="width:${BLUE}%"></span><span class="zone red" style="left:${RED}%"></span><span class="needle" style="left:55%"></span></span></span>`
        + '<span class="pic-cap">左の<b>しま模様</b>に長くいると逃げ、右の<b>赤いしま</b>に長くいると切れます。</span>'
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
