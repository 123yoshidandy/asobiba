/**
 * 盤の描き方と、押したときの操作（画面の流れは ui.js）
 * ほかの人の小さな並び・山札と捨て札・自分の並び、の順に描く
 */

import { posName, gridSum } from './game.js';
import { cardHtml } from './art.js';

export const resultNote = '累計の少ない順（少ないほどよい）';

const json = (command) => `data-cmd='${JSON.stringify(command)}'`;
const shown = (grid) => gridSum(grid.map(c => (c?.up ? c : null)));

export const titleArt = () => [-2, null, 5, 12, 0, 5, null, 3, null, 5, 1, null]
    .map(v => cardHtml(v === null ? { up: false } : { v, up: true })).join('');

export const info = (view) => (view.length === 'short' ? '' : `第${view.round}回・`);

// 自分の札の場所ごとに、今できる操作
function slotAction({ view, can, sel }, slot, card) {
    if (!can || !card) return null;
    const hidden = !card.up;
    if (view.phase === 'open') return hidden ? json({ type: 'open', slot }) : null;
    if (view.phase === 'drawn') {
        if (sel.drop) return hidden ? json({ type: 'drop', slot }) : null;
        return json({ type: 'place', slot });
    }
    if (view.phase === 'turn' && sel.take) return json({ type: 'take', slot });
    return null;
}

function myGrid(ctx, player) {
    const { view, hint } = ctx;
    const cells = player.grid.map((card, slot) => {
        const action = slotAction(ctx, slot, card);
        const recommended = hint && hint.slot === slot ? 'recommended' : '';
        const label = `${posName(slot)}：`;
        return cardHtml(card, { tag: card ? 'button' : 'span', label, cls: `${action ? 'pickable' : ''} ${recommended}`, attrs: action ?? 'disabled' });
    }).join('');
    const active = view.phase !== 'end' && view.turn === player.id ? 'active' : '';
    return `<div class="mine-box ${active}"><div class="who"><span class="ellipsis">${ctx.who(player.id)}</span><span>見えている ${shown(player.grid)}・累計 ${player.total}</span></div>
        <div class="grid">${cells}</div></div>`;
}

function miniGrid(ctx, player) {
    const active = ctx.view.phase !== 'end' && ctx.view.turn === player.id ? 'active' : '';
    return `<div class="mini ${active}"><div class="who"><span class="ellipsis">${ctx.who(player.id)}</span><span>${shown(player.grid)}/${player.total}</span></div>
        <div class="grid">${player.grid.map((c, slot) => cardHtml(c, { label: `${posName(slot)}：` })).join('')}</div></div>`;
}

export function renderTable(ctx) {
    const { view, can, sel, hint } = ctx;
    const mine = view.you === null ? null : view.players[view.you];
    const others = view.players.filter(p => p !== mine);
    const turnable = can && view.phase === 'turn';
    const top = view.discardTop;
    const deck = `<div class="pile"><button type="button" class="card back ${turnable ? 'pickable' : ''} ${hint?.type === 'draw' ? 'recommended' : ''}" ${turnable ? json({ type: 'draw' }) : 'disabled'} aria-label="山札（残り${view.deckCount}枚）から引く">${view.deckCount}</button><span>山札</span></div>`;
    const pile = `<div class="pile">${cardHtml(top === null ? null : { v: top, up: true }, {
        tag: 'button', label: '捨て札：', cls: `${turnable ? 'pickable' : ''} ${sel.take ? 'picked' : ''} ${hint?.type === 'take' ? 'recommended' : ''}`, attrs: turnable ? 'data-tap="take"' : 'disabled'
    })}<span>捨て札</span></div>`;
    const drawn = view.hasDrawn
        ? `<div class="pile">${cardHtml(view.drawn === null ? { up: false } : { v: view.drawn, up: true }, { label: '引いた札：', cls: 'picked' })}<span>引いた札</span></div>`
        : '';
    const result = view.lastRound && (view.phase === 'roundEnd' || view.phase === 'end')
        ? `<div class="round-note">第${view.lastRound.round}回：${view.players.map(p => `${ctx.who(p.id)} ${view.lastRound.scores[p.id]}`).join('、')}${view.lastRound.doubled ? `（${ctx.who(view.lastRound.ender)}は2倍）` : ''}</div>`
        : '';
    return `<div class="others">${others.map(p => miniGrid(ctx, p)).join('')}</div>
        <div class="center">${deck}${pile}${drawn}</div>${result}${mine ? myGrid(ctx, mine) : ''}`;
}

