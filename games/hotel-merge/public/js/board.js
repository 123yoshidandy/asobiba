/**
 * 盤の描き方と、押したときの操作（画面の流れは ui.js）
 * 上から、みんなのお金と株・盤・ホテルの札（清算のときは清算の欄）
 */

import { BUY_MAX } from './game.js';
import { HOTELS, SAFE_SIZE, TIER_NAMES, priceOf, playable, analyze, posName } from './hotel.js';
import { badgeHtml, cellHtml, joinsOf } from './art.js';

export const resultNote = 'お金の多い順（株を全部お金にしたあと）';

const json = (command) => `data-cmd='${JSON.stringify(command)}'`;

// タイトルの絵：盤の一部（つきかげは合併されない大きさ）
const SCENE = [
    4, 4, 4, null, 1, 1, null,
    4, 4, 4, null, null, 1, -1,
    4, 4, 4, -1, 2, 2, 2
];
export const titleArt = () => `<div class="scene">${SCENE.map((v, c) => cellHtml(v, c, { size: v === 4 ? SAFE_SIZE : 0, cls: `${joinsOf(SCENE, c, 7)} ${v === null ? 'blank' : ''}` })).join('')}</div>`;

export const info = (view) => `山札${view.bagCount}・`;

const price = (view, h) => priceOf(h, view.sizes[h]);
const cartOf = (sel) => sel.cart ?? HOTELS.map(() => 0);
const cartCount = (cart) => cart.reduce((a, b) => a + b, 0);
const cartCost = (view, cart) => cart.reduce((sum, n, h) => sum + n * price(view, h), 0);

function canBuy({ view, sel }, h) {
    const cart = cartOf(sel);
    return view.sizes[h] >= 2 && view.bank[h] > cart[h] && cartCount(cart) < BUY_MAX && cartCost(view, cart) + price(view, h) <= view.players[view.you].cash;
}

function playersHtml({ view, who }) {
    return view.players.map(p => {
        const shares = p.shares ? p.shares.map((n, h) => (n ? `${HOTELS[h].mark}${n}` : '')).filter(Boolean).join(' ') || '株なし' : '株は秘密';
        return `<div class="who ${view.actors.includes(p.id) ? 'active' : ''}"><div>${who(p.id)}</div><div>${p.cash === null ? '？' : p.cash}</div><div><small>${shares}</small></div></div>`;
    }).join('');
}

function gridHtml(ctx) {
    const { view, can, sel, hint } = ctx;
    const placing = can && view.phase === 'place';
    return view.grid.map((v, c) => {
        const inHand = view.hand.includes(c);
        const pick = placing && inHand && playable(view.grid, c);
        const cls = [joinsOf(view.grid, c), pick ? 'pickable' : inHand && v === null ? 'pickable' : '', sel.cell === c && pick ? 'picked' : '', view.last?.cell === c ? 'last' : '', hint?.cell === c ? 'recommended' : ''].join(' ');
        return cellHtml(v, c, { tag: 'button', cls, size: v === null || v < 0 ? 0 : view.sizes[v], attrs: pick ? `data-tap="cell" data-cell="${c}"` : 'disabled' });
    }).join('');
}

function hotelsHtml(ctx) {
    const { view, can, sel, hint } = ctx;
    const me = view.you === null ? null : view.players[view.you];
    const cart = cartOf(sel);
    return HOTELS.map((hotel, h) => {
        const size = view.sizes[h];
        let attrs = 'disabled';
        if (can && view.phase === 'found' && size === 0) attrs = json({ type: 'found', hotel: h });
        else if (can && view.phase === 'survivor' && view.pending.choices.includes(h)) attrs = json({ type: 'survivor', hotel: h });
        else if (can && view.phase === 'buy' && canBuy(ctx, h)) attrs = `data-tap="buy" data-hotel="${h}"`;
        const recommended = hint && (hint.hotel === h || hint.stocks?.[h] > 0);
        const mine = me ? `<span class="mine">持${me.shares[h]}${cart[h] ? `+${cart[h]}` : ''}</span>` : '';
        const lock = size >= SAFE_SIZE ? '錠' : '';
        return `<button type="button" class="hotel-card ${attrs !== 'disabled' ? 'pickable' : ''} ${recommended ? 'recommended' : ''}" ${attrs}
            aria-label="${hotel.name}ホテル（${TIER_NAMES[hotel.tier]}い格）、${size ? `${size}マス、株価${price(view, h)}` : 'まだない'}、残りの株${view.bank[h]}枚${size >= SAFE_SIZE ? '、合併されない' : ''}">
            ${badgeHtml(h)}<span>${size ? `${size}${lock}` : '－'}</span><span>${size ? price(view, h) : TIER_NAMES[hotel.tier]}</span>${mine || `<small>残${view.bank[h]}</small>`}</button>`;
    }).join('');
}

// 清算で選んでいる枚数（はじめは全部売る）
function settleOf({ view, sel }) {
    const held = view.players[view.you].shares[view.pending.current];
    const trade = sel.trade ?? 0;
    return { held, trade, sell: sel.sell ?? held - trade };
}

