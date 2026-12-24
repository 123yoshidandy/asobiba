/** まわる犯人の画面。席・出来事・手札・相手のボタンを、ビューから描く */

import TableUI, { $, escapeHtml } from './table-ui.js';
import { music } from './music.js';
import { MIN_PLAYERS, MAX_PLAYERS, CARDS } from './game.js';

export function cardHtml(id, { cls = '', tag = 'div', attrs = '' } = {}) {
    return `<${tag} class="card ${id} ${cls}" ${tag === 'button' ? 'type="button"' : ''} ${attrs}><b>${CARDS[id].name}</b><small>${CARDS[id].text}</small></${tag}>`;
}

const REASONS = { culprit: '犯人が逃げ切りました', detective: '探偵が犯人を当てました', dog: '番犬が犯人を見つけました' };

export default class UI extends TableUI {
    constructor() {
        super({ title: 'まわる犯人', min: MIN_PLAYERS, max: MAX_PLAYERS, defaultCount: 4 });
        $('#title-art').innerHTML = ['detective', 'culprit', 'alibi'].map(id => cardHtml(id)).join('');
    }

    resetSelection() {
        this.sel = null;
        this.dogTarget = null;
    }

    canAct(view = this.view) {
        if (!view || view.phase !== 'play' || view.you === null) return false;
        const p = view.pending;
        return p ? p.waiting.includes(view.you) && !p.done.includes(view.you) : view.turn === view.you;
    }

    name(seat) {
        return seat === this.view.you ? 'あなた' : escapeHtml(this.view.players[seat].name);
    }

    render(prev) {
        const view = this.view;
        if (!this.canAct() || (prev && prev.version !== view.version)) this.resetSelection();
        $('#mode-info').textContent = view.phase === 'end' ? '終了' : view.pending ? '札を渡しています' : `${this.plainName(view.turn)}の番`;
        const n = view.players.length;
        $('#board').innerHTML = `
            <div class="seats" style="--cols:${n <= 4 ? 2 : n <= 6 ? 3 : 4}">${view.players.map(p => this.seatHtml(p)).join('')}</div>
            <div class="stage">${this.stageHtml()}</div>
            <div class="hand">${view.hand.map((id, i) => cardHtml(id, {
        tag: 'button', attrs: `data-index="${i}"`,
        cls: `${this.canAct() ? (view.pending || view.playable[i] ? 'playable' : 'dim') : ''} ${i === this.sel ? 'picked' : ''}`
    })).join('')}</div>
            <div class="actions">${this.actionsHtml()}</div>`;
    }

    // textContent に入れる名前
    plainName(seat) {
        return seat === this.view.you ? 'あなた' : this.view.players[seat]?.name ?? '';
    }

    seatHtml(p) {
        const view = this.view;
        const active = view.pending ? view.pending.waiting.includes(p.id) && !view.pending.done.includes(p.id) : view.turn === p.id;
        const cards = view.reveal ? view.reveal[p.id].map(id => CARDS[id].name).join('・') || 'なし' : `手札${p.count}`;
        const tag = view.accomplices.includes(p.id) ? '<span class="tag">共犯</span>' : '';
        return `<div class="seat ${active ? 'active' : ''} ${p.id === view.you ? 'me' : ''}">
            <span class="s-name">${this.name(p.id)}</span>
            <div class="s-line">${view.reveal ? cards : `<b>${p.count}</b>枚`}${tag}</div>
            <div class="played">${view.table[p.id].slice(-3).map(id => CARDS[id].name).join('→')}</div></div>`;
    }

    // 公開された出来事の文
    eventText(e) {
        const who = (seat) => `<b>${this.name(seat)}</b>`;
        if (e.t === 'play') return `${who(e.seat)}が<b>${CARDS[e.card].name}</b>を出しました`;
        if (e.t === 'detect') return `${who(e.seat)}が${who(e.target)}を指しました。${e.hit ? '当たり！' : '「違います」'}`;
        if (e.t === 'dog') return `番犬が${who(e.target)}の札をめくると<b>${CARDS[e.found].name}</b>でした`;
        if (e.t === 'witness') return `${who(e.seat)}が${who(e.target)}の手札を見ました`;
        if (e.t === 'patrol') return `${who(e.seat)}が夜回りをしました`;
        return e.kind === 'trade' ? '札を取り替えました' : e.kind === 'pass' ? '全員が左どなりに1枚渡しました' : '全員が右どなりから1枚引きました';
    }

