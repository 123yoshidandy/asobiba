/**
 * 画面（タイトル・ゲーム・最後の結果・履歴・記録・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 * 届いたイベントのうち新しいもの（振る・伏せる・手番の終わり）を、描いたあとに動きで見せる
 * 選んでいる札は、画面だけが持つ（「伏せる」を押すときに、まとめて送る）
 */

import { MIN_PLAYERS, MAX_PLAYERS, DEFAULT_ROUNDS } from './game.js';
import { LEVELS, normalizeLevel } from './cpu-player.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { loadRecords, recordedRounds, bestOf } from './records.js';
import { dieSvg, pipsSvg } from './art.js';
import { renderHelpPictures } from './help-pictures.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { currentUser, recordResult, outcomeFromWinners } from './netplay/user-stats.js';
import { getServerUrl, GAME } from './online-config.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const SETTINGS_KEY = 'shut-the-box.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const MIN_CPUS = Math.max(1, MIN_PLAYERS - 1);
const MAX_CPUS = MAX_PLAYERS - 1;
const ROUND_CHOICES = [1, 3, 5];
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3'];
const ROLL_MS = 520;            // サイコロが転がる時間
const RESULT_DELAY_MS = 1100;   // 最後の手番から、結果を出すまでの間
const MAX_ANIMATED_EVENTS = 6;  // 1回の更新で、動きを見せる出来事の数の上限（振る・伏せる・手番の終わり・手番で4つほど）
const AFTER_SHUT_MS = 450;      // 伏せた直後は、振るボタンの押下を受けない（二度押しで振らないように）

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const reducedMotion = () => !Motion.enabled(); // 速さが「なし」（動きを減らす設定を含む）
const sum = (list) => list.reduce((s, n) => s + n, 0);

