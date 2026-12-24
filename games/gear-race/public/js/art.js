/**
 * 車・コースのマス・札の絵（HTML と CSS）。車は数字で見分けるので、色が分からなくても遊べる
 */

import { TRACKS, LAP } from './track.js';

export const carHtml = (seat, cls = '', name = '') => `<span class="car c${seat} ${cls}" role="img" aria-label="${name || `${seat + 1}番の車`}">${seat + 1}</span>`;

export function squareHtml(course, i, cars = '', { cls = '', no = true } = {}) {
    const corner = TRACKS[course].corners.find(c => c.at === i);
    const label = corner ? `角${corner.limit}` : i === 0 ? 'S' : no && i % 8 === 0 ? i : '';
    return `<div class="sq ${corner ? 'corner' : ''} ${i === 0 ? 'goal' : ''} ${cls}"><span class="no">${label}</span>${cars}</div>`;
}

// 1周を 8×6 の折り返しで並べる（偶数の段は左から、奇数の段は右から）
export function trackHtml(course, players, aim = null) {
    const list = [];
    for (let row = 0; row < LAP / 8; row++) {
        const line = Array.from({ length: 8 }, (_, x) => row * 8 + x);
        list.push(...(row % 2 ? line.reverse() : line));
    }
    return `<div class="track">${list.map(i => squareHtml(course, i,
        players.filter(p => p.progress % LAP === i).map(p => carHtml(p.id, '', p.name)).join(''), { cls: aim !== null && aim % LAP === i ? 'aim' : '' })).join('')}</div>`;
}
