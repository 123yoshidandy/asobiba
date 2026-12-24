/**
 * 盤の描き方と、押したときの操作（画面の流れは ui.js）
 * 上から、みんなの成績・流行・市場・自分の水そう
 */

import { ROUNDS, MAX_TANKS, PRICE, FEED, POSTER, SOLO_TARGET } from './game.js';
import { SPECIES, THEMES, WATER_NAMES, refusal, waterUsed, showOf, foodOf } from './fish.js';
import { fishHtml, fishLabel, gaugeHtml } from './art.js';

export const resultNote = '評判の多い順';

const json = (command) => `data-cmd='${JSON.stringify(command)}'`;

// タイトルの絵：海の水そうと川の水そう
export const titleArt = () => [['salt', [6, 8, 9]], ['fresh', [2, 3, 0]]].map(([water, ids]) => `<div class="scene ${water}">${ids.map(id => fishHtml(id)).join('')}</div>`).join('');

export const info = (view) => `営業${view.round}/${ROUNDS}・`;

export const resultTitle = (view) => (view.players.length === 1 ? (view.winners.length ? '成功！' : 'もう一歩') : null);

const needOf = (player) => player.tanks.reduce((sum, t) => sum + t.fish.reduce((a, id) => a + foodOf(id), 0), 0);

function playersHtml({ view, who }) {
    return view.players.map(p => `<div class="who ${view.actors.includes(p.id) ? 'active' : ''}"><div>${who(p.id)}</div>
        <div>評判${p.reputation}${view.players.length === 1 ? `/${SOLO_TARGET}` : ''}</div>
        <div>金${p.coins} えさ${p.food}/${needOf(p)}</div></div>`).join('');
}

export function renderTable(ctx) {
    const { view, can, sel, hint } = ctx;
    const me = view.players[view.you ?? view.turn];
    const theme = THEMES[view.theme];
    const next = view.nextTheme ? `<small>　次は${THEMES[view.nextTheme].name}</small>` : '';
    const chosen = can && sel.slot !== undefined ? view.market[sel.slot] : undefined;
    const market = view.market.map((id, slot) => {
        const s = SPECIES[id];
        return `<button type="button" class="pick ${sel.slot === slot ? 'picked' : ''} ${hint?.type === 'buy' && hint.slot === slot ? 'recommended' : ''} ${can && s.cost > me.coins ? 'poor' : ''}" data-tap="slot" data-slot="${slot}" aria-pressed="${sel.slot === slot}" aria-label="${fishLabel(id)}、値段${s.cost}" ${can ? '' : 'disabled'}>
            ${fishHtml(id)}<span>${WATER_NAMES[s.water]}${s.predator ? '・肉' : ''} 大${s.size}</span><span>人気${s.appeal}</span><span>金${s.cost}</span></button>`;
    }).join('');
    const tanks = me.tanks.map((tank, t) => {
        const open = chosen !== undefined && !refusal(tank, chosen) && SPECIES[chosen].cost <= me.coins;
        const why = chosen !== undefined && !open ? refusal(tank, chosen) ?? 'お金が足りません' : '';
        let button = '';
        if (open) button = `<button type="button" class="put ${hint?.type === 'buy' && hint.tank === t ? 'recommended' : ''}" ${json({ type: 'buy', slot: sel.slot, tank: t })}>ここに入れる</button>`;
        else if (can && chosen === undefined && !tank.widened) button = `<button type="button" class="${hint?.type === 'widen' && hint.tank === t ? 'recommended' : ''}" ${json({ type: 'widen', tank: t })} ${me.coins >= PRICE.widen ? '' : 'disabled'} aria-label="水そう${t + 1}を広げる（${PRICE.widen}）">広げる ${PRICE.widen}</button>`;
        const kind = tank.fish.length ? SPECIES[tank.fish[0]].water : 'empty';
        const water = WATER_NAMES[kind] ?? '空';
        const fish = tank.fish.map((id, i) => fishHtml(id, {
            tag: 'button', cls: sel.out === `${t}:${i}` ? 'picked' : '',
            attrs: can ? `data-tap="fish" data-at="${t}:${i}"` : 'disabled'
        })).join('');
        return `<div class="tank ${kind} ${open ? 'open' : ''}"><div class="tank-head"><span class="tank-info"><span>水そう${t + 1}（${water}）水${waterUsed(tank)}/${tank.size}</span>${why ? `<span class="why">${why}</span>` : gaugeHtml(tank)}</span>${button}</div><div class="tank-fish">${fish}</div></div>`;
    }).join('');
    const add = me.tanks.length < MAX_TANKS
        ? `<button type="button" class="tank new ${hint?.type === 'tank' ? 'recommended' : ''}" ${json({ type: 'tank' })} ${can && me.coins >= PRICE.tank ? '' : 'disabled'}>＋ 水そうを増やす（${PRICE.tank}）</button>` : '';
    return `<div class="players">${playersHtml(ctx)}</div>
        <div class="theme">流行：<b>${theme.name}</b>（${theme.note}）${next}</div>
        <div class="market">${market}</div><div class="tanks">${tanks}${add}</div>`;
}

