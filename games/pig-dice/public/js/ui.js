/**
 * 画面（タイトル・ゲーム・最後の結果・記録・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 * 届いたイベントのうち新しいもの（振る・1が出た・止めた）を、描いたあとに動きで見せる
 *   振る：サイコロが転がる → 点が積み上がる（コインが落ちる）
 *   止める：積み上げた点が貯金箱に飛び込む
 *   1が出た：積み上げた点が崩れ落ちる（スネークアイは、画面も揺れて持ち点も消える）
 */

import { MIN_PLAYERS, MAX_PLAYERS, VARIANTS, VARIANT_IDS, DEFAULT_VARIANT, normalizeVariant } from './game.js';
import { LEVELS, normalizeLevel } from './cpu-player.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { loadRecords } from './records.js';
import { dieSvg, pipsSvg, pigFaceSvg, piggyBankSvg } from './art.js';
import { renderHelpPictures } from './help-pictures.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { currentUser, recordResult, outcomeFromWinners } from './netplay/user-stats.js';
import { getServerUrl, GAME } from './online-config.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const SETTINGS_KEY = 'pig-dice.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const MIN_CPUS = MIN_PLAYERS - 1;
const MAX_CPUS = MAX_PLAYERS - 1;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3'];
const ROLL_MS = 560;            // サイコロが転がる時間（この間は、振る・止めるを受けない。動きがなくても同じ）
const FX_MS = 900;              // 崩れる・飛び込む動きの時間
const RESULT_DELAY_MS = 1100;   // 最後の手から、結果を出すまでの間
const MAX_ANIMATED_EVENTS = 6;  // 1回の更新で、動きを見せる出来事の数の上限

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const reducedMotion = () => !Motion.enabled(); // 動きを減らす設定のとき
const fmt = (n) => String(n).replace(/\B(?=(\d{3})+$)/g, ',');

const VARIANT_NOTES = {
    intro: 'サイコロ1個・50点先取。短く遊べる入門',
    classic: 'サイコロ1個・100点先取。いちばん標準の遊び方',
    big: 'サイコロ2個・100点先取。ゾロ目は2倍、2個とも1で持ち点が全部消える'
};

