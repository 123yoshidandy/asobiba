/**
 * 画面（タイトル・ゲーム・ラウンドの結果・最後の結果・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 届いたイベントを順に再生して見せる（各イベントには、その時点の全員に見せてよい状態と、自分の手札が付いている）
 * 席は、自分を下にして、時計回りに 左 → 上 → 右 と並べる
 */

import { suitOf, MIN_PLAYERS, MAX_PLAYERS, ROUND_MODES, DEFAULT_ROUNDS, normalizeRounds } from './game.js';
import { LEVELS, normalizeLevel, suggest } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { renderHelpPictures as renderScenes } from './help-pictures.js';
import { symbolsSvg, cardHtml, suitIcon, SUIT_NAMES } from './art.js';
import { fly, rectOf, reducedMotion } from './animator.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#setup'));

const GAME = 'oh-hell';
const SETTINGS_KEY = 'oh-hell.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const ROUND_LABELS = { full: '通常', short: '短縮' };
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3', 'CPU4'];
// 席（自分から時計回り）ごとの置き場所。人数で変わる
const POSITIONS = {
    3: ['bottom', 'left', 'right'],
    4: ['bottom', 'left', 'top', 'right'],
    5: ['bottom', 'left', 'top-left', 'top-right', 'right']
};
// 再生の間（ミリ秒）
const STEP_MS = { deal: 550, bid: 450, lead: 250, play: 400, trick: 750, sweep: 520 };
const MAX_ROW = 7; // 手札の1段に並べる最大の枚数（それより多いときは3段まで増やす）

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = loadJson(key, {});
        const players = Number(saved.players);
        return {
            level: normalizeLevel(saved.level),
            players: players >= MIN_PLAYERS && players <= MAX_PLAYERS ? players : 4,
            rounds: normalizeRounds(saved.rounds)
        };
    } catch {
        return { level: 'normal', players: 4, rounds: DEFAULT_ROUNDS };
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
        this.bidValue = 0;      // 宣言の数（ボタンで増減する）
        this.bidRound = 0;      // bidValue の初期値を入れたラウンド
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'オーヘル',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 700,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [
                { key: 'level', label: 'CPU の強さ', options: Object.entries(LEVELS).map(([value, label]) => ({ value, label })) },
                { key: 'rounds', label: 'ラウンド', options: ROUND_MODES.map(value => ({ value, label: ROUND_LABELS[value] })) }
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
        this.bidRound = 0;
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
        const { players: count, rounds, level } = this.settings;
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, ...CPU_NAMES.slice(0, count - 1).map(name => ({ name, isCPU: true }))];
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
        this.lastRound = null;
        clearTimeout(this.timer);
        this.timer = null;
        ['#round-result', '#result', '#log-dialog'].forEach(id => { if ($(id).open) $(id).close(); });
    }

    // ---- 固定の部品 ----

    bindStatic() {
        $('#setup').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-key]');
            if (!button) return;
            const { key, value } = button.dataset;
            this.settings[key] = { level: value, players: Number(value), rounds: value }[key];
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
        $('#open-log').addEventListener('click', () => this.showLog());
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
            if ((act === 'minus' || act === 'plus') && this.canBid()) this.stepBid(act === 'plus' ? 1 : -1);
            if (act === 'bid' && this.canBid()) this.controller?.send({ type: 'bid', bid: this.bidValue });
            if (act === 'play' && this.canPlay() && this.picked) this.playPicked();
        });

        // 長押しでメニューが出ないようにする
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    renderSetup() {
        const s = this.settings;
        const rows = [
            ['level', 'CPU', Object.entries(LEVELS).map(([value, label]) => [value, label, value === s.level])],
            ['players', '人数', Array.from({ length: MAX_PLAYERS - MIN_PLAYERS + 1 }, (_, i) => MIN_PLAYERS + i).map(n => [String(n), `${n}人`, n === s.players])],
            ['rounds', 'ラウンド', ROUND_MODES.map(value => [value, ROUND_LABELS[value], value === s.rounds])]
        ];
        $('#setup').innerHTML = rows.map(([key, label, items]) => `<div class="row"><span class="row-label">${label}</span>
            <div class="segment" role="radiogroup" aria-label="${label}">${items.map(([value, text, on]) =>
        `<button type="button" data-key="${key}" data-value="${value}" role="radio" aria-checked="${on}" class="${on ? 'on' : ''}">${text}</button>`).join('')}</div></div>`).join('');
    }

    renderTitleArt() {
        $('#title-art').innerHTML = ['2S', 'KD', 'AS', '9H', 'QC'].map((card, i) => cardHtml(card, { cls: `fan fan-${i}` })).join('');
    }

    renderHelpPictures() {
        renderScenes($('#help'));
    }

    // ---- 操作 ----

    idle() {
        return this.queue.length === 0 && this.timer === null && !this.stepping && !this.paused;
    }

    canPlay() {
        const view = this.view;
        return !!view && this.idle() && view.phase === 'play' && view.turn === view.you;
    }

    canBid() {
        const view = this.view;
        return !!view && this.idle() && view.phase === 'bid' && view.turn === view.you;
    }

    // 宣言の数を、宣言できる数の中で1つずつ動かす（親が宣言できない数は飛ばす）
    stepBid(direction) {
        const legal = this.view.legalBids;
        const next = legal.filter(n => (direction > 0 ? n > this.bidValue : n < this.bidValue));
        if (next.length === 0) return music.play('error');
        this.bidValue = direction > 0 ? next[0] : next.at(-1);
        music.play('select');
        this.renderActions();
    }

    pickCard(card) {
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
        const led = this.view.trick[0]?.card;
        return led ? `${SUIT_NAMES[suitOf(led)]}を出します` : 'その札は出せません';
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
        return { ...structuredClone(event.state), you: this.view.you, hand: event.hand ?? this.display.hand, winner: null, ...change };
    }

    // イベントを display に当てて描く。次までの間（ミリ秒）を返す。null なら止める
    step(event) {
        this.playSound(event);
        switch (event.type) {
        case 'deal':
            this.display = this.withState(event);
            this.picked = null;
            this.render();
            this.dealIn();
            return STEP_MS.deal;
        case 'bid':
            this.display = this.withState(event);
            this.render();
            this.bump(this.seatEl(event.seat), 0);
            return STEP_MS.bid;
        case 'lead':
            this.display = this.withState(event);
            this.render();
            return STEP_MS.lead;
        case 'play': {
            const handCard = event.seat === this.view.you ? $(`#hand .card[data-card="${event.card}"]`) : null;
            const from = handCard ? rectOf(handCard) : rectOf(this.seatEl(event.seat));
            this.display = this.withState(event);
            this.render();
            const target = $(`#trick .card[data-card="${event.card}"]`);
            fly(cardHtml(event.card), from, rectOf(target), { hide: target, size: rectOf(target) });
            return STEP_MS.play;
        }
        case 'trick':
            // 場の札を見せたまま、取る札を光らせる。続けて取った人へ集める
            this.display.winner = event.cards.find(t => t.seat === event.winner).card;
            this.renderTrick();
            this.queue.unshift({ type: 'sweep', winner: event.winner, state: { ...event.state, trick: [] }, hand: event.hand });
            return STEP_MS.trick;
        case 'sweep': {
            const rects = [...document.querySelectorAll('#trick .card')].map(el => ({ card: el.dataset.card, rect: rectOf(el) }));
            this.display = this.withState(event);
            this.render();
            const to = rectOf(this.seatEl(event.winner));
            rects.forEach(({ card, rect }, i) => fly(cardHtml(card), rect, to, { delay: i * 40 }));
            this.bump(this.seatEl(event.winner), 380);
            return STEP_MS.sweep;
        }
        case 'roundEnd':
            this.display = this.withState(event);
            this.render();
            if (this.queue[0]?.type === 'end') {
                this.lastRound = event; // 最後の回の点は、終わりの画面に添える
                return 0;
            }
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

    // 出来事の音。自分の札は置く、ほかの人の札は notify
    playSound(event) {
        const you = this.view.you;
        switch (event.type) {
        case 'deal': return music.play('shuffle');
        case 'bid': return music.play(event.seat === you ? 'select' : 'notify');
        case 'play': return music.play(event.seat === you ? 'place' : 'notify');
        case 'trick': return event.winner === you && music.play('capture', { delay: 0.15 });
        case 'roundEnd': return music.play('notify');
        case 'end': return music.play(event.winners.includes(you) ? 'win' : 'lose');
        }
    }

    // ---- ヒント ----

    // 宣言の番は「ビッドの目安」、札を出す番は「この札を出す」を、おすすめとして示す
    showHint() {
        if ((!this.canPlay() && !this.canBid()) || this.controller?.isOnline) return;
        const command = suggest(this.controller.game, this.view.you);
        if (!command) return;
        music.play('select');
        this.hint = { at: this.controller.game.commands.length, command };
        if (command.type === 'play') this.picked = command.card;
        if (command.type === 'bid') {
            this.bidValue = command.bid;
            this.toast(`ビッドの目安：${command.bid}`);
        }
        this.renderHand();
        this.renderActions();
    }

    // おすすめの札と操作のボタンに .recommended を付ける。盤面が進んだら消す
    markHint() {
        const can = this.canPlay() || this.canBid();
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
        if (c.type === 'bid') $('#actions .bid-value')?.classList.add('recommended');
        $(`#actions [data-act="${c.type}"]`)?.classList.add('recommended');
    }

    // 席の要素（自分は自分の欄）
    seatEl(seat) {
        return seat === this.view.you ? $('#me') : $(`.seat[data-seat="${seat}"]`);
    }

    posOf(seat) {
        const n = this.view.players.length;
        return POSITIONS[n][(seat - this.view.you + n) % n];
    }

    // 配った手札を、左から順に置く
    dealIn() {
        if (reducedMotion()) return;
        document.querySelectorAll('#hand .card').forEach((el, i) => {
            el.animate([{ transform: 'translateY(-30px)', opacity: 0 }, { transform: 'none', opacity: 1 }],
                { duration: Motion.ms(260), delay: Motion.ms(i * 25), easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' });
        });
    }

    bump(el, delay) {
        if (!el || reducedMotion()) return;
        el.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.06)', offset: 0.4 }, { transform: 'scale(1)' }], { duration: Motion.ms(320), delay: Motion.ms(delay) });
    }

    // 再生が終わったあと：選んでいた札や宣言の数を、今できることに合わせる。終わっていれば結果を出す
    afterIdle() {
        if (!this.canPlay() || !this.view.legal.includes(this.picked)) this.picked = null;
        // 出せる札が1枚だけなら、選んだ状態にしておく
        if (this.canPlay() && this.view.legal.length === 1) this.picked = this.view.legal[0];
        // 宣言の数は、ラウンドの初めに「手札の枚数 ÷ 人数」に近い数から始める
        if (this.canBid() && (this.bidRound !== this.view.round || !this.view.legalBids.includes(this.bidValue))) {
            const share = this.view.handSize / this.view.players.length;
            this.bidValue = this.view.legalBids.reduce((a, b) => (Math.abs(b - share) < Math.abs(a - share) ? b : a));
            this.bidRound = this.view.round;
        }
        this.renderHand();
        this.renderActions();
        // 自分が操作できるようになったら知らせる
        const canAct = this.canPlay() || this.canBid();
        if (canAct && !this.couldAct) music.play('turn', { delay: 0.15 });
        this.couldAct = canAct;
        if (this.view.phase === 'end' && !$('#result').open) this.showResult({ scores: this.view.players.map(p => p.score), winners: this.view.winners });
    }

    // ---- 描く ----

    render() {
        if (!this.display) return;
        this.renderTop();
        this.renderSeats();
        this.renderTrick();
        this.renderMe();
        this.renderHand();
        this.renderActions();
    }

    renderTop() {
        const d = this.display;
        $('#round-info').innerHTML = d.phase === 'end' ? '結果'
            : `${d.round}/${d.rounds}ラウンド<span class="dir">切り札<span class="trump-chip" title="切り札：${SUIT_NAMES[d.trump]}">${suitIcon(d.trump)}</span>・宣言${d.players.reduce((sum, p) => sum + (p.bid ?? 0), 0)}/${d.handSize}枚</span>`;
    }

    // 宣言と、取ったトリックの数（宣言ぴったりは緑、超えたら赤）
    bidHtml(p) {
        if (p.bid === null) return '<span class="bidchip none" title="宣言前">宣言前</span>';
        const state = p.tricks === p.bid ? 'ok' : p.tricks > p.bid ? 'over' : '';
        return `<span class="bidchip ${state}" title="取ったトリック／宣言" aria-label="宣言${p.bid}・取った${p.tricks}"><i>取</i>${p.tricks}<i>宣</i>${p.bid}</span>`;
    }

    dealerBadge(d, p) {
        return d.dealer === p.id ? '<span class="lead-badge" title="親（ディーラー）。最後に宣言する">親</span>' : '';
    }

    renderSeats() {
        const d = this.display;
        const n = d.players.length;
        $('#table').dataset.n = String(n);
        document.querySelectorAll('#table .seat').forEach(el => el.remove());
        const html = d.players.filter(p => p.id !== this.view.you).map(p => {
            const active = d.phase !== 'end' && d.turn === p.id;
            return `<div class="seat seat-${this.posOf(p.id)} ${active ? 'active' : ''}" data-seat="${p.id}" data-pos="${this.posOf(p.id)}">
                <div class="s-head"><span class="s-name">${escapeHtml(p.name)}</span><span class="total" title="点の合計">${p.score}</span></div>
                <div class="s-score">${this.bidHtml(p)}${this.dealerBadge(d, p)}</div></div>`;
        }).join('');
        $('#table').insertAdjacentHTML('afterbegin', html);
    }

    renderTrick() {
        const d = this.display;
        const who = $('#trick-who');
        who.hidden = !d.winner;
        if (d.winner) {
            const seat = d.trick.find(t => t.card === d.winner).seat;
            who.textContent = seat === this.view.you ? 'あなたが取った' : `${d.players[seat].name}が取った`;
        }
        $('#trick').innerHTML = d.trick.map(t => `<div class="slot slot-${this.posOf(t.seat)}">${cardHtml(t.card, { cls: t.card === d.winner ? 'winning' : '' })}</div>`).join('');
    }

    renderMe() {
        const d = this.display;
        const me = d.players[this.view.you];
        const active = d.phase !== 'end' && d.turn === me.id;
        $('#me').className = `me ${active ? 'active' : ''}`;
        $('#me').innerHTML = `<span class="me-name">${escapeHtml(me.name)}</span>${this.dealerBadge(d, me)}
            <span class="s-score">${this.bidHtml(me)}<span class="total" title="点の合計">${me.score}</span></span>`;
    }

    renderHand() {
        const d = this.display;
        if (!d) return;
        const playing = this.canPlay();
        const legal = playing ? this.view.legal : null;
        const hand = d.hand;
        // 多いときは3段まで増やして並べる
        const rows = Math.min(3, Math.max(1, Math.ceil(hand.length / MAX_ROW)));
        const cols = Math.max(1, Math.ceil(hand.length / rows));
        const rowHtml = (cards) => `<div class="hand-row">${cards.map(card => {
            const cls = [
                legal && !legal.includes(card) ? 'disabled' : '',
                card === this.picked ? 'picked' : ''
            ].join(' ');
            return cardHtml(card, { cls, attrs: playing ? 'role="button"' : '' });
        }).join('')}</div>`;
        $('#hand').className = `hand ${playing ? 'playable' : ''}`;
        $('#hand').style.setProperty('--cols', Math.max(cols, 4));
        $('#hand').innerHTML = Array.from({ length: rows }, (_, i) => rowHtml(hand.slice(i * cols, (i + 1) * cols))).join('');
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
            const forbidden = view.forbidden;
            const label = forbidden === null ? '<span class="act-label">宣言</span>'
                : `<span class="act-label muted bid-note">合計は${view.handSize}にできない<br>${forbidden}は宣言不可</span>`;
            html = `${label}
                <button type="button" class="btn step" data-act="minus" aria-label="1つ減らす">−</button>
                <b class="bid-value" aria-live="polite">${this.bidValue}</b>
                <button type="button" class="btn step" data-act="plus" aria-label="1つ増やす">＋</button>
                <button type="button" class="btn primary" data-act="bid">宣言する</button>`;
        } else if (this.canPlay()) {
            html = this.picked
                ? `${cardHtml(this.picked, { cls: 'tiny' })}<button class="btn primary" data-act="play">出す</button>`
                : '<span class="act-label muted">出す札を選ぶ</span><button class="btn primary" data-act="play" disabled>出す</button>';
        } else if (this.idle() && view.turn !== null && view.phase !== 'end') {
            html = `<span class="act-label muted">${escapeHtml(view.players[view.turn].name)}の${view.phase === 'bid' ? '宣言' : '番'}</span>`;
        }
        $('#actions').innerHTML = html;
        this.markHint();
    }

    // ---- ダイアログ ----

    // 過ぎたトリックと宣言（ログは、全員に見せてよいことだけ）
    showLog() {
        $('#log').innerHTML = (this.view?.logs ?? []).map(line => `<li>${escapeHtml(line)}</li>`).join('');
        $('#log-dialog').showModal();
        $('#log').scrollTop = $('#log').scrollHeight;
    }

    showRoundResult(event) {
        const players = this.view.players;
        $('#round-title').textContent = `第${event.round}ラウンドの結果`;
        const banner = $('#round-win');
        banner.hidden = false;
        const exact = players.filter((_, seat) => event.added[seat] > 0).map(p => (p.id === this.view.you ? 'あなた' : p.name));
        banner.textContent = exact.length === 0 ? 'ぴったりの人はいませんでした' : `ぴったり：${exact.join('・')}`;
        const order = [...players.keys()].sort((a, b) => event.scores[b] - event.scores[a] || a - b);
        $('#round-list').innerHTML = order.map(seat => `<li class="${seat === this.view.you ? 'mine' : ''}">
            <span class="r-name">${escapeHtml(players[seat].name)}</span>
            <span class="r-hand">宣言${event.bids[seat]}・取った${event.tricks[seat]}</span>
            <span class="r-plus ${event.added[seat] > 0 ? '' : 'miss'}">${event.added[seat] > 0 ? `+${event.added[seat]}` : '外れ'}</span>
            <b class="r-score">${event.scores[seat]}</b></li>`).join('');
        $('#round-note').textContent = event.round >= event.state.rounds ? '' : '全ラウンドの合計が、一番高い人の勝ちです';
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
        const players = this.view.players;
        const you = this.view.you;
        const youWon = winners.includes(you);
        $('#result-title').textContent = youWon ? (winners.length > 1 ? (winners.length === players.length ? '引き分け' : '同点で勝ち') : 'あなたの勝ち') : `${winners.map(id => players[id].name).join('と')}の勝ち`;
        const order = [...players.keys()].sort((a, b) => scores[b] - scores[a] || a - b);
        $('#result-list').innerHTML = order.map(seat => `<li class="${winners.includes(seat) ? 'winner' : ''} ${seat === you ? 'mine' : ''}">
            <span class="r-name">${escapeHtml(players[seat].name)}</span>
            ${players[seat].exact === undefined ? '' : `<span class="r-hand">ぴったり${players[seat].exact}/${this.view.rounds}</span>`}
            ${this.lastRound?.added !== undefined ? `<span class="r-plus">最後 +${this.lastRound.added[seat]}</span>` : ''}<b class="r-score">${scores[seat]}</b></li>`).join('');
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