    // 自分だけが知ったこと
    privateText(e) {
        const who = (seat) => `<b>${this.name(seat)}</b>`;
        if (e.t === 'witness') return `${who(e.target)}の手札：${e.mine.cards.map(id => CARDS[id].name).join('・') || 'なし'}`;
        if (e.t === 'patrol') return `犯人を持っているのは${who(e.mine.holder)}`;
        const parts = [];
        if (e.mine.gave) parts.push(`${who(e.mine.to)}へ<b>${CARDS[e.mine.gave].name}</b>`);
        if (e.mine.got) parts.push(`${who(e.mine.from)}から<b>${CARDS[e.mine.got].name}</b>`);
        return parts.join('、');
    }

    stageHtml() {
        const view = this.view;
        const recent = view.events.slice(-2).map(e => `<p class="message">${this.eventText(e)}</p>`).join('');
        const notes = view.events.filter(e => e.mine).slice(-2);
        const box = notes.length ? `<div class="note-box">あなただけが知っていること<br>${notes.map(e => this.privateText(e)).join('<br>')}</div>` : '';
        let turn = '';
        if (view.pending) turn = this.canAct() ? `${this.name(view.pending.type === 'pass' ? this.leftOf(view.you) : view.pending.actor === view.you ? view.pending.target : view.pending.actor)}に渡す札を選びます` : 'ほかの人が札を選んでいます';
        else if (view.phase === 'play') turn = this.canAct() ? '札を1枚出します' : '';
        return `${recent}${box}<p class="message">${turn}</p>`;
    }

    leftOf(seat) {
        const list = this.view.pending.waiting;
        return list[(list.indexOf(seat) + 1) % list.length];
    }

    actionsHtml() {
        const view = this.view;
        if (view.phase === 'end') return this.endButtons();
        if (!this.canAct() || this.sel === null) return '';
        if (view.pending) return '<button type="button" class="btn primary" data-give>渡す</button>';
        const targets = view.targets[this.sel];
        if (!targets) return '<button type="button" class="btn primary" data-play>出す</button>';
        if (this.dogTarget !== null) {
            const length = view.players[this.dogTarget].count;
            return `<span>${this.name(this.dogTarget)}の札：</span>${Array.from({ length }, (_, i) => `<button type="button" class="card back pick" data-pick="${i}" aria-label="${i + 1}枚目"></button>`).join('')}`;
        }
        return targets.map(seat => `<button type="button" class="btn primary" data-target="${seat}">${this.name(seat)}</button>`).join('');
    }

    onTap(event) {
        if (!this.canAct()) return;
        const button = event.target.closest('button');
        if (!button) return;
        const data = button.dataset;
        const index = this.sel;
        if (data.give !== undefined) return this.send({ type: 'give', index });
        if (data.play !== undefined) return this.send({ type: 'play', index });
        if (data.target !== undefined) {
            const target = Number(data.target);
            if (this.view.hand[index] !== 'dog') return this.send({ type: 'play', index, target });
            this.dogTarget = target;
            return this.render(this.view);
        }
        if (data.pick !== undefined) return this.send({ type: 'play', index, target: this.dogTarget, pick: Number(data.pick) });
        if (data.index === undefined) return;
        const next = Number(data.index);
        if (!this.view.pending && !this.view.playable[next]) {
            return this.error(this.view.hand[next] === 'culprit' ? '犯人は、最後の1枚になったら出せます' : '最初は通報者を出します');
        }
        music.play('select');
        this.sel = this.sel === next ? null : next;
        this.dogTarget = null;
        this.render(this.view);
    }

    send(command) {
        this.resetSelection();
        this.controller.send(command);
    }

    applyHint(command) {
        this.sel = command.index;
        this.dogTarget = command.pick === undefined ? null : command.target;
    }

    markHint(command) {
        $(`#board [data-index="${command.index}"]`)?.classList.add('recommended');
        const button = command.type === 'give' ? '[data-give]' : command.pick !== undefined ? `[data-pick="${command.pick}"]`
            : command.target !== undefined ? `[data-target="${command.target}"]` : '[data-play]';
        $(`#board ${button}`)?.classList.add('recommended');
    }

    resultData(view) {
        const rows = view.players.map(p => ({
            seat: p.id, score: view.winners.includes(p.id) ? '勝ち' : '―',
            sub: p.id === view.result.culprit ? '犯人' : view.accomplices.includes(p.id) ? '共犯' : ''
        }));
        return { note: REASONS[view.result.reason], rows: rows.sort((a, b) => view.winners.includes(b.seat) - view.winners.includes(a.seat)) };
    }
}
