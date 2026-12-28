/**
 * 画面（タイトル・ゲーム・結果・履歴・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 届いたイベントを順に再生して見せる（各イベントには、その時点の全員に見せてよい状態と、自分の手札が付いている）
 * 自分の手札の並べ替えは、再生を待たずにすぐ描く（手札は、いつも最新のビューの並びに合わせて描く）
 * ほかの人の席は、自分の次の席から順に、上に左から並べる（一番右の人から、自分が引く）
 */

import { MIN_PLAYERS, MAX_PLAYERS, MODES, JOKER_CHOICES, normalizeMode, normalizeJokers, isJoker } from './game.js';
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

const GAME = 'old-maid';
const SETTINGS_KEY = 'old-maid.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3', 'CPU4'];
// 再生の間（ミリ秒）
const STEP_MS = { deal: 1000, discard: 900, draw: 620, pair: 380, arrange: 260, end: 500 };

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const clampCount = (value) => Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, Math.round(Number(value)) || 4));

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = JSON.parse(localStorage.getItem(key) ?? '{}');
        return { level: normalizeLevel(saved.level), count: clampCount(saved.count ?? 4), mode: normalizeMode(saved.mode), jokers: normalizeJokers(saved.jokers) };
    } catch {
        return { level: 'normal', count: 4, mode: 'baba', jokers: 1 };
    }
}

function saveSettings(settings) {
    try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch { /* 保存できない環境でも遊べるようにする */ }
}

