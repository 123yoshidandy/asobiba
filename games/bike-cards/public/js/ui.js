/** 追い風ペダルの画面。席・コース・2台の手札を、ビューから描く */

import TableUI, { $, escapeHtml } from './table-ui.js';
import { music } from './music.js';
import { MIN_PLAYERS, MAX_PLAYERS, COURSES, RIDERS, RIDER_NAMES, TIRED, valueOf } from './game.js';
import { renderHelpPictures } from './help-pictures.js';

const MARKS = { r: '粘', s: '瞬' };
const cardHtml = (card, { cls = '', tag = 'div', attrs = '' } = {}) => `<${tag} class="card ${card === TIRED ? 'tired' : ''} ${cls}" ${tag === 'button' ? 'type="button"' : ''} ${attrs} aria-label="${card === TIRED ? '疲れの' : ''}${valueOf(card)}">
    <span class="big">${valueOf(card)}</span>${card === TIRED ? '<small>疲れ</small>' : ''}</${tag}>`;
const bike = (rider) => `<span class="bike p${rider.seat}">${MARKS[rider.type]}</span>`;

export default class UI extends TableUI {
    constructor() {
        super({
            title: '追い風ペダル', min: MIN_PLAYERS, max: MAX_PLAYERS, defaultCount: 3,
            settings: [{ key: 'course', label: 'コース', default: 'plain', options: [['plain', '平原'], ['pass', '峠'], ['hills', '丘'], ['coast', '海'], ['summit', '山頂']] }]
        });
        $('#title-art').innerHTML = [3, 5, 9].map(c => cardHtml(c)).join('');
        renderHelpPictures($('#help'));
    }

    resetSelection() {
        this.sel = { r: null, s: null };
    }

    canAct(view = this.view) {
        return Boolean(view && view.you !== null && view.phase === 'choose' && !view.done[view.you]);
    }

    who(seat) {
        return seat === this.view.you ? 'あなた' : escapeHtml(this.view.players[seat].name);
    }

    render() {
        const view = this.view;
        if (!this.canAct() || view.round !== this.selRound) this.resetSelection();
        this.selRound = view.round;
        const course = COURSES[view.course];
        $('#mode-info').textContent = view.phase === 'end' ? '終了' : `${course.name}・${view.round}回目`;
        $('#board').innerHTML = `
            <div class="seats">${view.players.map(p => this.seatHtml(p)).join('')}</div>
            <div class="stage">${this.trackHtml(course)}${this.messageHtml()}</div>
            <div class="hands">${this.handsHtml()}</div>
            <div class="actions">${this.actionsHtml()}</div>`;
    }

    seatHtml(p) {
        const view = this.view;
        const own = view.riders.filter(r => r.seat === p.id);
        const left = COURSES[view.course].finish - Math.max(...own.map(r => r.pos));
        const moves = view.lastRound?.moves.filter(m => m.seat === p.id) ?? [];
        const last = RIDERS.map(t => moves.find(m => m.type === t)).filter(Boolean).map(m => `${MARKS[m.type]}${valueOf(m.card)}`).join(' ');
        return `<div class="seat ${view.phase === 'choose' && !view.done[p.id] ? 'active' : ''} ${p.id === view.you ? 'me' : ''}">
            <div class="s-name"><i class="bike p${p.id}"></i><span>${this.who(p.id)}</span></div>
            <div class="s-line">${left > 0 ? `あと<b>${left}</b>` : '<b>ゴール</b>'}${last ? `　${last}` : ''}</div></div>`;
    }

    trackHtml(course) {
        const view = this.view;
        const cells = [...course.road].map((kind, i) => {
            const here = view.riders.filter(r => r.pos === i).sort((a, b) => a.lane - b.lane);
            return `<div class="sq ${kind} ${i === course.finish ? 'goal' : ''}">${i % 10 === 0 ? `<i>${course.finish - i > 0 ? course.finish - i : ''}</i>` : ''}${here.map(bike).join('')}</div>`;
        }).join('');
        return `<div class="track">${cells}</div>`;
    }

    messageHtml() {
        const view = this.view;
        const tired = view.lastRound?.tired.filter(t => t.seat === view.you) ?? [];
        const parts = tired.length ? [`疲れ：${tired.map(t => RIDER_NAMES[t.type]).join('・')}`] : [];
        if (view.phase === 'choose') parts.push(this.canAct() ? '札を1枚ずつ選びます' : 'ほかの人が選んでいます');
        return parts.length ? `<p class="message">${parts.join('　')}</p>` : '';
    }

    handsHtml() {
        const view = this.view;
        if (!view.hand) return '';
        return RIDERS.map(type => {
            const chosen = view.chosen?.[type] ?? null;
            const at = chosen === null ? this.sel[type] : view.hand[type].indexOf(chosen);
            return `<div class="row2"><span>${RIDER_NAMES[type]}</span>${view.hand[type].map((card, i) => cardHtml(card, { tag: 'button', cls: i === at ? 'picked' : '', attrs: `data-rider="${type}" data-at="${i}"` })).join('')}</div>`;
        }).join('');
    }

    actionsHtml() {
        const view = this.view;
        if (view.phase === 'end') return this.endButtons();
        if (!this.canAct()) return '';
        const ready = RIDERS.every(t => this.sel[t] !== null);
        return `<button type="button" class="btn primary" data-act="play" ${ready ? '' : 'disabled'}>決定</button>`;
    }

    onTap(event) {
        if (!this.canAct()) return;
        const target = event.target.closest('button');
        if (!target) return;
        if (target.dataset.rider) {
            music.play('select');
            this.sel[target.dataset.rider] = Number(target.dataset.at);
            return this.render();
        }
        if (target.dataset.act === 'play') {
            const [r, s] = RIDERS.map(t => this.view.hand[t][this.sel[t]]);
            if (r !== undefined && s !== undefined) this.controller.send({ type: 'play', r, s });
        }
    }

    applyHint(command) {
        RIDERS.forEach(t => { this.sel[t] = this.view.hand[t].indexOf(command[t]); });
    }

    markHint(command) {
        RIDERS.forEach(t => $(`#board [data-rider="${t}"][data-at="${this.view.hand[t].indexOf(command[t])}"]`)?.classList.add('recommended'));
        $('#board [data-act="play"]')?.classList.add('recommended');
    }

    resultData(view) {
        const finish = COURSES[view.course].finish;
        const rows = view.players.map(p => {
            const best = view.riders.findIndex(r => r.seat === p.id);
            const rider = view.riders[best];
            return { seat: p.id, order: best, score: rider.pos >= finish ? 'ゴール' : `あと${finish - rider.pos}`, sub: `${RIDER_NAMES[rider.type]}・${view.round}回` };
        });
        return { note: 'いちばん先まで進んだ自転車の持ち主の勝ちです', rows: rows.sort((a, b) => a.order - b.order) };
    }
}
