/**
 * 盤の描き方と、押したときの操作（画面の流れは ui.js）
 * 全員の様子、場の組、自分の手札、の順に描く
 * sel：{ from, to }（出す札の範囲）、{ scout: { end, flip, both } }（取る途中）
 */

import { topOf, bottomOf, comboOfCards, beats, showsOf, turned } from './cards.js';
import { canTakeAndShow, takenCard } from './round.js';
import { cardHtml } from './art.js';
import { END_TEXT } from './game.js';

export const resultNote = '合計の多い順（回の点の合計）';

const json = (command) => `data-cmd='${JSON.stringify(command)}'`;
const button = (label, attrs, cls = 'secondary') => `<button type="button" class="btn ${cls}" ${attrs}>${label}</button>`;
const signed = (n) => (n > 0 ? `+${n}` : String(n));

export const titleArt = () => [0, 33, 41, 62, 77].map(c => cardHtml(c)).join('');

export const info = (view) => `第${view.round}回／${view.rounds}回`;

// 自分の手番の状態を、round.js の形にする（判定に使う分だけ）
const roundOf = (view) => ({ table: view.table, hands: view.players.map(p => (p.id === view.you ? view.hand : [])), used: view.players.map(p => p.used) });

const rangeOf = (sel) => (sel.from === undefined ? null : { start: sel.from, count: sel.to - sel.from + 1 });
const canShow = (view, range) => !!range && showsOf(view.hand, view.table).some(s => s.start === range.start && s.count === range.count);

function seatHtml({ view, who }, p) {
    const active = view.phase !== 'end' && view.actors.includes(p.id) ? 'active' : '';
    const marks = [view.phase !== 'flip' && view.owner === p.id ? '<i class="tag">場</i>' : '', view.phase === 'flip' && p.ready ? '<i class="tag">済</i>' : ''].join('');
    return `<div class="seat ${active}"><span class="nm ellipsis">${who(p.id)}</span>${marks}
        <span class="stat" aria-label="手札${p.handCount}枚">手札${p.handCount}</span>
        <span class="stat" aria-label="取った札${p.captured}枚と印${p.chips}点">取${p.captured}＋印${p.chips}</span>
        <span class="stat once ${p.used ? 'used' : ''}" aria-label="取ってすぐ出す：${p.used ? '使った' : 'まだ使える'}">${p.used ? '済' : '①'}</span>
        <span class="pts" aria-label="合計${p.total}点">${p.total}点</span></div>`;
}

function lastRoundHtml({ view, who }) {
    const last = view.lastRound;
    if (!last) return '<div class="table-note">手札の並びは変えられません。下の小さい数は、上下を入れ替えたときの数です</div>';
    const rows = last.rows.map((row, i) => `<li><span class="ellipsis">${who(i)}</span><span>取${row.captured}＋印${row.chips}−手札${row.left}＝<b>${signed(row.score)}</b></span></li>`).join('');
    return `<div class="table-note">第${last.round}回の点（${last.seat === null ? '' : `${who(last.seat)}：`}${END_TEXT[last.reason]}）</div><ul class="round-rows">${rows}</ul>`;
}

export function renderTable(ctx) {
    const { view, can, sel, hint, who } = ctx;
    const playing = can && view.phase === 'play';
    const scout = playing ? sel.scout ?? null : null;
    const hinted = hint?.type === 'show' ? hint : null;
    const range = rangeOf(sel) ?? (hinted && { start: hinted.start, count: hinted.count });

    let field;
    // 終わったあとは、最後の回の点の内訳を出す
    if (view.phase === 'flip' || view.phase === 'end') field = lastRoundHtml(ctx);
    else {
        const cards = view.table.map((c, i) => cardHtml(c, {
            cls: scout && i === (scout.end === 'left' ? 0 : view.table.length - 1) ? 'taking' : ''
        })).join('');
        const combo = view.table.length ? comboOfCards(view.table) : null;
        const caption = combo ? `場：${who(view.owner)}の${combo.length === 1 ? '1枚' : `${combo.length}枚の${combo.same ? '同じ数の組' : '続きの組'}`}` : '場は空です';
        field = `<div class="table-note">${caption}</div><div class="combo">${cards}</div>`;
    }

    const handCard = (c, i) => {
        const picked = range && i >= range.start && i < range.start + range.count;
        const recommended = hinted && i >= hinted.start && i < hinted.start + hinted.count ? 'recommended' : '';
        return cardHtml(c, {
            tag: 'button', cls: `${picked ? 'picked' : ''} ${recommended}`, label: picked ? '（選んでいる）' : '',
            attrs: playing && !scout ? `data-tap="card" data-index="${i}" aria-pressed="${!!picked}"` : 'disabled'
        });
    };
    let hand;
    if (scout && view.table.length) {
        // 取る途中：入れる場所（＋）を、札の間に並べる
        const card = takenCard(view.table, scout.end, scout.flip);
        const slot = (at) => {
            const ok = !scout.both || canTakeAndShow(roundOf(view), view.you, { end: scout.end, at, flip: scout.flip });
            const recommended = hint?.type === 'scout' && hint.at === at && hint.flip === scout.flip && hint.end === scout.end ? 'recommended' : '';
            return `<button type="button" class="slot ${recommended}" ${ok ? json({ type: 'scout', end: scout.end, at, flip: scout.flip, both: scout.both }) : 'disabled'} aria-label="左から${at + 1}番目に${topOf(card)}を入れる">＋</button>`;
        };
        hand = view.hand.map((c, i) => `${slot(i)}${handCard(c, i)}`).join('') + slot(view.hand.length);
    } else hand = view.hand.map(handCard).join('');

    return `<div class="folk">${view.players.map(p => seatHtml(ctx, p)).join('')}</div>
        <div class="field">${field}</div>
        <div class="hand ${scout ? 'slots' : ''}" aria-label="手札（並びは変えられません）">${hand}</div>`;
}

