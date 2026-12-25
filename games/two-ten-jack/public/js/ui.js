/** ツーテンジャックの画面。席・場・手札・取った点の札を、ビューから描く */

import TableUI, { $, escapeHtml } from './table-ui.js';
import { music } from './music.js';
import { MIN_PLAYERS, MAX_PLAYERS, SUITS, SUIT_NAMES, SPEC, rankName, cardName, pointsOf, winnerIndex } from './game.js';
import { renderHelpPictures } from './help-pictures.js';

export function cardHtml(card, { cls = '', tag = 'div' } = {}) {
    const red = card[0] === 'H' || card[0] === 'D';
    const pt = pointsOf(card);
    const badge = pt ? `<span class="pt ${pt > 0 ? 'plus' : 'minus'}">${pt > 0 ? '+' : ''}${pt}</span>` : '';
    return `<${tag} class="card ${red ? 'red' : ''} ${card === SPEC ? 'spec' : ''} ${cls}" data-card="${card}" ${tag === 'button' ? 'type="button"' : ''} aria-label="${cardName(card)}">
        <span class="big">${rankName(card)}</span><span class="suit">${SUITS[card[0]]}</span>${badge}</${tag}>`;
}

const chip = (card) => `<span class="${pointsOf(card) > 0 ? 'plus' : 'minus'}">${SUITS[card[0]]}${rankName(card)}</span>`;

export default class UI extends TableUI {
    constructor() {
        super({
            title: 'ツーテンジャック', min: MIN_PLAYERS, max: MAX_PLAYERS, defaultCount: 2,
            settings: [{ key: 'target', label: '勝負', default: '16', options: [['16', '16点'], ['31', '31点'], ['1', '1局']] }]
        });
        $('#title-art').innerHTML = ['H10', SPEC, 'C11', 'H2'].map(c => cardHtml(c)).join('');
        renderHelpPictures($('#help'), cardHtml);
    }

    resetSelection() {
        this.sel = null;
    }

    canAct(view = this.view) {
        return Boolean(view && view.you !== null && view.phase === 'play' && view.turn === view.you);
    }

    who(seat) {
        return seat === this.view.you ? 'あなた' : escapeHtml(this.view.players[seat].name);
    }

    render() {
        const view = this.view;
        if (!this.canAct() || !view.hand.includes(this.sel)) this.sel = null;
        $('#mode-info').textContent = view.phase === 'end' ? '終了' : `${view.deal}局目・山札 ${view.stock}`;
        $('#board').innerHTML = `
            <div class="seats">${view.players.map(p => this.seatHtml(p)).join('')}</div>
            <div class="stage">${this.stageHtml()}</div>
            <div class="hand">${view.hand.map(card => this.handCard(card)).join('')}</div>
            <div class="actions">${this.actionsHtml()}</div>`;
    }

    seatHtml(p) {
        const view = this.view;
        const points = view.dealPoints[p.id];
        return `<div class="seat ${view.turn === p.id ? 'active' : ''} ${p.id === view.you ? 'me' : ''}">
            <span class="s-name">${this.who(p.id)}${view.dealer === p.id ? '（親）' : ''}</span>
            <div class="s-line">合計 <b>${view.scores[p.id]}</b>　今の局 <b>${points > 0 ? '+' : ''}${points}</b></div>
            <div class="s-line">手札 ${p.count}枚</div></div>`;
    }

    stageHtml() {
        const view = this.view;
        const trick = view.trick.length ? view.trick : view.lastTrick?.plays ?? [];
        const winner = trick.length === 2 ? winnerIndex(trick) : -1;
        const cards = trick.map((p, i) => `<div class="play ${i === winner ? 'win' : ''}">${cardHtml(p.card)}<span>${this.who(p.seat)}${p.suit ? `・${SUIT_NAMES[p.suit]}` : ''}</span></div>`).join('');
        const lines = [];
        const last = view.history.at(-1);
        if (last && view.phase === 'play' && view.played.length < 4) lines.push(`前の局の点：${last.points.map((v, i) => `${this.who(i)} <b>${v > 0 ? '+' : ''}${v}</b>`).join('　')}`);
        if (!view.trick.length && view.lastTrick) {
            const { winner: seat, points } = view.lastTrick;
            lines.push(`<b>${this.who(seat)}</b>が取りました${points ? `（${points > 0 ? '+' : ''}${points}点）` : ''}`);
        }
        if (view.phase === 'play') lines.push(this.canAct() ? '札を1枚出します' : `<b>${this.who(view.turn)}</b>の番`);
        const taken = view.players.map(p => (view.taken[p.id].length ? `<p class="taken">${this.who(p.id)}の点札：${view.taken[p.id].map(chip).join(' ')}</p>` : '')).join('');
        return `<div class="trick">${cards}</div>${lines.map(l => `<p class="message">${l}</p>`).join('')}${taken}`;
    }

    handCard(card) {
        const view = this.view;
        const cls = `${this.canAct() ? (view.legal.includes(card) ? 'playable' : 'dim') : ''} ${card === this.sel ? 'picked' : ''}`;
        return cardHtml(card, { tag: 'button', cls });
    }

    actionsHtml() {
        const view = this.view;
        if (view.phase === 'end') return this.endButtons();
        if (!this.canAct() || !this.sel) return '';
        if (this.sel === SPEC && !view.trick.length) return '<button type="button" class="btn primary" data-act="play" data-suit="H">ハートで出す</button><button type="button" class="btn secondary" data-act="play" data-suit="S">スペードで出す</button>';
        return '<button type="button" class="btn primary" data-act="play">出す</button>';
    }

    onTap(event) {
        if (!this.canAct()) return;
        const target = event.target.closest('button');
        if (!target) return;
        if (target.dataset.act === 'play') return this.playSelected(target.dataset.suit);
        const card = target.dataset.card;
        if (!card) return;
        if (!this.view.legal.includes(card)) return this.error('同じマーク（なければ切り札）を出します');
        if (this.sel === card && !(card === SPEC && !this.view.trick.length)) return this.playSelected();
        music.play('select');
        this.sel = this.sel === card ? null : card;
        this.render();
    }

    playSelected(suit) {
        const card = this.sel;
        if (!card) return;
        this.sel = null;
        this.controller.send(suit ? { type: 'play', card, suit } : { type: 'play', card });
    }

    applyHint(command) {
        this.sel = command.card;
    }

    markHint(command) {
        const q = [`.hand [data-card="${command.card}"]`, command.suit ? `[data-act="play"][data-suit="${command.suit}"]` : '[data-act="play"]'];
        q.forEach(s => $(`#board ${s}`)?.classList.add('recommended'));
    }

    resultTitle(view) {
        return view.winners.length > 1 ? '引き分け' : null;
    }

    resultData(view) {
        const rows = view.players.map(p => ({ seat: p.id, score: `${view.scores[p.id]}点`, value: view.scores[p.id], sub: `${view.history.length}局` }));
        return { note: view.target === '1' ? '1局の点が高い人の勝ちです' : `${view.target}点に届いて、点が高い人の勝ちです`, rows: rows.sort((a, b) => b.value - a.value) };
    }
}
