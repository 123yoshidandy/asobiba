/**
 * 画面（タイトル・ゲーム・1回ごとの結果・最後の結果・取った札と役・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 届いたイベントを順に再生して見せる（各イベントには、その時点の全員に見せてよい状態と、自分の手札が付いている）
 * 再生が終わったら、ビューに合わせて描き直し、操作を受け付ける
 * 自分は下、相手2人は上に並べる（席の順に、左・右）。取った札は、種類ごとに重ねた帯で見せ、押すと役の進み具合を開く
 */

import { PLAYERS, SPECIAL_NAMES, ROUND_CHOICES, DEFAULT_ROUNDS, matchesOn } from './game.js';
import { LEVELS, normalizeLevel, suggest } from './cpu-player.js';
import { calcYaku, reachYaku, finalPoints } from './yaku.js';
import { KINDS, KIND_NAMES, byKind, monthOf } from './cards.js';
import { openingEvents } from './game-view.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { renderHelpPictures as renderScenes } from './help-pictures.js';
import { symbolsSvg, cardHtml, backHtml } from './art.js';
import { fly, rectOf, reducedMotion } from './animator.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'hanaawase';
const SETTINGS_KEY = 'hanaawase.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const SEEN_KEY = 'hanaawase.seen-opening';   // オンライン：見終わった、配り直後の結果（つなぎ直しで出し直さない）
const CPU_NAMES = ['CPU1', 'CPU2'];
// 再生の間（ミリ秒）
const STEP_MS = { deal: 650, play: 600, reveal: 500, draw: 600, yaku: 1000, koi: 800 };
const c = (month, i) => (month - 1) * 4 + i;
const TITLE_CARDS = [c(1, 0), c(3, 0), c(8, 0), c(9, 0), c(12, 0)];

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = loadJson(key, {});
        return {
            level: normalizeLevel(saved.level),
            rounds: ROUND_CHOICES.includes(Number(saved.rounds)) ? Number(saved.rounds) : DEFAULT_ROUNDS
        };
    } catch {
        return { level: 'normal', rounds: DEFAULT_ROUNDS };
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
        this.display = null;    // 画面に描いている状態（再生の途中ではビューより遅れている）
        this.queue = [];        // まだ再生していないイベント
        this.timer = null;
        this.paused = false;    // 1回ごとの結果を見ている間は、再生を止める
        this.lastSeq = 0;
        this.picked = null;     // 出すために選んだ手札
        this.hint = null;
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: '花合わせ',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 900,
            minPlayers: PLAYERS,
            maxPlayers: PLAYERS,
            settings: [
                { key: 'level', label: 'CPU の強さ', options: Object.entries(LEVELS).map(([value, label]) => ({ value, label })) },
                { key: 'rounds', label: '回数', options: ROUND_CHOICES.map(value => ({ value, label: `${value}回戦` })) }
            ],
            onStart: (controller) => this.beginGame(controller),
            onUpdate: () => this.onUpdate(),
            onError: (message) => {
                music.play('error');
                this.toast(message);
            },
            onExit: () => {
                this.controller = null;
                this.showTitle();
            }
        });
        $('#symbols').innerHTML = symbolsSvg();
        this.bindStatic();
        this.renderTitleArt();
        renderScenes($('#help'));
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
                }
            });
        } catch (error) {
            // 保存が壊れていたら消して、タイトルに戻る
            console.error(error);
            clearSavedGame();
            this.showTitle();
            return;
        }
        this.beginGame(controller);
    }

    // ローカル対戦とオンライン対戦で同じ：前の対戦の表示を消して、コントローラーのビューを描く
    beginGame(controller) {
        if (this.controller !== controller) this.stopGame();
        else document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        this.hint = null;
        this.picked = null;
        this.queue = [];
        this.paused = false;
        clearTimeout(this.timer);
        this.timer = null;
        this.view = this.controller.getView();
        this.lastSeq = this.view.events.at(-1)?.seq ?? 0; // 始めた時点までの出来事は再生しない
        const opening = this.openingOf(controller);
        this.openingLast = opening.at(-1)?.seq ?? 0;
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        if (opening.length) {
            // 配った直後に決まった回は、始めから見せる
            this.queue = opening.slice(1);
            this.display = this.fromView(this.view);
            this.recordLocalResult(this.view);
            this.stepping = true;
            try {
                this.step(opening[0]);
            } finally {
                this.stepping = false;
            }
            this.timer = setTimeout(() => this.pump(), STEP_MS.deal);
            Motion.read(STEP_MS.deal);
        } else {
            this.display = this.fromView(this.view);
            this.render();
            this.dealIn();
            this.afterIdle();
        }
        if (!this.controller.isOnline) this.controller.scheduleCpu();
    }

    // 新しく始めた対局の、配り直後の結果（続きから・見終わった分は出さない）
    openingOf(controller) {
        this.openingKey = null;
        if (controller.resumed) return [];
        let seen = 0;
        if (controller.isOnline) {
            this.openingKey = `${controller.lobby?.roomCode}:${controller.lobby?.matchId}`;
            const saved = loadJson(SEEN_KEY, {});
            if (saved?.key === this.openingKey) seen = saved.seq;
        }
        return openingEvents(this.view.events, seen);
    }

    // オンライン対戦は、確かめてから部屋を出る（抜けた席は CPU が引き継ぐ）
    goHome() {
        if (this.controller?.isOnline) return this.online.confirmLeave();
        this.showTitle();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, ...CPU_NAMES.map(name => ({ name, isCPU: true }))];
        this.startGame({ players, options: { rounds: this.settings.rounds }, level: this.settings.level });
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
        clearTimeout(this.timer);
        this.timer = null;
        ['#round-result', '#result', '#yaku-dialog'].forEach(id => { if ($(id).open) $(id).close(); });
    }

    // ---- 固定の部品 ----

    bindStatic() {
        const choose = (selector, key, parse = String) => $(selector).addEventListener('click', (event) => {
            const button = event.target.closest('button[data-value]');
            if (!button) return;
            this.settings[key] = parse(button.dataset.value);
            saveSettings(this.settings);
            this.renderSetup();
        });
        choose('#level', 'level');
        choose('#rounds', 'rounds', Number);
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
        $('#home').addEventListener('click', () => this.goHome());
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());
        $('#open-log').addEventListener('click', () => {
            $('#log').innerHTML = (this.view?.logs ?? []).map(line => `<li>${escapeHtml(line)}</li>`).join('');
            $('#log-dialog').showModal();
            $('#log').scrollTop = $('#log').scrollHeight;
        });
        // 「次へ」でも、Esc や「戻る」でも、窓が閉じたら1回だけ先へ進める
        $('#next-round').addEventListener('click', () => $('#round-result').close());
        $('#round-result').addEventListener('close', () => {
            if ($('#round-result').open || !this.controller || !this.paused) return;
            if (this.openingKey && this.shownRoundSeq <= this.openingLast) saveJson(SEEN_KEY, { key: this.openingKey, seq: this.shownRoundSeq });
            this.paused = false;
            this.pump();
        });

        // ダイアログは外側のタップと「閉じる」で閉じる（結果は、外側では閉じない）
        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.querySelector('.close')?.addEventListener('click', () => dialog.close());
            if (dialog.id === 'result' || dialog.id === 'round-result') {
                dialog.addEventListener('cancel', event => event.preventDefault());
                return;
            }
            dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
        });

        $('#hint').addEventListener('click', () => this.showHint());
        $('#hand').addEventListener('click', (event) => {
            const card = event.target.closest('.card[data-card]');
            if (card) this.pickCard(Number(card.dataset.card));
        });
        $('#field').addEventListener('click', (event) => {
            const card = event.target.closest('#field-grid .card[data-card]');
            if (card) this.pickTarget(Number(card.dataset.card));
        });
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (!button || button.disabled) return;
            if (button.dataset.act === 'play' && this.canPlay() && this.picked !== null) this.playPicked(null);
            if (button.dataset.act === 'koi' && this.canKoi()) this.controller?.send({ type: 'koi', call: button.dataset.call === 'true' });
        });
        // 取った札の帯を押すと、取った札と役の進み具合を開く
        document.querySelectorAll('.side').forEach(side => side.addEventListener('click', (event) => {
            if (event.target.closest('.strip, .y-line')) this.showYakuDialog(Number(side.dataset.seat));
        }));

        // 長押しでメニューが出ないようにする
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    renderSetup() {
        const segment = (selector, key, entries) => {
            $(selector).innerHTML = entries.map(([value, label]) => {
                const on = String(this.settings[key]) === String(value);
                return `<button data-value="${value}" role="radio" aria-checked="${on}" class="${on ? 'on' : ''}">${label}</button>`;
            }).join('');
        };
        segment('#level', 'level', Object.entries(LEVELS));
        segment('#rounds', 'rounds', ROUND_CHOICES.map(n => [n, `${n}回戦`]));
    }

    renderTitleArt() {
        $('#title-art').innerHTML = TITLE_CARDS.map((card, i) => cardHtml(card, { cls: `fan fan-${i}` })).join('');
    }

    // ---- 操作 ----

    idle() {
        return this.queue.length === 0 && this.timer === null && !this.stepping && !this.paused;
    }

    mine() {
        return !!this.view && this.idle() && this.view.turn === this.view.you;
    }

    canPlay() {
        return this.mine() && this.view.phase === 'play';
    }

    canPick() {
        return this.mine() && this.view.phase === 'pick';
    }

    canKoi() {
        return this.mine() && this.view.phase === 'koi';
    }

    // 手札を選ぶ。選んだ札をもう一度押したら出す（同じ月が場に2枚あるときは、取る札を場から選ぶ）
    pickCard(card) {
        if (!this.canPlay() || !this.view.hand.includes(card)) return;
        if (this.picked === card) return this.matchCount(card) === 2 ? this.toast('取る札を、光っている場の札から選んでください') : this.playPicked(null);
        music.play('select');
        this.picked = card;
        this.renderField();
        this.renderHand();
        this.renderActions();
    }

    // 場の札を押す：取る札を選ぶ（出す札を選んでいるとき、またはめくった札を待っているとき）
    pickTarget(card) {
        if (this.canPick() && this.view.pending.targets.includes(card)) {
            music.play('select');
            return void this.controller?.send({ type: 'pick', target: card });
        }
        if (this.canPlay() && this.picked !== null && this.display.field.includes(card) && monthOf(card) === monthOf(this.picked)) {
            return this.playPicked(this.matchCount(this.picked) === 2 ? card : null);
        }
        if (this.canPlay() && this.picked === null) this.toast('先に、出す手札を選んでください');
    }

    matchCount(card) {
        return matchesOn(this.view.field, card).length;
    }

    playPicked(target) {
        const card = this.picked;
        this.picked = null;
        this.controller?.send({ type: 'play', card, target });
    }

    // ---- 再生 ----

    onUpdate() {
        if (!this.controller) return;
        this.view = this.controller.getView();
        // 結果の窓が出る前に戻っても残るように、終局を受け取った時点で記録する
        this.recordLocalResult(this.view);
        const fresh = this.view.events.filter(e => e.seq > this.lastSeq);
        this.lastSeq = this.view.events.at(-1)?.seq ?? this.lastSeq;
        this.queue.push(...fresh);
        if (this.timer === null && !this.paused) this.pump();
    }

    // イベントを1つ再生し、間を置いて次へ。なくなったらビューにそろえる
    pump() {
        this.timer = null;
        if (!this.controller || this.paused) return;
        if (this.queue.length === 0) {
            this.display = this.fromView(this.view);
            this.render();
            this.afterIdle();
            return;
        }
        const event = this.queue.shift();
        let delay;
        this.stepping = true; // 描いているあいだは、操作を受け付けない見た目にする
        try {
            delay = this.step(event);
        } finally {
            this.stepping = false;
        }
        if (delay === null) return;
        const wait = delay;
        if (wait === 0) return this.pump();
        Motion.read(delay);
        this.timer = setTimeout(() => this.pump(), wait);
    }

    fromView(view) {
        return { ...structuredClone(view), flipped: view.pending?.card ?? null };
    }

    // イベントの状態に、そのときの自分の手札を足す
    withState(event, change = {}) {
        return { ...structuredClone(event.state), you: this.view.you, hand: [...event.hand], flipped: null, ...change };
    }

    fieldRects() {
        return new Map([...document.querySelectorAll('#field-grid .card')].map(el => [Number(el.dataset.card), rectOf(el)]));
    }

    // 取った札の帯（行き先）
    stripEl(seat) {
        return this.sideEl(seat).querySelector('.strip');
    }

    sideEl(seat) {
        return $(`.side[data-seat="${seat}"]`);
    }

    // 出した札・めくった札が、場に置かれる／場の札と一緒に取った人の帯へ入る様子
    animateTake(seat, card, took, from, before) {
        if (took.length === 0) {
            const el = $(`#field-grid .card[data-card="${card}"]`);
            fly(cardHtml(card), from, rectOf(el), { hide: el, size: rectOf(el) });
            return;
        }
        const strip = rectOf(this.stripEl(seat));
        const matched = before.get(took[0]);
        fly(cardHtml(card), from, matched, { size: matched });
        took.forEach((id, i) => fly(cardHtml(id), before.get(id), strip, { delay: 320 + i * 40 }));
        fly(cardHtml(card), matched, strip, { delay: 320 + took.length * 40, size: matched });
        this.bump(this.stripEl(seat));
    }

    // イベントを display に当てて描く。次までの間（ミリ秒）を返す。null なら止める
    step(event) {
        const you = this.view.you;
        this.playSound(event);
        switch (event.type) {
        case 'deal':
            this.display = this.withState(event);
            this.picked = null;
            this.render();
            this.dealIn();
            this.toast(`第${event.round}回戦。親は${this.display.players[event.dealer].name}`);
            return STEP_MS.deal;
        case 'play': {
            const from = event.seat === you ? rectOf($(`#hand .card[data-card="${event.card}"]`)) : rectOf(this.sideEl(event.seat)?.querySelector('.s-hand'));
            const before = this.fieldRects();
            this.display = this.withState(event);
            this.render();
            this.animateTake(event.seat, event.card, event.took, from, before);
            return STEP_MS.play;
        }
        case 'draw': {
            if (!event.revealed) {
                // 山からめくった札を、まず見せる
                this.queue.unshift({ ...event, revealed: true });
                this.display = { ...this.display, flipped: event.card, stockCount: event.state.stockCount };
                this.renderField();
                return STEP_MS.reveal;
            }
            if (event.waiting) {
                this.display = this.withState(event, { flipped: event.card });
                this.render();
                return 0;
            }
            const from = rectOf($('#drawn .card'));
            const before = this.fieldRects();
            this.display = this.withState(event);
            this.render();
            this.animateTake(event.seat, event.card, event.took, from, before);
            return STEP_MS.draw;
        }
        case 'take': {
            const from = rectOf($('#drawn .card'));
            const before = this.fieldRects();
            this.display = this.withState(event);
            this.render();
            this.animateTake(event.seat, event.card, event.took, from, before);
            return STEP_MS.draw;
        }
        case 'yaku':
            this.display = this.withState(event);
            this.render();
            this.banner(`${event.seat === you ? '' : `${this.display.players[event.seat].name}に`}役：${event.yaku.map(y => y.name).join('・')}`);
            return STEP_MS.yaku;
        case 'koi':
            this.display = this.withState(event);
            this.render();
            this.banner(`${event.seat === you ? '' : `${this.display.players[event.seat].name}が`}続ける！`);
            return STEP_MS.koi;
        case 'roundEnd':
            this.shownRoundSeq = event.seq;
            this.display = this.withState(event);
            this.render();
            this.showRoundResult(event);
            this.paused = true;
            return null;
        case 'end':
            this.display = this.withState(event);
            this.render();
            this.showResult(event);
            return null;
        default:
            return 0;
        }
    }

    // 出来事の音。自分の操作は置く・取る、相手の手は notify（毎手は鳴らさず、取ったときだけ）
    playSound(event) {
        const you = this.view.you;
        switch (event.type) {
        case 'deal': return music.play('shuffle');
        case 'play': return music.play(event.seat === you ? (event.took.length ? 'capture' : 'place') : 'notify');
        case 'draw': return event.revealed ? undefined : music.play('draw');
        case 'take': return music.play(event.seat === you ? 'capture' : 'notify');
        case 'yaku': return music.play(event.seat === you ? 'gain' : 'notify');
        case 'koi': return music.play('notify');
        case 'roundEnd': return music.play(event.winner === null ? 'notify' : event.winner === you ? 'gain' : 'pay');
        case 'end': return music.play(event.winners.length > 1 ? 'notify' : event.winners.includes(you) ? 'win' : 'lose', { delay: 0.2 });
        }
    }

    // ---- ヒント ----

    showHint() {
        if ((!this.canPlay() && !this.canPick() && !this.canKoi()) || this.controller?.isOnline) return;
        const command = suggest(this.controller.game, this.view.you);
        if (!command) return;
        music.play('select');
        this.hint = { at: this.controller.game.commands.length, command };
        if (command.type === 'play') this.picked = command.card;
        if (command.type === 'koi') this.toast(command.call ? 'ここは「続ける」がおすすめ' : 'ここは「上がる」がおすすめ');
        else this.toast(command.type === 'play' && this.matchCount(command.card) === 0 ? 'この札を場に出す' : 'この札で取る');
        this.renderField();
        this.renderHand();
        this.renderActions();
    }

    // おすすめの札と操作のボタンに .recommended を付ける。盤面が進んだら消す
    markHint() {
        const can = this.canPlay() || this.canPick() || this.canKoi();
        $('#hint').hidden = Boolean(this.controller?.isOnline); // ヒントはローカル対戦だけ
        $('#hint').disabled = !can;
        document.querySelectorAll('.recommended').forEach(el => el.classList.remove('recommended'));
        const hint = this.hint;
        if (!hint || this.controller?.isOnline || hint.at !== this.controller?.game.commands.length || !can) {
            this.hint = null;
            return;
        }
        const cmd = hint.command;
        if (cmd.type === 'play') $(`#hand .card[data-card="${cmd.card}"]`)?.classList.add('recommended');
        if (cmd.type === 'play' && cmd.target !== null) $(`#field-grid .card[data-card="${cmd.target}"]`)?.classList.add('recommended');
        if (cmd.type === 'pick') $(`#field-grid .card[data-card="${cmd.target}"]`)?.classList.add('recommended');
        if (cmd.type === 'koi') $(`#actions [data-call="${cmd.call}"]`)?.classList.add('recommended');
        if (cmd.type === 'play' && cmd.target === null) $('#actions [data-act="play"]')?.classList.add('recommended');
    }

    // 配った手札を、左から順に置く
    dealIn() {
        if (reducedMotion()) return;
        document.querySelectorAll('#hand .card').forEach((el, i) => {
            el.animate([{ transform: 'translateY(-30px)', opacity: 0 }, { transform: 'none', opacity: 1 }],
                { duration: Motion.ms(260), delay: Motion.ms(i * 30), easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' });
        });
    }

    bump(el) {
        if (!el || reducedMotion()) return;
        el.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.05)', offset: 0.4 }, { transform: 'scale(1)' }], { duration: Motion.ms(320), delay: Motion.ms(380) });
    }

    // 再生が終わったあと：選んでいた札を、今できることに合わせる。終わっていれば結果を出す
    afterIdle() {
        if (!this.canPlay() || !this.view.hand.includes(this.picked)) this.picked = null;
        this.renderField();
        this.renderHand();
        this.renderActions();
        // 自分が操作できるようになったら知らせる
        const canAct = this.canPlay() || this.canPick() || this.canKoi();
        if (canAct && !this.couldAct) music.play('turn', { delay: 0.15 });
        this.couldAct = canAct;
        if (this.view.phase === 'end' && !$('#result').open) this.showResult({ scores: this.view.players.map(p => p.score), winners: this.view.winners });
    }

    // ---- 描く ----

    render() {
        if (!this.display) return;
        this.renderTop();
        const you = this.view.you;
        this.renderSide('opp-l', (you + 1) % PLAYERS);
        this.renderSide('opp-r', (you + 2) % PLAYERS);
        this.renderSide('me', you);
        this.renderField();
        this.renderHand();
        this.renderActions();
    }

    renderTop() {
        const d = this.display;
        $('#round-info').innerHTML = d.phase === 'end' ? '結果' : `第${d.round}回戦<span class="dir">全${d.rounds}回</span>`;
    }

    // 役の見込み：できている役の点と、あと1枚でできる役
    yakuInfo(seat) {
        const d = this.display;
        const mine = d.players[seat].captured;
        const theirs = d.players.filter(p => p.id !== seat).flatMap(p => p.captured);
        const yaku = calcYaku(mine);
        return { yaku, base: yaku.reduce((sum, y) => sum + y.points, 0), reach: reachYaku(mine, theirs) };
    }

    // 取った札を種類ごとにまとめた帯（重ねて、月の数字が見えるように並べる）
    stripHtml(captured, width) {
        if (captured.length === 0) return '<span class="strip-empty">取った札はまだありません</span>';
        const groups = KINDS.map(kind => ({ kind, cards: byKind(captured, kind) })).filter(group => group.cards.length > 0);
        const room = width - groups.length * 16;
        const step = Math.max(4, Math.min(14, Math.floor((room - 20) / captured.length)));
        return groups.map(({ kind, cards }) => `<span class="grp" style="--ov:${20 - step}px"><i class="grp-label">${KIND_NAMES[kind]}</i>${cards.map(id => cardHtml(id, { cls: 'mini' })).join('')}</span>`).join('');
    }

    renderSide(which, seat) {
        const d = this.display;
        const p = d.players[seat];
        const el = $(`#${which}`);
        const active = d.phase !== 'end' && d.turn === seat;
        const info = this.yakuInfo(seat);
        const reach = info.reach.map(y => y.name);
        const reachText = reach.length > 2 ? `${reach.slice(0, 2).join('・')} ほか${reach.length - 2}` : reach.join('・');
        el.dataset.seat = seat;
        el.className = `side ${which === 'me' ? 'me' : 'opp'} ${active ? 'active' : ''}`;
        const width = Math.max(110, (el.clientWidth || (which === 'me' ? 340 : 170)) - 22);
        el.innerHTML = `<div class="s-head"><span class="s-name">${escapeHtml(p.name)}</span>
            ${d.dealer === seat ? '<span class="badge">親</span>' : ''}${p.koi > 0 ? '<span class="badge koi">続行中</span>' : ''}
            <span class="s-hand">${which !== 'me' ? `手札${p.handCount}` : ''}</span>
            ${active && which !== 'me' && d.phase !== 'end' ? '<span class="thinking" aria-label="考えています"><i></i><i></i><i></i></span>' : ''}
            <span class="total" title="合計の点">${p.score}点</span></div>
            <button type="button" class="strip" aria-label="${escapeHtml(p.name)}の取った札と役を見る">${this.stripHtml(p.captured, width)}</button>
            <button type="button" class="y-line"><b class="y-now ${info.base > 0 ? 'on' : ''}">${info.base > 0 ? `役 ${info.base}点` : '役なし'}</b>${reachText ? `<span class="y-reach">あと1枚：${reachText}</span>` : ''}</button>`;
    }

    // 場：山と、めくった札、場の札
    renderField() {
        const d = this.display;
        if (!d) return;
        const cards = d.field;
        const { cols, rows } = this.fieldShape(cards.length);
        $('#field').style.setProperty('--cols', cols);
        $('#field').style.setProperty('--rows', rows);
        const month = this.picked !== null && this.canPlay() ? monthOf(this.picked) : null;
        const targets = this.canPick() ? this.view.pending.targets : null;
        const matchIds = targets ?? (month === null ? [] : cards.filter(id => monthOf(id) === month));
        const choosing = (targets && targets.length === 2) || matchIds.length === 2;
        $('#stock').innerHTML = `<div class="stock-card">${backHtml()}<b class="stock-count">${d.stockCount}</b></div>`;
        $('#drawn').innerHTML = d.flipped === null ? '' : cardHtml(d.flipped, { cls: 'drawn' });
        $('#field-grid').innerHTML = cards.map(id => cardHtml(id, { cls: `${matchIds.includes(id) ? 'match' : ''} ${matchIds.includes(id) && choosing ? 'choose' : ''}` })).join('');
        $('#field-grid').classList.toggle('picking', matchIds.length > 0);
    }

    // 場の札の並べ方：札が一番大きくなる列数を選ぶ（山の列を足した幅と、行数を含めた高さに収める）
    fieldShape(count) {
        const box = $('#field');
        const width = box.clientWidth || 340;
        const height = box.clientHeight || 260;
        const gap = 5;
        let best = { cols: 6, rows: Math.max(1, Math.ceil(count / 6)), size: 0 };
        for (let cols = 4; cols <= 9; cols++) {
            const rows = Math.max(1, Math.ceil(count / cols));
            const size = Math.min(58, (width - (cols - 1) * gap - 8) / (cols + 1), (height - (rows - 1) * gap) / rows / 1.6);
            if (size > best.size + 0.5) best = { cols, rows, size };
        }
        return best;
    }

    renderHand() {
        const d = this.display;
        if (!d) return;
        const playing = this.canPlay();
        $('#hand').className = `hand ${playing ? 'playable' : ''}`;
        $('#hand').innerHTML = d.hand.map(card => cardHtml(card, { cls: card === this.picked && playing ? 'picked' : '' })).join('');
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
        if (!view || !this.display) return;
        let html = '';
        if (this.canPlay()) {
            if (this.picked === null) html = '<span class="act-label muted">出す手札を選ぶ</span>';
            else if (this.matchCount(this.picked) === 2) html = `${cardHtml(this.picked, { cls: 'tiny' })}<span class="act-label">取る札を、光る場の札から選ぶ</span>`;
            else if (this.matchCount(this.picked) === 0) html = `${cardHtml(this.picked, { cls: 'tiny' })}<span class="act-label muted">同じ月がない</span><button class="btn primary" data-act="play">場に置く</button>`;
            else html = `${cardHtml(this.picked, { cls: 'tiny' })}<button class="btn primary" data-act="play">出す</button>`;
        } else if (this.canPick()) {
            html = `${cardHtml(view.pending.card, { cls: 'tiny' })}<span class="act-label">取る札を、光る場の札から選ぶ</span>`;
        } else if (this.canKoi()) {
            // 押したら実際にもらう点（2倍を含む）
            const { points } = finalPoints(this.yakuInfo(view.you).base, view.players.some(p => p.id !== view.you && p.koi > 0));
            html = `<button class="btn secondary" data-act="koi" data-call="true">続ける</button><button class="btn primary" data-act="koi" data-call="false">上がる（${points}点）</button>`;
        } else if (this.idle() && view.phase !== 'end') {
            html = `<span class="act-label muted">${escapeHtml(view.players[view.turn].name)}の番</span>`;
        }
        $('#actions').innerHTML = html;
        this.markHint();
    }

    // ---- ダイアログ ----

    // 取った札と役：できている役・あと1枚の役（必要な札）・取った札の一覧
    showYakuDialog(seat) {
        const d = this.display;
        if (!d || !Number.isInteger(seat) || !d.players[seat]) return;
        const p = d.players[seat];
        const info = this.yakuInfo(seat);
        const sm = (id, cls = '') => cardHtml(id, { cls: `sm ${cls}` });
        // 候補の札が、今どこにあるか（場か、自分の手札）
        const where = (id) => (d.field.includes(id) ? '場' : seat === d.you && d.hand.includes(id) ? '手' : '');
        $('#yaku-title').textContent = `${seat === d.you ? 'あなた' : p.name}の取った札`;
        const done = info.yaku.length
            ? info.yaku.map(y => `<div class="y-row"><span class="y-name"><b>${y.name}</b><i>${y.points}点</i></span><span class="y-cards">${y.cards.map(id => sm(id)).join('')}</span></div>`).join('')
            : '<p class="muted">できている役はまだありません</p>';
        const reach = info.reach.length
            ? info.reach.map(y => `<div class="y-row"><span class="y-name"><b>${y.name}</b><i>あと1枚</i></span><span class="y-cards">${y.cards.map(id => `<span class="cand">${sm(id, where(id) ? 'in-field' : '')}${where(id) ? `<em>${where(id)}</em>` : ''}</span>`).join('')}</span></div>`).join('')
            : '<p class="muted">あと1枚でできる役はありません</p>';
        const groups = KINDS.map(kind => {
            const cards = byKind(p.captured, kind);
            return cards.length ? `<div class="y-row"><span class="y-name"><b>${KIND_NAMES[kind]}</b><i>${cards.length}枚</i></span><span class="y-cards wrap">${cards.map(id => sm(id)).join('')}</span></div>` : '';
        }).join('');
        $('#yaku-body').innerHTML = `<h3>できている役${info.base ? `（合計 ${info.base}点）` : ''}</h3>${done}
            <h3>あと1枚でできる役</h3>${reach}<p class="note">「場」は今、場にある札、「手」は自分の手札にある札です。印のない札は、山か相手の手札にあります。</p>
            <h3>取った札（${p.captured.length}枚）</h3>${groups || '<p class="muted">まだありません</p>'}`;
        $('#yaku-dialog').showModal();
    }

    // 回の結果に、役を作った札を小さく並べる
    cardsRow(cards) {
        return cards?.length ? `<span class="r-cards">${cards.map(id => cardHtml(id, { cls: 'xs' })).join('')}</span>` : '';
    }

    showRoundResult(event) {
        const players = this.display.players;
        const you = this.view.you;
        const nameOf = (seat) => (seat === you ? 'あなた' : players[seat].name);
        $('#round-title').textContent = `第${event.round}回戦の結果`;
        let body;
        if (event.winner === null) {
            body = `<p class="r-line">${event.specials ? '手四が2人以上いるので、流れ' : '流れ（だれも上がりませんでした）'}</p>`;
        } else if (event.reason === 'agari') {
            const lines = event.yaku.map(y => `<li><span>${y.name}</span><b>${y.points}点</b>${this.cardsRow(y.cards)}</li>`).join('');
            const parts = [event.seven ? '7点以上で2倍' : '', event.koiBack ? '続けた人がいて2倍' : ''].filter(Boolean);
            body = `<p class="r-line"><b>${escapeHtml(nameOf(event.winner))}</b>の上がり</p><ul class="r-yaku">${lines}</ul>
                <p class="r-total">合計 ${event.base}点${parts.length ? `（${parts.join('・')}）` : ''} ＝ <b>${event.points}点</b></p>`;
        } else {
            body = `<p class="r-line"><b>${escapeHtml(nameOf(event.winner))}</b>の${SPECIAL_NAMES[event.reason]}：<b>${event.points}点</b></p>${this.cardsRow(event.shown)}`;
        }
        const board = players.map((p, seat) => `<li class="${seat === you ? 'mine' : ''}"><span class="r-name">${escapeHtml(nameOf(seat))}</span><span class="r-plus">${event.added[seat] > 0 ? `+${event.added[seat]}` : ''}</span><b class="r-score">${event.scores[seat]}</b></li>`).join('');
        $('#round-body').innerHTML = `${body}<ol class="result-list">${board}</ol>`;
        $('#next-round').textContent = this.queue[0]?.type === 'end' ? '結果へ' : '次へ';
        $('#round-result').showModal();
    }

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id はシードから作る（同じ対戦を2回数えない）
    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || !view || view.phase !== 'end') return;
        const id = `${GAME}-${controller.game.options.seed}`;
        if (this.recordedId === id) return;
        this.recordedId = id;
        recordResult({ game: GAME, id, outcome: outcomeFromWinners(view.winners, view.you, view.players.length) });
    }

    showResult({ scores, winners }) {
        if (this.lookedAt && this.lookedAt === this.controller) return; // 盤を見ている間は、出し直さない
        this.recordLocalResult(this.view);
        if ($('#result').open) return;
        const players = this.view.players;
        const you = this.view.you;
        const youWon = winners.includes(you);
        $('#result-title').textContent = winners.length > 1 && winners.length === players.length ? '引き分け' : youWon ? (winners.length > 1 ? '同点で1位' : 'あなたの勝ち') : `${winners.map(i => players[i].name).join('と')}の勝ち`;
        const order = [...players.keys()].sort((a, b) => scores[b] - scores[a]);
        $('#result-list').innerHTML = order.map(seat => `<li class="${winners.includes(seat) ? 'winner' : ''} ${seat === you ? 'mine' : ''}">
            <span class="r-name">${escapeHtml(seat === you ? 'あなた' : players[seat].name)}</span><b class="r-score">${scores[seat]}点</b></li>`).join('');
        $('#result').showModal();
    }

    banner(text) {
        const el = $('#banner');
        el.textContent = text;
        el.classList.add('show');
        clearTimeout(this.bannerTimer);
        this.bannerTimer = setTimeout(() => el.classList.remove('show'), STEP_MS.yaku - 100);
    }

    toast(message) {
        const el = $('#toast');
        el.textContent = message;
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 1800);
    }
}
