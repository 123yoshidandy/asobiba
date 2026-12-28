/**
 * 画面（タイトル・ゲーム・最後の結果・記録・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 * 届いたイベント（振る・動く・効果・飛ぶ・休み・もう1回）を、描いたあとに動きで見せる：
 *   サイコロが転がる → 駒が1マスずつぴょんぴょん進む → マスの効果の見出し → 飛ぶ・戻る
 * 盤は縦に長いので、動く駒を追って、盤を自動でスクロールする
 */

import { MIN_PLAYERS, MAX_PLAYERS } from './game.js';
import { BOARDS, BOARD_IDS, GOAL_RULES, GOAL_RULE_LABELS, normalizeBoard, normalizeGoalRule, describeOption, MOVE_RULES, MOVE_RULE_LABELS, normalizeMove, CARD_VALUES } from './boards.js';
import { LEVELS, normalizeLevel } from './cpu-player.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { loadRecords, bestOf } from './records.js';
import { dieSvg, pipsSvg, tokenHtml, titleArt, SEAT_COLORS } from './art.js';
import { boardHtml, rowsOf, tokenPosition, gridPos, COLS } from './board-view.js';
import { renderHelpPictures } from './help-pictures.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { currentUser, recordResult, outcomeFromWinners } from './netplay/user-stats.js';
import { getServerUrl, GAME } from './online-config.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const SETTINGS_KEY = 'sugoroku.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const MIN_CPUS = MIN_PLAYERS - 1;
const MAX_CPUS = MAX_PLAYERS - 1;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3'];
const ROLL_MS = 600;            // サイコロが転がる時間
const HOP_MS = 240;             // 駒が1マス進む時間
const FLY_MS = 650;             // 効果で飛ぶ・戻る時間
const EFFECT_MS = 900;          // マスの効果の見出しを見せる間
const RESULT_DELAY_MS = 900;    // 最後の手から、結果を出すまでの間
const MAX_ANIMATED_EVENTS = 10; // 1回の更新で、動きを見せる出来事の数の上限

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const reducedMotion = () => !Motion.enabled(); // 速さが「なし」（動きを減らす設定を含む）

const GOAL_SHORT = { bounce: '戻る', exact: 'ちょうど' };
const GOAL_NOTE = { bounce: 'ゴールを越えたら、越えた分だけ戻る', exact: 'ゴールに足りない目しか進めない' };

