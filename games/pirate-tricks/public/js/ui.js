/** ぴたり海賊団の画面。席・場・手札・宣言のボタンを、ビューから描く */

import TableUI, { $, escapeHtml } from './table-ui.js';
import { music } from './music.js';
import { MIN_PLAYERS, MAX_PLAYERS, ROUNDS, SUITS, isNumber, suitOf, numberOf, cardName, winnerIndex } from './game.js';
import { renderHelpPictures } from './help-pictures.js';

const ICONS = {
    E: '<path d="M5 21V4M5 5h13l-3 4 3 4H5" fill="none" stroke="currentColor" stroke-width="2"/>',
    P: '<circle cx="12" cy="9" r="6" fill="currentColor"/><path d="M5 17l14 5M19 17 5 22" stroke="currentColor" stroke-width="2.4"/>',
    M: '<path d="M12 3c6 4 6 9 0 13l-5 5 1-6C4 11 6 6 12 3zm0 13 5 5-1-6" fill="currentColor"/>',
    K: '<path d="M3 8l5 4 4-8 4 8 5-4-2 11H5z" fill="currentColor"/>',
    T: '<path d="M4 6h16v6a8 8 0 0 1-16 0zM12 4v16" fill="none" stroke="currentColor" stroke-width="2"/>'
};
const LABELS = { E: '白旗', P: '海賊', M: '人魚', K: '大頭領', T: '二枚舌' };

export function cardHtml(card, { cls = '', tag = 'div', attrs = '', as } = {}) {
    const kind = isNumber(card) ? suitOf(card) : card[0];
    const body = isNumber(card)
        ? `<span class="big">${numberOf(card)}</span><small>${SUITS[kind]}</small>`
        : `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[kind]}</svg><b>${card === 'T' && as ? (as === 'pirate' ? '海賊役' : '白旗役') : LABELS[kind]}</b>`;
    return `<${tag} class="card ${kind} ${cls}" data-card="${card}" ${tag === 'button' ? 'type="button"' : ''} aria-label="${cardName(card, as)}" ${attrs}>${body}</${tag}>`;
}

export default class UI extends TableUI {
    constructor() {
        super({ title: 'ぴたり海賊団', min: MIN_PLAYERS, max: MAX_PLAYERS, defaultCount: 4 });
        $('#title-art').innerHTML = ['g14', 'P1', 'K', 'M1'].map(c => cardHtml(c)).join('');
        renderHelpPictures($('#help'), cardHtml);
    }

    resetSelection() {
        this.sel = null;
    }

    canAct(view = this.view) {
        if (!view || view.you === null || view.phase === 'end') return false;
        return view.phase === 'bid' ? view.bids[view.you] === null : view.turn === view.you;
    }

    name(seat) {
        return seat === this.view.you ? 'あなた' : escapeHtml(this.view.players[seat].name);
    }

    render() {
        const view = this.view;
        if (!this.canAct() || !view.hand.includes(this.sel)) this.sel = null;
        $('#mode-info').textContent = view.phase === 'end' ? '終了' : `${view.round} / ${ROUNDS} 回戦`;
        $('#board').innerHTML = `
            <div class="seats" style="--cols:${view.players.length === 4 ? 2 : 3}">${view.players.map(p => this.seatHtml(p)).join('')}</div>
            <div class="stage">${this.stageHtml()}</div>
            <div class="hand">${this.handHtml()}</div>
            <div class="actions">${this.actionsHtml()}</div>`;
    }

    seatHtml(p) {
        const view = this.view;
        const active = view.phase === 'play' ? view.turn === p.id : view.phase === 'bid' && !view.bidDone[p.id];
        const bid = view.bids[p.id] ?? (view.bidDone[p.id] ? '済' : '?');
        return `<div class="seat ${active ? 'active' : ''} ${p.id === view.you ? 'me' : ''}">
            <span class="s-name">${this.name(p.id)}</span>
            <div class="s-line">取り <b>${view.won[p.id]}</b> / 宣言 <b>${bid}</b></div>
            <div class="s-line">${view.scores[p.id]}点</div></div>`;
    }

