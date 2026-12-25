/**
 * 画面の流れ（タイトル・ゲーム・端末を渡す・結果・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 */

import { MIN_PLAYERS, MAX_PLAYERS, OPTIONS, ABSTAIN } from './game.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { createSeed } from './random.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';

const GAME = 'odd-word-out';
const SETTINGS_KEY = 'odd-word-out.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const TALK = [{ value: '0', label: 'なし' }, { value: '3', label: '3分' }, { value: '5', label: '5分' }];
const COUNTS = Array.from({ length: MAX_PLAYERS - MIN_PLAYERS + 1 }, (_, i) => ({ value: String(MIN_PLAYERS + i), label: String(MIN_PLAYERS + i) }));

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function loadSettings(key = SETTINGS_KEY) {
    const saved = loadJson(key, {}) ?? {};
    const of = (values, value, fallback) => (values.some(v => v.value === value) ? value : fallback);
    return { count: of(COUNTS, saved.count, '4'), talk: of(TALK, saved.talk, '3'), odd: of(OPTIONS[0].values, saved.odd, '1') };
}

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.talkUntil = 0;
        this.online = new NetplayLobby({
            title: 'なかま外れはだれ',
            game: GAME,
            serverUrl: getServerUrl(),
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            allowCpu: false,
            settings: OPTIONS.map(o => ({ key: o.key, label: o.label, options: o.values })),
            onStart: (controller) => this.beginGame(controller),
            onUpdate: () => this.onUpdate(),
            onError: (message) => this.onError(message),
            onExit: () => {
                this.controller = null;
                this.showTitle();
            }
        });
        this.bindStatic();
    }

    onError(message) {
        music.play('error');
        this.toast(message);
    }

    showTitle() {
        this.stopGame();
        $('#screen-game').hidden = true;
        $('#screen-title').hidden = false;
        $('#resume').hidden = !peekSavedGame();
        $('#start').className = $('#resume').hidden ? 'btn primary' : 'btn secondary';
        $('#online-button').hidden = !this.online.available;
        this.renderSetup();
    }

    startGame(setup) {
        let controller;
        try {
            controller = new LocalGameController(setup, { onUpdate: () => this.onUpdate(), onError: (message) => this.onError(message) });
        } catch (error) {
            console.error(error);
            clearSavedGame();
            this.showTitle();
            return;
        }
        this.beginGame(controller);
    }

    beginGame(controller) {
        if (this.controller !== controller) this.stopGame();
        else document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        this.view = null;
        this.talkUntil = 0;
        this.talkRound = 0;
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.onUpdate();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const players = Array.from({ length: Number(this.settings.count) }, (_, i) => ({ name: `${i + 1}番さん`, isCPU: false }));
        this.startGame({ players, options: { odd: this.settings.odd, seed: createSeed() } });
    }

    playAgain() {
        if (!loadStartSettings(START_KEY)) return this.newGame();
        const chosen = this.settings;
        this.settings = loadSettings(START_KEY);
        try {
            this.newGame();
        } finally {
            this.settings = chosen;
        }
        return undefined;
    }

    stopGame() {
        clearInterval(this.timer);
        this.controller?.stop();
        this.controller = null;
        this.view = null;
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
    }

    bindStatic() {
        $('#setup-rows').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-value]');
            if (!button) return;
            this.settings[button.closest('[data-key]').dataset.key] = button.dataset.value;
            saveJson(SETTINGS_KEY, this.settings);
            this.renderSetup();
        });
        guardStart($('#start'), peekSavedGame, () => this.newGame());
        $('#online-button').addEventListener('click', () => this.online.open());
        $('#resume').addEventListener('click', () => {
            const saved = loadSavedGame();
            if (saved) this.startGame(saved);
            else {
                notifyBrokenSave();
                this.showTitle();
            }
        });
        $('#home').addEventListener('click', () => (this.controller?.isOnline ? this.online.confirmLeave() : this.showTitle()));
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());
        $('#help').querySelector('.close').addEventListener('click', () => $('#help').close());
        $('#stage').addEventListener('click', (event) => {
            const el = event.target.closest('button[data-act]');
            if (!el) return;
            // 操作した直後の2回目の押しは、同じ場所に出た次のボタンに当たるので捨てる（キーボードは detail が 0）
            if (event.detail > 0 && performance.now() - this.actedAt < 400) return;
            this.actedAt = performance.now();
            const { act, value } = el.dataset;
            if (act === 'reveal') this.controller.reveal?.();
            else if (act === 'ready') this.send({ type: 'ready' });
            else if (act === 'startVote') this.controller.startVote?.();
            else if (act === 'vote') this.send({ type: 'vote', target: Number(value) });
            else if (act === 'answer') this.send({ type: 'answer', choice: Number(value) });
            else if (act === 'peek') {
                this.peeking = !this.peeking;
                this.render();
            } else if (act === 'home') {
                if (this.controller.isOnline) this.online.leave();
                else this.showTitle();
            } else if (act === 'again') {
                if (this.controller.isOnline) this.online.rematch();
                else this.playAgain();
            }
        });
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
        // 画面を離れたら、お題を隠す
        document.addEventListener('visibilitychange', () => {
            if (!document.hidden || !this.controller) return;
            this.peeking = false;
            if (!this.controller.isOnline && this.controller.holder !== null) {
                this.controller.holder = null;
                this.onUpdate();
            } else this.render();
        });
    }

    renderSetup() {
        const rows = [
            { key: 'count', label: '人数', values: COUNTS },
            ...(Number(this.settings.count) >= 5 ? OPTIONS : []),
            { key: 'talk', label: '話す時間', values: TALK }
        ];
        $('#setup-rows').innerHTML = rows.map(row => `<div class="row"><span class="row-label">${row.label}</span>
            <div class="segment" data-key="${row.key}" role="radiogroup" aria-label="${row.label}">${row.values.map(v => {
        const on = v.value === this.settings[row.key];
        return `<button type="button" data-value="${v.value}" role="radio" aria-checked="${on}" class="${on ? 'on' : ''}">${v.label}</button>`;
    }).join('')}</div></div>`).join('');
    }

    send(command) {
        this.peeking = false;
        this.controller.send(command);
    }

    onUpdate() {
        if (!this.controller) return;
        const before = this.view;
        const view = this.controller.getView();
        this.view = view;
        if (!before || before.phase !== view.phase) this.peeking = false;
        this.startTalk(view);
        this.render();
        if (!before) return;
        if (view.phase === 'end' && before.phase !== 'end') {
            music.play(view.you === null || view.winners.includes(view.you) ? 'win' : 'lose');
            if (this.controller.isOnline && view.you !== null) this.recordOnline(view);
        } else if (view.phase !== before.phase || view.round !== before.round) music.play('turn');
    }

    // 成績は、オンラインで本人が分かるときだけ残す
    recordOnline(view) {
        const id = `${GAME}-${Date.now()}`;
        recordResult({ game: GAME, id, outcome: outcomeFromWinners(view.winners, view.you, view.players.length) });
    }

    // 話し合いの時計（目安。切れても進め方は変わらない）
    startTalk(view) {
        if (view.phase !== 'vote') {
            clearInterval(this.timer);
            this.talkRound = 0;
            return;
        }
        if (this.talkRound === view.round) return;
        this.talkRound = view.round;
        const minutes = Number(this.settings.talk);
        this.talkUntil = minutes ? Date.now() + minutes * 60000 : 0;
        clearInterval(this.timer);
        if (minutes) this.timer = setInterval(() => this.paintClock(), 500);
    }

    clockText() {
        if (!this.talkUntil) return '';
        const left = Math.max(0, Math.ceil((this.talkUntil - Date.now()) / 1000));
        return left ? `話し合い あと ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : '時間です。投票しましょう';
    }

    paintClock() {
        const el = $('#clock');
        if (el) el.textContent = this.clockText();
    }

    nameOf(seat) {
        const view = this.view;
        return this.controller.isOnline && seat === view.you ? 'あなた' : escapeHtml(view.players[seat].name);
    }

    wordCard(view, hidden) {
        return `<div class="word-card"><span>あなたのお題（${escapeHtml(view.category)}）</span><b>${hidden ? '？？？' : escapeHtml(view.word)}</b></div>`;
    }

    votesHtml(view) {
        if (!view.lastVotes) return '';
        const rows = view.players.map(p => `<li><span class="r-name">${this.nameOf(p.id)}</span><span class="r-card">→ ${view.lastVotes[p.id] === ABSTAIN ? '棄権' : this.nameOf(view.lastVotes[p.id])}</span></li>`);
        return `<ul class="result-list">${rows.join('')}</ul>`;
    }

    stageHtml() {
        const view = this.view;
        const online = Boolean(this.controller.isOnline);
        const waiting = online ? null : this.controller.waitingFor();
        if (waiting !== null) {
            const what = view.phase === 'reveal' ? 'お題を確かめます' : view.phase === 'answer' ? '多数派のお題を当てます' : '投票します';
            const lead = view.phase === 'answer' ? `<p><b>${this.nameOf(view.accused)}</b>は少数派でした</p>` : '';
            return `${lead}<p class="big">${this.nameOf(waiting)}に端末を渡してください</p><p class="muted note">${what}。ほかの人は、画面を見ないでください</p>
                <button type="button" class="btn primary" data-act="reveal">受け取ったので見る</button>`;
        }
        const mine = view.you === null ? null : view.players[view.you];
        if (view.phase === 'reveal') {
            if (!mine) return '<p>みんながお題を確かめています</p>';
            if (mine.ready) return `${this.wordCard(view, !this.peeking)}<button type="button" class="btn secondary" data-act="peek">${this.peeking ? '隠す' : 'お題を見る'}</button><p class="muted note">ほかの人を待っています</p>`;
            return `${this.wordCard(view, false)}<p class="muted note">お題はほかの人に言わないでください</p><button type="button" class="btn primary" data-act="ready">覚えた</button>`;
        }
        if (view.phase === 'vote') {
            const count = view.players.filter(p => p.voted).length;
            const head = view.round === 2 ? `<p><b>同数です。</b>${view.candidates.map(s => this.nameOf(s)).join('・')}で決選投票</p>${this.votesHtml(view)}` : '';
            const talk = `<p>お題そのものは言わずに、1人ずつ特徴を話しましょう</p><p id="clock" class="clock">${this.clockText()}</p>`;
            if (!online && !this.controller.voting) return `${head}${talk}<button type="button" class="btn primary" data-act="startVote">話し終えたので投票する</button>`;
            if (!mine) return `${head}<p>投票を待っています（${count}/${view.players.length}）</p>`;
            const word = online ? `${this.wordCard(view, !this.peeking)}<button type="button" class="btn secondary" data-act="peek">${this.peeking ? '隠す' : 'お題を見る'}</button>` : '';
            if (view.myVote !== null) return `${head}${word}<p>${view.myVote === ABSTAIN ? '棄権しました' : `${this.nameOf(view.myVote)}に投票しました`}（${count}/${view.players.length}）</p>`;
            return `${head}${online ? talk : ''}${word}<p>少数派だと思う人は？</p>
                <div class="targets">${view.targets.map(s => `<button type="button" class="btn secondary" data-act="vote" data-value="${s}">${this.nameOf(s)}</button>`).join('')}</div>`;
        }
        if (view.phase === 'answer') {
            if (!view.choices) return `${this.votesHtml(view)}<p><b>${this.nameOf(view.accused)}</b>は少数派でした。多数派のお題を当てられるか、待っています</p>`;
            return `${this.wordCard(view, false)}<p>多数派のお題はどれ？ 当てれば逆転です</p>
                <div class="targets">${view.choices.map((w, i) => `<button type="button" class="btn secondary" data-act="answer" data-value="${i}">${escapeHtml(w)}</button>`).join('')}</div>`;
        }
        const { result } = view;
        const caught = view.accused !== null && result.odd.includes(view.accused);
        const why = !caught ? (view.accused === null ? '票が割れて、少数派は逃げきりました' : `指されたのは${this.nameOf(view.accused)}。少数派ではありません`)
            : result.answer === null ? `${this.nameOf(view.accused)}は少数派でした` : `少数派の${this.nameOf(view.accused)}の答えは「${escapeHtml(result.answer)}」`;
        // 観戦者は再戦を始められない
        const again = online && view.you === null ? '' : '<button type="button" class="btn primary" data-act="again">もう一度</button>';
        return `<h2>${result.winner === 'major' ? '多数派の勝ち' : '少数派の勝ち'}</h2><p>${why}</p>
            <p>少数派：<b>${result.odd.map(s => this.nameOf(s)).join('・')}</b></p>
            <p>多数派「<b>${escapeHtml(result.majorWord)}</b>」／少数派「<b>${escapeHtml(result.minorWord)}</b>」</p>
            ${this.votesHtml(view)}
            <div class="buttons">${again}<button type="button" class="btn secondary" data-act="home">ホーム</button></div>`;
    }

    render() {
        const view = this.view;
        if (!view) return;
        const phases = { reveal: 'お題の確認', vote: view.round === 2 ? '決選投票' : '話し合い', answer: '逆転の機会', end: '結果' };
        $('#mode-info').textContent = `${phases[view.phase]}・少数派${view.oddCount}人`;
        $('#stage').innerHTML = this.stageHtml();
    }

    toast(message) {
        const el = $('#toast');
        el.textContent = message;
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
    }
}
