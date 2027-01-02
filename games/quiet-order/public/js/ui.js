/**
 * ザ・マインドの画面。上から、仲間の枚数・場の札・自分の手札
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 */

import Shell, { $, escapeHtml } from './shell.js';
import { LENGTHS, MAX_PLAYERS, MIN_PLAYERS } from './game.js';
import { CPU_OPTIONS } from './cpu-player.js';
import { music } from './music.js';
import { currentUser } from './netplay/user-stats.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#setup-rows'));

const PING_MS = 800;   // オンラインで CPU の仲間がいるときに、サーバーへ時間を確かめさせる間隔
const LENGTH_VALUES = LENGTHS.map(n => ({ value: n, label: `${n}段` }));
const ROWS = [
    { key: 'count', label: '人数', values: [2, 3, 4].map(n => ({ value: n, label: `${n}人` })), default: 3 },
    { key: 'levels', label: '長さ', values: LENGTH_VALUES, default: LENGTHS[0] },
    { key: 'level', label: '仲間', values: CPU_OPTIONS, default: 'normal' }
];

export default class UI extends Shell {
    constructor() {
        super({
            id: 'quiet-order',
            title: 'ザ・マインド',
            rows: ROWS,
            Controller: LocalGameController,
            saves: { load: loadSavedGame, peek: peekSavedGame, clear: clearSavedGame },
            setup: (settings) => ({
                players: [{ name: currentUser() || 'あなた', isCPU: false },
                    ...Array.from({ length: settings.count - 1 }, (_, i) => ({ name: `CPU${i + 1}`, isCPU: true }))],
                options: { levels: settings.levels },
                level: settings.level
            }),
            lobby: {
                minPlayers: MIN_PLAYERS,
                maxPlayers: MAX_PLAYERS,
                cpuStepDelayMs: 1200,
                settings: [
                    { key: 'levels', label: '長さ', options: LENGTH_VALUES },
                    { key: 'cpuLevel', label: 'CPU の強さ', options: CPU_OPTIONS }
                ]
            }
        });
        $('#title-art').innerHTML = [7, 24, 58, 91].map(n => `<span class="num-card">${n}</span>`).join('');
        // 遊び方や履歴を開いている間と、画面を離れたときは、CPU の時間を止める
        document.querySelectorAll('#help, #log-dialog').forEach((dialog) => {
            dialog.addEventListener('close', () => this.setPaused(false));
        });
        ['#open-help-game', '#open-log'].forEach(id => $(id).addEventListener('click', () => this.setPaused(true)));
        document.addEventListener('visibilitychange', () => { if (document.hidden) this.setPaused(true); });
        window.addEventListener('blur', () => this.setPaused(true)); // 窓が見えたまま操作がほかに移ったときも止める
        // 「準備OK」や「出す」の直後の2回目の押しは、同じ場所に出た次の札の「出す」に当たるので捨てる（キーボードは detail が 0）
        $('#actions').addEventListener('click', (event) => {
            if (event.detail > 0 && performance.now() - this.sentAt < 400) event.stopPropagation();
        }, true);
    }

    setPaused(paused) {
        if (!this.controller || this.controller.isOnline) return;
        if (paused) this.controller.pause();
        else this.controller.resume();
        this.onUpdate();
    }

    began() {
        // 続きからは、自分で再開するまで時間を進めない
        if (!this.controller.isOnline && this.controller.game.commands.length) this.controller.pause();
        this.html = '';
        clearInterval(this.pinger);
        if (this.controller.isOnline) {
            this.pinger = setInterval(() => {
                const view = this.view;
                if (view?.phase === 'play' && view.players.some(p => p.isCPU && view.counts[p.id] > 0)) this.controller?.net?.ping();
            }, PING_MS);
        }
    }

    stopped() {
        clearInterval(this.pinger);
    }

    canAct() {
        const view = this.view;
        return !!view && !view.paused && view.you !== null && view.actors.includes(view.you);
    }

    tapped(el) {
        if (el.dataset.tap === 'resume') return this.setPaused(false);
        if (!this.canAct()) return undefined;
        this.hint = null;
        this.sentAt = performance.now();
        if (el.dataset.tap === 'ready') this.controller.send({ type: 'ready' });
        else if (el.dataset.tap === 'play') this.controller.send({ type: 'play', card: this.view.hand[0] });
        return undefined;
    }

    showHint() {
        if (!this.canAct() || this.controller.isOnline) return;
        const command = this.controller.hint();
        if (!command) return;
        music.play('select');
        this.hint = { at: this.view.logCount, command };
        this.render();
    }

