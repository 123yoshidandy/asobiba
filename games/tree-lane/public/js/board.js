/**
 * 盤の描き方と、押したときの操作（画面の流れは ui.js）
 * 席・見ている人の庭・引く場所・自分の手札、の順に描く
 */

import { tree, treeBody } from './art.js';
import { SPECIES, speciesOf, cardName, openSlots } from './rules.js';

export const resultNote = '点の多い順（同じなら庭の木の種類が多い人）';

const json = (command) => `data-cmd='${JSON.stringify(command)}'`;

export const titleArt = () => [0, 9, 19, 29, 47].map(c => tree(c)).join('');

export const info = (view) => `山札${view.deck}・`;

const lookingSeat = ({ view, sel, hint }) => sel.look ?? (hint?.type === 'place' ? view.you : view.you ?? view.turn);

function seatHtml(ctx, p) {
    const { view, who } = ctx;
    const active = view.phase !== 'end' && view.turn === p.id ? 'active' : '';
    const looking = lookingSeat(ctx) === p.id ? 'looking' : '';
    const note = view.result ? `${view.result[p.id].score}点` : `庭${p.garden.length}枚`;
    return `<button type="button" class="seat ${active} ${looking}" data-tap="look" data-seat="${p.id}" aria-label="${who(p.id)}の庭を見る。${note}"><span class="nm">${who(p.id)}</span><small>${note}</small></button>`;
}

function gardenHtml(ctx) {
    const { view, can, hint, sel, who } = ctx;
    const seat = lookingSeat(ctx);
    const p = view.players[seat];
    const card = sel.card ?? (hint?.type === 'place' ? hint.card : undefined);
    const placing = can && view.phase === 'place' && seat === view.you && card !== undefined;
    const slots = placing ? openSlots(p.garden) : [];
    const all = [...p.garden, ...slots];
    if (!all.length) return `<div class="garden" aria-label="${who(seat)}の庭"><span class="empty-note">${who(seat)}の庭は、まだ空です</span></div>`;
    const minX = Math.min(...all.map(c => c.x));
    const minY = Math.min(...all.map(c => c.y));
    const at = (c) => `grid-column:${c.x - minX + 1};grid-row:${c.y - minY + 1}`;
    const planted = p.garden.map(c => tree(c.card, '', at(c))).join('');
    const open = slots.map(s => {
        const recommended = hint?.type === 'place' && hint.card === card && hint.x === s.x && hint.y === s.y ? 'recommended' : '';
        return `<button type="button" class="slot ${recommended}" style="${at(s)}" ${json({ type: 'place', card, x: s.x, y: s.y })} aria-label="${cardName(card)}を、横${s.x - minX + 1}列目・縦${s.y - minY + 1}段目に植える"></button>`;
    }).join('');
    return `<div class="garden" aria-label="${who(seat)}の庭"><div class="plot">${planted}${open}</div></div>`;
}

function drawsHtml({ view, can, hint, who }) {
    const usable = can && view.phase === 'draw';
    const button = (from, label, face) => {
        const open = usable && view.sources.includes(from);
        const recommended = hint?.type === 'draw' && hint.from === from ? 'recommended' : '';
        return `<button type="button" class="pile ${recommended}" ${open ? json({ type: 'draw', from }) : 'disabled'} aria-label="${label}">${face}</button>`;
    };
    const deck = button(-1, `山札から引く。残り${view.deck}枚`, `<span>山札</span><span>${view.deck}枚</span>`);
    const piles = view.players.map(p => button(p.id, `${who(p.id)}の捨て札${p.top === null ? '（なし）' : `の${cardName(p.top)}を引く`}`,
        `<span>${who(p.id)}の捨て札</span>${p.top === null ? '<span>なし</span>' : `<span class="face s${speciesOf(p.top)}">${cardName(p.top)}</span>`}`)).join('');
    return `<div class="draws">${deck}${piles}</div>`;
}

export function renderTable(ctx) {
    const { view, can, sel, hint } = ctx;
    const usable = can && view.phase !== 'draw';
    const hand = view.hand.map(c => {
        const picked = sel.card === c ? 'picked' : '';
        const recommended = (hint?.type === 'place' || hint?.type === 'discard') && hint.card === c ? 'recommended' : '';
        return `<button type="button" class="tree s${speciesOf(c)} ${picked} ${recommended}" data-tap="card" data-card="${c}" aria-label="${cardName(c)}" aria-pressed="${sel.card === c}" ${usable ? '' : 'disabled'}>${treeBody(c)}</button>`;
    }).join('');
    return `<div class="folk">${view.players.map(p => seatHtml(ctx, p)).join('')}</div>
        ${gardenHtml(ctx)}${drawsHtml(ctx)}<div class="hand" aria-label="手札">${hand}</div>`;
}

export function renderActions({ view, hint, sel }) {
    if (view.phase === 'draw') return `<span class="act-label">引く場所を押してください（あと${2 - view.drawn}枚）</span>`;
    if (view.phase === 'place') return '<span class="act-label">手札を選んで、庭の枠を押します</span>';
    const card = sel.card ?? (hint?.type === 'discard' ? hint.card : undefined);
    return card === undefined ? '<button type="button" class="btn primary" disabled>捨てる札を選んでください</button>'
        : `<button type="button" class="btn primary ${hint?.type === 'discard' && hint.card === card ? 'recommended' : ''}" ${json({ type: 'discard', card })}>${cardName(card)}を捨てる</button>`;
}

export function onTap(el, { sel, view }) {
    if (el.dataset.tap === 'look') sel.look = Number(el.dataset.seat);
    else if (el.dataset.tap === 'card') {
        sel.card = Number(el.dataset.card);
        sel.look = view.you;
    }
    return null;
}

export function message({ view, can, who }) {
    if (view.phase === 'end') return `<b>${view.winners.map(who).join('・')}</b>の勝ち`;
    if (!can) return `<b>${who(view.turn)}</b>の番です`;
    if (view.phase === 'draw') return `札を引きます（${view.drawn + 1}枚目）`;
    return view.phase === 'place' ? '1枚を庭に植えます' : '1枚を捨てます';
}

export function hintText(command, view) {
    if (command.type === 'draw') return command.from === -1 ? '山札から引く' : `${view.players[command.from].name}の捨て札を引く`;
    if (command.type === 'place') return `${cardName(command.card)}を光っている枠に植える`;
    return `${cardName(command.card)}を捨てる`;
}

export function sound(before, view) {
    if (!view.last || view.last.seq === before.last?.seq) return null;
    return view.last.type === 'place' ? 'place' : 'shuffle';
}

export function resultRows(view) {
    const rank = (p) => view.result[p.id].score * 100 + view.result[p.id].variety;
    const order = [...view.players].sort((a, b) => rank(b) - rank(a) || a.id - b.id);
    return order.map(p => {
        const r = view.result[p.id];
        const detail = r.scored.map(e => `${SPECIES[e.species]}${e.points}`).join('・');
        return { seat: p.id, place: order.findIndex(q => rank(q) === rank(p)) + 1, detail: `${r.score}点${detail ? `（${detail}）` : ''}` };
    });
}
