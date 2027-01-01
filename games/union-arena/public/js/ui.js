// 画面の流れ（タイトル・ゲーム・結果・履歴・札の説明・遊び方）。場の描き方と操作は board.js
// 画面はビューだけを見て描く。操作は controller.send() に送る
import * as Board from './board.js';
import { CARDS, DECKS } from './cards/index.js';
import { RULES_VERSION } from './game.js';
import { cardHtml, cardLines, cardStats, escapeHtml, titleArt } from './art.js';
import { LEVELS, normalizeLevel } from './cpu-player.js';
import { music } from './music.js';
import { TITLE } from './title.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { renderHelpPictures } from './help-pictures.js';
import { loadArt, showLarge } from './card-art.js';
import Reveal from './reveal.js';
import { planMoves } from './moves.js';
import * as Cards from './animate.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#setup-rows'));

const GAME = 'union-arena';
const SETTINGS_KEY = 'union-arena.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const GUARD_MS = 450; // 場面が進んだ直後の、指やマウスの押し直しは受けない（二度押しで次の操作を押さない）

const $ = (selector) => document.querySelector(selector);
const deckOptions = () => DECKS.map((deck) => ({ value: deck.id, label: deck.name }));
const levelOptions = () => Object.entries(LEVELS).map(([value, label]) => ({ value, label }));

