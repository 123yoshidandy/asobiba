/**
 * 画面（タイトル・ゲーム・ラウンドの結果・最後の結果・履歴・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 届いたイベントを順に再生して見せる（各イベントには、その時点の全員に見せてよい状態が付いている）
 * 自分の手札は、配る・ナポレオンになる・捨てる・出すのイベントで追いかける（再生の途中では、ビューの手札より遅れている）
 * 席は、自分を下にして、ほかの人を手番の順に左から並べる
 */

import {
    PLAYERS, SUITS, RANKS, JOKER, MIN_BID, MAX_BID, NO_TRUMP, RULES, ROUND_CHOICES, SUIT_NAMES, KITTY_SIZE,
    sortCards, outranks, trumpOfSuit, facesIn, specialMark, judgeTrick, REASON_NAMES, mightyOf, rightJackOf, leftJackOf, leadSuitOf, cardText, rankLabel, suitOf,
    normalizeRules, normalizeRounds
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

const GAME = 'napoleon';
const SETTINGS_KEY = 'napoleon.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3', 'CPU4'];
// 再生の間（ミリ秒）
const STEP_MS = { deal: 650, bid: 700, noBid: 1200, napoleon: 1300, discard: 500, adjutant: 1300, play: 420, reveal: 1100, trick: 800, sweep: 520 };
const BANNER_MS = 1100;
const TRUMP_COLOR = { S: 'black', C: 'black', H: 'red', D: 'red' };

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const suitWord = (suit) => (suit === NO_TRUMP ? '切り札なし' : SUIT_NAMES[suit]);
const suitHtml = (suit) => (suit === NO_TRUMP ? '<span class="nt">切り札なし</span>' : suitIcon(suit));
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
        this.lastSeq = 0;
        this.picked = null;     // 出すために選んだ札
        this.jokerSuit = null;  // ジョーカーで始めるときに選んだマーク
        this.discardPick = [];  // 捨てるために選んだ札
        this.bidPick = null;    // 選んでいる宣言 { count, suit }
        this.adjPick = null;    // 選んでいる副官の札（'first' は先取り副官）
        this.adjSuit = 'S';     // 副官の札の選び方で開いているマーク（'JO' はジョーカー）
        const onOff = [{ value: 'on', label: 'あり' }, { value: 'off', label: 'なし' }];
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）。部屋の設定で、ラウンドの数・ルール・CPU の強さを選ぶ
        this.online = new NetplayLobby({
            title: 'ナポレオン',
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
        this.couldAct = false;
        this.display = null;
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

    resetPicks() {
        this.picked = null;
        this.jokerSuit = null;
        this.discardPick = [];
        this.bidPick = null;
        this.adjPick = null;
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
        $('#title-art').innerHTML = ['AS', 'JS', JOKER, 'JC', 'AH'].map((card, i) => cardHtml(card, { cls: `fan fan-${i}` })).join('');
    }

    // ---- 操作 ----

    idle() {
        return this.queue.length === 0 && this.timer === null && !this.stepping && !this.paused;
    }

    napoleonSeat() {
        return this.view?.contract?.seat ?? null;
    }

    canBid() {
        const view = this.view;
        return !!view && this.idle() && view.phase === 'bid' && view.turn === view.you;
    }

    canDiscard() {
        const view = this.view;
        return !!view && this.idle() && view.phase === 'discard' && this.napoleonSeat() === view.you;
    }

    canDesignate() {
        const view = this.view;
        return !!view && this.idle() && view.phase === 'adjutant' && this.napoleonSeat() === view.you;
    }

    canPlay() {
        const view = this.view;
        return !!view && this.idle() && view.phase === 'play' && view.turn === view.you;
    }

    leading() {
        return this.view.trick.length === 0;
    }

    // 次に宣言できる、いちばん小さい枚数（なければ null）
    neededCount(suit) {
        const highest = this.view.highest;
        if (!highest) return MIN_BID;
        const count = suit === NO_TRUMP && highest.suit !== NO_TRUMP ? highest.count : highest.count + 1;
        return count > MAX_BID ? null : count;
    }

    // 宣言の選び方：マークを変えたら、出せる最小の枚数に合わせる
    currentBid() {
        const suit = this.bidPick?.suit ?? 'S';
        const need = this.neededCount(suit);
        const count = Math.max(this.bidPick?.count ?? 0, need ?? MAX_BID + 1);
        return { count, suit, valid: need !== null && count <= MAX_BID && outranks({ count, suit }, this.view.highest) };
    }

    pickCard(card) {
        if (this.canDiscard()) {
            const i = this.discardPick.indexOf(card);
            music.play(i >= 0 ? 'cancel' : 'select');
            if (i >= 0) this.discardPick.splice(i, 1);
            else if (this.discardPick.length < KITTY_SIZE) this.discardPick.push(card);
            else this.discardPick = [...this.discardPick.slice(1), card]; // 4枚目を押したら、一番前に選んだ札と入れ替える
            this.renderHand();
            this.renderActions();
            return;
        }
        if (!this.canPlay()) return;
        if (!this.view.legal.includes(card)) {
            music.play('error');
            this.toast(`${suitWord(leadSuitOf(this.view.trick))}を出してください`);
            return;
        }
        // 選んだ札をもう一度押したら出す
        if (this.picked === card) return this.act('play');
        music.play('select');
        this.picked = card;
        if (card !== JOKER) this.jokerSuit = null;
        this.render();
    }

    act(act) {
        if (act === 'bid' && this.canBid()) {
            const { count, suit, valid } = this.currentBid();
            if (!valid) return;
            this.bidPick = null;
            this.controller?.send({ type: 'bid', count, suit });
        } else if (act === 'pass' && this.canBid()) {
            this.bidPick = null;
            this.controller?.send({ type: 'pass' });
        } else if (act === 'discard' && this.canDiscard() && this.discardPick.length === KITTY_SIZE) {
            const cards = this.discardPick;
            this.discardPick = [];
            this.controller?.send({ type: 'discard', cards });
        } else if (act === 'adjutant' && this.canDesignate() && this.adjPick) {
            const pick = this.adjPick;
            this.adjPick = null;
            this.controller?.send(pick === 'first' ? { type: 'adjutant', first: true } : { type: 'adjutant', card: pick });
        } else if (act === 'play' && this.canPlay() && this.picked) {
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

    // 場の中の操作（宣言の枚数とマーク・副官の札・ジョーカーのマーク）
    centerClick(event) {
        const button = event.target.closest('button');
        if (!button) return;
        const d = button.dataset;
        if (d.bidStep !== undefined && this.canBid()) {
            const bid = this.currentBid();
            const count = Math.min(MAX_BID, Math.max(this.neededCount(bid.suit) ?? MAX_BID, bid.count + Number(d.bidStep)));
            this.bidPick = { count, suit: bid.suit };
        } else if (d.bidSuit !== undefined && this.canBid()) {
            this.bidPick = { count: this.bidPick?.count ?? 0, suit: d.bidSuit };
        } else if (d.adjSuit !== undefined && this.canDesignate()) {
            this.adjSuit = d.adjSuit;
            if (d.adjSuit === JOKER) this.adjPick = JOKER;
        } else if (d.adjCard !== undefined && this.canDesignate()) {
            this.adjPick = d.adjCard;
        } else if (d.adjFirst !== undefined && this.canDesignate()) {
            this.adjPick = 'first';
        } else if (d.jokerSuit !== undefined && this.canPlay()) {
            this.jokerSuit = d.jokerSuit;
        } else {
            return;
        }
        music.play('select');
        this.renderCenter();
        this.renderActions();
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
        const received = view.phase === 'discard' || view.phase === 'adjutant' ? view.kitty.filter(c => view.hand.includes(c)) : [];
        return { ...structuredClone(view), received, winner: null };
    }

    // イベントの状態に、画面で追いかける自分の手札などを足す
    withState(event, change = {}) {
        return { ...structuredClone(event.state), you: this.view.you, hand: this.display.hand, received: this.display.received ?? [], discards: this.display.discards ?? [], winner: null, ...change };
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
            this.display = this.withState(event, { hand: event.hand, received: [] });
            this.resetPicks();
            this.render();
            this.dealIn();
            return STEP_MS.deal;
        case 'bid':
        case 'pass':
            this.display = this.withState(event);
            this.render();
            return STEP_MS.bid;
        case 'noBid':
            this.display = this.withState(event);
            this.render();
            this.banner('全員パス。配り直し');
            return STEP_MS.noBid;
        case 'napoleon': {
            // ナポレオンは場の3枚を取る（取った札には印を付ける）
            const hand = event.seat === you ? sortCards([...this.display.hand, ...event.kitty]) : this.display.hand;
            this.display = this.withState(event, { hand, received: event.seat === you ? event.kitty : [] });
            this.render();
            this.banner(`${this.nameOf(event.seat)}がナポレオン`);
            return STEP_MS.napoleon;
        }
        case 'discard': {
            const hand = event.seat === you ? this.display.hand.filter(c => !event.cards.includes(c)) : this.display.hand;
            this.display = this.withState(event, { hand, received: [], discards: event.seat === you ? event.cards : [] });
            this.discardPick = [];
            this.render();
            return STEP_MS.discard;
        }
        case 'adjutant':
            this.display = this.withState(event);
            this.render();
            this.banner('副官を指名');
            return STEP_MS.adjutant;
        case 'lead':
            this.display = this.withState(event, { received: [] });
            this.render();
            return 0;
        case 'play': {
            const from = event.seat === you ? rectOf($(`#hand .card[data-card="${event.card}"]`)) : rectOf(this.seatEl(event.seat));
            const hand = event.seat === you ? this.display.hand.filter(c => c !== event.card) : this.display.hand;
            this.display = this.withState(event, { hand });
            this.render();
            const target = $(`#center .card[data-card="${event.card}"]`);
            fly(cardHtml(event.card, { mark: this.markOf(event.card) }), from, rectOf(target), { hide: target, size: rectOf(target) });
            return STEP_MS.play;
        }
        case 'reveal':
            this.display = this.withState(event);
            this.render();
            this.banner(event.adjutant === null ? 'ナポレオンはひとり' : `${this.nameOf(event.adjutant)}が副官`);
            return STEP_MS.reveal;
        case 'trick': {
            // 5枚を見せたまま、取る札を光らせる。続けて取った人へ集める。特別な決まりで取ったときは、理由も出す
            this.display.winner = event.cards.find(t => t.seat === event.winner).card;
            const { reason } = judgeTrick(event.cards, this.markContext());
            this.display.reason = reason ? `${REASON_NAMES[reason]}：${this.nameOf(event.winner)}が取る` : '';
            this.renderCenter();
            this.queue.unshift({ type: 'sweep', winner: event.winner, state: event.state });
            return STEP_MS.trick + (reason ? 600 : 0);
        }
        case 'sweep': {
            const rects = [...document.querySelectorAll('#center .card')].map(el => ({ card: el.dataset.card, rect: rectOf(el) }));
            this.display = this.withState(event, { trick: [] });
            this.render();
            const to = rectOf(this.seatEl(event.winner));
            rects.forEach(({ card, rect }, i) => fly(cardHtml(card, { mark: this.markOf(card) }), rect, to, { delay: i * 40 }));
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
        case 'bid': return music.play(event.seat === you ? 'select' : 'notify');
        case 'pass': return music.play('cancel');
        case 'napoleon': return music.play(event.seat === you ? 'gain' : 'notify');
        case 'discard': return music.play('draw');
        case 'adjutant': return music.play('notify');
        case 'play': return music.play(event.seat === you ? 'place' : 'notify');
        case 'reveal': return music.play('notify');
        case 'trick':
            if (event.winner === you) music.play(event.faces > 0 ? 'gain' : 'capture', { delay: 0.15 });
            return;
        case 'roundEnd': return music.play(event.added[you] > 0 ? 'gain' : 'pay');
        case 'end': return music.play(event.winners.includes(you) ? 'win' : 'lose');
        }
    }

    // ---- 特別な札 ----

    markContext() {
        const d = this.display;
        return { trump: trumpOfSuit(d?.contract?.suit), rules: d?.rules ?? {} };
    }

    // 切り札が決まる前（宣言中）は、印を付けない
    markOf(card) {
        return this.display?.contract && this.display.phase !== 'bid' ? specialMark(card, this.markContext()) : null;
    }

    // ---- ヒント ----

    showHint() {
        if (!this.canAct() || this.controller?.isOnline) return;
        const command = suggest(this.controller.game, this.view.you);
        if (!command) return;
        music.play('select');
        this.hint = { at: this.controller.game.commands.length, command };
        switch (command.type) {
        case 'bid': this.bidPick = { count: command.count, suit: command.suit }; break;
        case 'discard': this.discardPick = [...command.cards]; break;
        case 'adjutant':
            this.adjPick = command.card;
            this.adjSuit = command.card === JOKER ? JOKER : suitOf(command.card);
            break;
        case 'play':
            this.picked = command.card;
            this.jokerSuit = command.suit ?? null;
            break;
        }
        this.render();
    }

    canAct() {
        return this.canBid() || this.canDiscard() || this.canDesignate() || this.canPlay();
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
        const c = hint.command;
        const cards = c.type === 'discard' ? c.cards : c.type === 'play' ? [c.card] : [];
        cards.forEach(card => $(`#hand .card[data-card="${card}"]`)?.classList.add('recommended'));
        if (c.type === 'adjutant') $(`#center [data-adj-card="${c.card}"]`)?.classList.add('recommended');
        $(`#actions [data-act="${c.type}"]`)?.classList.add('recommended');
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
        if (!this.canDiscard()) this.discardPick = [];
        if (!this.canBid()) this.bidPick = null;
        if (!this.canDesignate()) this.adjPick = null;
        // 出せる札が1枚だけなら、選んだ状態にしておく（ジョーカーで始めるときは、マークも選ぶので除く）
        if (this.canPlay() && view.legal.length === 1 && !(view.legal[0] === JOKER && this.leading())) this.picked = view.legal[0];
        if (this.canDesignate() && !this.adjPick) this.adjSuit = trumpOfSuit(view.contract.suit) ?? 'S';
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

    // 役の札（ナポレオン・副官）。副官は、わかっているときだけ
    roleBadge(seat, short = false) {
        const d = this.display;
        if (d.contract?.seat === seat) return `<span class="badge nap">${short ? 'ナポ' : 'ナポレオン'}</span>`;
        if (d.revealed && d.adjutant === seat) return '<span class="badge adj">副官</span>';
        if (seat === d.you && this.view.youAdjutant && d.phase === 'play') return '<span class="badge adj">副官</span>';
        return '';
    }

    // 席の様子（宣言中は宣言・パス、考え中）
    statusHtml(p) {
        const d = this.display;
        if (d.phase === 'bid') {
            const bid = d.bids[p.id];
            if (bid === 'pass') return '<span class="s-status pass">パス</span>';
            if (bid) return `<span class="s-status bid ${d.highest?.seat === p.id ? 'top' : ''}">${bid.count}${suitHtml(bid.suit)}</span>`;
        }
        const acting = (d.phase === 'bid' && d.turn === p.id) || (['discard', 'adjutant'].includes(d.phase) && d.contract?.seat === p.id) || (d.phase === 'play' && d.turn === p.id);
        if (acting && p.id !== this.view.you) return '<span class="thinking" aria-label="考えています"><i></i><i></i><i></i></span>';
        return '';
    }

    renderSeats() {
        const d = this.display;
        const you = this.view.you;
        const others = Array.from({ length: PLAYERS - 1 }, (_, i) => d.players[(you + 1 + i) % PLAYERS]);
        $('#seats').innerHTML = others.map(p => {
            const active = (d.phase === 'bid' || d.phase === 'play') && d.turn === p.id;
            return `<div class="seat ${active ? 'active' : ''} ${d.phase === 'bid' && d.bids[p.id] === 'pass' ? 'out' : ''}" data-seat="${p.id}">
                <div class="s-line"><span class="s-name">${escapeHtml(p.name)}</span>${this.roleBadge(p.id, true)}${this.statusHtml(p)}</div>
                <div class="s-line"><span class="s-count" title="手札">${p.count}</span>${d.phase === 'play' || d.phase === 'end' ? `<span class="s-faces" title="取った絵札">${p.faces}</span>` : ''}<span class="s-score">${p.score}点</span></div>
            </div>`;
        }).join('');
    }

    // 宣言と副官の表示（場の上の1行）
    renderContract() {
        const d = this.display;
        let html = '';
        if (d.phase === 'bid') {
            html = d.highest
                ? `<span class="c-label">宣言</span><b>${escapeHtml(this.nameOf(d.highest.seat))}</b> ${d.highest.count}枚 ${suitHtml(d.highest.suit)}`
                : '<span class="c-label">宣言</span><span class="muted">まだありません</span>';
        } else if (d.contract) {
            const { seat, count, suit } = d.contract;
            const napoleon = d.players[seat];
            const side = napoleon.faces + (d.revealed && d.adjutant !== null && d.adjutant !== undefined ? d.players[d.adjutant].faces : 0);
            const unknown = !d.revealed && d.phase === 'play';
            let adjutant = '';
            if (d.adjutantMode === 'card') {
                adjutant = `${cardChip(d.adjutantCard)}${d.revealed ? (d.adjutant === null ? ' ひとり' : ` ${escapeHtml(this.nameOf(d.adjutant))}`) : ''}`;
            } else if (d.adjutantMode === 'first') {
                adjutant = `<span class="muted">最初のトリックを取った人</span>${d.revealed ? (d.adjutant === null ? ' ひとり' : ` ${escapeHtml(this.nameOf(d.adjutant))}`) : ''}`;
            } else {
                adjutant = '<span class="muted">指名前</span>';
            }
            html = `<span class="c-item"><b>${escapeHtml(this.nameOf(seat))}</b> ${count}枚 ${suitHtml(suit)}</span>
                <span class="c-item"><span class="c-label">副官</span>${adjutant}</span>
                ${d.phase === 'play' || d.phase === 'end' ? `<span class="c-item"><span class="c-label">絵札</span><b>${side}${unknown ? '+?' : ''}</b>/${count}</span>` : ''}`;
        }
        $('#contract').innerHTML = html;
    }

    // 場の真ん中：宣言の選び方・場の札・副官の選び方・出されたトリック
    renderCenter() {
        const d = this.display;
        let html = '';
        if (d.phase === 'bid') html = this.canBid() ? this.bidPanelHtml() : this.waitHtml(d.turn, '宣言しています');
        else if (d.phase === 'discard') html = this.canDiscard() ? this.kittyHtml() : this.waitHtml(d.contract?.seat, '場の札を取って、捨てる札を選んでいます', true);
        else if (d.phase === 'adjutant') html = this.canDesignate() ? this.adjutantPanelHtml() : this.waitHtml(d.contract?.seat, '副官を決めています');
        else if (this.canPlay() && this.picked === JOKER && this.leading()) html = this.jokerPanelHtml();
        else html = this.trickHtml();
        $('#center').innerHTML = html;
    }

    waitHtml(seat, text, backs = false) {
        if (seat === null || seat === undefined) return '';
        return `<div class="center-note">${backs ? `<div class="kitty-row">${[0, 1, 2].map(() => backHtml()).join('')}</div>` : ''}<b>${escapeHtml(this.nameOf(seat))}</b>が${text}</div>`;
    }

    bidPanelHtml() {
        const { count, suit } = this.currentBid();
        const min = this.neededCount(suit) ?? MAX_BID;
        const suits = [...SUITS, NO_TRUMP].map(s => `<button type="button" data-bid-suit="${s}" aria-pressed="${s === suit}" aria-label="${suitWord(s)}" class="suit-btn ${TRUMP_COLOR[s] ?? ''} ${s === suit ? 'on' : ''}">${s === NO_TRUMP ? '<span class="nt">なし</span>' : suitIcon(s)}</button>`).join('');
        return `<div class="panel bid-panel">
            <div class="panel-title">取る絵札の枚数と、切り札</div>
            <div class="bid-count">
                <button type="button" class="step" data-bid-step="-1" aria-label="減らす" ${count <= min ? 'disabled' : ''}>−</button>
                <b>${count}<small>枚</small></b>
                <button type="button" class="step" data-bid-step="1" aria-label="増やす" ${count >= MAX_BID ? 'disabled' : ''}>＋</button>
            </div>
            <div class="bid-suits" role="radiogroup" aria-label="切り札">${suits}</div>
        </div>`;
    }

    kittyHtml() {
        const cards = this.view.kitty;
        return `<div class="panel"><div class="panel-title">場の札を取りました（手札に青い印）</div><div class="kitty-row">${cards.map(c => cardHtml(c, { mark: this.markOf(c) })).join('')}</div></div>`;
    }

    adjutantPanelHtml() {
        const d = this.display;
        const own = new Set([...d.hand, ...(d.discards ?? this.view.discards)]);
        const trump = trumpOfSuit(d.contract.suit);
        const special = new Set([mightyOf(trump), rightJackOf(trump), leftJackOf(trump)]);
        const tabs = [...SUITS, JOKER].map(s => `<button type="button" data-adj-suit="${s}" aria-label="${s === JOKER ? 'ジョーカー' : SUIT_NAMES[s]}" aria-pressed="${s === this.adjSuit}" class="tab ${s === this.adjSuit ? 'on' : ''} ${TRUMP_COLOR[s] ?? ''}">${s === JOKER ? 'JOKER' : suitIcon(s)}</button>`).join('');
        const first = d.rules.firstTrick ? `<button type="button" data-adj-first class="tab wide ${this.adjPick === 'first' ? 'on' : ''}" title="最初のトリックを取った人">先取り</button>` : '';
        let grid;
        if (this.adjSuit === JOKER) {
            grid = `<button type="button" data-adj-card="${JOKER}" class="rank joker ${this.adjPick === JOKER ? 'on' : ''} ${own.has(JOKER) ? 'own' : ''}">ジョーカー</button>`;
        } else {
            grid = [...RANKS].reverse().map(r => {
                const card = r + this.adjSuit;
                return `<button type="button" data-adj-card="${card}" class="rank ${TRUMP_COLOR[this.adjSuit]} ${this.adjPick === card ? 'on' : ''} ${own.has(card) ? 'own' : ''} ${special.has(card) ? 'special' : ''}">${rankLabel(card)}</button>`;
            }).join('');
        }
        return `<div class="panel adj-panel">
            <div class="panel-title">副官にする札を選ぶ</div>
            <div class="adj-tabs">${tabs}${first}</div>
            <div class="adj-grid ${this.adjSuit === JOKER ? 'joker' : ''}">${grid}</div>
        </div>`;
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
            ${cardHtml(t.card, { cls: t.card === d.winner ? 'winning' : '', mark: this.markOf(t.card) })}
            <span class="slot-name">${escapeHtml(this.nameOf(t.seat))}</span>
            ${i === 0 && t.card === JOKER ? `<span class="slot-suit">${suitIcon(t.suit)}</span>` : ''}
        </div>`).join('')}</div>${d.reason ? `<div class="center-note"><b>${escapeHtml(d.reason)}</b></div>` : d.trick[0].card !== JOKER ? '' : `<div class="center-note">${suitIcon(lead)} を出す</div>`}`;
    }

    renderMe() {
        const d = this.display;
        const me = d.players[this.view.you];
        const active = ((d.phase === 'bid' || d.phase === 'play') && d.turn === me.id) || this.canDiscard() || this.canDesignate();
        $('#me').className = `me ${active ? 'active' : ''}`;
        const note = this.view.youAdjutant && d.phase === 'play' && !d.revealed ? '<span class="me-note">あなたが副官</span>' : this.view.youAlone && d.phase === 'play' && !d.revealed ? '<span class="me-note">ひとり</span>' : '';
        $('#me').innerHTML = `<span class="me-name">${escapeHtml(me.name)}</span>${this.roleBadge(me.id)}${this.statusHtml(me)}${note}
            ${d.phase === 'play' || d.phase === 'end' ? `<span class="s-faces" title="取った絵札">${me.faces}</span>` : ''}
            <span class="s-score">${me.score}点</span>`;
    }

    renderHand() {
        const d = this.display;
        if (!d) return;
        const playing = this.canPlay();
        const discarding = this.canDiscard();
        const legal = playing ? this.view.legal : null;
        const hand = d.hand;
        // 7枚までの段に、同じくらいの枚数ずつ並べる
        const rows = Math.max(1, Math.ceil(hand.length / 7));
        const per = Math.ceil(hand.length / rows);
        const cardOf = (card) => {
            const cls = [
                legal && !legal.includes(card) ? 'disabled' : '',
                card === this.picked || this.discardPick.includes(card) ? 'picked' : '',
                (d.received ?? []).includes(card) ? 'received' : ''
            ].join(' ');
            return cardHtml(card, { cls, attrs: playing || discarding ? 'role="button"' : '', mark: this.markOf(card) });
        };
        $('#hand').className = `hand ${playing || discarding ? 'playable' : ''}`;
        $('#hand').innerHTML = Array.from({ length: rows }, (_, r) =>
            `<div class="hand-row">${hand.slice(r * per, (r + 1) * per).map(cardOf).join('')}</div>`).join('');
    }

    // 終局の盤を見ている間の、操作の欄（観戦者には「もう一度」を出さない）
    renderEndActions() {
        const spectator = [this.view.you, this.view.seat].includes(null);
        const again = spectator ? '' : '<button type="button" class="btn primary" data-end="again">もう一度</button>';
        $('#actions').innerHTML = `<div class="act-buttons"><button type="button" class="btn secondary" data-end="result">結果</button>${again}</div>`;
    }

    renderActions() {
        // 終局の盤を見ている間は、「結果」と「もう一度」を出す
        if (this.view?.phase !== 'end') this.resultClosed = false;
        else if (this.resultClosed) return this.renderEndActions();
        const view = this.view;
        const d = this.display;
        if (!view || !d) return;
        let html = '';
        const label = (text, cls = '') => `<span class="act-label ${cls}">${text}</span>`;
        if (this.canBid()) {
            const { count, suit, valid } = this.currentBid();
            html = `${label(valid ? `${count}枚 ${suitHtml(suit)} で宣言` : 'この宣言はできません', valid ? '' : 'warn')}
                <div class="act-buttons"><button class="btn secondary" data-act="pass">パス</button>
                <button class="btn primary" data-act="bid" ${valid ? '' : 'disabled'}>宣言</button></div>`;
        } else if (this.canDiscard()) {
            const faces = facesIn(this.discardPick);
            html = `${label(`${faces ? `絵札${faces}枚は数えません` : '捨てる札を選ぶ'}<b class="count">${this.discardPick.length}/${KITTY_SIZE}</b>`, faces ? 'warn' : '')}
                <div class="act-buttons"><button class="btn primary" data-act="discard" ${this.discardPick.length === KITTY_SIZE ? '' : 'disabled'}>捨てる</button></div>`;
        } else if (this.canDesignate()) {
            const pick = this.adjPick;
            const text = !pick ? '副官にする札を選ぶ' : pick === 'first' ? '副官：最初のトリックを取った人'
                : `副官：${cardChip(pick)}${[...d.hand, ...(d.discards ?? [])].includes(pick) ? '（自分の札なので、ひとり）' : ''}`;
            html = `${label(text, pick ? '' : 'muted')}<div class="act-buttons"><button class="btn primary" data-act="adjutant" ${pick ? '' : 'disabled'}>指名する</button></div>`;
        } else if (this.canPlay()) {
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
            const waiting = view.phase === 'play' ? `${escapeHtml(view.players[view.turn]?.name ?? '')}の番`
                : view.phase === 'bid' ? `${escapeHtml(view.players[view.turn]?.name ?? '')}の宣言を待っています` : 'ナポレオンを待っています';
            html = label(view.phase === 'play' && view.turn === view.you ? '' : waiting, 'muted');
        }
        $('#actions').innerHTML = html;
        this.markHint();
    }

    // ---- ダイアログ ----

    showLog() {
        const logs = this.view?.logs ?? [];
        $('#log').innerHTML = logs.map(text => `<li class="${/^第\d+ラウンド$/.test(text) ? 'head' : ''}">${escapeHtml(text)}</li>`).join('');
        $('#log-dialog').showModal();
        $('#log').scrollTop = $('#log').scrollHeight;
    }

    showRoundResult(event) {
        const players = this.view.players;
        const you = this.view.you;
        $('#round-title').textContent = `第${event.round}ラウンドの結果`;
        const seatName = (seat) => (seat === you ? 'あなた' : players[seat].name);
        const order = [...players.keys()].sort((a, b) => event.added[b] - event.added[a]);
        $('#round-list').innerHTML = order.map(seat => {
            const role = seat === event.napoleon ? 'ナポレオン' : seat === event.adjutant ? '副官' : '守る';
            return `<li class="${seat === you ? 'mine' : ''}">
                <span class="r-name">${escapeHtml(players[seat].name)}</span><span class="r-tag ${seat === event.napoleon ? 'nap' : ''}">${role}</span>
                <span class="r-plus ${event.added[seat] < 0 ? 'minus' : ''}">${event.added[seat] > 0 ? '+' : ''}${event.added[seat]}</span>
                <b class="r-score">${event.scores[seat]}</b></li>`;
        }).join('');
        const alone = event.adjutant === null ? '（ひとり）' : '';
        $('#round-note').innerHTML = `${escapeHtml(seatName(event.napoleon))}は ${event.declared}枚 ${suitHtml(event.suit)} の宣言で、絵札${event.side}枚${alone}。<b>${event.win ? '勝ち' : '負け'}</b><br>${this.unitText(event)}`;
        $('#round-result').showModal();
    }

    // 点の決まり方（1単位の中身と、役ごとの倍率）
    unitText(event) {
        const roles = event.adjutant === null ? 'ナポレオン×4・守る各1' : 'ナポレオン×2・副官×1・守る各1';
        if (event.unit === undefined) return roles;
        const base = event.win ? `取った${event.side}−12` : `宣言${event.declared}−取った${event.side}`;
        const unit = event.suit === NO_TRUMP ? `（${base}）×切り札なしの2` : base;
        return `1単位＝${unit}＝${event.unit}点。${roles}`;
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
        const order = [...players.keys()].sort((a, b) => scores[b] - scores[a]);
        $('#result-list').innerHTML = order.map(seat => `<li class="${winners.includes(seat) ? 'winner' : ''} ${seat === you ? 'mine' : ''}">
            <span class="r-name">${escapeHtml(players[seat].name)}</span>
            ${this.lastRound?.added !== undefined ? `<span class="r-plus${this.lastRound?.added?.[seat] < 0 ? ' minus' : ''}">最後 ${this.lastRound.added[seat] > 0 ? '+' : ''}${this.lastRound.added[seat]}</span>` : ''}<b class="r-score">${scores[seat]}</b></li>`).join('');
        const last = this.lastRound;
        $('#result-note').hidden = !last?.added;
        $('#result-note').innerHTML = last?.added
            ? `最後の回：${escapeHtml(players[last.napoleon].name)}は ${last.declared}枚の宣言で、絵札${last.side}枚。<b>${last.win ? '勝ち' : '負け'}</b><br>${this.unitText(last)}`
            : '';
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