// 重なった札の見える幅が 24px を割るときは、2段以上に分ける
const MIN_STEP = 24;
function splitFan(fan) {
    if (!fan.clientWidth) return;
    fan.querySelectorAll('.row-break').forEach(el => el.remove());
    fan.classList.remove('rows');
    const cards = [...fan.querySelectorAll('.card')];
    fan.style.setProperty('--n', Math.max(1, cards.length));
    if (!cards.length) return;
    const perRow = Math.max(1, Math.floor((fan.clientWidth - cards[0].offsetWidth - 2) / MIN_STEP) + 1);
    if (cards.length <= perRow) return;
    const size = Math.ceil(cards.length / Math.ceil(cards.length / perRow));
    fan.classList.add('rows');
    fan.style.setProperty('--n', size);
    for (let i = size; i < cards.length; i += size) cards[i].before(Object.assign(document.createElement('span'), { className: 'row-break' }));
}

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.display = null;    // 画面に描いている状態（再生の途中ではビューより遅れている）
        this.queue = [];        // まだ再生していないイベント
        this.timer = null;
        this.lastSeq = 0;
        this.pick = null;       // 引くために選んだ、相手の札の場所
        this.sel = null;        // 並べ替えるために選んだ、自分の札
        this.fresh = null;      // 引いたばかりの札（しばらく印を付ける）
        this.logLines = [];
        this.logSeen = 0;
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'ババ抜き',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 1100,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [
                { key: 'mode', label: 'ルール', options: Object.entries(MODES).map(([value, label]) => ({ value, label })) },
                { key: 'jokers', label: 'ババの枚数（ババ抜き）', options: JOKER_CHOICES.map(n => ({ value: String(n), label: `${n}枚` })) },
                { key: 'cpuLevel', label: 'CPU の強さ', options: Object.entries(LEVELS).map(([value, label]) => ({ value, label })) }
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
        $('#title-art').innerHTML = ['7S', 'QH', 'JK', '7D', 'QC'].map((card, i) => cardHtml(card, { cls: `fan-${i}` })).join('');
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
        this.pick = null;
        this.sel = null;
        this.fresh = null;
        this.queue = [];
        this.couldDraw = false;
        this.logLines = [];
        this.logSeen = 0;
        this.view = this.controller.getView();
        this.collectLogs();
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        const events = this.view.events;
        if (events[0]?.type === 'deal' && events.every(e => e.type !== 'draw')) {
            // 始まったばかりなら、配るところから見せる
            this.lastSeq = events.at(-1).seq;
            this.display = this.withState(events[0]);
            this.queue = events.filter(e => !(e.type === 'arrange' && e.seat === this.view.you));
            this.render();
            this.pump();
        } else {
            this.lastSeq = events.at(-1)?.seq ?? 0; // 始めた時点までの出来事は再生しない
            this.display = this.fromView(this.view);
            this.render();
            this.afterIdle();
        }
        if (!this.controller.isOnline) this.controller.scheduleCpu();
    }

    // オンライン対戦は、確かめてから部屋を出る（抜けた席は CPU が引き継ぐ）
    goHome() {
        if (this.controller?.isOnline) return this.online.confirmLeave();
        this.showTitle();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const cpus = CPU_NAMES.slice(0, this.settings.count - 1).map(name => ({ name, isCPU: true }));
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, ...cpus];
        this.startGame({ players, options: { mode: this.settings.mode, jokers: this.settings.jokers }, level: this.settings.level });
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
        this.queue = [];
        ['#result', '#log-dialog'].forEach(id => { if ($(id).open) $(id).close(); });
    }

    // ---- 固定の部品 ----

    bindStatic() {
        const choose = (id, key, parse = (v) => v) => $(id).addEventListener('click', (event) => {
            const button = event.target.closest('button[data-value]');
            if (!button) return;
            this.settings[key] = parse(button.dataset.value);
            saveSettings(this.settings);
            this.renderSetup();
        });
        choose('#level', 'level', normalizeLevel);
        choose('#count', 'count', clampCount);
        choose('#mode', 'mode', normalizeMode);
        choose('#jokers', 'jokers', normalizeJokers);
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
        $('#open-log').addEventListener('click', () => {
            $('#log').innerHTML = this.logLines.map(line => `<li>${escapeHtml(line)}</li>`).join('');
            $('#log-dialog').showModal();
            $('#log').scrollTop = $('#log').scrollHeight;
        });

        // ダイアログは外側のタップと「閉じる」で閉じる（結果は、外側では閉じない）
        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.querySelector('.close')?.addEventListener('click', () => dialog.close());
            if (dialog.id === 'result') {
                dialog.addEventListener('cancel', event => event.preventDefault());
                return;
            }
            dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
        });

        $('#hint').addEventListener('click', () => this.showHint());
        $('#target-hand').addEventListener('click', (event) => {
            const card = event.target.closest('.card[data-i]');
            if (card) this.pickTarget(Number(card.dataset.i));
        });
        window.addEventListener('resize', () => { splitFan($('#target-hand')); splitFan($('#hand')); });
        $('#hand').addEventListener('click', (event) => {
            const card = event.target.closest('.card[data-card]');
            if (card) this.tapOwn(card.dataset.card);
        });
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (!button || button.disabled) return;
            if (button.dataset.act === 'skip') this.skipRest();
            if (button.dataset.act === 'draw') this.drawPicked();
            if (button.dataset.act === 'shuffle') this.shuffleOwn();
            if (button.dataset.act === 'raise') this.raiseOwn();
        });

        // 長押しでメニューが出ないようにする
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    renderSetup() {
        const segment = (id, options, current) => {
            $(id).innerHTML = options.map(([value, label]) =>
                `<button data-value="${value}" ${id === '#level' ? `data-level="${value}"` : ''} role="radio" aria-checked="${String(value) === String(current)}" class="${String(value) === String(current) ? 'on' : ''}">${label}</button>`).join('');
        };
        const counts = Array.from({ length: MAX_PLAYERS - MIN_PLAYERS + 1 }, (_, i) => [MIN_PLAYERS + i, `${MIN_PLAYERS + i}人`]);
        segment('#count', counts, this.settings.count);
        segment('#mode', Object.entries(MODES), this.settings.mode);
        segment('#jokers', JOKER_CHOICES.map(n => [n, `${n}枚`]), this.settings.jokers);
        $('#jokers-row').hidden = this.settings.mode !== 'baba';
        segment('#level', Object.entries(LEVELS), this.settings.level);
    }

    // ---- 操作 ----

    idle() {
        return this.queue.length === 0 && this.timer === null && !this.stepping;
    }

    canDraw() {
        const view = this.view;
        return !!view && this.idle() && view.phase === 'play' && view.turn === view.you;
    }

    // 並べ替えは、再生の途中でもできる（最新のビューの手札に対して送る）
    canArrange() {
        const view = this.view;
        return !!view && view.you !== null && view.phase === 'play' && view.hand.length > 0;
    }

    pickTarget(index) {
        if (!this.canDraw()) return;
        // 選んだ札をもう一度押したら引く
        if (this.pick === index) return this.drawPicked();
        music.play('select');
        this.pick = index;
        this.renderStage();
        this.renderActions();
    }

    drawPicked() {
        if (!this.canDraw() || this.pick === null) return;
        const index = this.pick;
        this.pick = null;
        this.controller?.send({ type: 'draw', index });
    }

    // 端末内の対局：あがったあとは、残りの CPU の手を見せずに結果まで進む
    skipRest() {
        if (!this.controller || this.controller.isOnline) return;
        clearTimeout(this.timer);
        this.timer = null;
        this.queue = this.queue.filter(e => e.type === 'end');
        if (this.view.phase !== 'play') return this.pump();
        this.skipping = true;
        this.controller.fastForward();
        this.skipping = false;
    }

    // 自分の札：押して選び、別の札を押すと入れ替える。同じ札を押すと選ぶのをやめる
    tapOwn(card) {
        if (!this.canArrange() || !this.view.hand.includes(card)) return;
        if (this.sel === null || !this.view.hand.includes(this.sel)) {
            if (this.view.hand.length < 2 && this.view.players[this.view.you].raised === null) return;
            music.play('select');
            this.sel = card;
        } else if (this.sel === card) {
            music.play('cancel');
            this.sel = null;
        } else {
            const hand = [...this.view.hand];
            const a = hand.indexOf(this.sel);
            const b = hand.indexOf(card);
            [hand[a], hand[b]] = [hand[b], hand[a]];
            this.sel = null;
            if (this.sendArrange(hand, this.raisedCard())) music.play('place');
            return;
        }
        this.renderHand();
        this.renderActions();
    }

    raisedCard() {
        const raised = this.view.players[this.view.you].raised;
        return raised === null ? null : this.view.hand[raised];
    }

    // 選んだ札を上に飛び出させる（もう飛び出していれば戻す）
    raiseOwn() {
        if (!this.canArrange() || this.sel === null) return;
        const card = this.sel;
        this.sel = null;
        if (this.sendArrange([...this.view.hand], this.raisedCard() === card ? null : card)) music.play('place');
    }

    shuffleOwn() {
        if (!this.canArrange() || this.view.hand.length < 2) return;
        const hand = [...this.view.hand];
        // 画面の中のまぜ方なので、ゲームの乱数は使わない（まぜた結果の並びを、操作として記録する）
        for (let i = hand.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [hand[i], hand[j]] = [hand[j], hand[i]];
        }
        if (hand.every((c, i) => c === this.view.hand[i])) hand.push(hand.shift());
        const raised = this.raisedCard();
        this.sel = null;
        if (this.sendArrange(hand, raised)) {
            music.play('shuffle');
            this.shake($('#hand'));
        }
    }

    // 並べた結果の手札（hand）と、飛び出させる札を送る
    sendArrange(hand, raisedCard) {
        const order = hand.map(card => this.view.hand.indexOf(card));
        const raised = raisedCard === null ? null : hand.indexOf(raisedCard);
        return this.controller?.send({ type: 'arrange', order, raised: raised >= 0 ? raised : null }) ?? false;
    }

    // ---- 再生 ----

    onUpdate() {
        if (!this.controller) return;
        this.view = this.controller.getView();
        this.recordLocalResult(this.view); // 勝敗は、結果の窓を待たずに記録する（窓が出る前に戻っても残る）
        this.collectLogs();
        let fresh = this.view.events.filter(e => e.seq > this.lastSeq);
        // 「結果まで進む」のあとは、終わりより前の手を再生しない
        if (this.skipping) fresh = fresh.filter(e => e.type === 'end');
        this.lastSeq = this.view.events.at(-1)?.seq ?? this.lastSeq;
        // 自分の並べ替えは、再生を待たずにすぐ描く
        const mine = fresh.filter(e => e.type === 'arrange' && e.seat === this.view.you);
        this.queue.push(...fresh.filter(e => !mine.includes(e)));
        if (mine.length > 0 && this.display) {
            this.display.hand = this.likeView(this.display.hand);
            this.renderHand();
            this.renderActions();
        }
        if (this.timer === null) this.pump();
    }

    // ログは、届いた分を足していく（オンラインでは、前に届いた分は送られてこない）
    collectLogs() {
        const view = this.view;
        const added = Math.min(view.logCount - this.logSeen, view.logs.length);
        if (added > 0) this.logLines.push(...view.logs.slice(-added));
        this.logSeen = view.logCount;
    }

    // イベントを1つ再生し、間を置いて次へ。なくなったらビューにそろえる
    pump() {
        this.timer = null;
        if (!this.controller) return;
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
        const wait = delay;
        if (wait === 0) return this.pump();
        Motion.read(delay);
        this.timer = setTimeout(() => this.pump(), wait);
    }

    // 手札を、最新のビューの並びに合わせる（ビューにもうない札は、今の順のまま後ろへ）
    likeView(hand) {
        const order = this.view.hand;
        const at = (card) => (order.includes(card) ? order.indexOf(card) : order.length + hand.indexOf(card));
        return [...hand].sort((a, b) => at(a) - at(b));
    }

    fromView(view) {
        return structuredClone(view);
    }

    // イベントの状態に、自分の手札を足す
    withState(event) {
        return { ...structuredClone(event.state), you: this.view.you, hand: this.likeView(event.hand) };
    }

    // イベントを display に当てて描く。次までの間（ミリ秒）を返す
    step(event) {
        const you = this.view.you;
        this.playSound(event);
        switch (event.type) {
        case 'deal':
            this.display = this.withState(event);
            this.render();
            this.dealIn();
            return STEP_MS.deal;
        case 'discard': {
            // 配られてそろっていた札を、捨て札へ集める
            const mine = you === null ? [] : event.pairs[you].flat();
            const rects = mine.map(card => ({ card, rect: rectOf(this.handCard(card)) }));
            this.display = this.withState(event);
            this.render();
            const to = rectOf($('#pile .pile-cards'));
            rects.forEach(({ card, rect }, i) => fly(cardHtml(card), rect, to, { delay: i * 35 }));
            event.pairs.forEach((pairs, seat) => { if (seat !== you && pairs.length > 0) this.bump(this.seatEl(seat)); });
            return STEP_MS.discard;
        }
        case 'arrange':
            this.display = this.withState(event);
            this.render();
            if (event.moved) this.shake(event.seat === this.display.target ? $('#target-hand') : null, this.seatEl(event.seat));
            return event.moved ? STEP_MS.arrange : 0;
        case 'draw': return this.stepDraw(event);
        case 'end':
            this.display = this.withState(event);
            this.render();
            return STEP_MS.end;
        default:
            return 0;
        }
    }

    // 引く：引かれる札を持ち上げてから、引いた人へ飛ばす。そろったら、2枚を捨て札へ
    stepDraw(event) {
        const you = this.view.you;
        const { seat, from, card, pair } = event;
        const source = from === you ? this.handCard(card) : $(`#target-hand .card[data-i="${event.index}"]`) ?? this.seatEl(from);
        const fromRect = rectOf(source);
        const partnerRect = pair && seat === you ? rectOf(this.handCard(pair[0])) : null;
        const drawerRect = rectOf(this.seatEl(seat));
        this.pick = null;
        this.display = this.withState(event);
        this.fresh = seat === you && !pair ? card : this.fresh;
        this.render();
        const pile = rectOf($('#pile .pile-cards'));
        const face = card ? cardHtml(card) : backHtml();
        if (seat === you) {
            if (pair) {
                fly(face, fromRect, pile);
                fly(cardHtml(pair[0]), partnerRect, pile, { delay: 120 });
            } else {
                const target = this.handCard(card);
                fly(face, fromRect, rectOf(target), { hide: target, size: rectOf(target) });
                if (isJoker(card)) this.toast('ババを引きました');
            }
        } else {
            // 自分が引かれた札は、表のまま見送る。そろった2枚は、引いた人の席から捨て札へ
            fly(pair ? backHtml() : face, fromRect, drawerRect);
            if (pair) pair.forEach((c, i) => fly(cardHtml(c), drawerRect, pile, { delay: 300 + i * 80, size: { width: 46, height: 64 } }));
        }
        event.out.forEach(id => {
            this.bump(this.seatEl(id));
            if (id !== you) this.toast(`${this.display.players[id].name}があがり`);
        });
        return STEP_MS.draw + (pair ? STEP_MS.pair : 0);
    }

    // 出来事の音。自分が引いたら draw、そろえたら capture、ババなら pay。ほかの人の手は notify
    playSound(event) {
        const you = this.view.you;
        switch (event.type) {
        case 'deal': return music.play('shuffle');
        case 'draw':
            if (event.out.includes(you)) return music.play('gain');
            if (event.seat !== you) return music.play('notify');
            return music.play(event.pair ? 'capture' : isJoker(event.card) ? 'pay' : 'draw');
        case 'end':
            if (you === null) return music.play('notify');
            return music.play(event.losers.includes(you) ? 'lose' : 'win');
        }
    }

    // ---- ヒント ----

    showHint() {
        if (!this.canDraw() || this.controller?.isOnline) return;
        const command = suggest(this.controller.game, this.view.you);
        if (!command) return;
        music.play('select');
        this.hint = { at: this.controller.game.commands.length, index: command.index };
        this.pick = command.index;
        this.renderStage();
        this.renderActions();
    }

    // おすすめの札と「引く」に .recommended を付ける。引いたら消す（並べ替えでは消さない）
    markHint() {
        const can = this.canDraw();
        $('#hint').hidden = Boolean(this.controller?.isOnline); // ヒントはローカル対戦だけ
        $('#hint').disabled = !can;
        document.querySelectorAll('.recommended').forEach(el => el.classList.remove('recommended'));
        const hint = this.hint;
        if (!hint || this.controller?.isOnline || !can) {
            if (!can) this.hint = null;
            return;
        }
        $(`#target-hand .card[data-i="${hint.index}"]`)?.classList.add('recommended');
        if (this.pick === hint.index) $('#actions [data-act="draw"]')?.classList.add('recommended');
    }

    // ---- 動き ----

    handCard(card) {
        return card ? $(`#hand .card[data-card="${card}"]`) : null;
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

    bump(el) {
        if (!el || reducedMotion()) return;
        el.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.07)', offset: 0.4 }, { transform: 'scale(1)' }], { duration: Motion.ms(320), delay: Motion.ms(200) });
    }

    // まぜたことを、札の列を揺らして見せる
    shake(fan, seat = null) {
        if (reducedMotion()) return;
        if (fan) {
            fan.classList.remove('shake');
            void fan.offsetWidth;
            fan.classList.add('shake');
            setTimeout(() => fan.classList.remove('shake'), 320);
        }
        seat?.animate([{ transform: 'rotate(0)' }, { transform: 'rotate(-2deg)' }, { transform: 'rotate(2deg)' }, { transform: 'rotate(0)' }], { duration: Motion.ms(260) });
    }

    // 再生が終わったあと：選んでいた札を、今できることに合わせる。終わっていれば結果を出す
    afterIdle() {
        const view = this.view;
        if (!this.canDraw() || this.pick >= (view.players[view.target]?.count ?? 0)) this.pick = null;
        // 引ける札が1枚だけなら、選んだ状態にしておく
        if (this.canDraw() && view.players[view.target].count === 1) this.pick = 0;
        this.renderStage();
        this.renderActions();
        // 自分が引く番になったら知らせる
        const can = this.canDraw();
        if (can && !this.couldDraw) music.play('turn', { delay: 0.15 });
        this.couldDraw = can;
        if (view.phase === 'end' && !$('#result').open) this.showResult();
    }

    // ---- 描く ----

    render() {
        if (!this.display) return;
        $('#mode-info').textContent = this.display.jokers === 2 ? 'ババ2枚' : MODES[this.display.mode];
        this.renderSeats();
        this.renderStage();
        this.renderMe();
        this.renderHand();
        this.renderActions();
    }

    // 席の残りの枚数と、順位・役目（引く・引かれる）
    infoHtml(p) {
        const d = this.display;
        const role = p.place !== null ? `<span class="place">${p.place}位</span>`
            : d.phase === 'end' && d.losers.includes(p.id) ? `<span class="place">${d.mode === 'jiji' ? 'ジジ' : 'ババ'}</span>`
                : d.target === p.id ? '<span class="role">引かれる</span>' : '';
        return `<span class="mini-back" aria-hidden="true"></span><span class="count"><b>${p.count}</b>枚</span>${role}`;
    }

    renderSeats() {
        const d = this.display;
        const you = this.view.you ?? 0;
        const count = d.players.length;
        const others = Array.from({ length: count - (this.view.you === null ? 0 : 1) }, (_, i) => d.players[(you + i + (this.view.you === null ? 0 : 1)) % count]);
        $('#seats').innerHTML = others.map(p => {
            const active = d.phase === 'play' && d.turn === p.id;
            const cls = [active ? 'active' : '', d.target === p.id ? 'target' : '', p.place !== null ? 'out' : ''].join(' ');
            return `<div class="seat ${cls}" data-seat="${p.id}">
                <div class="s-head"><span class="s-name">${escapeHtml(p.name)}</span>${active ? '<span class="thinking" aria-label="考えています"><i></i><i></i><i></i></span>' : ''}</div>
                <div class="s-info">${this.infoHtml(p)}</div>
            </div>`;
        }).join('');
    }

    // 場：だれがだれから引くか、引く相手の札（裏）、捨て札
    renderStage() {
        const d = this.display;
        if (!d) return;
        const you = this.view.you;
        const name = (seat) => (seat === you ? '<b class="you">あなた</b>' : `<b>${escapeHtml(d.players[seat].name)}</b>`);
        const fan = $('#target-hand');
        const mode = d.mode === 'jiji' ? 'ジジ' : 'ババ';
        if (d.phase === 'end') {
            $('#stage-title').innerHTML = d.loser === null ? '終わり' : `${d.losers.map(name).join('と')}に${mode}が残りました`;
            fan.className = 'fan target-hand';
            fan.innerHTML = '';
        } else if (d.turn === null) {
            $('#stage-title').innerHTML = '札を配っています';
            fan.className = 'fan target-hand';
            fan.innerHTML = '';
        } else {
            const playable = this.canDraw() && d.turn === you;
            $('#stage-title').innerHTML = d.turn === you ? `${name(d.target)}から1枚引く` : `${name(d.turn)}が${name(d.target)}から引く`;
            if (d.target === you) {
                fan.className = 'fan target-hand';
                fan.innerHTML = '<p class="target-note">あなたの札が引かれます<br>下の手札は、並べ替えられます</p>';
            } else {
                const target = d.players[d.target];
                fan.className = `fan target-hand ${playable ? 'playable' : ''}`;
                fan.style.setProperty('--n', target.count);
                fan.innerHTML = Array.from({ length: target.count }, (_, i) => {
                    const cls = [i === target.raised ? 'raised' : '', playable && i === this.pick ? 'picked' : ''].join(' ');
                    return backHtml({ cls, attrs: `data-i="${i}" ${playable ? `role="button" aria-label="${i + 1}枚目"` : 'aria-hidden="true"'}` });
                }).join('');
            }
        }
        splitFan(fan);
        const pair = d.lastPair;
        $('#pile').innerHTML = `<span class="pile-cards">${pair ? pair.map(c => cardHtml(c)).join('') : ''}</span>
            <span class="pile-label">捨て札 <b>${d.pairCount}</b>組</span>`;
        this.markHint();
    }

    renderMe() {
        const d = this.display;
        const you = this.view.you;
        if (you === null) {
            $('#me').className = 'me';
            $('#me').innerHTML = '<span class="me-name">観戦しています</span>';
            return;
        }
        const me = d.players[you];
        const cls = [d.phase === 'play' && d.turn === you ? 'active' : '', d.target === you ? 'target' : ''].join(' ');
        $('#me').className = `me ${cls}`;
        $('#me').innerHTML = `<span class="me-name">${escapeHtml(me.name)}</span><span class="s-info">${this.infoHtml(me)}</span>`;
    }

    renderHand() {
        const d = this.display;
        if (!d) return;
        const hand = d.hand;
        const raised = this.view.you !== null && this.view.phase === 'play' ? this.raisedCard() : null;
        if (this.sel !== null && !hand.includes(this.sel)) this.sel = null;
        const fan = $('#hand');
        const scrolled = fan.scrollTop; // 描き直しても、送った位置を保つ
        fan.style.setProperty('--n', hand.length);
        fan.innerHTML = hand.map(card => {
            const cls = [card === raised ? 'raised' : '', card === this.sel ? 'picked' : '', card === this.fresh ? 'fresh' : ''].join(' ');
            return cardHtml(card, { cls, attrs: 'role="button"' });
        }).join('');
        splitFan(fan);
        fan.scrollTop = scrolled;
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
        const you = view.you;
        let html = '';
        if (view.phase === 'play' && you !== null && view.hand.length > 0) {
            const up = this.sel !== null && this.raisedCard() === this.sel;
            html = `<button class="btn secondary small" data-act="shuffle" ${view.hand.length > 1 ? '' : 'disabled'}>まぜる</button>
                <button class="btn secondary small" data-act="raise" ${this.sel !== null ? '' : 'disabled'}>${up ? '下げる' : '上げる'}</button>
                <span class="act-gap"></span>`;
            html += this.canDraw()
                ? `<button class="btn primary" data-act="draw" ${this.pick !== null ? '' : 'disabled'}>引く</button>`
                : `<span class="act-label muted">${d.turn === null ? '' : d.turn === you ? 'あなたの番' : `${escapeHtml(d.players[d.turn].name)}の番`}</span>`;
        } else if (view.phase === 'play' && you !== null) {
            const place = view.players[you].place;
            html = this.controller?.isOnline
                ? `<span class="act-label muted">${place}位であがりました。残りを見ています</span>`
                : `<span class="act-label muted">${place}位であがりました</span><button class="btn primary" data-act="skip">結果まで進む</button>`;
        }
        // 同じ中身は作り直さない（押している途中のボタンが入れ替わらないように）
        if (this.actionsHtml !== html) {
            this.actionsHtml = html;
            $('#actions').innerHTML = html;
        }
        this.markHint();
    }

    // ---- ダイアログ ----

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

    showResult() {
        const view = this.view;
        this.recordLocalResult(view);
        if ($('#result').open || this.resultClosed) return;
        const you = view.you;
        const players = view.players;
        const jiji = view.mode === 'jiji';
        const word = jiji ? 'ジジ' : 'ババ';
        const place = you === null ? null : players[you].place;
        $('#result-title').textContent = you === null ? '結果' : view.losers.includes(you) ? `${word}が残りました` : `${place}位であがり`;
        const last = view.loser === null ? null : view.events.findLast(e => e.type === 'end')?.last ?? null;
        $('#result-note').innerHTML = jiji && view.hidden ? `伏せていた札は ${cardHtml(view.hidden, { cls: 'tiny' })} でした` : '';
        const order = [...view.finished, ...view.losers];
        $('#result-list').innerHTML = order.map((seat, i) => {
            const loser = view.losers.includes(seat);
            return `<li class="${loser ? 'loser' : ''} ${seat === you ? 'mine' : ''}">
                <span class="r-place">${loser ? word : `${i + 1}位`}</span>
                <span class="r-name">${escapeHtml(players[seat].name)}</span>
                ${loser && last ? `<span class="r-card">${cardHtml(last, { cls: 'tiny' })}</span>` : ''}</li>`;
        }).join('');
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
