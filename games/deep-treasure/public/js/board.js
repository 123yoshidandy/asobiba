/**
 * 盤の描き方と、押したときの操作（画面の流れは ui.js）
 * ほかの人・探りでめくった札・並んだ人物・評定の場・自分の手持ち、の順に描く
 */

import { DIVE_MAX } from './game.js';
import { TRIBES, POWERS, lordById } from './lords.js';
import { cardHtml, tribeMark } from './art.js';

export const resultNote = '点の多い順（人物・仲間・真珠の合計）';

const json = (command) => `data-cmd='${JSON.stringify(command)}'`;

export const titleArt = () => [[0, 3], [1, 5], [2, 2], [3, 4]].map(([t, v]) => cardHtml({ t, v })).join('');

export const info = (view) => (view.closing ? '最後の回・' : '');

const values = (hand, t) => hand.filter(c => c.t === t).map(c => c.v).sort((a, b) => b - a);
const summary = (hand) => TRIBES.map((_, t) => `<span>${tribeMark(t)}${values(hand, t).join('') || '-'}</span>`).join('');

function lordButton(ctx, { id, pay }) {
    const { view, can, sel, hint } = ctx;
    const lord = lordById(id);
    const mine = can && view.phase === 'turn';
    const marks = `${hint?.id === id ? 'recommended' : ''} ${sel.lord === id ? 'picked' : ''} ${mine && pay ? 'pickable' : ''}`;
    const cost = view.you === null ? lord.cost : lord.cost - (view.players[view.you].lords.some(other => lordById(other).power === 'ease') ? 2 : 0);
    return `<button type="button" class="lord ${marks}" data-tap="lord" data-id="${id}" ${mine ? '' : 'disabled'}>
        <span class="lord-name">${tribeMark(lord.tribe)}<span class="ellipsis">${lord.name}</span><b>${lord.points}点</b></span>
        <span class="lord-cost">合計${cost}・${lord.kinds}部族${mine && pay ? '・招ける' : ''}</span>
        <span class="lord-power">${lord.power ? POWERS[lord.power] : '力なし'}</span></button>`;
}

export function renderTable(ctx) {
    const { view, can, sel, hint } = ctx;
    const me = view.you === null ? null : view.players[view.you];
    const actor = view.actors[0];
    const others = view.players.filter(p => p !== me).map(p => `<div class="seat ${p.id === actor ? 'active' : ''}">
        <div class="who"><span class="ellipsis">${ctx.who(p.id)}</span><span class="score"><span>人<i>物</i>${p.lords.length}</span><i>・</i><span><i>真</i>珠${p.pearls}</span><i>・</i><span>${p.score.total}点</span></span></div>
        <div class="tribes">${summary(p.hand)}</div></div>`).join('');
    const dive = view.dive
        ? `<div class="dive">${cardHtml(view.dive.card, { cls: 'big' })}<span>${ctx.who(view.turn)}の探り ${view.dive.count}/${DIVE_MAX}枚目${view.phase === 'offer' ? `・${ctx.who(actor)}が買うか考え中` : ''}</span></div>` : '';
    const council = view.council.map((pile, t) => {
        const open = can && view.phase === 'turn' && pile.length > 0;
        const list = [...pile].sort((a, b) => b - a).join('');
        return `<button type="button" class="council ${open ? 'pickable' : ''} ${sel.tribe === t ? 'picked' : ''} ${hint?.tribe === t ? 'recommended' : ''}" data-tap="council" data-tribe="${t}" ${open ? '' : 'disabled'} aria-label="${TRIBES[t].name}の評定の場 ${pile.length}枚">
            ${tribeMark(t)}<span class="ellipsis">${list || '-'}</span></button>`;
    }).join('');
    const mine = me ? `<div class="seat mine ${me.id === actor ? 'active' : ''}">
        <div class="who"><span class="ellipsis">${ctx.who(me.id)}</span><span>人物${me.lords.length}/${view.goal}・真珠${me.pearls}・${me.score.total}点</span></div>
        <div class="tribes">${summary(me.hand)}</div>
        ${me.lords.length ? `<div class="joined">${me.lords.map(id => `<span>${tribeMark(lordById(id).tribe)}${lordById(id).name}</span>`).join('')}</div>` : ''}</div>` : '';
    return `<div class="others">${others}</div>${dive}
        <div class="market">${view.market.map(m => lordButton(ctx, m)).join('')}</div>
        <div class="caption">評定の場（仲間の山）・山札${view.deckCount}枚</div>
        <div class="councils">${council}</div>${mine}`;
}

