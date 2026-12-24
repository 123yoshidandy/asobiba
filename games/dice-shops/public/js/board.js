/**
 * 盤の描き方と、押したときの操作（画面の流れは ui.js）
 * 席・6つの店・振ったサイコロ、の順に描く
 */

import { ROUNDS } from './game.js';
import { die, markHtml } from './art.js';

export const resultNote = '金額の多い順（同じなら札の枚数が多い人）';

const json = (command) => `data-cmd='${JSON.stringify(command)}'`;

export const titleArt = () => [0, 4, 2, 5].map(f => die(f)).join('');

export const info = (view) => `${view.round}/${ROUNDS}回戦・`;

function seatHtml({ view, who }, p) {
    const active = view.phase !== 'end' && view.phase !== 'roundEnd' && view.turn === p.id ? 'active' : '';
    return `<div class="seat ${active}"><span class="nm">${markHtml(p.id, view.players.length)} ${who(p.id)}</span><b class="money">${p.money}万</b><small>残り${p.dice}${p.white ? `＋白${p.white}` : ''}個</small></div>`;
}

function shopHtml(ctx, shop, face) {
    const { view, can, hint, who } = ctx;
    const count = view.players.length;
    const usable = can && view.phase === 'place' && (view.rolled.own.includes(face) || view.rolled.white.includes(face));
    const tied = (n) => shop.counts.filter(m => m === n).length > 1;
    const owners = shop.counts.map((n, owner) => ({ n, owner })).filter(e => e.n > 0).sort((a, b) => b.n - a.n);
    const nameOf = (owner) => (owner >= count ? '白' : who(owner));
    const chips = owners.map(e => markHtml(e.owner, count, e.n, tied(e.n) ? 'out' : '', `${nameOf(e.owner)} ${e.n}個${tied(e.n) ? '（打ち消し）' : ''}`)).join('');
    const notes = shop.notes.map(v => `<span class="note-tag">${v}万</span>`).join('');
    const label = `${face + 1}番の店。札 ${shop.notes.map(v => `${v}万`).join('、')}。置いた数 ${owners.map(e => `${nameOf(e.owner)}${e.n}個`).join('、') || 'なし'}`;
    const recommended = hint?.type === 'place' && hint.face === face ? 'recommended' : '';
    return `<button type="button" class="shop ${usable ? 'open' : ''} ${recommended}" ${usable ? json({ type: 'place', face }) : 'disabled'} aria-label="${label}">
        <span class="shop-head">${die(face)}${notes}</span><span class="chips">${chips}</span></button>`;
}

function trayHtml({ view, can, hint }) {
    if (!view.rolled) return '';
    const faces = [...new Set([...view.rolled.own, ...view.rolled.white])].sort((a, b) => a - b);
    return faces.map(face => {
        const own = view.rolled.own.filter(f => f === face).length;
        const white = view.rolled.white.filter(f => f === face).length;
        const recommended = hint?.type === 'place' && hint.face === face ? 'recommended' : '';
        const label = `${face + 1}の目 ${own}個${white ? `と白${white}個` : ''}を置く`;
        return `<button type="button" class="group ${recommended}" ${can ? json({ type: 'place', face }) : 'disabled'} aria-label="${label}">${die(face).repeat(own)}${die(face, 'white').repeat(white)}</button>`;
    }).join('');
}

export function renderTable(ctx) {
    const { view, who } = ctx;
    const settled = view.phase === 'roundEnd' || view.phase === 'end';
    const result = settled && view.lastRound
        ? `<div class="round-note">受け取り：${view.players.map(p => `${who(p.id)} ${view.lastRound.gains[p.id]}万`).join('、')}</div>`
        : '';
    return `<div class="folk">${view.players.map(p => seatHtml(ctx, p)).join('')}</div>
        <div class="shops">${view.shops.map((s, face) => shopHtml(ctx, s, face)).join('')}</div>
        ${result}<div class="tray" aria-label="振ったサイコロ">${trayHtml(ctx)}</div>`;
}

export function renderActions({ view, hint }) {
    const mark = (type) => (hint?.type === type ? 'recommended' : '');
    if (view.phase === 'roundEnd') return `<button type="button" class="btn primary ${mark('next')}" ${json({ type: 'next' })}>次の回へ</button>`;
    if (view.phase === 'roll') return `<button type="button" class="btn primary ${mark('roll')}" ${json({ type: 'roll' })}>サイコロを振る</button>`;
    return '<span class="act-label">置く目を押してください</span>';
}

export function onTap() {
    return null;
}

export function message({ view, can, who }) {
    if (view.phase === 'end') return `<b>${view.winners.map(who).join('・')}</b>の勝ち`;
    if (view.phase === 'roundEnd') return '回戦が終わりました';
    if (!can) return `<b>${who(view.turn)}</b>の番です`;
    return view.phase === 'roll' ? 'サイコロを振ってください' : '目を1つ選んで、店に置きます';
}

export function hintText(command) {
    if (command.type === 'place') return `${command.face + 1}番の店に置く`;
    return command.type === 'roll' ? 'サイコロを振る' : '次の回へ進む';
}

export function sound(before, view) {
    if (view.rolled && !before.rolled) return 'dice';
    if (view.round !== before.round) return 'shuffle';
    if (view.lastRound?.round !== before.lastRound?.round) return 'pay';
    return view.last && view.last.seq !== before.last?.seq ? 'place' : null;
}

export function resultRows(view) {
    const rank = (p) => p.money * 100 + p.notes;
    const order = [...view.players].sort((a, b) => rank(b) - rank(a) || a.id - b.id);
    return order.map(p => ({ seat: p.id, place: order.findIndex(q => rank(q) === rank(p)) + 1, detail: `${p.money}万（${p.notes}枚）` }));
}