export function renderActions({ view, sel, hint }) {
    const mark = (type) => (hint?.type === type ? 'recommended' : '');
    if (view.phase === 'roundEnd') return `<button type="button" class="btn primary ${mark('next')}" ${json({ type: 'next' })}>次の回へ</button>`;
    if (view.phase === 'open') return '<span class="act-label">伏せた札を開いてください</span>';
    if (view.phase === 'turn') {
        return `<button type="button" class="btn primary ${mark('draw')}" ${json({ type: 'draw' })}>山札から引く</button>
            <button type="button" class="btn secondary ${mark('take')}" data-tap="take" aria-pressed="${Boolean(sel.take)}">捨て札を取る</button>`;
    }
    const canDrop = view.players[view.you].grid.some(c => c && !c.up);
    return `<button type="button" class="btn ${sel.drop ? 'secondary' : 'primary'}" data-tap="place" aria-pressed="${!sel.drop}">入れ替える</button>
        <button type="button" class="btn ${sel.drop ? 'primary' : 'secondary'} ${mark('drop')}" data-tap="drop" aria-pressed="${Boolean(sel.drop)}" ${canDrop ? '' : 'disabled'}>捨てて開く</button>`;
}

export function onTap(el, { sel }) {
    if (el.dataset.tap === 'take') sel.take = !sel.take;
    if (el.dataset.tap === 'drop') sel.drop = true;
    if (el.dataset.tap === 'place') sel.drop = false;
    return null;
}

export function message({ view, can, sel, who }) {
    if (view.phase === 'end') return `<b>${view.winners.map(who).join('・')}</b>の勝ち`;
    if (view.phase === 'roundEnd') return 'ラウンドが終わりました';
    if (!can) return `<b>${who(view.turn)}</b>の番です`;
    if (view.phase === 'open') return '伏せた札を2枚まで開きます';
    if (view.phase === 'drawn') return sel.drop ? '開く伏せた札を選んでください' : '引いた札を置く場所を選んでください';
    if (sel.take) return '入れ替える札を選んでください';
    return view.ender === null ? '山札か捨て札を選んでください' : '最後の1回です';
}

// おすすめの手と同じ「選び中」の状態
export const hintSelection = ({ type }) => ({ ...(type === 'take' && { take: true }), ...(type === 'drop' && { drop: true }) });

export function hintText(command) {
    switch (command.type) {
    case 'open': return `${posName(command.slot)}を開く`;
    case 'draw': return '山札から引く';
    case 'take': return `捨て札を取り、${posName(command.slot)}と入れ替える`;
    case 'place': return `${posName(command.slot)}と入れ替える`;
    case 'drop': return `捨てて、${posName(command.slot)}を開く`;
    default: return '次の回へ進む';
    }
}

export function sound(before, view) {
    if (view.round !== before.round) return 'shuffle';
    if (view.logCount === before.logCount && JSON.stringify(view.last) === JSON.stringify(before.last)) return null;
    if (view.phase === 'roundEnd' && before.phase !== 'roundEnd') return 'notify';
    if (view.last?.cleared) return 'gain';
    if (view.last?.type === 'draw') return 'draw';
    return 'place';
}

export function resultRows(view) {
    const order = [...view.players].sort((a, b) => a.total - b.total || a.id - b.id);
    return order.map(p => ({ seat: p.id, place: order.findIndex(q => q.total === p.total) + 1, detail: `${p.total}点` }));
}
