/**
 * 画面（タイトル・ゲーム・ラウンドの結果・最後の結果・履歴・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 届いたイベントを順に再生して見せる（各イベントには、その時点の全員に見せてよい状態が付いている）
 * 自分の手札は、配る・引く・出す・捨てるのイベントで追いかける（再生の途中では、ビューの手札より遅れている）
 * 席は、自分を下にして、ほかの人を手番の順に左から並べる
 */

import {
    ROUND_CHOICES, MIN_PLAYERS, MAX_PLAYERS, SEVEN_BONUS, isJoker, isSeven, cardText, handPoints, sortCards,
    analyzeMeld, attachCards, swapJoker, whyNotMeld, jokerStandsFor, usableTaken, normalizeRounds, MAX_RESHUFFLES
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

const GAME = 'seven-bridge';
const SETTINGS_KEY = 'seven-bridge.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3', 'CPU4'];
// 再生の間（ミリ秒）
const STEP_MS = { deal: 700, draw: 420, meld: 560, attach: 420, swap: 620, discard: 380, reshuffle: 700 };
const BANNER_MS = 1000;

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const clampCount = (count) => Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, Number(count) || 4));
const normalizeSort = (mode) => (mode === 'suit' ? 'suit' : 'rank');
const withoutCards = (hand, cards) => hand.filter(c => !cards.includes(c));

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = JSON.parse(localStorage.getItem(key) ?? '{}');
        return { level: normalizeLevel(saved.level), count: clampCount(saved.count), rounds: normalizeRounds(saved.rounds), sort: normalizeSort(saved.sort) };
    } catch {
        return { level: 'normal', count: 4, rounds: normalizeRounds(), sort: 'rank' };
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
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）。部屋の設定で、ラウンドの数と CPU の強さを選ぶ
        this.online = new NetplayLobby({
            title: 'セブンブリッジ',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 600,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [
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
        const { count, rounds, level } = this.settings;
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, ...CPU_NAMES.slice(0, count - 1).map(name => ({ name, isCPU: true }))];
        this.startGame({ players, options: { rounds }, level });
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
        choose('#count', 'data-count', (b) => { this.settings.count = clampCount(b.dataset.count); });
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
            this.settings.sort = this.settings.sort === 'rank' ? 'suit' : 'rank';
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
        const counts = Array.from({ length: MAX_PLAYERS - MIN_PLAYERS + 1 }, (_, i) => MIN_PLAYERS + i);
        $('#count').innerHTML = counts.map(n => segment('count', n, `${n}人`, n === s.count)).join('');
        $('#level').innerHTML = Object.entries(LEVELS).map(([key, label]) => segment('level', key, label, key === s.level)).join('');
        $('#rounds').innerHTML = ROUND_CHOICES.map(n => segment('rounds', n, `${n}回`, n === s.rounds)).join('');
    }

    renderTitleArt() {
        $('#title-art').innerHTML = ['7S', '7H', 'JO1', '7D', '7C'].map((card, i) => cardHtml(card, { cls: `fan fan-${i}` })).join('');
    }

    // ---- 操作 ----

    idle() {
        return this.queue.length === 0 && this.timer === null && !this.stepping && !this.paused;
    }

    // 自分の番の、取る段階か・出して捨てる段階か
    canDraw() {
        const view = this.view;
        return !!view && this.idle() && view.phase === 'draw' && view.turn === view.you;
    }

    canAct() {
        const view = this.view;
        return !!view && this.idle() && view.phase === 'main' && view.turn === view.you;
    }

    // 捨て札の一番上を取れるか（すぐ使えるときだけ）
    canTakeDiscard() {
        const view = this.view;
        const top = view.discard.at(-1);
        return top !== undefined && usableTaken([...view.hand, top], view.melds, top, true);
    }

    drawFrom(from) {
        if (!this.canDraw()) return;
        if (from === 'discard' && !this.canTakeDiscard()) {
            music.play('error');
            this.toast('その札はすぐには使えません。捨て札は、組・付け札・入れ替えに使えるときだけ取れます');
            return;
        }
        this.picked = [];
        this.controller?.send({ type: 'draw', from });
    }

    pickCard(card) {
        if (this.canDraw()) {
            music.play('error');
            this.toast('先に、山札か捨て札を取ります');
            return;
        }
        if (!this.canAct()) return;
        const i = this.picked.indexOf(card);
        music.play(i >= 0 ? 'cancel' : 'select');
        if (i >= 0) this.picked.splice(i, 1);
        else this.picked.push(card);
        this.renderHand();
        this.renderMelds();
        this.renderActions();
    }

    // 取った捨て札を、まだ使えるうちは捨てられない（理由を返す。捨てられるなら null）
    whyNotDiscard(card) {
        const view = this.view;
        const must = view.mustUse;
        if (must && view.hand.includes(must) && usableTaken(view.hand, view.melds, must, view.bridged)) return `取った${cardText(must)}を、先に使います`;
        return view.hand.includes(card) ? null : '持っていない札です';
    }

    act(act) {
        if (act === 'draw-stock') return this.drawFrom('stock');
        if (act === 'draw-discard') return this.drawFrom('discard');
        if (!this.canAct()) return;
        const cards = [...this.picked];
        if (act === 'meld') {
            const why = whyNotMeld(cards);
            if (why) return this.reject(why);
            this.picked = [];
            this.controller?.send({ type: 'meld', cards });
        } else if (act === 'discard') {
            if (cards.length !== 1) return this.reject('捨てる札を1枚選びます');
            const why = this.whyNotDiscard(cards[0]);
            if (why) return this.reject(why);
            this.picked = [];
            this.controller?.send({ type: 'discard', card: cards[0] });
        }
    }

    reject(message) {
        music.play('error');
        this.toast(message);
    }

    // 選んだ札を、場の組に付ける（付けられなければ、ジョーカーの入れ替え）
    tapMeld(id) {
        if (!this.canAct()) return;
        const meld = this.view.melds.find(m => m.id === id);
        const cards = [...this.picked];
        if (!meld) return;
        if (cards.length === 0) return this.reject('付ける札を選んでから、付けたい組を押します');
        if (attachCards(meld, cards)) {
            this.picked = [];
            this.controller?.send({ type: 'attach', cards, meld: id });
        } else if (cards.length === 1 && swapJoker(meld, cards[0])) {
            this.picked = [];
            this.controller?.send({ type: 'swap', card: cards[0], meld: id });
        } else {
            this.reject('その札は、その組には付けられません');
        }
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

    // 取ったばかりの札（捨て札から取って、まだ使っていない札）に印を付ける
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

    // 札が出る前の位置（自分の手札の札か、相手の席）
    sourceRect(seat, card) {
        return seat === this.view.you ? rectOf($(`#hand .card[data-card="${card}"]`)) ?? rectOf($('#me')) : rectOf(this.seatEl(seat));
    }

    // 組の札を、手札または席から、場の組へ飛ばす
    flyToMeld(seat, cards, froms, meldId) {
        cards.forEach((c, i) => {
            const target = $(`#melds .meld[data-meld="${meldId}"] .card[data-card="${c}"]`);
            fly(cardHtml(c), froms[i], rectOf(target), { delay: i * 45, hide: target, size: rectOf(target) });
        });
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
            return STEP_MS.deal;
        case 'reshuffle':
            this.display = this.withState(event);
            this.render();
            this.banner('山札を混ぜ直し');
            return STEP_MS.reshuffle;
        case 'turn':
            this.display = this.withState(event);
            this.render();
            return 0;
        case 'draw': {
            const mine = event.seat === you;
            const from = rectOf(event.from === 'stock' ? $('#stock-btn .card') : $('#discard-btn .card')) ?? rectOf(event.from === 'stock' ? $('#stock-btn') : $('#discard-btn'));
            const hand = mine && event.card ? [...this.display.hand, event.card] : this.display.hand;
            this.display = this.withState(event, { hand });
            this.fresh = mine && event.from === 'discard' ? [event.card] : [];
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
        case 'meld': {
            const cards = event.meld.cards;
            const froms = cards.map(c => this.sourceRect(event.seat, c));
            this.display = this.withState(event, { hand: event.seat === you ? withoutCards(this.display.hand, cards) : this.display.hand });
            this.fresh = this.fresh.filter(c => this.display.hand.includes(c));
            this.render();
            this.flyToMeld(event.seat, cards, froms, event.meld.id);
            return STEP_MS.meld;
        }
        case 'attach': {
            const froms = event.cards.map(c => this.sourceRect(event.seat, c));
            this.display = this.withState(event, { hand: event.seat === you ? withoutCards(this.display.hand, event.cards) : this.display.hand });
            this.fresh = this.fresh.filter(c => this.display.hand.includes(c));
            this.render();
            this.flyToMeld(event.seat, event.cards, froms, event.meldId);
            return STEP_MS.attach;
        }
        case 'swap': {
            const from = this.sourceRect(event.seat, event.card);
            const hand = event.seat === you ? sortCards([...withoutCards(this.display.hand, [event.card]), event.joker]) : this.display.hand;
            this.display = this.withState(event, { hand });
            this.fresh = this.fresh.filter(c => this.display.hand.includes(c));
            this.render();
            this.flyToMeld(event.seat, [event.card], [from], event.meldId);
            this.banner('ジョーカーを入れ替え');
            return STEP_MS.swap;
        }
        case 'discard': {
            const from = this.sourceRect(event.seat, event.card);
            this.display = this.withState(event, { hand: event.seat === you ? withoutCards(this.display.hand, [event.card]) : this.display.hand });
            this.fresh = this.fresh.filter(c => this.display.hand.includes(c));
            this.render();
            const target = $('#discard-btn .card');
            fly(cardHtml(event.card), from, rectOf(target), { hide: target, size: rectOf(target) });
            return STEP_MS.discard;
        }
        case 'roundEnd':
            this.display = this.withState(event, { hand: [] });
            this.picked = [];
            this.fresh = [];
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

    // 出来事の音。自分の札は置く、ほかの人の札は notify
    playSound(event) {
        const you = this.view.you;
        switch (event.type) {
        case 'deal': return music.play('shuffle');
        case 'reshuffle': return music.play('shuffle');
        case 'draw': return event.seat === you ? music.play('draw') : undefined;
        case 'meld':
        case 'attach':
            return music.play(event.seat === you ? 'place' : 'notify');
        case 'swap': return music.play('capture');
        case 'discard': return event.seat === you ? music.play('cancel') : undefined;
        case 'roundEnd': return this.queue[0]?.type === 'end' ? undefined : music.play(event.winner === you ? 'gain' : 'notify');
        case 'end': return music.play(event.winners.includes(you) ? 'win' : 'lose');
        }
    }

    // ---- ヒント ----

    showHint() {
        if ((!this.canDraw() && !this.canAct()) || this.controller?.isOnline) return;
        const command = suggest(this.controller.game, this.view.you);
        if (!command) return;
        music.play('select');
        this.hint = { at: this.controller.game.commands.length, command };
        this.picked = command.cards ? [...command.cards] : command.card ? [command.card] : [];
        this.renderHand();
        this.renderMelds();
        this.renderActions();
        this.renderPiles();
    }

    // おすすめの札・山札・組・操作のボタンに .recommended を付ける。盤面が進んだら消す
    markHint() {
        const can = this.canDraw() || this.canAct();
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
        (c.cards ?? [c.card]).forEach(card => $(`#hand .card[data-card="${card}"]`)?.classList.add('recommended'));
        if (c.meld) $(`#melds .meld[data-meld="${c.meld}"]`)?.classList.add('recommended');
        else $(`#actions [data-act="${c.type}"]`)?.classList.add('recommended');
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
        const canAct = this.canDraw() || this.canAct();
        this.picked = this.canAct() ? this.picked.filter(c => this.view.hand.includes(c)) : [];
        this.renderHand();
        this.renderMelds();
        this.renderPiles();
        this.renderActions();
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
        this.renderActions();
    }

    renderTop() {
        const d = this.display;
        $('#round-info').textContent = d.phase === 'end' ? '結果' : `ラウンド ${d.round}/${d.rounds}`;
    }

    // 席の様子（考え中）と、出した7の枚数
    statusHtml(p) {
        const d = this.display;
        const acting = d.phase !== 'end' && d.turn === p.id;
        const think = acting && p.id !== this.view.you ? '<span class="thinking" aria-label="考えています"><i></i><i></i><i></i></span>' : '';
        const sevens = p.sevens > 0 ? `<span class="s-seven" title="このラウンドに出した7">7×${p.sevens}</span>` : '';
        return `${sevens}${think}`;
    }

    renderSeats() {
        const d = this.display;
        const n = d.players.length;
        const you = this.view.you;
        const others = Array.from({ length: n - 1 }, (_, i) => d.players[(you + 1 + i) % n]);
        $('#seats').innerHTML = others.map(p => {
            const active = d.phase !== 'end' && d.turn === p.id;
            return `<div class="seat ${active ? 'active' : ''}" data-seat="${p.id}">
                <div class="s-line"><span class="s-name">${escapeHtml(p.name)}</span><span class="s-score">${p.score}点</span></div>
                <div class="s-line"><span class="s-count" title="手札">${p.count}</span>${this.statusHtml(p)}</div>
            </div>`;
        }).join('');
    }

    // 山札と捨て札。取れるときは光る
    renderPiles() {
        const d = this.display;
        if (!d) return;
        const draw = this.canDraw();
        const top = d.discard.at(-1);
        const takeable = draw && this.canTakeDiscard();
        const stock = $('#stock-btn');
        const discard = $('#discard-btn');
        stock.className = `pile ${draw ? 'tap' : ''}`;
        stock.innerHTML = d.stockCount > 0 ? `${backHtml()}<span class="pile-count">${d.stockCount}</span>` : '';
        discard.className = `pile ${takeable ? 'tap' : draw ? 'no' : ''}`;
        discard.innerHTML = top ? `${cardHtml(top)}<span class="pile-count">${d.discard.length}</span>` : '';
        let note = '';
        const turnName = d.turn === null ? '' : this.nameOf(d.turn);
        if (d.phase === 'end') note = 'ゲーム終了';
        else if (d.turn === this.view.you) {
            note = d.phase === 'draw' ? '山札か捨て札から取ります'
                : d.mustUse && d.hand.includes(d.mustUse) ? `取った<b>${cardText(d.mustUse)}</b>を使ってから、1枚捨てます` : '組を出す・付ける・入れ替える。最後に1枚捨てます';
        } else note = `<b>${escapeHtml(turnName)}</b>の番`;
        // 混ぜ直したあとは、次に山札がなくなるとこの回が流れる
        if (d.phase !== 'end' && d.reshuffles >= MAX_RESHUFFLES) note += '<br>山札がなくなると、この回は流れます';
        $('#field-note').innerHTML = note;
    }

    // 場の組。選んだ札を付けられる組は光る
    renderMelds() {
        const d = this.display;
        if (!d) return;
        const acting = this.canAct();
        const picked = acting ? this.picked : [];
        const html = d.melds.map(meld => {
            const fits = picked.length > 0 && (attachCards(meld, picked) || (picked.length === 1 && swapJoker(meld, picked[0])));
            const owner = d.players[meld.owner];
            const cards = meld.cards.map(c => cardHtml(c, { as: isJoker(c) ? this.standOf(meld, c) : '' })).join('');
            return `<button type="button" class="meld ${acting ? 'target' : ''} ${fits ? 'can' : picked.length > 0 ? 'dim' : ''}" data-meld="${meld.id}">
                <span class="m-owner ${meld.owner === this.view.you ? 'mine' : ''}">${escapeHtml(meld.owner === this.view.you ? 'あなた' : owner.name)}</span>
                <span class="m-cards">${cards}</span></button>`;
        }).join('');
        $('#melds').innerHTML = html;
    }

    // ジョーカーが代わりをしている札（ランは数字とマーク、グループは数字だけ）
    standOf(meld, joker) {
        if (meld.type === 'run') return jokerStandsFor(meld, joker);
        return `${'A23456789TJQK'[meld.rank - 1]}*`;
    }

    renderMe() {
        const d = this.display;
        const me = d.players[this.view.you];
        const active = d.phase !== 'end' && d.turn === me.id;
        $('#me').className = `me ${active ? 'active' : ''}`;
        $('#me').innerHTML = `<span class="me-name">${escapeHtml(me.name)}</span>${this.statusHtml(me)}
            <button type="button" class="sort-btn" aria-label="手札の並び">${this.settings.sort === 'rank' ? '数字順' : 'マーク順'}</button>
            <span class="s-score">${me.score}点</span>`;
    }

    renderHand() {
        const d = this.display;
        if (!d) return;
        const acting = this.canAct();
        const hand = sortCards(d.hand, this.settings.sort);
        // 1段に8枚まで。9枚以上は、同じくらいの枚数ずつ2段にする
        const rows = Math.max(1, Math.ceil(hand.length / 8));
        const per = Math.ceil(hand.length / rows);
        const cardOf = (card) => {
            const cls = [this.picked.includes(card) ? 'picked' : '', this.fresh.includes(card) ? 'fresh' : ''].join(' ');
            return cardHtml(card, { cls, attrs: acting ? 'role="button"' : '' });
        };
        $('#hand').className = `hand ${acting ? 'playable' : ''}`;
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
        if (this.canDraw()) {
            // 捨て札を取れないときは、理由を案内にする
            const blocked = view.discard.length > 0 && !this.canTakeDiscard();
            html = `${label(blocked ? '捨て札は今は使えないので、山札から引きます' : '山札か捨て札から、1枚取ります', 'muted')}<div class="act-buttons">
                <button class="btn secondary" data-act="draw-stock">山札から引く</button>
                <button class="btn primary" data-act="draw-discard" ${this.canTakeDiscard() ? '' : 'disabled'}>捨て札を取る</button></div>`;
        } else if (this.canAct()) {
            let text;
            let cls = 'muted';
            let canMeld = false;
            if (this.picked.length === 0) text = '札を選びます（3枚以上で組・1枚で捨てる）';
            else {
                const meld = analyzeMeld(this.picked);
                canMeld = !!meld;
                text = meld ? (meld.type === 'group' ? '同じ数字の組になります' : 'ランになります') : this.picked.length === 1 ? '捨てるか、組に付けます' : (whyNotMeld(this.picked) ?? '');
                cls = meld || this.picked.length === 1 ? '' : 'warn';
            }
            html = `${label(text, cls)}<div class="act-buttons">
                <button class="btn primary" data-act="meld" ${canMeld ? '' : 'disabled'}>組を出す</button>
                <button class="btn secondary" data-act="discard" ${this.picked.length === 1 ? '' : 'disabled'}>捨てる</button></div>`;
        } else if (this.idle() && view.phase !== 'end' && view.turn !== null && view.turn !== view.you) {
            html = label(`${escapeHtml(view.players[view.turn].name)}の番`, 'muted');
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

    // 残った手札を小さく並べる
    miniHand(cards) {
        return cards.length > 0 ? `<span class="mini-hand">${sortCards(cards).map(c => cardHtml(c)).join('')}</span>` : '';
    }

    showRoundResult(event) {
        const players = this.view.players;
        const you = this.view.you;
        $('#round-title').textContent = event.winner === null ? `第${event.round}ラウンドは流れました` : `第${event.round}ラウンドの結果`;
        const order = [...players.keys()].sort((a, b) => event.deltas[b] - event.deltas[a]);
        $('#round-list').innerHTML = order.map(seat => {
            const detail = event.details[seat];
            const won = seat === event.winner;
            const delta = event.deltas[seat];
            const sub = won ? `上がり${event.sevens > 0 ? `（7を${event.sevens}枚出して、1人${SEVEN_BONUS * event.sevens}点ずつ上乗せ）` : ''}`
                : event.winner === null ? `残り ${event.hands[seat].length}枚`
                    : `残り ${detail.handPoints}点${detail.bonus > 0 ? ` ＋ 7のボーナス ${detail.bonus}点` : ''}`;
            return `<li class="wrap ${seat === you ? 'mine' : ''} ${won ? 'winner' : ''}">
                <span class="r-name">${escapeHtml(players[seat].name)}</span>${won ? '<span class="r-tag">上がり</span>' : ''}
                <span class="${delta >= 0 ? 'r-plus' : 'r-minus'}">${delta > 0 ? '+' : ''}${delta}</span>
                <b class="r-score">${event.scores[seat]}</b>
                <span class="r-sub">${sub}</span>${won ? '' : this.miniHand(event.hands[seat])}</li>`;
        }).join('');
        $('#round-note').textContent = event.winner === null
            ? '山札がなくなったので、このラウンドは点が動きません'
            : '上がった人は、残った手札の点をもらいます。点は、ここまでの合計です';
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
            ${this.lastRound?.deltas !== undefined ? `<span class="${this.lastRound.deltas[seat] < 0 ? 'r-minus' : 'r-plus'}">最後 ${this.lastRound.deltas[seat] > 0 ? '+' : ''}${this.lastRound.deltas[seat]}</span>` : ''}<b class="r-score">${scores[seat]}</b></li>`).join('');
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
