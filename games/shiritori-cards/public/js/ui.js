/**
 * かな札しりとりの画面。上から、相手の枚数・場の字・自分の手札・言葉の入力
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 * 入力欄は描き直さない（かな漢字変換の途中で消えないように、index.html に置いたまま使う）
 */

import Shell, { $, escapeHtml } from './shell.js';
import { HAND_SIZES, MAX_PLAYERS, MIN_PLAYERS } from './game.js';
import { CPU_OPTIONS } from './cpu-player.js';
import { toHiragana } from './kana.js';
import { resultSound } from './game-view.js';
import { music } from './music.js';
import { currentUser } from './netplay/user-stats.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#setup-rows'));

const GUARD_MS = 450;  // 場の字が替わった直後の、押し直しは無視する
const PING_MS = 800;   // オンラインで CPU がいるときに、サーバーへ時間を確かめさせる間隔
const HAND_VALUES = HAND_SIZES.map((n) => ({ value: n, label: `${n}枚` }));
const ROWS = [
    { key: 'count', label: '人数', values: [2, 3, 4, 5, 6].map((n) => ({ value: n, label: `${n}人` })), default: 2 },
    { key: 'handSize', label: '手札', values: HAND_VALUES, default: HAND_SIZES[0] },
    { key: 'level', label: 'CPU', values: CPU_OPTIONS, default: 'normal' }
];

export default class UI extends Shell {
    constructor() {
        super({
            id: 'shiritori-cards',
            title: 'かな札しりとり',
            rows: ROWS,
            Controller: LocalGameController,
            saves: { load: loadSavedGame, peek: peekSavedGame, clear: clearSavedGame },
            setup: (settings) => ({
                players: [{ name: currentUser() || 'あなた', isCPU: false },
                    ...Array.from({ length: settings.count - 1 }, (_, i) => ({ name: `CPU${i + 1}`, isCPU: true }))],
                options: { handSize: settings.handSize },
                level: settings.level
            }),
            lobby: {
                minPlayers: MIN_PLAYERS,
                maxPlayers: MAX_PLAYERS,
                cpuStepDelayMs: 1200,
                settings: [
                    { key: 'handSize', label: '手札', options: HAND_VALUES },
                    { key: 'cpuLevel', label: 'CPU の強さ', options: CPU_OPTIONS }
                ]
            }
        });
        $('#title-art').innerHTML = ['し', 'り', 'と', 'り'].map((ch) => `<span class="kana-card">${ch}</span>`).join('');
        this.bindInput();
        // 遊び方や履歴を開いている間と、画面を離れたときは、CPU の時間を止める
        document.querySelectorAll('#help, #log-dialog').forEach((dialog) => {
            dialog.addEventListener('close', () => this.setPaused(false));
        });
        ['#open-help-game', '#open-log'].forEach((id) => $(id).addEventListener('click', () => this.setPaused(true)));
        document.addEventListener('visibilitychange', () => { if (document.hidden) this.setPaused(true); });
    }

    // 変換を確定する Enter では送らない。Enter は自分で扱い、フォームの自動の送信はさせない
    bindInput() {
        const input = $('#word');
        let composing = false;
        input.addEventListener('compositionstart', () => { composing = true; });
        input.addEventListener('compositionend', () => { composing = false; });
        input.addEventListener('keydown', (event) => {
            if (event.key !== 'Enter') return;
            event.preventDefault();
            if (composing || event.isComposing || event.keyCode === 229) return;
            this.say();
        });
        $('#say').addEventListener('submit', (event) => {
            event.preventDefault();
            this.say();
        });
        // 「出す」を押しても、キーボードを閉じない
        $('#say button').addEventListener('mousedown', (event) => event.preventDefault());
    }

    say() {
        if (!this.canAct()) return;
        const word = toHiragana($('#word').value);
        if (!word) return;
        this.hint = null;
        this.sent = word;
        this.controller.send({ type: 'say', word, field: this.view.fieldId });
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
        this.sent = '';
        this.fieldId = null;
        this.guardUntil = 0;
        $('#word').value = '';
        clearInterval(this.pinger);
        if (this.controller.isOnline) {
            this.pinger = setInterval(() => {
                const view = this.view;
                if (view?.phase === 'play' && view.players.some((p) => p.isCPU)) this.controller?.net?.ping();
            }, PING_MS);
        }
    }

    stopped() {
        clearInterval(this.pinger);
    }

    canAct() {
        const view = this.view;
        return !!view && !view.paused && view.you !== null && view.phase === 'play';
    }