    stageHtml() {
        const view = this.view;
        const trick = view.trick.length ? view.trick : view.lastTrick?.plays ?? [];
        const winner = view.trick.length ? winnerIndex(view.trick) : trick.findIndex(p => p.seat === view.lastTrick?.winner);
        const cards = trick.map((p, i) => `<div class="play ${i === winner ? 'win' : ''}">${cardHtml(p.card, { as: p.as })}<span>${this.name(p.seat)}</span></div>`).join('');
        const lines = [];
        const last = view.history.at(-1);
        if (view.phase === 'bid' && last) lines.push(`前の回の点：${last.points.map((v, i) => `${this.name(i)} <b>${v > 0 ? '+' : ''}${v}</b>`).join('　')}`);
        if (!view.trick.length && view.lastTrick) lines.push(`<b>${this.name(view.lastTrick.winner)}</b>が取りました${view.lastTrick.bonus ? `（足し点 ${view.lastTrick.bonus}）` : ''}`);
        if (view.phase === 'bid') lines.push(this.canAct() ? `${view.round}枚のうち、何回取れますか` : 'ほかの人の宣言を待っています');
        else if (view.phase === 'play') lines.push(this.canAct() ? '札を1枚出します' : `<b>${this.name(view.turn)}</b>の番`);
        return `<div class="trick">${cards}</div>${lines.map(l => `<p class="message">${l}</p>`).join('')}`;
    }

    handHtml() {
        const view = this.view;
        const playing = view.phase === 'play' && this.canAct();
        return view.hand.map(card => {
            const ok = view.legal.includes(card);
            const cls = `${playing ? (ok ? 'playable' : 'dim') : ''} ${card === this.sel ? 'picked' : ''}`;
            return cardHtml(card, { tag: 'button', cls });
        }).join('');
    }

    actionsHtml() {
        const view = this.view;
        if (view.phase === 'end') return this.endButtons();
        if (!this.canAct()) return '';
        if (view.phase === 'bid') return Array.from({ length: view.round + 1 }, (_, i) => `<button type="button" class="bid-btn" data-bid="${i}" aria-label="${i}回と宣言">${i}</button>`).join('');
        if (!this.sel) return '';
        if (this.sel === 'T') return '<button type="button" class="btn primary" data-act="play" data-as="pirate">海賊で出す</button><button type="button" class="btn secondary" data-act="play" data-as="escape">白旗で出す</button>';
        return '<button type="button" class="btn primary" data-act="play">出す</button>';
    }

    onTap(event) {
        if (!this.canAct()) return;
        const target = event.target.closest('button');
        if (!target) return;
        // 操作した直後の2回目の押しは、同じ場所に出た次のボタンに当たるので捨てる（キーボードは detail が 0）
        if (event.detail > 0 && performance.now() - this.sentAt < 400) return;
        if (target.dataset.bid !== undefined) return this.send({ type: 'bid', value: Number(target.dataset.bid) });
        if (target.dataset.act === 'play') return this.playSelected(target.dataset.as);
        const card = target.dataset.card;
        if (!card || this.view.phase !== 'play') return;
        if (!this.view.legal.includes(card)) return this.error('同じ色を持っているので、その色を出します');
        if (this.sel === card && card !== 'T') return this.playSelected();
        music.play('select');
        this.sel = this.sel === card ? null : card;
        this.render();
    }

    playSelected(as) {
        const card = this.sel;
        if (!card) return;
        this.sel = null;
        this.send(as ? { type: 'play', card, as } : { type: 'play', card });
    }

    send(command) {
        this.sentAt = performance.now();
        this.controller.send(command);
    }

    applyHint(command) {
        if (command.type === 'play') this.sel = command.card;
    }

    markHint(command) {
        const q = command.type === 'bid' ? [`[data-bid="${command.value}"]`]
            : [`.hand [data-card="${command.card}"]`, command.as ? `[data-act="play"][data-as="${command.as}"]` : '[data-act="play"]'];
        q.forEach(s => $(`#board ${s}`)?.classList.add('recommended'));
    }

    resultData(view) {
        const rows = view.players.map(p => ({ seat: p.id, score: `${view.scores[p.id]}点`, value: view.scores[p.id], sub: `当たり ${view.history.filter(h => h.bids[p.id] === h.won[p.id]).length}/${view.history.length}回` }));
        return { note: `${ROUNDS}回戦の合計点がいちばん高い人の勝ちです`, rows: rows.sort((a, b) => b.value - a.value) };
    }
}
