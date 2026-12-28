/**
 * 画面（タイトル・ゲーム・最後の結果・記録・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 * 届いたイベント（振る・券で決める・動く・はしご・ヘビ）を、描いたあとに動きで見せる：
 *   サイコロが転がる → 駒が1マスずつぴょんぴょん進む → はしごで上がる・ヘビで落ちる
 * 盤は1画面に収まる正方形に近い形で、スクロールしない
 */

import { MIN_PLAYERS, MAX_PLAYERS } from './game.js';
import {
    BOARDS, BOARD_IDS, GOAL_RULES, GOAL_RULE_LABELS, GOAL_RULE_NOTES, TICKET_CHOICES,
    normalizeBoard, normalizeGoalRule, normalizeTickets, previewMove
} from './boards.js';
import { LEVELS, normalizeLevel } from './cpu-player.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { loadRecords, bestOf } from './records.js';
import { dieSvg, pipsSvg, titleArt, ticketSvg, SEAT_COLORS } from './art.js';
import { boardHtml, marksHtml, boardStyle, tokenPosition, faceLabel, faceKind } from './board-view.js';
import { renderHelpPictures } from './help-pictures.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { currentUser, recordResult, outcomeFromWinners } from './netplay/user-stats.js';
import { getServerUrl, GAME } from './online-config.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const SETTINGS_KEY = 'snakes-and-ladders.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const MIN_CPUS = MIN_PLAYERS - 1;
const MAX_CPUS = MAX_PLAYERS - 1;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3'];
const ROLL_MS = 600;            // サイコロが転がる時間
const PICK_MS = 500;            // 券で目を決めたことを見せる間
const HOP_MS = 220;             // 駒が1マス進む時間
const FLY_MS = 750;             // はしごで上がる・ヘビで落ちる時間
const RESULT_DELAY_MS = 900;    // 最後の手から、結果を出すまでの間
const SWITCH_GUARD_MS = 450;    // 目のボタンに切り替えた直後は、押しても受けない（二度押しで券を使わないように）
const MAX_ANIMATED_EVENTS = 10; // 1回の更新で、動きを見せる出来事の数の上限

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const reducedMotion = () => !Motion.enabled(); // 速さが「なし」（動きを減らす設定を含む）

const GOAL_SHORT = { exact: 'ちょうど', bounce: '戻る', free: '越えてOK' };
const TICKET_LABEL = { 0: 'なし', 1: '1枚', 2: '2枚' };
const ticketNote = (n) => (n === 0 ? '目えらび券なし：すべてサイコロの運' : `目えらび券${n}枚：サイコロの代わりに、出したい目を決められる`);

function loadSettings(key = SETTINGS_KEY) {
    const fallback = { cpus: 1, level: 'normal', board: 'classic', goalRule: 'exact', tickets: 2 };
    try {
        const saved = loadJson(key, {});
        return {
            cpus: Number.isInteger(saved.cpus) && saved.cpus >= MIN_CPUS && saved.cpus <= MAX_CPUS ? saved.cpus : fallback.cpus,
            level: normalizeLevel(saved.level),
            board: normalizeBoard(saved.board),
            goalRule: normalizeGoalRule(saved.goalRule),
            tickets: normalizeTickets(saved.tickets)
        };
    } catch {
        return fallback;
    }
}

