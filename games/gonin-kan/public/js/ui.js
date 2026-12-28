/**
 * 画面（タイトル・ゲーム・ラウンドの結果・最後の結果・履歴・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 届いたイベントを順に再生して見せる（各イベントには、その時点の全員に見せてよい状態が付いている）
 * 自分の手札は、配る・出すのイベントで追いかける（再生の途中では、ビューの手札より遅れている）
 * 席は、自分を下にして、ほかの人を手番の順に左から並べる
 */

import {
    PLAYERS, SUITS, JOKER, RULES, ROUND_CHOICES, SUIT_NAMES, WIN_FACES, FACES_TOTAL,
    leadSuitOf, rankLabel, suitOf, normalizeRules, normalizeRounds
} from './game.js';
import { LEVELS, normalizeLevel, suggest } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { renderHelpPictures } from './help-pictures.js';
import { symbolsSvg, suitIcon, cardHtml, backHtml } from './art.js';
import { fly, rectOf, reducedMotion } from './animator.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'gonin-kan';
const SETTINGS_KEY = 'gonin-kan.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3', 'CPU4'];
// 再生の間（ミリ秒）
const STEP_MS = { deal: 650, play: 420, reveal: 1100, trick: 800, sweep: 520 };
const BANNER_MS = 1100;
const TRUMP_COLOR = { S: 'black', C: 'black', H: 'red', D: 'red' };

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const suitWord = (suit) => SUIT_NAMES[suit];
const suitHtml = (suit) => suitIcon(suit);
// 札の短い表記（色つき）。例：♥A
const cardChip = (card) => (card === JOKER ? '<span class="chip-card joker">ジョーカー</span>'
    : `<span class="chip-card ${TRUMP_COLOR[suitOf(card)]}">${suitIcon(suitOf(card))}${rankLabel(card)}</span>`);

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = loadJson(key, {});
        return { level: normalizeLevel(saved.level), rounds: normalizeRounds(saved.rounds), rules: normalizeRules(saved.rules) };
    } catch {
        return { level: 'normal', rounds: normalizeRounds(), rules: normalizeRules() };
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
        this.paused = false;    // ラウンドの結果を見ている間は、再生を止める
        this.held = false;      // 遊び方・履歴を開いている間は、再生と CPU を止める（端末内の対戦だけ）
        this.lastTrick = null;  // 画面で流し終えた、直前のトリック（出した札と取った人）
        this.lastSeq = 0;
        this.picked = null;     // 出すために選んだ札
        this.jokerSuit = null;  // ジョーカーで始めるときに選んだマーク
        const onOff = [{ value: 'on', label: 'あり' }, { value: 'off', label: 'なし' }];
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）。部屋の設定で、ラウンドの数・ルール・CPU の強さを選ぶ
        this.online = new NetplayLobby({
            title: 'ゴニンカン',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 700,
            minPlayers: PLAYERS,
            maxPlayers: PLAYERS,
            settings: [
                { key: 'rounds', label: 'ラウンド', options: ROUND_CHOICES.map(n => ({ value: String(n), label: `${n}回` })) },
                ...Object.entries(RULES).map(([key, { label }]) => ({ key, label, options: onOff })),
                { key: 'level', label: 'CPU の強さ', options: Object.entries(LEVELS).map(([value, label]) => ({ value, label })) }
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
        this.resetPicks();
        this.queue = [];
        this.paused = false;
        this.held = false;
        this.couldAct = false;
        this.display = null;
        this.view = this.controller.getView();
        this.lastSeq = this.view.events.at(-1)?.seq ?? 0; // 始めた時点までの出来事は再生しない
        this.display = this.fromView(this.view);
        const done = this.view.history.at(-1);
        this.lastTrick = done ? { plays: done.plays, winner: done.winner } : null;
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.render();
        this.dealIn();
        this.afterIdle();
        if (!this.controller.isOnline) this.controller.scheduleCpu();
    }

    resetPicks() {
        this.picked = null;
        this.jokerSuit = null;
    }

    // オンライン対戦は、確かめてから部屋を出る（抜けた席は CPU が引き継ぐ）
    goHome() {
        if (this.controller?.isOnline) return this.online.confirmLeave();
        this.showTitle();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const { rounds, rules, level } = this.settings;
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, ...CPU_NAMES.map(name => ({ name, isCPU: true }))];
        this.startGame({ players, options: { rounds, rules: { ...rules } }, level });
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
        this.lastRound = null;
        this.lastTrick = null;
        this.held = false;
        clearTimeout(this.timer);
        this.timer = null;
        ['#help', '#round-result', '#result', '#log-dialog'].forEach(id => { if ($(id).open) $(id).close(); });
    }

    // ---- 固定の部品 ----

    bindStatic() {
        const choose = (id, attr, apply) => $(id).addEventListener('click', (event) => {
            const button = event.target.closest(`button[${attr}]`);
            if (!button) return;
            apply(button);
            saveSettings(this.settings);
            this.renderSetup();
        });
        choose('#level', 'data-level', (b) => { this.settings.level = normalizeLevel(b.dataset.level); });
        choose('#rounds', 'data-rounds', (b) => { this.settings.rounds = normalizeRounds(b.dataset.rounds); });
        choose('#rules', 'data-rule', (b) => { this.settings.rules[b.dataset.rule] = !this.settings.rules[b.dataset.rule]; });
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
        $('#open-help-game').addEventListener('click', () => {
            $('#help').showModal();
            this.updatePause();
        });
        $('#open-log').addEventListener('click', () => {
            this.showLog();
            this.updatePause();
        });
        ['#help', '#log-dialog'].forEach(id => $(id).addEventListener('close', () => this.updatePause()));
        // 「次へ」でも、Esc や「戻る」でも、窓が閉じたら1回だけ先へ進める
        $('#next-round').addEventListener('click', () => $('#round-result').close());
        $('#round-result').addEventListener('close', () => {
            if ($('#round-result').open || !this.controller || !this.paused) return;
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
            if (card) this.pickCard(card.dataset.card);
        });
        $('#center').addEventListener('click', (event) => this.centerClick(event));
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (!button || button.disabled) return;
            this.act(button.dataset.act);
        });

        // 長押しでメニューが出ないようにする
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    renderSetup() {
        const s = this.settings;
        const segment = (attr, value, label, on) => `<button data-${attr}="${value}" role="radio" aria-checked="${on}" class="${on ? 'on' : ''}">${label}</button>`;
        $('#level').innerHTML = Object.entries(LEVELS).map(([key, label]) => segment('level', key, label, key === s.level)).join('');
        $('#rounds').innerHTML = ROUND_CHOICES.map(n => segment('rounds', n, `${n}回`, n === s.rounds)).join('');
        $('#rules').innerHTML = Object.entries(RULES).map(([key, { label }]) =>
            `<button type="button" class="chip" data-rule="${key}" aria-pressed="${s.rules[key]}">${label}</button>`).join('');
    }

    renderTitleArt() {
        $('#title-art').innerHTML = ['AC', 'KC', JOKER, 'TD', 'QS'].map((card, i) => cardHtml(card, { cls: `fan fan-${i}` })).join('');
    }

    // ---- 操作 ----

    idle() {
        return this.queue.length === 0 && this.timer === null && !this.stepping && !this.paused;
    }

    canPlay() {
        const view = this.view;
        return !!view && this.idle() && view.phase === 'play' && view.turn === view.you;
    }

    leading() {
        return this.view.trick.length === 0;
    }

    pickCard(card) {
        if (!this.canPlay()) return;
        if (!this.view.legal.includes(card)) {
            music.play('error');
            this.toast(this.illegalReason(card));
            return;
        }
        // 選んだ札をもう一度押したら出す
        if (this.picked === card) return this.act('play');
        music.play('select');
        this.picked = card;
        if (card !== JOKER) this.jokerSuit = null;
        this.render();
    }

    // 出せない札を押したときの理由
    illegalReason(card) {
        const { hand, trick } = this.view;
        if (hand.includes(JOKER) && hand.length <= 2 && card !== JOKER) return 'ジョーカーは、9回目までに出します';
        if (card === JOKER) return '最初のトリックは、ジョーカーで始められません';
        return `${suitWord(leadSuitOf(trick))}を出してください`;
    }

    act(act) {
        if (act === 'play' && this.canPlay() && this.picked) {
            const card = this.picked;
            if (card === JOKER && this.leading() && !this.jokerSuit) {
                music.play('error');
                this.toast('出させるマークを選んでください');
                return;
            }
            const suit = card === JOKER && this.leading() ? this.jokerSuit : undefined;
            this.picked = null;
            this.jokerSuit = null;
            this.controller?.send(suit ? { type: 'play', card, suit } : { type: 'play', card });
        }
    }

    // 場の中の操作（ジョーカーのマーク）
    centerClick(event) {
        const button = event.target.closest('button');
        if (!button || button.dataset.jokerSuit === undefined || !this.canPlay()) return;
        this.jokerSuit = button.dataset.jokerSuit;
        music.play('select');
        this.renderCenter();
        this.renderActions();
    }

    // ---- 再生 ----

    // 端末内の対戦：遊び方・履歴を開いている間は、再生と CPU を止め、閉じたら続きから進める（オンラインは止めない）
    updatePause() {
        const controller = this.controller;
        const held = Boolean(controller) && !controller.isOnline && ($('#help').open || $('#log-dialog').open);
        if (held === this.held) return;
        this.held = held;
        if (held) {
            clearTimeout(this.timer);
            this.timer = null;
            controller.pause();
            return;
        }
        if (!controller) return;
        controller.resume();
        if (!this.paused && this.timer === null) this.pump();
    }

    onUpdate() {
        if (!this.controller) return;
        this.view = this.controller.getView();
        // 結果の窓が出る前に戻っても残るように、終局を受け取った時点で記録する
        this.recordLocalResult(this.view);
        const fresh = this.view.events.filter(e => e.seq > this.lastSeq);
        this.lastSeq = this.view.events.at(-1)?.seq ?? this.lastSeq;
        this.queue.push(...fresh);
        if (this.timer === null && !this.paused && !this.held) this.pump();
    }

    // イベントを1つ再生し、間を置いて次へ。なくなったらビューにそろえる
    pump() {
        this.timer = null;
        if (!this.controller || this.paused || this.held) return;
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
        return { ...structuredClone(view), winner: null };
    }

    // イベントの状態に、画面で追いかける自分の手札などを足す
    withState(event, change = {}) {
        const d = this.display;
        return { ...structuredClone(event.state), you: this.view.you, hand: d.hand, youKankei: d.youKankei, partner: d.partner, winner: null, ...change };
    }

    nameOf(seat) {
        return seat === this.view.you ? 'あなた' : this.view.players[seat].name;
    }

    // イベントを display に当てて描く。次までの間（ミリ秒）を返す。null なら止める
    step(event) {
        const you = this.view.you;
        this.playSound(event);
        switch (event.type) {
        case 'deal':
            this.display = this.withState(event, { hand: event.hand, youKankei: event.youKankei, partner: event.partner });
            this.resetPicks();
            this.lastTrick = null;
            this.render();
            this.dealIn();
            this.banner(`第${event.state.round}ラウンド　切り札 ${suitWord(event.state.trump)}`);
            return STEP_MS.deal;
        case 'lead':
            this.display = this.withState(event);
            this.render();
            return 0;
        case 'play': {
            const from = event.seat === you ? rectOf($(`#hand .card[data-card="${event.card}"]`)) : rectOf(this.seatEl(event.seat));
            const hand = event.seat === you ? this.display.hand.filter(c => c !== event.card) : this.display.hand;
            this.display = this.withState(event, { hand });
            this.render();
            const target = $(`#center .card[data-card="${event.card}"]`);
            fly(cardHtml(event.card), from, rectOf(target), { hide: target, size: rectOf(target) });
            return STEP_MS.play;
        }
        case 'reveal':
            this.display = this.withState(event);
            this.render();
            this.banner(`${this.nameOf(event.seat)}は関係`);
            return STEP_MS.reveal;
        case 'trick':
            // 5枚を見せたまま、取る札を光らせる。続けて取った人へ集める
            this.display.winner = event.cards.find(t => t.seat === event.winner).card;
            this.renderCenter();
            this.lastTrick = { plays: event.cards, winner: event.winner };
            this.queue.unshift({ type: 'sweep', winner: event.winner, state: event.state });
            return STEP_MS.trick;
        case 'sweep': {
            const rects = [...document.querySelectorAll('#center .card')].map(el => ({ card: el.dataset.card, rect: rectOf(el) }));
            this.display = this.withState(event, { trick: [] });
            this.render();
            const to = rectOf(this.seatEl(event.winner));
            rects.forEach(({ card, rect }, i) => fly(cardHtml(card), rect, to, { delay: i * 40 }));
            this.bump(this.seatEl(event.winner));
            return STEP_MS.sweep;
        }
        case 'roundEnd':
            this.display = this.withState(event, { hand: [] });
            this.render();
            if (this.queue[0]?.type === 'end') {
                this.lastRound = event; // 最後の回の点は、終わりの画面に添える
                return 0;
            }
            this.showRoundResult(event);
            this.paused = true;
            return null;
        case 'end':
            this.display = this.withState(event, { hand: [] });
            this.render();
            this.showResult(event);
            return null;
        default:
            return 0;
        }
    }

    // 出来事の音。自分の操作は select・place、ほかの人の動きは notify
    playSound(event) {
        const you = this.view.you;
        switch (event.type) {
        case 'deal': return music.play('shuffle');
        case 'play': return music.play(event.seat === you ? 'place' : 'notify');
        case 'reveal': return music.play('notify');
        case 'trick':
            if (event.winner === you) music.play(event.faces > 0 ? 'gain' : 'capture', { delay: 0.15 });
            return;
        case 'roundEnd': return music.play(event.added[you] > 0 ? 'gain' : 'pay');
        case 'end': return music.play(event.winners.includes(you) ? 'win' : 'lose');
        }
    }

    // ---- ヒント ----

    showHint() {
        if (!this.canAct() || this.controller?.isOnline) return;
        const command = suggest(this.controller.game, this.view.you);
        if (!command) return;
        music.play('select');
        this.hint = { at: this.controller.game.commands.length, command };
        this.picked = command.card;
        this.jokerSuit = command.suit ?? null;
        this.render();
    }

    canAct() {
        return this.canPlay();
    }

    // おすすめの札と操作のボタンに .recommended を付ける。盤面が進んだら消す
    markHint() {
        const can = this.canAct();
        $('#hint').hidden = Boolean(this.controller?.isOnline); // ヒントはローカル対戦だけ
        $('#hint').disabled = !can;
        document.querySelectorAll('.recommended').forEach(el => el.classList.remove('recommended'));
        const hint = this.hint;
        if (!hint || this.controller?.isOnline || hint.at !== this.controller?.game.commands.length || !can) {
            this.hint = null;
            return;
        }
        $(`#hand .card[data-card="${hint.command.card}"]`)?.classList.add('recommended');
        $(`#center [data-joker-suit="${hint.command.suit}"]`)?.classList.add('recommended');
        $('#actions [data-act="play"]')?.classList.add('recommended');
    }

    // 席の要素（自分は自分の欄）
    seatEl(seat) {
        return seat === this.view.you ? $('#me') : $(`.seat[data-seat="${seat}"]`);
    }

    // 配った手札を、左から順に置く
    dealIn() {
        if (reducedMotion()) return;
        document.querySelectorAll('#hand .card').forEach((el, i) => {
            el.animate([{ transform: 'translateY(-30px)', opacity: 0 }, { transform: 'none', opacity: 1 }],
                { duration: Motion.ms(260), delay: Motion.ms(i * 25), easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' });
        });
    }

    bump(el) {
        if (!el || reducedMotion()) return;
        el.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.06)', offset: 0.4 }, { transform: 'scale(1)' }], { duration: Motion.ms(320), delay: Motion.ms(380) });
    }

    banner(text, cls = '') {
        const el = $('#banner');
        el.textContent = text;
        el.className = `banner ${cls}`;
        void el.offsetWidth; // 動きをやり直す
        el.classList.add('show');
        clearTimeout(this.bannerTimer);
        this.bannerTimer = setTimeout(() => el.classList.remove('show'), BANNER_MS);
    }

    // 再生が終わったあと：選んでいた札を、今できることに合わせる。終わっていれば結果を出す
    afterIdle() {
        const view = this.view;
        if (!this.canPlay() || !view.legal.includes(this.picked)) {
            this.picked = null;
            this.jokerSuit = null;
        }
        // 出せる札が1枚だけなら、選んだ状態にしておく（ジョーカーで始めるときは、マークも選ぶので除く）
        if (this.canPlay() && view.legal.length === 1 && !(view.legal[0] === JOKER && this.leading())) this.picked = view.legal[0];
        this.render();
        // 自分が操作できるようになったら知らせる
        const canAct = this.canAct();
        if (canAct && !this.couldAct) music.play('turn', { delay: 0.15 });
        this.couldAct = canAct;
        if (view.phase === 'end' && !$('#result').open) this.showResult({ scores: view.players.map(p => p.score), winners: view.winners });
    }

    // ---- 描く ----

    render() {
        if (!this.display) return;
        this.renderTop();
        this.renderSeats();
        this.renderContract();
        this.renderCenter();
        this.renderMe();
        this.renderHand();
        this.renderActions();
    }

    renderTop() {
        const d = this.display;
        $('#round-info').textContent = d.phase === 'end' ? '結果' : `ラウンド ${d.round}/${d.rounds}`;
    }

    // 関係の札。わかった人と、自分が関係のとき自分と相方（自分にだけ見える。印は薄く）
    roleBadge(seat, short = false) {
        const d = this.display;
        if (d.revealed.includes(seat)) return '<span class="badge kan">関係</span>';
        if (d.phase === 'play' && d.youKankei && (seat === d.you || seat === d.partner)) return `<span class="badge kan secret" title="あなたにだけ見えています">${short ? '関係' : '関係（秘密）'}</span>`;
        return '';
    }

    // 席の様子（考え中）
    statusHtml(p) {
        const d = this.display;
        if (d.phase === 'play' && d.turn === p.id && p.id !== this.view.you) return '<span class="thinking" aria-label="考えています"><i></i><i></i><i></i></span>';
        return '';
    }

    renderSeats() {
        const d = this.display;
        const you = this.view.you;
        const others = Array.from({ length: PLAYERS - 1 }, (_, i) => d.players[(you + 1 + i) % PLAYERS]);
        $('#seats').innerHTML = others.map(p => {
            const active = d.phase === 'play' && d.turn === p.id;
            return `<div class="seat ${active ? 'active' : ''}" data-seat="${p.id}">
                <div class="s-line"><span class="s-name">${escapeHtml(p.name)}</span>${this.roleBadge(p.id, true)}${this.statusHtml(p)}</div>
                <div class="s-line"><span class="s-count" title="手札">${p.count}</span>${d.phase === 'play' || d.phase === 'end' ? `<span class="s-faces" title="取った点札">${p.faces}</span>` : ''}<span class="s-score">${p.score}点</span></div>
            </div>`;
        }).join('');
    }

    // 場の上の1行：自分の立場と、関係が取った点札の数（2人ともわかっているとき）
    renderContract() {
        const d = this.display;
        const known = d.youKankei ? [d.you, d.partner] : d.revealed.length >= 2 ? d.revealed : null;
        const role = d.youKankei
            ? `<span class="c-item"><b>あなたは関係</b> 相方は <b>${escapeHtml(this.nameOf(d.partner))}</b></span>`
            : '<span class="c-item"><b>あなたは無関係</b></span>';
        const side = known ? `<span class="c-item"><span class="c-label">関係の点札</span><b>${known.reduce((s, x) => s + d.players[x].faces, 0)}</b>/${WIN_FACES}</span>`
            : `<span class="c-item"><span class="c-label">関係</span>${d.revealed.length}/2人 わかった</span>`;
        $('#contract').innerHTML = d.phase === 'end' ? '' : `<span class="c-item"><span class="c-label">切り札</span>${suitHtml(d.trump)}</span>${role}${side}`;
    }

    // 場の真ん中：ジョーカーのマークの選び方・出されたトリック
    renderCenter() {
        $('#center').innerHTML = this.canPlay() && this.picked === JOKER && this.leading() ? this.jokerPanelHtml() : this.trickHtml();
    }

    jokerPanelHtml() {
        const suits = SUITS.map(s => `<button type="button" data-joker-suit="${s}" aria-pressed="${s === this.jokerSuit}" aria-label="${suitWord(s)}" class="suit-btn ${TRUMP_COLOR[s]} ${s === this.jokerSuit ? 'on' : ''}">${suitIcon(s)}</button>`).join('');
        return `<div class="panel"><div class="panel-title">ジョーカーで、出させるマーク</div><div class="bid-suits" role="radiogroup" aria-label="出させるマーク">${suits}</div></div>`;
    }

    trickHtml() {
        const d = this.display;
        if (d.trick.length === 0) {
            if (d.phase === 'play' && d.turn !== null) return `<div class="center-note"><b>${escapeHtml(this.nameOf(d.turn))}</b>から始めます</div>`;
            return '';
        }
        const lead = leadSuitOf(d.trick);
        return `<div class="trick">${d.trick.map((t, i) => `<div class="slot">
            ${cardHtml(t.card, { cls: t.card === d.winner ? 'winning' : '' })}
            <span class="slot-name">${escapeHtml(this.nameOf(t.seat))}</span>
            ${i === 0 && t.card === JOKER ? `<span class="slot-suit">${suitIcon(t.suit)}</span>` : ''}
        </div>`).join('')}</div>${d.trick[0].card !== JOKER ? '' : `<div class="center-note">${suitIcon(lead)} を出す</div>`}`;
    }

    renderMe() {
        const d = this.display;
        const me = d.players[this.view.you];
        $('#me').className = `me ${d.phase === 'play' && d.turn === me.id ? 'active' : ''}`;
        $('#me').innerHTML = `<span class="me-name">${escapeHtml(me.name)}</span>${this.roleBadge(me.id)}
            ${d.phase === 'play' || d.phase === 'end' ? `<span class="s-faces" title="取った点札">${me.faces}</span>` : ''}
            <span class="s-score">${me.score}点</span>`;
    }

    renderHand() {
        const d = this.display;
        if (!d) return;
        const playing = this.canPlay();
        const legal = playing ? this.view.legal : null;
        const hand = d.hand;
        // 7枚までの段に、同じくらいの枚数ずつ並べる
        const rows = Math.max(1, Math.ceil(hand.length / 7));
        const per = Math.ceil(hand.length / rows);
        const cardOf = (card) => {
            const cls = [legal && !legal.includes(card) ? 'disabled' : '', card === this.picked ? 'picked' : ''].join(' ');
            return cardHtml(card, { cls, attrs: playing ? 'role="button"' : '' });
        };
        $('#hand').className = `hand ${playing ? 'playable' : ''}`;
        $('#hand').innerHTML = Array.from({ length: rows }, (_, r) =>
            `<div class="hand-row">${hand.slice(r * per, (r + 1) * per).map(cardOf).join('')}</div>`).join('');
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
        const d = this.display;
        if (!view || !d) return;
        let html = '';
        const label = (text, cls = '') => `<span class="act-label ${cls}">${text}</span>`;
        if (this.canPlay()) {
            let text = '出す札を選ぶ';
            let cls = 'muted';
            if (this.picked) {
                const needSuit = this.picked === JOKER && this.leading() && !this.jokerSuit;
                text = needSuit ? '出させるマークを選ぶ' : `${cardChip(this.picked)} を出す`;
                cls = needSuit ? 'warn' : '';
            }
            html = `${label(text, cls)}<div class="act-buttons">
                <button class="btn primary" data-act="play" ${this.picked && !(this.picked === JOKER && this.leading() && !this.jokerSuit) ? '' : 'disabled'}>出す</button></div>`;
        } else if (this.idle() && view.phase !== 'end') {
            html = label(`${escapeHtml(view.players[view.turn]?.name ?? '')}の番`, 'muted');
        }
        $('#actions').innerHTML = html;
        this.markHint();
    }

    // ---- ダイアログ ----

    // 直前のトリック：だれが何を出して、だれが取ったか（出された札だけ。関係は出さない）
    lastTrickHtml() {
        const trick = this.lastTrick;
        if (!trick) return '';
        const slots = trick.plays.map((t, i) => `<div class="slot">
            ${cardHtml(t.card, { cls: t.seat === trick.winner ? 'winning' : '' })}
            <span class="slot-name">${escapeHtml(this.nameOf(t.seat))}</span>
            ${i === 0 && t.card === JOKER ? `<span class="slot-suit">${suitIcon(t.suit)}</span>` : ''}
        </div>`).join('');
        return `<h3>前のトリック</h3><div class="trick">${slots}</div>
            <p class="note"><b>${escapeHtml(this.nameOf(trick.winner))}</b>が取りました</p>`;
    }

    showLog() {
        $('#last-trick').innerHTML = this.lastTrickHtml();
        const logs = this.view?.logs ?? [];
        $('#log').innerHTML = logs.map(text => `<li class="${/^第\d+ラウンド/.test(text) ? 'head' : ''}">${escapeHtml(text)}</li>`).join('');
        $('#log-dialog').showModal();
        $('#log').scrollTop = $('#log').scrollHeight;
    }

    showRoundResult(event) {
        const players = this.view.players;
        const you = this.view.you;
        $('#round-title').textContent = `第${event.round}ラウンドの結果`;
        const order = [...players.keys()].sort((a, b) => event.added[b] - event.added[a]);
        $('#round-list').innerHTML = order.map(seat => {
            const kankei = event.kankei.includes(seat);
            return `<li class="${seat === you ? 'mine' : ''}">
                <span class="r-name">${escapeHtml(players[seat].name)}</span><span class="r-tag ${kankei ? 'nap' : ''}">${kankei ? '関係' : '無関係'}</span>
                <span class="r-faces" title="取った点札">${event.faces[seat]}枚</span>
                <span class="r-plus ${event.added[seat] < 0 ? 'minus' : ''}">${event.added[seat] > 0 ? '+' : ''}${event.added[seat]}</span>
                <b class="r-score">${event.scores[seat]}</b></li>`;
        }).join('');
        $('#round-note').innerHTML = this.roundNoteHtml(event);
        $('#round-result').showModal();
    }

    roundNoteHtml(event, who = '') {
        const bonus = event.skunk ? '（スコンク）' : event.reverse ? '（逆スコンク）' : '';
        return `関係${who}は点札 ${event.side}/${FACES_TOTAL}枚（${WIN_FACES}枚で勝ち）。<b>関係の${event.win ? '勝ち' : '負け'}${bonus}</b>`;
    }

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id はシードから作る（同じ対戦を2回数えない）
    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || !view || !(view.phase === 'end')) return;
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
        $('#result-title').textContent = youWon ? (winners.length > 1 ? (winners.length === players.length ? '引き分け' : '同点で勝ち') : 'あなたの勝ち') : `${winners.map(id => players[id].name).join('と')}の勝ち`;
        // 最後の回は、ラウンドの結果の窓を出さないので、ここに同じ文を添える
        const last = this.lastRound ?? this.view.events.filter(e => e.type === 'roundEnd').at(-1);
        $('#result-note').innerHTML = last
            ? this.roundNoteHtml(last, `（${last.kankei.map(seat => escapeHtml(players[seat].name)).join('・')}）`) : '';
        const order = [...players.keys()].sort((a, b) => scores[b] - scores[a]);
        $('#result-list').innerHTML = order.map(seat => `<li class="${winners.includes(seat) ? 'winner' : ''} ${seat === you ? 'mine' : ''}">
            <span class="r-name">${escapeHtml(players[seat].name)}</span>
            ${last ? `<span class="r-plus${last.added[seat] < 0 ? ' minus' : ''}">最後 ${last.added[seat] > 0 ? '+' : ''}${last.added[seat]}</span>` : ''}<b class="r-score">${scores[seat]}</b></li>`).join('');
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
