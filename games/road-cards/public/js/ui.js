/** ぐるり街道レースの画面。車の状況・手札・使う相手のボタンを、ビューから描く */

import TableUI, { $, escapeHtml } from './table-ui.js';
import { music } from './music.js';
import { MIN_PLAYERS, MAX_PLAYERS, CARDS, canDrive } from './game.js';
import { renderHelpPictures } from './help-pictures.js';

const ICONS = {
    km: '<path d="M4 17h16M6 17l2-6h8l2 6M8 20h.01M16 20h.01M9 11V8h6v3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    attack: '<path d="M12 3 22 20H2z M12 9v5M12 17h.01" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
    fix: '<path d="M14 6a5 5 0 0 0-6 6l-5 5 4 4 5-5a5 5 0 0 0 6-6l-3 3-3-1-1-3z" fill="currentColor"/>',
    safe: '<path d="M12 3 20 6v6c0 5-4 8-8 9-4-1-8-4-8-9V6z" fill="currentColor"/>'
};
const NOTES = { km: '走る', attack: '相手に', fix: '直す', safe: '守る' };
const kindOf = (id) => (CARDS[id].km ? 'km' : CARDS[id].attack ? 'attack' : CARDS[id].fix ? 'fix' : 'safe');

export function cardHtml(id, { cls = '', tag = 'div', attrs = '' } = {}) {
    const kind = kindOf(id);
    return `<${tag} class="card ${kind} ${cls}" ${tag === 'button' ? 'type="button"' : ''} aria-label="${CARDS[id].name}" ${attrs}>
        <svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[kind]}</svg><b>${CARDS[id].name}</b><small>${NOTES[kind]}</small></${tag}>`;
}

export default class UI extends TableUI {
    constructor() {
        super({
            title: 'ぐるり街道レース', min: MIN_PLAYERS, max: MAX_PLAYERS, defaultCount: 2,
            settings: [{ key: 'target', label: '距離', options: [['700', '700km'], ['1000', '1000km']], default: '700' }]
        });
        $('#title-art').innerHTML = ['d100', 'hStop', 'rSpare', 'sSiren'].map(id => cardHtml(id)).join('');
        renderHelpPictures($('#help'), cardHtml);
    }

    resetSelection() {
        this.sel = null;
    }

    canAct(view = this.view) {
        return !!view && view.phase === 'play' && view.you !== null && view.turn === view.you;
    }

    name(seat) {
        return seat === this.view.you ? 'あなた' : escapeHtml(this.view.players[seat].name);
    }

    render(prev) {
        const view = this.view;
        if (!this.canAct() || (prev && prev.version !== view.version)) this.sel = null;
        $('#mode-info').textContent = view.phase === 'end' ? '終了' : `${view.goal}km・山札${view.drawCount}`;
        $('#board').innerHTML = `
            <div class="seats" style="--cols:2">${view.players.map(p => this.seatHtml(p)).join('')}</div>
            <div class="stage">${this.stageHtml()}</div>
            <div class="hand">${view.hand.map((id, i) => cardHtml(id, {
        tag: 'button', attrs: `data-index="${i}"`,
        cls: `${this.canAct() ? (view.targets[i]?.length ? 'playable' : 'dim') : ''} ${i === this.sel ? 'picked' : ''}`
    })).join('')}</div>
            <div class="actions">${this.actionsHtml()}</div>`;
    }

    seatHtml(p) {
        const view = this.view;
        const car = view.cars[p.id];
        const chips = [canDrive(car) ? '<span class="chip go">走行中</span>' : `<span class="chip bad">${car.battle ? CARDS[car.battle].name : '青信号待ち'}</span>`];
        if (car.limited) chips.push('<span class="chip bad">速度制限</span>');
        const safes = car.safeties.map(id => CARDS[id].name).join('・');
        return `<div class="seat ${view.turn === p.id ? 'active' : ''} ${p.id === view.you ? 'me' : ''}" data-seat="${p.id}">
            <span class="s-name">${this.name(p.id)}</span>
            <div class="s-line"><b>${car.km}</b>km ・ 札${p.count}</div>
            <div class="track"><i style="width:${Math.round(car.km / view.goal * 100)}%"></i></div>
            <div class="chips">${chips.join('')}</div>
            <div class="safes">${safes}</div></div>`;
    }

    stageHtml() {
        const view = this.view;
        const last = view.last;
        let text = '札を配りました';
        if (last?.kind === 'discard') text = `<b>${this.name(last.seat)}</b>が${CARDS[last.card].name}を捨てました`;
        else if (last?.kind === 'block') text = `<b>${this.name(last.target)}</b>が${CARDS[last.safety].name}で${CARDS[last.card].name}を防ぎました`;
        else if (last) text = CARDS[last.card].attack
            ? `<b>${this.name(last.seat)}</b>が<b>${this.name(last.target)}</b>に${CARDS[last.card].name}`
            : `<b>${this.name(last.seat)}</b>が${CARDS[last.card].name}を使いました`;
        const turn = view.phase !== 'play' ? '' : this.canAct() ? '札を1枚、使うか捨てます' : `<b>${this.name(view.turn)}</b>の番`;
        return `<p class="message">${text}</p><p class="message">${turn}</p>`;
    }

    actionsHtml() {
        const view = this.view;
        if (view.phase === 'end') return this.endButtons();
        if (!this.canAct() || this.sel === null) return '';
        const id = view.hand[this.sel];
        const uses = view.targets[this.sel].map(seat => `<button type="button" class="btn primary" data-use="${seat}">${CARDS[id].attack ? `${this.name(seat)}に出す` : '使う'}</button>`);
        return `${uses.join('')}<button type="button" class="btn secondary" data-discard>捨てる</button>`;
    }

    onTap(event) {
        if (!this.canAct()) return;
        const target = event.target.closest('button');
        if (!target) return;
        const index = this.sel;
        if (target.dataset.use !== undefined) {
            const attack = CARDS[this.view.hand[index]].attack;
            return this.send(attack ? { type: 'play', index, target: Number(target.dataset.use) } : { type: 'play', index });
        }
        if (target.dataset.discard !== undefined) return this.send({ type: 'discard', index });
        if (target.dataset.index === undefined) return;
        music.play('select');
        const next = Number(target.dataset.index);
        this.sel = this.sel === next ? null : next;
        this.render(this.view);
    }

    send(command) {
        this.sel = null;
        this.controller.send(command);
    }

    applyHint(command) {
        this.sel = command.index;
    }

    markHint(command) {
        $(`#board [data-index="${command.index}"]`)?.classList.add('recommended');
        const button = command.type === 'discard' ? '[data-discard]' : command.target === undefined ? '[data-use]' : `[data-use="${command.target}"]`;
        $(`#board ${button}`)?.classList.add('recommended');
    }

    resultData(view) {
        const rows = view.players.map(p => ({ seat: p.id, value: view.cars[p.id].km, score: `${view.cars[p.id].km}km`, sub: '' }));
        const done = view.winners.some(i => view.cars[i].km === view.goal);
        return { note: done ? `${view.goal}kmにちょうど着きました` : '手札がなくなったので、距離で決めました', rows: rows.sort((a, b) => b.value - a.value) };
    }
}
