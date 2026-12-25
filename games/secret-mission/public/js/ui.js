/** ひそか隊の任務の画面。任務の進み・席・話・ボタンを、ビューから描く */

import TableUI, { $, escapeHtml } from './table-ui.js';
import { music } from './music.js';
import { MIN_PLAYERS, MAX_PLAYERS, MAX_REJECTS, SAYINGS } from './game.js';

const MASK = '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M4 26c10-10 22-6 28-2 6-4 18-8 28 2-3 15-14 18-22 12l-6-5-6 5c-8 6-19 3-22-12z" fill="#f2c14e"/><circle cx="19" cy="28" r="5" fill="#1f2440"/><circle cx="45" cy="28" r="5" fill="#1f2440"/></svg>';

export default class UI extends TableUI {
    constructor() {
        super({ title: 'ひそか隊の任務', min: MIN_PLAYERS, max: MAX_PLAYERS, defaultCount: 6 });
        $('#title-art').innerHTML = MASK;
    }

    resetSelection() {
        this.chosen = [];
        this.target = null;
        this.stage = '';
    }

    canAct(view = this.view) {
        if (!view || view.you === null || view.phase === 'end') return false;
        if (view.phase === 'team') return view.leader === view.you;
        if (view.phase === 'vote') return !view.voted[view.you];
        return view.team.includes(view.you) && !view.played.includes(view.you);
    }

    who(seat) {
        return seat === this.view.you ? 'あなた' : escapeHtml(this.view.players[seat].name);
    }

    render() {
        const view = this.view;
        const stage = `${view.phase}:${view.mission}:${view.proposals.length}`;
        if (stage !== this.stage) {
            this.stage = stage;
            this.chosen = [];
            this.target = null;
        }
        $('#mode-info').textContent = view.phase === 'end' ? '終了' : `任務 ${view.mission + 1}・否決 ${view.rejects}/${MAX_REJECTS}`;
        $('#board').innerHTML = `
            ${this.trackHtml()}
            <div class="seats">${view.players.map(p => this.seatHtml(p)).join('')}</div>
            <div class="stage">${this.stageHtml()}</div>
            <div class="actions">${this.actionsHtml()}</div>`;
    }

    trackHtml() {
        const view = this.view;
        return `<div class="track">${view.sizes.map((size, i) => {
            const r = view.results[i];
            const cls = r ? (r.success ? 'ok' : 'ng') : (i === view.mission && view.phase !== 'end' ? 'now' : '');
            return `<span class="dot ${cls}" aria-label="任務${i + 1}">${r ? (r.success ? '成' : '失') : `${size}${view.needs[i] > 1 ? '*' : ''}`}</span>`;
        }).join('')}</div>`;
    }

    seatHtml(p) {
        const view = this.view;
        const inTeam = view.team.includes(p.id);
        const chosen = view.phase === 'team' && this.chosen.includes(p.id);
        const spy = view.spies.includes(p.id);
        const marks = [];
        if (view.leader === p.id && view.phase !== 'end' && view.phase !== 'mission') marks.push('リーダー');
        if (inTeam && view.phase !== 'team') marks.push('班');
        if (view.phase === 'vote') marks.push(view.voted[p.id] ? '投票済' : '考え中');
        const last = view.proposals.at(-1);
        if (view.phase !== 'vote' && last) marks.push(last.votes[p.id] ? '賛成' : '反対');
        if (spy) marks.push('裏切り者');
        return `<button type="button" class="seat ${chosen || (inTeam && view.phase !== 'team') ? 'chosen' : ''} ${spy ? 'spy' : ''} ${this.target === p.id ? 'target' : ''} ${p.id === view.you ? 'me' : ''} ${view.phase === 'team' && view.leader === p.id ? 'active' : ''}" data-seat="${p.id}">
            <span class="s-name">${this.who(p.id)}</span>
            <span class="s-line">${marks.join('・')}</span></button>`;
    }

    stageHtml() {
        const view = this.view;
        const lines = [];
        if (view.you !== null) lines.push(`<p class="role ${view.spy ? 'bad' : 'good'}">あなたは${view.spy ? '裏切り者' : '味方'}です</p>`);
        const last = view.proposals.at(-1);
        const result = view.results.at(-1);
        if (view.phase === 'team' && result && last?.approved) lines.push(`<p class="message">前の任務は<b>${result.success ? '成功' : '失敗'}</b>（失敗の札 ${result.fails}枚）</p>`);
        if (view.phase === 'team' && last && !last.approved) lines.push('<p class="message">前の提案は<b>否決</b>されました</p>');
        if (view.phase === 'team') lines.push(`<p class="message">${this.canAct() ? `席を押して<b>${view.sizes[view.mission]}人</b>の班を選びます` : `<b>${this.who(view.leader)}</b>が班を選んでいます`}</p>`);
        if (view.phase === 'vote') lines.push(`<p class="message">班：<b>${view.team.map(s => this.who(s)).join('・')}</b><br>${this.canAct() ? '賛成か反対を投票します' : 'ほかの人の投票を待っています'}</p>`);
        if (view.phase === 'mission') lines.push(`<p class="message">${this.canAct() ? '任務の札をひそかに出します' : '班が任務に出ています'}</p>`);
        if (view.phase === 'end') lines.push(`<p class="message"><b>${view.spiesWin ? '裏切り者' : '味方'}の勝ち</b>：${view.reason}</p>`, this.cardsHtml());
        if (view.talk.length && view.phase !== 'end') lines.push(`<ul class="talk">${view.talk.slice(-3).map(t => `<li>${escapeHtml(t)}</li>`).join('')}</ul>`);
        return lines.join('');
    }

