/**
 * 画面（タイトル・ゲーム・最後の結果・出た数字・記録・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 * 届いたイベント（玉が出る・印・宣言・お手つき・終わり）を、描いたあとに動きと音で見せる：
 *   ガラガラが回る → 玉がぽんと出る → 玉の数字が大きく出る → 自分のカードにあれば、タップして印をつける
 * 時計：ローカルは controller.now()、オンラインはサーバーの時計（net.serverNow()）から始まりの時刻を引いたもの
 */

import { MIN_PLAYERS, MAX_PLAYERS, CARD_COUNTS, CLAIM_WINDOW_MS, DEFAULT_CARDS, normalizeCards } from './game.js';
import { MODES, MODE_LABELS, MODE_NOTES, normalizeMode, patternsOf, ballLabel, LETTERS, BALLS, FREE_CELL } from './card.js';
import { LEVELS, normalizeLevel } from './cpu-player.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { loadRecords, bestOf } from './records.js';
import { ballSvg, drumSvg, titleArt, starSvg, SEAT_COLORS, BALL_COLORS } from './art.js';
import { renderHelpPictures } from './help-pictures.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { currentUser, recordResult, outcomeFromWinners } from './netplay/user-stats.js';
import { getServerUrl, GAME } from './online-config.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';

const SETTINGS_KEY = 'bingo.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const MIN_CPUS = MIN_PLAYERS - 1;
const MAX_CPUS = MAX_PLAYERS - 1;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3', 'CPU4', 'CPU5'];
const RESULT_DELAY_MS = 1900;     // 勝ちが決まってから、結果を出すまでの間
const RECENT = 6;                 // 玉の履歴に並べる数
const ROLL_LEAD_MS = 1200;        // 玉が出る少し前から、ガラガラを速く回す
const POP_MS = 800;               // 玉が出る動きの長さ
const TICK_MS = 100;              // 時計の見た目の更新の間隔
// オンライン：期限（玉が出る時刻・CPU の動き）にサーバーへ確かめさせる ping の間隔
const PING_MIN_MS = 120;
const PING_MAX_MS = 1000;
const MAX_ANIMATED_EVENTS = 12;

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const reducedMotion = () => !Motion.enabled();

function loadSettings(key = SETTINGS_KEY) {
    const fallback = { cpus: 3, level: 'normal', mode: 'line', cards: DEFAULT_CARDS, auto: false };
    try {
        const saved = loadJson(key, {});
        return {
            cpus: Number.isInteger(saved.cpus) && saved.cpus >= MIN_CPUS && saved.cpus <= MAX_CPUS ? saved.cpus : fallback.cpus,
            level: normalizeLevel(saved.level),
            mode: normalizeMode(saved.mode),
            cards: normalizeCards(saved.cards),
            auto: saved.auto === true
        };
    } catch {
        return fallback;
    }
}

