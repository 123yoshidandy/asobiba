/**
 * 画面（タイトル・ゲーム・ラウンドの結果・最後の結果・履歴・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 届いたイベントを順に再生して見せる（各イベントには、その時点の全員に見せてよい状態が付いている）
 * 自分の手札は、配る・引く・出す・足す・捨てるのイベントで追いかける（再生の途中では、ビューの手札より遅れている）
 * 席は、ほかの人を上に（自分の次の番の人から順に）、自分を下に置く
 */

import {
    ROUND_CHOICES, MIN_PLAYERS, MAX_PLAYERS, cardText, sortCards, bestArrangement, canLayoff, meldShape, meldText,
    normalizeRounds, normalizeCount, handPoints, rankOf, handPoints500, takeableCards, TARGET_500
} from './game.js';
import { LEVELS, normalizeLevel, suggest } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { renderHelpPictures } from './help-pictures.js';
import { symbolsSvg, cardHtml, backHtml } from './art.js';
import { fly, rectOf, reducedMotion } from './animator.js';
import * as Motion from './motion/motion.js';
import { notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'rummy';
const SETTINGS_KEY = 'rummy.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3', 'CPU4'];
const RULE_NAMES = { basic: 'ラミー', 500: 'ラミー500' };
const normalizeRule = (rule) => (rule === '500' ? '500' : 'basic');
const SORT_MODES = { meld: '組順', rank: '数字順', suit: 'マーク順' };
// 再生の間（ミリ秒）
const STEP_MS = { deal: 700, draw: 420, discard: 400, meld: 800, layoff: 520 };
const BANNER_MS = 1000;

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const normalizeSort = (mode) => (Object.hasOwn(SORT_MODES, mode) ? mode : 'meld');
const without = (hand, cards) => hand.filter(c => !cards.includes(c));

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = JSON.parse(localStorage.getItem(key) ?? '{}');
        return { level: normalizeLevel(saved.level), rounds: normalizeRounds(saved.rounds), count: normalizeCount(saved.count), sort: normalizeSort(saved.sort), rule: normalizeRule(saved.rule) };
    } catch {
        return { level: 'normal', rounds: normalizeRounds(), count: 2, sort: 'meld', rule: 'basic' };
    }
}

