/**
 * 画面（タイトル・ゲーム・結果・履歴・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 * 席は、自分を下にして、ほかの人を手番の順に左から並べる。札は1回押すと選び、もう1回押すか「出す」で出す
 */

import { MIN_PLAYERS, MAX_PLAYERS, SUIT_NAMES, cardName, teamOf, winningPlay } from './game.js';
import { LEVEL_LABELS, normalizeLevel, suggest } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl, GAME } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { renderHelpPictures } from './help-pictures.js';
import { symbolsSvg, suitIcon, cardHtml, backHtml } from './art.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { cpuLevelSetting } from './cpu-levels.js';

const SETTINGS_KEY = 'briscola.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3'];
const RESULT_DELAY_MS = 1400;

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const clampCount = (count) => Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, Number(count) || 2));

function loadSettings(key = SETTINGS_KEY) {
    const saved = loadJson(key, {}) ?? {};
    return { level: normalizeLevel(saved.level), count: clampCount(saved.count) };
}

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.picked = null;     // 選んでいる手札
        this.hint = null;       // { ply, card }
        this.resultTimer = null;
        this.resultShown = false;
        this.online = new NetplayLobby({
            title: 'ブリスコラ',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 900,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [cpuLevelSetting()],
            onStart: (controller) => this.beginGame(controller),
            onUpdate: () => this.onUpdate(),
            onError: (message) => this.onError(message),
            onExit: () => {
                this.stopGame();
                this.showTitle();
            }
        });
        $('#symbols').innerHTML = symbolsSvg();
        $('#title-art').innerHTML = ['AD', '3C', 'KS', 'QB', 'JD'].map((card, i) => cardHtml(card, { cls: `fan fan-${i}` })).join('');
        renderHelpPictures($('#help'));
        this.bindStatic();
    }

    // ---- 画面の切り替え ----

    showTitle() {
        this.stopGame();
        $('#screen-game').hidden = true;
        $('#screen-title').hidden = false;
        $('#resume').hidden = !peekSavedGame();
        $('#start').className = $('#resume').hidden ? 'btn primary' : 'btn secondary'; // 途中の対局があるときは「続きから」が主
        $('#online-button').hidden = !this.online.available;
        this.renderSetup();
    }

    startGame(setup) {
        let controller;
        try {
            controller = new LocalGameController(setup, {
                onUpdate: () => this.onUpdate(),
                onError: (message) => this.onError(message)
            });
        } catch (error) {
            // 保存が壊れていたら消して、タイトルに戻る
            console.error(error);
            clearSavedGame();
            this.showTitle();
            return;
        }
        this.beginGame(controller);
        controller.scheduleCpu();
    }

    beginGame(controller) {
        if (this.controller !== controller) this.stopGame();
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        this.view = null;
        this.picked = null;
        this.hint = null;
        this.resultShown = false;
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.onUpdate();
        music.play('shuffle');
    }

    stopGame() {
        this.controller?.stop();
        this.controller = null;
        this.resultTimer?.();
        this.resultTimer = null;
        ['#result', '#log-dialog'].forEach(id => { if ($(id).open) $(id).close(); });
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const { count, level } = this.settings;
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, ...CPU_NAMES.slice(0, count - 1).map(name => ({ name, isCPU: true }))];
        this.startGame({ players, options: { cpuLevel: level } });
    }

    // 結果の「もう一度」：終わった対局を始めたときの設定で始める
    playAgain() {
        if (!loadStartSettings(START_KEY)) return this.newGame();
        const chosen = this.settings;
        this.settings = { ...chosen, ...loadSettings(START_KEY) };
        try {
            this.newGame();
        } finally {
            this.settings = chosen;
        }
    }

    bindStatic() {
        const choose = (id, attr, apply) => $(id).addEventListener('click', (event) => {
            const button = event.target.closest(`button[${attr}]`);
            if (!button) return;
            apply(button);
            saveJson(SETTINGS_KEY, this.settings);
            this.renderSetup();
        });
        choose('#count', 'data-count', (b) => { this.settings.count = clampCount(b.dataset.count); });
        choose('#level', 'data-level', (b) => { this.settings.level = normalizeLevel(b.dataset.level); });
        guardStart($('#start'), peekSavedGame, () => this.newGame());
        $('#online-button').addEventListener('click', () => this.online.open());
        $('#resume').addEventListener('click', () => {
            const saved = loadSavedGame();
            if (saved) return this.startGame(saved);
            notifyBrokenSave();
            return this.showTitle();
        });
        $('#again').addEventListener('click', () => {
            if (!this.controller?.isOnline) return this.playAgain();
            $('#result').close();
            return this.online.rematch();
        });
        $('#result-look').addEventListener('click', () => $('#result').close());
        $('#result-home').addEventListener('click', () => (this.controller?.isOnline ? this.online.leave() : this.showTitle()));
        $('#home').addEventListener('click', () => (this.controller?.isOnline ? this.online.confirmLeave() : this.showTitle()));
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());
        $('#open-log').addEventListener('click', () => this.showLog());
        $('#hint').addEventListener('click', () => this.showHint());
        $('#hand').addEventListener('click', (event) => {
            const card = event.target.closest('.card[data-card]');
            if (card) this.pickCard(card.dataset.card);
        });
        $('#actions').addEventListener('click', (event) => {
            const act = event.target.closest('button[data-act]')?.dataset.act;
            if (act === 'play') this.play();
            else if (act === 'result') $('#result').showModal();
            else if (act === 'again') $('#again').click();
        });
        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.querySelector('.close')?.addEventListener('click', () => dialog.close());
            if (dialog.id !== 'result') dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
        });
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    // ---- 操作 ----

    canPlay() {
        const v = this.view;
        return !!v && v.phase === 'play' && v.you !== null && v.turn === v.you;
    }

    pickCard(card) {
        if (!this.canPlay() || !this.view.hand.includes(card)) return;
        if (this.picked === card) return this.play();
        this.picked = card;
        music.play('select');
        return this.render();
    }

    play() {
        if (!this.canPlay() || !this.picked) return;
        const card = this.picked;
        this.picked = null;
        this.controller?.send({ type: 'play', card });
    }

    showHint() {
        if (!this.canPlay() || this.controller?.isOnline) return;
        const command = suggest(this.controller.game, this.view.you);
        if (!command) return;
        music.play('select');
        this.hint = { ply: this.view.ply, card: command.card };
        this.picked = command.card;
        this.render();
        this.toast(`おすすめ：${cardName(command.card)}`);
    }

    onError(message) {
        music.play('error');
        this.toast(message);
    }

    // ---- 更新と音 ----

    onUpdate() {
        if (!this.controller) return;
        const prev = this.view;
        const view = this.controller.getView();
        this.view = view;
        if (!this.canPlay() || !view.hand.includes(this.picked)) this.picked = null;
        if (prev && view.ply !== prev.ply) {
            if (view.phase === 'end') music.play(view.winners.length === 0 ? 'notify' : view.winners.includes(view.you) ? 'win' : 'lose');
            else if (view.trickNo !== prev.trickNo) music.play(view.lastTrick?.winner === view.you ? 'capture' : 'notify');
            else music.play('place');
            if (this.canPlay() && view.trickNo === prev.trickNo) music.play('turn', { delay: 0.2 });
        }
        this.render();
        if (view.phase !== 'end') {
            this.resultShown = false;
            return;
        }
        this.recordLocalResult(view);
        if (!this.resultShown && !this.resultTimer) {
            this.resultTimer = Motion.afterIdle(() => {
                this.resultTimer = null;
                this.showResult();
            }, RESULT_DELAY_MS);
        }
    }

    // ローカル対戦の結果を、ログインしている人の記録に送る（オンラインはサーバーが記録する）
    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline) return;
        const id = `${GAME}-${controller.game.options.seed}`;
        if (this.recordedId === id) return;
        this.recordedId = id;
        const outcome = view.winners.length === 0 ? 'draw' : outcomeFromWinners(view.winners, view.you, view.players.length);
        recordResult({ game: GAME, id, outcome });
    }

    // ---- 描く ----

    nameOf(seat) {
        return seat === this.view.you ? 'あなた' : this.view.players[seat].name;
    }

    // 4人のときの「味方」「相手」
    teamMark(seat) {
        const { you, players } = this.view;
        if (players.length !== 4 || you === null) return players.length === 4 ? `${teamOf(seat, 4) + 1}組` : '';
        return teamOf(seat, 4) === teamOf(you, 4) ? '味方' : '相手';
    }

    pointsOfSeat(seat) {
        return this.view.teamPoints[teamOf(seat, this.view.players.length)];
    }

    renderSetup() {
        const s = this.settings;
        const segment = (attr, value, label, on) => `<button data-${attr}="${value}" role="radio" aria-checked="${on}" class="${on ? 'on' : ''}">${label}</button>`;
        const counts = Array.from({ length: MAX_PLAYERS - MIN_PLAYERS + 1 }, (_, i) => MIN_PLAYERS + i);
        $('#count').innerHTML = counts.map(n => segment('count', n, n === 4 ? '4人（2組）' : `${n}人`, n === s.count)).join('');
        $('#level').innerHTML = Object.entries(LEVEL_LABELS).map(([key, label]) => segment('level', key, label, key === s.level)).join('');
    }

    render() {
        const v = this.view;
        if (!v) return;
        const n = v.players.length;
        const you = v.you ?? 0;
        $('#round-info').innerHTML = `${suitIcon(v.trump)}<span>切り札：${SUIT_NAMES[v.trump]}</span>`;
        const others = Array.from({ length: v.you === null ? n : n - 1 }, (_, i) => v.players[(you + (v.you === null ? i : 1 + i)) % n]);
        $('#seats').innerHTML = others.map(p => {
            const active = v.phase === 'play' && v.turn === p.id;
            const mark = this.teamMark(p.id);
            return `<div class="seat ${active ? 'active' : ''}" data-seat="${p.id}">
                <div class="s-line"><span class="s-name">${escapeHtml(p.name)}</span>${active ? '<span class="turn-mark">番</span>' : ''}</div>
                <div class="s-line">${mark ? `<span class="s-team">${mark}</span>` : ''}<span class="s-count" title="手札">${p.count}枚</span><span class="s-score">${this.pointsOfSeat(p.id)}点</span></div>
            </div>`;
        }).join('');
        this.renderTable();
        const me = v.you === null ? null : v.players[v.you];
        $('#me').hidden = !me;
        if (me) {
            $('#me').className = `me ${v.phase === 'play' && v.turn === me.id ? 'active' : ''}`;
            $('#me').innerHTML = `<span class="me-name">${escapeHtml(me.name)}</span><span class="stats">トリック ${me.tricks}</span><span class="s-score">${n === 4 ? '組の点 ' : ''}${this.pointsOfSeat(me.id)}点</span>`;
        }
        const playing = this.canPlay();
        if (this.hint && this.hint.ply !== v.ply) this.hint = null;
        $('#hand').className = `hand ${playing ? 'playable' : ''}`;
        $('#hand').innerHTML = v.hand.map(card => cardHtml(card, {
            cls: `${this.picked === card ? 'picked' : ''} ${this.hint?.card === card ? 'recommended' : ''}`,
            attrs: playing ? 'tabindex="0"' : ''
        })).join('');
        $('#hint').hidden = Boolean(this.controller?.isOnline) || v.phase === 'end';
        $('#hint').disabled = !playing;
        this.renderActions();
    }

    renderTable() {
        const v = this.view;
        const trump = v.trumpInDeck
            ? `<div class="pile">${cardHtml(v.trumpCard, { cls: 'trump-card' })}${v.deckCount > 1 ? backHtml('deck-back') : ''}<span class="pile-note">山札 ${v.deckCount}枚</span></div>`
            : `<div class="pile empty">${suitIcon(v.trump, 'big-suit')}<span class="pile-note">山札なし</span></div>`;
        $('#deck').innerHTML = trump;
        const done = v.trick.length === 0 && v.lastTrick;
        const plays = done ? v.lastTrick.plays : v.trick;
        const lead = plays.length ? winningPlay(plays, v.trump).seat : null;
        $('#trick').className = `trick ${done ? 'done' : ''}`;
        $('#trick').innerHTML = plays.map(p => `<figure class="played ${p.seat === lead ? 'winning' : ''}">${cardHtml(p.card)}
            <figcaption>${p.seat === lead ? '★' : ''}${escapeHtml(this.nameOf(p.seat))}</figcaption></figure>`).join('');
        let note = '';
        if (done) note = `${escapeHtml(this.nameOf(v.lastTrick.winner))}がトリックを取りました（${v.lastTrick.points}点）`;
        else if (v.phase === 'play' && !plays.length) note = `${escapeHtml(this.nameOf(v.turn))}から出します`;
        $('#field-note').innerHTML = note;
    }

    renderActions() {
        const v = this.view;
        let html = '';
        const label = (text) => `<span class="act-label">${text}</span>`;
        if (v.phase === 'end') {
            const again = v.you === null ? '' : '<button type="button" class="btn primary" data-act="again">もう一度</button>';
            html = `<div class="act-buttons"><button type="button" class="btn secondary" data-act="result">結果</button>${again}</div>`;
        } else if (this.canPlay()) {
            html = this.picked
                ? `<div class="act-buttons"><button type="button" class="btn primary" data-act="play">${escapeHtml(cardName(this.picked))}を出す</button></div>`
                : label('出す札を選んでください');
        } else html = label(`${escapeHtml(this.nameOf(v.turn))}の番`);
        $('#actions').innerHTML = html;
    }

    // ---- ダイアログ ----

    showLog() {
        $('#log').innerHTML = (this.view?.logs ?? []).map(text => `<li>${escapeHtml(text)}</li>`).join('');
        $('#log-dialog').showModal();
        $('#log').scrollTop = $('#log').scrollHeight;
    }

    showResult() {
        const v = this.view;
        if (!v || v.phase !== 'end' || $('#result').open) return;
        this.resultShown = true;
        const n = v.players.length;
        const won = v.winners.includes(v.you);
        $('#result-title').textContent = !v.winners.length ? '引き分け（60対60）' : won ? 'あなたの勝ち' : `${v.winners.map(id => v.players[id].name).join('と')}の勝ち`;
        const teams = v.teamPoints.map((points, team) => ({ points, seats: v.players.filter(p => teamOf(p.id, n) === team).map(p => p.id) }))
            .sort((a, b) => b.points - a.points);
        $('#result-list').innerHTML = teams.map(t => `<li class="${t.seats.some(s => v.winners.includes(s)) ? 'winner' : ''} ${t.seats.includes(v.you) ? 'mine' : ''}">
            <span class="r-name">${t.seats.map(s => escapeHtml(v.players[s].name)).join('・')}</span>
            <b class="r-score">${t.points}点</b></li>`).join('');
        $('#result').showModal();
    }

    toast(message) {
        const el = $('#toast');
        el.textContent = message;
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 1800);
    }
}