const saveSettings = (settings) => saveJson(SETTINGS_KEY, settings);

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.lastSeq = 0;
        this.lastRecord = null;
        this.resultTimer = null;
        this.timers = [];
        this.hintCommand = null;
        this.builtKey = null;       // カードの入れ物を作った条件
        this.prevMarks = new Set(); // 前に描いたときの印（新しい印にだけ動きをつける）
        this.prevReach = [];
        this.frame = null;
        this.pingTimer = null;
        this.garaFor = -1;          // ガラガラの音を鳴らした玉の数
        this.rollingUntil = 0;
        this.bindStatic();
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'ビンゴ',
            game: GAME,
            serverUrl: getServerUrl(),
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [
                { key: 'mode', label: '形', options: MODES.map(id => ({ value: id, label: MODE_LABELS[id] })) },
                { key: 'cards', label: 'カード', options: CARD_COUNTS.map(n => ({ value: n, label: `${n}枚` })) },
                { key: 'auto', label: '印', options: [{ value: false, label: '手で' }, { value: true, label: '自動' }] },
                { key: 'level', label: 'CPU の強さ', options: Object.entries(LEVELS).map(([value, label]) => ({ value, label })) }
            ],
            onStart: (controller) => this.begin(controller),
            onUpdate: () => this.onUpdate(),
            onError: (message) => {
                music.play('error');
                this.toast(message);
            },
            onExit: () => this.showTitle()
        });
        $('#title-art').innerHTML = titleArt();
        $('#drum-box').innerHTML = drumSvg();
        renderHelpPictures($('#help'));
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
                onError: (message) => {
                    music.play('error');
                    this.toast(message);
                },
                onRecord: (record) => { this.lastRecord = record; }
            });
        } catch (error) {
            // 保存が壊れていたら消して、タイトルに戻る
            console.error(error);
            clearSavedGame();
            this.showTitle();
            return;
        }
        this.begin(controller);
    }

    // ローカル対戦とオンライン対戦で同じ：前の対戦の表示を消して、コントローラーのビューを描く
    begin(controller) {
        if (this.controller !== controller) this.stopGame();
        // オンラインの再戦は同じコントローラーで始まるので、前の結果の窓をここで閉じる
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        this.view = this.controller.getView();
        this.lastSeq = this.view.events.at(-1)?.seq ?? 0; // 始めた時点までの出来事は動かさない
        this.garaFor = this.view.called.length;
        this.hintCommand = null; // 前の対局のおすすめの印を残さない
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.builtKey = null;
        this.prevMarks = new Set();
        this.prevReach = [];
        this.render(true);
        this.afterRender();
        this.startFrames();
        this.schedulePing();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const { cpus, level, mode, cards, auto } = this.settings;
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, ...CPU_NAMES.slice(0, cpus).map(name => ({ name, isCPU: true }))];
        this.startGame({ players, options: { mode, cards, auto }, level });
    }

    // 結果の「もう一度」：終わった対局を始めたときの設定で始める（タイトルの選びは変えない）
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

    stopGame() {
        this.controller?.stop?.();
        this.controller = null;
        this.lastRecord = null;
        this.resultTimer?.();
        this.resultTimer = null;
        this.stopFrames();
        this.clearTimers();
        clearTimeout(this.pingTimer);
        this.pingTimer = null;
        if ($('#result').open) $('#result').close();
    }

    // ---- 固定の部品 ----

    bindStatic() {
        $('#cpus-down').addEventListener('click', () => this.changeSetting({ cpus: this.settings.cpus - 1 }));
        $('#cpus-up').addEventListener('click', () => this.changeSetting({ cpus: this.settings.cpus + 1 }));
        $('#level').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-level]');
            if (button) this.changeSetting({ level: button.dataset.level });
        });
        $('#mode-pick').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-mode]');
            if (button) this.changeSetting({ mode: button.dataset.mode });
        });
        $('#cards-pick').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-cards]');
            if (button) this.changeSetting({ cards: Number(button.dataset.cards) });
        });
        $('#auto-pick').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-auto]');
            if (button) this.changeSetting({ auto: button.dataset.auto === 'true' });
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
            document.querySelectorAll('dialog[open]').forEach(d => d.close());
            this.online.rematch(); // ロビーを出し、ホストの「もう一度」で再戦する
        });
        // 結果の窓は、閉じても（盤を見る・Esc・戻る）、操作の欄から開き直せる
        $('#result-look').addEventListener('click', () => $('#result').close());
        $('#result').addEventListener('close', () => {
            const view = this.view;
            if ($('#result').open || !view || view.phase !== 'end') return;
            this.lookedAt = this.controller;
            this.renderEndActions();
        });
        $('#end-box').addEventListener('click', (event) => {
            const act = event.target.closest('[data-end]')?.dataset.end;
            if (act === 'result') $('#result').showModal();
            if (act === 'again') $('#again').click();
        });
        $('#result-home').addEventListener('click', () => (this.controller?.isOnline ? this.online.leave() : this.showTitle()));
        $('#home').addEventListener('click', () => (this.controller?.isOnline ? this.online.confirmLeave() : this.showTitle())); // オンラインは確かめてから部屋を出る
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());
        $('#hint').addEventListener('click', () => this.showHint());
        $('#open-records').addEventListener('click', () => this.showRecords());
        $('#called-open').addEventListener('click', () => this.showCalled());
        $('#bingo').addEventListener('click', () => this.claim());

        // ダイアログは外側のタップと「閉じる」で閉じる（結果は、外側では閉じない）
        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.querySelector('.close')?.addEventListener('click', () => dialog.close());
            if (dialog.id === 'result') {
                dialog.addEventListener('cancel', event => event.preventDefault());
                return;
            }
            // 一時停止の窓は、外を押しただけでは閉じない（戻るためのクリックで、すぐ再開しないように）
            if (dialog.id !== 'away') dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
        });
        // 遊び方と「出た数字」を開いている間は、ローカルの対戦の時計を止める
        $('#help').addEventListener('close', () => this.resumeIfClear());
        $('#called').addEventListener('close', () => this.resumeIfClear());
        $('#away').addEventListener('close', () => this.resumeIfClear());
        $('#open-help-game').addEventListener('click', () => this.controller?.pause?.());
        // 別のタブを見ている間も止める
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) this.holdAway();
            else this.resumeIfClear();
        });
        // 窓が見えたまま操作がほかに移ったときも止める
        window.addEventListener('blur', () => this.holdAway());
        window.addEventListener('focus', () => { if (!document.hidden) this.resumeIfClear(); });

        // カードのマスをタップして印をつける
        $('#cards').addEventListener('click', (event) => {
            const cell = event.target.closest('button.cell');
            if (!cell || !this.view || this.view.phase === 'end') return;
            if (this.view.auto) return this.toast('印は自動でつきます');
            if (cell.classList.contains('marked')) return;
            this.hintCommand = null;
            this.controller?.send({ type: 'mark', card: Number(cell.dataset.card), cell: Number(cell.dataset.cell) });
        });

        // 印の動きが終わったら、動きの印を外す
        $('#cards').addEventListener('animationend', (event) => event.target.classList?.remove('fresh'));

        // 長押しでメニューが出ないようにする
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    changeSetting(change) {
        const next = { ...this.settings, ...change };
        next.cpus = Math.min(MAX_CPUS, Math.max(MIN_CPUS, next.cpus));
        next.mode = normalizeMode(next.mode);
        next.cards = normalizeCards(next.cards);
        next.level = normalizeLevel(next.level);
        next.auto = next.auto === true;
        this.settings = next;
        saveSettings(next);
        this.renderSetup();
    }

    renderSetup() {
        const { cpus, level, mode, cards, auto } = this.settings;
        $('#cpus-value').textContent = `CPU ${cpus}人`;
        $('#cpus-down').disabled = cpus <= MIN_CPUS;
        $('#cpus-up').disabled = cpus >= MAX_CPUS;
        const radio = (items, current, attr) => items.map(([key, label, title]) =>
            `<button ${attr}="${key}" role="radio" aria-checked="${String(key) === String(current)}" class="${String(key) === String(current) ? 'on' : ''}"${title ? ` title="${title}"` : ''}>${label}</button>`).join('');
        $('#level').innerHTML = radio(Object.entries(LEVELS), level, 'data-level');
        $('#mode-pick').innerHTML = radio(MODES.map(id => [id, MODE_LABELS[id], MODE_NOTES[id]]), mode, 'data-mode');
        $('#cards-pick').innerHTML = radio(CARD_COUNTS.map(n => [n, `${n}枚`]), cards, 'data-cards');
        $('#auto-pick').innerHTML = radio([[false, '手で'], [true, '自動']], auto, 'data-auto');
        $('#setup-note').textContent = `${MODE_NOTES[mode]}。${auto ? '出た数字に、自動で印がつく' : '出た数字を探して、タップで印をつける'}`;
        const records = loadRecords();
        $('#best-line').textContent = records.plays === 0 ? '' : `${records.wins}勝 / ${records.plays}回`;
    }

    // ---- 時計 ----

    // 時計を止める窓が開いていなければ、動かす（オンラインのコントローラーには pause・resume がない）
    resumeIfClear() {
        if (!$('#help').open && !$('#called').open && !$('#away').open) this.controller?.resume?.();
    }

    // ほかへ移ったら止める。対局中は、戻っても「再開する」を押すまで動かさない（戻った瞬間に CPU に取られないように）
    holdAway() {
        const controller = this.controller;
        if (!controller?.pause) return;
        const wait = !controller.isReplay && !controller.game.isOver() && controller.game.players.some(p => p.isCPU) && !document.querySelector('dialog[open]');
        controller.pause();
        if (wait) $('#away').showModal();
    }

    // 始まりからのミリ秒（ローカルはコントローラーの時計、オンラインはサーバーの時計）
    gameNow() {
        const controller = this.controller;
        if (!controller) return 0;
        if (controller.isOnline) {
            const startedAt = this.view?.startedAt;
            return controller.net?.serverNow && Number.isFinite(startedAt) ? controller.net.serverNow() - startedAt : 0;
        }
        return controller.now();
    }

    startFrames() {
        this.stopFrames();
        this.frame = setInterval(() => this.updateClock(), TICK_MS);
        this.updateClock();
    }

    stopFrames() {
        clearInterval(this.frame);
        this.frame = null;
    }

    // 次の玉までの棒・宣言の受け付けの棒・ガラガラの回る速さ・音
    updateClock() {
        const view = this.view;
        if (!view || !this.controller) return;
        const now = this.gameNow();
        const bar = $('#next-bar');
        let progress = 0;
        let mode = 'draw';
        let leftMs = Infinity;
        if (view.phase === 'end') {
            mode = 'end';
        } else if (view.closeAt !== null) {
            mode = 'claim';
            leftMs = view.closeAt - now;
            progress = 1 - Math.max(0, Math.min(1, leftMs / CLAIM_WINDOW_MS));
        } else if (view.nextDrawAt !== null) {
            const start = view.lastDrawAt ?? 0;
            leftMs = view.nextDrawAt - now;
            progress = Math.max(0, Math.min(1, (now - start) / Math.max(1, view.nextDrawAt - start)));
        }
        bar.dataset.mode = mode;
        bar.firstElementChild.style.transform = `scaleX(${progress.toFixed(3)})`;
        // 玉が出る少し前から、ガラガラを速く回す（音も鳴らす）
        const drum = $('#drum-box');
        const rolling = (mode === 'draw' && leftMs < ROLL_LEAD_MS) || performance.now() < this.rollingUntil;
        drum.classList.toggle('rolling', rolling);
        if (mode === 'draw' && leftMs < ROLL_LEAD_MS && this.garaFor !== view.called.length && view.phase !== 'end') {
            this.garaFor = view.called.length;
            music.play('gara');
        }
    }

    // オンライン：次に何かが起きる時刻に合わせて、サーバーに期限を確かめさせる
    schedulePing() {
        clearTimeout(this.pingTimer);
        this.pingTimer = null;
        const controller = this.controller;
        const view = this.view;
        if (!controller?.isOnline || !view || view.phase !== 'play' || !Number.isFinite(view.startedAt)) return;
        const now = this.gameNow();
        const wakes = [now + PING_MAX_MS];
        if (view.nextAt !== null) wakes.push(view.nextAt + 30);
        const delay = Math.min(PING_MAX_MS, Math.max(PING_MIN_MS, Math.min(...wakes) - now));
        this.pingTimer = setTimeout(() => {
            controller.net?.ping?.();
            this.schedulePing();
        }, delay);
    }

    // ---- 更新 ----

    onUpdate() {
        if (!this.controller) return;
        this.view = this.controller.getView();
        // 結果の窓が出る前に戻っても残るように、終局を受け取った時点で記録する
        if (this.view.phase === 'end') this.recordLocalResult(this.view);
        const fresh = this.view.events.filter(e => e.seq > this.lastSeq);
        this.lastSeq = this.view.events.at(-1)?.seq ?? this.lastSeq;
        this.hintCommand = null;
        const marksBefore = this.prevMarks;
        this.render();
        if ($('#called').open) this.renderCalled(); // オンラインは止まらないので、開いている一覧にも出た玉を足す
        this.animate(fresh, marksBefore);
        this.afterRender();
        this.schedulePing();
    }

    // 新しい出来事を、動きと音で見せる
    animate(events, marksBefore) {
        const view = this.view;
        if (events.length === 0) return;
        const many = events.length > MAX_ANIMATED_EVENTS; // 裏のタブから戻ったときなどは、音を出さずに今の状態だけを見せる
        const nameOf = (seat) => (seat === view.you ? 'あなた' : view.players[seat]?.name ?? '');
        for (const e of events) {
            if (many) break;
            if (e.type === 'draw') {
                this.rollingUntil = performance.now() + (reducedMotion() ? 0 : 500);
                music.play('pon');
                this.popBall(e.number);
                if (e.auto) this.markFresh(marksBefore);
            } else if (e.type === 'mark' && e.seat === view.you) {
                music.play('select');
            } else if (e.type === 'claim') {
                this.banner(`${nameOf(e.seat)}：ビンゴ！`, 'bingo');
                music.play('bingo');
                this.confetti(e.seat === view.you ? 36 : 14);
            } else if (e.type === 'foul') {
                this.banner(`${nameOf(e.seat)}：お手つき！`, 'bad');
                music.play(e.seat === view.you ? 'error' : 'pay');
            } else if (e.type === 'end') {
                this.later(300, () => music.play(e.winners.includes(view.you) ? 'win' : e.winners.length ? 'lose' : 'cancel'));
            }
        }
        // リーチになったら、知らせる
        const reach = (view.mine ?? []).map(card => card.reach.length > 0);
        if (reach.some((r, i) => r && !this.prevReach[i]) && view.phase === 'play' && !many) {
            this.later(180, () => music.play('gain'));
            this.toast('リーチ！');
        }
        this.prevReach = reach;
    }

    // 時間（ミリ秒）のあとに実行する。ゲームを離れるときに、まとめて取り消す
    later(ms, fn) {
        const id = setTimeout(() => {
            this.timers = this.timers.filter(x => x !== id);
            fn();
        }, Motion.ms(ms));
        this.timers.push(id);
    }

    clearTimers() {
        this.timers.forEach(clearTimeout);
        this.timers = [];
    }

    // 描いたあと：終わったら結果を出す
    afterRender() {
        if (this.view.phase === 'end' && !$('#result').open) {
            this.resultTimer?.();
            this.resultTimer = Motion.afterIdle(() => {
                this.resultTimer = null;
                this.showResult();
            }, RESULT_DELAY_MS);
        }
    }

    // ---- ヒント ----

    showHint() {
        const command = this.controller?.hint?.();
        if (!command) return this.toast(this.view?.auto ? 'いまは待つだけ。そろったら宣言' : 'いまは、印をつける数字がありません');
        this.hintCommand = command;
        this.render();
        this.toast(command.type === 'mark' ? 'おすすめ：光っているマスに印をつける' : 'おすすめ：ビンゴ！を宣言');
    }

    markHint() {
        const c = this.hintCommand;
        if (!c) return;
        const selector = c.type === 'mark' ? `button.cell[data-card="${c.card}"][data-cell="${c.cell}"]` : '#bingo';
        document.querySelectorAll(selector).forEach(el => el.classList.add('recommended'));
    }

    // ---- 操作 ----

    claim() {
        const view = this.view;
        if (!view || view.phase === 'end') return;
        this.hintCommand = null;
        this.controller?.send({ type: 'claim' });
    }

    // ---- 描く ----

    render(initial = false) {
        if (!this.view) return;
        $('#hint').hidden = Boolean(this.controller?.isOnline); // ヒントはローカル対戦だけ
        this.renderTop();
        this.renderPlayers();
        this.renderCards();
        this.renderMachine(initial);
        this.renderBingo();
        this.renderStatus();
        this.markHint();
    }

    renderTop() {
        const view = this.view;
        $('#round-info').innerHTML = `<b>${view.called.length}</b><small>/ ${BALLS}個</small>${view.auto ? '<em class="tag-auto">自動</em>' : ''}`;
    }

    renderPlayers() {
        const view = this.view;
        $('#players').style.setProperty('--players', view.players.length);
        $('#players').innerHTML = view.players.map(p => {
            const mine = p.id === view.you;
            const won = view.winners.includes(p.id);
            let state = `あと${p.need}`;
            let cls = '';
            if (view.phase === 'end') {
                state = won ? 'ビンゴ！' : p.fouled ? 'お手つき' : `あと${p.need}`;
                cls = won ? 'win' : p.fouled ? 'foul' : '';
            } else if (p.claimed) {
                state = 'ビンゴ！';
                cls = 'win';
            } else if (p.fouled) {
                state = 'お手つき';
                cls = 'foul';
            } else if (p.need === 0) {
                state = 'そろった';
                cls = 'reach';
            } else if (p.need === 1) {
                state = 'リーチ';
                cls = 'reach';
            }
            return `<div class="pchip ${cls} ${mine ? 'mine' : ''}" data-seat="${p.id}">
                <span class="p-dot" style="--c:${SEAT_COLORS[p.id % SEAT_COLORS.length]}" aria-hidden="true">${p.id + 1}</span>
                <span class="p-name">${escapeHtml(p.name)}</span>
                <span class="p-state">${state}</span>
            </div>`;
        }).join('');
    }

    // カードの入れ物は、枚数が変わったときだけ作り、あとは中身（数字・印・そろった線）を直す
    renderCards() {
        const view = this.view;
        const cards = view.mine ?? [];
        const key = `${cards.length}:${view.mine ? view.mine[0].cells.join(',') : ''}`;
        const el = $('#cards');
        if (this.builtKey !== key) {
            this.builtKey = key;
            this.prevMarks = new Set();
            const cols = cards.length <= 1 ? 1 : 2;
            el.style.setProperty('--cols', cols);
            el.style.setProperty('--rows', Math.max(1, Math.ceil(cards.length / cols)));
            el.dataset.count = cards.length;
            el.innerHTML = cards.map((card, c) => `<div class="card" data-card="${c}">
                <div class="card-head" aria-hidden="true">${LETTERS.map(l => `<span style="--c:${BALL_COLORS[l].face};--ink:${l === 'N' ? '#3a3524' : '#fff'}">${l}</span>`).join('')}</div>
                <div class="card-grid">${card.cells.map((n, i) => i === FREE_CELL
        ? `<button class="cell free marked" data-card="${c}" data-cell="${i}" tabindex="-1" aria-label="フリー">${starSvg()}</button>`
        : `<button class="cell" data-card="${c}" data-cell="${i}" data-n="${n}" aria-label="${ballLabel(n)}"><span>${n}</span></button>`).join('')}</div>
                <span class="card-badge" hidden></span>
            </div>`).join('');
        }
        const marked = new Set();
        const patterns = patternsOf(view.mode);
        cards.forEach((card, c) => {
            const cardEl = el.querySelector(`.card[data-card="${c}"]`);
            if (!cardEl) return;
            const win = new Set();
            card.lines.forEach(index => patterns[index].forEach(i => win.add(i)));
            card.cells.forEach((n, i) => {
                const cell = cardEl.children[1].children[i];
                const on = card.marks[i];
                if (on && i !== FREE_CELL) marked.add(`${c}:${i}`);
                cell.classList.toggle('marked', on);
                cell.classList.toggle('line', win.has(i));
                cell.setAttribute('aria-pressed', String(on));
            });
            const badge = cardEl.querySelector('.card-badge');
            const reach = card.reach.length > 0 && card.lines.length === 0;
            cardEl.classList.toggle('reach', reach);
            cardEl.classList.toggle('done', card.lines.length > 0);
            badge.hidden = !(reach || card.lines.length > 0);
            badge.textContent = card.lines.length > 0 ? 'そろった！' : 'リーチ';
        });
        // 新しくついた印に、ぽんと動きをつける
        if (!reducedMotion()) {
            marked.forEach(id => {
                if (this.prevMarks.has(id)) return;
                const [c, i] = id.split(':');
                el.querySelector(`.cell[data-card="${c}"][data-cell="${i}"]`)?.classList.add('fresh');
            });
        }
        this.prevMarks = marked;
    }

    // 自動で印がついたマスにも、動きをつける（render のあと、前の印と比べる）
    markFresh(before) {
        if (reducedMotion()) return;
        document.querySelectorAll('#cards .cell.marked').forEach(cell => {
            if (!before.has(`${cell.dataset.card}:${cell.dataset.cell}`) && cell.dataset.cell !== String(FREE_CELL)) cell.classList.add('fresh');
        });
    }

    renderMachine(initial) {
        const view = this.view;
        const last = view.called.at(-1) ?? 0;
        const ball = $('#ball');
        if (initial || ball.dataset.n !== String(last)) {
            ball.innerHTML = ballSvg(last);
            ball.dataset.n = String(last);
        }
        const recent = view.called.slice(-1 - RECENT, -1).reverse();
        $('#recent').innerHTML = recent.map(n => `<span class="recent-ball">${ballSvg(n)}</span>`).join('');
        $('#ball').dataset.label = last ? `${ballLabel(last)}・${view.called.length}個目` : 'まもなく';
    }

    // 玉がぽんと出て、大きく表示される
    popBall(number) {
        const ball = $('#ball');
        ball.innerHTML = ballSvg(number, { cls: 'pop' });
        ball.dataset.n = String(number);
        ball.dataset.label = `${ballLabel(number)}・${this.view.called.length}個目`;
    }

    renderBingo() {
        const view = this.view;
        const button = $('#bingo');
        const me = view.you === null ? null : view.players[view.you];
        const ready = (view.mine ?? []).some(card => card.lines.length > 0);
        button.classList.toggle('ready', ready && !me?.claimed && !me?.fouled && view.phase !== 'end');
        let label = 'ビンゴ！';
        let disabled = view.phase === 'end' || view.you === null;
        if (me?.fouled) {
            label = 'お手つき中';
            disabled = true;
        } else if (me?.claimed) {
            label = '宣言ずみ';
            disabled = true;
        }
        button.textContent = label;
        button.disabled = disabled;
        button.hidden = view.phase === 'end';
        this.renderEndActions();
    }

    statusText() {
        const view = this.view;
        if (view.phase === 'end') return '';
        const me = view.you === null ? null : view.players[view.you];
        const claimer = view.players.find(p => p.claimed);
        if (me?.claimed) return 'ビンゴ！ ほかの宣言を待っています';
        if (claimer) return `${claimer.name}がビンゴ！ そろっているなら、いそいで宣言`;
        if (me?.fouled) return 'お手つき：このゲームでは、もう宣言できません';
        if (view.called.length === 0) return 'まもなく、最初の玉が出ます';
        const last = view.called.at(-1);
        if (view.auto) return `${ballLabel(last)}：印は自動でつきます。そろったら宣言！`;
        return `${ballLabel(last)}：カードにあればタップ！`;
    }

    renderStatus() {
        $('#status').textContent = this.statusText();
    }

    // ---- 結果と記録 ----

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id はシードから作る（同じ対戦を2回数えない）
    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || !controller.game) return;
        if (controller.game.players.filter(p => !p.isCPU).length !== 1) return;
        recordResult({
            game: GAME,
            id: `${GAME}-${controller.game.options.seed}`,
            outcome: outcomeFromWinners(view.winners, view.you, view.players.length)
        });
    }

    // 終局して結果の窓を閉じたあと（盤を見る）は、操作の欄に「結果」と「もう一度」を出す。出したら true
    renderEndActions() {
        const view = this.view;
        if (!view || view.phase !== 'end') {
            this.lookedAt = null;
            $('#end-box').innerHTML = '';
            return false;
        }
        if (!this.lookedAt || this.lookedAt !== this.controller) return false;
        const again = view.you === null ? '' : '<button type="button" class="btn primary small" data-end="again">もう一度</button>';
        $('#end-box').innerHTML = `<span class="end-actions"><button type="button" class="btn secondary small" data-end="result">結果</button>${again}</span>`;
        return true;
    }

    showResult() {
        if (this.lookedAt && this.lookedAt === this.controller) return; // 盤を見ている間は、出し直さない
        const view = this.view;
        if (!view || view.phase !== 'end' || $('#result').open) return;
        this.recordLocalResult(view);
        const youWon = view.winners.includes(view.you);
        const names = view.winners.map(seat => view.players[seat].name);
        const tie = view.winners.length > 1;
        $('#result-title').textContent = view.winners.length === 0 ? 'だれもそろいませんでした'
            : youWon ? (tie ? (view.winners.length === view.players.length ? '引き分け' : '同着で、あなたも勝ち！') : 'あなたの勝ち！')
                : (tie ? `${names.join('・')}の同着` : `${names[0]}の勝ち`);
        $('#result-sub').textContent = view.winners.length === 0 ? '75個の玉が、すべて出ました' : `${view.called.length}個目の玉で、決着`;
        const records = this.lastRecord?.records;
        $('#result-record').innerHTML = !records ? ''
            : this.lastRecord.best ? '<b class="new-best">この形の最少の玉の数を更新</b>' : `通算 ${records.plays}回・${records.wins}勝`;
        $('#result-list').innerHTML = view.results.map(r => {
            const p = view.players[r.seat];
            const detail = r.won ? 'ビンゴ！' : r.fouled ? `お手つき・あと${r.need}マス` : `あと${r.need}マス`;
            return `<li class="${r.won ? 'winner' : ''} ${r.seat === view.you ? 'mine' : ''}">
                <span class="r-rank">${r.rank}位</span>
                <span class="r-name">${escapeHtml(p.name)}</span>
                <b class="r-score">${detail}</b></li>`;
        }).join('');
        $('#result').showModal();
        if (youWon) this.confetti(60);
    }

    showCalled() {
        if (!this.view) return;
        this.controller?.pause?.();
        this.renderCalled();
        $('#called').showModal();
    }

    renderCalled() {
        const view = this.view;
        const set = new Set(view.called);
        const last = view.called.at(-1);
        $('#called-summary').textContent = view.called.length === 0 ? 'まだ玉は出ていません' : `${view.called.length}個出ました（残り ${BALLS - view.called.length}個）。いちばん新しいのは ${ballLabel(last)}`;
        $('#called-board').innerHTML = LETTERS.map((letter, c) => {
            const color = BALL_COLORS[letter];
            const cells = Array.from({ length: 15 }, (_, i) => {
                const n = c * 15 + 1 + i;
                return `<span class="cb ${set.has(n) ? 'on' : ''} ${n === last ? 'last' : ''}" style="--c:${color.face}">${n}</span>`;
            }).join('');
            return `<div class="cb-row"><b class="cb-letter" style="--c:${color.face};--ink:${letter === 'N' ? '#3a3524' : '#fff'}">${letter}</b>${cells}</div>`;
        }).join('');
    }

    showRecords() {
        const records = loadRecords();
        const best = bestOf(records);
        $('#records-summary').textContent = records.plays === 0
            ? 'まだ記録はありません'
            : `${records.plays}回遊んで${records.wins}勝${best === null ? '' : `・最少 ${best}個目の玉で勝ち`}`;
        // 形ごとにまとめて、順位はその形の中で数える
        const groups = MODES.flatMap(id => records.top.filter(r => normalizeMode(r.mode) === id).map((r, i) => [r, i]));
        $('#records-list').innerHTML = groups.map(([r, i]) => {
            const mode = `${MODE_LABELS[normalizeMode(r.mode)]}・${normalizeCards(r.cards)}枚${r.auto ? '・自動' : ''}・CPU ${r.opponents}人・${LEVELS[normalizeLevel(r.level)]}`;
            return `<li><span class="rank">${i + 1}</span><b>${r.balls}個目</b><span class="muted">${escapeHtml(r.date ?? '')}</span><span class="muted mode">${escapeHtml(mode)}</span></li>`;
        }).join('');
        $('#records').showModal();
    }

    banner(text, kind = '') {
        const el = $('#banner');
        el.textContent = text;
        el.classList.remove('show');
        el.dataset.kind = kind;
        void el.offsetWidth; // 続けて出すときも、動きを始めからにする
        el.classList.add('show');
        clearTimeout(this.bannerTimer);
        this.bannerTimer = setTimeout(() => el.classList.remove('show'), 1700);
    }

    // 紙ふぶき（動きを減らす設定では出さない）
    confetti(count) {
        if (reducedMotion()) return;
        const box = $('#confetti');
        const colors = [...SEAT_COLORS, '#fff2b0'];
        const pieces = Array.from({ length: count }, (_, i) => {
            const left = Math.round(Math.random() * 100);
            const delay = Math.round(Math.random() * 300);
            const dur = 1400 + Math.round(Math.random() * 1200);
            const drift = Math.round(Math.random() * 120 - 60);
            const spin = Math.round(Math.random() * 720 - 360);
            return `<i style="left:${left}%;background:${colors[i % colors.length]};animation-delay:${delay}ms;animation-duration:${dur}ms;--dx:${drift}px;--spin:${spin}deg"></i>`;
        }).join('');
        box.innerHTML = pieces;
        clearTimeout(this.confettiTimer);
        this.confettiTimer = setTimeout(() => { box.innerHTML = ''; }, 3200);
    }

    toast(message) {
        const el = $('#toast');
        el.textContent = message;
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 2000);
    }
}