function loadSettings(key = SETTINGS_KEY) {
    const fallback = { cpus: MIN_CPUS, level: 'normal', rounds: DEFAULT_ROUNDS };
    try {
        const saved = loadJson(key, {});
        return {
            cpus: Number.isInteger(saved.cpus) && saved.cpus >= MIN_CPUS && saved.cpus <= MAX_CPUS ? saved.cpus : fallback.cpus,
            level: normalizeLevel(saved.level),
            rounds: ROUND_CHOICES.includes(saved.rounds) ? saved.rounds : fallback.rounds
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
        this.selected = [];
        this.shutAt = -Infinity; // 最後に「伏せる」を押した時刻
        this.hintCommand = null;
        this.lastRecord = null;
        this.resultTimer = null;
        this.rollTimers = [];
        this.bindStatic();
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'シャット・ザ・ボックス',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 520,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [cpuLevelSetting()],
            onStart: (controller) => this.begin(controller),
            onUpdate: () => this.onUpdate(),
            onError: (message) => {
                music.play('error');
                this.toast(message);
            },
            onExit: () => this.showTitle()
        });
        this.renderTitleArt();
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
        this.selected = [];
        this.hintCommand = null; // 前の対局のおすすめの印を残さない
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.render();
        this.afterRender();
        if (!controller.isOnline) controller.scheduleCpu();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const { cpus, level, rounds } = this.settings;
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, ...CPU_NAMES.slice(0, cpus).map(name => ({ name, isCPU: true }))];
        this.startGame({ players, options: { rounds }, level });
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
        this.clearRollTimers();
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
    }

    // ---- 固定の部品 ----

    bindStatic() {
        $('#cpus-down').addEventListener('click', () => this.changeSetting({ cpus: this.settings.cpus - 1 }));
        $('#cpus-up').addEventListener('click', () => this.changeSetting({ cpus: this.settings.cpus + 1 }));
        $('#level').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-level]');
            if (button) this.changeSetting({ level: button.dataset.level });
        });
        $('#rounds').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-rounds]');
            if (button) this.changeSetting({ rounds: Number(button.dataset.rounds) });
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
        $('#open-log').addEventListener('click', () => this.showLog());

        // ダイアログは外側のタップと「閉じる」で閉じる（結果は、外側では閉じない）
        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.querySelector('.close')?.addEventListener('click', () => dialog.close());
            if (dialog.id === 'result') {
                dialog.addEventListener('cancel', event => event.preventDefault());
                return;
            }
            dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
        });

        // 札をタップして、選ぶ・外す
        $('#box').addEventListener('click', (event) => {
            const tile = event.target.closest('[data-tile]');
            if (tile) this.tapTile(Number(tile.dataset.tile));
        });

        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (!button || button.disabled || !this.myTurn()) return;
            this.pressAction(button.dataset, event.detail);
        });

        // 長押しでメニューが出ないようにする
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    changeSetting(change) {
        const next = { ...this.settings, ...change };
        next.cpus = Math.min(MAX_CPUS, Math.max(MIN_CPUS, next.cpus));
        this.settings = next;
        saveSettings(next);
        this.renderSetup();
    }

    renderSetup() {
        const { cpus, level, rounds } = this.settings;
        $('#cpus-value').textContent = `CPU ${cpus}人`;
        $('#cpus-down').disabled = cpus <= MIN_CPUS;
        $('#cpus-up').disabled = cpus >= MAX_CPUS;
        $('#level').innerHTML = Object.entries(LEVELS).map(([key, label]) =>
            `<button data-level="${key}" role="radio" aria-checked="${key === level}" class="${key === level ? 'on' : ''}">${label}</button>`).join('');
        $('#rounds').innerHTML = ROUND_CHOICES.map(n =>
            `<button data-rounds="${n}" role="radio" aria-checked="${n === rounds}" class="${n === rounds ? 'on' : ''}">${n}ラウンド</button>`).join('');
        const best = bestOf(loadRecords(rounds));
        $('#best-line').textContent = best === null ? '' : `ベスト ${best}点`;
    }

    // タイトルの絵：1〜9の札（いくつかは伏せてある）と、サイコロ2個
    renderTitleArt() {
        const shut = [false, true, false, false, true, false, true, false, false];
        $('#title-art').innerHTML = `<span class="title-tiles">${shut.map((s, i) => `<span class="title-tile ${s ? 'shut' : ''}">${i + 1}</span>`).join('')}</span>
            <span class="title-dice"><span class="title-die d0">${dieSvg(4)}</span><span class="title-die d1">${dieSvg(5)}</span></span>`;
    }

    // ---- 操作 ----

    myTurn() {
        const view = this.view;
        return !!view && view.phase !== 'end' && view.turn === view.you;
    }

    // 選んでいる札を含む組み合わせ
    candidates() {
        return this.view.combos.filter(combo => this.selected.every(t => combo.includes(t)));
    }

    // 今押せる札（選んでいる札を含む組み合わせのどれかに入る札）
    legalTiles() {
        return new Set(this.candidates().flat());
    }

    tapTile(tile) {
        const view = this.view;
        if (!this.myTurn() || !view.open.includes(tile)) return;
        if (view.phase !== 'pick') return this.toast('先にサイコロを振ってください');
        if (this.selected.includes(tile)) {
            this.selected = this.selected.filter(t => t !== tile);
            music.play('cancel');
        } else if (this.legalTiles().has(tile)) {
            this.selected = [...this.selected, tile];
            music.play('select');
        } else {
            music.play('error');
            return this.toast(this.selected.length > 0 ? 'その札は、今選んでいる札とは組み合わせられません' : `その札は、合計${view.total}の組み合わせに使えません`);
        }
        this.hintCommand = null;
        this.renderBox();
        this.renderActions();
    }

    // 操作の欄のボタン。detail はキーボードで押すと 0
    pressAction({ act, dice }, detail) {
        if (act === 'shut') return this.shutSelected();
        if (act !== 'roll' || (detail > 0 && performance.now() - this.shutAt < AFTER_SHUT_MS)) return;
        this.roll(Number(dice));
    }

    roll(dice) {
        if (!this.myTurn() || this.view.phase !== 'roll') return;
        this.selected = [];
        this.controller?.send({ type: 'roll', dice });
    }

    selectedIsComplete() {
        return this.view.phase === 'pick' && this.selected.length > 0 && sum(this.selected) === this.view.total;
    }

    shutSelected() {
        if (!this.myTurn() || !this.selectedIsComplete()) return;
        const tiles = [...this.selected].sort((a, b) => a - b);
        this.selected = [];
        this.shutAt = performance.now();
        this.controller?.send({ type: 'shut', tiles });
    }

    // ---- 更新 ----

    onUpdate() {
        if (!this.controller) return;
        this.view = this.controller.getView();
        const fresh = this.view.events.filter(e => e.seq > this.lastSeq);
        this.lastSeq = this.view.events.at(-1)?.seq ?? this.lastSeq;
        // 札や手番が変わったら、選びなおす
        if (fresh.some(e => e.type === 'shut' || e.type === 'turn' || e.type === 'roll')) this.selected = [];
        this.hintCommand = null;
        this.playSound(fresh);
        this.render();
        this.animate(fresh);
        this.afterRender();
    }

    // 新しい出来事から効果音を1つ鳴らす。自分の手はその音、ほかの人の手番が終わったら notify、自分の番になったら turn、終わりは勝ち負け
    playSound(fresh) {
        const view = this.view;
        if (fresh.length === 0) return;
        const end = fresh.find(e => e.type === 'end');
        if (end) return music.play(end.winners.includes(view.you) ? 'win' : 'lose');
        const turnEnd = fresh.find(e => e.type === 'turnEnd' && e.seat === view.you);
        if (turnEnd) return music.play(turnEnd.perfect ? 'win' : 'pay');
        if (fresh.some(e => e.type === 'shut' && e.seat === view.you)) return music.play('place');
        if (fresh.some(e => e.type === 'roll' && e.seat === view.you)) return music.play('dice');
        const turn = fresh.find(e => e.type === 'turn');
        if (turn?.seat === view.you) return music.play('turn');
        if (fresh.some(e => e.type === 'turnEnd')) music.play('notify');
    }

    // ---- ヒント ----

    showHint() {
        const command = this.controller?.hint();
        if (!command || !this.myTurn()) return this.toast('いまはあなたの番ではありません');
        this.hintCommand = command;
        if (command.type === 'shut') this.selected = [...command.tiles];
        this.render();
        this.toast(command.type === 'shut'
            ? `おすすめ：${command.tiles.join('＋')}を伏せる`
            : `おすすめ：サイコロ${command.dice}個を振る`);
    }

    markHint() {
        const c = this.hintCommand;
        if (!c) return;
        const selectors = c.type === 'shut'
            ? [...c.tiles.map(t => `[data-tile="${t}"]`), '[data-act="shut"]']
            : [`[data-act="roll"][data-dice="${c.dice}"]`];
        selectors.forEach(s => document.querySelectorAll(s).forEach(el => el.classList.add('recommended')));
    }

    animate(events) {
        // 一度にたくさん届いたとき（裏のタブから戻ったときなど）は、動かさずに今の状態だけを見せる
        if (events.length > MAX_ANIMATED_EVENTS) return;
        events.forEach(event => {
            if (event.type === 'roll') {
                this.rollDice();
            } else if (event.type === 'shut') {
                this.flashTiles(event.tiles);
            } else if (event.type === 'turnEnd' && event.perfect) {
                this.banner(event.seat === this.view.you ? '箱を閉じた！ 0点' : `${this.view.players[event.seat].name}：箱を閉じた！`);
            }
        });
    }

    // 振ったサイコロを転がす。目を何度か入れ替えてから、本当の目で止める
    rollDice() {
        this.clearRollTimers();
        if (reducedMotion()) return;
        document.querySelectorAll('#dice [data-die]').forEach((el, i) => {
            const pips = el.querySelector('.pips');
            const final = pips.innerHTML;
            const swap = setInterval(() => { pips.innerHTML = pipsSvg(1 + Math.floor(Math.random() * 6)); }, Motion.ms(75));
            this.rollTimers.push(swap, setTimeout(() => {
                clearInterval(swap);
                pips.innerHTML = final;
            }, Motion.ms(ROLL_MS - 60 - i * 20)));
            const spin = (i % 2 ? 1 : -1) * (300 + i * 40);
            el.querySelector('.die-face').animate([
                { transform: `translateY(-34px) rotate(${spin}deg) scale(.7)`, opacity: 0.4 },
                { transform: `translateY(4px) rotate(${spin * 0.15}deg) scale(1.04)`, offset: 0.65 },
                { transform: 'translateY(0) rotate(0) scale(1)', opacity: 1 }
            ], { duration: Motion.ms(ROLL_MS - i * 20), delay: Motion.ms(i * 20), easing: 'cubic-bezier(.25,.8,.35,1)', fill: 'backwards' });
        });
        // サイコロの転がりが終わるまで、CPU の手を待たせる
        Motion.hold(ROLL_MS);
    }

    clearRollTimers() {
        this.rollTimers.forEach(timer => { clearTimeout(timer); clearInterval(timer); });
        this.rollTimers = [];
    }

    // 伏せた札を、ぱたんと倒す
    flashTiles(tiles) {
        if (reducedMotion()) return;
        tiles.forEach(tile => {
            document.querySelector(`#box [data-tile="${tile}"]`)?.animate([
                { transform: 'translateY(-10px) scale(1.12)', filter: 'brightness(1.4)' },
                { transform: 'translateY(0) scale(1)', filter: 'brightness(1)' }
            ], { duration: Motion.ms(360), easing: 'ease-out' });
        });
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

    // ---- 描く ----

    render() {
        if (!this.view) return;
        $('#hint').hidden = Boolean(this.controller?.isOnline); // ヒントはローカル対戦だけ
        this.renderTop();
        this.renderScores();
        this.renderStatus();
        this.renderBox();
        this.renderDice();
        this.renderActions();
        this.markHint();
    }

    renderTop() {
        const view = this.view;
        const round = Math.min(view.round, view.rounds);
        $('#round-info').innerHTML = view.phase === 'end'
            ? '<b>終了</b>'
            : `<b>${round}</b><small>/ ${view.rounds}ラウンド目</small>`;
    }

    // 点数表：行がラウンド、列がプレイヤー。手番の人の今のラウンドには、起きている札の合計（今の点数）を出す
    renderScores() {
        const view = this.view;
        const el = $('#scores');
        el.style.setProperty('--players', view.players.length);
        const lowest = view.phase === 'end' ? Math.min(...view.players.map(p => p.total)) : null;
        const head = `<div class="srow head" role="row"><span class="label" role="columnheader"></span>${view.players.map(p =>
            `<span class="cell name ${view.turn === p.id ? 'cur' : ''} ${p.id === view.you ? 'mine' : ''}" role="columnheader">${escapeHtml(p.name)}</span>`).join('')}</div>`;
        const rows = Array.from({ length: view.rounds }, (_, i) => {
            const round = i + 1;
            const cells = view.players.map(p => {
                const cur = view.turn === p.id ? 'cur' : '';
                const score = p.scores[i];
                if (score !== undefined) return `<span class="cell filled ${cur} ${score === 0 ? 'zero' : ''}" role="cell" data-cell="${p.id}-${round}">${score}</span>`;
                if (view.turn === p.id && round === view.round && view.phase !== 'end') {
                    return `<span class="cell live ${cur}" role="cell" data-cell="${p.id}-${round}" aria-label="今の点数 ${sum(view.open)}">${sum(view.open)}</span>`;
                }
                return `<span class="cell ${cur}" role="cell" data-cell="${p.id}-${round}"></span>`;
            }).join('');
            return `<div class="srow ${round === view.round && view.phase !== 'end' ? 'now' : ''}" role="row"><span class="label" role="rowheader">${round}</span>${cells}</div>`;
        }).join('');
        const total = `<div class="srow total" role="row"><span class="label" role="rowheader">合計</span>${view.players.map(p =>
            `<span class="cell ${view.turn === p.id ? 'cur' : ''} ${p.total === lowest ? 'win' : ''}" role="cell"><b>${p.total}</b></span>`).join('')}</div>`;
        el.innerHTML = head + rows + total;
    }

    renderStatus() {
        const view = this.view;
        if (view.phase === 'end') {
            $('#status').innerHTML = '<span class="who">ゲーム終了</span>';
            return;
        }
        const mine = view.turn === view.you;
        const name = escapeHtml(view.players[view.turn].name);
        $('#status').innerHTML = `<span class="who ${mine ? 'mine' : ''}">${mine ? 'あなたの番' : `${name}の番`}</span>
            <span class="remain">残り <b>${sum(view.open)}</b> 点</span>`;
    }

    renderBox() {
        const view = this.view;
        const mine = this.myTurn();
        const picking = mine && view.phase === 'pick';
        const legal = picking ? this.legalTiles() : null;
        $('#box').innerHTML = view.tiles.map(tile => {
            const open = view.open.includes(tile);
            const selected = this.selected.includes(tile);
            const usable = picking && open && legal.has(tile);
            const cls = ['tile', open ? 'open' : 'shut', selected ? 'selected' : '', picking && open && !usable ? 'unusable' : '', usable ? 'usable' : ''].filter(Boolean).join(' ');
            return `<button class="${cls}" data-tile="${tile}" aria-pressed="${selected}" ${open && mine ? '' : 'tabindex="-1"'}
                aria-label="${tile}${open ? '' : '（伏せてある）'}${selected ? '（選んでいる）' : ''}"><span>${tile}</span></button>`;
        }).join('');
    }

    // サイコロ：振っていないときは、直前の手番の最後の目（なければ空の面）を薄く見せる
    renderDice() {
        const view = this.view;
        const fresh = view.dice.length > 0;
        const faces = fresh ? view.dice : (view.lastTurn?.dice.length ? view.lastTurn.dice : [0, 0]);
        $('#dice').classList.toggle('old', !fresh);
        $('#dice').innerHTML = faces.map((value, i) => `<span class="die" data-die="${i}" aria-label="${value === 0 ? 'まだ振っていません' : `${value}`}">${dieSvg(value)}</span>`).join('')
            + (fresh ? `<span class="dice-total" aria-label="合計 ${view.total}">＝<b>${view.total}</b></span>` : '');
        const last = view.lastTurn;
        let text = '';
        // 自分の手番の終わりの文は、次の人が振っても、その人の手番が終わるまで残す
        if (last && (!fresh || last.seat === view.you)) {
            const who = escapeHtml(view.players[last.seat].name);
            text = last.perfect
                ? `${who}：箱を閉じました（0点）`
                : `${who}：${last.dice.join('＋')}＝${sum(last.dice)}で動かせず、残り ${last.open.join('・')} で<b>${last.score}点</b>`;
        }
        $('#last').innerHTML = text;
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
        if (this.myTurn() && view.phase === 'roll') {
            html = view.canRollOne
                ? `<button class="btn primary" data-act="roll" data-dice="2">サイコロ2個</button>
                    <button class="btn primary" data-act="roll" data-dice="1">サイコロ1個</button>`
                : '<button class="btn primary" data-act="roll" data-dice="2">サイコロを振る</button>';
        } else if (this.myTurn() && view.phase === 'pick') {
            const complete = this.selectedIsComplete();
            const label = this.selected.length === 0 ? `合計${view.total}になる札を選ぶ`
                : complete ? `${[...this.selected].sort((a, b) => a - b).join('＋')} を伏せる`
                    : `${this.selected.join('＋')}＋…（あと${view.total - sum(this.selected)}）`;
            html = `<button class="btn shut ${complete ? 'primary' : 'secondary'}" data-act="shut" ${complete ? '' : 'disabled'}>${label}</button>`;
        } else if (view.phase !== 'end') {
            const name = escapeHtml(view.players[view.turn].name);
            html = `<span class="act-label">${name}の番<span class="thinking" aria-hidden="true"><i></i><i></i><i></i></span></span>`;
        }
        $('#actions').innerHTML = html;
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
        $('#result-title').textContent = youWon ? (view.winners.length > 1 ? (view.winners.length === view.players.length ? '引き分け' : '同点で勝ち') : 'あなたの勝ち')
            : `${view.winners.map(id => escapeHtml(view.players[id].name)).join('と')}の勝ち`;
        const record = this.lastRecord;
        $('#result-record').innerHTML = !record ? ''
            : record.best ? `<b class="new-best">${record.rounds}ラウンドの自己ベスト更新</b>`
                : record.rank ? `${record.rounds}ラウンドの記録の${record.rank}位に入りました（自己ベスト ${bestOf(record.records)}点）`
                    : `${record.rounds}ラウンドの自己ベスト ${bestOf(record.records)}点`;
        const ranked = [...view.results].sort((a, b) => a.total - b.total);
        $('#result-list').innerHTML = ranked.map(r => `<li class="${view.winners.includes(r.seat) ? 'winner' : ''} ${r.seat === view.you ? 'mine' : ''}">
            <span class="r-name">${escapeHtml(view.players[r.seat].name)}</span>
            <span class="r-calc">${r.scores.join('・')}</span>
            <b class="r-score">${r.total}</b></li>`).join('');
        $('#result').showModal();
    }

    showLog() {
        const logs = this.view?.logs ?? [];
        $('#log-list').innerHTML = logs.length === 0 ? '<li class="muted">まだありません</li>'
            : [...logs].reverse().slice(0, 100).map(text => `<li>${escapeHtml(text)}</li>`).join('');
        $('#log').showModal();
    }

    showRecords() {
        // ラウンド数ごとに分けて並べる。ラウンド数を残していなかったころの記録は、最後にまとめる
        const groups = [...recordedRounds().map(n => [`${n}ラウンド`, loadRecords(n)]), ['以前の記録（ラウンド数なし）', loadRecords()]]
            .filter(([, records]) => records.plays > 0);
        $('#records-summary').textContent = groups.length === 0 ? 'まだ記録はありません' : '点数は低いほどよい';
        $('#records-list').innerHTML = groups.map(([title, records]) => {
            const head = `<li class="head">${title}：${records.plays}回・平均 ${Math.round(records.sum / records.plays)}点</li>`;
            return head + records.top.map((r, i) => {
                const mode = `CPU ${r.opponents}人・${LEVELS[normalizeLevel(r.level)]}${r.won ? '・勝ち' : ''}`;
                return `<li><span class="rank">${i + 1}</span><b>${r.score}</b><span class="muted">${escapeHtml(r.date ?? '')}</span><span class="muted mode">${mode}</span></li>`;
            }).join('');
        }).join('');
        $('#records').showModal();
    }

    banner(text) {
        const el = $('#banner');
        el.textContent = text;
        el.classList.remove('show');
        void el.offsetWidth; // 続けて出すときも、動きを始めからにする
        el.classList.add('show');
        clearTimeout(this.bannerTimer);
        this.bannerTimer = setTimeout(() => el.classList.remove('show'), 1600);
    }

    toast(message) {
        const el = $('#toast');
        el.textContent = message;
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 2000);
    }
}
