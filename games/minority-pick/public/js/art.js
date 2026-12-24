/**
 * 答えの印（A は丸、B は三角。色が分からなくても見分けられる）
 */

export const MARK = { a: '●', b: '▲' };
export const markHtml = (side) => `<span class="mark ${side}" role="img" aria-label="${side === 'a' ? '丸の答え' : '三角の答え'}">${MARK[side]}</span>`;