function loadSettings(key = SETTINGS_KEY) {
    const saved = loadJson(key, {}) ?? {};
    const deck = (value, at) => (DECKS.some((each) => each.id === value) ? value : DECKS[at]?.id ?? DECKS[0]?.id ?? '');
    return { deck0: deck(saved.deck0, 0), deck1: deck(saved.deck1, 1), level: normalizeLevel(saved.level) };
}

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.hint = null;
        this.sel = {};
        this.logLines = [];
        this.logSeen = 0;
        this.reveal = new Reveal($('#reveal'));
        this.online = new NetplayLobby({
            title: TITLE,
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 900,
            minPlayers: 2,
            maxPlayers: 2,
            settings: [
                { key: 'deck0', label: '部屋を作った人のデッキ', options: deckOptions() },
                { key: 'deck1', label: '相手のデッキ', options: deckOptions() },
                { key: 'cpuLevel', label: 'CPU の強さ', options: levelOptions() }
            ],
            onStart: (controller) => this.beginGame(controller),
            onUpdate: () => this.onUpdate(),
            onError: (message) => this.onError(message),
            onExit: () => {
                this.controller = null;
                this.showTitle();
            }
        });
        this.bindStatic();
        document.title = TITLE;
        $('#title').textContent = TITLE;
        $('#title-art').innerHTML = titleArt();
        renderHelpPictures($('#help'));
    }

    onError(message) {
        music.play('error');
        this.toast(message);
    }

    // ---- 画面の切り替え ----

    showTitle() {
        this.stopGame();
        const playable = DECKS.length > 0;
        $('#screen-game').hidden = true;
        $('#screen-title').hidden = false;
        $('#resume').hidden = !playable || !peekSavedGame();
        $('#start').className = $('#resume').hidden ? 'btn primary' : 'btn secondary';
        $('#start').disabled = !playable;
        $('#no-cards').hidden = playable;
        $('#online-button').hidden = !(this.online.available && playable);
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
        else document.querySelectorAll('dialog[open]').forEach((dialog) => dialog.close());
        this.controller = controller;
        this.view = null;
        this.hint = null;
        this.sel = {};
        this.lookedAt = null;
        this.logLines = [];
        this.logSeen = 0;
        this.reveal.reset();
        Cards.reset();
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.onUpdate();
        if (!controller.isOnline) controller.scheduleCpu();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const [seed] = crypto.getRandomValues(new Uint32Array(1));
        const [coin] = crypto.getRandomValues(new Uint8Array(1));
        this.startGame({
            players: [{ name: currentUser() || 'あなた', isCPU: false }, { name: 'CPU', isCPU: true }],
            options: { seed, rules: RULES_VERSION, first: coin % 2, deckIds: [this.settings.deck0, this.settings.deck1], cpuLevel: this.settings.level },
            level: this.settings.level
        });
    }

    // 「もう一度」：終わった対局を始めたときの設定で始める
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
        this.controller?.stop();
        this.controller = null;
        this.view = null;
        this.reveal.reset();
        Cards.reset();
        ['#result', '#log-dialog', '#card-dialog'].forEach((id) => { if ($(id).open) $(id).close(); });
    }

    // ---- 固定の部品 ----

    bindStatic() {
        $('#setup-rows').addEventListener('change', (event) => {
            const select = event.target.closest('select[data-key]');
            if (!select) return;
            this.settings[select.dataset.key] = select.value;
            saveJson(SETTINGS_KEY, this.settings);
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
        $('#again').addEventListener('click', () => {
            if (!this.controller?.isOnline) return this.playAgain();
            $('#result').close();
            return this.online.rematch();
        });
        $('#result-look').addEventListener('click', () => {
            this.lookedAt = this.controller;
            $('#result').close();
            this.render();
        });
        $('#result-home').addEventListener('click', () => (this.controller?.isOnline ? this.online.leave() : this.showTitle()));
        $('#home').addEventListener('click', () => (this.controller?.isOnline ? this.online.confirmLeave() : this.showTitle()));
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());
        $('#open-log').addEventListener('click', () => {
            $('#log').innerHTML = this.logLines.map((line) => `<li>${escapeHtml(line)}</li>`).join('');
            $('#log-dialog').showModal();
            $('#log').scrollTop = $('#log').scrollHeight;
        });
        document.querySelectorAll('dialog').forEach((dialog) => {
            dialog.querySelector('.close')?.addEventListener('click', () => dialog.close());
            if (dialog.id === 'result') {
                dialog.addEventListener('cancel', (event) => event.preventDefault());
                return;
            }
            dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });
        });
        $('#hint').addEventListener('click', () => this.showHint());
        $('#table').addEventListener('click', (event) => this.tapCard(event));
        $('#message').addEventListener('click', (event) => {
            const button = event.target.closest('[data-card]');
            if (button) this.showCard(button.dataset.card);
        });
        $('#actions').addEventListener('click', (event) => this.tapButton(event));
        document.addEventListener('contextmenu', (event) => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    renderSetup() {
        const rows = [
            { key: 'deck0', label: '自分のデッキ', values: deckOptions() },
            { key: 'deck1', label: '相手のデッキ', values: deckOptions() },
            { key: 'level', label: 'CPU の強さ', values: levelOptions() }
        ];
        $('#setup-rows').innerHTML = rows.map((row) => `<label class="row"><span class="row-label">${row.label}</span>
            <select data-key="${row.key}">${row.values.map((each) => `<option value="${escapeHtml(each.value)}" ${each.value === this.settings[row.key] ? 'selected' : ''}>${escapeHtml(each.label)}</option>`).join('')}</select></label>`).join('');
    }

    // ---- 操作 ----

    canAct() {
        const view = this.view;
        if (!view || view.winner !== null || view.you === null) return false;
        return (view.pending ? view.pending.player : view.turn) === view.you;
    }

    context() {
        return {
            view: this.view,
            cards: CARDS,
            sel: this.sel,
            can: this.canAct(),
            hint: this.hint?.command ?? null,
            who: (seat) => (seat === this.view.you ? 'あなた' : escapeHtml(this.view.names[seat]))
        };
    }

    // 札を押す：選び直す。押せる場面でなくても、説明は読める
    tapCard(event) {
        const el = event.target.closest('[data-uid]');
        if (!el || !this.view) return;
        this.hint = null;
        this.reveal.clear();
        Board.onTap(Number(el.dataset.uid), this.context());
        music.play('select');
        this.render();
    }

    tapButton(event) {
        const el = event.target.closest('button');
        if (!el || el.disabled) return;
        if (el.dataset.end === 'result') return $('#result').showModal();
        if (el.dataset.end === 'again') return $('#again').click();
        const entry = Board.buttonsFor(this.context())[Number(el.dataset.button)];
        if (!entry || !this.canAct()) return undefined;
        if (entry.command && event.detail > 0 && performance.now() < this.guardUntil) return undefined;
        this.reveal.clear();   // 次の操作に進んだら、出ている札は閉じる
        this.hint = null;
        if (entry.swap) {
            this.sel.swap = entry.swap;
            this.guardUntil = performance.now() + GUARD_MS; // 同じ所が「外す」に替わる
        } else if (entry.keep) delete this.sel.swap;
        else {
            this.sel = {};
            // seen は、どの場面の操作か（オンラインで、遅れて届いた操作が次の場面に当たらないように）
            return this.controller.send(this.controller.isOnline ? { ...entry.command, seen: this.view.steps } : entry.command);
        }
        return this.render();
    }

    showHint() {
        if (!this.canAct() || this.controller.isOnline) return;
        const command = this.controller.hint();
        if (!command) return;
        music.play('select');
        this.sel = Board.hintSelection(command);
        this.hint = { at: this.view.steps, command };
        this.render();
    }

    showCard(id) {
        const data = CARDS[id];
        $('#card-title').textContent = data.name;
        showLarge($('#card-face'), id, escapeHtml(data.name), cardHtml(data));
        $('#card-page').href = data.page;
        $('#card-stats').textContent = cardStats(data);
        $('#card-lines').innerHTML = cardLines(data).map((line) => `<li>${escapeHtml(line)}</li>`).join('') || '<li class="muted">効果なし</li>';
        $('#card-dialog').showModal();
    }

    // ---- 更新 ----

    onUpdate() {
        if (!this.controller) return;
        const before = this.view;
        const view = this.controller.getView();
        this.view = view;
        this.collectLogs();
        this.recordLocalResult(view);
        if (before?.steps !== view.steps) this.guardUntil = performance.now() + GUARD_MS;
        // 局面が進んだら、選んでいた札を外す
        if (before && before.steps !== view.steps) this.sel = {};
        if (this.hint && this.hint.at !== view.steps) this.hint = null;
        // 描き直す前の位置を覚えて、差の分だけ札を動かす。大きく見せるのは、動いたあと
        const table = $('#table');
        const moves = planMoves(before, view);
        const spots = moves.length ? Cards.snapshot(table) : null;
        this.render();
        const moving = moves.length ? Cards.animate(table, spots, moves, view.you) : 0;
        if (!before) this.loadDeckArt(view);
        this.reveal.update(view, CARDS, (seat) => (seat === view.you ? 'あなた' : escapeHtml(view.names[seat])), moving);
        if (before) this.effects(before, view);
        if (view.winner !== null && !$('#result').open) this.showResult();
    }

    // 使う2つのデッキの札の絵を読み、読めたら描き直す（続けて読めた分は1回にまとめる）
    loadDeckArt(view) {
        const ids = DECKS.filter((deck) => view.deckNames.includes(deck.name)).flatMap((deck) => deck.cards);
        loadArt(ids, {
            onLoad: () => {
                clearTimeout(this.artTimer);
                this.artTimer = setTimeout(() => this.render(), 60);
            }
        });
    }

    effects(before, view) {
        const sound = Board.sound(before, view);
        if (sound) music.play(sound);
        const actor = (v) => (v.pending ? v.pending.player : v.turn);
        if (view.winner !== null && before.winner === null && view.you !== null) music.play(view.winner === view.you ? 'win' : 'lose', { delay: 0.3 });
        else if (actor(view) === view.you && actor(before) !== view.you) music.play('turn', { delay: 0.3 });
    }

    collectLogs() {
        const view = this.view;
        const added = Math.min(view.logCount - this.logSeen, view.logs.length);
        if (added > 0) this.logLines.push(...view.logs.slice(-added));
        this.logSeen = view.logCount;
    }

    // ---- 描く ----

    render() {
        const view = this.view;
        if (!view) return;
        const ctx = this.context();
        const over = view.winner !== null;
        $('#mode-info').textContent = over ? '終了' : Board.info(view);
        const hand = $('#table .hand');
        const scroll = hand?.scrollLeft ?? 0;
        $('#table').innerHTML = Board.renderTable(ctx);
        $('#table .hand').scrollLeft = scroll;
        Cards.rehide($('#table'));
        const detail = Board.detail(ctx);
        const last = this.logLines.at(-1) ?? '';
        const text = ctx.hint ? `<div class="advice">おすすめ：<b>${escapeHtml(Board.hintText(ctx.hint, view, CARDS))}</b></div>`
            : `<div class="guide">${Board.message(ctx)}</div>`;
        $('#message').innerHTML = `${detail || `<div class="last">${escapeHtml(last)}</div>`}${text}`;
        let actions;
        if (over) {
            actions = view.you === null ? '<span class="act-label">終わりました</span>'
                : '<button type="button" class="btn secondary" data-end="result">結果</button><button type="button" class="btn primary" data-end="again">もう一度</button>';
        } else if (ctx.can) actions = Board.renderActions(ctx);
        else actions = `<span class="act-label">${view.you === null ? '観戦しています' : '相手の番です'}</span>`;
        $('#actions').innerHTML = actions;
        $('#hint').hidden = Boolean(this.controller.isOnline);
        $('#hint').disabled = !ctx.can;
    }

    // ---- 結果 ----

    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || view.winner === null) return;
        const id = `${GAME}-${controller.game.options.seed}`;
        if (this.recordedId === id) return;
        this.recordedId = id;
        recordResult({ game: GAME, id, outcome: outcomeFromWinners([view.winner], view.you, 2) });
    }

    showResult() {
        if (this.lookedAt && this.lookedAt === this.controller) return;
        const view = this.view;
        $('#result-title').textContent = view.winner === view.you ? 'あなたの勝ち' : `${view.names[view.winner]}の勝ち`;
        $('#result-list').innerHTML = Board.resultRows(view).map((row) => `<li class="${view.winner === row.seat ? 'winner' : ''} ${row.seat === view.you ? 'mine' : ''}">
            <span class="r-place">${row.place}位</span><span class="r-name">${escapeHtml(view.names[row.seat])}</span><span class="r-card">${row.detail}</span></li>`).join('');
        // 観戦している人には「もう一度」を出さない
        $('#again').hidden = view.you === null;
        $('#result').showModal();
    }

    toast(message) {
        const el = $('#toast');
        el.textContent = message;
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
    }
}