    effects(before, view) {
        if (before === view || before.logCount === view.logCount) {
            if (before.phase === 'ready' && view.phase === 'play') music.play('turn');
            return;
        }
        if (view.phase === 'end') music.play(view.won ? 'win' : 'lose', { delay: 0.2 });
        else if (view.mistakes > before.mistakes) music.play('error');
        else if (view.level > before.level) music.play('gain');
        else music.play('place');
    }

    nameOf(seat) {
        return seat === this.view.you ? 'あなた' : this.view.players[seat].name;
    }

    lastText() {
        const { last } = this.view;
        if (!last) return '言葉を交わさず、小さい順に';
        if (last.dropped.length) return `ミス！${this.nameOf(last.seat)}の${last.card}より前に ${last.dropped.map(d => d.card).join('・')}`;
        return last.cleared ? `${last.cleared}段目を越えました` : `${this.nameOf(last.seat)}が${last.card}を出しました`;
    }

    guide() {
        const view = this.view;
        if (view.phase === 'end') return this.resultText(view).title;
        if (view.paused) return '一時停止中';
        if (this.hint) {
            const { command } = this.hint;
            return command.type === 'ready' ? 'おすすめ：準備OK' : `差は${command.gap}。約${Math.round(command.wait / 1000)}秒待つのが目安`;
        }
        if (view.phase === 'ready') return view.you !== null && !view.ready[view.you] ? '手札を見たら、準備OKを押します' : '全員の準備を待っています';
        if (view.you === null) return '観戦しています';
        return view.hand.length ? '今だと思ったら出します' : '手札はありません。見守ります';
    }

    render() {
        const view = this.view;
        if (!view) return;
        $('#mode-info').textContent = view.phase === 'end' ? '終了' : `${view.level}段 ♥${view.lives}`;
        const others = view.players.filter(p => p.id !== view.you).map((p) => {
            const count = view.counts[p.id];
            const mark = view.phase === 'ready' && view.ready[p.id] ? '<em>OK</em>' : '';
            const shown = view.hands ? view.hands[p.id].join(' ') : `${count}枚`;
            return `<li><b class="ellipsis">${escapeHtml(p.name)}</b><span class="backs" aria-hidden="true">${'<i></i>'.repeat(Math.min(count, 8))}</span><span>${shown}</span>${mark}</li>`;
        }).join('');
        const top = view.pile.at(-1);
        const beat = view.phase === 'play' && !view.paused ? '<span class="beat" aria-hidden="true"><i></i></span>' : '<span class="beat still" aria-hidden="true"></span>';
        const center = view.paused ? '<button type="button" class="btn primary" data-tap="resume">再開する</button>'
            : `<span class="pile-card ${top ? 'fresh' : ''}">${top ?? '―'}</span>${beat}<span class="under">${view.pile.slice(-6, -1).join('　')}</span>`;
        const hand = view.hand.map((n, i) => `<span class="num-card ${i === 0 ? 'next' : ''}">${n}</span>`).join('');
        // 同じ場面の描き直しで、拍の動きが最初に戻らないようにする
        const html = `<ul class="others">${others}</ul><div class="center">${center}</div><div class="hand">${view.you === null ? '' : hand}</div>`;
        if (html !== this.html || !$('#table').firstChild) $('#table').innerHTML = html;
        this.html = html;
        $('#message').innerHTML = `<div class="last">${escapeHtml(this.lastText())}</div><div>${escapeHtml(this.guide())}</div>`;
        let actions;
        if (view.phase === 'end') actions = this.endActions();
        else if (view.you === null) actions = '<span class="act-label">観戦しています</span>';
        else if (view.phase === 'ready') actions = `<button type="button" class="btn primary" data-tap="ready" ${this.canAct() ? '' : 'disabled'}>準備OK</button>`;
        else actions = `<button type="button" class="btn primary play ${this.hint ? 'recommended' : ''}" data-tap="play" ${this.canAct() ? '' : 'disabled'}>${view.hand.length ? `${view.hand[0]} を出す` : '手札なし'}</button>`;
        $('#actions').innerHTML = actions;
        $('#hint').hidden = Boolean(this.controller.isOnline);
        $('#hint').disabled = !this.canAct();
    }

    outcome(view) {
        return view.won ? 'win' : 'loss';
    }

    resultText(view) {
        return {
            title: view.won ? '成功！' : '失敗',
            note: `${view.level}/${view.levels}段目まで。ミスは${view.mistakes}回、残りライフは${view.lives}`
        };
    }
}