function saveSettings(settings) {
    saveJson(SETTINGS_KEY, settings);
}

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.lastSeq = 0;
        this.boardId = null;
        this.tokens = [];
        this.picking = false;
        this.pickShownAt = -Infinity; // 目のボタンを出した時刻
        this.moving = null;           // 動きを見せている間の、動いている人の席
        this.busyTimer = null;
        this.dieValue = 0;
        this.lastLog = null;
        this.busy = false;
        this.lastRecord = null;
        this.resultTimer = null;
        this.timers = [];
        this.rollTimers = [];
        this.hintCommand = null;
        this.bindStatic();
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'ヘビとはしご',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 950,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [
                { key: 'board', label: '盤', options: BOARD_IDS.map(id => ({ value: id, label: BOARDS[id].title })) },
                { key: 'goalRule', label: 'ゴール', options: GOAL_RULES.map(id => ({ value: id, label: GOAL_RULE_LABELS[id] })) },
                { key: 'tickets', label: '目えらび券', options: TICKET_CHOICES.map(n => ({ value: String(n), label: TICKET_LABEL[n] })) },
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
        // 手番が移ると rolled は空になるので、最後に出た目を出来事から拾う（下の文と合わせる）
        this.dieValue = this.view.rolled ?? this.lastRollOf(this.view.events) ?? 0;
        this.lastLog = this.view.logs.at(-1) ?? null;
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.boardId = null;
        // 前の対局で開いていた「目を選ぶ」やおすすめの印を持ち越さない
        this.picking = false;
        this.hintCommand = null;
        this.render();
        this.afterRender();
        if (!controller.isOnline) controller.scheduleCpu();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const { cpus, level, board, goalRule, tickets } = this.settings;
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, ...CPU_NAMES.slice(0, cpus).map(name => ({ name, isCPU: true }))];
        this.startGame({ players, options: { board, goalRule, tickets }, level });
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
        this.resultClosed = false;
        this.controller?.stop();
        this.controller = null;
        this.lastRecord = null;
        this.resultTimer?.();
        this.resultTimer = null;
        this.clearTimers();
        this.busy = false;
        this.moving = null;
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
        $('#board-pick').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-board]');
            if (button) this.changeSetting({ board: button.dataset.board });
        });
        $('#goal-pick').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-goal]');
            if (button) this.changeSetting({ goalRule: button.dataset.goal });
        });
        $('#ticket-pick').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-tickets]');
            if (button) this.changeSetting({ tickets: Number(button.dataset.tickets) });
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
        // 結果の窓を閉じたら（盤を見る・戻る操作）、操作の欄に「結果」と「もう一度」を出す
        $('#result-look').addEventListener('click', () => $('#result').close());
        $('#result').addEventListener('close', () => {
            if (!this.controller || $('#result').open || !(this.view?.phase === 'end')) return;
            this.resultClosed = true;
            this.renderActions(this.view);
        });
        $('#actions').addEventListener('click', (event) => {
            const act = event.target.closest('[data-end]')?.dataset.end;
            if (act === 'result') $('#result').showModal();
            else if (act === 'again') $('#again').click();
        });
        $('#again').addEventListener('click', () => {
            if (!this.controller?.isOnline) return this.playAgain();
            document.querySelectorAll('dialog[open]').forEach(d => d.close());
            this.online.rematch(); // ロビーを出し、ホストの「もう一度」で再戦する
        });
        $('#result-home').addEventListener('click', () => (this.controller?.isOnline ? this.online.leave() : this.showTitle()));
        $('#home').addEventListener('click', () => (this.controller?.isOnline ? this.online.confirmLeave() : this.showTitle())); // オンラインは確かめてから部屋を出る
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());
        $('#hint').addEventListener('click', () => this.showHint());
        $('#open-records').addEventListener('click', () => this.showRecords());

        // ダイアログは外側のタップと「閉じる」で閉じる（結果は、外側では閉じない）
        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.querySelector('.close')?.addEventListener('click', () => dialog.close());
            if (dialog.id === 'result') {
                dialog.addEventListener('cancel', event => event.preventDefault());
                return;
            }
            dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
        });

        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (!button || button.disabled || !this.myTurn() || this.busy) return;
            if (button.dataset.act === 'pick' && this.tooSoonAfterSwitch(event)) return;
            this.hintCommand = null;
            if (button.dataset.act === 'roll') this.controller?.send({ type: 'roll' });
            else if (button.dataset.act === 'pick') this.controller?.send({ type: 'pick', value: Number(button.dataset.value) });
            else if (button.dataset.act === 'open-pick') this.setPicking(true);
            else if (button.dataset.act === 'close-pick') this.setPicking(false);
        });
        // サイコロの絵をタップしても振れる
        $('#die').addEventListener('click', () => {
            if (this.myTurn() && this.view.phase === 'roll' && !this.busy && !this.picking) this.controller?.send({ type: 'roll' });
        });

        // 長押しでメニューが出ないようにする
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    changeSetting(change) {
        const next = { ...this.settings, ...change };
        next.cpus = Math.min(MAX_CPUS, Math.max(MIN_CPUS, next.cpus));
        next.board = normalizeBoard(next.board);
        next.goalRule = normalizeGoalRule(next.goalRule);
        next.tickets = normalizeTickets(next.tickets);
        this.settings = next;
        saveSettings(next);
        this.renderSetup();
    }

    renderSetup() {
        const { cpus, level, board, goalRule, tickets } = this.settings;
        $('#cpus-value').textContent = `CPU ${cpus}人`;
        $('#cpus-down').disabled = cpus <= MIN_CPUS;
        $('#cpus-up').disabled = cpus >= MAX_CPUS;
        const radio = (items, current, attr) => items.map(([key, label, title]) =>
            `<button ${attr}="${key}" role="radio" aria-checked="${key === current}" class="${key === current ? 'on' : ''}"${title ? ` title="${title}"` : ''}>${label}</button>`).join('');
        $('#level').innerHTML = radio(Object.entries(LEVELS), level, 'data-level');
        $('#board-pick').innerHTML = radio(BOARD_IDS.map(id => [id, BOARDS[id].short, BOARDS[id].blurb]), board, 'data-board');
        $('#goal-pick').innerHTML = radio(GOAL_RULES.map(id => [id, GOAL_SHORT[id], GOAL_RULE_LABELS[id]]), goalRule, 'data-goal');
        $('#ticket-pick').innerHTML = radio(TICKET_CHOICES.map(n => [String(n), TICKET_LABEL[n], ticketNote(n)]), String(tickets), 'data-tickets');
        $('#setup-note').textContent = `${GOAL_RULE_NOTES[goalRule]}。${ticketNote(tickets)}`;
        const records = loadRecords();
        $('#best-line').textContent = records.plays === 0 ? '' : `${records.wins}勝 / ${records.plays}回`;
    }

    // ---- 操作 ----

    // 目のボタンに切り替えた直後の押し（キーボードは detail が 0 なので通す）
    tooSoonAfterSwitch(event) {
        return event.detail > 0 && performance.now() - this.pickShownAt < SWITCH_GUARD_MS;
    }

    myTurn() {
        const view = this.view;
        return !!view && view.phase !== 'end' && view.turn === view.you;
    }

    // ---- 更新 ----

    onUpdate() {
        if (!this.controller) return;
        this.view = this.controller.getView();
        const fresh = this.view.events.filter(e => e.seq > this.lastSeq);
        this.lastSeq = this.view.events.at(-1)?.seq ?? this.lastSeq;
        this.hintCommand = null;
        this.picking = false;
        if (this.view.logs.length > 0) this.lastLog = this.view.logs.at(-1);
        const lastRoll = this.lastRollOf(fresh);
        this.render();
        this.animate(fresh);
        if (lastRoll !== null) this.dieValue = lastRoll;
        this.afterRender();
    }

    lastRollOf(events) {
        return events.filter(e => e.type === 'roll').at(-1)?.value ?? null;
    }

    boardData() {
        return BOARDS[normalizeBoard(this.view.board)];
    }

    // 新しい出来事から、動き・見出し・効果音を時間順に並べて見せる
    animate(events) {
        const view = this.view;
        if (events.length === 0) return;
        // 一度にたくさん届いたとき（裏のタブから戻ったときなど）は、動かさずに今の状態だけを見せる
        if (events.length > MAX_ANIMATED_EVENTS) {
            this.dieValue = this.lastRollOf(events) ?? this.dieValue;
            this.renderDie();
            return;
        }
        const board = this.boardData();
        const name = (seat) => (seat === view.you ? 'あなた' : view.players[seat]?.name ?? '');
        const timeline = new Map(); // seat → [{ time, pos, lift }]
        const framesOf = (seat, start) => {
            if (!timeline.has(seat)) timeline.set(seat, [{ time: 0, pos: start, lift: 0 }]);
            return timeline.get(seat);
        };
        // seat の駒を、時刻 startT から endT の間に、マス pos へ動かす（lift は跳ね上がる高さ。from は動き出す前のマス）
        const addStep = (seat, from, startT, endT, pos, lift) => {
            const frames = framesOf(seat, from);
            const last = frames.at(-1);
            if (startT > last.time) frames.push({ time: startT, pos: last.pos, lift: 0 });
            frames.push({ time: endT, pos, lift });
        };
        let t = 0;
        for (const e of events) {
            if (e.type === 'roll') {
                if (e.picked) {
                    this.later(t, () => {
                        this.dieValue = e.value;
                        this.renderDie();
                        this.banner(`${name(e.seat)}：券で ${e.value} を選んだ`, 'choice');
                        music.play('notify');
                    });
                    t += PICK_MS;
                } else {
                    this.rollDie(e.value);
                    this.later(0, () => music.play('dice'));
                    t += ROLL_MS;
                }
            } else if (e.type === 'move') {
                if (e.kind === 'blocked') {
                    this.later(t, () => this.banner('ちょうどの目ではないので動けない', 'bad'));
                    t += 700;
                    continue;
                }
                for (const cell of e.path) {
                    addStep(e.seat, e.from, t, t + HOP_MS, cell, 14);
                    this.later(t + HOP_MS - 30, () => music.play('select'));
                    t += HOP_MS;
                }
                if (e.kind === 'bounce') this.later(t - HOP_MS, () => this.banner('ゴールを越えた！戻る', 'bad'));
                t += 120;
            } else if (e.type === 'jump') {
                const up = e.kind === 'ladder';
                this.later(t, () => {
                    this.banner(up ? `はしご！ ${e.to}マス目へ` : `ヘビ！ ${e.to}マス目へ`, up ? '' : 'bad');
                    this.flashCell(e.from);
                    music.play(up ? 'gain' : 'pay');
                });
                t += 350;
                addStep(e.seat, e.from, t, t + FLY_MS, e.to, up ? 22 : 0);
                this.later(t + FLY_MS - 40, () => music.play(up ? 'place' : 'cancel'));
                t += FLY_MS + 150;
            } else if (e.type === 'turn' && e.seat === view.you && t > 0) {
                this.later(t, () => music.play('turn'));
            } else if (e.type === 'end') {
                this.later(t + 100, () => music.play(e.winners.includes(view.you) ? 'win' : 'lose'));
                t += 300;
            }
        }
        // 駒を動かす（最終の位置は描いてあるので、始めの位置から、通る道をたどらせる）
        // 「動きを減らす」でも、見出し・音・待ちは同じ間で出す。省くのは駒の動きだけ
        const total = t;
        for (const [seat, frames] of timeline) {
            const el = this.tokens[seat];
            if (!el || frames.length < 2 || reducedMotion()) continue;
            const duration = Math.max(1, frames.at(-1).time);
            const keyframes = frames.map(f => {
                const p = tokenPosition(board, seat, f.pos);
                return { left: `${p.left}%`, top: `${p.top}%`, offset: f.time / duration };
            });
            el.animate(keyframes, { duration: Motion.ms(duration), easing: 'linear', fill: 'backwards' });
            // 跳ねる（外側の駒の動きとは別に、中身を上げ下げする）
            const lifts = [{ transform: 'translateY(0)', offset: 0 }];
            for (let i = 1; i < frames.length; i++) {
                const prev = frames[i - 1];
                const f = frames[i];
                if (f.lift > 0) {
                    lifts.push({ transform: 'translateY(0)', offset: prev.time / duration });
                    lifts.push({ transform: `translateY(-${f.lift}px) scale(1.12)`, offset: (prev.time + f.time) / 2 / duration });
                    lifts.push({ transform: 'translateY(0)', offset: f.time / duration });
                }
            }
            lifts.push({ transform: 'translateY(0)', offset: 1 });
            const body = el.querySelector('.token-body');
            body?.animate(lifts.sort((a, b) => a.offset - b.offset), { duration: Motion.ms(duration), easing: 'ease-out', fill: 'backwards' });
        }
        // 見せている間は、CPU の手と、操作を待たせる
        Motion.read(t);
        this.moving = events.filter(e => e.type === 'roll').at(-1)?.seat ?? null;
        this.setBusy(total);
    }

    setBusy(ms) {
        this.busy = true;
        // 前の動きの待ちが残っていたら取り消す（オンラインで続けて届いても、後の動きが終わるまで結果を出さない）
        clearTimeout(this.busyTimer);
        this.timers = this.timers.filter(x => x !== this.busyTimer);
        this.busyTimer = this.later(ms, () => {
            this.busy = false;
            this.moving = null;
            this.renderStatus();
            this.renderDie();
            this.renderActions();
            this.markHint();
        });
        this.renderStatus();
        this.renderActions();
    }

    // 時間（ミリ秒）のあとに実行する。ゲームを離れるときに、まとめて取り消す
    later(ms, fn) {
        const id = setTimeout(() => {
            this.timers = this.timers.filter(x => x !== id);
            fn();
        }, ms);
        this.timers.push(id);
        return id;
    }

    clearTimers() {
        this.timers.forEach(clearTimeout);
        this.timers = [];
        this.rollTimers.forEach(timer => { clearTimeout(timer); clearInterval(timer); });
        this.rollTimers = [];
    }

    flashCell(index) {
        const cell = document.querySelector(`#board [data-cell="${index}"]`);
        if (!cell || reducedMotion()) return;
        cell.classList.remove('flash');
        void cell.getBoundingClientRect();
        cell.classList.add('flash');
        this.later(1000, () => cell.classList.remove('flash'));
    }

    // 描いたあと：終わったら結果を出す
    afterRender() {
        if (this.view.phase === 'end' && !$('#result').open) {
            this.recordLocalResult(this.view); // 勝敗は、結果の窓を待たずに記録する（窓が出る前に戻っても残る）
            this.resultTimer?.();
            this.resultTimer = Motion.afterIdle(() => {
                this.resultTimer = null;
                this.showResult();
            }, RESULT_DELAY_MS);
        }
    }

    // ---- 券で目を決める ----

    setPicking(on) {
        this.picking = on && this.myTurn() && !this.busy && (this.myPlayer()?.tickets ?? 0) > 0;
        if (this.picking) this.pickShownAt = performance.now();
        this.renderActions();
        this.renderStatus();
        this.renderMarks();
        this.markHint();
    }

    myPlayer() {
        return this.view?.players[this.view.you] ?? null;
    }

    // 目 1〜6 を選んだときの行き先（ボタンの下の小さな字と、盤の印に使う）
    faceOutcomes() {
        const me = this.myPlayer();
        if (!me) return [];
        const board = this.boardData();
        return [1, 2, 3, 4, 5, 6].map(value => ({ value, ...previewMove(board, me.pos, value, this.view.goalRule) }));
    }

    // 券で目を選ぶとき、盤の上に、目ごとに止まるマスの印を出す
    renderMarks() {
        const el = $('#board');
        el.querySelectorAll('.mark').forEach(m => m.remove());
        if (!this.picking) return;
        el.insertAdjacentHTML('beforeend', marksHtml(this.boardData(), this.faceOutcomes()
            .filter(o => o.kind !== 'blocked')
            .map(o => ({ cell: o.landed, text: String(o.value), kind: faceKind(o) }))));
    }

    // ---- ヒント ----

    showHint() {
        const command = this.controller?.hint();
        if (!command) return this.toast('いまはあなたの番ではありません');
        this.hintCommand = command;
        if (command.type === 'pick' && !this.picking) this.pickShownAt = performance.now();
        this.picking = command.type === 'pick';
        this.render();
        if (command.type === 'roll') this.toast('おすすめ：サイコロを振る');
        else this.toast(`おすすめ：券を使って ${command.value} を選ぶ`);
    }

    markHint() {
        const c = this.hintCommand;
        if (!c) return;
        const selector = c.type === 'roll' ? '[data-act="roll"], #die' : (this.picking ? `[data-act="pick"][data-value="${c.value}"]` : '[data-act="open-pick"]');
        document.querySelectorAll(selector).forEach(el => el.classList.add('recommended'));
    }

    // ---- 描く ----

    render() {
        if (!this.view) return;
        $('#hint').hidden = Boolean(this.controller?.isOnline); // ヒントはローカル対戦だけ
        this.ensureBoard();
        this.renderTop();
        this.renderPlayers();
        this.placeTokens();
        this.renderMarks();
        this.renderStatus();
        this.renderDie();
        this.renderActions();
        this.markHint();
    }

    // 盤が変わったとき（始めと、盤の選び直し）だけ、盤全体を作り直す
    ensureBoard() {
        const view = this.view;
        const board = this.boardData();
        if (this.boardId === board.id && this.tokens.length === view.players.length) return;
        this.boardId = board.id;
        const el = $('#board');
        el.style.cssText = boardStyle(board);
        el.innerHTML = boardHtml(board, { seats: view.players.map(p => ({ seat: p.id, pos: p.pos, you: p.id === view.you })) });
        this.tokens = view.players.map(p => el.querySelector(`.token[data-seat="${p.id}"]`));
    }

    renderTop() {
        const view = this.view;
        $('#round-info').innerHTML = view.phase === 'end' ? '<b>終了</b>' : `<b>${view.round}</b><small>巡目</small>`;
    }

    renderPlayers() {
        const view = this.view;
        $('#players').style.setProperty('--players', view.players.length);
        $('#players').innerHTML = view.players.map(p => {
            const cls = [view.turn === p.id ? 'cur' : '', p.id === view.you ? 'mine' : '', view.winners.includes(p.id) ? 'win' : ''].join(' ');
            const left = view.goal - p.pos;
            const pct = Math.round(p.pos / view.goal * 100);
            const ticket = view.ticketRule > 0 ? `<span class="p-ticket${p.tickets === 0 ? ' none' : ''}" title="目えらび券">${ticketSvg}×${p.tickets}</span>` : '';
            return `<div class="pchip ${cls}" data-seat="${p.id}">
                <span class="p-dot" style="--c:${SEAT_COLORS[p.id % 4]}" aria-hidden="true">${p.id + 1}</span>
                <span class="p-name">${escapeHtml(p.name)}</span>
                <span class="p-left">${p.pos >= view.goal ? 'ゴール' : `あと${left}`}</span>
                <span class="p-foot"><span class="p-bar" aria-hidden="true"><i style="width:${pct}%"></i></span>${ticket}</span>
            </div>`;
        }).join('');
    }

    placeTokens() {
        const view = this.view;
        const board = this.boardData();
        view.players.forEach(p => {
            const el = this.tokens[p.id];
            if (!el) return;
            const pos = tokenPosition(board, p.id, p.pos);
            el.style.left = `${pos.left}%`;
            el.style.top = `${pos.top}%`;
            el.classList.toggle('cur', view.turn === p.id);
            el.classList.toggle('won', view.winners.includes(p.id));
            el.setAttribute('aria-label', `${p.name}：${p.pos === 0 ? 'ふりだし' : `${p.pos}マス目`}`);
        });
    }

    renderStatus() {
        $('#status').textContent = this.statusText();
    }

    statusText() {
        const view = this.view;
        if (view.phase === 'end') return '';
        // 動きの間は、結果を先に言わない
        if (this.busy && this.moving !== null) return `${this.moving === view.you ? 'あなた' : view.players[this.moving]?.name ?? ''}が進んでいます`;
        const mine = this.myTurn();
        const name = view.players[view.turn].name;
        if (mine && this.picking) return '出したい目を選ぼう（盤の数字が、その目で止まるマス）';
        return mine ? 'サイコロを振ろう' : (this.lastLog ?? `${name}の番`);
    }

    renderDie() {
        $('#die').innerHTML = dieSvg(this.dieValue);
        const canRoll = this.myTurn() && this.view.phase === 'roll';
        $('#die').classList.toggle('ready', canRoll && !this.busy && !this.picking);
        $('#die').setAttribute('role', 'button');
        $('#die').setAttribute('aria-label', this.dieValue ? `出た目 ${this.dieValue}` : 'サイコロ');
        $('#die').tabIndex = -1;
    }

    // 振ったサイコロを転がす。目を何度か入れ替えてから、本当の目で止める
    rollDie(value) {
        if (reducedMotion()) {
            this.dieValue = value;
            this.renderDie();
            return;
        }
        this.rollTimers.forEach(timer => { clearTimeout(timer); clearInterval(timer); });
        this.rollTimers = [];
        const face = $('#die .die-face');
        if (!face) return;
        const pips = face.querySelector('.pips');
        pips.innerHTML = pipsSvg(1 + Math.floor(Math.random() * 6));
        const swap = setInterval(() => { pips.innerHTML = pipsSvg(1 + Math.floor(Math.random() * 6)); }, Motion.ms(75));
        this.rollTimers.push(swap, setTimeout(() => {
            clearInterval(swap);
            this.dieValue = value;
            this.renderDie();
        }, Motion.ms(ROLL_MS - 60)));
        face.animate([
            { transform: 'translateY(-26px) rotate(-300deg) scale(.7)', opacity: 0.5 },
            { transform: 'translateY(4px) rotate(-40deg) scale(1.06)', offset: 0.65 },
            { transform: 'translateY(0) rotate(0) scale(1)', opacity: 1 }
        ], { duration: Motion.ms(ROLL_MS), easing: 'cubic-bezier(.25,.8,.35,1)', fill: 'backwards' });
    }

    // 終局の盤を見ている間の、操作の欄（観戦者には「もう一度」を出さない）
    renderEndActions() {
        const spectator = [this.view.you, this.view.seat].includes(null);
        const again = spectator ? '' : '<button type="button" class="btn primary" data-end="again">もう一度</button>';
        $('#actions').innerHTML = `<button type="button" class="btn secondary" data-end="result">結果</button>${again}`;
    }

    renderActions() {
        // 終局の盤を見ている間は、「結果」と「もう一度」を出す
        if (this.view?.phase !== 'end') this.resultClosed = false;
        else if (this.resultClosed) return this.renderEndActions();
        const view = this.view;
        let html = '';
        const mine = this.myTurn() && !this.busy;
        const tickets = this.myPlayer()?.tickets ?? 0;
        if (mine && this.picking && tickets > 0) {
            html = '<button class="btn secondary back" data-act="close-pick" aria-label="もどる">×</button>' + this.faceOutcomes().map(o =>
                `<button class="btn primary face k-${faceKind(o)}" data-act="pick" data-value="${o.value}" aria-label="${o.value}を選ぶ（${faceLabel(o)}）"><b>${o.value}</b><small>${faceLabel(o)}</small></button>`).join('');
        } else if (mine) {
            html = '<button class="btn primary roll" data-act="roll"><span>サイコロを振る</span></button>';
            if (tickets > 0) html += `<button class="btn secondary pickbtn" data-act="open-pick"><span>目を選ぶ</span><span class="ticket-count">${ticketSvg}×${tickets}</span></button>`;
        } else if (view.phase !== 'end') {
            const who = view.turn === view.you ? 'あなた' : escapeHtml(view.players[view.turn].name);
            html = `<span class="act-label">${who}の番<span class="thinking" aria-hidden="true"><i></i><i></i><i></i></span></span>`;
        }
        $('#actions').innerHTML = html;
        $('#actions').classList.toggle('picking', Boolean(mine && this.picking && tickets > 0));
        $('.tray').classList.toggle('picking', Boolean(mine && this.picking && tickets > 0));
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

    showResult() {
        const view = this.view;
        if (!view || view.phase !== 'end' || $('#result').open || this.resultClosed) return;
        this.recordLocalResult(view);
        const youWon = view.winners.includes(view.you);
        const winner = view.players[view.winners[0]];
        $('#result-title').textContent = youWon ? 'あなたの勝ち！' : `${winner.name}の勝ち`;
        const records = this.lastRecord?.records;
        $('#result-record').innerHTML = !records ? ''
            : this.lastRecord.best ? '<b class="new-best">最少の手番数を更新</b>' : `通算 ${records.plays}回・${records.wins}勝`;
        $('#result-list').innerHTML = view.results.map(r => {
            const p = view.players[r.seat];
            const detail = r.rank === 1 ? `ゴール！ ${r.turns}手番` : r.pos === 0 ? 'ふりだし' : `あと${view.goal - r.pos}マス`;
            return `<li class="${r.rank === 1 ? 'winner' : ''} ${r.seat === view.you ? 'mine' : ''}">
                <span class="r-rank">${r.rank}位</span>
                <span class="r-name">${escapeHtml(p.name)}</span>
                <b class="r-score">${detail}</b></li>`;
        }).join('');
        $('#result').showModal();
    }

    showRecords() {
        const records = loadRecords();
        const best = bestOf(records);
        $('#records-summary').textContent = records.plays === 0
            ? 'まだ記録はありません'
            : `${records.plays}回遊んで${records.wins}勝${best === null ? '' : `・最少 ${best}手番で勝ち`}`;
        $('#records-list').innerHTML = records.top.map((r, i) => {
            const board = BOARDS[normalizeBoard(r.board)].short;
            const mode = `${board}・${GOAL_SHORT[normalizeGoalRule(r.goalRule)]}・券${r.tickets ?? 0}・CPU ${r.opponents}人・${LEVELS[normalizeLevel(r.level)]}`;
            return `<li><span class="rank">${i + 1}</span><b>${r.turns}手番</b><span class="muted">${escapeHtml(r.date ?? '')}</span><span class="muted mode">${escapeHtml(mode)}</span></li>`;
        }).join('');
        $('#records').showModal();
    }

    banner(text, kind = '') {
        const el = $('#banner');
        el.textContent = text;
        el.classList.remove('show');
        el.classList.toggle('bad', kind === 'bad');
        el.classList.toggle('choice', kind === 'choice');
        void el.offsetWidth; // 続けて出すときも、動きを始めからにする
        el.classList.add('show');
        clearTimeout(this.bannerTimer);
        this.bannerTimer = setTimeout(() => el.classList.remove('show'), 1500);
    }

    toast(message) {
        const el = $('#toast');
        el.textContent = message;
        // 盤とおすすめの印を隠さないように、盤のすぐ上に出す。盤が見えていない画面では、CSS の場所のまま
        const board = $('#board-wrap').getBoundingClientRect();
        el.style.top = board.height ? `${Math.max(8, board.top - el.offsetHeight - 8)}px` : '';
        el.style.bottom = board.height ? 'auto' : '';
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 2000);
    }
}
