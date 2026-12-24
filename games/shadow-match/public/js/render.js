/** 影と見本の絵（SVG の文字列） */

import { REACH } from './geometry.js';

export function shapeSvg(points, className) {
    const path = points.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(3)} ${y.toFixed(3)}`).join('');
    return `<svg class="${className}" viewBox="${-REACH} ${-REACH} ${REACH * 2} ${REACH * 2}" aria-hidden="true"><path d="${path}Z"/></svg>`;
}
