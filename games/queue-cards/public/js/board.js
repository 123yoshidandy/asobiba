/**
 * 盤の描き方と、押したときの操作（画面の流れは ui.js）
 * 全員の引き取った札（色ごと）・列・自分の手札、の順に描く
 */

import { COLORS, COLOR_NAMES, COLOR_MARKS, colorOf, valueOf, cardName, takenBy } from './game.js';
import { cardHtml } from './art.js';

export const resultNote = '点の少ない順（同じ点なら札の少ない人）';

const json = (command) => `data-cmd='${JSON.stringify(command)}'`;
const card = (color, value) => color * 11 + value;

export const titleArt = () => [card(0, 3), card(1, 8), card(2, 0), card(3, 10), card(4, 5), card(5, 2)].map(c => cardHtml(c)).join('');

export const info = (view) => (view.finalLeft !== null ? '最後の番・' : `山札 ${view.deckCount}・`);

function seatHtml({ view, who }, p) {
    const chips = Array.from({ length: COLORS }, (_, color) => {
        const cards = p.taken.filter(c => colorOf(c) === color);
        const major = view.majors[color].includes(p.id);
        const sum = cards.reduce((s, c) => s + valueOf(c), 0);
        const label = `${COLOR_NAMES[color]} ${cards.length}枚、数の合計 ${sum}${major ? '、多数（1枚1点）' : ''}`;
        return `<span class="chip c${color} ${cards.length ? '' : 'none'} ${major ? 'major' : ''}" role="img" aria-label="${label}">${COLOR_MARKS[color]}${cards.length ? `${cards.length}:${major ? cards.length : sum}` : ''}</span>`;
    }).join('');
    const active = view.phase !== 'end' && view.turn === p.id ? 'active' : '';
    return `<div class="seat ${active}"><span class="nm ellipsis">${who(p.id)}</span><span class="chips">${chips}</span><span class="pts">${p.score}点</span></div>`;
}

export function renderTable(ctx) {
    const { view, can, sel, hint } = ctx;
    const playing = can && view.phase === 'play';
    const choosing = can && view.phase === 'keep';
    const chosen = sel.cards ?? [];
    // 選んだ札（なければおすすめ）を出すと引き取る札を、列で光らせる
    const preview = playing ? (chosen[0] ?? (hint?.type === 'play' ? hint.card : null)) : null;
    const taking = preview === null ? [] : takenBy(view.line, preview);
    const safeFrom = preview === null ? view.line.length : view.line.length - valueOf(preview);
    const line = view.line.map((c, i) => cardHtml(c, {
        cls: `${taking.includes(c) ? 'taking' : ''} ${i >= safeFrom ? 'safe' : ''} ${i === view.line.length - 1 ? 'newest' : ''}`,
        label: taking.includes(c) ? '（引き取る）' : ''
    })).join('');
    const hand = view.hand.map(c => {
        const picked = chosen.includes(c) || view.kept?.includes(c);
        const recommended = hint && (hint.card === c || hint.cards?.includes(c)) ? 'recommended' : '';
        return cardHtml(c, {
            tag: 'button', cls: `${picked ? 'picked' : ''} ${recommended}`,
            attrs: playing || choosing ? `data-tap="card" data-card="${c}" aria-pressed="${picked}"` : 'disabled'
        });
    }).join('');
    return `<div class="folk">${view.players.map(p => seatHtml(ctx, p)).join('')}</div>
        <div class="line-head"><span>古い ← 列（${view.line.length}枚） → 新しい</span><span>枚数:点</span></div>
        <div class="line">${line}</div>
        <div class="hand" aria-label="手札">${hand}</div>`;
}

export function renderActions({ view, sel, hint }) {
    const chosen = sel.cards ?? [];
    if (view.phase === 'keep') {
        const ready = chosen.length === 2;
        return `<button type="button" class="btn primary" ${ready ? json({ type: 'keep', cards: chosen }) : 'disabled'}>手元に加える（${chosen.length}/2）</button>`;
    }
    const picked = chosen[0] ?? (hint?.type === 'play' ? hint.card : null);
    if (picked === null) return '<span class="act-label">出す札を選んでください</span>';
    return `<button type="button" class="btn primary" ${json({ type: 'play', card: picked })}>${cardName(picked)}を出す</button>`;
}

export function onTap(el, { view, sel }) {
    const c = Number(el.dataset.card);
    const chosen = sel.cards ?? [];
    if (view.phase === 'play') {
        if (chosen[0] === c) return { type: 'play', card: c };
        sel.cards = [c];
    } else sel.cards = chosen.includes(c) ? chosen.filter(x => x !== c) : [...chosen, c].slice(-2);
    return null;
}

export function message({ view, can, sel, who }) {
    if (view.phase === 'end') return `<b>${view.winners.map(who).join('・')}</b>の勝ち`;
    if (!can) return `<b>${who(view.turn)}</b>が考えています`;
    if (view.phase === 'keep') return '手元に加える2枚を選びます';
    if (sel.cards?.length) {
        const taken = takenBy(view.line, sel.cards[0]);
        return taken.length ? `引き取る札：${taken.length}枚` : '何も引き取りません';
    }
    return view.finalLeft === null ? '手札を1枚選んでください' : '最後の番です（引きません）';
}

export function hintText(command) {
    return command.type === 'play' ? `${cardName(command.card)}を出す` : `${command.cards.map(cardName).join('と')}を加える`;
}

export function sound(before, view) {
    if (view.last && view.last.seq !== before.last?.seq) return view.last.taken.length ? 'gain' : 'place';
    return view.logCount !== before.logCount ? 'select' : null;
}

export function resultRows(view) {
    const rank = (p) => p.score * 1000 + p.taken.length;
    const order = [...view.players].sort((a, b) => rank(a) - rank(b) || a.id - b.id);
    return order.map(p => ({ seat: p.id, place: order.findIndex(q => rank(q) === rank(p)) + 1, detail: `${p.score}点（${p.taken.length}枚）` }));
}
