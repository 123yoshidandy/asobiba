/**
 * 画面（タイトル・ゲーム・配りの結果・最後の結果・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 届いたイベントを順に再生して見せる（各イベントには、その時点の全員に見せてよい状態と、自分の手札が付いている）
 * 席は、自分を下にして、時計回りに 左 → 上 → 右 と並べる。上の席が味方
 */

import { SUITS, SUIT_NAMES, TARGETS, DEFAULT_TARGET, PLAYERS, SAME_COLOR, normalizeTarget, suitOf, teamOf, partnerOf } from './game.js';
import { LEVELS, normalizeLevel, suggest } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { renderHelpPictures as renderScenes } from './help-pictures.js';
import { symbolsSvg, suitIcon, cardHtml, backHtml } from './art.js';
import { fly, rectOf, reducedMotion } from './animator.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'euchre';
const SETTINGS_KEY = 'euchre.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3'];
const POSITIONS = ['bottom', 'left', 'top', 'right'];
// 再生の間（ミリ秒）
const STICK = { off: '配り直す', on: '指名する' };
const STEP_MS = { deal: 600, bid: 650, pass: 420, turnDown: 700, trump: 800, pickup: 850, discard: 350, play: 400, trick: 750, sweep: 520, redeal: 800 };

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = loadJson(key, {});
        return { level: normalizeLevel(saved.level), target: normalizeTarget(saved.target), stick: saved.stick === 'on' ? 'on' : 'off' };
    } catch {
        return { level: 'normal', target: DEFAULT_TARGET, stick: 'off' };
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
        this.paused = false;    // 配りの結果を見ている間は、再生を止める
        this.lastSeq = 0;
        this.picked = null;     // 出す（捨てる）ために選んだ札
        this.alone = false;     // 2周目で「ひとりで」を選んでいるか
        this.hint = null;
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'ユーカー',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 800,
            minPlayers: PLAYERS,
            maxPlayers: PLAYERS,
            settings: [
                { key: 'level', label: 'CPU の強さ', options: Object.entries(LEVELS).map(([value, label]) => ({ value, label })) },
                { key: 'target', label: '目標の点', options: TARGETS.map(value => ({ value, label: `${value}点` })) },
                { key: 'stick', label: '全員パスのときの親', options: Object.entries(STICK).map(([value, label]) => ({ value, label })) }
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
        this.alone = false;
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
        this.startGame({ players, options: { target: this.settings.target, ...(this.settings.stick === 'on' && { stick: true }) }, level: this.settings.level });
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
        clearTimeout(this.timer);
        this.timer = null;
        ['#round-result', '#result', '#log-dialog'].forEach(id => { if ($(id).open) $(id).close(); });
    }

    // ---- 固定の部品 ----

    bindStatic() {
        const choose = (id, key, parse) => $(id).addEventListener('click', (event) => {
            const button = event.target.closest('button[data-value]');
            if (!button) return;
            this.settings[key] = parse(button.dataset.value);
            saveSettings(this.settings);
            this.renderSetup();
        });
        choose('#level', 'level', normalizeLevel);
        choose('#target', 'target', normalizeTarget);
        choose('#stick', 'stick', value => (value === 'on' ? 'on' : 'off'));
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
        $('#open-log').addEventListener('click', () => this.showLog());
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
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (!button || button.disabled) return;
            this.act(button.dataset.act, button.dataset);
        });

        // 長押しでメニューが出ないようにする
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    renderSetup() {
        const segment = (id, entries, current) => {
            $(id).innerHTML = entries.map(([value, label]) =>
                `<button data-value="${value}" role="radio" aria-checked="${String(value) === String(current)}" class="${String(value) === String(current) ? 'on' : ''}">${label}</button>`).join('');
        };
        segment('#level', Object.entries(LEVELS), this.settings.level);
        segment('#target', TARGETS.map(value => [value, `${value}点`]), this.settings.target);
        segment('#stick', Object.entries(STICK), this.settings.stick);
    }

    renderTitleArt() {
        $('#title-art').innerHTML = ['AS', 'KS', 'QS', 'JC', 'JS'].map((card, i) => cardHtml(card, { cls: `fan fan-${i}`, trump: 'S' })).join('');
    }

    // ---- 操作 ----

    idle() {
        return this.queue.length === 0 && this.timer === null && !this.stepping && !this.paused;
    }

    canBid() {
        const view = this.view;
        return !!view && this.idle() && (view.phase === 'bid1' || view.phase === 'bid2') && view.turn === view.you;
    }

    canDiscard() {
        const view = this.view;
        return !!view && this.idle() && view.phase === 'discard' && view.dealer === view.you;
    }

    canPlay() {
        const view = this.view;
        return !!view && this.idle() && view.phase === 'play' && view.turn === view.you;
    }

    // 操作のボタン（data-act）を実行する
    act(name, data = {}) {
        if (name === 'alone-toggle') {
            this.alone = !this.alone;
            music.play('select');
            return this.renderActions();
        }
        if (this.canBid()) {
            music.play('select');
            const alone = this.alone;
            if (name === 'pass') this.controller?.send({ type: 'pass' });
            if (name === 'order') this.controller?.send({ type: 'order', alone });
            if (name === 'call') this.controller?.send({ type: 'call', suit: data.suit, alone });
            this.alone = false;
            return;
        }
        if (name === 'discard' && this.canDiscard() && this.picked) {
            const card = this.picked;
            this.picked = null;
            this.controller?.send({ type: 'discard', card });
        }
        if (name === 'play' && this.canPlay() && this.picked) this.playPicked();
    }

    pickCard(card) {
        if (this.canDiscard()) {
            music.play('select');
            this.picked = this.picked === card ? null : card;
            this.renderHand();
            this.renderActions();
            return;
        }
        if (!this.canPlay()) return;
        if (!this.view.legal.includes(card)) {
            music.play('error');
            this.toast(this.illegalReason());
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
    illegalReason() {
        const view = this.view;
        const led = view.trick[0] ? this.suitOfCard(view.trick[0].card) : null;
        return led ? `${SUIT_NAMES[led]}を出します${led === view.trump ? '（左ジャックも切り札）' : ''}` : 'その札は出せません';
    }

    // 切り札を考えた、札のスート（左ジャックは切り札）
    suitOfCard(card) {
        const trump = this.view.trump;
        if (trump && card[0] === 'J' && suitOf(card) === SAME_COLOR[trump]) return trump;
        return suitOf(card);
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
        return { ...structuredClone(view), received: this.display?.round === view.round ? this.display.received ?? [] : [], winner: null };
    }

    // イベントの状態に、自分の手札などを足す
    withState(event, change = {}) {
        return { ...structuredClone(event.state), you: this.view.you, hand: event.hand, received: this.display?.received ?? [], winner: null, ...change };
    }

    // イベントを display に当てて描く。次までの間（ミリ秒）を返す。null なら止める
    step(event) {
        const you = this.view.you;
        this.playSound(event);
        switch (event.type) {
        case 'deal':
            this.display = this.withState(event, { received: [] });
            this.picked = null;
            this.render();
            this.dealIn();
            return STEP_MS.deal;
        case 'bid':
            this.display = this.withState(event);
            this.renderSeats();
            this.renderStatus();
            return event.action === 'pass' ? STEP_MS.pass : STEP_MS.bid;
        case 'turnDown':
            this.display = this.withState(event);
            this.render();
            return STEP_MS.turnDown;
        case 'redeal':
            this.toast('全員がパスしたので、配り直します');
            return STEP_MS.redeal;
        case 'trump':
            this.display = this.withState(event);
            this.render();
            if (event.alone) this.toast(`${this.nameOf(event.seat)}がひとりで戦います`);
            return STEP_MS.trump;
        case 'pickup': {
            // 表向きの札が、親の席（自分なら手札）へ飛ぶ
            const from = rectOf($('#trick .card'));
            this.display = this.withState(event, { received: event.seat === you ? [event.card] : [] });
            this.render();
            const target = event.seat === you ? $(`#hand .card[data-card="${event.card}"]`) : this.seatEl(event.seat);
            fly(cardHtml(event.card, { trump: event.state.trump }), from, rectOf(target), { hide: event.seat === you ? target : null, size: event.seat === you ? rectOf(target) : null });
            return STEP_MS.pickup;
        }
        case 'discard':
            this.display = this.withState(event);
            this.picked = null;
            this.render();
            return STEP_MS.discard;
        case 'lead':
            this.display = this.withState(event);
            this.render();
            return 0;
        case 'play': {
            const from = event.seat === you ? rectOf($(`#hand .card[data-card="${event.card}"]`)) : rectOf(this.seatEl(event.seat));
            this.display = this.withState(event);
            this.render();
            const target = $(`#trick .card[data-card="${event.card}"]`);
            fly(cardHtml(event.card, { trump: event.state.trump }), from, rectOf(target), { hide: target, size: rectOf(target) });
            return STEP_MS.play;
        }
        case 'trick':
            // 取る札を光らせて見せる。続けて取った人へ集める
            this.display.winner = event.cards.find(t => t.seat === event.winner).card;
            this.renderTrick();
            this.queue.unshift({ type: 'sweep', winner: event.winner, state: event.state, hand: event.hand });
            return STEP_MS.trick;
        case 'sweep': {
            const rects = [...document.querySelectorAll('#trick .card')].map(el => ({ card: el.dataset.card, rect: rectOf(el) }));
            this.display = this.withState(event);
            this.render();
            const to = rectOf(this.seatEl(event.winner));
            rects.forEach(({ card, rect }, i) => fly(cardHtml(card, { trump: event.state.trump }), rect, to, { delay: i * 40 }));
            this.bump(this.seatEl(event.winner));
            return STEP_MS.sweep;
        }
        case 'handEnd':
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

    // 出来事の音。自分の札は置く、ほかの人の札は notify。取った人が味方なら capture
    playSound(event) {
        const you = this.view.you;
        switch (event.type) {
        case 'deal': return music.play('shuffle');
        case 'bid': return event.seat === you ? undefined : music.play(event.action === 'pass' ? 'select' : 'notify');
        case 'trump': return music.play('gain');
        case 'pickup': return music.play('draw');
        case 'play': return music.play(event.seat === you ? 'place' : 'notify');
        case 'trick':
            if (teamOf(event.winner) === teamOf(you)) music.play('capture', { delay: 0.15 });
            return;
        case 'handEnd': return music.play(event.team === teamOf(you) ? 'gain' : 'pay');
        case 'end': return music.play(event.winners.includes(you) ? 'win' : 'lose');
        }
    }

    // ---- ヒント ----

    showHint() {
        if (!(this.canBid() || this.canDiscard() || this.canPlay()) || this.controller?.isOnline) return;
        const command = suggest(this.controller.game, this.view.you);
        if (!command) return;
        music.play('select');
        this.hint = { at: this.controller.game.commands.length, command };
        if (command.type === 'play' || command.type === 'discard') this.picked = command.card;
        if (command.type === 'order' || command.type === 'call') this.alone = !!command.alone;
        this.renderHand();
        this.renderActions();
    }

    // おすすめの札と操作のボタンに .recommended を付ける。盤面が進んだら消す
    markHint() {
        const can = this.canBid() || this.canDiscard() || this.canPlay();
        $('#hint').hidden = Boolean(this.controller?.isOnline); // ヒントはローカル対戦だけ
        $('#hint').disabled = !can;
        document.querySelectorAll('.recommended').forEach(el => el.classList.remove('recommended'));
        const hint = this.hint;
        if (!hint || this.controller?.isOnline || hint.at !== this.controller?.game.commands.length || !can) {
            this.hint = null;
            return;
        }
        const c = hint.command;
        if (c.card) $(`#hand .card[data-card="${c.card}"]`)?.classList.add('recommended');
        if (c.type === 'pass') $('#actions [data-act="pass"]')?.classList.add('recommended');
        if (c.type === 'order') $('#actions [data-act="order"]')?.classList.add('recommended');
        if (c.type === 'call') $(`#actions [data-act="call"][data-suit="${c.suit}"]`)?.classList.add('recommended');
        if ((c.type === 'order' || c.type === 'call') && c.alone) $('#actions [data-act="alone-toggle"]')?.classList.add('recommended');
        if (c.type === 'discard' || c.type === 'play') $(`#actions [data-act="${c.type}"]`)?.classList.add('recommended');
    }

    // 席の要素（自分は自分の欄）
    seatEl(seat) {
        return seat === this.view.you ? $('#me') : $(`.seat[data-pos="${this.posOf(seat)}"]`);
    }

    posOf(seat) {
        return POSITIONS[(seat - this.view.you + 4) % 4];
    }

    nameOf(seat) {
        return seat === this.view.you ? 'あなた' : this.view.players[seat].name;
    }

    // 配った手札を、左から順に置く
    dealIn() {
        if (reducedMotion()) return;
        document.querySelectorAll('#hand .card').forEach((el, i) => {
            el.animate([{ transform: 'translateY(-30px)', opacity: 0 }, { transform: 'none', opacity: 1 }],
                { duration: Motion.ms(260), delay: Motion.ms(i * 40), easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' });
        });
    }

    bump(el) {
        if (!el || reducedMotion()) return;
        el.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.06)', offset: 0.4 }, { transform: 'scale(1)' }], { duration: Motion.ms(320), delay: Motion.ms(380) });
    }

    // 再生が終わったあと：選んでいた札を、今できることに合わせる。終わっていれば結果を出す
    afterIdle() {
        if (this.canPlay() ? !this.view.legal.includes(this.picked) : !this.canDiscard()) this.picked = null;
        if (!this.canBid()) this.alone = false;
        // 出せる札が1枚だけなら、選んだ状態にしておく
        if (this.canPlay() && this.view.legal.length === 1) this.picked = this.view.legal[0];
        this.renderHand();
        this.renderActions();
        // 自分が操作できるようになったら知らせる
        const canAct = this.canBid() || this.canDiscard() || this.canPlay();
        if (canAct && !this.couldAct) music.play('turn', { delay: 0.15 });
        this.couldAct = canAct;
        if (this.view.phase === 'end' && !$('#result').open) this.showResult({ scores: this.view.scores, winners: this.view.winners });
    }

    // ---- 描く ----

    render() {
        if (!this.display) return;
        this.renderTop();
        this.renderStatus();
        this.renderSeats();
        this.renderTrick();
        this.renderMe();
        this.renderHand();
        this.renderActions();
    }

    renderTop() {
        const d = this.display;
        $('#round-info').innerHTML = d.phase === 'end' ? '結果' : `第${d.round}回<span class="dir">親：${escapeHtml(this.nameOf(d.dealer))}</span>`;
    }

    // 得点・切り札・取ったトリック
    renderStatus() {
        const d = this.display;
        const mine = teamOf(this.view.you);
        const trump = d.trump
            ? `<span class="trump-chip" title="切り札">${suitIcon(d.trump)}<b>${SUIT_NAMES[d.trump]}</b></span><span class="tricks-chip" title="取ったトリック（味方－相手）">取 <b>${d.teamTricks[mine]}</b>－<b>${d.teamTricks[1 - mine]}</b></span>`
            : '<span class="trump-chip none">切り札は未定</span>';
        $('#status').innerHTML = `<span class="score"><span class="team mine">味方 <b>${d.scores[mine]}</b></span><span class="team">相手 <b>${d.scores[1 - mine]}</b></span><span class="goal" title="先に着いたほうの勝ち">/${d.target}点</span></span>
            <span class="trump">${trump}</span>`;
    }

    // 宣言の吹き出しの言葉
    bidText(bid) {
        if (bid.action === 'pass') return 'パス';
        return `${bid.action === 'order' ? 'オーダー' : `${SUIT_NAMES[bid.suit]}にする`}${bid.alone ? '・ひとりで' : ''}`;
    }

    // この周の宣言（1周目と2周目は、別々に見せる）
    currentBids() {
        const d = this.display;
        if (d.phase === 'bid1') return d.bids;
        if (d.phase === 'bid2') return d.bids.slice(4);
        return [];
    }

    // 席の2行目：宣言の言葉か、役割・取ったトリック
    seatSub(p) {
        const d = this.display;
        const bid = this.currentBids().find(b => b.seat === p.id);
        if (bid) return `<span class="say ${bid.action}">${this.bidText(bid)}</span>`;
        if (d.sitOut === p.id) return '<span class="role out">降りる</span>';
        const role = d.maker === p.id ? `<span class="role maker">${d.alone ? 'ひとり' : 'メーカー'}</span>` : '';
        return `${role}<span class="tricks" title="取ったトリック">取 <b>${p.tricks}</b></span>`;
    }

    seatHead(p, status = '') {
        const dealer = this.display.dealer === p.id ? '<span class="dealer" title="親">親</span>' : '';
        return `<span class="s-name">${escapeHtml(p.name)}</span>${dealer}${status}`;
    }

    renderSeats() {
        const d = this.display;
        d.players.filter(p => p.id !== this.view.you).forEach(p => {
            const el = $(`.seat[data-pos="${this.posOf(p.id)}"]`);
            const active = this.actorSeat(d) === p.id;
            const status = active ? '<span class="thinking" aria-label="考えています"><i></i><i></i><i></i></span>' : '';
            el.className = `seat seat-${this.posOf(p.id)} ${active ? 'active' : ''} ${d.sitOut === p.id ? 'out' : ''} ${teamOf(p.id) === teamOf(this.view.you) ? 'ally' : ''}`;
            el.dataset.seat = p.id;
            el.innerHTML = `<div class="s-head">${this.seatHead(p, status)}</div><div class="s-sub">${this.seatSub(p)}</div>`;
        });
    }

    // いま操作する席
    actorSeat(d) {
        if (d.phase === 'bid1' || d.phase === 'bid2' || d.phase === 'play') return d.turn;
        if (d.phase === 'discard') return d.dealer;
        return null;
    }

    renderTrick() {
        const d = this.display;
        let html = '';
        if (d.phase === 'bid1') html = `<div class="slot slot-center">${cardHtml(d.upcard)}<span class="up-note">表向きの札</span></div>`;
        else if (d.phase === 'bid2') html = `<div class="slot slot-center">${backHtml()}<span class="up-note">${SUIT_NAMES[suitOf(d.upcard)]}は選べません</span></div>`;
        html += d.trick.map(t => `<div class="slot slot-${this.posOf(t.seat)}">${cardHtml(t.card, { cls: t.card === d.winner ? 'winning' : '', trump: d.trump })}</div>`).join('');
        $('#trick').innerHTML = html;
    }

    renderMe() {
        const d = this.display;
        const me = d.players[this.view.you];
        const active = this.actorSeat(d) === me.id && (this.canBid() || this.canDiscard() || this.canPlay());
        $('#me').className = `me ${active ? 'active' : ''} ${d.sitOut === me.id ? 'out' : ''}`;
        $('#me').innerHTML = `<span class="me-name">${escapeHtml(me.name)}</span>${d.dealer === me.id ? '<span class="dealer" title="親">親</span>' : ''}
            <span class="s-sub">${this.seatSub(me)}</span>`;
    }

    renderHand() {
        const d = this.display;
        if (!d) return;
        const playing = this.canPlay();
        const discarding = this.canDiscard();
        const legal = playing ? this.view.legal : null;
        $('#hand').className = `hand ${playing || discarding ? 'playable' : ''}`;
        $('#hand').innerHTML = `<div class="hand-row">${d.hand.map(card => {
            const cls = [
                legal && !legal.includes(card) ? 'disabled' : '',
                card === this.picked ? 'picked' : '',
                (d.received ?? []).includes(card) ? 'received' : ''
            ].join(' ');
            return cardHtml(card, { cls, trump: d.trump, attrs: playing || discarding ? 'role="button"' : '' });
        }).join('')}</div>`;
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
        const row = (label, buttons = '') => `<div class="act-label">${label}</div><div class="act-buttons">${buttons}</div>`;
        let html = '';
        const aloneToggle = `<button class="btn toggle ${this.alone ? 'on' : ''}" data-act="alone-toggle" aria-pressed="${this.alone}">ひとりで</button>`;
        if (this.canBid()) {
            const upSuit = suitOf(view.upcard);
            if (view.phase === 'bid1') {
                html = row(`${suitIcon(upSuit)}<b>${SUIT_NAMES[upSuit]}</b><span>を切り札に？（${this.upcardGoesTo()}）</span>`,
                    `<button class="btn secondary" data-act="pass">パス</button>
                    <button class="btn primary" data-act="order">切り札にする</button>
                    ${aloneToggle}`);
            } else {
                const forced = view.stick && view.dealer === view.you; // 親はパスできない
                html = row(forced ? '親は切り札を指名します' : '切り札にするスートを選びます',
                    `${forced ? '' : '<button class="btn secondary" data-act="pass">パス</button>'}${SUITS.filter(s => s !== upSuit).map(s =>
                        `<button class="btn primary suit-btn" data-act="call" data-suit="${s}" aria-label="${SUIT_NAMES[s]}">${suitIcon(s)}<span>${SUIT_NAMES[s]}</span></button>`).join('')}
                    ${aloneToggle}`);
            }
        } else if (this.canDiscard()) {
            html = row('捨てる札を1枚選びます', `<button class="btn primary" data-act="discard" ${this.picked ? '' : 'disabled'}>捨てる</button>`);
        } else if (this.canPlay()) {
            html = this.picked
                ? row('この札を出します', `${cardHtml(this.picked, { cls: 'tiny', trump: d.trump })}<button class="btn primary" data-act="play">出す</button>`)
                : row('出す札を選びます', '<button class="btn primary" data-act="play" disabled>出す</button>');
        } else if (d.sitOut === view.you && (d.phase === 'play' || d.phase === 'discard')) {
            html = row('<span class="muted">味方がひとりで戦うので、この回は見ています</span>');
        } else if (this.idle() && view.phase !== 'end') {
            const seat = this.actorSeat(view);
            const text = view.phase === 'discard' ? `${escapeHtml(this.nameOf(seat))}が捨てる札を選んでいます`
                : view.phase === 'play' ? `${escapeHtml(this.nameOf(seat))}の番`
                    : `${escapeHtml(this.nameOf(seat))}が考えています`;
            html = row(`<span class="muted">${text}</span>`);
        }
        $('#actions').innerHTML = html;
        this.markHint();
    }

    // ---- ダイアログ ----

    // 組の名前（自分の組は「あなたの組」）
    teamName(team) {
        const you = this.view.you;
        const players = this.view.players;
        const names = [team, team + 2].map(seat => (seat === you ? 'あなた' : players[seat].name));
        return `${team === teamOf(you) ? '味方' : '相手'}（${names.join('・')}）`;
    }

    // 1周目で切り札にしたとき、表向きの札がどうなるか
    upcardGoesTo() {
        const { dealer, you } = this.view;
        if (this.alone && dealer === partnerOf(you)) return '札は使いません';
        return dealer === you ? '札は自分が取ります' : `札は親の<span class="nm">${escapeHtml(this.nameOf(dealer))}</span>に`;
    }

    showLog() {
        const logs = this.view?.logs ?? [];
        $('#log').innerHTML = logs.map(text => `<li class="${/^第\d+回/.test(text) ? 'head' : ''}">${escapeHtml(text)}</li>`).join('');
        $('#log-dialog').showModal();
        $('#log').scrollTop = $('#log').scrollHeight;
    }

    // 1回の結果の要約（回の窓と、最後の結果の窓で使う）
    handSummaryHtml(event) {
        const you = this.view.you;
        const kind = event.euchred ? 'ユーカー！' : event.makerTricks === 5 ? (event.alone ? 'ひとりで全部取った' : '5トリックを全部取った') : 'メーカーの成功';
        return `<div>メーカー：<b>${escapeHtml(this.nameOf(event.maker))}</b>${event.alone ? '（ひとりで）' : ''}　切り札：${suitIcon(event.trump)}<b>${SUIT_NAMES[event.trump]}</b></div>
            <div>メーカーの組は <b>${event.makerTricks}</b> トリック（3以上で成功）</div>
            <div class="kind ${event.team === teamOf(you) ? 'good' : 'bad'}">${kind}　${event.team === teamOf(you) ? '味方' : '相手'}に <b>${event.points}</b> 点</div>`;
    }

    showRoundResult(event) {
        const you = this.view.you;
        $('#round-title').textContent = `第${event.round}回の結果`;
        $('#round-summary').innerHTML = this.handSummaryHtml(event);
        const order = [teamOf(you), 1 - teamOf(you)];
        $('#round-list').innerHTML = order.map(team => `<li class="${team === teamOf(you) ? 'mine' : ''}">
            <span class="r-name">${escapeHtml(this.teamName(team))}</span>
            <span class="r-plus">${event.team === team ? `+${event.points}` : ''}</span>
            <b class="r-score">${event.scores[team]}</b></li>`).join('');
        $('#round-goal').textContent = `${this.view.target}点に先に着いた組の勝ちです`;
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
        if (this.lookedAt && this.lookedAt === this.controller) return; // 盤を見ている間は、出し直さない
        this.recordLocalResult(this.view);
        if ($('#result').open) return;
        const you = this.view.you;
        const youWon = winners.includes(you);
        const winTeam = teamOf(winners[0]);
        $('#result-title').textContent = you === null ? `${winners.map(seat => this.view.players[seat].name).join('・')}の組の勝ち` : youWon ? '味方の勝ち' : '相手の勝ち';
        const order = [winTeam, 1 - winTeam];
        $('#result-list').innerHTML = order.map(team => `<li class="${team === winTeam ? 'winner' : ''} ${team === teamOf(you) ? 'mine' : ''}">
            <span class="r-name">${escapeHtml(this.teamName(team))}</span>
            ${this.lastRound?.points !== undefined ? `<span class="r-plus">最後 +${this.lastRound.team === team ? this.lastRound.points : 0}</span>` : ''}<b class="r-score">${scores[team]}</b></li>`).join('');
        const last = this.lastRound?.maker !== undefined ? this.lastRound : null;
        $('#result-summary').hidden = !last;
        $('#result-summary').innerHTML = last ? this.handSummaryHtml(last) : '';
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
