/**
 * 盤と操作の欄の描き方（DOM の文字列を作るだけ）。盤のマスを押すと、真ん中に詳しい内容が出る
 */

import { SQUARES, GROUPS, STOP_RENT, MAX_HOUSES, isOwnable, rentOf, groupSquares } from './town.js';
import { OFFER_RATES } from './game.js';
import { cellHtml, dieHtml, pawnHtml } from './art.js';

const data = (command) => `data-cmd='${JSON.stringify(command)}'`;
const button = (label, command, { cls = 'secondary', off = false, rec = false } = {}) =>
    `<button type="button" class="btn ${cls} ${rec ? 'recommended' : ''}" ${data(command)} ${off ? 'disabled' : ''}>${label}</button>`;
const same = (a, b) => a && b && Object.keys(b).every(k => a[k] === b[k]);

// ---- 見てよい盤から分かること ----

const groupFull = (view, seat, group) => groupSquares(group).every(i => view.owner[i] === seat);
const tradable = (view, i) => isOwnable(i) && view.owner[i] !== null
    && (SQUARES[i].type === 'stop' || groupSquares(SQUARES[i].group).every(j => view.houses[j] === 0));
const offerCash = (i, rate) => Math.round(SQUARES[i].price * rate / 10) * 10;
const canBuild = (view, seat, i) => SQUARES[i].type === 'land' && view.owner[i] === seat && groupFull(view, seat, SQUARES[i].group)
    && view.houses[i] < MAX_HOUSES && view.players[seat].cash >= GROUPS[SQUARES[i].group].build;
const canSell = (view, seat, i) => isOwnable(i) && view.owner[i] === seat
    && (view.houses[i] > 0 || SQUARES[i].type === 'stop' || groupSquares(SQUARES[i].group).every(j => view.houses[j] === 0));
const saleValue = (view, i) => (view.houses[i] ? GROUPS[SQUARES[i].group].build / 2 : SQUARES[i].price / 2);

// 押していないときに、真ん中に出すマス
export function focusSquare(ctx) {
    const { view, sel, hint } = ctx;
    if (sel.square !== undefined) return sel.square;
    if (hint?.square !== undefined) return hint.square;
    if (view.offer) return view.offer.square;
    return view.players[view.turn].at;
}

function detail(ctx, i) {
    const { view, can, sel, hint, who } = ctx;
    const s = SQUARES[i];
    const lines = [`<div class="d-name">${s.type === 'land' ? `<span class="dot" style="background:${GROUPS[s.group].color}"></span>` : ''}${s.name}</div>`];
    const buttons = [];
    if (!isOwnable(i)) lines.push(`<div>${s.type === 'fee' ? `${s.note}（${s.fee}）` : s.note}</div>`);
    else {
        const owner = view.owner[i];
        lines.push(`<div>値段 ${s.price}・${owner === null ? '空き地' : `${who(owner)}の土地`}</div>`);
        if (s.type === 'stop') lines.push(`<div>家賃 1つ${STOP_RENT[0]}・2つ${STOP_RENT[1]}</div>`);
        else {
            lines.push(`<div>家賃 ${rentOf(i, 0)}・そろうと${rentOf(i, 1)}</div>`);
            lines.push(`<div>▲ ${rentOf(i, 2)}／${rentOf(i, 3)}／${rentOf(i, 4)}（建築${GROUPS[s.group].build}）</div>`);
        }
        const seat = view.you;
        if (can && view.phase === 'roll' && owner === seat && canBuild(view, seat, i)) buttons.push(button('建てる', { type: 'build', square: i }, { rec: same(hint, { type: 'build', square: i }) }));
        if (can && view.phase === 'pay' && canSell(view, seat, i)) buttons.push(button(`売る +${saleValue(view, i)}`, { type: 'sell', square: i }, { cls: 'primary', rec: same(hint, { type: 'sell', square: i }) }));
        if (can && view.phase === 'roll' && !view.offered && owner !== null && owner !== seat && tradable(view, i)) {
            if (sel.swap === i) lines.push('<div class="d-pick">光る自分の土地を押すと交換を持ちかけます</div>');
            else {
                lines.push('<div class="d-pick">持ちかける（値段の倍で買う）</div>');
                OFFER_RATES.forEach(rate => buttons.push(button(`${offerCash(i, rate)}`, { type: 'offer', square: i, give: null, rate },
                    { off: view.players[seat].cash < offerCash(i, rate), rec: same(hint, { type: 'offer', square: i, rate }) })));
                if (view.owner.some((o, j) => o === seat && tradable(view, j))) buttons.push(`<button type="button" class="btn secondary" data-swap="${i}">交換</button>`);
            }
        }
    }
    return `${lines.join('')}${buttons.length ? `<div class="d-buttons">${buttons.join('')}</div>` : ''}`;
}

