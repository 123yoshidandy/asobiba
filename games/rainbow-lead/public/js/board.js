/**
 * 盤の描き方と、押したときの操作（画面の流れは ui.js）
 * 席と場・決まり・自分の手札、の順に描く。札を選んで「場に」「決まりに」で役を決め、「決定」で出す
 */

import { tile, tileBody } from './art.js';
import { COLORS, RULE_TEXTS, colorOf, cardName, counted, isLeading } from './rules.js';

export const resultNote = '勝った回数の多い順';

const json = (command) => `data-cmd='${JSON.stringify(command)}'`;

export const titleArt = () => [6, 10, 18, 24, 32, 40, 48].map(c => tile(c)).join('');

export const info = (view) => (view.goal > 1 ? `第${view.round}回・` : '');

// おすすめがあればそれを、なければ選んでいる札
// 自分で札を押したら、おすすめより選んだ札を使う
const chosen = ({ sel, hint }) => (hint?.type === 'play' && !('card' in sel) ? hint : { palette: sel.palette ?? null, canvas: sel.canvas ?? null });

// 選んだ形で出したときに首位か
function preview(view, play) {
    const palettes = view.players.map(p => (p.out ? null : p.palette));
    if (play.palette !== null) palettes[view.you] = [...palettes[view.you], play.palette];
    return isLeading(palettes, view.you, play.canvas === null ? view.canvas : colorOf(play.canvas));
}

function seatHtml({ view, who }, p) {
    const palettes = view.players.map(q => (q.out ? null : q.palette));
    const lead = !p.out && isLeading(palettes, p.id, view.canvas);
    const marked = new Set(p.out ? [] : counted(p.palette, view.canvas));
    const active = view.phase === 'play' && view.turn === p.id ? 'active' : '';
    const wins = view.goal > 1 ? `${p.wins}勝・` : '';
    return `<div class="seat ${active} ${p.out ? 'out' : ''} ${lead ? 'lead' : ''}"><span class="info"><span class="nm">${who(p.id)}</span><small>${wins}${p.out ? '脱落' : `手札${p.cards}枚`}</small></span>
        <span class="palette">${p.palette.map(c => tile(c, marked.has(c) ? 'counted' : '')).join('')}</span></div>`;
}

export function renderTable(ctx) {
    const { view, can, sel, who } = ctx;
    const play = chosen(ctx);
    const hand = view.hand.map(c => {
        const role = play.palette === c ? 'role-palette' : play.canvas === c ? 'role-canvas' : '';
        const picked = sel.card === c ? 'picked' : '';
        const roleText = play.palette === c ? '（場に出す）' : play.canvas === c ? '（決まりにする）' : '';
        return `<button type="button" class="tile c${colorOf(c)} ${role} ${picked} ${ctx.hint && (ctx.hint.palette === c || ctx.hint.canvas === c) ? 'recommended' : ''}" data-tap="card" data-card="${c}" aria-label="${cardName(c)}${roleText}" aria-pressed="${sel.card === c}" ${can && view.phase === 'play' ? '' : 'disabled'}>${tileBody(c)}</button>`;
    }).join('');
    const over = view.phase !== 'play' && view.roundWinner !== null ? `<div class="round-note">第${view.round}回は${who(view.roundWinner)}の勝ち</div>` : '';
    return `<div class="folk">${view.players.map(p => seatHtml(ctx, p)).join('')}</div>
        <div class="canvas c${view.canvas}">決まり：${COLORS[view.canvas]}　${RULE_TEXTS[view.canvas]}</div>
        ${over}<div class="hand" aria-label="手札">${hand}</div>`;
}

export function renderActions(ctx) {
    const { view, hint, sel } = ctx;
    const mark = (type) => (hint?.type === type ? 'recommended' : '');
    if (view.phase === 'roundEnd') return `<button type="button" class="btn primary ${mark('next')}" ${json({ type: 'next' })}>次の回へ</button>`;
    const play = chosen(ctx);
    const none = play.palette === null && play.canvas === null;
    const ok = !none && preview(view, play);
    const pick = sel.card === undefined ? 'disabled' : '';
    return `<button type="button" class="btn secondary" data-tap="palette" ${pick}>場に</button>
        <button type="button" class="btn secondary" data-tap="canvas" ${pick}>決まりに</button>
        <button type="button" class="btn primary ${mark('play')}" ${ok ? json({ type: 'play', palette: play.palette, canvas: play.canvas }) : 'disabled'}>決定</button>
        <button type="button" class="btn danger ${mark('fold')}" ${json({ type: 'fold' })}>降りる</button>`;
}

export function onTap(el, { sel }) {
    const kind = el.dataset.tap;
    if (kind === 'card') {
        const card = Number(el.dataset.card);
        // 役の付いた札をもう一度押すと、役を外す
        if (sel.palette === card) delete sel.palette;
        else if (sel.canvas === card) delete sel.canvas;
        sel.card = sel.card === card ? undefined : card;
        return null;
    }
    if (sel.card === undefined) return null;
    const other = kind === 'palette' ? 'canvas' : 'palette';
    if (sel[other] === sel.card) delete sel[other];
    sel[kind] = sel.card;
    sel.card = undefined;
    return null;
}

export function message(ctx) {
    const { view, can, who } = ctx;
    if (view.phase === 'end') return `<b>${view.winners.map(who).join('・')}</b>の勝ち`;
    if (view.phase === 'roundEnd') return '回が終わりました';
    if (!can) return `<b>${who(view.turn)}</b>の番です`;
    const play = chosen(ctx);
    if (play.palette === null && play.canvas === null) return '札を選んで「場に」か「決まりに」';
    return preview(view, play) ? 'この形なら首位になります' : 'この形では首位になれません';
}

export function hintText(command) {
    if (command.type === 'fold') return '降りる';
    if (command.type === 'next') return '次の回へ進む';
    return [command.palette === null ? '' : `${cardName(command.palette)}を場に`, command.canvas === null ? '' : `${cardName(command.canvas)}で決まりを変える`].filter(Boolean).join('、');
}

export function sound(before, view) {
    if (view.round !== before.round) return 'shuffle';
    return view.last && view.last.seq !== before.last?.seq ? 'place' : null;
}

export function resultRows(view) {
    const order = [...view.players].sort((a, b) => b.wins - a.wins || Number(a.out) - Number(b.out) || a.id - b.id);
    return order.map(p => ({ seat: p.id, place: view.winners.includes(p.id) ? 1 : order.findIndex(q => q.wins === p.wins && !view.winners.includes(q.id)) + 1, detail: `${p.wins}勝` }));
}
