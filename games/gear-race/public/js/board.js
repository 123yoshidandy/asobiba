/**
 * 盤の描き方と、押したときの操作（画面の流れは ui.js）
 * 上から、車の状態・コース・ギア・手札
 */

import { HEAT, canShift, needCards } from './game.js';
import { LAP, TRACKS, nextCorner } from './track.js';
import { outcome } from './cpu-player.js';
import { carHtml, trackHtml, sceneHtml } from './art.js';

export const resultNote = '進んだ距離の順';

const json = (command) => `data-cmd='${JSON.stringify(command)}'`;

export const titleArt = () => sceneHtml();

export const info = (view) => `${TRACKS[view.course].name}・${view.turns + 1}番・`;

const lapOf = (view, p) => Math.min(view.laps, Math.floor(p.progress / LAP) + 1);

// 選んでいるギアと札
function planOf({ view, sel }) {
    const me = view.players[view.you];
    const gear = sel.gear ?? me.gear;
    const cards = (sel.cards ?? []).map(i => view.hand[i]);
    return { gear, cards, need: needCards(gear, view.hand) };
}

export function renderTable(ctx) {
    const { view, can, sel, hint, who } = ctx;
    const players = view.order.map(id => view.players[id]).map(p => `<div class="who ${view.phase !== 'end' && !p.ready ? 'active' : ''}">
        <div>${carHtml(p.id, '', p.name)} ${who(p.id)}</div><div>ギア${p.gear} 熱${p.engine}</div><div><small>${lapOf(view, p)}周 ${p.progress}/${view.goal}${p.ready && view.phase !== 'end' ? ' 済' : ''}</small></div></div>`).join('');
    let aim = null;
    if (can) {
        const plan = planOf(ctx);
        if (plan.cards.length) aim = outcome(view, plan).to;
    }
    const track = trackHtml(view.course, view.players, aim, view.phase === 'end' ? null : view.you);
    if (view.you === null) return `<div class="players">${players}</div>${track}`;
    const me = view.players[view.you];
    const chosen = can ? planOf(ctx).gear : me.gear;
    const gears = [1, 2, 3, 4].map(g => {
        const ok = can && canShift(me.gear, g, me.engine);
        const cost = Math.abs(g - me.gear) === 2 ? '（熱1）' : g === 1 ? '冷2' : g === 2 ? '冷1' : '';
        return `<button type="button" class="gear ${chosen === g ? 'picked' : ''} ${hint?.gear === g ? 'recommended' : ''}" data-tap="gear" data-gear="${g}" aria-pressed="${chosen === g}" ${ok ? '' : 'disabled'} aria-label="ギア${g}${cost}">ギア${g}<small>${cost}</small></button>`;
    }).join('');
    const want = hint ? [...hint.cards] : [];
    const hand = view.hand.map((card, i) => {
        const picked = can && sel.cards?.includes(i);
        const at = card === HEAT ? -1 : want.indexOf(card);
        if (at >= 0) want.splice(at, 1);
        return `<button type="button" class="card ${card === HEAT ? 'heat' : ''} ${picked ? 'picked' : ''} ${at >= 0 ? 'recommended' : ''}" data-tap="card" data-card="${i}" aria-pressed="${!!picked}" aria-label="${card === HEAT ? '熱の札（出せない）' : `速さ${card}の札`}" ${can && card !== HEAT ? '' : 'disabled'}>${card === HEAT ? '熱' : card}</button>`;
    }).join('');
    return `<div class="players">${players}</div>${track}<div class="gears">${gears}</div><div class="hand">${hand}</div>`;
}

export function renderActions(ctx) {
    const plan = planOf(ctx);
    const lack = plan.need - plan.cards.length;
    if (lack > 0) return `<button type="button" class="btn primary" disabled>札をあと${lack}枚</button>`;
    const r = outcome(ctx.view, plan);
    return `<button type="button" class="btn primary" ${json({ type: 'plan', gear: plan.gear, cards: plan.cards })}>出発（速さ${r.speed}${r.heat ? `・熱${r.heat}` : ''}${r.spin ? '・スピン' : ''}）</button>`;
}

export function onTap(el, ctx) {
    const { sel, view } = ctx;
    const { tap } = el.dataset;
    if (tap === 'gear') sel.gear = Number(el.dataset.gear);
    else {
        const i = Number(el.dataset.card);
        const list = sel.cards ?? [];
        sel.cards = list.includes(i) ? list.filter(x => x !== i) : [...list, i];
    }
    // ギアより多く選んだら、古いほうから外す
    const need = planOf({ view, sel }).need;
    if (sel.cards?.length > need) sel.cards = sel.cards.slice(sel.cards.length - need);
    return null;
}

export function message(ctx) {
    const { view, can, who } = ctx;
    if (view.phase === 'end') return `<b>${view.winners.map(who).join('・')}</b>の勝ち`;
    if (!can) return view.you === null ? '全員がギアと札を決めています' : 'ほかの車が決めるのを待っています';
    const next = nextCorner(view.course, view.players[view.you].progress);
    return `次の角まで${next.distance - 1}マス、限り<b>${next.limit}</b>`;
}

export function hintText(command) {
    return `ギア${command.gear}で ${command.cards.length ? command.cards.join('と') : '札なし'}`;
}

export function sound(before, view) {
    if (view.logCount === before.logCount) return null;
    const mine = view.last?.moves.find(m => m.seat === view.you);
    return mine?.spin ? 'error' : mine?.slip ? 'gain' : 'place';
}

export function resultRows(view) {
    return view.order.map((seat, i) => ({ seat, place: i + 1, detail: `${view.players[seat].progress}マス・熱の残り${view.players[seat].engine}` }));
}
