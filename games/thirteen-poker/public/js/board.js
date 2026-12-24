/**
 * 場と操作の欄の描き方（DOM の文字列を作る）と、札を段に置く操作（並べ途中の手 sel = { rows, picked }）
 */

import { cardHtml } from './art.js';
import { ROWS, DECK, handName, foulReason } from './hands.js';

export const emptyArrange = () => ({ rows: [[], [], []], picked: [] });

const rowOf = (sel, card) => sel.rows.findIndex(row => row.includes(card));
const placed = (sel) => sel.rows.flat().length;
const complete = (sel) => sel.rows.every((row, i) => row.length === ROWS[i].size);

// 札を押す：選ぶ・外す。段の札がからむ2枚目は、入れ替え
export function pickCard(sel, card) {
    if (sel.picked.includes(card)) {
        sel.picked = sel.picked.filter(c => c !== card);
        return;
    }
    const [first] = sel.picked;
    const from = first === undefined ? -1 : rowOf(sel, first);
    const to = rowOf(sel, card);
    if (sel.picked.length !== 1 || from === to) {
        sel.picked.push(card);
        return;
    }
    if (from >= 0) sel.rows[from][sel.rows[from].indexOf(first)] = card;
    if (to >= 0) sel.rows[to][sel.rows[to].indexOf(card)] = first;
    sel.picked = [];
}

// 選んだ札を段へ移す（-1 は手札に戻す）。残りが1つの段にちょうど入るときは、そこへ入れる
export function moveTo(sel, hand, target) {
    const moving = sel.picked.filter(card => rowOf(sel, card) !== target);
    const room = target < 0 ? moving.length : ROWS[target].size - sel.rows[target].length;
    const moved = moving.slice(0, room);
    sel.rows = sel.rows.map(row => row.filter(card => !moved.includes(card)));
    sel.picked = [];
    if (target < 0 || !moved.length) return;
    sel.rows[target].push(...moved);
    const open = sel.rows.map((row, i) => (row.length < ROWS[i].size ? i : -1)).filter(i => i >= 0);
    const rest = hand.filter(card => rowOf(sel, card) < 0);
    if (open.length === 1 && rest.length === ROWS[open[0]].size - sel.rows[open[0]].length) sel.rows[open[0]].push(...rest);
}

const sorted = (cards) => [...cards].sort((a, b) => DECK.indexOf(b) - DECK.indexOf(a));
const signed = (n) => (n > 0 ? `+${n}` : String(n));

function rowsHtml(rows, { sel = null, rec = false } = {}) {
    return ROWS.map((def, i) => {
        const cards = rows[i];
        const slots = Array.from({ length: def.size }, (_, n) => (cards[n]
            ? cardHtml(cards[n], { cls: sel?.picked.includes(cards[n]) ? 'picked' : '' })
            : `<button type="button" class="slot" ${sel ? `data-row="${i}"` : 'disabled'} aria-label="${def.name}の段に置く"></button>`)).join('');
        const name = cards.length === def.size ? handName(cards) : `あと${def.size - cards.length}枚`;
        const head = sel ? `<button type="button" class="r-head" data-row="${i}">` : '<div class="r-head">';
        return `<div class="arow ${rec ? 'recommended' : ''}">${head}<b>${def.name}</b><span>${name}</span>${sel ? '</button>' : '</div>'}<div class="slots">${slots}</div></div>`;
    }).join('');
}

function resultHtml(ctx) {
    const { view, who } = ctx;
    const { rows, delta, pairs } = view.result;
    const blocks = view.players.map(p => `<div class="res ${view.you === p.id ? 'mine' : ''}"><div class="res-head"><span class="res-name">${who(p.id)}</span><b>${signed(delta[p.id])}</b></div>${rows[p.id]
        .map((cards, i) => `<div class="res-row" role="img" aria-label="${ROWS[i].name}：${handName(cards)}">${sorted(cards).map(c => cardHtml(c, { cls: 'xs' })).join('')}</div><div class="res-hand">${handName(cards)}</div>`).join('')}</div>`).join('');
    const lines = pairs.map(pair => {
        // 自分がいる組は、自分の側から見せる
        const flip = pair.b === view.you;
        const [a, b] = flip ? [pair.b, pair.a] : [pair.a, pair.b];
        const k = flip ? -1 : 1;
        const marks = pair.rows.map((s, i) => `${ROWS[i].name}${s * k > 0 ? '○' : s ? '×' : '△'}`).join(' ');
        return `<li><span class="p-names">${who(a)} 対 ${who(b)}</span><span class="p-marks">${marks}${pair.sweep ? ' 全勝' : ''}</span><b>${signed(pair.points * k)}</b></li>`;
    }).join('');
    return `<div class="results">${blocks}</div><ul class="pairs">${lines}</ul>`;
}

export function renderTable(ctx) {
    const { view, sel, cover, hint, who } = ctx;
    const chips = view.players.map(p => {
        const state = view.phase === 'end' ? '' : view.phase === 'set' ? (p.done ? '決定' : '考え中') : p.done ? '次へ済' : '';
        return `<div class="who ${view.actors.includes(p.id) ? 'active' : ''}"><div>${who(p.id)}</div><div class="w-score">${p.score}<small> ${state}</small></div></div>`;
    }).join('');
    let body;
    if (cover) body = `<div class="handoff"><p><b>${who(view.you)}</b>の番です。端末を渡してください。</p><button type="button" class="btn primary" data-act="handoff">手札を見る</button></div>`;
    else if (view.result) body = resultHtml(ctx);
    else if (ctx.can && view.phase === 'set') {
        const rest = sorted(view.hand.filter(card => rowOf(sel, card) < 0));
        body = `${rowsHtml(sel.rows, { sel, rec: Boolean(hint) })}<div class="hand-area">${rest.map(c => cardHtml(c, { cls: sel.picked.includes(c) ? 'picked' : '' })).join('')}</div>`;
    } else if (view.mine) body = rowsHtml(view.mine);
    else body = '<div class="handoff"><p>みんなが手札を並べています</p></div>';
    return `<div class="players">${chips}</div>${body}`;
}

export const isFoul = ({ view, sel, can }) => can && view.phase === 'set' && complete(sel) && Boolean(foulReason(sel.rows));

export function message(ctx) {
    const { view, sel, can, cover } = ctx;
    if (view.phase === 'end') return '終わりました';
    if (view.phase === 'show') return can ? '点を確かめたら「次へ」' : 'ほかの人を待っています';
    if (cover || !can) return view.mine ? '決定しました' : '前は3枚、中と後は5枚ずつ';
    if (complete(sel)) return foulReason(sel.rows) ?? 'よければ「決定」';
    return placed(sel) ? '札を選んで段を押すと置けます' : '後ほど強く：札を選び、段を押して置きます';
}

export function renderActions(ctx) {
    const { view, sel, hint } = ctx;
    if (view.phase === 'show') return '<button type="button" class="btn primary" data-cmd=\'{"type":"next"}\'>次へ</button>';
    const ok = complete(sel) && !foulReason(sel.rows);
    return `<button type="button" class="btn secondary" data-act="clear">戻す</button><button type="button" class="btn secondary" data-act="auto">おまかせ</button><button type="button" class="btn primary ${hint ? 'recommended' : ''}" data-act="set" ${ok ? '' : 'disabled'}>決定</button>`;
}

export const resultRows = (view) => [...view.players].sort((a, b) => b.score - a.score)
    .map(p => ({ seat: p.id, place: 1 + view.players.filter(o => o.score > p.score).length, detail: `合計 ${signed(p.score)}点` }));