function loadSettings(key = SETTINGS_KEY) {
    const fallback = { cpus: 1, level: 'normal', variant: DEFAULT_VARIANT };
    try {
        const saved = loadJson(key, {}) ?? {};
        return {
            cpus: Number.isInteger(saved.cpus) && saved.cpus >= MIN_CPUS && saved.cpus <= MAX_CPUS ? saved.cpus : fallback.cpus,
            level: normalizeLevel(saved.level),
            variant: normalizeVariant(saved.variant)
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
        this.lastRecord = null;
        this.resultTimer = null;
        this.timers = [];
        this.hintCommand = null;
        this.shownPoints = 0;      // 画面に出しているターンの点（数字が増減するときの動きの出発点）
        this.shownChips = 0;       // 画面に出している積み上げの数（新しく積んだものだけ落とす）
        this.shownTurn = null;
        this.rollingUntil = 0;     // この時刻まで、振る・止めるを受けない
        this.bindStatic();
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'ピッグ',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 800,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [
                { key: 'variant', label: '遊び方', options: VARIANT_IDS.map(id => ({ value: id, label: VARIANTS[id].label })) },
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
        $('#tower').innerHTML = '<div class="chips" id="chips"></div><div class="tower-fx" id="tower-fx"></div>';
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
        this.shownPoints = this.view.turnPoints;
        this.shownChips = this.view.chips.length;
        this.shownTurn = this.view.turn;
        this.hintCommand = null; // 前の対局のおすすめの印を残さない
        $('#turn-points').textContent = fmt(this.view.turnPoints);
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.render();
        this.afterRender();
        if (!controller.isOnline) controller.scheduleCpu();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const { cpus, level, variant } = this.settings;
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, ...CPU_NAMES.slice(0, cpus).map(name => ({ name, isCPU: true }))];
        this.startGame({ players, options: { variant }, level });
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
        this.rollingUntil = 0;
        this.pointsTimer?.();
        $('#tower-fx').innerHTML = '';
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
        $('#variant').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-variant]');
            if (button) this.changeSetting({ variant: button.dataset.variant });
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
            if (!button || button.disabled || !this.myTurn()) return;
            // 転がる間の二度押し（目を見ないうちに次を振る）を防ぐ。キーボードも同じ
            if (this.isRolling()) return;
            // オンラインは、ビューが届くまでの間の二度押しも防ぐ
            if (button.dataset.act === 'roll') this.lockWhileRolling();
            this.hintCommand = null;
            this.controller?.send({ type: button.dataset.act });
        });

        // 長押しでメニューが出ないようにする
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    changeSetting(change) {
        const next = { ...this.settings, ...change };
        next.cpus = Math.min(MAX_CPUS, Math.max(MIN_CPUS, next.cpus));
        next.level = normalizeLevel(next.level);
        next.variant = normalizeVariant(next.variant);
        this.settings = next;
        saveSettings(next);
        this.renderSetup();
    }

    renderSetup() {
        const { cpus, level, variant } = this.settings;
        $('#cpus-value').textContent = `CPU ${cpus}人`;
        $('#cpus-down').disabled = cpus <= MIN_CPUS;
        $('#cpus-up').disabled = cpus >= MAX_CPUS;
        $('#level').innerHTML = Object.entries(LEVELS).map(([key, label]) =>
            `<button data-level="${key}" role="radio" aria-checked="${key === level}" class="${key === level ? 'on' : ''}">${label}</button>`).join('');
        $('#variant').innerHTML = VARIANT_IDS.map(id =>
            `<button data-variant="${id}" role="radio" aria-checked="${id === variant}" class="${id === variant ? 'on' : ''}">${VARIANTS[id].label}</button>`).join('');
        $('#variant-note').textContent = VARIANT_NOTES[variant];
        const records = loadRecords();
        $('#best-line').textContent = records.plays === 0 ? '' : `${records.wins}勝 / ${records.plays}回`;
    }

    renderTitleArt() {
        $('#title-art').innerHTML = `<span class="title-die d0">${dieSvg(4)}</span><span class="title-die d1">${dieSvg(6)}</span>${pigFaceSvg('title-pig')}<span class="title-die d2">${dieSvg(1)}</span><span class="title-die d3">${dieSvg(3)}</span>`;
    }

    // ---- 操作 ----

    myTurn() {
        const view = this.view;
        return !!view && view.phase !== 'end' && view.turn === view.you;
    }

    isRolling() {
        return performance.now() < this.rollingUntil;
    }

    lockWhileRolling() {
        this.rollingUntil = performance.now() + ROLL_MS;
    }

    // ---- 更新 ----

    onUpdate() {
        if (!this.controller) return;
        const prev = this.view;
        this.view = this.controller.getView();
        const fresh = this.view.events.filter(e => e.seq > this.lastSeq);
        this.lastSeq = this.view.events.at(-1)?.seq ?? this.lastSeq;
        this.hintCommand = null;
        if (fresh.some(e => e.type === 'roll')) this.lockWhileRolling();
        // 「動きを減らす」でも、見出しと CPU の待ちは残す（動きの長さは 0 になる）
        const animated = fresh.length > 0 && fresh.length <= MAX_ANIMATED_EVENTS;
        const rolled = animated && !reducedMotion() && fresh.some(e => e.type === 'roll');
        this.playSound(fresh);
        this.render({ rolled });
        if (animated) this.animate(fresh, prev);
        this.afterRender();
    }

    // 新しい出来事から効果音を鳴らす。自分の手はその音、ほかの人の結果は notify、自分の番になったら turn、終わりは勝ち負け
    playSound(fresh) {
        const view = this.view;
        if (fresh.length === 0) return;
        const end = fresh.find(e => e.type === 'end');
        const roll = fresh.find(e => e.type === 'roll');
        const mine = (type) => fresh.find(e => e.type === type && e.seat === view.you);
        if (roll) this.sfx('dice');
        if (end) return this.sfx(end.winners.includes(view.you) ? 'win' : 'lose', roll ? ROLL_MS : 400);
        if (roll?.kind === 'snake') return this.sfx(roll.seat === view.you ? 'lose' : 'notify', ROLL_MS);
        if (roll?.kind === 'bust') return this.sfx(roll.seat === view.you ? 'pay' : 'notify', ROLL_MS);
        if (mine('hold')) return this.sfx('gain', 300);
        if (fresh.some(e => e.type === 'hold')) return this.sfx('notify', 300);
        if (roll) return;
        const turn = fresh.find(e => e.type === 'turn');
        if (turn?.seat === view.you) this.sfx('turn');
    }

    sfx(name, delay = 0) {
        if (delay <= 0 || reducedMotion()) return music.play(name);
        this.timers.push(setTimeout(() => music.play(name), delay));
    }

    // ---- ヒント ----

    showHint() {
        this.controller?.requestHint?.((command) => this.applyHint(command));
    }

    // 裏で読んだおすすめの手を出す
    applyHint(command) {
        if (!command) return this.toast('いまはあなたの番ではありません');
        this.hintCommand = command;
        this.render();
        this.toast(command.type === 'hold' ? 'おすすめ：止める' : 'おすすめ：振る');
    }

    markHint() {
        const c = this.hintCommand;
        if (!c) return;
        document.querySelectorAll(`[data-act="${c.type}"]`).forEach(el => el.classList.add('recommended'));
    }

    // ---- 動き ----

    animate(events, prev) {
        const view = this.view;
        let wait = 0;
        events.forEach(event => {
            const who = event.seat === view.you ? '' : `${view.players[event.seat]?.name}：`;
            if (event.type === 'roll') {
                this.rollDice();
                wait = Math.max(wait, ROLL_MS);
                if (event.kind === 'bust' || event.kind === 'snake') {
                    const chips = prev?.turn === event.seat ? prev.chips : [];
                    this.later(ROLL_MS, () => this.bustFx(event, chips, who));
                    wait = ROLL_MS + FX_MS;
                } else if (event.kind === 'double') {
                    this.later(ROLL_MS, () => { this.pop($('#roll-tag')); this.banner(`${who}ゾロ目！ ${event.points}点`, 'gold'); });
                }
            } else if (event.type === 'hold') {
                const chips = prev?.turn === event.seat ? prev.chips : [];
                this.holdFx(event, chips, who);
                wait = Math.max(wait, FX_MS);
            }
        });
        // 動いている間は、CPU の手を待たせる
        if (wait > 0) Motion.read(wait);
    }

    later(ms, fn) {
        this.timers.push(setTimeout(fn, Motion.ms(ms)));
    }

    clearTimers() {
        this.timers.forEach(timer => { clearTimeout(timer); clearInterval(timer); });
        this.timers = [];
    }

    // 振ったサイコロを転がす。目を何度か入れ替えてから、本当の目で止める（入れ替える目は、乱数ではなく順番で決める）
    rollDice() {
        document.querySelectorAll('#dice [data-die]').forEach((el, i) => {
            const pips = el.querySelector('.pips');
            const final = pips.innerHTML;
            let frame = i * 2;
            const swap = setInterval(() => { frame += 1; pips.innerHTML = pipsSvg(1 + ((frame * 5 + i * 3) % 6)); }, Motion.ms(75));
            this.timers.push(swap, setTimeout(() => {
                clearInterval(swap);
                pips.innerHTML = final;
            }, Motion.ms(ROLL_MS - 60 - i * 40)));
            const spin = (i % 2 ? 1 : -1) * (360 + i * 90);
            el.querySelector('.die-face').animate([
                { transform: `translate(${i % 2 ? 40 : -40}px, -70px) rotate(${spin}deg) scale(.6)`, opacity: 0.2 },
                { transform: `translate(0, 8px) rotate(${spin * 0.12}deg) scale(1.08)`, offset: 0.62, opacity: 1 },
                { transform: 'translate(0, -6px) rotate(0) scale(.97)', offset: 0.82 },
                { transform: 'translate(0, 0) rotate(0) scale(1)', opacity: 1 }
            ], { duration: Motion.ms(ROLL_MS - i * 40), delay: Motion.ms(i * 60), easing: 'cubic-bezier(.25,.8,.35,1)', fill: 'backwards' });
        });
    }

    // 1回ぶんの積み上げを、ゴースト（動きだけのコピー）にして tower-fx に置く
    ghostChips(chips) {
        const layer = $('#tower-fx');
        layer.innerHTML = chips.map((points, i) => this.chipHtml(points, i, false)).join('');
        return [...layer.children];
    }

    // 1が出た：積み上げた点が崩れ落ちる。スネークアイは、画面も揺れて、持ち点も消える
    bustFx(event, chips, who) {
        const snake = event.kind === 'snake';
        const ghosts = this.ghostChips(chips);
        ghosts.forEach((el, i) => {
            const dir = i % 2 ? 1 : -1;
            el.animate([
                { transform: 'translate(0, 0) rotate(0deg)', opacity: 1 },
                { transform: `translate(${dir * (24 + i * 6)}px, 30px) rotate(${dir * 18}deg)`, opacity: 1, offset: 0.25 },
                { transform: `translate(${dir * (70 + i * 14)}px, ${220 + i * 12}px) rotate(${dir * (160 + i * 25)}deg)`, opacity: 0 }
            ], { duration: Motion.ms(FX_MS), delay: Motion.ms((chips.length - 1 - i) * 55), easing: 'cubic-bezier(.5,0,.9,.6)', fill: 'forwards' });
        });
        this.later(FX_MS + chips.length * 55 + 100, () => { $('#tower-fx').innerHTML = ''; });
        const amount = snake ? 16 : 8;
        $('#arena').animate([
            { transform: 'translate(0, 0)' }, { transform: `translate(${-amount}px, 2px)` }, { transform: `translate(${amount}px, -2px)` },
            { transform: `translate(${-amount * 0.6}px, 1px)` }, { transform: `translate(${amount * 0.6}px, 0)` }, { transform: 'translate(0, 0)' }
        ], { duration: Motion.ms(snake ? 640 : 420), easing: 'ease-out' });
        this.flash(snake ? 'snake' : 'bust');
        if (snake) {
            this.flashLoss(event.seat);
            this.banner(`${who}スネークアイ！ 持ち点が全部消えた`, 'bad');
        } else {
            this.banner(`${who}1が出た！${event.lost > 0 ? ` -${event.lost}点` : ''}`, 'bad');
        }
        this.pop($('#roll-tag'));
    }

    // 止めた：積み上げた点が貯金箱に飛び込む
    holdFx(event, chips, who) {
        const bank = $('#bank .piggy');
        const ghosts = this.ghostChips(chips);
        const target = bank?.getBoundingClientRect();
        ghosts.forEach((el, i) => {
            const rect = el.getBoundingClientRect();
            const dx = target ? target.left + target.width * 0.45 - (rect.left + rect.width / 2) : 0;
            const dy = target ? target.top + target.height * 0.25 - (rect.top + rect.height / 2) : 120;
            el.animate([
                { transform: 'translate(0, 0) scale(1)', opacity: 1 },
                { transform: `translate(${dx * 0.3}px, ${dy * 0.3 - 18}px) scale(.9)`, opacity: 1, offset: 0.4 },
                { transform: `translate(${dx}px, ${dy}px) scale(.25)`, opacity: 0.1 }
            ], { duration: Motion.ms(560), delay: Motion.ms(i * 70), easing: 'cubic-bezier(.4,0,.6,1)', fill: 'forwards' });
        });
        const total = 560 + chips.length * 70;
        this.later(total + 80, () => { $('#tower-fx').innerHTML = ''; });
        this.later(Math.max(0, total - 160), () => {
            bank?.animate([
                { transform: 'scale(1) rotate(0)' }, { transform: 'scale(1.16) rotate(-6deg)' }, { transform: 'scale(.96) rotate(4deg)' }, { transform: 'scale(1) rotate(0)' }
            ], { duration: Motion.ms(460), easing: 'ease-out' });
            this.flashScore(event.seat);
            this.banner(`${who}+${fmt(event.points)}点`, event.total >= this.view.target ? 'gold' : '');
        });
    }

    // 画面全体の一瞬の色（1が出た：赤、スネークアイ：暗い赤）
    flash(kind) {
        const el = $('#flash');
        el.className = `flash ${kind}`;
        el.animate([{ opacity: kind === 'snake' ? 0.85 : 0.5 }, { opacity: 0 }], { duration: Motion.ms(kind === 'snake' ? 900 : 520), easing: 'ease-out' });
    }

    pop(el) {
        el?.animate([{ transform: 'scale(.6)', opacity: 0.4 }, { transform: 'scale(1.18)', opacity: 1, offset: 0.55 }, { transform: 'scale(1)' }], { duration: Motion.ms(420), easing: 'ease-out' });
    }

    flashScore(seat) {
        const cell = document.querySelector(`[data-score="${seat}"]`);
        if (!cell || reducedMotion()) return;
        cell.animate([
            { backgroundColor: 'rgba(255, 209, 102, .8)', transform: 'scale(1.3)' },
            { backgroundColor: 'rgba(255, 209, 102, 0)', transform: 'scale(1)' }
        ], { duration: Motion.ms(900), easing: 'ease-out' });
    }

    // 持ち点が消えた（スネークアイ）：数字が赤くなって縮む
    flashLoss(seat) {
        const cell = document.querySelector(`[data-score="${seat}"]`);
        if (!cell || reducedMotion()) return;
        cell.animate([
            { color: '#ff5d5d', transform: 'scale(1.5)', backgroundColor: 'rgba(255, 93, 93, .6)' },
            { color: '#ff5d5d', transform: 'scale(.8)', backgroundColor: 'rgba(255, 93, 93, 0)' },
            { transform: 'scale(1)' }
        ], { duration: Motion.ms(1000), easing: 'ease-out' });
    }

    // ターンの点の数字を、増えるときは数えながら変える
    setPoints(to, delay = 0) {
        const el = $('#turn-points');
        const from = this.shownPoints;
        this.shownPoints = to;
        this.pointsTimer?.();
        if (from === to) return;
        if (reducedMotion() || to === 0) {
            el.textContent = fmt(to);
            return;
        }
        const start = performance.now() + Motion.ms(delay);
        const duration = Motion.ms(380);
        let raf = 0;
        const step = (now) => {
            const t = Math.min(1, Math.max(0, (now - start) / duration));
            el.textContent = fmt(Math.round(from + (to - from) * t));
            if (t < 1) raf = requestAnimationFrame(step);
        };
        raf = requestAnimationFrame(step);
        this.pointsTimer = () => cancelAnimationFrame(raf);
        if (to > from) this.timers.push(setTimeout(() => this.pop(el), Motion.ms(delay)));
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

    render({ rolled = false } = {}) {
        if (!this.view) return;
        $('#hint').hidden = Boolean(this.controller?.isOnline); // ヒントはローカル対戦だけ
        this.renderTop();
        this.renderBoard();
        this.renderStage(rolled);
        this.renderActions();
        this.markHint();
    }

    renderTop() {
        const view = this.view;
        $('#round-info').innerHTML = view.phase === 'end' ? '<b>終了</b>'
            : `<b>${VARIANTS[view.variant].label}</b><small>${view.round}巡目・${view.target}点</small>`;
    }

    renderBoard() {
        const view = this.view;
        $('#board').style.setProperty('--players', view.players.length);
        $('#board').innerHTML = view.players.map(p => {
            const cls = [
                view.turn === p.id ? 'cur' : '',
                p.id === view.you ? 'mine' : '',
                view.winners.includes(p.id) ? 'win' : ''
            ].join(' ');
            const pct = Math.min(100, Math.round(p.score / view.target * 100));
            const pending = view.turn === p.id ? Math.min(100 - pct, Math.round(view.turnPoints / view.target * 100)) : 0;
            return `<div class="prow ${cls}">
                <span class="p-name">${escapeHtml(p.name)}</span>
                <span class="p-bar" aria-hidden="true"><i style="width:${pct}%"></i><u style="left:${pct}%;width:${pending}%"></u></span>
                <b class="p-score" data-score="${p.id}">${fmt(p.score)}</b></div>`;
        }).join('');
    }

    chipHtml(points, index, fresh, delay = 0) {
        const shift = ((index * 7) % 5 - 2) * 2;
        return `<i class="chip${points >= 9 ? ' big' : ''}${fresh ? ' new' : ''}" style="--shift:${shift}px;${fresh && delay ? `animation-delay:${delay}ms` : ''}"><b>+${points}</b></i>`;
    }

    renderStage(rolled = false) {
        const view = this.view;
        const over = view.phase === 'end';
        const mine = this.myTurn();
        const turnPlayer = over ? null : view.players[view.turn];
        $('#turn-label').textContent = over ? 'ゲーム終了' : mine ? 'あなたのターンの点' : `${turnPlayer.name}のターンの点`;
        // 積み上げ：新しく積んだものだけ、上から落とす（サイコロが止まってから）
        const delay = rolled ? ROLL_MS : 0;
        const sameTurn = this.shownTurn === view.turn;
        const start = sameTurn ? this.shownChips : view.chips.length;
        $('#chips').innerHTML = view.chips.map((points, i) => this.chipHtml(points, i, i >= start && !reducedMotion(), delay)).join('');
        $('#tower').classList.toggle('dense', view.chips.length > 9);
        this.shownChips = view.chips.length;
        this.shownTurn = view.turn;
        this.setPoints(view.turnPoints, delay);
        $('#turn-points').classList.toggle('lost', false);
        this.renderDice(rolled);
        this.renderBank();
        $('#status').textContent = this.statusText();
    }

    renderDice(rolled) {
        const view = this.view;
        const last = view.lastRoll;
        const values = last ? last.dice : Array(view.diceCount).fill(0);
        const bad = last && (last.kind === 'bust' || last.kind === 'snake');
        const stale = last && !bad && view.phase !== 'end' && last.seat !== view.turn;
        const pad = $('#pad');
        pad.dataset.kind = last?.kind ?? '';
        pad.classList.toggle('stale', Boolean(stale));
        const dice = $('#dice');
        dice.dataset.n = values.length;
        dice.classList.toggle('rolled', rolled);
        dice.innerHTML = values.map((value, i) => {
            const cls = [bad && value === 1 ? 'bad' : '', last?.kind === 'double' ? 'gold' : ''].join(' ');
            return `<span class="die ${cls}" data-die="${i}" role="img" aria-label="${value === 0 ? 'まだ振っていません' : `${value}の目`}">${dieSvg(value)}</span>`;
        }).join('');
        $('#roll-tag').textContent = this.rollTagText();
        $('#roll-tag').className = `roll-tag ${last?.kind ?? ''}${stale ? ' stale' : ''}`;
    }

    rollTagText() {
        const view = this.view;
        const last = view.lastRoll;
        if (!last) return view.diceCount === 2 ? '2個を振ります' : '1個を振ります';
        const who = last.seat === view.you ? '' : `${view.players[last.seat]?.name}：`;
        const sum = last.dice.reduce((s, d) => s + d, 0);
        if (last.kind === 'snake') return `${who}スネークアイ！`;
        if (last.kind === 'bust') return `${who}1が出た！`;
        if (last.kind === 'double') return `${who}ゾロ目 ${sum}×2＝${last.points}点`;
        return `${who}${last.dice.length === 2 ? `${sum} → ` : ''}+${last.points}点`;
    }

    renderBank() {
        const view = this.view;
        if (view.phase === 'end') {
            $('#bank').innerHTML = `<span class="bank-pig">${piggyBankSvg()}</span>`;
            return;
        }
        const player = view.players[view.turn];
        const pending = view.turnPoints > 0 ? `<em>→ ${fmt(player.score + view.turnPoints)}</em>` : '';
        $('#bank').innerHTML = `<span class="bank-pig">${piggyBankSvg()}</span>
            <span class="bank-text"><small>持ち点</small><b>${fmt(player.score)}${pending}</b></span>`;
    }

    statusText() {
        const view = this.view;
        if (view.phase === 'end') return '';
        const mine = this.myTurn();
        const player = view.players[view.turn];
        if (!mine) return `${player.name}が${view.turnPoints > 0 ? '考えています' : '振ります'}`;
        if (view.turnPoints === 0) return view.variant === 'big' ? '振りましょう（2個とも1は持ち点も消える）' : '振りましょう（1が出ると、ターンの点が消える）';
        const total = player.score + view.turnPoints;
        if (total >= view.target) return '止めれば勝ち！';
        return `止めれば持ち点 ${fmt(total)}点（あと${fmt(view.target - total)}点）`;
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
        if (this.myTurn()) {
            const player = view.players[view.turn];
            const win = player.score + view.turnPoints >= view.target;
            html = `<button class="btn primary roll" data-act="roll"><span>サイコロを振る</span><small>${view.diceCount}個</small></button>
                <button class="btn secondary hold${win ? ' win-ready' : ''}" data-act="hold" ${view.turnPoints > 0 ? '' : 'disabled'}><span>${win ? '止めて勝つ！' : '止める'}</span>${view.turnPoints > 0 ? `<small>+${fmt(view.turnPoints)}点</small>` : ''}</button>`;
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
        $('#result-title').textContent = view.winners.length > 1 && view.winners.length === view.players.length ? '引き分け' : youWon ? (view.winners.length > 1 ? '同点で1位' : 'あなたの勝ち') : `${view.winners.map(id => view.players[id].name).join('と')}の勝ち`;
        const records = this.lastRecord?.records;
        $('#result-record').innerHTML = !records ? `${VARIANTS[view.variant].label}・${view.round}巡で決着`
            : this.lastRecord.fastest ? `<b class="new-best">${VARIANTS[view.variant].label}の最短記録（${view.round}巡）</b>` : `${VARIANTS[view.variant].label}・${view.round}巡・通算 ${records.plays}回${records.wins}勝`;
        const ranked = [...view.results].sort((a, b) => b.total - a.total);
        $('#result-list').innerHTML = ranked.map(r => `<li class="${view.winners.includes(r.seat) ? 'winner' : ''} ${r.seat === view.you ? 'mine' : ''}">
            <span class="r-name">${escapeHtml(view.players[r.seat].name)}</span>
            <b class="r-score">${fmt(r.total)}</b></li>`).join('');
        $('#result').showModal();
    }

    showRecords() {
        const records = loadRecords();
        $('#records-summary').textContent = records.plays === 0
            ? 'まだ記録はありません'
            : `${records.plays}回遊んで${records.wins}勝。勝つまでの最短：${VARIANT_IDS.map(id => `${VARIANTS[id].label} ${records.fastest[id] === undefined ? '－' : `${records.fastest[id]}巡`}`).join('・')}`;
        $('#records-list').innerHTML = records.recent.map((r, i) => {
            const mode = `${VARIANTS[r.variant].label}・CPU ${r.opponents}人・${LEVELS[normalizeLevel(r.level)]}`;
            return `<li><span class="rank">${i + 1}</span><b class="${r.won ? 'won' : 'lost'}">${r.won ? '勝ち' : '負け'}</b><span class="muted">${escapeHtml(r.date ?? '')}</span><span class="muted mode">${escapeHtml(mode)}</span></li>`;
        }).join('');
        $('#records').showModal();
    }

    banner(text, kind = '') {
        const el = $('#banner');
        el.textContent = text;
        el.classList.remove('show');
        el.classList.toggle('bad', kind === 'bad');
        el.classList.toggle('gold', kind === 'gold');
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
