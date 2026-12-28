/**
 * 画面（タイトル・ゲーム・最後の結果・記録・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 * 届いたイベントのうち新しいもの（振る・ファークル・得点にした）を、描いたあとに動きで見せる
 * 取るサイコロの選択は、画面だけが持つ（「取って振る」「取って止める」のときに、まとめて送る）
 */

import { MIN_PLAYERS, MAX_PLAYERS, scoreSet, togglePick, chaseInfo, lastBank } from './game.js';
import { LEVELS, normalizeLevel } from './cpu-player.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { loadRecords, bestOf } from './records.js';
import { dieSvg, pipsSvg } from './art.js';
import { renderHelpPictures } from './help-pictures.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { currentUser, recordResult, outcomeFromWinners } from './netplay/user-stats.js';
import { getServerUrl, GAME } from './online-config.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const SETTINGS_KEY = 'farkle.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const MIN_CPUS = MIN_PLAYERS - 1;
const MAX_CPUS = MAX_PLAYERS - 1;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3'];
const ROLL_MS = 560;            // サイコロが転がる時間
const RESULT_DELAY_MS = 1000;   // 最後の手から、結果を出すまでの間
const MAX_ANIMATED_EVENTS = 6;  // 1回の更新で、動きを見せる出来事の数の上限（取る・得点・到達・手番で4つ）
const CONFIRM_MS = 4000;        // 「やめて新しく？」が元に戻るまで
const CONFIRM_GUARD_MS = 450;   // 続けざまの2回目の click を無視する間

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const reducedMotion = () => !Motion.enabled(); // 速さが「なし」（動きを減らす設定を含む）
const fmt = (n) => String(n).replace(/\B(?=(\d{3})+$)/g, ',');

