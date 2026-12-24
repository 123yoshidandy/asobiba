/**
 * 遊び方の図：画面と同じ部品（parts.js）で描く（docs/help-pictures.md）
 *   場面：pair（2枚を見比べる）/ kinds（違いの種類）/ tap（押すと丸・はずれは×）/ hint（ヒント）
 */

import { ringSvg, itemSvg, missSvg } from './render.js';
import { SKY } from './game.js';

const item = (kind, x, y, color, more = {}) => ({ kind, x, y, color, scale: 1, ...more });

const panel = (w, h, body) => `<svg class="pic-svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true"><rect width="${w}" height="${h}" rx="6" fill="${SKY}"/>${body}</svg>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;

const SCENES = {
    pair: () => panel(120, 80, itemSvg(item('house', 8, 12, '#d8382f', { count: 2 })) + itemSvg(item('sun', 70, 6, '#f6d13a', { count: 6 })))
        + panel(120, 80, itemSvg(item('house', 8, 12, '#2f5fc4', { count: 2 })) + itemSvg(item('sun', 70, 6, '#f6d13a', { count: 6 })))
        + caption(['2枚の絵の<b>違う所</b>を探す']),
    kinds: () => panel(150, 80, itemSvg(item('tree', 6, 6, '#3d9b4a', { count: 2 })) + itemSvg(item('car', 70, 30, '#ee8a2b')))
        + panel(150, 80, itemSvg(item('tree', 6, 6, '#3d9b4a', { count: 4 })) + itemSvg(item('car', 70, 30, '#ee8a2b', { flip: true })))
        + caption(['違いは、<b>色・大きさ・向き・有無・個数・位置</b>']),
    tap: () => panel(130, 80, itemSvg(item('ball', 20, 26, '#d8382f')) + ringSvg({ x: 20, y: 26, w: 30, h: 30 }) + missSvg(96, 40))
        + caption(['合っていれば<b>丸</b>が付く', '違えば×が出て、はずれを数える']),
    hint: () => panel(130, 80, itemSvg(item('cat', 40, 18, '#f4f1ea')) + ringSvg({ x: 40, y: 18, w: 46, h: 46 }, 'hint'))
        + caption(['電球を押すと、点線で場所を教える'])
};

export const SCENE_NAMES = Object.keys(SCENES);
export const sceneHtml = (name) => `<div class="pic">${SCENES[name]()}</div>`;

export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = sceneHtml(el.dataset.pic); });
}
