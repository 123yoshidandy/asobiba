/**
 * 画面（タイトル・ゲーム・最後の結果・記録・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 * 届いたイベントのうち新しいもの（振る・記入）を、描いたあとに動きで見せる
 * 残すサイコロと選んだ欄は、画面だけが持つ（振る・記入するときに、まとめて送る）
 */

import { UPPER, LOWER, MAXI_LOWER, ROLLS, nameOf, bonusAtOf, upperBonusOf, faceOf, sheetsOf, nextInOrder, MIN_PLAYERS, MAX_PLAYERS } from './game.js';
import { LEVELS, normalizeLevel } from './cpu-player.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { loadRecords, bestOf } from './records.js';
import { blockedReason, hintReason, columnView } from './reasons.js';
import { dieSvg, miniDie, pipsSvg } from './art.js';
import { renderHelpPictures } from './help-pictures.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { currentUser, recordResult, outcomeFromWinners } from './netplay/user-stats.js';
import { getServerUrl, GAME } from './online-config.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const SETTINGS_KEY = 'yahtzee.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const MAX_CPUS = 3;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3'];
const ROLL_MS = 560;            // サイコロが転がる時間
const MIN_LOCK_MS = 250;        // 転がりを見せないときも、振った直後の押しは捨てる（二度押しで振り直さないように）
const SEND_WAIT_MS = 4000;      // オンラインで振ったあと、返事を待つ間（これを過ぎたら、もう一度押せる）
const RESULT_DELAY_MS = 1000;   // 最後の記入から、結果を出すまでの間
const MAX_ANIMATED_EVENTS = 4;  // 1回の更新で、動きを見せる出来事の数の上限（記入＋手番で2つ）
const noKeep = (view) => (view?.dice ?? [0, 0, 0, 0, 0]).map(() => false); // サイコロの数（5か6）に合わせた「何も残さない」

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const reducedMotion = () => !Motion.enabled(); // 速さが「なし」（動きを減らす設定を含む）