export function renderTable(ctx) {
    const { view, sel } = ctx;
    const chips = view.players.map(p => `<div class="who o${p.id} ${view.actors.includes(p.id) ? 'active' : ''} ${p.broke ? 'broke' : ''}"><div>${pawnHtml(p.id, 'mini')}${ctx.who(p.id)}</div><div class="w-cash">${p.broke ? '破産' : `${p.cash}<small> 資産${p.worth}</small>`}</div></div>`).join('');
    const focus = focusSquare(ctx);
    const cells = SQUARES.map((_, i) => cellHtml(i, {
        owner: view.owner[i],
        houses: view.houses[i],
        pawns: view.players.filter(p => p.at === i && !p.broke).map(p => p.id),
        cls: `${i === focus ? 'focus' : ''} ${sel.swap !== undefined && view.owner[i] === view.you && tradable(view, i) ? 'pickable' : ''}`
    })).join('');
    const dice = view.dice ? `<div class="dice">${view.dice.map(dieHtml).join('')}</div>` : '';
    return `<div class="players">${chips}</div><div class="board">${cells}<div class="center">${dice}${detail(ctx, focus)}</div></div>`;
}

// マスを押したときの操作。送る操作があれば返す
export function onTap(el, ctx) {
    const { sel, view } = ctx;
    if (el.dataset.swap !== undefined) {
        sel.swap = Number(el.dataset.swap);
        return null;
    }
    const square = Number(el.dataset.square);
    if (sel.swap !== undefined && view.owner[square] === view.you && tradable(view, square)) {
        const command = { type: 'offer', square: sel.swap, give: square, rate: null };
        delete sel.swap;
        return command;
    }
    delete sel.swap;
    sel.square = square;
    return null;
}

export function message(ctx) {
    const { view, can, who } = ctx;
    if (view.phase === 'end') return '終わりました';
    if (view.phase === 'offer') {
        const { from, square, give, cash, to } = view.offer;
        const deal = give === null ? `${SQUARES[square].name}を${cash}で` : `${SQUARES[square].name}と${SQUARES[give].name}の交換を`;
        return `${who(from)}が${who(to)}に${deal}持ちかけ中`;
    }
    if (!can) return `${who(view.turn)}の番です`;
    if (view.phase === 'buy') return `${SQUARES[view.players[view.turn].at].name}に止まりました`;
    if (view.phase === 'pay') return `あと${view.owe - view.players[view.you].cash}足りません。盤で自分の土地を選んで売ります`;
    return `${who(view.you)}の番。盤を押すと詳しく見られます`;
}

export function renderActions(ctx) {
    const { view, hint } = ctx;
    const rec = (command) => ({ rec: same(hint, command) });
    switch (view.phase) {
        case 'roll': return button('さいころを振る', { type: 'roll' }, { cls: 'primary', ...rec({ type: 'roll' }) });
        case 'buy': {
            const price = SQUARES[view.players[view.turn].at].price;
            return button(`買う（${price}）`, { type: 'buy' }, { cls: 'primary', ...rec({ type: 'buy' }) }) + button('見送る', { type: 'pass' }, rec({ type: 'pass' }));
        }
        case 'offer': return button('受ける', { type: 'answer', accept: true }, { cls: 'primary', ...rec({ type: 'answer', accept: true }) })
            + button('断る', { type: 'answer', accept: false }, rec({ type: 'answer', accept: false }));
        default: return '<span class="act-label">盤の自分の土地を押して売ります</span>';
    }
}

export function hintText(command, view) {
    const name = SQUARES[command.square]?.name;
    return {
        roll: 'さいころを振る', buy: '買う', pass: '見送る', build: `${name}に建てる`, sell: `${name}を売る`,
        offer: `${name}を持ちかけて買う`, answer: command.accept ? '受ける' : '断る'
    }[command.type];
}

// 持ち物の一覧（土地ごとの持ち主と家賃）
export function listHtml(view, who) {
    return SQUARES.map((s, i) => ({ s, i })).filter(({ i }) => isOwnable(i)).map(({ s, i }) => `<li><span class="dot" style="background:${s.type === 'land' ? GROUPS[s.group].color : '#ccc'}"></span>
        <span class="l-name">${s.name}</span><span class="l-owner">${view.owner[i] === null ? `空き ${s.price}` : `${who(view.owner[i])}${'▲'.repeat(view.houses[i])}`}</span><span class="l-rent">${view.owner[i] === null ? '' : `家賃${view.rents[i]}`}</span></li>`).join('');
}

export function sound(before, view) {
    if (!view.last || view.last.n === before.last?.n) return null;
    return { roll: 'dice', buy: 'pay', rent: 'pay', build: 'place', card: 'draw', trade: 'gain' }[view.last.type] ?? null;
}

export const resultRows = (view) => [...view.players].sort((a, b) => b.total - a.total)
    .map(p => ({ seat: p.id, place: 1 + view.players.filter(o => o.total > p.total).length, detail: p.broke ? '破産' : `総資産 ${p.total}（お金 ${p.cash}）` }));
