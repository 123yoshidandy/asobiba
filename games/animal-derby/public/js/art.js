/**
 * どうぶつの絵（自作の SVG）
 * 絵は symbol としてページに一度だけ入れ、use で使い回す
 */

import { ANIMAL_NAMES } from './game.js';

// 0 うさぎ・1 かめ・2 ぶた・3 ねこ・4 かえる
const eyes = (y, dx = 4) => `<circle cx="${12 - dx}" cy="${y}" r="1.3" fill="#24180f"/><circle cx="${12 + dx}" cy="${y}" r="1.3" fill="#24180f"/>`;
const FACES = [
    `<ellipse cx="8" cy="6" rx="2.6" ry="6" fill="#f4eef2" stroke="#7d6470"/><ellipse cx="16" cy="6" rx="2.6" ry="6" fill="#f4eef2" stroke="#7d6470"/><circle cx="12" cy="15" r="8" fill="#f4eef2" stroke="#7d6470"/>${eyes(14, 3)}<path d="M10.6 17.4 12 19l1.4-1.6z" fill="#e27a94"/>`,
    `<circle cx="12" cy="12.5" r="10" fill="#4f8f5a" stroke="#23472c"/><path d="M12 5.5 17 9v6l-5 3.5L7 15V9zM12 2.5v3M17 9l4-2M17 15l4 2M12 18.5v4M7 15l-4 2M7 9 3 7" fill="none" stroke="#bfe3a8" stroke-width="1.1"/>${eyes(11, 2.6)}<path d="M10 14.5q2 1.4 4 0" fill="none" stroke="#24180f"/>`,
    `<path d="M4 9 3 2l7 3zM20 9l1-7-7 3z" fill="#f2a0ae" stroke="#8a4350"/><circle cx="12" cy="13" r="9.6" fill="#f6b4bf" stroke="#8a4350"/>${eyes(10.5)}<ellipse cx="12" cy="16" rx="4.6" ry="3.4" fill="#ee8fa1" stroke="#8a4350"/><circle cx="10.4" cy="16" r=".9" fill="#8a4350"/><circle cx="13.6" cy="16" r=".9" fill="#8a4350"/>`,
    `<path d="M3.5 12 3 2l7 4.5zM20.5 12 21 2l-7 4.5z" fill="#f0a84a" stroke="#83501c"/><circle cx="12" cy="13.5" r="9.3" fill="#f5b65c" stroke="#83501c"/><path d="M12 4.5v3.5M9 5l1 2.6M15 5l-1 2.6M1.5 14h5M2 17.5l4.6-1.4M22.5 14h-5M22 17.5l-4.6-1.4" stroke="#83501c" stroke-width=".9"/>${eyes(12.5)}<path d="m10.8 15.4 1.2 1.2 1.2-1.2M12 16.6q-1 1.8-2.6 1M12 16.6q1 1.8 2.6 1" fill="none" stroke="#24180f" stroke-width=".9"/>`,
    `<circle cx="7" cy="7" r="4.4" fill="#8fd04a" stroke="#3d6a1c"/><circle cx="17" cy="7" r="4.4" fill="#8fd04a" stroke="#3d6a1c"/><ellipse cx="12" cy="14.5" rx="10.4" ry="8" fill="#8fd04a" stroke="#3d6a1c"/><circle cx="7" cy="6.8" r="2.6" fill="#fff"/><circle cx="17" cy="6.8" r="2.6" fill="#fff"/>${eyes(6.8, 5)}<path d="M6 15.5q6 5 12 0" fill="none" stroke="#24180f" stroke-width="1.2" stroke-linecap="round"/>`
];

export const symbolsSvg = () => `<svg width="0" height="0" style="position:absolute" aria-hidden="true">${FACES.map((body, i) => `<symbol id="an${i}" viewBox="0 0 24 24">${body}</symbol>`).join('')}
    <symbol id="coin" viewBox="0 0 24 24"><circle cx="12" cy="12" r="11" fill="#c8902c"/><circle cx="12" cy="12" r="7.6" fill="#f6d06a"/></symbol></svg>`;

export const animalIcon = (animal, { cls = '', label = true } = {}) =>
    `<svg class="animal ${cls}" viewBox="0 0 24 24" data-a="${animal}" ${label ? `role="img" aria-label="${ANIMAL_NAMES[animal]}"` : 'aria-hidden="true"'}><use href="#an${animal}"/></svg>`;

export const coinIcon = () => '<svg class="coin" viewBox="0 0 24 24" aria-hidden="true"><use href="#coin"/></svg>';

export const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');

// ほかの人の手などで、盤を見ただけでは分からない出来事の知らせ（なければ null）
export function newsOf(event, you, players) {
    if (event.type === 'final' && event.seat !== you) return `${players[event.seat].name}が全体の${event.kind === 'win' ? '1位' : '最下位'}に賭けました`;
    if (event.type === 'roll' && event.trap) {
        return `${ANIMAL_NAMES[event.animal]}が${players[event.trap.owner].name}の板（${event.trap.side > 0 ? '+1' : '−1'}）を踏みました`;
    }
    return null;
}