export function renderActions({ view, sel, hint }) {
    const mark = (type) => (hint?.type === type ? 'recommended' : '');
    const button = (command, label, kind = 'primary', disabled = false) => `<button type="button" class="btn ${kind} ${mark(command.type)}" ${json(command)} ${disabled ? 'disabled' : ''}>${label}</button>`;
    const me = view.players[view.you];
    if (view.phase === 'offer') {
        return button({ type: 'buy' }, `買う（真珠${view.dive.price}）`) + button({ type: 'pass' }, '見送る', 'secondary');
    }
    if (view.phase === 'decide') {
        const end = view.dive.count >= DIVE_MAX;
        const first = view.dive.card.t === null
            ? button({ type: 'fight' }, `追い払う（真珠+${Math.min(view.dive.count, 3)}）`)
            : button({ type: 'take' }, me ? 'もらう' : '');
        return first + button({ type: 'dive' }, 'さらに探る', 'secondary', end);
    }
    let second = '';
    const picked = view.market.find(m => m.id === sel.lord);
    if (picked) second = button({ type: 'recruit', id: picked.id }, '招く', 'primary', !picked.pay);
    else if (sel.tribe !== undefined) second = button({ type: 'council', tribe: sel.tribe }, '引き取る');
    return button({ type: 'dive' }, '深く探る', second ? 'secondary' : 'primary') + second;
}

export function onTap(el, { sel }) {
    if (el.dataset.tap === 'lord') {
        sel.lord = Number(el.dataset.id);
        delete sel.tribe;
    } else {
        sel.tribe = Number(el.dataset.tribe);
        delete sel.lord;
    }
    return null;
}

export function message({ view, can, sel, who }) {
    if (view.phase === 'end') return `<b>${view.winners.map(who).join('・')}</b>の勝ち`;
    if (!can) return `<b>${who(view.actors[0])}</b>の番です`;
    if (view.phase === 'offer') return 'この札を買いますか';
    if (view.phase === 'decide' && view.dive.count >= DIVE_MAX) {
        return view.dive.card.t === null ? `${DIVE_MAX}枚目は怪物。追い払うだけです` : `${DIVE_MAX}枚目で終わり。もらって真珠+1`;
    }
    if (view.phase === 'decide') return view.dive.card.t === null ? '怪物です。追い払うか、奥へ進むか' : 'もらうか、評定の場へ流してさらに探るか';
    const picked = view.market.find(m => m.id === sel.lord);
    if (picked) {
        if (!picked.pay) return '仲間か真珠が足りません';
        const hand = view.players[view.you].hand;
        const cards = picked.pay.cards.map(i => `${TRIBES[hand[i].t].mark}${hand[i].v}`).join(' ');
        return `払う：${cards}${picked.pay.pearls ? `＋真珠${picked.pay.pearls}` : ''}`;
    }
    return '探る・評定の場を引き取る・人物を招く';
}

export function hintText(command) {
    switch (command.type) {
    case 'recruit': return `${lordById(command.id).name}を招く`;
    case 'council': return `${TRIBES[command.tribe].name}の評定の場を引き取る`;
    case 'take': return 'この札をもらう';
    case 'fight': return '怪物を追い払う';
    case 'buy': return 'この札を買う';
    case 'pass': return '見送る';
    default: return '探る';
    }
}

export function sound(before, view) {
    if (view.logCount === before.logCount) return null;
    if (view.last?.type === 'recruit' || view.last?.type === 'fight') return 'gain';
    if (view.last?.type === 'dive') return view.dive?.card.t === null ? 'notify' : 'draw';
    return 'place';
}

export function resultRows(view) {
    const key = (p) => p.total * 100 + p.pearls;
    const order = [...view.players].sort((a, b) => key(b) - key(a) || a.id - b.id);
    return order.map(p => ({ seat: p.id, place: order.findIndex(q => key(q) === key(p)) + 1, detail: `${p.total}点（人物${p.score.lords}+仲間${p.score.allies}+真珠${p.score.pearls}）` }));
}