function saveSettings(settings) {
    try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch { /* 保存できない環境でも遊べるようにする */ }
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
        this.picked = [];       // 選んだ札
        this.fresh = [];        // 取ったばかりの札（印を付ける）
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）。部屋の設定で、ラウンド数と CPU の強さを選ぶ
        this.online = new NetplayLobby({
            title: 'ラミー',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 600,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [
                { key: 'rule', label: 'ルール', options: [{ value: 'basic', label: RULE_NAMES.basic }, { value: '500', label: 'ラミー500（500点まで）' }] },
                { key: 'rounds', label: 'ラウンド', options: ROUND_CHOICES.map(n => ({ value: String(n), label: `${n}回` })) },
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
        this.picked = [];
        this.fresh = [];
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

    // オンライン対戦は、確かめてから部屋を出る（抜けた席は CPU が引き継ぐ）
    goHome() {
        if (this.controller?.isOnline) return this.online.confirmLeave();
        this.showTitle();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const { rounds, level, count, rule } = this.settings;
        const names = [...CPU_NAMES];
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, ...Array.from({ length: count - 1 }, (_, i) => ({ name: names[i], isCPU: true }))];
        this.startGame({ players, options: { rounds, ...(rule === '500' ? { rummy500: true } : {}) }, level });
    }

    // 結果の「もう一度」：終わった対局を始めたときの設定で始める（タイトルの選びは変えない）
    playAgain() {
        if (!loadStartSettings(START_KEY)) return this.newGame();
        const chosen = this.settings;
        this.settings = { ...chosen, ...loadSettings(START_KEY), sort: chosen.sort };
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
        clearTimeout(this.timer);
        this.timer = null;
        ['#round-result', '#result', '#log-dialog', '#pile-dialog'].forEach(id => { if ($(id).open) $(id).close(); });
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
        choose('#rule', 'data-rule', (b) => { this.settings.rule = normalizeRule(b.dataset.rule); });
        choose('#count', 'data-count', (b) => { this.settings.count = normalizeCount(b.dataset.count); });
        choose('#level', 'data-level', (b) => { this.settings.level = normalizeLevel(b.dataset.level); });
        choose('#rounds', 'data-rounds', (b) => { this.settings.rounds = normalizeRounds(b.dataset.rounds); });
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
        $('#assist').addEventListener('click', (event) => {
            const chip = event.target.closest('button.chip[data-cards]');
            if (chip) this.pickChip(chip.dataset.cards.split(','));
        });
        $('#stock-btn').addEventListener('click', () => this.drawFrom('stock'));
        $('#discard-btn').addEventListener('click', () => (this.view?.rummy500 ? this.openPile() : this.drawFrom('discard')));
        $('#pile-list').addEventListener('click', (event) => {
            const card = event.target.closest('button[data-take]');
            if (!card || card.disabled) return;
            $('#pile-dialog').close();
            this.drawFrom('discard', card.dataset.take);
        });
        $('#melds').addEventListener('click', (event) => {
            const meld = event.target.closest('.meld[data-meld]');
            if (meld) this.tapMeld(meld.dataset.meld);
        });
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (!button || button.disabled) return;
            this.act(button.dataset.act);
        });
        $('#me').addEventListener('click', (event) => {
            if (!event.target.closest('.sort-btn')) return;
            const modes = Object.keys(SORT_MODES);
            this.settings.sort = modes[(modes.indexOf(this.settings.sort) + 1) % modes.length];
            saveSettings(this.settings);
            this.renderMe();
            this.renderHand();
        });

        // 長押しでメニューが出ないようにする
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    renderSetup() {
        const s = this.settings;
        const segment = (attr, value, label, on) => `<button data-${attr}="${value}" role="radio" aria-checked="${on}" class="${on ? 'on' : ''}">${label}</button>`;
        $('#count').innerHTML = [2, 3, 4].map(n => segment('count', n, `${n}人`, n === s.count)).join('');
        $('#level').innerHTML = Object.entries(LEVELS).map(([key, label]) => segment('level', key, label, key === s.level)).join('');
        $('#rounds').innerHTML = ROUND_CHOICES.map(n => segment('rounds', n, `${n}回`, n === s.rounds)).join('');
        $('#rule').innerHTML = Object.entries(RULE_NAMES).map(([key, label]) => segment('rule', key, label, key === s.rule)).join('');
        $('#rounds-row').hidden = s.rule === '500';
    }

    renderTitleArt() {
        $('#title-art').innerHTML = ['7H', '8H', '9H', '7S', '7D'].map((card, i) => cardHtml(card, { cls: `fan fan-${i}` })).join('');
    }

    // ---- 操作 ----

    idle() {
        return this.queue.length === 0 && this.timer === null && !this.stepping && !this.paused;
    }

    mine() {
        const view = this.view;
        return !!view && this.idle() && view.turn === view.you;
    }

    // 自分の番の、取る段階か・出す／足す／捨てる段階か
    canDraw() {
        return this.mine() && this.view.phase === 'draw';
    }

    canPlay() {
        return this.mine() && this.view.phase === 'play';
    }

    drawFrom(from, card) {
        if (!this.canDraw()) return;
        this.picked = [];
        this.controller?.send({ type: 'draw', from, ...(card ? { card } : {}) });
    }

    // ラミー500 で、いま捨て札から取れる札（下の札から順）
    takeable() {
        const view = this.view;
        return this.canDraw() ? takeableCards(view.discard, view.hand, view.table, view.stockCount) : [];
    }

    // ラミー500：捨て札の山を並べて見せる。自分が取る番なら、札を押すと、その札と上の札をまとめて取る
    openPile() {
        const pile = this.display?.discard ?? [];
        if (pile.length === 0) return;
        const can = this.takeable();
        if (this.canDraw() && pile.length === 1 && can.length === 1) return this.drawFrom('discard', pile[0]);
        const hint = this.hint?.command;
        $('#pile-list').innerHTML = pile.map((card, i) => {
            const on = can.includes(card);
            return `<button type="button" class="pile-card ${hint?.from === 'discard' && hint.card === card ? 'recommended' : ''}" data-take="${card}" aria-label="${cardText(card)}から${pile.length - i}枚取る" ${on ? '' : 'disabled'}>${cardHtml(card)}</button>`;
        }).join('');
        $('#pile-note').textContent = this.canDraw()
            ? '最後の札が一番上です。押した札と、その後ろの札をまとめて取ります。2枚以上取るときは、押した札をすぐに組に使います'
            : '最後の札が一番上です';
        $('#pile-dialog').showModal();
    }

    pickCard(card) {
        if (this.canDraw()) {
            music.play('error');
            this.toast('先に、山札か捨て札を取ります');
            return;
        }
        if (!this.canPlay()) return;
        const has = this.picked.includes(card);
        music.play(has ? 'cancel' : 'select');
        this.picked = has ? this.picked.filter(c => c !== card) : [...this.picked, card];
        this.renderPlay();
    }

    // 「出せる組」の札を、まとめて選ぶ（もう一度押すと外す）
    pickChip(cards) {
        if (!this.canPlay()) return;
        const same = cards.length === this.picked.length && cards.every(c => this.picked.includes(c));
        music.play(same ? 'cancel' : 'select');
        this.picked = same ? [] : [...cards];
        this.renderPlay();
    }

    reject(message) {
        music.play('error');
        this.toast(message);
    }

    act(act) {
        if (act === 'draw-stock') return this.drawFrom('stock');
        if (act === 'draw-discard') return this.view.rummy500 ? this.openPile() : this.drawFrom('discard');
        if (act === 'draw-pass') return this.drawFrom('pass');
        if (!this.canPlay()) return undefined;
        const cards = this.picked;
        if (act === 'meld') {
            if (!meldShape(cards)) return this.reject('組になる3枚以上を選びます');
            this.picked = [];
            return this.controller?.send({ type: 'meld', cards });
        }
        if (cards.length !== 1) return this.reject('捨てる札を1枚選びます');
        if (this.view.must) return this.reject(`先に、拾った${cardText(this.view.must)}を使います`);
        if (cards[0] === this.view.taken && this.view.hand.length > 1) return this.reject('取った捨て札は、その番には捨てられません');
        this.picked = [];
        return this.controller?.send({ type: 'discard', card: cards[0] });
    }

    // 選んだ札を、場の組に足す
    tapMeld(id) {
        if (!this.canPlay()) return;
        const meld = this.view.table.find(m => m.id === id);
        if (!meld) return;
        if (this.picked.length !== 1) return this.reject('足す札を1枚選んでから、足したい組を押します');
        if (!canLayoff(meld, this.picked[0])) return this.reject('その札は、その組には足せません');
        const card = this.picked[0];
        this.picked = [];
        this.controller?.send({ type: 'layoff', card, meld: id });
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
            this.fresh = this.freshFrom(this.view);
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
        return structuredClone(view);
    }

    // 取ったばかりの札（捨て札から取って、まだ手札にある札）に印を付ける
    freshFrom(view) {
        const me = view.players[view.you];
        return view.you !== null && me ? [...me.known] : [];
    }

    // イベントの状態に、画面で追いかける自分の手札を足す
    withState(event, change = {}) {
        return { ...structuredClone(event.state), you: this.view.you, hand: this.display.hand, ...change };
    }

    nameOf(seat) {
        return seat === this.view.you ? 'あなた' : this.view.players[seat].name;
    }

    // 札が出る前の位置（自分の手札の札か、その人の席）
    sourceRect(seat, card) {
        return seat === this.view.you ? rectOf($(`#hand .card[data-card="${card}"]`)) ?? rectOf($('#me')) : rectOf(this.seatEl(seat));
    }

    // イベントを display に当てて描く。次までの間（ミリ秒）を返す。null なら止める
    step(event) {
        const you = this.view.you;
        this.playSound(event);
        switch (event.type) {
        case 'deal':
            this.display = this.withState(event, { hand: event.hand });
            this.picked = [];
            this.fresh = [];
            this.render();
            this.dealIn();
            if (event.round > 1) this.banner(`第${event.round}ラウンド`);
            return STEP_MS.deal;
        case 'turn':
            this.display = this.withState(event);
            this.picked = [];
            this.render();
            return 0;
        case 'draw': {
            const mine = event.seat === you;
            const from = rectOf(event.from === 'stock' ? $('#stock-btn .card') : $('#discard-btn .card')) ?? rectOf(event.from === 'stock' ? $('#stock-btn') : $('#discard-btn'));
            const got = event.cards ?? [event.card];
            const hand = mine && event.card ? [...this.display.hand, ...got] : this.display.hand;
            this.display = this.withState(event, { hand });
            this.fresh = mine && event.from === 'discard' ? [...got] : [];
            this.render();
            const html = event.card ? cardHtml(event.card) : backHtml();
            if (mine) {
                const target = $(`#hand .card[data-card="${event.card}"]`);
                fly(html, from, rectOf(target), { hide: target, size: rectOf(target) });
            } else {
                fly(event.from === 'discard' ? html : backHtml(), from, rectOf(this.seatEl(event.seat)));
            }
            return STEP_MS.draw;
        }
        case 'discard': {
            const from = this.sourceRect(event.seat, event.card);
            this.display = this.withState(event, { hand: event.seat === you ? without(this.display.hand, [event.card]) : this.display.hand });
            this.fresh = this.fresh.filter(c => this.display.hand.includes(c));
            this.render();
            const target = $('#discard-btn .card');
            fly(cardHtml(event.card), from, rectOf(target), { hide: target, size: rectOf(target) });
            return STEP_MS.discard;
        }
        case 'meld': {
            const cards = event.meld.cards;
            const sources = cards.map(c => this.sourceRect(event.seat, c));
            this.display = this.withState(event, { hand: event.seat === you ? without(this.display.hand, cards) : this.display.hand });
            this.fresh = this.fresh.filter(c => this.display.hand.includes(c));
            this.render();
            cards.forEach((card, i) => {
                const target = $(`#melds .meld[data-meld="${event.meld.id}"] .card[data-card="${card}"]`);
                fly(cardHtml(card), sources[i], rectOf(target), { hide: target, size: rectOf(target), delay: i * 60 });
            });
            return STEP_MS.meld;
        }
        case 'layoff': {
            const from = this.sourceRect(event.seat, event.card);
            this.display = this.withState(event, { hand: event.seat === you ? without(this.display.hand, [event.card]) : this.display.hand });
            this.fresh = this.fresh.filter(c => this.display.hand.includes(c));
            this.render();
            const target = $(`#melds .meld[data-meld="${event.meldId}"] .card[data-card="${event.card}"]`);
            fly(cardHtml(event.card), from, rectOf(target), { hide: target, size: rectOf(target) });
            return STEP_MS.layoff;
        }
        case 'roundEnd':
            this.display = this.withState(event, { hand: [] });
            this.picked = [];
            this.fresh = [];
            this.render();
            this.showRoundResult(event, this.queue[0]?.type === 'end');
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

    // 出来事の音。自分の札は置く、ほかの人の札は notify
    playSound(event) {
        const you = this.view.you;
        switch (event.type) {
        case 'deal': return music.play('shuffle');
        case 'draw': return event.seat === you ? music.play('draw') : undefined;
        case 'discard': return event.seat === you ? music.play('place') : music.play('notify');
        case 'meld': return music.play(event.seat === you ? 'capture' : 'notify');
        case 'layoff': return music.play(event.seat === you ? 'place' : 'notify');
        case 'roundEnd': return event.winner === null ? music.play('notify') : music.play(event.winner === you ? 'gain' : 'notify');
        case 'end': return music.play(event.winners.includes(you) ? 'win' : 'lose');
        }
    }

    // ---- ヒント ----

    showHint() {
        if (!(this.canDraw() || this.canPlay()) || this.controller?.isOnline) return;
        const command = suggest(this.controller.game, this.view.you);
        if (!command) return;
        music.play('select');
        this.hint = { at: this.controller.game.commands.length, command };
        this.picked = command.cards ? [...command.cards] : command.card ? [command.card] : [];
        this.renderPlay();
        this.renderPiles();
    }

    // おすすめの札・山札・組・操作のボタンに .recommended を付ける。盤面が進んだら消す
    markHint() {
        const can = this.canDraw() || this.canPlay();
        $('#hint').hidden = Boolean(this.controller?.isOnline); // ヒントはローカル対戦だけ
        $('#hint').disabled = !can;
        document.querySelectorAll('.recommended').forEach(el => el.classList.remove('recommended'));
        const hint = this.hint;
        if (!hint || this.controller?.isOnline || hint.at !== this.controller?.game.commands.length || !can) {
            this.hint = null;
            return;
        }
        const c = hint.command;
        if (c.type === 'draw') {
            if (c.from !== 'pass') $(c.from === 'stock' ? '#stock-btn' : '#discard-btn')?.classList.add('recommended');
            $(`#actions [data-act="draw-${c.from}"]`)?.classList.add('recommended');
            return;
        }
        (c.cards ?? [c.card]).forEach(card => $(`#hand .card[data-card="${card}"]`)?.classList.add('recommended'));
        if (c.meld) $(`#melds .meld[data-meld="${c.meld}"]`)?.classList.add('recommended');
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
                { duration: Motion.ms(260), delay: Motion.ms(i * 30), easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' });
        });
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
        const canAct = this.canDraw() || this.canPlay();
        this.picked = this.canPlay() ? this.picked.filter(c => this.view.hand.includes(c)) : [];
        this.renderHand();
        this.renderMelds();
        this.renderPiles();
        this.renderAssist();
        this.renderActions();
        this.renderMe();
        // 自分が操作できるようになったら知らせる
        if (canAct && !this.couldAct) music.play('turn', { delay: 0.15 });
        this.couldAct = canAct;
        if (this.view.phase === 'end' && !$('#result').open) this.showResult({ scores: this.view.players.map(p => p.score), winners: this.view.winners });
    }

    // ---- 描く ----

    render() {
        if (!this.display) return;
        this.renderTop();
        this.renderSeats();
        this.renderPiles();
        this.renderMelds();
        this.renderMe();
        this.renderHand();
        this.renderAssist();
        this.renderActions();
    }

    // 選んだ札が変わったときに描き直す部分
    renderPlay() {
        this.renderHand();
        this.renderMelds();
        this.renderAssist();
        this.renderActions();
        this.renderMe();
    }

    renderTop() {
        const d = this.display;
        $('#round-info').textContent = d.phase === 'end' ? '結果' : d.rummy500 ? `第${d.round}回・${TARGET_500}点` : `ラウンド ${d.round}/${d.rounds}`;
    }

    // 席の様子（考え中）
    thinkingHtml(p) {
        const d = this.display;
        const acting = d.phase !== 'end' && d.turn === p.id;
        return acting && p.id !== this.view.you ? '<span class="thinking" aria-label="考えています"><i></i><i></i><i></i></span>' : '';
    }

    // ほかの人の席：自分の次の番の人から順に並べる
    renderSeats() {
        const d = this.display;
        const you = this.view.you;
        const n = d.players.length;
        const seats = Array.from({ length: n - 1 }, (_, i) => d.players[(you + 1 + i) % n]);
        $('#seats').dataset.count = String(seats.length);
        $('#seats').innerHTML = seats.map(p => {
            const active = d.phase !== 'end' && d.turn === p.id;
            const backs = Array.from({ length: Math.min(p.count, 11) }, () => backHtml()).join('');
            return `<div class="seat ${active ? 'active' : ''}" data-seat="${p.id}">
                <div class="s-line"><span class="s-name">${escapeHtml(p.name)}</span>${this.thinkingHtml(p)}<span class="s-score">${p.score}点${d.rummy500 && p.laid ? `<small>場+${p.laid}</small>` : ''}</span></div>
                <div class="opp-hand" aria-label="手札 ${p.count}枚">${backs}</div>
            </div>`;
        }).join('');
    }

    // 山札と捨て札。取れるときは光る
    renderPiles() {
        const d = this.display;
        if (!d) return;
        const draw = this.canDraw();
        const top = d.discard.at(-1);
        const takeable = draw && top !== undefined && (!d.rummy500 || this.takeable().length > 0);
        const stockable = draw && d.stockCount > 0;
        const stock = $('#stock-btn');
        const discard = $('#discard-btn');
        stock.className = `pile ${stockable ? 'tap' : draw ? 'no' : ''}`;
        stock.innerHTML = d.stockCount > 0 ? `${backHtml()}<span class="pile-count">${d.stockCount}</span>` : '';
        discard.className = `pile ${takeable ? 'tap' : draw ? 'no' : ''}`;
        discard.innerHTML = top ? `${cardHtml(top)}<span class="pile-count">${d.discard.length}</span>` : '';
        if (d.rummy500) discard.classList.add('open');
        let note = '';
        const turnName = d.turn === null ? '' : this.nameOf(d.turn);
        if (d.phase === 'end') note = 'ゲーム終了';
        else if (d.turn === this.view.you) {
            note = d.phase === 'draw' ? (!d.rummy500 ? '山札か捨て札から、1枚取ります' : d.stockCount > 0 ? '山札か捨て札から取ります' : '山札がありません。捨て札を<b>組に使う</b>か、終えます')
                : d.rummy500 && d.must ? `拾った<b>${cardText(d.must)}</b>を使います`
                : d.stockCount === 0 && !d.rummy500 ? '山札がなくなりました。捨てると、<b>この回は終わり</b>です'
                    : '出す・足す、のあと、<b>1枚捨てて</b>番を終えます';
        } else note = `<b>${escapeHtml(turnName)}</b>の番`;
        $('#field-note').innerHTML = note;
    }

    // 場の組。選んだ札を足せる組は光る
    renderMelds() {
        const d = this.display;
        if (!d) return;
        const acting = this.canPlay();
        const single = acting && this.picked.length === 1 ? this.picked[0] : null;
        $('#melds').innerHTML = d.table.map(meld => {
            const fits = single !== null && canLayoff(meld, single);
            const cards = meld.cards.map(c => cardHtml(c)).join('');
            const owner = meld.owner === this.view.you ? 'あなた' : d.players[meld.owner].name;
            return `<button type="button" class="meld ${acting ? 'target' : ''} ${fits ? 'can' : single ? 'dim' : ''}" data-meld="${meld.id}">
                <span class="m-owner ${meld.owner === this.view.you ? 'mine' : ''}">${escapeHtml(owner)}・${meld.type === 'set' ? 'セット' : 'ラン'}</span>
                <span class="m-cards">${cards}</span></button>`;
        }).join('');
    }

    renderMe() {
        const d = this.display;
        const me = d.players[this.view.you];
        const active = d.phase !== 'end' && d.turn === me.id;
        const points = d.hand.length === 0 ? ''
            : d.rummy500 ? `<span class="s-dead" title="場に置いた札の点と、手札の点（ラウンドの終わりに引く）">場+<b>${me.laid}</b> 手札−<b>${handPoints500(d.hand)}</b></span>`
                : `<span class="s-dead" title="手札の点（上がれなかったとき、相手に取られる点）">手札 <b>${handPoints(d.hand)}</b>点</span>`;
        $('#me').className = `me ${active ? 'active' : ''}`;
        $('#me').innerHTML = `<span class="me-name">${escapeHtml(me.name)}</span>${points}
            <button type="button" class="sort-btn" aria-label="手札の並び">${SORT_MODES[this.settings.sort]}</button>
            <span class="s-score">${me.score}点</span>`;
    }

    // 手札を並べる（組順は、組ごとに間をあける）。{ rows: [[札...]...], gaps: 間をあけて始める札, melded: 組に入っている札 }
    layoutHand(hand) {
        const mode = this.settings.sort;
        const { melds, deadwood } = bestArrangement(hand, !!this.display.rummy500);
        const melded = new Set(melds.flat());
        let groups;
        if (mode === 'meld') {
            groups = [...melds.map(m => meldShape(m).cards).sort((a, b) => rankOf(sortCards(a, 'rank')[0]) - rankOf(sortCards(b, 'rank')[0])), sortCards(deadwood, 'rank')].filter(g => g.length > 0);
        } else groups = [sortCards(hand, mode)];
        const cards = groups.flat();
        const gaps = new Set(groups.slice(1).map(g => g[0]));
        // 1段に8枚まで。9枚以上は、組の境目の近くで2段にする
        let split = cards.length;
        if (cards.length > 8) {
            const bounds = groups.slice(0, -1).reduce((acc, g) => [...acc, (acc.at(-1) ?? 0) + g.length], []);
            const fit = bounds.filter(b => b <= 8 && cards.length - b <= 8);
            split = fit.length > 0 ? fit.sort((a, b) => Math.abs(a - cards.length / 2) - Math.abs(b - cards.length / 2))[0] : Math.ceil(cards.length / 2);
        }
        // ラミー500 で手札がとても多いときは、8枚ずつの段にする
        if (cards.length > 16) return { rows: Array.from({ length: Math.ceil(cards.length / 8) }, (_, i) => cards.slice(i * 8, i * 8 + 8)), gaps, melded };
        return { rows: split < cards.length ? [cards.slice(0, split), cards.slice(split)] : [cards], gaps, melded };
    }

    renderHand() {
        const d = this.display;
        if (!d) return;
        const acting = this.canPlay();
        const { rows, gaps, melded } = this.layoutHand(d.hand);
        const cardOf = (card) => {
            const addable = acting && d.table.some(m => canLayoff(m, card));
            const cls = [this.picked.includes(card) ? 'picked' : '', this.fresh.includes(card) ? 'fresh' : '', melded.has(card) ? 'melded' : '', gaps.has(card) ? 'gap' : '',
                addable ? 'addable' : '', card === this.view.taken && acting && d.hand.length > 1 ? 'taken' : ''].join(' ');
            return cardHtml(card, { cls, attrs: acting ? 'role="button"' : '' });
        };
        $('#hand').className = `hand ${acting ? 'playable' : ''} ${rows.length > 2 ? 'many' : ''}`;
        $('#hand').innerHTML = rows.map(row => `<div class="hand-row">${row.map(cardOf).join('')}</div>`).join('');
    }

    // 場に出せる組のヒント：手札を組に分けたとき、組になる札のまとまり。押すとその札を選ぶ
    renderAssist() {
        const el = $('#assist');
        if (!this.display) return;
        if (!this.canPlay()) {
            el.innerHTML = '';
            return;
        }
        const { melds } = bestArrangement(this.display.hand, !!this.display.rummy500);
        if (melds.length === 0) {
            el.innerHTML = '<span class="assist-none">いま出せる組はありません</span>';
            return;
        }
        const chips = melds.map(cards => {
            const on = cards.length === this.picked.length && cards.every(c => this.picked.includes(c));
            const shape = meldShape(cards);
            return `<button type="button" class="chip ${on ? 'on' : ''}" data-cards="${cards.join(',')}" aria-label="${escapeHtml(meldText(shape))}を選ぶ" aria-pressed="${on}">${shape.cards.map(c => cardHtml(c)).join('')}</button>`;
        }).join('');
        el.innerHTML = `<span class="assist-label">出せる組</span><span class="chips">${chips}</span>`;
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
        // 取る番の案内と、ほかの人の番は、山札の横（field-note）にだけ出す
        if (this.canDraw()) {
            const left = view.rummy500 && view.stockCount === 0
                ? '<button class="btn secondary" data-act="draw-pass">この回を終える</button>'
                : `<button class="btn secondary" data-act="draw-stock" ${view.stockCount > 0 ? '' : 'disabled'}>山札から引く</button>`;
            const takes = view.rummy500 ? this.takeable().length > 0 : view.discard.length > 0;
            html = `<div class="act-buttons">${left}
                <button class="btn primary" data-act="draw-discard" ${takes ? '' : 'disabled'}>捨て札を取る</button></div>`;
        } else if (this.canPlay()) {
            const picked = this.picked;
            const shape = picked.length >= 3 ? meldShape(picked) : null;
            const stuck = picked.length === 1 && picked[0] === view.taken && view.hand.length > 1;
            const addable = picked.length === 1 && view.table.some(m => canLayoff(m, picked[0]));
            let text;
            let cls = 'muted';
            if (picked.length === 0) text = '札を選びます（出せる組は、上から選べます）';
            else if (shape) {
                text = `${meldText(shape)}を、場に出せます`;
                cls = '';
            } else if (picked.length === 1) {
                text = stuck ? '取った捨て札は、その番には捨てられません' : addable ? `${cardText(picked[0])}：捨てるか、光る組に足します` : `${cardText(picked[0])}を捨てます`;
                cls = stuck ? 'warn' : '';
            } else text = 'その札は、組になりません';
            if (view.must && !shape) {
                text = `拾った${cardText(view.must)}を、場に出すか組に足します`;
                cls = 'warn';
            }
            html = `${label(text, cls)}<div class="act-buttons">
                <button class="btn secondary" data-act="discard" ${picked.length === 1 && !stuck && !view.must ? '' : 'disabled'}>捨てる</button>
                <button class="btn primary" data-act="meld" ${shape ? '' : 'disabled'}>場に出す</button></div>`;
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

    // 残った手札を、小さく並べる
    miniHand(cards) {
        return cards.length > 0 ? `<span class="mini-hand">${sortCards(cards, 'suit').map(c => cardHtml(c)).join('')}</span>` : '';
    }

    // ラミー500 のラウンドの結果：場に置いた札の点から、手札に残った札の点を引く
    showRound500(event, last) {
        const you = this.view.you;
        const players = this.view.players;
        const signed = (n) => (n >= 0 ? `+${n}` : `−${-n}`);
        $('#round-title').textContent = event.out === null ? '山札がなくなって終わり' : `${this.nameOf(event.out)}の上がり`;
        $('#round-list').innerHTML = players.map((p, seat) => {
            const tag = seat === event.out ? '上がり' : '';
            const delta = event.deltas[seat];
            return `<li class="wrap ${seat === you ? 'mine' : ''} ${seat === event.out ? 'winner' : ''}">
                <span class="r-name">${escapeHtml(this.nameOf(seat))}</span>${tag ? `<span class="r-tag">${tag}</span>` : ''}
                <span class="${delta > 0 ? 'r-plus' : 'r-zero'}">${signed(delta)}</span>
                <b class="r-score">${event.scores[seat]}</b>
                <span class="r-sub">場の札 ${event.laid[seat]}点 − 手札 ${event.left[seat]}点</span>${this.miniHand(event.reveal[seat])}</li>`;
        }).join('');
        $('#round-note').textContent = `${TARGET_500}点以上で、いちばん多い人が勝ちです`;
        $('#next-round').textContent = last ? '結果へ' : '次のラウンドへ';
        $('#round-result').showModal();
    }

    showRoundResult(event, last) {
        if (event.deltas) return this.showRound500(event, last);
        const players = this.view.players;
        const you = this.view.you;
        const who = event.winner === null ? '' : event.winner === you ? 'あなた' : players[event.winner].name;
        $('#round-title').textContent = event.winner === null ? 'このラウンドは、点が動きません'
            : event.kind === 'out' ? `${who}の上がり` : `山札がなくなりました。${who}の得点`;
        const won = (seat) => seat === event.winner;
        // 山札がなくなって終わった回は、いちばん少ない人との差も出す
        const low = event.kind === 'stock' && event.winner !== null ? Math.min(...event.left) : null;
        $('#round-list').innerHTML = players.map((p, seat) => {
            const diff = low !== null && !won(seat) ? `（差 ${event.left[seat] - low}点）` : '';
            const gain = won(seat) ? event.points : 0;
            const tag = seat === event.out ? '上がり' : '';
            return `<li class="wrap ${seat === you ? 'mine' : ''} ${won(seat) ? 'winner' : ''}">
                <span class="r-name">${escapeHtml(seat === you ? 'あなた' : p.name)}</span>${tag ? `<span class="r-tag">${tag}</span>` : ''}
                <span class="${gain > 0 ? 'r-plus' : 'r-zero'}">${gain > 0 ? `+${gain}` : ''}</span>
                <b class="r-score">${event.scores[seat]}</b>
                <span class="r-sub">残った手札 ${event.left[seat]}点${diff}</span>${this.miniHand(event.reveal[seat])}</li>`;
        }).join('');
        $('#round-note').textContent = event.kind === 'out'
            ? '上がった人が、ほかの人の残った手札の点の合計をもらいます'
            : event.winner === null ? '残った手札の点が一番少ない人が同点なので、点は動きません'
                : '残った手札の点が一番少ない人が、ほかの人との差の合計をもらいます';
        $('#next-round').textContent = last ? '結果へ' : '次のラウンドへ';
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
        const order = [...players.keys()].sort((a, b) => scores[b] - scores[a]);
        $('#result-list').innerHTML = order.map((seat, i) => `<li class="${winners.includes(seat) ? 'winner' : ''} ${seat === you ? 'mine' : ''}">
            <span class="r-rank">${i + 1}</span><span class="r-name">${escapeHtml(players[seat].name)}</span>
            <b class="r-score">${scores[seat]}</b></li>`).join('');
        $('#result').showModal();
    }

    toast(message) {
        const el = $('#toast');
        el.textContent = message;
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
    }
}
