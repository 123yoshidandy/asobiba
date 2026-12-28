/**
 * 画面（タイトル・ゲーム・ラウンドの結果・最後の結果・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 届いたイベントを順に再生して見せる（各イベントには、その時点の全員に見せてよい状態が付いている）
 * 自分の手札は、配る・出すのイベントで追いかける（再生の途中では、ビューの手札より遅れている）
 * 席は、自分を下にして、時計回りに 左 → 上 → 右 と並べる。上（向かい）が味方
 */

import { suitOf, PLAYERS, TARGETS, DEFAULT_TARGET, HAND_SIZE, partnerOf, teamOf, sideOf, normalizeTarget, loseLine } from './game.js';
import { LEVELS, normalizeLevel, suggest } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { renderHelpPictures as renderScenes } from './help-pictures.js';
import { symbolsSvg, suitIcon, cardHtml } from './art.js';
import { fly, rectOf, reducedMotion } from './animator.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'spades';
const SETTINGS_KEY = 'spades.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3'];
const STYLES = { pair: 'ペア戦', solo: '個人戦' };
const normalizeStyle = (value) => (value === 'solo' ? 'solo' : 'pair');
const signed = (n) => (n > 0 ? `+${n}` : String(n));
const minus = (n) => String(n).replace('-', '−');
const POSITIONS = ['bottom', 'left', 'top', 'right'];
const DEFAULT_BID = 3;
// 再生の間（ミリ秒）
const STEP_MS = { deal: 550, bid: 420, play: 400, trick: 750, sweep: 520 };

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = loadJson(key, {});
        return { level: normalizeLevel(saved.level), target: normalizeTarget(saved.target), style: normalizeStyle(saved.style) };
    } catch {
        return { level: 'normal', target: DEFAULT_TARGET, style: 'pair' };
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
        this.lastSeq = 0;
        this.picked = null;     // 出すために選んだ札
        this.bidPick = DEFAULT_BID; // ビッドに選んでいる数
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'スペード',
            game: 'spades',
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 700,
            minPlayers: PLAYERS,
            maxPlayers: PLAYERS,
            settings: [
                { key: 'level', label: 'CPU の強さ', options: Object.entries(LEVELS).map(([value, label]) => ({ value, label })) },
                { key: 'target', label: '目標', options: TARGETS.map(n => ({ value: String(n), label: `${n}点` })) },
                { key: 'style', label: '対戦', options: Object.entries(STYLES).map(([value, label]) => ({ value, label })) }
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
        this.renderHelpPictures();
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
        this.bidPick = DEFAULT_BID;
        this.queue = [];
        this.paused = false;
        this.view = this.controller.getView();
        this.lastSeq = this.view.events.at(-1)?.seq ?? 0; // 始めた時点までの出来事は再生しない
        this.display = this.fromView(this.view);
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.render();
        this.dealIn();
        this.afterIdle();
        if (!this.controller.isOnline) this.controller.scheduleCpu();
    }

    // オンライン対戦は、確かめてから部屋を出る（抜けた席は CPU が引き継ぐ）
    goHome() {
        if (this.controller?.isOnline) return this.online.confirmLeave();
        this.showTitle();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, ...CPU_NAMES.map(name => ({ name, isCPU: true }))];
        this.startGame({ players, options: { target: this.settings.target, solo: this.settings.style === 'solo' }, level: this.settings.level });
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
        this.lastRound = null;
        clearTimeout(this.timer);
        this.timer = null;
        ['#round-result', '#result'].forEach(id => { if ($(id).open) $(id).close(); });
    }

    // ---- 固定の部品 ----

    bindStatic() {
        $('#level').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-level]');
            if (!button) return;
            this.settings.level = button.dataset.level;
            saveSettings(this.settings);
            this.renderSetup();
        });
        $('#target').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-target]');
            if (!button) return;
            this.settings.target = normalizeTarget(button.dataset.target);
            saveSettings(this.settings);
            this.renderSetup();
        });
        $('#style').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-style]');
            if (!button) return;
            this.settings.style = normalizeStyle(button.dataset.style);
            saveSettings(this.settings);
            this.renderSetup();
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
            $('#result').close();
            this.online.rematch(); // ロビーを出し、ホストの「もう一度」で再戦する
        });
        $('#result-home').addEventListener('click', () => (this.controller?.isOnline ? this.online.leave() : this.showTitle()));
        $('#home').addEventListener('click', () => this.goHome());
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());
        $('#next-round').addEventListener('click', () => {
            $('#round-result').close();
            this.resumeAfterResult();
        });
        // 戻る操作などで窓が閉じたときも、先へ進める
        $('#round-result').addEventListener('close', () => this.resumeAfterResult());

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
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (!button || button.disabled) return;
            const act = button.dataset.act;
            if ((act === 'minus' || act === 'plus') && this.canBid()) {
                this.bidPick = Math.max(0, Math.min(HAND_SIZE, this.bidPick + (act === 'plus' ? 1 : -1)));
                music.play('select');
                this.renderActions();
            }
            if (act === 'bid' && this.canBid()) this.controller?.send({ type: 'bid', bid: this.bidPick });
            if (act === 'play' && this.canPlay() && this.picked) this.playPicked();
        });

        // 長押しでメニューが出ないようにする
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    renderSetup() {
        $('#level').innerHTML = Object.entries(LEVELS).map(([key, label]) =>
            `<button data-level="${key}" role="radio" aria-checked="${key === this.settings.level}" class="${key === this.settings.level ? 'on' : ''}">${label}</button>`).join('');
        $('#target').innerHTML = TARGETS.map(n =>
            `<button data-target="${n}" role="radio" aria-checked="${n === this.settings.target}" class="${n === this.settings.target ? 'on' : ''}">${n}点</button>`).join('');
        $('#style').innerHTML = Object.entries(STYLES).map(([key, label]) =>
            `<button data-style="${key}" role="radio" aria-checked="${key === this.settings.style}" class="${key === this.settings.style ? 'on' : ''}">${label}</button>`).join('');
    }

    renderTitleArt() {
        $('#title-art').innerHTML = ['AS', 'KS', 'QS', 'JS', 'TS'].map((card, i) => cardHtml(card, { cls: `fan fan-${i}` })).join('');
    }

    renderHelpPictures() {
        renderScenes($('#help'));
    }

    // ---- 操作 ----

    idle() {
        return this.queue.length === 0 && this.timer === null && !this.stepping && !this.paused;
    }

    canBid() {
        const view = this.view;
        return !!view && this.idle() && view.phase === 'bid' && view.turn === view.you;
    }

    canPlay() {
        const view = this.view;
        return !!view && this.idle() && view.phase === 'play' && view.turn === view.you;
    }

    pickCard(card) {
        if (!this.canPlay()) return;
        if (!this.view.legal.includes(card)) {
            music.play('error');
            this.toast(this.illegalReason(card));
            return;
        }
        // 選んだ札をもう一度押したら出す
        if (this.picked === card) return this.playPicked();
        music.play('select');
        this.picked = card;
        this.renderHand();
        this.renderActions();
    }

    // 出せない理由（ルールの言葉で短く）
    illegalReason(card) {
        const view = this.view;
        if (view.trick.length === 0) return 'スペードはまだ割れていません';
        const suit = suitOf(view.trick[0].card);
        if (suitOf(card) !== suit && view.hand.some(c => suitOf(c) === suit)) return '出されたスートを出します';
        return 'その札は出せません';
    }

    playPicked() {
        const card = this.picked;
        this.picked = null;
        this.controller?.send({ type: 'play', card });
    }

    // ---- 再生 ----

    onUpdate() {
        if (!this.controller) return;
        this.view = this.controller.getView();
        this.recordLocalResult(this.view); // 勝敗は、結果の窓を待たずに記録する（窓が出る前に戻っても残る）
        const fresh = this.view.events.filter(e => e.seq > this.lastSeq);
        this.lastSeq = this.view.events.at(-1)?.seq ?? this.lastSeq;
        this.queue.push(...fresh);
        if (this.timer === null && !this.paused) this.pump();
    }

    // 結果の窓が閉じたら、止めていた再生を続ける。2回呼ばれても1回だけ進み、
    // 新しい対局・ホームへ戻るために閉じたときや、次の窓が出ているときは何もしない
    resumeAfterResult() {
        if (!this.controller || !this.paused || $('#round-result').open) return;
        this.paused = false;
        this.pump();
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
        return { ...structuredClone(view), winner: null };
    }

    // イベントの状態に、画面で追いかける自分の手札などを足す
    withState(event, change = {}) {
        return { ...structuredClone(event.state), you: this.view.you, hand: this.display.hand, winner: null, ...change };
    }

    // イベントを display に当てて描く。次までの間（ミリ秒）を返す。null なら止める
    step(event) {
        const you = this.view.you;
        this.playSound(event);
        switch (event.type) {
        case 'deal':
            this.display = this.withState(event, { hand: event.hand });
            this.bidPick = DEFAULT_BID;
            this.render();
            this.dealIn();
            return STEP_MS.deal;
        case 'bid':
            this.display = this.withState(event);
            this.render();
            this.bump(this.seatEl(event.seat));
            return STEP_MS.bid;
        case 'lead':
            this.display = this.withState(event);
            this.render();
            return 0;
        case 'play': {
            const from = event.seat === you ? rectOf($(`#hand .card[data-card="${event.card}"]`)) : rectOf(this.seatEl(event.seat));
            const hand = event.seat === you ? this.display.hand.filter(c => c !== event.card) : this.display.hand;
            this.display = this.withState(event, { hand });
            this.render();
            const target = $(`#trick .card[data-card="${event.card}"]`);
            fly(cardHtml(event.card), from, rectOf(target), { hide: target, size: rectOf(target) });
            if (event.breaks) this.toast('スペードが割れました');
            return STEP_MS.play;
        }
        case 'trick':
            // 4枚を見せたまま、取る札を光らせる。続けて取った人へ集める
            this.display.winner = event.cards.find(t => t.seat === event.winner).card;
            this.renderTrick();
            this.queue.unshift({ type: 'sweep', winner: event.winner, state: event.state });
            return STEP_MS.trick;
        case 'sweep': {
            const rects = [...document.querySelectorAll('#trick .card')].map(el => ({ card: el.dataset.card, rect: rectOf(el) }));
            this.display = this.withState(event);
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

    // 出来事の音。自分の操作は置く、ほかの人の手は notify。自分の組がトリックを取れば capture
    playSound(event) {
        const you = this.view.you;
        switch (event.type) {
        case 'deal': return music.play('shuffle');
        case 'bid': return music.play(event.seat === you ? 'place' : 'notify');
        case 'play': return music.play(event.seat === you ? 'place' : 'notify');
        case 'trick':
            if (this.side(event.winner) === this.side(you)) music.play('capture', { delay: 0.15 });
            return;
        case 'roundEnd': return music.play('notify');
        case 'end':
            if (event.winners.length === PLAYERS) return music.play('notify');
            return music.play(event.winners.includes(you) ? 'win' : 'lose');
        }
    }

    // ---- ヒント ----

    showHint() {
        if ((!this.canBid() && !this.canPlay()) || this.controller?.isOnline) return;
        const command = suggest(this.controller.game, this.view.you);
        if (!command) return;
        music.play('select');
        this.hint = { at: this.controller.game.commands.length, command };
        if (command.type === 'bid') this.bidPick = command.bid;
        else this.picked = command.card;
        this.renderHand();
        this.renderActions();
    }

    // おすすめの札と操作のボタンに .recommended を付ける。盤面が進んだら消す
    markHint() {
        const can = this.canBid() || this.canPlay();
        $('#hint').hidden = Boolean(this.controller?.isOnline); // ヒントはローカル対戦だけ
        $('#hint').disabled = !can;
        document.querySelectorAll('.recommended').forEach(el => el.classList.remove('recommended'));
        const hint = this.hint;
        if (!hint || this.controller?.isOnline || hint.at !== this.controller?.game.commands.length || !can) {
            this.hint = null;
            return;
        }
        const c = hint.command;
        if (c.type === 'play') $(`#hand .card[data-card="${c.card}"]`)?.classList.add('recommended');
        else $('#actions .bid-value')?.classList.add('recommended');
        $(`#actions [data-act="${c.type}"]`)?.classList.add('recommended');
    }

    // 席の要素（自分は自分の欄）
    seatEl(seat) {
        return seat === this.view.you ? $('#me') : $(`.seat[data-pos="${this.posOf(seat)}"]`);
    }

    posOf(seat) {
        return POSITIONS[(seat - this.view.you + 4) % 4];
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

    // 再生が終わったあと：選んでいた札を、今できることに合わせる。終わっていれば結果を出す
    afterIdle() {
        if (!this.canPlay() || !this.view.legal.includes(this.picked)) this.picked = null;
        // 出せる札が1枚だけなら、選んだ状態にしておく
        if (this.canPlay() && this.view.legal.length === 1) this.picked = this.view.legal[0];
        this.renderHand();
        this.renderActions();
        // 自分が操作できるようになったら知らせる
        const canAct = this.canBid() || this.canPlay();
        if (canAct && !this.couldAct) music.play('turn', { delay: 0.15 });
        this.couldAct = canAct;
        if (this.view.phase === 'end' && !$('#result').open) this.showResult({ scores: this.view.teams.map(t => t.score), winners: this.view.winners });
    }

    // ---- 描く ----

    render() {
        if (!this.display) return;
        this.renderTop();
        this.renderTeams();
        this.renderSeats();
        this.renderTrick();
        this.renderMe();
        this.renderHand();
        this.renderActions();
    }

    renderTop() {
        const d = this.display;
        const state = d.phase === 'bid' ? 'ビッド' : `${suitIcon('S')}${d.broken ? '割れ' : 'まだ'}`;
        $('#round-info').innerHTML = d.phase === 'end' ? '結果' : `第${d.round}R<span class="dir">${state}</span>`;
    }

    // 点を数える番号（組。個人戦は席）
    side(seat) {
        return sideOf(seat, !!this.view.solo);
    }

    // 組の目標と取ったトリック（ニルは目標に数えない）
    teamStats(team) {
        const members = this.display.players.filter(p => this.side(p.id) === team);
        const bids = members.filter(p => p.bid !== null);
        return {
            contract: bids.filter(p => p.bid > 0).reduce((s, p) => s + p.bid, 0),
            taken: members.reduce((s, p) => s + p.tricks, 0),
            bidding: bids.length < members.length,
            nils: members.filter(p => p.bid === 0).length
        };
    }

    // 卓の上の両端：あなたの組と相手の組の点・目標・取ったトリック・バッグ
    renderTeams() {
        const d = this.display;
        const solo = !!this.view.solo;
        const mine = this.side(this.view.you);
        $('#team-them').hidden = solo;
        $('#table').classList.toggle('solo', solo);
        const panels = solo ? [[mine, '#team-us', 'あなた']] : [[mine, '#team-us', 'あなたの組'], [1 - mine, '#team-them', '相手の組']];
        panels.forEach(([team, selector, label]) => {
            const stats = this.teamStats(team);
            const goal = stats.contract > 0 || stats.nils === 0 ? `<b>${stats.contract}</b>${stats.bidding ? '+' : ''}` : '<b>ニル</b>';
            $(selector).innerHTML = `<div class="t-label">${label}</div>
                <div class="t-score" title="点">${d.teams[team].score}</div>
                <div class="t-line"><span title="取ったトリック／目標">取<b>${stats.taken}</b>/${goal}</span><span class="bags" title="バッグ">袋<b>${d.teams[team].bags}</b></span></div>`;
        });
    }

    bidText(p) {
        return p.bid === null ? '―' : p.bid === 0 ? 'ニル' : String(p.bid);
    }

    renderSeats() {
        const d = this.display;
        d.players.filter(p => p.id !== this.view.you).forEach(p => {
            const el = $(`.seat[data-pos="${this.posOf(p.id)}"]`);
            const active = d.turn === p.id && d.phase !== 'end';
            const status = active ? '<span class="thinking" aria-label="考えています"><i></i><i></i><i></i></span>' : '';
            const mate = !this.view.solo && p.id === partnerOf(this.view.you);
            // 個人戦は、点とバッグを各席に出す
            const own = this.view.solo ? `<div class="s-score s-total"><span><b>${d.teams[p.id].score}</b>点</span><span class="took">袋<b>${d.teams[p.id].bags}</b></span></div>` : '';
            el.className = `seat seat-${this.posOf(p.id)} ${active ? 'active' : ''} ${mate ? 'mate' : ''}`;
            el.dataset.seat = p.id;
            el.innerHTML = `<div class="s-head"><span class="s-name">${escapeHtml(p.name)}</span>${mate ? '<span class="mate-tag">味方</span>' : ''}${status}</div>
                <div class="s-score"><span class="bidtag">ビッド ${this.bidText(p)}</span><span class="took">取<b>${p.tricks}</b></span></div>${own}`;
        });
    }

    renderTrick() {
        const d = this.display;
        $('#trick').innerHTML = d.trick.map(t => `<div class="slot slot-${this.posOf(t.seat)}">${cardHtml(t.card, { cls: t.card === d.winner ? 'winning' : '' })}</div>`).join('');
    }

    renderMe() {
        const d = this.display;
        const me = d.players[this.view.you];
        const active = d.turn === me.id && d.phase !== 'end';
        $('#me').className = `me ${active ? 'active' : ''}`;
        $('#me').innerHTML = `<span class="me-name">${escapeHtml(me.name)}</span>
            <span class="s-score"><span class="bidtag">ビッド ${this.bidText(me)}</span><span class="took">取<b>${me.tricks}</b></span></span>`;
    }

    renderHand() {
        const d = this.display;
        if (!d) return;
        const playing = this.canPlay();
        const legal = playing ? this.view.legal : null;
        const hand = d.hand;
        // 2段に分ける（上に7枚、下に6枚）
        const half = Math.ceil(hand.length / 2);
        const rowHtml = (cards) => `<div class="hand-row">${cards.map(card => {
            const cls = [
                legal && !legal.includes(card) ? 'disabled' : '',
                card === this.picked ? 'picked' : ''
            ].join(' ');
            return cardHtml(card, { cls, attrs: playing ? 'role="button"' : '' });
        }).join('')}</div>`;
        $('#hand').className = `hand ${playing ? 'playable' : ''}`;
        $('#hand').innerHTML = rowHtml(hand.slice(0, half)) + rowHtml(hand.slice(half));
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
        const d = this.display;
        if (!view || !d) return;
        let html = '';
        if (this.canBid()) {
            const value = this.bidPick === 0 ? 'ニル' : String(this.bidPick);
            html = `<button class="step" data-act="minus" aria-label="減らす" ${this.bidPick <= 0 ? 'disabled' : ''}>−</button>
                <b class="bid-value ${this.bidPick === 0 ? 'nil' : ''}" aria-live="polite">${value}</b>
                <button class="step" data-act="plus" aria-label="増やす" ${this.bidPick >= HAND_SIZE ? 'disabled' : ''}>＋</button>
                <button class="btn primary" data-act="bid">ビッド</button>`;
        } else if (this.canPlay()) {
            html = this.picked
                ? `${cardHtml(this.picked, { cls: 'tiny' })}<button class="btn primary" data-act="play">出す</button>`
                : '<span class="act-label muted">出す札を選ぶ</span><button class="btn primary" data-act="play" disabled>出す</button>';
        } else if (this.idle() && view.turn !== null && view.phase !== 'end') {
            html = `<span class="act-label muted">${escapeHtml(view.players[view.turn].name)}の${view.phase === 'bid' ? 'ビッド' : '番'}</span>`;
        }
        $('#actions').innerHTML = html;
        this.markHint();
    }

    // ---- ダイアログ ----

    // 組の名前（自分の組は「あなたの組」）。個人戦は、その席の名前
    teamName(team) {
        if (this.view.solo) return team === this.view.you ? 'あなた' : this.view.players[team].name;
        return team === teamOf(this.view.you) ? 'あなたの組' : '相手の組';
    }

    // 結果に並べる順（自分が先）
    sideOrder() {
        const mine = this.side(this.view.you);
        return this.view.solo ? [0, 1, 2, 3].map(i => (mine + i) % PLAYERS) : [mine, 1 - mine];
    }

    showRoundResult(event) {
        const players = this.view.players;
        $('#round-title').textContent = `第${event.round}ラウンドの結果`;
        const mine = this.side(this.view.you);
        $('#round-list').innerHTML = this.sideOrder().map(team => {
            const r = event.results[team];
            const goal = r.contract > 0 ? `ビッド${r.contract}・取${r.taken}${r.made ? '' : '（足りず）'}` : `取${r.taken}`;
            const nils = r.nils.map(n => `<div class="tr-sub">ニル ${this.view.solo ? '' : `${escapeHtml(n.seat === this.view.you ? 'あなた' : players[n.seat].name)}：`}${n.ok ? `成功 ${signed(100)}` : `失敗 ${signed(-100)}`}</div>`).join('');
            const bags = `<div class="tr-sub">バッグ ${r.bags}${r.over > 0 ? `（+${r.over}）` : ''}${r.penalty > 0 ? `　バッグが10で ${signed(-r.penalty)}` : ''}</div>`;
            return `<li class="${team === mine ? 'mine' : ''}">
                <div class="tr-head"><span class="r-name">${escapeHtml(this.teamName(team))}</span><span class="r-plus ${r.points < 0 ? 'minus' : ''}">${signed(r.points)}</span><b class="r-score">${event.scores[team]}</b></div>
                <div class="tr-sub">${goal}</div>${nils}${bags}</li>`;
        }).join('');
        $('#round-note').textContent = `${this.view.target}点に先に着けば勝ち。${minus(loseLine(this.view.target))}点以下${this.view.solo ? 'の人が出たら、そこで一番高い人の勝ちです' : 'の組は負けです'}`;
        $('#round-result').showModal();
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
        this.recordLocalResult(this.view);
        if ($('#result').open || this.resultClosed) return;
        const you = this.view.you;
        const draw = winners.length === PLAYERS;
        const youWon = winners.includes(you);
        const solo = !!this.view.solo;
        const winnerNames = winners.map(seat => (seat === you ? 'あなた' : this.view.players[seat].name)).join('と');
        $('#result-title').textContent = draw ? '引き分け' : solo ? `${winnerNames}の勝ち` : you === null ? `${winnerNames}の組の勝ち` : youWon ? 'あなたの組の勝ち' : '相手の組の勝ち';
        const mine = this.side(you);
        const order = this.sideOrder();
        if (solo) order.sort((a, b) => scores[b] - scores[a]);
        $('#result-list').innerHTML = order.map(team => `<li class="${winners.includes(team) && !draw ? 'winner' : ''} ${team === mine ? 'mine' : ''}">
            <span class="r-name">${escapeHtml(this.teamName(team))}</span>
            ${this.lastRound?.results !== undefined ? `<span class="r-plus${this.lastRound?.results?.[team].points < 0 ? ' minus' : ''}">最後 ${signed(this.lastRound.results[team].points)}</span>` : ''}<b class="r-score ${scores[team] < 0 ? 'over' : ''}">${scores[team]}</b></li>`).join('');
        // どちらも目標に届かずに終わったときは、理由を添える
        const line = loseLine(this.view.target);
        const losers = scores.every(s => s < this.view.target) ? order.filter(team => scores[team] <= line) : [];
        $('#result-note').textContent = losers.length === 0 ? ''
            : `${losers.length > 1 && !solo ? 'どちらの組も' : `${losers.map(team => this.teamName(team)).join('と')}が`}${minus(line)}点以下になりました`;
        $('#result-note').hidden = losers.length === 0;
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