function loadSettings(key = SETTINGS_KEY) {
    const fallback = { cpus: 0, level: 'normal', triple: false };
    try {
        const saved = loadJson(key, {});
        return {
            cpus: Number.isInteger(saved.cpus) && saved.cpus >= 0 && saved.cpus <= MAX_CPUS ? saved.cpus : fallback.cpus,
            level: normalizeLevel(saved.level),
            triple: saved.triple === true,
            inOrder: saved.inOrder === true,
            handoff: saved.handoff === true,
            maxi: saved.maxi === true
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
        this.held = noKeep(null);
        this.selected = null;
        this.column = 0;           // 選んでいる欄の列（3列のとき）
        this.viewSeat = null;      // 3列で得点表を見ている席（null は手番の人）
        this.lastRecord = null;
        this.resultTimer = null;
        this.rollTimers = [];
        this.lockedUntil = 0;
        this.pending = null;       // 返事を待っている「振る」{ seq, until }
        this.resultShown = false;
        this.bindStatic();
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'ヤッツィー',
            game: 'yahtzee',
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 850,
            minPlayers: Math.max(2, MIN_PLAYERS),
            maxPlayers: MAX_PLAYERS,
            settings: [cpuLevelSetting(), { key: 'maxi', label: 'サイコロ', options: [{ value: false, label: '5個' }, { value: true, label: '6個（マキシ・1列）' }] }, { key: 'triple', label: '得点表', options: [{ value: false, label: '1列' }, { value: true, label: '3列（1・2・3倍）' }] }, { key: 'inOrder', label: '順番', options: [{ value: false, label: '自由' }, { value: true, label: '上から順' }] }, { key: 'handoff', label: 'もらい目', options: [{ value: false, label: 'なし' }, { value: true, label: 'あり' }] }],
            onStart: (controller) => this.begin(controller),
            onUpdate: () => this.render(),
            onError: (message) => {
                this.pending = null;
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
        this.lockedUntil = 0;
        this.pending = null;
        this.resultShown = false;
        this.lastSeq = this.view.events.at(-1)?.seq ?? 0; // 始めた時点までの出来事は動かさない
        this.resetTurn();
        // 続きからのときは、最後に振ったときの残し方を引き継ぐ
        if (this.myTurn() && this.view.rolled && this.view.rollsLeft > 0) this.held = [...this.view.kept];
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.render();
        this.afterRender();
        if (!controller.isOnline) controller.scheduleCpu();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const { cpus, level, triple, inOrder, handoff, maxi } = this.settings;
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, ...CPU_NAMES.slice(0, cpus).map(name => ({ name, isCPU: true }))];
        this.startGame({ players, options: { triple: triple && !maxi, inOrder, handoff, maxi }, level });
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

    resetTurn() {
        this.held = noKeep(this.view);
        this.selected = null;
        this.column = 0;
        this.viewSeat = null;
    }

    // 3列で得点表を見せる席：選んでいなければ手番の人（終わったら自分）
    shownSeat() {
        const view = this.view;
        return this.viewSeat ?? view.turn ?? view.you ?? 0;
    }

    // ---- 固定の部品 ----

    bindStatic() {
        $('#cpus-down').addEventListener('click', () => this.changeSetting({ cpus: this.settings.cpus - 1 }));
        $('#cpus-up').addEventListener('click', () => this.changeSetting({ cpus: this.settings.cpus + 1 }));
        $('#level').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-level]');
            if (button) this.changeSetting({ level: button.dataset.level });
        });
        $('#order').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-order]');
            if (button) this.changeSetting({ inOrder: button.dataset.order === '1' });
        });
        $('#handoff').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-handoff]');
            if (button) this.changeSetting({ handoff: button.dataset.handoff === '1' });
        });
        $('#columns').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-table]');
            if (button) this.changeSetting({ triple: button.dataset.table === '3', maxi: button.dataset.table === 'maxi' });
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
        $('#again').addEventListener('click', () => this.again());
        $('#result-board').addEventListener('click', () => $('#result').close());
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

        // サイコロをタップして、残す・残さないを切り替える
        $('#dice').addEventListener('click', (event) => {
            const die = event.target.closest('[data-die]');
            if (!die || !this.canHold()) return;
            const i = Number(die.dataset.die);
            this.held[i] = !this.held[i];
            music.play(this.held[i] ? 'select' : 'cancel');
            this.renderDice();
            this.renderActions();
        });

        // 欄をタップして選ぶ。選んである欄をもう一度タップしたら記入する
        $('#sheet').addEventListener('click', (event) => {
            const tab = event.target.closest('[data-seat]');
            if (tab) {
                this.viewSeat = Number(tab.dataset.seat);
                music.play('select');
                this.renderSheet();
                this.markHint();
                return;
            }
            const row = event.target.closest('[data-cat]');
            if (!row || !this.myTurn()) return;
            const category = row.dataset.cat;
            let column = 0;
            if (this.view.columns > 1) {
                const cell = event.target.closest('[data-col]');
                if (!cell || this.shownSeat() !== this.view.you) return;
                column = Number(cell.dataset.col);
            }
            const view = columnView(this.view, column);
            if (!view.options[category]) {
                if (!this.locked()) this.toast(blockedReason(view, category));
                return;
            }
            if (this.selected === category && this.column === column) {
                this.scoreSelected();
                return;
            }
            this.selected = category;
            this.column = column;
            music.play('select');
            this.renderSheet();
            this.renderActions();
        });

        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (!button || button.disabled) return;
            // 終わったあと
            if (button.dataset.act === 'again') return this.again();
            if (button.dataset.act === 'result') {
                this.resultTimer?.();
                this.resultTimer = null;
                return this.showResult();
            }
            if (!this.myTurn()) return;
            if (button.dataset.act === 'roll') this.roll();
            else if (button.dataset.act === 'take') this.take();
            else if (button.dataset.act === 'score') this.scoreSelected();
        });

        // 長押しでメニューが出ないようにする
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    again() {
        if (!this.controller?.isOnline) return this.playAgain();
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.online.rematch(); // ロビーを出し、ホストの「もう一度」で再戦する
    }

    changeSetting(change) {
        const next = { ...this.settings, ...change };
        next.cpus = Math.min(MAX_CPUS, Math.max(0, next.cpus));
        this.settings = next;
        saveSettings(next);
        this.renderSetup();
    }

    renderSetup() {
        const { cpus, level, triple, inOrder, handoff, maxi } = this.settings;
        // ひとりで遊ぶときは、前の人がいないので使えない
        $('#handoff').innerHTML = [[false, 'なし'], [true, 'あり']].map(([value, label]) => {
            const on = value === (handoff && cpus > 0);
            return `<button data-handoff="${value ? 1 : 0}" role="radio" aria-checked="${on}" class="${on ? 'on' : ''}" ${cpus === 0 ? 'disabled' : ''}>${label}</button>`;
        }).join('');
        $('#order').innerHTML = [[false, '自由'], [true, '上から順']].map(([value, label]) =>
            `<button data-order="${value ? 1 : 0}" role="radio" aria-checked="${value === inOrder}" class="${value === inOrder ? 'on' : ''}">${label}</button>`).join('');
        const table = maxi ? 'maxi' : triple ? '3' : '1';
        $('#columns').innerHTML = [['1', '1列'], ['3', '3列'], ['maxi', 'マキシ']].map(([value, label]) =>
            `<button data-table="${value}" role="radio" aria-checked="${value === table}" class="${value === table ? 'on' : ''}">${label}</button>`).join('');
        $('#cpus-value').textContent = cpus === 0 ? 'ひとりで' : `CPU ${cpus}人`;
        $('#cpus-down').disabled = cpus <= 0;
        $('#cpus-up').disabled = cpus >= MAX_CPUS;
        $('#level-row').classList.toggle('off', cpus === 0);
        $('#level').innerHTML = Object.entries(LEVELS).map(([key, label]) =>
            `<button data-level="${key}" role="radio" aria-checked="${key === level}" class="${key === level ? 'on' : ''}" ${cpus === 0 ? 'disabled' : ''}>${label}</button>`).join('');
        const best = bestOf(loadRecords(triple && !maxi, inOrder, handoff && cpus > 0, maxi));
        $('#best-line').textContent = best === null ? '' : `ハイスコア ${best}`;
    }

    renderTitleArt() {
        $('#title-art').innerHTML = [6, 6, 6, 6, 6].map((v, i) => `<span class="title-die d${i}">${dieSvg(v)}</span>`).join('');
    }

    // ---- 操作 ----

    myTurn() {
        const view = this.view;
        return !!view && view.phase === 'play' && view.turn === view.you;
    }

    canHold() {
        return this.myTurn() && this.view.rolled && this.view.rollsLeft > 0;
    }

    // 転がっている間（と、オンラインで振った返事を待つ間）は、振る・記入の押しを捨てる
    locked() {
        const now = Date.now();
        return now < this.lockedUntil || (!!this.pending && this.pending.seq === this.lastSeq && now < this.pending.until);
    }

    lock() {
        this.lockedUntil = Date.now() + Math.max(Motion.ms(ROLL_MS), MIN_LOCK_MS);
    }

    roll() {
        if (!this.myTurn() || this.view.rollsLeft <= 0 || this.locked()) return;
        const keep = this.view.rolled ? [...this.held] : noKeep(this.view);
        this.selected = null;
        this.lock();
        this.pending = this.controller?.isOnline ? { seq: this.lastSeq, until: Date.now() + SEND_WAIT_MS } : null;
        this.controller?.send({ type: 'roll', keep });
    }

    take() {
        if (!this.myTurn() || !this.view.take || this.locked()) return;
        this.selected = null;
        this.lock();
        this.pending = this.controller?.isOnline ? { seq: this.lastSeq, until: Date.now() + SEND_WAIT_MS } : null;
        this.controller?.send({ type: 'take' });
    }

    scoreSelected() {
        if (!this.myTurn() || !this.selected || !columnView(this.view, this.column).options[this.selected] || this.locked()) return;
        this.controller?.send({ type: 'score', category: this.selected, ...(this.view.columns > 1 && { column: this.column }) });
    }

    // ---- 更新 ----

    onUpdate() {
        if (!this.controller) return;
        const before = this.view;
        this.view = this.controller.getView();
        const fresh = this.view.events.filter(e => e.seq > this.lastSeq);
        this.lastSeq = this.view.events.at(-1)?.seq ?? this.lastSeq;
        if (fresh.some(e => e.type === 'turn' || e.type === 'score')) this.resetTurn();
        this.hintCommand = null;
        this.playSound(fresh);
        this.render();
        this.animate(fresh, before);
        this.afterRender();
    }

    // 新しい出来事から効果音を1つ鳴らす。自分の手はその音、ほかの人が書いたら notify、自分の番になったら turn、終わりは勝ち負け
    playSound(fresh) {
        const view = this.view;
        if (fresh.length === 0) return;
        const end = fresh.find(e => e.type === 'end');
        if (end) return music.play(end.winners.includes(view.you) ? 'win' : 'lose');
        const score = fresh.find(e => e.type === 'score');
        if (score?.seat === view.you) return music.play(score.points > 0 ? 'gain' : 'pay');
        if (fresh.some(e => (e.type === 'roll' || e.type === 'take') && e.seat === view.you)) return music.play('dice');
        const turn = fresh.find(e => e.type === 'turn');
        if (turn?.seat === view.you) return music.play('turn');
        if (score) music.play('notify');
    }

    // ---- ヒント ----

    showHint() {
        const command = this.controller?.hint();
        if (!command) return this.toast('いまはあなたの番ではありません');
        this.hintCommand = command;
        // 残すサイコロ・書く欄を選んだ状態にする（下のボタンで決められる）
        if (command.type === 'roll' && this.view.rolled) this.held = [...command.keep];
        if (command.type === 'score') {
            this.selected = command.category;
            this.column = command.column ?? 0;
            this.viewSeat = null;
        }
        this.render();
        const maxi = Boolean(this.view.maxi);
        if (command.type === 'take') return this.toast(`おすすめ：前の出目（${this.view.take.join('・')}）をもらう`);
        const kept = command.keep?.filter(Boolean).length ?? 0;
        const where = this.view.columns > 1 && command.type === 'score' ? `${this.column + 1}倍の` : '';
        const text = command.type === 'score'
            ? `おすすめ：${where}「${nameOf(command.category, maxi)}」に書く`
            : this.view.rolled ? `おすすめ：印の${kept}個を残して振る` : 'おすすめ：振る';
        // 残す理由は、どれかの列で空いている欄を見る
        const sheets = sheetsOf(this.view.players[this.view.you]);
        const isOpen = (c) => sheets.some(s => (this.view.inOrder ? nextInOrder(s) === c : s[c] === null));
        const scores = command.type === 'score'
            ? sheets[command.column ?? 0]
            : Object.fromEntries(Object.keys(sheets[0]).map(c => [c, isOpen(c) ? null : sheets[0][c] ?? 0]));
        const reason = hintReason(scores, this.view.dice, command, this.view.inOrder, command.type === 'score' ? [scores] : sheets);
        this.toast(reason ? `${text}（${reason}）` : text, reason ? 3000 : undefined);
    }

    markHint() {
        const c = this.hintCommand;
        if (!c) return;
        const selectors = c.type === 'take' ? ['[data-act="take"]'] : c.type === 'score'
            ? [this.view.columns > 1 ? `[data-cat="${c.category}"] [data-col="${c.column}"]` : `[data-cat="${c.category}"]`, '[data-act="score"]']
            : ['[data-act="roll"]', ...(this.view.rolled ? c.keep.map((k, i) => (k ? `[data-die="${i}"]` : null)).filter(Boolean) : [])];
        selectors.forEach(s => document.querySelectorAll(s).forEach(el => el.classList.add('recommended')));
    }

    animate(events, before) {
        // 一度にたくさん届いたとき（裏のタブから戻ったときなど）は、動かさずに今の状態だけを見せる
        if (events.length > MAX_ANIMATED_EVENTS) return;
        events.forEach(event => {
            if (event.type === 'take') {
                if (event.seat === this.view.you) this.lock();
                else this.banner(`${this.view.players[event.seat].name}：前の出目をもらう`);
            } else if (event.type === 'roll') {
                if (event.seat === this.view.you) this.lock();
                this.rollDice(event.keep);
            } else if (event.type === 'score') {
                this.flashCell(event.seat, event.category, event.column);
                const maxi = Boolean(this.view.maxi);
                const prevTotals = before?.players[event.seat]?.totals;
                const nowTotals = this.view.players[event.seat].totals;
                const who = event.seat === this.view.you ? '' : `${this.view.players[event.seat].name}：`;
                if (event.bonus > 0) this.banner(`${who}ヤッツィーボーナス +${event.bonus}`);
                else if (event.category === 'yahtzee' && event.points >= 50) this.banner(`${who}${nameOf('yahtzee', maxi)}！`);
                else if (prevTotals && nowTotals.upperBonus > prevTotals.upperBonus) this.banner(`${who}上段ボーナス +${upperBonusOf(maxi)}`);
                // ほかの人が何を書いたかは、いつも帯に出す
                else if (who) this.banner(`${who}${nameOf(event.category, maxi)}${this.view.columns > 1 ? `（${event.column + 1}倍）` : ''} ${event.points}`);
            }
        });
    }

    // 振ったサイコロを転がす。目を何度か入れ替えてから、本当の目で止める
    rollDice(keep) {
        this.clearRollTimers();
        if (reducedMotion()) return;
        const sheet = $('#sheet');
        sheet.classList.add('rolling');
        this.rollTimers.push(setTimeout(() => sheet.classList.remove('rolling'), Motion.ms(ROLL_MS)));
        document.querySelectorAll('#dice [data-die]').forEach((el, i) => {
            if (keep[i]) return;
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
        $('#sheet')?.classList.remove('rolling');
    }

    flashCell(seat, category, column) {
        const key = column === undefined ? `${seat}-${category}` : `${seat}-${category}-${column}`;
        const cell = document.querySelector(`[data-cell="${key}"]`);
        if (!cell || reducedMotion()) return;
        cell.animate([
            { backgroundColor: 'rgba(255, 196, 92, .75)', transform: 'scale(1.18)' },
            { backgroundColor: 'rgba(255, 196, 92, 0)', transform: 'scale(1)' }
        ], { duration: Motion.ms(900), easing: 'ease-out' });
    }

    // 描いたあと：終わったら結果を出す
    afterRender() {
        if (this.view.phase !== 'end') {
            this.resultShown = false;
        } else if (!this.resultShown) {
            this.resultShown = true; // 窓は1回だけ出す（閉じて得点表を見ているときに、また開かない）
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
        this.renderSheet();
        this.renderDice();
        this.renderActions();
        this.markHint();
    }

    renderTop() {
        const view = this.view;
        const round = Math.min(view.round, view.rounds);
        $('#round-info').innerHTML = view.phase === 'end'
            ? '<b>終了</b>'
            : `<b>${round}</b><small>/ ${view.rounds}回目${view.inOrder ? '・上から順' : ''}</small>`;
    }

    renderSheet() {
        const view = this.view;
        $('#sheet').classList.toggle('triple', view.columns > 1);
        $('#sheet').classList.toggle('maxi', Boolean(view.maxi)); // 欄が20あるので、字と行を詰める
        if (view.columns > 1) return this.renderTripleSheet();
        const multi = view.players.length > 1;
        const sheet = $('#sheet');
        sheet.style.setProperty('--players', view.players.length);
        sheet.classList.toggle('multi', multi);
        const head = multi
            ? `<div class="srow head"><span class="label"></span>${view.players.map(p =>
                `<span class="cell name ${view.turn === p.id ? 'cur' : ''} ${p.id === view.you ? 'mine' : ''}">${escapeHtml(p.name)}</span>`).join('')}</div>`
            : '';
        const next = view.inOrder && view.turn !== null ? nextInOrder(view.players[view.turn].scores) : null;
        const maxi = Boolean(view.maxi);
        const bonusAt = bonusAtOf(maxi);
        const bonus = upperBonusOf(maxi);
        const catRow = (category) => {
            const legal = this.myTurn() && !!view.options[category];
            const label = UPPER.includes(category)
                ? `${miniDie(faceOf(category))}<span>${nameOf(category)}</span>`
                : `<span>${nameOf(category, maxi)}</span>`;
            return `<div class="srow cat ${legal ? 'legal' : ''} ${category === next ? 'next' : ''} ${this.selected === category ? 'selected' : ''}" data-cat="${category}" ${legal ? 'role="button"' : ''}>
                <span class="label">${label}</span>${view.players.map(p => this.cellHtml(p, category)).join('')}</div>`;
        };
        const bonusRow = `<div class="srow sum bonus"><span class="label"><span>ボーナス</span><small>${bonusAt}点で+${bonus}</small></span>${view.players.map(p => {
            const upperDone = UPPER.every(c => p.scores[c] !== null);
            const text = p.totals.upperBonus > 0 ? `<b class="got">+${bonus}</b>`
                : upperDone ? '<span class="muted">0</span>'
                    : `<span class="progress">${p.totals.upper}<small>/${bonusAt}</small></span>`;
            return `<span class="cell ${view.turn === p.id ? 'cur' : ''}">${text}</span>`;
        }).join('')}</div>`;
        const totalRow = `<div class="srow sum total"><span class="label"><span>合計</span></span>${view.players.map(p =>
            `<span class="cell ${view.turn === p.id ? 'cur' : ''} ${view.winners.includes(p.id) ? 'win' : ''}"><b>${p.totals.total}</b></span>`).join('')}</div>`;
        sheet.innerHTML = head + UPPER.map(catRow).join('') + bonusRow + (maxi ? MAXI_LOWER : LOWER).map(catRow).join('') + totalRow;
    }

    // 3列：1人分の3つの列を見せる。2人以上なら、上の名前（合計つき）で見る人を切り替える
    renderTripleSheet() {
        const view = this.view;
        const sheet = $('#sheet');
        const player = view.players[this.shownSeat()];
        const columns = Array.from({ length: view.columns }, (_, i) => i);
        sheet.style.setProperty('--players', view.columns);
        sheet.classList.add('multi');
        const tabs = view.players.length > 1
            ? `<div class="sheet-tabs">${view.players.map(p =>
                `<button type="button" class="sheet-tab ${p.id === player.id ? 'on' : ''} ${view.turn === p.id ? 'cur' : ''} ${view.winners.includes(p.id) ? 'win' : ''}" data-seat="${p.id}" aria-pressed="${p.id === player.id}">
                    <span>${escapeHtml(p.name)}</span><b>${p.totals.total}</b></button>`).join('')}</div>`
            : '';
        const head = `<div class="srow head"><span class="label"></span>${columns.map(i => `<span class="cell name">${i + 1}倍</span>`).join('')}</div>`;
        const catRow = (category) => {
            const mine = this.myTurn() && player.id === view.you;
            const legal = mine && view.columnOptions.some(o => o[category]);
            const label = UPPER.includes(category)
                ? `${miniDie(faceOf(category))}<span>${nameOf(category)}</span>`
                : `<span>${nameOf(category)}</span>`;
            const cells = columns.map(i => {
                const selected = mine && this.selected === category && this.column === i;
                return this.cellHtml(player, category, i).replace('class="cell', `data-col="${i}" class="cell${selected ? ' selected' : ''}`);
            }).join('');
            return `<div class="srow cat ${legal ? 'legal' : ''}" data-cat="${category}"><span class="label">${label}</span>${cells}</div>`;
        };
        const bonusRow = `<div class="srow sum bonus"><span class="label"><span>ボーナス</span></span>${columns.map(i => {
            const t = player.totals.columns[i];
            const done = UPPER.every(c => player.sheets[i][c] !== null);
            const text = t.upperBonus > 0 ? `<b class="got">+${upperBonusOf(false)}</b>`
                : done ? '<span class="muted">0</span>'
                    : `<span class="progress">${t.upper}<small>/${bonusAtOf(false)}</small></span>`;
            return `<span class="cell">${text}</span>`;
        }).join('')}</div>`;
        // 列の点は倍にした値。左には全部の合計（ヤッツィーボーナスを含む）
        const totalRow = `<div class="srow sum total"><span class="label"><span>合計 ${player.totals.total}</span></span>${player.totals.columns.map(t =>
            `<span class="cell"><b>${t.total}</b></span>`).join('')}</div>`;
        sheet.innerHTML = tabs + head + UPPER.map(catRow).join('') + bonusRow + LOWER.map(catRow).join('') + totalRow;
    }

    cellHtml(player, category, column) {
        const view = this.view;
        const cur = view.turn === player.id ? 'cur' : '';
        const sheet = sheetsOf(player)[column ?? 0];
        const value = sheet[category];
        const attrs = column === undefined ? `data-cell="${player.id}-${category}"` : `data-cell="${player.id}-${category}-${column}"`;
        if (value !== null) {
            const extra = column === undefined && category === 'yahtzee' && player.yahtzeeBonus > 0 ? `<sup>+${player.yahtzeeBonus * 100}</sup>` : '';
            return `<span class="cell filled ${cur} ${value === 0 ? 'zero' : ''}" ${attrs}>${value}${extra}</span>`;
        }
        const option = player.id === view.you && view.turn === view.you ? columnView(view, column ?? 0).options[category] : null;
        if (option) {
            const bonus = option.bonus > 0 ? `<sup>+${option.bonus}</sup>` : '';
            return `<span class="cell ${cur}" ${attrs}><span class="preview ${option.points === 0 ? 'zero' : ''}">${option.points}${bonus}</span></span>`;
        }
        // 3列の上から順は、列ごとの次の欄に印を付ける
        const next = column !== undefined && view.inOrder && view.turn === player.id && nextInOrder(sheet) === category;
        return `<span class="cell ${cur}${next ? ' next' : ''}" ${attrs}></span>`;
    }

    renderDice() {
        const view = this.view;
        const mine = this.myTurn();
        const held = mine ? this.held : view.kept;
        const holdable = this.canHold();
        $('#dice').classList.toggle('holdable', holdable);
        $('#dice').classList.toggle('six', view.dice.length > 5);
        $('#dice').innerHTML = view.dice.map((value, i) => {
            const isHeld = view.rolled && held[i];
            return `<button class="die ${isHeld ? 'held' : ''}" data-die="${i}" ${holdable ? '' : 'tabindex="-1"'}
                aria-label="${value === 0 ? 'まだ振っていません' : `${value}${isHeld ? '（残す）' : ''}`}" aria-pressed="${isHeld}">
                ${dieSvg(value)}<span class="keep-tag">残す</span></button>`;
        }).join('');
    }

    renderActions() {
        const view = this.view;
        let html = '';
        if (this.myTurn()) {
            const allHeld = view.rolled && this.held.every(Boolean);
            const canRoll = view.rollsLeft > 0 && !allHeld;
            // 取っておいた分があるときは、丸を並べずに回数で出す
            const pips = view.rolls > ROLLS ? `<b>残り${view.rollsLeft}</b>` : Array.from({ length: view.rolls }, (_, i) => `<i class="${i < view.rollsLeft ? 'on' : ''}"></i>`).join('');
            const option = this.selected ? columnView(view, this.column).options[this.selected] : null;
            const rollLabel = !view.rolled ? '振る' : view.rollsLeft === 0 ? '振り終わり' : allHeld ? '全部残しています' : '振り直す';
            const scoreLabel = option
                ? `<span class="act-cat">${view.columns > 1 ? `${this.column + 1}倍 ` : ''}${nameOf(this.selected, view.maxi)}</span><b>${option.points}</b>${option.bonus ? `<small>+${option.bonus}</small>` : ''}`
                : `<span>${!view.rolled ? '記入' : view.joker ? 'ジョーカー：欄を選ぶ' : '欄を選んで記入'}</span>`;
            html = `<button class="btn roll ${view.rolled ? 'secondary' : 'primary'}" data-act="roll" ${canRoll ? '' : 'disabled'}>
                    <span>${rollLabel}</span><span class="roll-pips" aria-label="残り${view.rollsLeft}回">${pips}</span></button>
                ${view.take
        ? `<button class="btn secondary take" data-act="take" aria-label="前の出目 ${view.take.join('・')} をもらう"><span>もらう</span><span class="take-dice" aria-hidden="true">${view.take.map(miniDie).join('')}</span></button>`
        : `<button class="btn score ${option ? 'primary' : 'secondary'}" data-act="score" ${option ? '' : 'disabled'}>${scoreLabel}</button>`}`;
        } else if (view.phase === 'end') {
            // 結果の窓を閉じて得点表を見ているとき用。最後に押す「記入」の側（右）は「結果」にして、二度押しで次の対局が始まらないようにする
            html = `<button class="btn secondary" data-act="again">もう一度</button>
                <button class="btn primary" data-act="result">結果</button>`;
        } else if (view.phase === 'play') {
            const name = escapeHtml(view.players[view.turn].name);
            html = `<span class="act-label">${name}の番<span class="thinking" aria-hidden="true"><i></i><i></i><i></i></span></span>`;
        }
        $('#actions').innerHTML = html;
    }

    // ---- 結果と記録 ----

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id はシードから作る（同じ対戦を2回数えない）。ひとり用は勝ち負けがないので、回数だけ
    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || !controller.game) return;
        if (controller.game.players.filter(p => !p.isCPU).length !== 1) return;
        recordResult({
            game: GAME,
            id: `${GAME}-${controller.game.options.seed}`,
            outcome: view.players.length === 1 ? null : outcomeFromWinners(view.winners, view.you, view.players.length)
        });
    }

    showResult() {
        const view = this.view;
        if (!view || view.phase !== 'end' || $('#result').open) return;
        this.recordLocalResult(view);
        const me = view.results[view.you];
        const multi = view.players.length > 1;
        const youWon = view.winners.includes(view.you);
        $('#result-title').textContent = !multi ? `${me.total}点`
            : youWon ? (view.winners.length > 1 ? (view.winners.length === view.players.length ? '引き分け' : '同点で勝ち') : 'あなたの勝ち')
                : `${view.winners.map(id => view.players[id].name).join('と')}の勝ち`;
        const record = this.lastRecord;
        $('#result-record').innerHTML = !record ? ''
            : record.best ? '<b class="new-best">自己ベスト更新</b>'
                : record.rank ? `記録の${record.rank}位に入りました（自己ベスト ${bestOf(record.records)}）`
                    : `自己ベスト ${bestOf(record.records)}`;
        const ranked = [...view.results].sort((a, b) => b.total - a.total);
        $('#result-list').innerHTML = ranked.map(r => `<li class="${multi && view.winners.includes(r.seat) ? 'winner' : ''} ${r.seat === view.you ? 'mine' : ''}">
            <span class="r-name">${escapeHtml(view.players[r.seat].name)}</span>
            <span class="r-calc">${r.columns
        ? `${r.columns.map((c, i) => `${i + 1}倍 ${c.total}`).join('・')}${r.yahtzeeBonus ? `+${r.yahtzeeBonus}` : ''}`
        : `上段 ${r.upper}${r.upperBonus ? `+${r.upperBonus}` : ''}・下段 ${r.lower}${r.yahtzeeBonus ? `+${r.yahtzeeBonus}` : ''}`}</span>
            <b class="r-score">${r.total}</b></li>`).join('');
        $('#result').showModal();
    }

    showRecords() {
        const { inOrder, cpus, maxi } = this.settings;
        const triple = this.settings.triple && !maxi;
        const handoff = this.settings.handoff && cpus > 0;
        const records = loadRecords(triple, inOrder, handoff, maxi);
        const kind = [maxi && 'マキシ', triple && '3列', inOrder && '上から順', handoff && 'もらい目'].filter(Boolean).join('・');
        const prefix = kind ? `${kind}：` : '';
        const average = records.plays > 0 ? Math.round(records.sum / records.plays) : null;
        $('#records-summary').textContent = records.plays === 0
            ? `${prefix}まだ記録はありません`
            : `${prefix}${records.plays}回遊びました・平均 ${average}点`;
        $('#records-list').innerHTML = records.top.map((r, i) => {
            const mode = r.opponents > 0 ? `CPU ${r.opponents}人・${LEVELS[normalizeLevel(r.level)]}${r.won ? '・勝ち' : ''}` : 'ひとり';
            return `<li><span class="rank">${i + 1}</span><b>${r.score}</b><span class="muted">${escapeHtml(r.date ?? '')}</span><span class="muted mode">${mode}</span></li>`;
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

    toast(message, duration = 2000) {
        const el = $('#toast');
        el.textContent = message;
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), duration);
    }
}