    tapped(el) {
        if (el.dataset.tap === 'resume') return this.setPaused(false);
        // 「むり」の二度押しで、替わったばかりの字をパスしない（「交換」も同じ）
        if (!this.canAct() || performance.now() < this.guardUntil) return undefined;
        this.hint = null;
        this.controller.send({ type: el.dataset.tap, field: this.view.fieldId });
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
        if (before === view || before.logCount === view.logCount) return;
        if (view.phase === 'end') music.play(resultSound(view), { delay: 0.2 });
        else if (view.last?.type === 'say') music.play('place');
        else if (view.last?.type === 'flip') music.play('turn');
        else music.play('select');
    }

    nameOf(seat) {
        return seat === this.view.you ? 'あなた' : this.view.players[seat].name;
    }

    lastText() {
        const { last } = this.view;
        if (!last) return '場の字で始まる言葉を早く言おう';
        if (last.type === 'say') return `${this.nameOf(last.seat)}：${last.word}`;
        if (last.type === 'flip') return 'だれも出せず、場の字が替わりました';
        return `${this.nameOf(last.seat)}が${last.type === 'pass' ? '「むり」' : '手札を交換'}`;
    }

    guide() {
        const view = this.view;
        if (view.phase === 'end') return this.resultText(view).title;
        if (view.paused) return '一時停止中';
        if (this.hint) {
            const { command } = this.hint;
            if (command.type === 'say') return `ヒント：「${command.word.slice(0, 2)}…」（${command.word.length}文字）`;
            return command.type === 'pass' ? '言える言葉がありません。「むり」を' : '手札の交換がおすすめです';
        }
        if (view.you === null) return '観戦しています';
        if (view.passed[view.you]) return 'ほかの人を待っています（出せれば出せます）';
        return `「${view.field}」で始まり、手札の字で終わる言葉`;
    }

    render() {
        const view = this.view;
        if (!view) return;
        if (view.fieldId !== this.fieldId) {
            if (this.fieldId !== null) this.guardUntil = performance.now() + GUARD_MS;
            this.fieldId = view.fieldId;
        }
        // 自分の言葉が出たら、欄を空にする
        if (view.last?.type === 'say' && view.last.seat === view.you && view.last.word === this.sent) {
            $('#word').value = '';
            this.sent = '';
        }
        $('#mode-info').textContent = view.phase === 'end' ? '終了' : `山 ${view.deck}枚`;
        const others = view.players.filter((p) => p.id !== view.you).map((p) => {
            const shown = view.hands ? view.hands[p.id].join('') || '0枚' : `${view.counts[p.id]}枚`;
            const mark = view.phase === 'play' && view.passed[p.id] ? '<em>むり</em>' : '';
            return `<li><b class="ellipsis">${escapeHtml(p.name)}</b>${mark}<span>${shown}</span></li>`;
        }).join('');
        const center = view.paused ? '<button type="button" class="btn primary" data-tap="resume">再開する</button>'
            : `<span class="kana-card field fresh">${view.field}</span>`;
        const hand = view.hand.map((ch) => `<span class="kana-card">${ch}</span>`).join('');
        const html = `<ul class="others">${others}</ul><div class="center">${center}<span class="under">${escapeHtml(view.used.join(' → '))}</span></div><div class="hand">${hand}</div>`;
        if (html !== this.html || !$('#table').firstChild) $('#table').innerHTML = html;
        this.html = html;
        $('#message').innerHTML = `<div class="last">${escapeHtml(this.lastText())}</div><div>${escapeHtml(this.guide())}</div>`;
        $('#say').hidden = view.phase === 'end' || view.you === null;
        let actions;
        if (view.phase === 'end') actions = this.endActions();
        else if (view.you === null) actions = '<span class="act-label">観戦しています</span>';
        else {
            const off = (done) => (this.canAct() && !done ? '' : 'disabled');
            actions = `<button type="button" class="btn secondary" data-tap="pass" ${off(view.passed[view.you])}>むり</button>`
                + `<button type="button" class="btn secondary" data-tap="swap" ${off(view.swapped[view.you])}>交換</button>`;
        }
        if (actions !== this.actionsHtml || !$('#actions').firstChild) $('#actions').innerHTML = actions;
        this.actionsHtml = actions;
        $('#hint').hidden = Boolean(this.controller.isOnline);
        $('#hint').disabled = !this.canAct();
    }

    outcome(view) {
        if (!view.winners.includes(view.you)) return 'loss';
        return view.winners.length > 1 ? 'draw' : 'win';
    }

    resultText(view) {
        const names = view.winners.map((seat) => this.nameOf(seat)).join('・');
        return {
            title: view.winners.includes(view.you) && view.winners.length === 1 ? 'あなたの勝ち！' : `${names}の勝ち`,
            note: view.players.map((p) => `${this.nameOf(p.id)} ${view.counts[p.id]}枚`).join(' / ')
        };
    }
}
