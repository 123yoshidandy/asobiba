/**
 * 絵を SVG の文字列にする（DOM に依存しない）
 */

import { PARTS, LINE } from './parts.js';
import { W, H, HORIZON, SKY, GROUND, boxOf } from './game.js';

export function itemSvg(item) {
    const part = PARTS[item.kind];
    const flip = item.flip ? ` translate(${part.w} 0) scale(-1 1)` : '';
    return `<g data-kind="${item.kind}" transform="translate(${item.x} ${item.y}) scale(${item.scale})${flip}">${part.draw(item.color, item.count)}</g>`;
}

const backdrop = `<rect width="${W}" height="${H}" fill="${SKY}"/><path d="M0 ${HORIZON}Q${W * 0.25} ${HORIZON - 8} ${W * 0.5} ${HORIZON}T${W} ${HORIZON}V${H}H0Z" fill="${GROUND}" stroke="#7fae58" stroke-width="2"/>`;

export const sceneSvg = (items) => backdrop + items.map(itemSvg).join('');

// 見つけた違いの丸（箱を囲む楕円）。kind：found（見つけた）・hint（ヒント）
export function ringSvg(box, kind = 'found') {
    const cx = box.x + box.w / 2;
    const cy = box.y + box.h / 2;
    const extra = kind === 'hint' ? 14 : 5;
    const rx = Math.max(16, box.w / 2 + extra);
    const ry = Math.max(16, box.h / 2 + extra);
    const dash = kind === 'hint' ? ' stroke-dasharray="7 6"' : '';
    return `<ellipse class="ring ${kind}" cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="none" stroke="#fff" stroke-width="7" opacity=".8"/>`
        + `<ellipse class="ring ${kind}" cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="none" stroke="#e02a2a" stroke-width="3.5"${dash}/>`;
}

export const missSvg = (x, y) => `<path class="miss" d="M${x - 9} ${y - 9}l18 18M${x + 9} ${y - 9}l-18 18" stroke="${LINE}" stroke-width="4" stroke-linecap="round"/>`;

export { boxOf };
