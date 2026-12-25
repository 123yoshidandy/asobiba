/**
 * 得点表（フレームごと）の HTML。画面（ui.js）と遊び方の図（help-pictures.js）が同じ部品を使う
 *   各フレームに、投げた記号（X ストライク・/ スペア・- 0 本・数字）と、そこまでの合計を出す
 *   今投げる人の行には「▶」を付け、今のフレームを太く囲む（色だけで区別しない）
 */

import { FRAMES } from './scoring.js';

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// 1 フレームの記号の欄（10 フレーム目とキャンドルピンは 3 つ、ほかは 2 つ。10 フレーム目のほかは、ストライクを右端の欄に出す）
function marksCell(frame, index, three, two) {
    const boxes = three || (index === FRAMES - 1 && !two) ? 3 : 2;
    const marks = frame.marks.slice();
    if (index < FRAMES - 1 && marks[0] === 'X') while (marks.length < boxes) marks.unshift('');
    while (marks.length < boxes) marks.push('');
    return marks.map(m => `<i${m === 'X' || m === '12' ? ' class="x"' : m === '/' ? ' class="sp"' : ''}>${m}</i>`).join('');
}

/**
 * players：ビューの players（{ name, frames, total, id }）、two は 10 フレーム目も 2 投（ナインピン）。options：{ current（今投げる席）, frame（今のフレーム）, seat（自分の席）, winners, nameOf }
 */
export function scoreTableHtml(players, { current = null, frame = null, seat = null, winners = [], nameOf = (p) => p.name, three = false, two = false } = {}) {
    const head = `<div class="score-row head" role="row"><span class="who" role="columnheader">名前</span>${
        Array.from({ length: FRAMES }, (_, i) => `<span class="fr" role="columnheader">${i + 1}</span>`).join('')
    }<span class="tot" role="columnheader">計</span></div>`;
    const rows = players.map((p, id) => {
        const active = current === id;
        const cls = ['score-row', active ? 'active' : '', seat === id ? 'me' : '', winners.includes(id) ? 'won' : ''].filter(Boolean).join(' ');
        const cells = p.frames.map((f, i) => {
            const cur = active && frame === i;
            return `<span class="fr${cur ? ' cur' : ''}" role="cell"><span class="marks">${marksCell(f, i, three, two)}</span><b class="cum">${f.total ?? ''}</b></span>`;
        }).join('');
        const mark = winners.includes(id) ? '★' : active ? '▶' : '';
        return `<div class="${cls}" role="row" data-seat="${id}"><span class="who" role="cell"><em aria-hidden="true">${mark}</em>${escapeHtml(nameOf(p, id))}</span>${cells}<span class="tot" role="cell">${p.total}</span></div>`;
    }).join('');
    return head + rows;
}

// 得点表の見本（遊び方の図）用：投球の並びから、players の形を作る
export function playerFromScore(name, score) {
    return { name, frames: score.frames, total: score.total };
}
