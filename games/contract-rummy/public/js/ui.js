/**
 * 画面（タイトル・ゲーム・回の結果・最後の結果・履歴・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 届いたイベントを順に再生して見せる（各イベントには、その時点の全員に見せてよい状態が付いている）
 * 自分の手札は、配る・引く・買う・出す・足す・捨てるのイベントで追いかける（再生の途中では、ビューの手札より遅れている）
 * 席は、ほかの人を上に（自分の次の番の人から順に）、自分を下に置く
 */

import {
    ROUND_CHOICES, MIN_PLAYERS, MAX_PLAYERS, cardText, sortCards, layoffEnds, swapPlan, meldText, contractText,
    normalizeRounds, normalizeCount, handPoints, isJoker
} from './game.js';
import { findContracts, analyze } from './contract.js';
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

const GAME = 'contract-rummy';
const SETTINGS_KEY = 'contract-rummy.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3'];
const SORT_MODES = { suit: 'マーク順', rank: '数字順' };
const BUY_NAMES = { on: 'あり', off: 'なし' };
const normalizeBuy = (value) => (value === 'off' ? 'off' : 'on');
// 再生の間（ミリ秒）
const STEP_MS = { deal: 700, draw: 420, buy: 900, discard: 400, meld: 900, layoff: 520, swap: 700 };
const BANNER_MS = 1000;
const HAND_PER_ROW = 7;

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const normalizeSort = (mode) => (Object.hasOwn(SORT_MODES, mode) ? mode : 'suit');
const without = (hand, cards) => hand.filter(c => !cards.includes(c));

