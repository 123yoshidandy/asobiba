/**
 * 画面（タイトル・ゲーム・配りの結果・最後の結果・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 届いたイベントを順に再生して見せる（各イベントには、その時点の全員に見せてよい状態と、自分の手札が付いている）
 * 席は、自分を下、相手を上に置く
 */

import { SUIT_NAMES, DEALS, DEFAULT_DEALS, PLAYERS, HAND_SIZE, CATEGORY_NAMES, normalizeDeals, suitOf } from './game.js';
import { LEVELS, normalizeLevel, suggest } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { renderHelpPictures as renderScenes } from './help-pictures.js';
import { symbolsSvg, suitIcon, cardHtml, backHtml, cardName } from './art.js';
import { fly, rectOf, reducedMotion } from './animator.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'piquet';
const SETTINGS_KEY = 'piquet.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAME = 'CPU1';
// 再生の間（ミリ秒）
const STEP_MS = { deal: 600, exchange: 800, play: 420, trick: 750, sweep: 520 };

const ACTION_GUARD_MS = 450; // 操作の欄が入れ替わった直後は、指・マウスの click を受けない（押し間違いで決まらないように）
const SUIT_MARKS = { C: '♣', D: '♦', S: '♠', H: '♥' };
const cardText = (card) => `${SUIT_MARKS[suitOf(card)]}\uFE0E${card[0] === 'T' ? '10' : card[0]}`;

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = loadJson(key, {});
        return { level: normalizeLevel(saved.level), deals: normalizeDeals(saved.deals) };
    } catch {
        return { level: 'normal', deals: DEFAULT_DEALS };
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
        this.picked = null;     // 出すために選んだ札 { card }
        this.selected = new Set(); // 交換で捨てるために選んだ札
        this.hint = null;
        this.actionKey = null;    // 操作の欄を出した場面
        this.actionGuardUntil = 0;
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'ピケ',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 800,
            minPlayers: PLAYERS,
            maxPlayers: PLAYERS,
            settings: [
                { key: 'level', label: 'CPU の強さ', options: Object.entries(LEVELS).map(([value, label]) => ({ value, label })) },
                { key: 'deals', label: 'ディールの数', options: DEALS.map(value => ({ value, label: `${value}回` })) }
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
        this.selected = new Set();
        this.actionKey = null;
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

    // オンライン対戦は、確かめてから部屋を出る（自分で出たら負け）
    goHome() {
        if (this.controller?.isOnline) return this.online.confirmLeave();
        this.showTitle();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, { name: CPU_NAME, isCPU: true }];
        this.startGame({ players, options: { deals: this.settings.deals }, level: this.settings.level });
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
        clearTimeout(this.timer);
        this.timer = null;
        ['#round-result', '#result', '#declare-result', '#log'].forEach(id => { if ($(id).open) $(id).close(); });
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
        choose('#deals', 'deals', normalizeDeals);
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
        $('#declare-next').addEventListener('click', () => {
            $('#declare-result').close();
            this.resumeAfterResult();
        });
        // 戻る操作などで窓が閉じたときも、先へ進める
        ['#round-result', '#declare-result'].forEach(id => $(id).addEventListener('close', () => this.resumeAfterResult()));
        $('#decl').addEventListener('click', () => {
            if (this.display?.declaration) this.showDeclaration(this.display.declaration, false);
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
        $('#open-log').addEventListener('click', () => {
            this.renderLog();
            $('#log').showModal();
        });
        $('#hand').addEventListener('click', (event) => {
            const card = event.target.closest('.card[data-card]');
            if (card) this.pickCard(card.dataset.card);
        });
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (!button || button.disabled) return;
            // キーボードの click（detail が 0）は待たせない
            if (event.detail > 0 && performance.now() < this.actionGuardUntil) return;
            this.act(button.dataset.act);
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
        segment('#deals', DEALS.map(value => [value, `${value}回`]), this.settings.deals);
    }

    renderTitleArt() {
        $('#title-art').innerHTML = ['TH', 'JH', 'QH', 'KH', 'AH'].map((card, i) => cardHtml(card, { cls: `fan fan-${i}` })).join('');
    }

    // ---- 操作 ----

    idle() {
        return this.queue.length === 0 && this.timer === null && !this.stepping && !this.paused;
    }

    canAct() {
        const view = this.view;
        return !!view && this.idle() && (view.phase === 'play' || view.phase === 'exchange') && view.turn === view.you;
    }

    // 操作のボタン（data-act）を実行する
    act(name) {
        if (!this.canAct()) return;
        if (name === 'exchange' && this.view.phase === 'exchange') {
            const { min, max } = this.view.exchange;
            const cards = this.view.hand.filter(c => this.selected.has(c));
            if (cards.length < min || cards.length > max) return;
            music.play('select');
            this.selected = new Set();
            return this.controller?.send({ type: 'exchange', cards });
        }
        if (name === 'play' && this.picked && this.view.phase === 'play') this.playPicked();
    }

    // card：押した札。交換では捨てる札の選び直し、トリックでは出す札の選択（選んだ札をもう一度押すと出す）
    pickCard(card) {
        if (!this.canAct()) return;
        if (this.view.phase === 'exchange') {
            if (this.selected.has(card)) this.selected.delete(card);
            else if (this.selected.size >= this.view.exchange.max) {
                music.play('error');
                this.toast(`交換できるのは${this.view.exchange.max}枚までです`);
                return;
            } else this.selected.add(card);
            music.play('select');
            this.renderHand();
            this.renderActions();
            return;
        }
        if (!this.view.legal.includes(card)) {
            music.play('error');
            this.toast(this.illegalReason());
            return;
        }
        if (this.picked?.card === card) return this.playPicked();
        music.play('select');
        this.picked = { card };
        this.renderHand();
        this.renderActions();
    }

    // 出せない理由（最初のスートに続ける）
    illegalReason() {
        const led = this.view.trick[0] ? suitOf(this.view.trick[0].card) : null;
        return led ? `${SUIT_NAMES[led]}を持っているので、${SUIT_NAMES[led]}を出します` : 'その札は出せません';
    }

    playPicked() {
        const { card } = this.picked;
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
        if (!this.controller || !this.paused || $('#round-result').open || $('#declare-result').open) return;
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
            this.selected = new Set();
            this.render();
            this.dealIn();
            this.toast(`第${event.round}ディール：エルダーは${this.nameOf(event.state.elder)}（先に出します）`);
            return STEP_MS.deal;
        case 'exchange': {
            // 山札から、交換した人の席（自分なら手札）へ飛ぶ
            const from = rectOf($('#stock .card'));
            const received = event.seat === you ? this.newCards(this.display.hand, event.hand) : [];
            this.display = this.withState(event, { received });
            this.render();
            if (event.seat === you) fly(backHtml(), from, rectOf($(`#hand .card[data-card="${received[0]}"]`)));
            else fly(backHtml(), from, rectOf(this.seatEl(event.seat)));
            this.toast(event.count === 0 ? `${this.nameOf(event.seat)}は交換しませんでした` : `${this.nameOf(event.seat)}が${event.count}枚交換しました`);
            return STEP_MS.exchange;
        }
        case 'declare':
            // 宣言の結果を、ダイアログで見せる（閉じるまで止める）
            this.display = this.withState(event);
            this.render();
            this.showDeclaration(event, true);
            this.paused = true;
            return null;
        case 'play': {
            const own = event.seat === you;
            const fromEl = own ? $(`#hand .card[data-card="${event.card}"]`) : $(`.seat-top .s-table .card[data-card="${event.card}"]`) ?? this.seatEl(event.seat);
            const from = rectOf(fromEl);
            this.display = this.withState(event);
            this.render();
            const target = $(`#trick .card[data-card="${event.card}"]`);
            fly(cardHtml(event.card), from, rectOf(target), { hide: target, size: rectOf(target) });
            if (event.lead) this.toast(`${this.nameOf(event.seat)}が10以上の札を先に出して +1点`);
            return STEP_MS.play;
        }
        case 'trick':
            // 取る札を光らせて見せる。続けて取った人へ集める
            this.display.winner = event.cards.find(t => t.seat === event.winner).card;
            this.renderTrick();
            if (event.win || event.last) this.toast(`${this.nameOf(event.winner)}が${event.win && event.last ? '取って、最後のトリックでも' : event.last ? '最後のトリックを取って' : '10以上の札で取って'} +${event.win + event.last}点`);
            this.queue.unshift({ type: 'sweep', winner: event.winner, state: event.state, hand: event.hand });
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
        case 'dealEnd':
            this.display = this.withState(event, { hand: [] });
            this.render();
            this.showDealResult(event);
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

    // 出来事の音。自分の札は置く、相手の札は notify。取ったのが自分なら capture
    playSound(event) {
        const you = this.view.you;
        switch (event.type) {
        case 'deal': return music.play('shuffle');
        case 'exchange': return event.seat === you ? music.play('draw') : undefined;
        case 'declare': return music.play(event.gains[you] >= event.gains[1 - you] ? 'gain' : 'notify');
        case 'play':
            if (event.lead) music.play('gain', { delay: 0.12 });
            return music.play(event.seat === you ? 'place' : 'notify');
        case 'trick':
            if (event.winner === you) music.play('capture', { delay: 0.15 });
            return;
        case 'dealEnd': return music.play(event.total[you] >= event.total[1 - you] ? 'gain' : 'pay');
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
        if (command.type === 'play') this.picked = { card: command.card };
        if (command.type === 'exchange') this.selected = new Set(command.cards);
        this.renderHand();
        this.renderActions();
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
        if (c.type === 'play') {
            $(`#hand .card[data-card="${c.card}"]`)?.classList.add('recommended');
            $('#actions [data-act="play"]')?.classList.add('recommended');
        }
        if (c.type === 'exchange') {
            c.cards.forEach(card => $(`#hand .card[data-card="${card}"]`)?.classList.add('recommended'));
            $('#actions [data-act="exchange"]')?.classList.add('recommended');
        }
    }

    // 前の手札にない札（交換で引いた札）
    newCards(before, after) {
        const rest = [...before];
        return after.filter(card => {
            const i = rest.indexOf(card);
            if (i < 0) return true;
            rest.splice(i, 1);
            return false;
        });
    }

    // 席の要素（自分は自分の欄）
    seatEl(seat) {
        return seat === this.view.you ? $('#me') : $('.seat-top');
    }

    nameOf(seat) {
        return seat === this.view.you ? 'あなた' : this.view.players[seat].name;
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
        el.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.06)', offset: 0.4 }, { transform: 'scale(1)' }], { duration: Motion.ms(320), delay: Motion.ms(380) });
    }

    // 再生が終わったあと：選んでいた札を、今できることに合わせる。終わっていれば結果を出す
    afterIdle() {
        const view = this.view;
        const playing = this.canAct() && view.phase === 'play';
        if (!playing || !view.legal.includes(this.picked?.card)) this.picked = null;
        // 出せる札が1枚だけなら、選んだ状態にしておく
        if (playing && view.legal.length === 1) this.picked = { card: view.legal[0] };
        if (!(this.canAct() && view.phase === 'exchange')) this.selected = new Set([...this.selected].filter(c => view.hand.includes(c) && view.phase === 'exchange'));
        this.renderHand();
        this.renderActions();
        // 自分が操作できるようになったら知らせる
        const canAct = this.canAct();
        if (canAct && !this.couldAct) music.play('turn', { delay: 0.15 });
        this.couldAct = canAct;
        if (view.phase === 'end' && !$('#result').open) this.showResult({ scores: view.scores, winners: view.winners });
    }

    // ---- 描く ----

    render() {
        if (!this.display) return;
        this.renderTop();
        this.renderStatus();
        this.renderSeats();
        this.renderTable();
        this.renderDecl();
        this.renderMe();
        this.renderHand();
        this.renderActions();
        if ($('#log').open) this.renderLog();
    }

    renderTop() {
        const d = this.display;
        $('#round-info').innerHTML = d.phase === 'end' ? '結果'
            : `<span class="ri-main">ディール ${d.round}/${d.deals}</span>`;
    }

    // 点（あなた・相手）
    renderStatus() {
        const d = this.display;
        const you = this.view.you;
        $('#status').innerHTML = `<span class="score"><span class="team mine" title="あなたの点">あなた <b>${d.scores[you]}</b></span><span class="team" title="相手の点">相手 <b>${d.scores[1 - you]}</b></span></span>
            <span class="goal" title="決めた回数のディールが終わったとき、点が高い人の勝ち">${d.phase === 'exchange' ? '交換' : `トリック <b>${Math.min(HAND_SIZE, d.history.length + 1)}</b>/${HAND_SIZE}`}・${d.round >= d.deals ? '最後のディール' : `あと${d.deals - d.round}ディール`}</span>`;
    }

    // 席の2行目：取ったトリック
    seatSub(p) {
        const exchanged = this.display.exchanged?.[p.id];
        const swapped = exchanged === null || exchanged === undefined ? '' : `<span class="tricks" title="このディールで交換した枚数">交換 <b>${exchanged}</b>枚</span>`;
        return `<span class="tricks" title="取ったトリック">トリック <b>${p.tricks}</b></span>${swapped}`;
    }

    seatHead(p, status = '') {
        const d = this.display;
        const dealer = d.dealer === p.id ? '<span class="dealer" title="親（ヤンガー）。あとから交換し、後に出します">親</span>' : '<span class="role" title="エルダー。先に交換し、先に出します">先手</span>';
        return `<span class="s-name">${escapeHtml(p.name)}</span>${dealer}${status}`;
    }

    // いま操作する席
    actorSeat(d) {
        return d.phase === 'play' || d.phase === 'exchange' ? d.turn : null;
    }

    renderSeats() {
        const d = this.display;
        const p = d.players[1 - this.view.you];
        const el = $('.seat-top');
        const active = this.actorSeat(d) === p.id;
        const status = active ? '<span class="thinking" aria-label="考えています"><i></i><i></i><i></i></span>' : '';
        el.className = `seat seat-top ${active ? 'active' : ''}`;
        el.dataset.seat = p.id;
        const backs = Array.from({ length: p.count }, () => '<i class="mini-back"></i>').join('');
        const shown = d.known[p.id];
        const known = shown.map(card => cardHtml(card, { cls: 'melded' })).join('');
        el.innerHTML = `<div class="s-row"><div class="s-main"><div class="s-head">${this.seatHead(p, status)}</div><div class="s-sub">${this.seatSub(p)}</div></div><div class="opp-hand" aria-label="相手の手札 ${p.count}枚">${backs}</div></div>
            <div class="s-table" style="--n:${Math.max(2, shown.length)}" aria-label="宣言で相手が見せた札">${known || `<span class="muted">${d.declaration ? '見せた札なし' : '宣言のあと、勝った種類の札が見えます'}</span>`}</div>`;
    }

    // 卓：山札、出されたトリック
    renderTable() {
        const d = this.display;
        $('#stock').innerHTML = d.stockCount > 0 ? `<div class="stock-pile">${backHtml()}<span class="stock-count" title="山札の枚数">${d.stockCount}</span></div>` : '';
        this.renderTrick();
    }

    renderTrick() {
        const d = this.display;
        $('#trick').innerHTML = d.trick.map(t => {
            const pos = t.seat === this.view.you ? 'me' : 'opp';
            return `<div class="slot slot-${pos}">${cardHtml(t.card, { cls: t.card === d.winner ? 'winning' : '' })}</div>`;
        }).join('');
    }

    // 宣言の結果の帯：ポイント・シークエンス・セット。押すと中身が見える
    renderDecl() {
        const d = this.display;
        const you = this.view.you;
        const chips = ['point', 'sequence', 'set'].map(cat => {
            const r = d.declaration?.results.find(x => x.cat === cat);
            const who = !r ? '' : r.winner === null ? r.text : `${r.winner === you ? 'あなた' : you === null ? escapeHtml(this.view.players[r.winner].name) : '相手'} +${r.points}`;
            const cls = !r || r.winner === null ? '' : r.winner === you ? 'mine' : 'theirs';
            return `<span class="decl-chip ${cls}"><small>${CATEGORY_NAMES[cat]}</small><b>${who || '—'}</b></span>`;
        }).join('');
        $('#decl').innerHTML = chips;
        $('#decl').className = `decl ${d.declaration ? 'ready' : ''}`;
        $('#decl').title = d.declaration ? '押すと、宣言の中身が見えます' : '交換のあとに、ポイント・シークエンス・セットを比べます';
    }

    renderMe() {
        const d = this.display;
        const me = d.players[this.view.you];
        const active = this.actorSeat(d) === me.id && this.canAct();
        $('#me').className = `me ${active ? 'active' : ''}`;
        $('#me').innerHTML = `<span class="me-name">${escapeHtml(me.name)}</span>${d.dealer === me.id ? '<span class="dealer" title="親（ヤンガー）">親</span>' : '<span class="role" title="エルダー">先手</span>'}
            <span class="s-sub">${this.seatSub(me)}</span>`;
    }

    // 手札：12枚を、少し重ねて1段に並べる。宣言で見せた札には上の印
    renderHand() {
        const d = this.display;
        if (!d) return;
        const view = this.view;
        const you = view.you;
        const acting = this.canAct();
        const playing = acting && view.phase === 'play';
        const exchanging = acting && view.phase === 'exchange';
        const legal = playing ? view.legal : null;
        const picked = this.picked;
        const known = d.known?.[you] ?? [];
        const cls = (card) => [
            known.includes(card) ? 'melded' : '',
            legal && !legal.includes(card) ? 'disabled' : '',
            playing && picked?.card === card ? 'picked' : '',
            exchanging && this.selected.has(card) ? 'picked discard' : '',
            (d.received ?? []).includes(card) ? 'received' : ''
        ].join(' ');
        $('#hand').className = `hand ${acting ? 'playable' : ''}`;
        $('#hand').innerHTML = `<div class="hand-row" style="--n:${Math.max(2, d.hand.length)}">${d.hand.map(card => cardHtml(card, { cls: cls(card), attrs: `${acting ? 'role="button" ' : ''}data-from="hand"` })).join('')}</div>`;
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
        const row = (label, buttons = '') => `<div class="act-label"><span class="act-text">${label}</span></div><div class="act-buttons">${buttons}</div>`;
        let html = '';
        if (this.canAct()) {
            const key = `${view.phase}:${view.round}:${view.history.length}`;
            if (this.actionKey !== key) {
                this.actionKey = key;
                this.actionGuardUntil = performance.now() + ACTION_GUARD_MS;
            }
        }
        if (this.canAct() && view.phase === 'exchange') {
            const { min, max } = view.exchange;
            const n = [...this.selected].filter(c => view.hand.includes(c)).length;
            const label = min === 0 ? `捨てる札を選びます（0〜${max}枚。交換しなくてもよい）` : `捨てる札を選びます（${min}〜${max}枚）`;
            const ok = n >= min && n <= max;
            html = row(label, `<button class="btn primary" data-act="exchange" ${ok ? '' : 'disabled'}>${n === 0 ? (min === 0 ? '交換しない' : '交換する') : `${n}枚を交換する`}</button>`);
        } else if (this.canAct()) {
            const picked = this.picked;
            let label;
            let buttons;
            if (!picked) {
                label = '出す札を選びます';
                buttons = '<button class="btn primary" data-act="play" disabled>出す</button>';
            } else {
                label = `${cardHtml(picked.card, { cls: 'tiny' })}<span>この札を出します</span>`;
                buttons = '<button class="btn primary" data-act="play">出す</button>';
            }
            html = row(label, buttons);
        } else if (this.idle() && view.phase !== 'end') {
            const seat = this.actorSeat(view);
            const text = view.phase === 'exchange' ? `${escapeHtml(this.nameOf(seat))}${seat === view.you ? 'の交換' : 'が交換を考えています'}` : `${escapeHtml(this.nameOf(seat))}${seat === view.you ? 'の番' : 'が考えています'}`;
            html = row(`<span class="muted">${text}</span>`);
        }
        $('#actions').innerHTML = html;
        this.markHint();
    }

    // ---- ダイアログ ----

    // 宣言の中身：種類ごとの勝ち負けと、勝った人が見せた札。pause が true なら、閉じるまで再生を止める「次へ」を出す
    showDeclaration(info, pause) {
        const you = this.view.you;
        const results = info.results;
        const gains = info.gains;
        $('#declare-list').innerHTML = results.map(r => {
            const winner = r.winner === null ? '' : `<small>${escapeHtml(this.nameOf(r.winner))}（${escapeHtml(r.text)}）</small>`;
            const cards = r.cards.map(c => cardHtml(c, { cls: 'tiny' })).join('');
            return `<li class="${r.winner === you ? 'mine' : ''}"><span class="r-name">${CATEGORY_NAMES[r.cat]}${winner}${r.winner === null ? `<small>${r.text}</small>` : ''}</span>
                <span class="r-plus">${r.winner === null ? '' : `+${r.points}`}</span>${cards ? `<div class="r-cards">${cards}</div>` : ''}</li>`;
        }).join('');
        $('#declare-total').textContent = `宣言の点：あなた +${gains[you]}・${this.view.players[1 - you].name} +${gains[1 - you]}`;
        $('#declare-next').textContent = pause ? 'トリックへ' : '閉じる';
        $('#declare-result').showModal();
    }

    showDealResult(event) {
        const you = this.view.you;
        $('#round-title').textContent = `第${event.round}ディールの結果`;
        $('#round-summary').innerHTML = `<div>トリックを7回以上取った人に<b>10点</b>（12回全部なら<b>40点</b>）。6回ずつなら、だれにも入りません。最後のトリックを取った${escapeHtml(this.nameOf(event.lastWinner))}に1点は、トリックの点に入っています</div>`;
        const order = [you, 1 - you];
        $('#round-list').innerHTML = order.map(seat => `<li class="${seat === you ? 'mine' : ''}">
            <span class="r-name">${escapeHtml(this.view.players[seat].name)}<small>宣言 +${event.declared[seat]}・トリックの点 +${event.play[seat]}・${event.tricks[seat]}トリック${event.majority[seat] ? ` ＋多数 +${event.majority[seat]}` : ''}</small></span>
            <span class="r-plus">+${event.total[seat]}</span>
            <b class="r-score">${event.scores[seat]}</b></li>`).join('');
        $('#round-goal').textContent = `${event.round >= this.view.deals ? '最後のディールでした' : `あと${this.view.deals - event.round}ディール`}（決めた回数のあと、点が高い人の勝ち。同点なら、もう1ディール）`;
        $('#next-round').textContent = event.round >= this.view.deals && event.scores[0] !== event.scores[1] ? '結果へ' : '次のディールへ';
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
        $('#result-title').textContent = winners.includes(you) ? 'あなたの勝ち' : `${this.view.players[winners[0]].name}の勝ち`;
        const order = [winners[0], 1 - winners[0]];
        $('#result-list').innerHTML = order.map(seat => `<li class="${seat === winners[0] ? 'winner' : ''} ${seat === you ? 'mine' : ''}">
            <span class="r-name">${escapeHtml(this.nameOf(seat))}</span>
            <b class="r-score">${scores[seat]}</b></li>`).join('');
        // ディールごとの点（古いビューにはないので、そのときは出さない）
        const deals = this.view.dealResults ?? [];
        $('#result-deals').innerHTML = deals.length === 0 ? '' : `<table class="deal-table"><tr><th>ディール</th><th>あなた</th><th>${escapeHtml(this.view.players[1 - you].name)}</th></tr>${deals.map(r => `<tr><td>${r.round}</td><td>+${r.total[you]}</td><td>+${r.total[1 - you]}</td></tr>`).join('')}</table>`;
        $('#result').showModal();
    }

    // 記録の窓：自分が捨てた札（本人だけ）・出し終えたトリック・できごと
    renderLog() {
        const view = this.view;
        if (!view) return;
        const history = this.display?.history ?? view.history ?? [];
        const discards = view.discards ?? [];
        const tricks = history.map(h => `<li>${h.cards.map(t => `${escapeHtml(this.nameOf(t.seat))} ${cardText(t.card)}`).join('、')} → ${escapeHtml(this.nameOf(h.winner))}</li>`).join('');
        $('#log-body').innerHTML = `${discards.length > 0 ? `<h3>捨てた札（自分だけに見えます）</h3><p>${discards.map(cardText).join(' ')}</p>` : ''}
            <h3>出し終えたトリック</h3>${tricks ? `<ol class="log-list">${tricks}</ol>` : '<p class="muted">まだありません</p>'}
            <h3>できごと</h3><ul class="log-list">${(view.logs ?? []).slice().reverse().map(text => `<li>${escapeHtml(text)}</li>`).join('')}</ul>`;
    }

    toast(message) {
        const el = $('#toast');
        el.textContent = message;
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 1800);
    }
}