function settleHtml(ctx) {
    const { view } = ctx;
    const { current, survivor, sizes } = view.pending;
    const { held, trade, sell } = settleOf(ctx);
    const step = (kind, label, down, up) => `<div class="stepper"><button type="button" data-tap="${kind}" data-step="-1" ${down ? '' : 'disabled'} aria-label="${kind === 'sell' ? '売る' : '替える'}枚数を減らす">−</button><span>${label}</span><button type="button" data-tap="${kind}" data-step="1" ${up ? '' : 'disabled'} aria-label="${kind === 'sell' ? '売る' : '替える'}枚数を増やす">＋</button></div>`;
    return `<div class="settle"><div>${badgeHtml(current)} 持ち株${held}枚 → ${badgeHtml(survivor)} 残り${view.bank[survivor]}枚</div>
        ${step('sell', `売る ${sell}枚（+${sell * priceOf(current, sizes[current])}）`, sell > 0, sell + trade < held)}
        ${step('trade', `替える ${trade}枚 → ${trade / 2}枚`, trade > 0, trade + 2 <= held && trade / 2 < view.bank[survivor])}
        <div>持ち続ける ${held - sell - trade}枚</div></div>`;
}

export function renderTable(ctx) {
    const { view, can } = ctx;
    const bottom = can && view.phase === 'settle' ? settleHtml(ctx) : `<div class="hotels">${hotelsHtml(ctx)}</div>`;
    return `<div class="players">${playersHtml(ctx)}</div><div class="grid">${gridHtml(ctx)}</div>${bottom}`;
}

export function renderActions(ctx) {
    const { view, sel } = ctx;
    if (view.phase === 'place') {
        const ok = sel.cell !== undefined && view.hand.includes(sel.cell);
        return `<button type="button" class="btn primary" ${ok ? json({ type: 'place', cell: sel.cell }) : 'disabled'}>ここに置く</button>`;
    }
    if (view.phase === 'buy') {
        const cart = cartOf(sel);
        const count = cartCount(cart);
        return `<button type="button" class="btn secondary" data-tap="clear" ${count ? '' : 'disabled'}>選び直す</button>
            <button type="button" class="btn primary" ${json({ type: 'buy', stocks: cart })}>${count ? `${count}枚買う（${cartCost(view, cart)}）` : '買わずに終える'}</button>`;
    }
    if (view.phase === 'settle') {
        const { sell, trade } = settleOf(ctx);
        return `<button type="button" class="btn primary" ${json({ type: 'settle', sell, trade })}>これで決める</button>`;
    }
    return '<span class="act-label">ホテルの札を押して選びます</span>';
}

export function onTap(el, ctx) {
    const { sel } = ctx;
    const { tap } = el.dataset;
    if (tap === 'cell') sel.cell = Number(el.dataset.cell);
    else if (tap === 'clear') delete sel.cart;
    else if (tap === 'buy') {
        const cart = [...cartOf(sel)];
        cart[Number(el.dataset.hotel)]++;
        sel.cart = cart;
    } else {
        const now = settleOf(ctx);
        const step = Number(el.dataset.step);
        if (tap === 'sell') {
            sel.sell = now.sell + step;
            sel.trade = now.trade;
        } else {
            sel.trade = now.trade + step * 2;
            sel.sell = Math.min(now.sell, now.held - sel.trade);
        }
    }
    return null;
}

const PLACE_NOTE = { lone: '土地だけ', grow: 'ホテルが大きくなる', found: 'ホテルが建つ', merge: '合併が起きる' };

export function message({ view, can, sel, who }) {
    if (view.phase === 'end') return `<b>${view.winners.map(who).join('・')}</b>の勝ち`;
    if (!can) return `<b>${who(view.actors[0])}</b>の番です`;
    if (view.phase === 'place') {
        if (sel.cell !== undefined && view.hand.includes(sel.cell)) return `${posName(sel.cell)}：${PLACE_NOTE[analyze(view.grid, sel.cell).type]}`;
        return '光る土地を1つ選んでください';
    }
    if (view.phase === 'found') return '建てるホテルを選んでください';
    if (view.phase === 'survivor') return '残すホテルを選んでください';
    if (view.phase === 'settle') return `${HOTELS[view.pending.current].name}の株をどうしますか`;
    const cart = cartCount(cartOf(sel));
    if (view.sizes && !view.sizes.some((_, h) => canBuy({ view, sel }, h))) {
        return cart ? `これ以上は足せません。「${cart}枚買う」で決めてください` : '買える株はありません。「買わずに終える」を押してください';
    }
    // この番に土地を置いていなければ、置ける札がなかった
    if (view.last && view.last.seat !== view.turn) return '置ける土地がないので、株を買うだけです';
    return `株を3枚まで（札を押して足す）`;
}

export function hintText(command) {
    if (command.type === 'place') return `${posName(command.cell)}に置く`;
    if (command.type === 'found') return `${HOTELS[command.hotel].name}を建てる`;
    if (command.type === 'survivor') return `${HOTELS[command.hotel].name}を残す`;
    if (command.type === 'settle') return `売る${command.sell}枚・替える${command.trade}枚`;
    const list = command.stocks.map((n, h) => (n ? `${HOTELS[h].name}${n}枚` : '')).filter(Boolean);
    return list.length ? `${list.join('・')}を買う` : '買わずに終える';
}

export function sound(before, view) {
    if (view.logCount === before.logCount) return null;
    if (view.last?.n === before.last?.n) return 'draw';
    return view.last.type === 'place' ? 'place' : view.last.type === 'buy' ? 'draw' : 'gain';
}

export function resultRows(view) {
    const order = [...view.players].sort((a, b) => b.total - a.total || a.id - b.id);
    return order.map(p => ({ seat: p.id, place: order.findIndex(q => q.total === p.total) + 1, detail: p.final ? `${p.total}＝${p.final.cash}＋配当${p.final.bonus}＋株${p.final.stock}` : `お金 ${p.total}` }));
}