function loadSettings(key = SETTINGS_KEY) {
    let saved = {};
    try {
        saved = JSON.parse(localStorage.getItem(key) ?? '{}') ?? {};
    } catch { /* 読めないときは初めの設定 */ }
    return { level: normalizeLevel(saved.level), rounds: normalizeRounds(saved.rounds), count: normalizeCount(saved.count ?? 3), sort: normalizeSort(saved.sort), buy: normalizeBuy(saved.buy) };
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
        this.plan = 0;          // 何通りかある組み方の、何番目を見ているか
        this.fresh = [];        // 取ったばかりの札（印を付ける）
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）。部屋の設定で、ラウンド数と CPU の強さを選ぶ
        this.online = new NetplayLobby({
            title: 'コントラクトラミー',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 600,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [
                { key: 'rounds', label: '回数', options: ROUND_CHOICES.map(n => ({ value: String(n), label: `${n}回` })) },
                { key: 'buy', label: '順番外の買い', options: Object.entries(BUY_NAMES).map(([value, label]) => ({ value, label })) },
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
        this.plan = 0;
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
        const { rounds, level, count, buy } = this.settings;
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, ...Array.from({ length: count - 1 }, (_, i) => ({ name: CPU_NAMES[i], isCPU: true }))];
        this.startGame({ players, options: { rounds, buy: buy === 'on' }, level });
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
        choose('#count', 'data-count', (b) => { this.settings.count = normalizeCount(b.dataset.count); });
        choose('#level', 'data-level', (b) => { this.settings.level = normalizeLevel(b.dataset.level); });
        choose('#rounds', 'data-rounds', (b) => { this.settings.rounds = normalizeRounds(b.dataset.rounds); });
        choose('#buy', 'data-buy', (b) => { this.settings.buy = normalizeBuy(b.dataset.buy); });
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
            if (!event.target.closest('button.chip')) return;
            this.plan++;
            this.picked = [];
            music.play('select');
            this.renderPlay();
        });
        $('#stock-btn').addEventListener('click', () => this.drawFrom('stock'));
        $('#discard-btn').addEventListener('click', () => this.drawFrom('discard'));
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
        $('#buy').innerHTML = Object.entries(BUY_NAMES).map(([key, label]) => segment('buy', key, label, key === s.buy)).join('');
    }

    renderTitleArt() {
        $('#title-art').innerHTML = ['5H0', '6H0', 'X0', '8H0', '8S0'].map((card, i) => cardHtml(card, { cls: `fan fan-${i}` })).join('');
    }

    // ---- 操作 ----

    idle() {
        return this.queue.length === 0 && this.timer === null && !this.stepping && !this.paused;
    }

    // 自分が操作する番か（買うかどうかを決める番も含む）
    mine() {
        const view = this.view;
        return !!view && this.idle() && view.phase !== 'end' && (view.phase === 'buy' ? view.buyer : view.turn) === view.you;
    }

    canDraw() {
        return this.mine() && this.view.phase === 'draw';
    }

    canBuy() {
        return this.mine() && this.view.phase === 'buy';
    }

    canPlay() {
        return this.mine() && this.view.phase === 'play';
    }

    drawFrom(from) {
        if (!this.canDraw()) return;
        this.picked = [];
        this.controller?.send({ type: 'draw', from });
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
        this.plan = 0;
        this.renderPlay();
    }

    reject(message) {
        music.play('error');
        this.toast(message);
    }

    // いま出せる組み方（選んだ札を全部使うもの）。まだ出していない番だけ
    proposals() {
        const view = this.view;
        if (!this.canPlay() || view.players[view.you].down) return [];
        return findContracts(view.hand, view.round, { include: this.picked, limit: 4 });
    }

    proposal() {
        const list = this.proposals();
        return list.length > 0 ? list[this.plan % list.length] : null;
    }

    act(act) {
        if (act === 'draw-stock') return this.drawFrom('stock');
        if (act === 'draw-discard') return this.drawFrom('discard');
        if (act === 'buy' || act === 'pass') return this.canBuy() ? this.controller?.send({ type: act }) : undefined;
        if (!this.canPlay()) return undefined;
        if (act === 'meld') {
            const melds = this.proposal();
            if (!melds) return this.reject('その札では、課題の組ができません');
            this.picked = [];
            return this.controller?.send({ type: 'meld', melds });
        }
        if (this.picked.length !== 1) return this.reject('捨てる札を1枚選びます');
        const card = this.picked[0];
        this.picked = [];
        return this.controller?.send({ type: 'discard', card });
    }

    // 選んだ札を、場の組に足す（合わなければ、ジョーカーと取り替える）
    tapMeld(id) {
        if (!this.canPlay()) return;
        const view = this.view;
        const meld = view.table.find(m => m.id === id);
        if (!meld) return;
        if (!view.players[view.you].canAdd) return this.reject('足せるのは、課題を出した次の番からです');
        if (this.picked.length !== 1) return this.reject('足す札を1枚選んでから、組を押します');
        const card = this.picked[0];
        const type = layoffEnds(meld, card).length > 0 ? 'layoff' : swapPlan(view.table, id, card) ? 'swap' : null;
        if (!type) return this.reject('その札は、その組には足せません');
        this.picked = [];
        this.controller?.send({ type, card, meld: id });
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
            this.plan = 0;
            this.render();
            this.dealIn();
            this.banner(contractText(event.round), 'small');
            return STEP_MS.deal;
        case 'turn':
            this.display = this.withState(event);
            this.picked = [];
            this.plan = 0;
            this.render();
            return 0;
        case 'draw': {
            const mine = event.seat === you;
            const fromEl = event.from === 'stock' ? '#stock-btn' : '#discard-btn';
            const from = rectOf($(`${fromEl} .card`)) ?? rectOf($(fromEl));
            const hand = mine && event.card ? [...this.display.hand, event.card] : this.display.hand;
            this.display = this.withState(event, { hand });
            this.fresh = mine ? [event.card] : [];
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
        case 'buy': {
            const mine = event.seat === you;
            const from = rectOf($('#discard-btn .card')) ?? rectOf($('#discard-btn'));
            this.display = this.withState(event, { hand: mine ? [...this.display.hand, event.card] : this.display.hand });
            this.render();
            const target = mine ? $(`#hand .card[data-card="${event.card}"]`) : null;
            fly(cardHtml(event.card), from, rectOf(target ?? this.seatEl(event.seat)), target ? { hide: target, size: rectOf(target) } : {});
            this.banner(`${this.nameOf(event.seat)}が買いました`, 'small');
            return STEP_MS.buy;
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
            const cards = event.melds.flatMap(m => m.cards);
            const sources = cards.map(c => this.sourceRect(event.seat, c));
            this.display = this.withState(event, { hand: event.seat === you ? without(this.display.hand, cards) : this.display.hand });
            this.fresh = [];
            this.render();
            cards.forEach((card, i) => {
                const target = $(`#melds .card[data-card="${card}"]`);
                fly(cardHtml(card), sources[i], rectOf(target), { hide: target, size: rectOf(target), delay: i * 40 });
            });
            return STEP_MS.meld;
        }
        case 'layoff':
        case 'swap': {
            const from = this.sourceRect(event.seat, event.card);
            let hand = this.display.hand;
            if (event.seat === you) hand = without(hand, [event.card]);
            this.display = this.withState(event, { hand });
            this.fresh = this.fresh.filter(c => this.display.hand.includes(c));
            this.render();
            const target = $(`#melds .card[data-card="${event.card}"]`);
            fly(cardHtml(event.card), from, rectOf(target), { hide: target, size: rectOf(target) });
            return STEP_MS[event.type];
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
        case 'buy': return music.play(event.seat === you ? 'draw' : 'notify');
        case 'discard': return event.seat === you ? music.play('place') : music.play('notify');
        case 'meld': return music.play(event.seat === you ? 'capture' : 'notify');
        case 'layoff':
        case 'swap': return music.play(event.seat === you ? 'place' : 'notify');
        case 'roundEnd': return event.out === null ? music.play('notify') : music.play(event.out === you ? 'gain' : 'notify');
        case 'end': return music.play(event.winners.includes(you) ? 'win' : 'lose');
        }
    }

    // ---- ヒント ----

    showHint() {
        if (!this.mine() || this.controller?.isOnline) return;
        const command = suggest(this.controller.game, this.view.you);
        if (!command) return;
        music.play('select');
        this.hint = { at: this.controller.game.commands.length, command };
        this.picked = command.card ? [command.card] : [];
        this.plan = 0;
        this.renderPlay();
        this.renderPiles();
    }

    // おすすめの札・山札・組・操作のボタンに .recommended を付ける。盤面が進んだら消す
    markHint() {
        const can = this.mine();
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
            $(c.from === 'stock' ? '#stock-btn' : '#discard-btn')?.classList.add('recommended');
            $(`#actions [data-act="draw-${c.from}"]`)?.classList.add('recommended');
            return;
        }
        (c.melds?.flat() ?? (c.card ? [c.card] : [])).forEach(card => $(`#hand .card[data-card="${card}"]`)?.classList.add('recommended'));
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
        const canAct = this.mine();
        this.picked = this.canPlay() ? this.picked.filter(c => this.view.hand.includes(c)) : [];
        this.render();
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
        // 狭い画面では2段に重ねて、課題が切れないようにする
        $('#round-info').innerHTML = d.phase === 'end' ? '結果' : `<span>${d.round}/${d.rounds}回</span><span class="contract">${contractText(d.round)}</span>`;
    }

    // 席の様子（考え中）
    thinkingHtml(p) {
        const d = this.display;
        const acting = d.phase !== 'end' && (d.phase === 'buy' ? d.buyer : d.turn) === p.id;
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
            return `<div class="seat ${active ? 'active' : ''}" data-seat="${p.id}">
                <div class="s-line"><span class="s-name">${escapeHtml(p.name)}</span>${this.thinkingHtml(p)}<span class="s-score">${p.score}点</span></div>
                <div class="s-line"><span class="s-count">${p.count}</span>${p.down ? '<span class="s-tag">課題済み</span>' : ''}</div>
            </div>`;
        }).join('');
    }

    // 山札と捨て札。取れるときは光る
    renderPiles() {
        const d = this.display;
        if (!d) return;
        const draw = this.canDraw();
        const top = d.discardTop;
        const stock = $('#stock-btn');
        const discard = $('#discard-btn');
        stock.className = `pile ${draw && d.stockCount > 0 ? 'tap' : draw ? 'no' : ''}`;
        stock.innerHTML = d.stockCount > 0 ? `${backHtml()}<span class="pile-count">${d.stockCount}</span>` : '';
        discard.className = `pile ${draw && top ? 'tap' : draw ? 'no' : ''}`;
        discard.innerHTML = top ? `${cardHtml(top)}<span class="pile-count">${d.discardCount}</span>` : '';
        let note = '';
        const nameOf = (seat) => (seat === null ? '' : escapeHtml(this.nameOf(seat)));
        const you = this.view.you;
        if (d.phase === 'end') note = 'ゲーム終了';
        else if (d.phase === 'buy') note = d.buyer === you ? `<b>${nameOf(d.turn)}</b>は山札から引きました` : `<b>${nameOf(d.buyer)}</b>が買うか考えています`;
        else if (d.turn === you) note = d.phase === 'draw' ? '山札か捨て札から、1枚取ります' : d.players[you].down ? '足す、のあと<b>1枚捨てて</b>番を終えます' : '課題を出すか、<b>1枚捨てて</b>番を終えます';
        else note = `<b>${nameOf(d.turn)}</b>の番`;
        $('#field-note').innerHTML = note;
    }

    // 場の組（出した人ごと）。選んだ札を足せる組は光る
    renderMelds() {
        const d = this.display;
        if (!d) return;
        const acting = this.canPlay() && d.players[this.view.you].canAdd;
        const single = acting && this.picked.length === 1 ? this.picked[0] : null;
        $('#melds').innerHTML = d.table.map(meld => {
            const fits = single !== null && (layoffEnds(meld, single).length > 0 || !!swapPlan(d.table, meld.id, single));
            const cards = meld.cards.map(c => cardHtml(c)).join('');
            const owner = meld.owner === this.view.you ? 'あなた' : d.players[meld.owner].name;
            return `<button type="button" class="meld ${acting ? 'target' : ''} ${fits ? 'can' : single ? 'dim' : ''}" data-meld="${meld.id}" aria-label="${escapeHtml(owner)}の${meldText(meld)}">
                <span class="m-owner ${meld.owner === this.view.you ? 'mine' : ''}">${escapeHtml(owner)}</span>
                <span class="m-cards">${cards}</span></button>`;
        }).join('');
    }

    renderMe() {
        const d = this.display;
        const me = d.players[this.view.you];
        const active = d.phase !== 'end' && d.turn === me.id;
        const points = d.hand.length === 0 ? '' : `<span class="s-dead" title="手札の点（回が終わると失点になる）">手札 <b>${handPoints(d.hand)}</b>点</span>`;
        $('#me').className = `me ${active ? 'active' : ''}`;
        $('#me').innerHTML = `<span class="me-name">${escapeHtml(me.name)}</span>${points}
            <button type="button" class="sort-btn" aria-label="手札の並び">${SORT_MODES[this.settings.sort]}</button>
            <span class="s-score">${me.score}点</span>`;
    }

    renderHand() {
        const d = this.display;
        if (!d) return;
        const acting = this.canPlay();
        const cards = sortCards(d.hand, this.settings.sort);
        const addable = acting && d.players[this.view.you].canAdd;
        const chosen = new Set(this.proposal()?.flat() ?? []);
        const cardOf = (card) => {
            const cls = [this.picked.includes(card) ? 'picked' : '', this.fresh.includes(card) ? 'fresh' : '', chosen.has(card) ? 'melded' : '',
                addable && d.table.some(m => layoffEnds(m, card).length > 0 || swapPlan(d.table, m.id, card)) ? 'addable' : ''].join(' ');
            return cardHtml(card, { cls, attrs: acting ? 'role="button"' : '' });
        };
        const count = Math.max(1, Math.ceil(cards.length / HAND_PER_ROW));
        const size = Math.ceil(cards.length / count);
        const rows = Array.from({ length: count }, (_, i) => cards.slice(i * size, (i + 1) * size));
        $('#hand').className = `hand ${acting ? 'playable' : ''} ${rows.length > 2 ? 'many' : ''}`;
        $('#hand').innerHTML = rows.map(row => `<div class="hand-row">${row.map(cardOf).join('')}</div>`).join('');
    }

    // 課題の様子：出せる組み方（押すと、ほかの組み方に替える）か、あと何枚か
    renderAssist() {
        const el = $('#assist');
        const d = this.display;
        if (!d) return;
        const me = d.players[this.view.you];
        if (d.phase === 'end' || d.hand.length === 0) {
            el.innerHTML = '';
            return;
        }
        if (me.down) {
            el.innerHTML = `<span class="assist-none">${me.canAdd ? '「＋」の札は、場の組に足せます' : '次の番から、場の組に足せます'}</span>`;
            return;
        }
        const list = this.proposals();
        if (list.length > 0) {
            const groups = list[this.plan % list.length];
            const chips = groups.map(g => `<span class="group">${sortCards(g, 'rank').map(c => cardHtml(c)).join('')}</span>`).join('');
            el.innerHTML = `<button type="button" class="chip on" aria-label="ほかの組み方" ${list.length > 1 ? '' : 'disabled'}>${chips}${list.length > 1 ? `<span class="assist-label">別の案 ${this.plan % list.length + 1}/${list.length}</span>` : ''}</button>`;
            return;
        }
        const { miss } = analyze(d.hand, d.round);
        const text = miss > 0 ? `課題まで、あと<b>${miss}</b>枚` : d.round === 7 ? '手札を全部使える形にします' : this.picked.length > 0 ? '選んだ札を使う組み方はありません' : '課題の札がそろっています';
        const buys = d.buy && me.buysLeft < 3 ? `・買いはあと${me.buysLeft}回` : '';
        el.innerHTML = `<span class="assist-none">${text}${buys}</span>`;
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
        // ほかの人の番の案内は、山札の横（field-note）にだけ出す
        if (this.canDraw()) {
            html = `<div class="act-buttons">
                <button class="btn secondary" data-act="draw-stock" ${view.stockCount > 0 ? '' : 'disabled'}>山札から引く</button>
                <button class="btn primary" data-act="draw-discard" ${view.discardTop ? '' : 'disabled'}>捨て札を取る</button></div>`;
        } else if (this.canBuy()) {
            html = `${label(`${cardText(view.discardTop)}を買いますか（山札からも1枚）`)}<div class="act-buttons">
                <button class="btn secondary" data-act="pass">見送る</button>
                <button class="btn primary" data-act="buy">買う</button></div>`;
        } else if (this.canPlay()) {
            const picked = this.picked;
            const down = view.players[view.you].down;
            const can = !down && this.proposal() !== null;
            let text = down ? '捨てる札を選びます' : can ? '課題を出せます' : '捨てる札を選びます';
            let cls = can ? '' : 'muted';
            if (picked.length === 1) {
                text = `${cardText(picked[0])}${isJoker(picked[0]) ? 'を捨てるのは、もったいないかも' : 'を捨てます'}`;
                cls = '';
            }
            html = `${label(text, cls)}<div class="act-buttons">
                <button class="btn secondary" data-act="discard" ${picked.length === 1 ? '' : 'disabled'}>捨てる</button>
                ${down ? '' : `<button class="btn primary" data-act="meld" ${can ? '' : 'disabled'}>課題を出す</button>`}</div>`;
        }
        $('#actions').innerHTML = html;
        this.markHint();
    }

    // ---- ダイアログ ----

    showLog() {
        const logs = this.view?.logs ?? [];
        $('#log').innerHTML = logs.map(text => `<li class="${/^第\d+回$/.test(text) ? 'head' : ''}">${escapeHtml(text)}</li>`).join('');
        $('#log-dialog').showModal();
        $('#log').scrollTop = $('#log').scrollHeight;
    }

    // 残った手札を、小さく並べる
    miniHand(cards) {
        return cards.length > 0 ? `<span class="mini-hand">${sortCards(cards, 'suit').map(c => cardHtml(c)).join('')}</span>` : '';
    }

    showRoundResult(event, last) {
        const you = this.view.you;
        const players = this.view.players;
        $('#round-title').textContent = event.out === null ? '上がる人がなく、回が終わりました' : `${this.nameOf(event.out)}の上がり`;
        $('#round-list').innerHTML = players.map((p, seat) => `<li class="wrap ${seat === you ? 'mine' : ''} ${seat === event.out ? 'winner' : ''}">
                <span class="r-name">${escapeHtml(this.nameOf(seat))}</span>${seat === event.out ? '<span class="r-tag">上がり</span>' : ''}
                <span class="${event.left[seat] > 0 ? 'r-minus' : 'r-zero'}">${event.left[seat] > 0 ? `+${event.left[seat]}` : ''}</span>
                <b class="r-score">${event.scores[seat]}</b>${this.miniHand(event.reveal[seat])}</li>`).join('');
        $('#round-note').textContent = '残った手札の点が失点です。合計が少ない人の勝ちです';
        $('#next-round').textContent = last ? '結果へ' : '次の回へ';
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
        const order = [...players.keys()].sort((a, b) => scores[a] - scores[b]);
        $('#result-list').innerHTML = order.map((seat, i) => `<li class="${winners.includes(seat) ? 'winner' : ''} ${seat === you ? 'mine' : ''}">
            <span class="r-rank">${i + 1}</span><span class="r-name">${escapeHtml(players[seat].name)}</span>
            <b class="r-score">${scores[seat]}</b></li>`).join('');
        $('#again').hidden = you === null;   // 観戦者は再戦できない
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
