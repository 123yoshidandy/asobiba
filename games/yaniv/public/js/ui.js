/**
 * 画面（タイトル・ゲーム・ラウンドの結果・最後の結果・履歴・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 届いたイベントを順に再生して見せる（各イベントには、その時点の全員に見せてよい状態が付いている）
 * 自分の手札は、配る・引く・捨てるのイベントで追いかける（再生の途中では、ビューの手札より遅れている）
 * 席は、相手を上に、自分を下に置く（相手は、自分の次の番の人から順に左から並べる）
 */

import {
    TARGET_CHOICES, MIN_PLAYERS, MAX_PLAYERS, YANIV_MAX, ASSAF_PENALTY, cardText, sortCards, handPoints, groupShape, groupName, groupEnds,
    canYaniv, yanivBlock, normalizeTarget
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
import { notifyBrokenSave, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'yaniv';
const SETTINGS_KEY = 'yaniv.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CONFIRM_MS = 4000;        // 「やめて新しく？」が元に戻るまで
const CONFIRM_GUARD_MS = 450;   // 続けざまの2回目の click を無視する間
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3', 'CPU4', 'CPU5', 'CPU6'];
const SORT_MODES = { rank: '数字順', suit: 'マーク順' };
const DEFAULT_PLAYERS = 3;
// 再生の間（ミリ秒）
const STEP_MS = { deal: 700, draw: 440, discard: 520, yaniv: 1100, reshuffle: 700 };
const BANNER_MS = 1000;

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const normalizeSort = (mode) => (Object.hasOwn(SORT_MODES, mode) ? mode : 'rank');
const normalizePlayers = (n) => (Number.isInteger(Number(n)) && Number(n) >= MIN_PLAYERS && Number(n) <= MAX_PLAYERS ? Number(n) : DEFAULT_PLAYERS);
const withoutCards = (hand, cards) => hand.filter(c => !cards.includes(c));

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = JSON.parse(localStorage.getItem(key) ?? '{}');
        return { level: normalizeLevel(saved.level), target: normalizeTarget(saved.target), sort: normalizeSort(saved.sort), players: normalizePlayers(saved.players) };
    } catch {
        return { level: 'normal', target: normalizeTarget(), sort: 'rank', players: DEFAULT_PLAYERS };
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
        this.picked = [];       // 選んだ札（複数）
        this.fresh = [];        // 引いたばかりの札（印を付ける）
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）。部屋の設定で、目標の点と CPU の強さを選ぶ
        this.online = new NetplayLobby({
            title: 'ヤニブ',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 600,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [
                { key: 'target', label: '目標点', options: TARGET_CHOICES.map(n => ({ value: String(n), label: `${n}点` })) },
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
        this.disarm();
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
        this.disarm();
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
        const { target, level, players: count } = this.settings;
        const names = [...CPU_NAMES].slice(0, count - 1);
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, ...names.map(name => ({ name, isCPU: true }))];
        this.startGame({ players, options: { target }, level });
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

    // needed のときは、2回押して初めて run する。1回目はボタンの文を label に変える
    confirmTwice(button, event, needed, label, run) {
        if (needed && this.armed?.button !== button) {
            this.disarm();
            this.armed = { button, text: button.textContent, guardUntil: performance.now() + CONFIRM_GUARD_MS, timer: setTimeout(() => this.disarm(), CONFIRM_MS) };
            button.textContent = label;
            return;
        }
        if (needed && event.detail > 0 && performance.now() < this.armed.guardUntil) return;
        this.disarm();
        run();
    }

    disarm() {
        const armed = this.armed;
        if (!armed) return;
        clearTimeout(armed.timer);
        armed.button.textContent = armed.text;
        this.armed = null;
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
        choose('#players', 'data-players', (b) => { this.settings.players = normalizePlayers(b.dataset.players); });
        choose('#level', 'data-level', (b) => { this.settings.level = normalizeLevel(b.dataset.level); });
        choose('#target', 'data-target', (b) => { this.settings.target = normalizeTarget(b.dataset.target); });
        // 1手でも進めた対局があるときは、2回押して新しく始める
        $('#start').addEventListener('click', (event) => this.confirmTwice($('#start'), event, Boolean(peekSavedGame()?.commands.length), 'やめて新しく？', () => this.newGame()));
        $('#online-button').addEventListener('click', () => {
            this.disarm();
            this.online.open();
        });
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
        $('#open-help-title').addEventListener('click', () => {
            this.disarm();
            $('#help').showModal();
        });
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
        $('#stock-btn').addEventListener('click', () => this.drawStock());
        $('#pile-view').addEventListener('click', (event) => {
            const card = event.target.closest('.card[data-take]');
            if (card) this.drawFromPile(card.dataset.card);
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
        const counts = Array.from({ length: MAX_PLAYERS - MIN_PLAYERS + 1 }, (_, i) => MIN_PLAYERS + i);
        $('#players').innerHTML = counts.map(n => segment('players', n, `${n}人`, n === s.players)).join('');
        $('#level').innerHTML = Object.entries(LEVELS).map(([key, label]) => segment('level', key, label, key === s.level)).join('');
        $('#target').innerHTML = TARGET_CHOICES.map(n => segment('target', n, `${n}点`, n === s.target)).join('');
    }

    renderTitleArt() {
        $('#title-art').innerHTML = ['AS', 'X1', '2D', '3C', 'KH'].map((card, i) => cardHtml(card, { cls: `fan fan-${i}` })).join('');
    }

    // ---- 操作 ----

    idle() {
        return this.queue.length === 0 && this.timer === null && !this.stepping && !this.paused;
    }

    mine() {
        const view = this.view;
        return !!view && this.idle() && view.turn === view.you;
    }

    // 自分の番の、捨てる段階か・引く段階か
    canDiscard() {
        return this.mine() && this.view.phase === 'discard';
    }

    canDraw() {
        return this.mine() && this.view.phase === 'draw';
    }

    canAct() {
        return this.canDiscard() || this.canDraw();
    }

    drawStock() {
        if (!this.canDraw()) return;
        if (this.view.stockCount === 0) return this.reject('山札がありません');
        this.controller?.send({ type: 'draw', from: 'stock' });
    }

    drawFromPile(card) {
        if (!this.canDraw()) return;
        if (!groupEnds(this.view.pickable).includes(card)) return this.reject('捨てた札の端の札だけを引けます');
        this.controller?.send({ type: 'draw', from: 'discard', card });
    }

    // 捨てる札を、選ぶ・選び直す（複数選べる）
    pickCard(card) {
        if (this.canDraw()) {
            music.play('error');
            this.toast('先に捨てたので、あとは山札か捨て札を引きます');
            return;
        }
        if (!this.canDiscard()) return;
        const on = this.picked.includes(card);
        music.play(on ? 'cancel' : 'select');
        this.picked = on ? this.picked.filter(c => c !== card) : [...this.picked, card];
        this.renderHand();
        this.renderActions();
    }

    reject(message) {
        music.play('error');
        this.toast(message);
    }

    act(act) {
        if (act === 'draw-stock') return this.drawStock();
        if (!this.canDiscard()) return undefined;
        if (act === 'yaniv') {
            const block = yanivBlock(this.view.hand, this.picked);
            if (block === 'points') return this.reject(`手札が${YANIV_MAX}点以下のときだけ、ヤニブできます`);
            if (block === 'picked') return this.reject('ヤニブは、札の選びを外してから押します');
            return this.controller?.send({ type: 'yaniv' });
        }
        const cards = this.picked;
        if (cards.length === 0) return this.reject('捨てる札を選びます');
        if (!groupShape(cards)) return this.reject('その札は、いっしょには捨てられません');
        this.picked = [];
        return this.controller?.send({ type: 'discard', cards });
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

    // 引いたばかりの札に印を付ける（捨て札から引いて、まだ手札にある札）
    freshFrom(view) {
        const me = view.players[view.you];
        return view.you !== null && me ? me.known.filter(c => view.hand.includes(c)) : [];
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
        case 'turn':
            this.display = this.withState(event);
            this.picked = [];
            this.render();
            return 0;
        case 'reshuffle':
            this.display = this.withState(event);
            this.render();
            this.banner('山札を切り直し');
            return STEP_MS.reshuffle;
        case 'draw': {
            const mine = event.seat === you;
            const fromStock = event.from === 'stock';
            const from = rectOf(fromStock ? $('#stock-btn .card') : $(`#pile-view .card[data-card="${event.card}"]`)) ?? rectOf(fromStock ? $('#stock-btn') : $('#pile-view'));
            const hand = mine && event.card ? [...this.display.hand, event.card] : this.display.hand;
            this.display = this.withState(event, { hand });
            this.fresh = mine ? [event.card] : this.fresh;
            this.render();
            const html = event.card ? cardHtml(event.card) : backHtml();
            if (mine) {
                const target = $(`#hand .card[data-card="${event.card}"]`);
                fly(html, from, rectOf(target), { hide: target, size: rectOf(target) });
            } else {
                fly(fromStock ? backHtml() : html, from, rectOf(this.seatEl(event.seat)));
            }
            return STEP_MS.draw;
        }
        case 'discard': {
            const froms = event.cards.map(card => this.sourceRect(event.seat, card));
            this.display = this.withState(event, { hand: event.seat === you ? withoutCards(this.display.hand, event.cards) : this.display.hand });
            this.fresh = this.fresh.filter(c => this.display.hand.includes(c));
            this.render();
            event.cards.forEach((card, i) => {
                const target = $(`#pile-view .group.thrown .card[data-card="${card}"]`);
                fly(cardHtml(card), froms[i], rectOf(target), { hide: target, size: rectOf(target), delay: i * 60 });
            });
            return STEP_MS.discard + event.cards.length * 40;
        }
        case 'yaniv':
            this.display = this.withState(event);
            this.render();
            this.banner('ヤニブ！');
            return STEP_MS.yaniv;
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

    // 出来事の音。自分の札は置く、相手の札は notify
    playSound(event) {
        const you = this.view.you;
        switch (event.type) {
        case 'deal': return music.play('shuffle');
        case 'reshuffle': return music.play('shuffle');
        case 'draw': return event.seat === you ? music.play('draw') : undefined;
        case 'discard': return event.seat === you ? music.play('place') : music.play('notify');
        case 'yaniv': return music.play('capture');
        case 'roundEnd': return music.play(event.gains[you] === 0 ? 'gain' : 'notify');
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
        this.picked = command.cards ? [...command.cards] : [];
        this.renderHand();
        this.renderPiles();
        this.renderActions();
    }

    // おすすめの札・山札・捨て札の端・操作のボタンに .recommended を付ける。盤面が進んだら消す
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
        if (c.type === 'draw') {
            if (c.from === 'stock') {
                $('#stock-btn')?.classList.add('recommended');
                $('#actions [data-act="draw-stock"]')?.classList.add('recommended');
            } else $(`#pile-view .card[data-card="${c.card}"]`)?.classList.add('recommended');
            return;
        }
        (c.cards ?? []).forEach(card => $(`#hand .card[data-card="${card}"]`)?.classList.add('recommended'));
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
                { duration: Motion.ms(260), delay: Motion.ms(i * 40), easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' });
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
        const canAct = this.canAct();
        this.picked = this.canDiscard() ? this.picked.filter(c => this.view.hand.includes(c)) : [];
        this.renderHand();
        this.renderPiles();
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
        this.renderMe();
        this.renderHand();
        this.renderActions();
    }

    renderTop() {
        const d = this.display;
        $('#round-info').textContent = d.phase === 'end' ? '結果' : `R${d.round}・目標${d.target}点`;
    }

    // 席の様子（考え中）
    thinkingHtml(p) {
        const d = this.display;
        const acting = d.phase !== 'end' && d.turn === p.id;
        return acting && p.id !== this.view.you ? '<span class="thinking" aria-label="考えています"><i></i><i></i><i></i></span>' : '';
    }

    // 相手の席：自分の次の番の人から順に並べる。引いて持っていると分かる札（捨て札から引いた札）は、文字で見せる
    renderSeats() {
        const d = this.display;
        const you = this.view.you;
        const count = d.players.length;
        const others = Array.from({ length: count - 1 }, (_, i) => d.players[(you + 1 + i) % count]);
        $('#seats').dataset.count = String(others.length);
        $('#seats').innerHTML = others.map(p => {
            const active = d.phase !== 'end' && d.turn === p.id;
            const backs = Array.from({ length: Math.min(p.count, 6) }, () => backHtml()).join('');
            const dealer = d.dealer === p.id ? '<span class="s-tag" title="このラウンドの配る人">親</span>' : '';
            // ジョーカーは字が長いので、席の中では JK と短くする
            const chips = p.known.map(c => `<i class="${'HD'.includes(c[1]) ? 'red' : ''}">${escapeHtml(cardText(c).replace('ジョーカー', 'JK'))}</i>`).join('');
            const known = chips ? `<span class="s-known" title="捨て札から引いて持っている札">${chips}</span>` : '';
            // 相手が2人以上だと席が狭いので、分かっている札は裏向きの札の欄に出し、折り返す
            const inRow = known && others.length > 1;
            return `<div class="seat ${active ? 'active' : ''}" data-seat="${p.id}">
                <div class="s-line"><span class="s-name">${escapeHtml(p.name)}</span>${dealer}${this.thinkingHtml(p)}</div>
                <div class="s-line"><span class="s-count">${p.count}枚</span>${inRow ? '' : known}<span class="s-score">${p.score}点</span></div>
                ${inRow ? known : `<div class="opp-hand" aria-label="手札 ${p.count}枚">${backs}</div>`}
            </div>`;
        }).join('');
    }

    // 山札と捨て札。引けるときは光る。捨てたあとの引く段階では、引ける組（ひとつ前の人の捨て札）と、いま捨てた組を並べる
    renderPiles() {
        const d = this.display;
        if (!d) return;
        const draw = this.canDraw();
        const stock = $('#stock-btn');
        stock.className = `pile ${draw && d.stockCount > 0 ? 'tap' : draw ? 'no' : ''}`;
        stock.innerHTML = d.stockCount > 0 ? `${backHtml()}<span class="pile-count">${d.stockCount}</span>` : '';
        const group = (cards, { label, cls = '', ends = [], take = false }) => `<div class="group ${cls}"><span class="g-label">${label}</span>
            <span class="g-cards">${cards.map(c => cardHtml(c, {
        cls: `${ends.includes(c) ? 'end' : ends.length > 0 ? 'dim' : ''} ${take && ends.includes(c) ? 'takeable' : ''}`,
        attrs: take && ends.includes(c) ? 'data-take="1" role="button"' : ''
    })).join('')}</span></div>`;
        let html = '';
        if (d.phase === 'draw' && d.pickable.length > 0) {
            html = group(d.pickable, { label: '引ける札（端）', cls: 'pick', ends: groupEnds(d.pickable), take: draw })
                + group(d.top, { label: `${d.turn === this.view.you ? 'あなた' : this.nameOf(d.turn)}が捨てた札`, cls: 'thrown' });
        } else if (d.top.length > 0) {
            html = group(d.top, { label: d.phase === 'end' ? '捨て札' : '捨て札（このあと引ける端）', cls: 'thrown', ends: groupEnds(d.top) });
        }
        $('#pile-view').innerHTML = html;
        let note = '';
        if (d.phase === 'end') note = 'ゲーム終了';
        else if (d.turn === this.view.you && this.idle()) {
            note = d.phase === 'discard'
                ? `捨てる札を選びます。手札が<b>${YANIV_MAX}点以下</b>なら、ヤニブできます`
                : '山札か、光っている捨て札の端を引きます';
        } else note = `<b>${escapeHtml(this.nameOf(d.turn))}</b>の番`;
        $('#field-note').innerHTML = note;
    }

    renderMe() {
        const d = this.display;
        const me = d.players[this.view.you];
        const active = d.phase !== 'end' && d.turn === me.id;
        const points = handPoints(d.hand);
        const total = d.hand.length > 0 ? `<span class="s-dead ${canYaniv(d.hand) ? 'ok' : ''}" title="手札の点">手札 <b>${points}</b>点</span>` : '';
        const dealer = d.dealer === me.id ? '<span class="s-tag" title="このラウンドの配る人">親</span>' : '';
        $('#me').className = `me ${active ? 'active' : ''}`;
        $('#me').innerHTML = `<span class="me-name">${escapeHtml(me.name)}</span>${dealer}${total}
            <button type="button" class="sort-btn" aria-label="手札の並び">${SORT_MODES[this.settings.sort]}</button>
            <span class="s-score">${me.score}点</span>`;
    }

    renderHand() {
        const d = this.display;
        if (!d) return;
        const acting = this.canDiscard();
        const cards = sortCards(d.hand, this.settings.sort);
        const cardOf = (card) => {
            const cls = [this.picked.includes(card) ? 'picked' : '', this.fresh.includes(card) ? 'fresh' : ''].join(' ');
            return cardHtml(card, { cls, attrs: acting ? 'role="button"' : '' });
        };
        $('#hand').className = `hand ${acting ? 'playable' : ''}`;
        $('#hand').innerHTML = `<div class="hand-row">${cards.map(cardOf).join('')}</div>`;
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
        if (this.canDiscard()) {
            const picked = this.picked;
            const shape = picked.length > 0 ? groupShape(picked) : null;
            let text;
            let cls = 'muted';
            if (picked.length === 0) text = '捨てる札を選びます（複数選べます）';
            else if (!shape) {
                text = 'その札は、いっしょには捨てられません';
                cls = 'warn';
            } else {
                text = `${escapeHtml(groupName(shape))}を捨てます<span class="count">${shape.points}点</span>`;
                cls = '';
            }
            const block = yanivBlock(view.hand, picked);
            html = `${label(text, cls)}<div class="act-buttons">
                <button class="btn secondary" data-act="discard" ${shape ? '' : 'disabled'}>捨てる</button>
                <button class="btn primary" data-act="yaniv" ${block ? 'disabled' : ''}>ヤニブ${block === 'picked' ? '<small>選びを外すと押せる</small>' : ''}</button></div>`;
        } else if (this.canDraw()) {
            html = `${label('山札か、光っている捨て札の端を引きます', 'muted')}<div class="act-buttons">
                <button class="btn primary" data-act="draw-stock" ${view.stockCount > 0 ? '' : 'disabled'}>山札から引く</button></div>`;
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

    showRoundResult(event, last) {
        const players = this.view.players;
        const you = this.view.you;
        const who = (seat) => (seat === you ? 'あなた' : players[seat].name);
        $('#round-title').textContent = event.kind === 'assaf'
            ? `アサフ！ ${who(event.assafer)}が、${who(event.caller)}のヤニブを止めました`
            : `${who(event.caller)}のヤニブが通りました`;
        $('#round-list').innerHTML = players.map((p, seat) => {
            const gain = event.gains[seat];
            const role = seat === event.caller ? (event.kind === 'assaf' ? 'ヤニブ（アサフ）' : 'ヤニブ') : seat === event.assafer ? 'アサフ' : '';
            const half = event.halved[seat] ? '<span class="r-tag">半分</span>' : '';
            const hand = `<span class="mini-hand"><span class="mini-group">${event.reveal[seat].map(c => cardHtml(c)).join('')}</span></span>`;
            return `<li class="wrap ${seat === you ? 'mine' : ''} ${gain === 0 ? 'winner' : ''}">
                <span class="r-name">${escapeHtml(who(seat))}</span>${role ? `<span class="r-tag">${role}</span>` : ''}${half}
                <span class="${gain > 0 ? 'r-minus' : 'r-zero'}">${gain > 0 ? `+${gain}` : '0'}</span>
                <b class="r-score">${event.scores[seat]}</b>
                <span class="r-sub">手札 ${event.totals[seat]}点${seat === event.caller && event.kind === 'assaf' ? `＋アサフ${ASSAF_PENALTY}点` : ''}</span>${hand}</li>`;
        }).join('');
        $('#round-note').textContent = event.kind === 'assaf'
            ? `ヤニブした人と同じか少ない人がいたので、ヤニブした人は手札の点に${ASSAF_PENALTY}点が加わります。いちばん低い人は0点です`
            : 'ヤニブした人が0点。ほかの人は、手札の点がそのまま加わります。ちょうど50の倍数になると、点は半分になります';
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
        const order = [...players.keys()].sort((a, b) => scores[a] - scores[b]);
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