export function renderActions({ view, sel, hint }) {
    if (view.phase === 'flip') {
        const rec = (flip) => (hint?.type === 'flip' && hint.flip === flip ? ' recommended' : '');
        return `${button('このまま', json({ type: 'flip', flip: false }), `primary${rec(false)}`)}${button('上下を入れ替える', json({ type: 'flip', flip: true }), `secondary${rec(true)}`)}`;
    }
    const { scout } = sel;
    if (scout && view.table.length) {
        const card = takenCard(view.table, scout.end, scout.flip);
        return `${button(`向き：上${topOf(card)}・下${bottomOf(card)} ⇅`, 'data-tap="turn"', 'secondary wide')}${button('やめる', 'data-tap="cancel"')}`;
    }
    const range = rangeOf(sel) ?? (hint?.type === 'show' ? { start: hint.start, count: hint.count } : null);
    const show = canShow(view, range)
        ? button(`出す（${range.count}枚）`, json({ type: 'show', ...range }), 'primary')
        : button('出す', 'disabled', 'primary');
    if (view.must || !view.table.length) return show;
    const me = view.players[view.you];
    const ends = view.table.length > 1
        ? `${button(`左の${topOf(view.table[0])}を取る`, 'data-tap="scout" data-side="left"')}${button(`右の${topOf(view.table.at(-1))}を取る`, 'data-tap="scout" data-side="right"')}`
        : button(`${topOf(view.table[0])}を取る`, 'data-tap="scout" data-side="left"');
    const both = me.used ? '' : button(sel.both ? '取ってすぐ出す：する' : '取ってすぐ出す：しない', `data-tap="both" aria-pressed="${!!sel.both}"`, `toggle${sel.both ? ' on' : ''}`);
    return `${show}${ends}${both}`;
}

// ヒントが「取る」なら、取る途中の状態にする（向きを変える・やめるが、そのまま使える）
export const hintSelection = (command) => (command.type === 'scout'
    ? { scout: { end: command.end, flip: command.flip, both: command.both }, both: command.both } : {});

export function onTap(el, { view, sel }) {
    const kind = el.dataset.tap;
    if (kind === 'card') {
        const i = Number(el.dataset.index);
        if (sel.from === undefined) Object.assign(sel, { from: i, to: i });
        else if (i < sel.from) sel.from = i;
        else if (i > sel.to) sel.to = i;
        else if (sel.from === sel.to) { delete sel.from; delete sel.to; }
        else Object.assign(sel, { from: i, to: i });
    } else if (kind === 'scout') {
        sel.scout = { end: el.dataset.side, flip: false, both: !!sel.both && !view.players[view.you].used };
        delete sel.from;
        delete sel.to;
    } else if (kind === 'turn') {
        sel.scout = { ...sel.scout, flip: !sel.scout.flip };
    } else if (kind === 'cancel') {
        delete sel.scout;
    } else if (kind === 'both') sel.both = !sel.both;
    return null;
}

export function message({ view, can, sel, who }) {
    if (view.phase === 'end') return `<b>${view.winners.map(who).join('・')}</b>の勝ち`;
    if (view.phase === 'flip') return can ? '手札の向きを決めます（並びはそのまま）' : 'ほかの人が向きを決めています';
    if (!can) return `<b>${who(view.turn)}</b>が考えています`;
    if (sel.scout) {
        const { end, flip, both } = sel.scout;
        const usable = !both || [...view.hand, null].some((_, at) => canTakeAndShow(roundOf(view), view.you, { end, at, flip }));
        return usable ? '入れる場所の＋を押します' : 'この向きでは続けて出せません。向きを変えるか、やめます';
    }
    const range = rangeOf(sel);
    if (range) {
        const cards = view.hand.slice(range.start, range.start + range.count);
        const combo = comboOfCards(cards);
        if (!combo) return '同じ数か、続きの数で並んだ札を選びます';
        return beats(combo, view.table.length ? comboOfCards(view.table) : null) ? '出せます' : '場の組より弱いので出せません';
    }
    if (view.must) return '取ったので、続けて出します';
    return view.table.length ? '続いた札を押して出すか、場の端を取ります' : '続いた札を押して出します';
}

export function hintText(command, view) {
    if (command.type === 'flip') return command.flip ? '上下を入れ替える' : 'このままで始める';
    if (command.type === 'show') return `${view.hand.slice(command.start, command.start + command.count).map(topOf).join('・')}を出す`;
    const card = command.end === 'left' ? view.table[0] : view.table.at(-1);
    const value = topOf(command.flip ? turned(card) : card);
    return `${command.both ? '取ってすぐ出す：' : ''}${command.end === 'left' ? '左' : '右'}端を${value}の向きで、左から${command.at + 1}番目へ`;
}

export function sound(before, view) {
    if (view.last && view.last.seq !== before.last?.seq) return view.last.type === 'show' ? (view.last.taken ? 'gain' : 'place') : 'select';
    return view.logCount !== before.logCount ? 'select' : null;
}

export function resultRows(view) {
    const order = [...view.players].sort((a, b) => b.total - a.total || a.id - b.id);
    return order.map(p => ({ seat: p.id, place: order.findIndex(q => q.total === p.total) + 1, detail: `${p.total}点` }));
}