function loadSettings(key = SETTINGS_KEY) {
    const fallback = { cpus: 1, level: 'normal' };
    try {
        const saved = loadJson(key, {});
        return {
            cpus: Number.isInteger(saved.cpus) && saved.cpus >= MIN_CPUS && saved.cpus <= MAX_CPUS ? saved.cpus : fallback.cpus,
            level: normalizeLevel(saved.level)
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
        this.picked = [];
        this.lastRecord = null;
        this.resultTimer = null;
        this.rollTimers = [];
        this.hintCommand = null;
        this.bindStatic();
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'ファークル',
            game: 'farkle',
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 850,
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
        this.disarm();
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
        this.disarm();
        if (this.controller !== controller) this.stopGame();
        // オンラインの再戦は同じコントローラーで始まるので、前の結果の窓をここで閉じる
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        this.view = this.controller.getView();
        this.lastSeq = this.view.events.at(-1)?.seq ?? 0; // 始めた時点までの出来事は動かさない
        this.picked = [];
        this.hintCommand = null; // 前の対局のおすすめの印を残さない
        this.rollingUntil = 0;
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.render();
        this.afterRender();
        if (!controller.isOnline) controller.scheduleCpu();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const { cpus, level } = this.settings;
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, ...CPU_NAMES.slice(0, cpus).map(name => ({ name, isCPU: true }))];
        this.startGame({ players, options: {}, level });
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
        this.controller?.stop();
        this.controller = null;
        this.lastRecord = null;
        this.resultTimer?.();
        this.resultTimer = null;
        this.clearRollTimers();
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
        // 1手でも進めた対局があるときは、2回押して新しく始める
        $('#start').addEventListener('click', (event) => this.confirmTwice($('#start'), event, Boolean(peekSavedGame()?.commands.length), 'やめて新しく？', () => this.newGame()));
        $('#online-button').addEventListener('click', () => {
            this.disarm();
            this.online.open();
        });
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
        $('#actions').addEventListener('click', (event) => {
            const act = event.target.closest('[data-end]')?.dataset.end;
            if (act === 'result') $('#result').showModal();
            if (act === 'again') $('#again').click();
        });
        $('#result-home').addEventListener('click', () => (this.controller?.isOnline ? this.online.leave() : this.showTitle()));
        $('#home').addEventListener('click', () => (this.controller?.isOnline ? this.online.confirmLeave() : this.showTitle())); // オンラインは確かめてから部屋を出る
        $('#open-help-title').addEventListener('click', () => {
            this.disarm();
            $('#help').showModal();
        });
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());
        $('#hint').addEventListener('click', () => this.showHint());
        $('#open-records').addEventListener('click', () => {
            this.disarm();
            this.showRecords();
        });

        // ダイアログは外側のタップと「閉じる」で閉じる（結果は、外側では閉じない）
        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.querySelector('.close')?.addEventListener('click', () => dialog.close());
            if (dialog.id === 'result') {
                dialog.addEventListener('cancel', event => event.preventDefault());
                return;
            }
            dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
        });

        // サイコロをタップして、取る・取らないを切り替える（得点にならない目は選べない）
        $('#dice').addEventListener('click', (event) => {
            const die = event.target.closest('[data-die]');
            if (!die || !this.canPick()) return;
            const i = Number(die.dataset.die);
            if (!this.view.scorable[i]) return this.toast('得点にならない目です');
            // 同じ目が3個以上あるときは、まとめて選ぶ。外すのは1個ずつ
            const on = !this.picked.includes(i);
            this.picked = togglePick(this.view.dice, this.picked, i);
            this.hintCommand = null;
            music.play(on ? 'select' : 'cancel');
            this.renderStage();
            this.renderDice();
            this.renderActions();
        });

        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (button && !button.disabled) this.press(button.dataset.act);
        });

        // 長押しでメニューが出ないようにする
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    // needed のときは、2回押して初めて run する。1回目はボタンの文を label に変える
    confirmTwice(button, event, needed, label, run) {
        if (needed && this.armed?.button !== button) {
            this.disarm();
            this.armed = { button, text: button.textContent, guardUntil: performance.now() + CONFIRM_GUARD_MS, timer: setTimeout(() => this.disarm(), CONFIRM_MS) };
            button.textContent = label;
            return;
        }
        if (needed && event.detail > 0 && performance.now() < this.armed.guardUntil) return;
        this.disarm();
        run();
    }

    disarm() {
        const armed = this.armed;
        if (!armed) return;
        clearTimeout(armed.timer);
        armed.button.textContent = armed.text;
        this.armed = null;
    }

    changeSetting(change) {
        const next = { ...this.settings, ...change };
        next.cpus = Math.min(MAX_CPUS, Math.max(MIN_CPUS, next.cpus));
        this.settings = next;
        saveSettings(next);
        this.renderSetup();
    }

    renderSetup() {
        const { cpus, level } = this.settings;
        $('#cpus-value').textContent = `CPU ${cpus}人`;
        $('#cpus-down').disabled = cpus <= MIN_CPUS;
        $('#cpus-up').disabled = cpus >= MAX_CPUS;
        $('#level').innerHTML = Object.entries(LEVELS).map(([key, label]) =>
            `<button data-level="${key}" role="radio" aria-checked="${key === level}" class="${key === level ? 'on' : ''}">${label}</button>`).join('');
        const records = loadRecords();
        $('#best-line').textContent = records.plays === 0 ? '' : `${records.wins}勝 / ${records.plays}回`;
    }

    renderTitleArt() {
        $('#title-art').innerHTML = [1, 5, 1, 6, 4, 1].map((v, i) => `<span class="title-die d${i}">${dieSvg(v)}</span>`).join('');
    }

    // ---- 操作 ----

    // 操作の欄のボタン。転がる間は受けない（「振る」の二度押しで「次へ」まで進み、出た目を見逃さないように）
    press(act) {
        if (!this.myTurn() || this.isRolling()) return;
        if (act === 'roll') this.controller?.send({ type: 'roll' });
        else if (act === 'next') this.controller?.send({ type: 'next' });
        else if (act === 'go' || act === 'bank') this.take(act === 'bank');
    }

    isRolling() {
        return performance.now() < this.rollingUntil;
    }

    lockWhileRolling() {
        this.rollingUntil = performance.now() + ROLL_MS;
    }

    myTurn() {
        const view = this.view;
        return !!view && view.phase !== 'end' && view.turn === view.you;
    }

    canPick() {
        return this.myTurn() && this.view.phase === 'choose';
    }

    // 選んだサイコロの点数（得点にならない目が混じっていれば 0）
    pickedPoints() {
        if (!this.view || this.picked.length === 0) return 0;
        return scoreSet(this.picked.map(i => this.view.dice[i]));
    }

    take(bank) {
        if (!this.canPick() || this.pickedPoints() === 0) return;
        const keep = [...this.picked].sort((a, b) => a - b);
        this.picked = [];
        this.controller?.send({ type: 'take', keep, bank });
    }

    // ---- 更新 ----

    onUpdate() {
        if (!this.controller) return;
        this.view = this.controller.getView();
        // 結果の窓が出る前に戻っても残るように、終局を受け取った時点で記録する
        if (this.view.phase === 'end') this.recordLocalResult(this.view);
        const fresh = this.view.events.filter(e => e.seq > this.lastSeq);
        this.lastSeq = this.view.events.at(-1)?.seq ?? this.lastSeq;
        if (fresh.length > 0) this.picked = [];
        this.hintCommand = null;
        if (fresh.some(e => e.type === 'roll')) this.lockWhileRolling();
        this.playSound(fresh);
        this.render();
        this.animate(fresh);
        this.afterRender();
    }

    // 新しい出来事から効果音を1つ鳴らす。自分の手はその音、ほかの人が得点にしたら notify、自分の番になったら turn、終わりは勝ち負け
    playSound(fresh) {
        const view = this.view;
        if (fresh.length === 0) return;
        const end = fresh.find(e => e.type === 'end');
        if (end) return music.play(end.winners.includes(view.you) ? 'win' : 'lose');
        const mine = (type) => fresh.find(e => e.type === type && e.seat === view.you);
        if (mine('farkle')) return music.play('pay');
        if (mine('bank')) return music.play('gain');
        if (mine('hot')) return music.play('gain');
        if (mine('roll')) return music.play('dice');
        if (mine('take')) return music.play('select');
        const turn = fresh.find(e => e.type === 'turn');
        if (turn?.seat === view.you) return music.play('turn');
        if (fresh.some(e => e.type === 'bank' || e.type === 'farkle')) music.play('notify');
    }

    // ---- ヒント ----

    showHint() {
        const command = this.controller?.hint();
        if (!command) return this.toast('いまはあなたの番ではありません');
        this.hintCommand = command;
        // 取るサイコロを選んだ状態にする（下のボタンで決められる）
        if (command.type === 'take') this.picked = [...command.keep];
        this.render();
        this.toast(command.type === 'take'
            ? `おすすめ：印の目を取って、${command.bank ? '止める' : '続ける'}`
            : command.type === 'roll' ? 'おすすめ：振る' : 'おすすめ：次へ');
    }

    markHint() {
        const c = this.hintCommand;
        if (!c) return;
        const selectors = c.type === 'take'
            ? [c.bank ? '[data-act="bank"]' : '[data-act="go"]', ...c.keep.map(i => `[data-die="${i}"]`)]
            : [c.type === 'roll' ? '[data-act="roll"]' : '[data-act="next"]'];
        selectors.forEach(s => document.querySelectorAll(s).forEach(el => el.classList.add('recommended')));
    }

    animate(events) {
        // 一度にたくさん届いたとき（裏のタブから戻ったときなど）は、動かさずに今の状態だけを見せる
        if (events.length > MAX_ANIMATED_EVENTS) return;
        const view = this.view;
        events.forEach(event => {
            const who = event.seat === view.you ? '' : `${view.players[event.seat]?.name}：`;
            if (event.type === 'roll') this.rollDice();
            else if (event.type === 'farkle') this.banner(`${who}ファークル！`, 'bad');
            else if (event.type === 'hot') this.banner(`${who}ホットダイス！`);
            else if (event.type === 'bank') {
                this.flashScore(event.seat);
                this.banner(`${who}+${fmt(event.points)}点`);
            } else if (event.type === 'final') {
                this.banner(`${view.players[event.seat].name}が${fmt(view.target)}点に届いた！最後の一巡`);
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

    flashScore(seat) {
        const cell = document.querySelector(`[data-score="${seat}"]`);
        if (!cell || reducedMotion()) return;
        cell.animate([
            { backgroundColor: 'rgba(255, 196, 92, .75)', transform: 'scale(1.25)' },
            { backgroundColor: 'rgba(255, 196, 92, 0)', transform: 'scale(1)' }
        ], { duration: Motion.ms(900), easing: 'ease-out' });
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

    // ---- 描く ----

    render() {
        if (!this.view) return;
        $('#hint').hidden = Boolean(this.controller?.isOnline); // ヒントはローカル対戦だけ
        this.renderTop();
        this.renderBoard();
        this.renderStage();
        this.renderDice();
        this.renderActions();
        this.markHint();
    }

    renderTop() {
        const view = this.view;
        $('#round-info').innerHTML = view.phase === 'end' ? '<b>終了</b>'
            : view.finalSeat !== null ? '<b>最後の一巡</b>'
                : `<b>${view.round}</b><small>巡目</small>`;
    }

    renderBoard() {
        const view = this.view;
        $('#board').style.setProperty('--players', view.players.length);
        $('#board').innerHTML = view.players.map(p => {
            const cls = [
                view.turn === p.id ? 'cur' : '',
                p.id === view.you ? 'mine' : '',
                view.winners.includes(p.id) ? 'win' : '',
                view.finalSeat === p.id ? 'reached' : ''
            ].join(' ');
            const pct = Math.min(100, Math.round(p.score / view.target * 100));
            return `<div class="prow ${cls}">
                <span class="p-name">${escapeHtml(p.name)}${view.finalSeat === p.id ? '<i class="p-flag">到達</i>' : ''}</span>
                <span class="p-bar" aria-hidden="true"><i style="width:${pct}%"></i></span>
                <b class="p-score" data-score="${p.id}">${fmt(p.score)}</b></div>`;
        }).join('');
    }

    renderStage() {
        const view = this.view;
        const over = view.phase === 'end';
        const mine = this.myTurn();
        const name = over ? '' : view.players[view.turn].name;
        $('#turn-label').textContent = over ? 'ゲーム終了' : mine ? 'あなたのターンの点' : `${name}のターンの点`;
        const preview = this.canPick() ? this.pickedPoints() : 0;
        $('#turn-points').innerHTML = `${fmt(view.turnPoints)}${preview > 0 ? `<small class="plus">+${fmt(preview)}</small>` : ''}`;
        $('#turn-points').classList.toggle('lost', view.phase === 'farkle');
        const dice = (values) => values.map(v => `<span class="held-die">${dieSvg(v)}</span>`).join('');
        // ほかの人が止めた番の取った目と点は、次の人が振るまで残す
        const last = view.held.length === 0 ? lastBank(view.events) : null;
        $('#held').innerHTML = last && last.seat !== view.you
            ? `<span class="held-last">${escapeHtml(view.players[last.seat].name)}：</span>${dice(last.picked)}<b class="held-last-points">+${fmt(last.points)}点</b>`
            : view.held.length === 0 ? '<span class="held-none">取ったサイコロ：なし</span>' : dice(view.held);
        $('#status').textContent = this.statusText();
        const chase = mine && view.phase !== 'farkle' ? chaseInfo(view, preview) : null;   // 消えた点は数えない
        $('#chase').hidden = !chase;
        $('#chase').textContent = !chase ? ''
            : chase.tie > 0 ? `逆転まであと ${fmt(chase.lead)}点（${fmt(chase.tie)}点で同点）`
                : chase.lead > 0 ? `首位と同点（あと ${fmt(chase.lead)}点で逆転）`
                    : '首位を超えています';
    }

    statusText() {
        const view = this.view;
        if (view.phase === 'end') return '';
        const mine = this.myTurn();
        const name = view.players[view.turn].name;
        if (view.phase === 'farkle') return mine ? `ファークル！ ${fmt(view.turnPoints)}点が消えました` : `${name}がファークル！`;
        if (!mine) return view.phase === 'choose' ? `${name}が目を選んでいます` : `${name}が振ります`;
        if (view.phase === 'roll') {
            if (view.held.length === 0 && view.turnPoints > 0) return '6個とも得点！6個を振り直せます';
            return view.turnPoints === 0 ? `${view.dice.length}個のサイコロを振りましょう` : `残り${view.dice.length}個を振ります`;
        }
        if (this.picked.length === 0) return '得点になる目をタップして選びます';
        return this.pickedPoints() > 0 ? `選んだ目：${fmt(this.pickedPoints())}点` : '得点にならない目が混じっています';
    }

    renderDice() {
        const view = this.view;
        const pick = this.canPick();
        $('#dice').classList.toggle('pickable', pick);
        $('#dice').innerHTML = view.dice.map((value, i) => {
            const picked = pick && this.picked.includes(i);
            const dim = view.phase !== 'roll' && value !== 0 && !view.scorable[i];
            const label = value === 0 ? 'まだ振っていません' : `${value}${picked ? '（取る）' : dim ? '（得点にならない）' : ''}`;
            return `<button class="die ${picked ? 'held' : ''} ${dim ? 'dim' : ''}" data-die="${i}" ${pick ? '' : 'tabindex="-1"'}
                aria-label="${label}" aria-pressed="${picked}">
                ${dieSvg(value)}<span class="keep-tag">取る</span></button>`;
        }).join('');
    }

    // 終局して結果の窓を閉じたあと（盤を見る）は、操作の欄に「結果」と「もう一度」を出す。出したら true
    renderEndActions() {
        const view = this.view;
        if (!view || view.phase !== 'end') {
            this.lookedAt = null;
            return false;
        }
        if (!this.lookedAt || this.lookedAt !== this.controller) return false;
        const again = view.you === null ? '' : '<button type="button" class="btn primary small" data-end="again">もう一度</button>';
        $('#actions').innerHTML = `<span class="end-actions"><button type="button" class="btn secondary small" data-end="result">結果</button>${again}</span>`;
        return true;
    }

    renderActions() {
        if (this.renderEndActions()) return;
        const view = this.view;
        let html = '';
        if (this.myTurn()) {
            if (view.phase === 'roll') {
                html = `<button class="btn primary roll" data-act="roll"><span>サイコロを振る</span><small>${view.dice.length}個</small></button>`;
            } else if (view.phase === 'farkle') {
                html = '<button class="btn secondary roll" data-act="next"><span>次へ</span></button>';
            } else {
                const points = this.pickedPoints();
                const ok = points > 0;
                const left = this.picked.length === view.dice.length ? 6 : view.dice.length - this.picked.length;
                const sub = this.picked.length === 0 ? '' : this.picked.length === view.dice.length ? '<small>6個振り直し</small>' : `<small>残り${left}個</small>`;
                // 最後の一巡で首位に届かないまま止めると、その場で負けが決まる
                const chase = ok ? chaseInfo(view, points) : null;
                const bankSub = !ok ? '' : chase?.tie > 0 ? `<small>+${fmt(view.turnPoints + points)}では負け</small>` : `<small>+${fmt(view.turnPoints + points)}</small>`;
                html = `<button class="btn secondary" data-act="go" ${ok ? '' : 'disabled'}><span>取って振る</span>${ok ? sub : ''}</button>
                    <button class="btn primary" data-act="bank" ${ok ? '' : 'disabled'}><span>取って止める</span>${bankSub}</button>`;
            }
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
        if (this.lookedAt && this.lookedAt === this.controller) return; // 盤を見ている間は、出し直さない
        const view = this.view;
        if (!view || view.phase !== 'end' || $('#result').open) return;
        this.recordLocalResult(view);
        const youWon = view.winners.includes(view.you);
        $('#result-title').textContent = youWon ? (view.winners.length > 1 ? (view.winners.length === view.players.length ? '引き分け' : '同点で勝ち') : 'あなたの勝ち')
            : `${view.winners.map(id => view.players[id].name).join('と')}の勝ち`;
        const records = this.lastRecord?.records;
        $('#result-record').innerHTML = !records ? ''
            : this.lastRecord.best ? '<b class="new-best">自己ベスト更新</b>' : `通算 ${records.plays}回・${records.wins}勝`;
        const ranked = [...view.results].sort((a, b) => b.total - a.total);
        $('#result-list').innerHTML = ranked.map(r => `<li class="${view.winners.includes(r.seat) ? 'winner' : ''} ${r.seat === view.you ? 'mine' : ''}">
            <span class="r-name">${escapeHtml(view.players[r.seat].name)}</span>
            <b class="r-score">${fmt(r.total)}</b></li>`).join('');
        $('#result').showModal();
    }

    showRecords() {
        const records = loadRecords();
        const best = bestOf(records);
        $('#records-summary').textContent = records.plays === 0
            ? 'まだ記録はありません'
            : `${records.plays}回遊んで${records.wins}勝・平均 ${fmt(Math.round(records.sum / records.plays))}点・最高 ${fmt(best)}点`;
        $('#records-list').innerHTML = records.top.map((r, i) => {
            const mode = `CPU ${r.opponents}人・${LEVELS[normalizeLevel(r.level)]}${r.won ? '・勝ち' : ''}`;
            return `<li><span class="rank">${i + 1}</span><b>${fmt(r.score)}</b><span class="muted">${escapeHtml(r.date ?? '')}</span><span class="muted mode">${mode}</span></li>`;
        }).join('');
        $('#records').showModal();
    }

    banner(text, kind = '') {
        const el = $('#banner');
        el.textContent = text;
        el.classList.remove('show');
        el.classList.toggle('bad', kind === 'bad');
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