export function renderActions(ctx) {
    const { view, sel, hint } = ctx;
    const me = view.players[view.you];
    if (sel.out !== undefined) {
        const [tank, index] = sel.out.split(':').map(Number);
        const id = me.tanks[tank]?.fish[index];
        if (id !== undefined) {
            return `<button type="button" class="btn secondary" data-tap="cancel">やめる</button>
                <button type="button" class="btn danger" ${json({ type: 'release', tank, index })}>${SPECIES[id].name}を放す +${Math.floor(SPECIES[id].cost / 2)}</button>`;
        }
    }
    return `<button type="button" class="btn secondary ${hint?.type === 'feed' ? 'recommended' : ''}" ${json({ type: 'feed' })} ${me.coins >= PRICE.feed ? '' : 'disabled'}>えさ+${FEED}（${PRICE.feed}）</button>
        <button type="button" class="btn secondary ${hint?.type === 'poster' ? 'recommended' : ''}" ${json({ type: 'poster' })}>ポスター金+${POSTER}</button>`;
}

export function onTap(el, { sel }) {
    const { tap } = el.dataset;
    const slot = sel.slot;
    delete sel.slot;
    delete sel.out;
    if (tap === 'slot' && slot !== Number(el.dataset.slot)) sel.slot = Number(el.dataset.slot);
    else if (tap === 'fish') sel.out = el.dataset.at;
    return null;
}

export function message({ view, can, sel, who }) {
    if (view.phase === 'end') {
        if (view.players.length === 1) return `評判<b>${view.players[0].reputation}</b>（目標${SOLO_TARGET}）`;
        return `<b>${view.winners.map(who).join('・')}</b>の勝ち`;
    }
    if (!can) return `<b>${who(view.turn)}</b>の番です`;
    if (sel.slot !== undefined) return '入れる水そうを選んでください';
    const me = view.players[view.you];
    const now = showOf(me.tanks, me.food, view.theme);
    return `あと<b>${view.left}</b>回。今の人気${now.appeal}${now.hungry.length ? `（えさ不足${now.hungry.length}匹）` : ''}`;
}

export function hintText(command, view) {
    if (command.type === 'buy') return `${SPECIES[view.market[command.slot]].name}を水そう${command.tank + 1}へ`;
    if (command.type === 'feed') return 'えさを買う';
    if (command.type === 'tank') return '水そうを増やす';
    if (command.type === 'widen') return `水そう${command.tank + 1}を広げる`;
    return 'ポスターを配る';
}

export function sound(before, view) {
    if (view.logCount === before.logCount) return null;
    if (view.round !== before.round) return 'gain';
    return view.last?.type === 'buy' ? 'place' : 'draw';
}

export function resultRows(view) {
    const order = [...view.players].sort((a, b) => b.reputation - a.reputation || b.coins - a.coins || a.id - b.id);
    return order.map(p => ({
        seat: p.id, place: order.findIndex(q => q.reputation === p.reputation && q.coins === p.coins) + 1,
        detail: `評判${p.reputation}・お金${p.coins}・魚${p.tanks.reduce((sum, t) => sum + t.fish.length, 0)}匹`
    }));
}