    cardsHtml() {
        const view = this.view;
        const rows = view.cards.map((cards, i) => {
            const bad = Object.keys(cards).filter(s => !cards[s]).map(s => this.who(Number(s)));
            return `<li>任務${i + 1}の失敗：${bad.length ? bad.join('・') : 'なし'}</li>`;
        });
        return `<ul class="talk">${rows.join('')}</ul>`;
    }

    actionsHtml() {
        const view = this.view;
        if (view.phase === 'end') return this.endButtons();
        if (!this.canAct()) return '';
        if (view.phase === 'team') {
            const ready = this.chosen.length === view.sizes[view.mission];
            return `<button type="button" class="btn primary" data-act="team" ${ready ? '' : 'disabled'}>この班で出す（${this.chosen.length}/${view.sizes[view.mission]}）</button>`;
        }
        if (view.phase === 'mission') {
            return `<button type="button" class="btn primary" data-act="success">成功</button>${view.spy ? '<button type="button" class="btn secondary" data-act="fail">失敗</button>' : ''}`;
        }
        const say = view.spoke.includes(view.you) ? '' : `<div class="say">
            ${['yes', 'no', 'me'].map(k => `<button type="button" data-say="${k}">${SAYINGS[k]().replace('この班', '').replace(/^に|です$/g, '')}</button>`).join('')}
            <button type="button" data-say="trust">信じる</button><button type="button" data-say="doubt">あやしい</button></div>`;
        return `${say}<button type="button" class="btn primary" data-act="approve">賛成</button><button type="button" class="btn secondary" data-act="reject">反対</button>`;
    }

    onTap(event) {
        if (!this.canAct()) return;
        const target = event.target.closest('button');
        if (!target) return;
        // 操作した直後の2回目の押しは、同じ場所に出た次のボタンに当たるので捨てる（キーボードは detail が 0）
        if (event.detail > 0 && performance.now() - this.sentAt < 400) return;
        const view = this.view;
        if (target.dataset.seat !== undefined) {
            const seat = Number(target.dataset.seat);
            if (view.phase === 'team') {
                if (this.chosen.includes(seat)) this.chosen = this.chosen.filter(s => s !== seat);
                else if (this.chosen.length < view.sizes[view.mission]) this.chosen.push(seat);
            } else if (view.phase === 'vote' && seat !== view.you) this.target = this.target === seat ? null : seat;
            else return;
            music.play('select');
            return this.render();
        }
        const kind = target.dataset.say;
        if (kind) {
            if (kind === 'trust' || kind === 'doubt') {
                if (this.target === null) return this.error('先に、相手の席を押してください');
                return this.send({ type: 'say', kind, target: this.target });
            }
            return this.send({ type: 'say', kind });
        }
        const act = target.dataset.act;
        if (act === 'team') return this.send({ type: 'team', members: this.chosen });
        if (act === 'approve' || act === 'reject') return this.send({ type: 'vote', approve: act === 'approve' });
        if (act === 'success' || act === 'fail') return this.send({ type: 'mission', success: act === 'success' });
    }

    send(command) {
        this.sentAt = performance.now();
        this.controller.send(command);
    }

    applyHint(command) {
        if (command.type === 'team') this.chosen = [...command.members];
    }

    markHint(command) {
        const q = command.type === 'team' ? ['[data-act="team"]']
            : command.type === 'vote' ? [`[data-act="${command.approve ? 'approve' : 'reject'}"]`]
                : [`[data-act="${command.success ? 'success' : 'fail'}"]`];
        q.forEach(s => $(`#board ${s}`)?.classList.add('recommended'));
    }

    resultTitle(view) {
        return `${view.spiesWin ? '裏切り者' : '味方'}の勝ち`;
    }

    resultData(view) {
        const rows = view.players.map(p => ({ seat: p.id, score: view.spies.includes(p.id) ? '裏切り者' : '味方', sub: '' }));
        return { note: view.reason, rows };
    }
}