function loadSettings(key = SETTINGS_KEY) {
    const fallback = { cpus: 1, level: 'normal', board: 'tokaido', move: 'dice', goalRule: 'bounce' };
    try {
        const saved = loadJson(key, {});
        return {
            cpus: Number.isInteger(saved.cpus) && saved.cpus >= MIN_CPUS && saved.cpus <= MAX_CPUS ? saved.cpus : fallback.cpus,
            level: normalizeLevel(saved.level),
            board: normalizeBoard(saved.board),
            move: normalizeMove(saved.move),
            goalRule: normalizeGoalRule(saved.goalRule)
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
        this.dieValue = 0;
        this.lastLog = null;
        this.busy = false;
        this.lastRecord = null;
        this.resultTimer = null;
        this.timers = [];
        this.rollTimers = [];
        this.followFrame = 0;
        this.hintCommand = null;
        this.bindStatic();
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: '双六',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 950,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [
                { key: 'board', label: '盤', options: BOARD_IDS.map(id => ({ value: id, label: BOARDS[id].title })) },
                { key: 'move', label: '進み方', options: MOVE_RULES.map(id => ({ value: id, label: MOVE_RULE_LABELS[id] })) },
                { key: 'goalRule', label: 'ゴール', options: GOAL_RULES.map(id => ({ value: id, label: GOAL_RULE_LABELS[id] })) },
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
        this.dieValue = this.view.rolled ?? 0;
        this.lastLog = this.view.logs.at(-1) ?? null;
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.boardId = null;
        this.render();
        this.scrollToSeat(this.view.turn ?? this.view.you ?? 0, false);
        this.afterRender();
        if (!controller.isOnline) controller.scheduleCpu();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const { cpus, level, board, move, goalRule } = this.settings;
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, ...CPU_NAMES.slice(0, cpus).map(name => ({ name, isCPU: true }))];
        this.startGame({ players, options: { board, goalRule, ...(move === 'cards' ? { move } : {}) }, level });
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
        $('#move-pick').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-move]');
            if (button) this.changeSetting({ move: button.dataset.move });
        });
        $('#goal-pick').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-goal]');
            if (button) this.changeSetting({ goalRule: button.dataset.goal });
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
            this.hintCommand = null;
            if (button.dataset.act === 'roll') this.controller?.send({ type: 'roll' });
            else if (button.dataset.act === 'play') this.controller?.send({ type: 'play', value: Number(button.dataset.value) });
            else if (button.dataset.act === 'choose') this.controller?.send({ type: 'choose', index: Number(button.dataset.index) });
        });
        // サイコロの絵をタップしても振れる
        $('#die').addEventListener('click', () => {
            if (this.myTurn() && this.view.phase === 'roll' && this.view.move !== 'cards' && !this.busy) this.controller?.send({ type: 'roll' });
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
        next.move = normalizeMove(next.move);
        next.goalRule = normalizeGoalRule(next.goalRule);
        this.settings = next;
        saveSettings(next);
        this.renderSetup();
    }

    renderSetup() {
        const { cpus, level, board, move, goalRule } = this.settings;
        document.documentElement.dataset.theme = BOARDS[board].theme;
        $('#cpus-value').textContent = `CPU ${cpus}人`;
        $('#cpus-down').disabled = cpus <= MIN_CPUS;
        $('#cpus-up').disabled = cpus >= MAX_CPUS;
        const radio = (items, current, attr) => items.map(([key, label, title]) =>
            `<button ${attr}="${key}" role="radio" aria-checked="${key === current}" class="${key === current ? 'on' : ''}"${title ? ` title="${title}"` : ''}>${label}</button>`).join('');
        $('#level').innerHTML = radio(Object.entries(LEVELS), level, 'data-level');
        $('#board-pick').innerHTML = radio(BOARD_IDS.map(id => [id, BOARDS[id].short]), board, 'data-board');
        $('#move-pick').innerHTML = radio(MOVE_RULES.map(id => [id, MOVE_RULE_LABELS[id]]), move, 'data-move');
        $('#goal-pick').innerHTML = radio(GOAL_RULES.map(id => [id, GOAL_SHORT[id], GOAL_RULE_LABELS[id]]), goalRule, 'data-goal');
        $('#setup-note').textContent = `${BOARDS[board].blurb}。${GOAL_RULE_LABELS[goalRule]}：${GOAL_NOTE[goalRule]}`;
        const records = loadRecords(move);
        $('#best-line').textContent = records.plays === 0 ? '' : `${records.wins}勝 / ${records.plays}回`;
    }

    // ---- 操作 ----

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
        if (this.view.logs.length > 0) this.lastLog = this.view.logs.at(-1);
        const rolls = fresh.filter(e => e.type === 'roll');
        const lastRoll = rolls.at(-1)?.value ?? null;
        this.render();
        this.animate(fresh);
        if (lastRoll !== null) this.dieValue = lastRoll;
        this.afterRender();
    }

    // 新しい出来事から、動き・見出し・効果音を時間順に並べて見せる
    animate(events) {
        const view = this.view;
        if (events.length === 0) return;
        // 一度にたくさん届いたとき（裏のタブから戻ったときなど）は、動かさずに今の状態だけを見せる
        if (events.length > MAX_ANIMATED_EVENTS) {
            this.scrollToSeat(view.turn ?? this.view.you ?? 0, false);
            this.renderDie();
            return;
        }
        const name = (seat) => (seat === view.you ? 'あなた' : view.players[seat]?.name ?? '');
        const timeline = new Map(); // seat → { frames: [{ time, pos, lift }] }
        const framesOf = (seat, start) => {
            if (!timeline.has(seat)) timeline.set(seat, [{ time: 0, pos: start, lift: 0 }]);
            return timeline.get(seat);
        };
        // seat の駒を、時刻 from_t から to_t の間に、マス pos へ動かす（lift は跳ね上がる高さ。from は動き出す前のマス）
        const addStep = (seat, from, startT, endT, pos, lift) => {
            const frames = framesOf(seat, from);
            const last = frames.at(-1);
            if (startT > last.time) frames.push({ time: startT, pos: last.pos, lift: 0 });
            frames.push({ time: endT, pos, lift });
        };
        let t = 0;
        let mover = null;
        for (const e of events) {
            if (e.type === 'roll') {
                if (e.card) {
                    this.later(0, () => {
                        this.banner(`${name(e.seat)}：${e.value}の札`, '');
                        music.play('place');
                    });
                } else {
                    this.rollDie(e.value);
                    this.later(0, () => music.play('dice'));
                }
                t += ROLL_MS;
            } else if (e.type === 'move') {
                mover = e.seat;
                if (e.kind === 'blocked') {
                    this.later(t, () => this.banner('ちょうどの目ではないので動けない', 'bad'));
                    t += 700;
                    continue;
                }
                for (const cell of e.path) {
                    addStep(e.seat, e.from, t, t + HOP_MS, cell, 16);
                    this.later(t + HOP_MS - 30, () => music.play('select'));
                    t += HOP_MS;
                }
                if (e.kind === 'bounce') this.later(t - HOP_MS, () => this.banner('ゴールを越えた！戻る', 'bad'));
                t += 120;
            } else if (e.type === 'effect') {
                const kind = ['fwd', 'again', 'warp'].includes(e.fxType) ? '' : e.fxType === 'choice' ? 'choice' : 'bad';
                this.later(t, () => {
                    this.banner(e.text, kind);
                    this.flashCell(e.at);
                    music.play(kind === 'bad' ? 'pay' : kind === 'choice' ? 'notify' : 'gain');
                });
                t += e.fxType === 'choice' ? 500 : EFFECT_MS;
            } else if (e.type === 'chose') {
                this.later(t, () => this.banner(e.label.replace(/（.*$/, ''), ''));
                t += 600;
            } else if (e.type === 'jump') {
                mover = e.seat;
                addStep(e.seat, e.from, t, t + FLY_MS, e.to, 40);
                this.later(t + FLY_MS - 40, () => music.play(e.to > e.from ? 'place' : 'cancel'));
                t += FLY_MS + 120;
            } else if (e.type === 'again') {
                this.later(t, () => this.banner(`${name(e.seat) === 'あなた' ? '' : `${name(e.seat)}：`}もう1回！`, ''));
                t += 650;
            } else if (e.type === 'skipped') {
                this.later(t, () => {
                    this.banner(`${name(e.seat) === 'あなた' ? 'あなた' : name(e.seat)}は1回休み`, 'bad');
                    music.play('notify');
                });
                t += 800;
            } else if (e.type === 'turn' && e.seat === view.you && events.length > 0 && t > 0) {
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
            const count = view.goal + 1;
            const keyframes = frames.map(f => {
                const p = tokenPosition(seat, f.pos, count);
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
        if (mover !== null) {
            if (reducedMotion()) this.scrollToSeat(mover, false);
            else this.follow(mover, total);
        }
        // 見せている間は、CPU の手と、操作を待たせる
        Motion.read(t);
        this.setBusy(total);
    }

    setBusy(ms) {
        this.busy = true;
        this.later(ms, () => {
            this.busy = false;
            // 自分の番になったら、自分の駒の所へ戻す（CPU の駒を追ったままにしない）
            if (this.myTurn()) {
                cancelAnimationFrame(this.followFrame);
                this.scrollToSeat(this.view.you);
            }
            this.renderActions();
            this.markHint();
        });
        this.renderActions();
    }

    // 時間（ミリ秒）のあとに実行する。ゲームを離れるときに、まとめて取り消す
    later(ms, fn) {
        const id = setTimeout(() => {
            this.timers = this.timers.filter(x => x !== id);
            fn();
        }, ms);
        this.timers.push(id);
    }

    clearTimers() {
        this.timers.forEach(clearTimeout);
        this.timers = [];
        this.rollTimers.forEach(timer => { clearTimeout(timer); clearInterval(timer); });
        this.rollTimers = [];
        cancelAnimationFrame(this.followFrame);
    }

    // ---- 盤のスクロール ----

    // 動く駒を、盤の見える範囲の中ほどに保つ
    follow(seat, ms) {
        cancelAnimationFrame(this.followFrame);
        const el = this.tokens[seat];
        const wrap = $('#board-wrap');
        if (!el || !wrap) return;
        const started = performance.now();
        const tick = () => {
            const box = wrap.getBoundingClientRect();
            const rect = el.getBoundingClientRect();
            const dy = (rect.top + rect.height / 2) - (box.top + box.height * 0.55);
            wrap.scrollTop += dy * 0.18;
            if (performance.now() - started < ms + 400) this.followFrame = requestAnimationFrame(tick);
        };
        tick();
    }

    // 席の駒がいるマスを、盤の見える範囲の中ほどに出す
    scrollToSeat(seat, smooth = true) {
        const wrap = $('#board-wrap');
        const board = $('#board');
        const view = this.view;
        if (!wrap || !view?.players[seat]) return;
        const { row, rows } = gridPos(view.players[seat].pos, view.goal + 1);
        const y = (row + 0.5) / rows * board.offsetHeight;
        const top = Math.max(0, y - wrap.clientHeight * 0.55);
        wrap.scrollTo({ top, behavior: smooth && !reducedMotion() ? 'smooth' : 'auto' });
    }

    flashCell(index) {
        const cell = document.querySelector(`#board [data-cell="${index}"]`);
        if (!cell || reducedMotion()) return;
        cell.classList.remove('flash');
        void cell.offsetWidth;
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

    // ---- ヒント ----

    showHint() {
        const command = this.controller?.hint();
        if (!command) return this.toast('いまはあなたの番ではありません');
        this.hintCommand = command;
        this.render();
        if (command.type === 'roll') this.toast('おすすめ：サイコロを振る');
        else if (command.type === 'play') this.toast(`おすすめ：${command.value}の札`);
        else this.toast(`おすすめ：「${this.choiceOptions()[command.index]?.label ?? ''}」`);
    }

    markHint() {
        const c = this.hintCommand;
        if (!c) return;
        const selector = c.type === 'roll' ? '[data-act="roll"], #die' : c.type === 'play' ? `[data-act="play"][data-value="${c.value}"]` : `[data-act="choose"][data-index="${c.index}"]`;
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
        this.renderStatus();
        this.renderDie();
        this.renderActions();
        this.markHint();
    }

    // 盤が変わったとき（始めと、盤の選び直し）だけ、盤全体を作り直す
    ensureBoard() {
        const view = this.view;
        const board = BOARDS[normalizeBoard(view.board)];
        document.documentElement.dataset.theme = board.theme;
        if (this.boardId === board.id && this.tokens.length === view.players.length) return;
        this.boardId = board.id;
        const el = $('#board');
        el.innerHTML = boardHtml(board);
        el.style.aspectRatio = `${COLS} / ${rowsOf(board.cells.length)}`;
        el.insertAdjacentHTML('beforeend', view.players.map(p => tokenHtml(p.id, { you: p.id === view.you })).join(''));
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
            return `<div class="pchip ${cls}" data-seat="${p.id}">
                <span class="p-dot" style="--c:${SEAT_COLORS[p.id % 4]}" aria-hidden="true">${p.id + 1}</span>
                <span class="p-name">${escapeHtml(p.name)}${p.skip > 0 ? `<i class="p-rest">休${p.skip > 1 ? p.skip : ''}</i>` : ''}</span>
                <span class="p-left">${p.pos >= view.goal ? 'ゴール' : `あと${left}`}</span>
                <span class="p-bar" aria-hidden="true"><i style="width:${pct}%"></i></span>
                ${p.hand ? `<span class="p-hand" aria-label="残りの札 ${p.hand.join('・')}">${CARD_VALUES.map(v => `<i${p.hand.includes(v) ? '' : ' class="used"'}>${v}</i>`).join('')}</span>` : ''}
            </div>`;
        }).join('');
    }

    placeTokens() {
        const view = this.view;
        const count = view.goal + 1;
        view.players.forEach(p => {
            const el = this.tokens[p.id];
            if (!el) return;
            const pos = tokenPosition(p.id, p.pos, count);
            el.style.left = `${pos.left}%`;
            el.style.top = `${pos.top}%`;
            el.classList.toggle('cur', view.turn === p.id);
            el.classList.toggle('resting', p.skip > 0);
            el.classList.toggle('won', view.winners.includes(p.id));
            el.setAttribute('aria-label', `${p.name}：${p.pos}マス目`);
        });
    }

    choiceOptions() {
        const view = this.view;
        if (view?.choiceAt === null || view?.choiceAt === undefined) return [];
        return BOARDS[normalizeBoard(view.board)].cells[view.choiceAt].fx?.options ?? [];
    }

    renderStatus() {
        $('#status').textContent = this.statusText();
    }

    statusText() {
        const view = this.view;
        if (view.phase === 'end') return '';
        const mine = this.myTurn();
        const name = view.players[view.turn].name;
        if (view.phase === 'choose') {
            const cell = BOARDS[normalizeBoard(view.board)].cells[view.choiceAt];
            return mine ? `${cell.name}：${cell.fx.say}。どちらにする？` : `${name}が、${cell.name}で選んでいます`;
        }
        return mine ? (view.move === 'cards' ? '使う札を選ぼう' : 'サイコロを振ろう') : (this.lastLog ?? `${name}の番`);
    }

    renderDie() {
        $('#die').hidden = this.view.move === 'cards';
        $('#die').innerHTML = dieSvg(this.dieValue);
        const canRoll = this.myTurn() && this.view.phase === 'roll';
        $('#die').classList.toggle('ready', canRoll && !this.busy);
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
        if (this.myTurn() && !this.busy) {
            if (view.phase === 'roll' && view.move === 'cards') {
                const { hand } = view.players[view.you];
                html = `<div class="hand">${CARD_VALUES.map(v => `<button class="card-btn" data-act="play" data-value="${v}" aria-label="${v}の札${hand.includes(v) ? '' : '（使用済み）'}"${hand.includes(v) ? '' : ' disabled'}>${v}</button>`).join('')}</div>`;
            } else if (view.phase === 'roll') {
                html = '<button class="btn primary roll" data-act="roll"><span>サイコロを振る</span></button>';
            } else if (view.phase === 'choose') {
                html = this.choiceOptions().map((opt, i) =>
                    `<button class="btn ${i === 0 ? 'primary' : 'secondary'} choice" data-act="choose" data-index="${i}"><span>${escapeHtml(opt.label)}</span><small>${escapeHtml(describeOption(opt))}</small></button>`).join('');
            }
        } else if (view.phase !== 'end') {
            const who = view.turn === view.you ? 'あなた' : escapeHtml(view.players[view.turn].name);
            html = `<span class="act-label">${who}の番<span class="thinking" aria-hidden="true"><i></i><i></i><i></i></span></span>`;
        }
        $('#actions').innerHTML = html;
        $('#actions').classList.toggle('two', view.phase === 'choose' && this.myTurn());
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
            const detail = r.rank === 1 ? `ゴール！ ${r.turns}手番` : `あと${view.goal - r.pos}マス`;
            return `<li class="${r.rank === 1 ? 'winner' : ''} ${r.seat === view.you ? 'mine' : ''}">
                <span class="r-rank">${r.rank}位</span>
                <span class="r-name">${escapeHtml(p.name)}</span>
                <b class="r-score">${detail}</b></li>`;
        }).join('');
        $('#result').showModal();
    }

    showRecords() {
        const { move } = this.settings;
        const records = loadRecords(move);
        const best = bestOf(records);
        const which = move === 'cards' ? '1〜6の札：' : '';
        $('#records-summary').textContent = which + (records.plays === 0
            ? 'まだ記録はありません'
            : `${records.plays}回遊んで${records.wins}勝${best === null ? '' : `・最少 ${best}手番で勝ち`}`);
        $('#records-list').innerHTML = records.top.map((r, i) => {
            const board = BOARDS[normalizeBoard(r.board)].short;
            const mode = `${board}・${GOAL_SHORT[normalizeGoalRule(r.goalRule)]}・CPU ${r.opponents}人・${LEVELS[normalizeLevel(r.level)]}`;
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
