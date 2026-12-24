/**
 * 盤の描き方と、押したときの操作（画面の流れは ui.js）
 * お題・二つの答え・みんなの点、の順に描く
 */

import { SIDES } from './game.js';
import { MARK, markHtml } from './art.js';

export const resultNote = '点の多い順';

const esc = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const json = (command) => `data-cmd='${JSON.stringify(command)}'`;

export const titleArt = () => '<span class="title-mark a">●</span><span class="title-mark b">▲</span><span class="title-mark b">▲</span><span class="title-mark b">▲</span>';

export const info = (view) => `第${view.round}/${view.rounds}問`;

// 全員が同じ点（全員0点を含む）で終わった
export const isDraw = (view) => view.winners.length === view.players.length;

// 1台を回して遊ぶときの、渡す相手を示す覆い。見終わるまで答えのボタンを出さない
// 人が全員選び終えて CPU を待つ間は、覆いも出さない（渡すと最初の人の答えが見えるため）
export const needsCover = (view, seen) => Boolean(view.hotseat && view.phase === 'choose' && view.actors.includes(view.you) && seen !== `${view.round}:${view.you}`);

// 自分の選んだ答えを強調してよいか。1台を回すときは、手番でなければ、だれの答えも出さない
export const shownPick = (view, sel) => (view.hotseat && !view.actors.includes(view.you) ? null : view.myPick ?? sel.side);

export function renderTable(ctx) {
    const { view, can, sel, hint, covered } = ctx;
    const open = view.phase !== 'choose';
    const answers = SIDES.map(side => {
        const picked = !open && !covered && shownPick(view, sel) === side;
        const count = open ? view.result.picks.filter(p => p === side).length : null;
        const lose = open && !view.result.winners.some(id => view.result.picks[id] === side);
        const enabled = can && view.phase === 'choose' && !covered;
        return `<button type="button" class="answer ${side} ${picked ? 'picked' : ''} ${lose ? 'dim' : ''} ${hint?.side === side ? 'recommended' : ''}" data-tap="${side}" aria-pressed="${picked}" ${enabled ? '' : 'disabled'}>
            <span class="answer-mark" aria-hidden="true">${MARK[side]}</span><span class="answer-text">${esc(view.question[side])}</span>${open ? `<span class="answer-count">${count}人</span>` : ''}</button>`;
    }).join('');
    const players = view.players.map(p => {
        let state = view.chosen[p.id] ? '選んだ' : '考え中';
        let got = '';
        if (open) {
            state = markHtml(view.result.picks[p.id]);
            if (view.result.winners.includes(p.id)) got = `<b class="got">+${view.result.points}</b>`;
        }
        const name = view.hotseat ? esc(p.name) : ctx.who(p.id);
        return `<li class="${p.id === view.you && !view.hotseat ? 'mine' : ''}"><span class="ellipsis">${name}</span><span class="state">${state}</span>${got}<span class="total">${p.total}点</span></li>`;
    }).join('');
    const cover = covered
        ? `<div class="cover"><p><b>${esc(view.players[view.you].name)}</b>さんに渡してください</p><button type="button" class="btn primary" data-tap="seen">渡した・選ぶ</button></div>` : '';
    return `<div class="question"><span class="stake">少数派に ${view.stake}点</span><p>${esc(view.question.text)}</p></div>
        <div class="answers">${answers}</div>${cover}<ul class="players">${players}</ul>`;
}

export function renderActions({ view, sel, hint, covered }) {
    if (view.phase === 'reveal') return `<button type="button" class="btn primary ${hint?.type === 'next' ? 'recommended' : ''}" ${json({ type: 'next' })}>次の問いへ</button>`;
    if (covered || !sel.side) return '<span class="act-label">答えを選んでください</span>';
    return `<button type="button" class="btn primary" ${json({ type: 'choose', side: sel.side })}>これに決める</button>`;
}

export function onTap(el, ctx) {
    if (el.dataset.tap === 'seen') ctx.seen();
    else ctx.sel.side = el.dataset.tap;
    return null;
}

export function message({ view, can, sel, who }) {
    if (view.phase === 'end') return isDraw(view) ? '<b>引き分け</b>' : `<b>${view.winners.map(who).join('・')}</b>の勝ち`;
    if (view.phase === 'reveal') return view.result.winners.length ? '少数派に点が入りました' : '少数派がいないので、点は持ち越し';
    if (!can) return 'ほかの人が選んでいます';
    return sel.side ? '「これに決める」で確定します' : '少ないほうに入りそうな答えは？';
}

export function hintText(command, view) {
    if (command.type === 'next') return '次の問いへ進む';
    return `${MARK[command.side]} ${view.question[command.side]}`;
}

export function sound(before, view) {
    if (view.round !== before.round) return 'shuffle';
    if (view.phase !== before.phase) return view.result?.winners.length ? 'gain' : 'notify';
    return view.chosen.filter(Boolean).length === before.chosen.filter(Boolean).length ? null : 'place';
}

export function resultRows(view) {
    const order = [...view.players].sort((a, b) => b.total - a.total || a.id - b.id);
    return order.map(p => ({ seat: p.id, place: order.findIndex(q => q.total === p.total) + 1, detail: `${p.total}点` }));
}
