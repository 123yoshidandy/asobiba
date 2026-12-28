/**
 * 画面（タイトル・ゲーム・結果・履歴・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 届いたイベントを順に再生して見せる（各イベントには、その時点の全員に見せてよい状態と、自分の手札が付いている）
 * ほかの人の席は、自分の次の席から順に、上に左から並べる。自分の手札は下、上の札・下の札は手札の上に並べる
 */

import { MIN_PLAYERS, MAX_PLAYERS, rankOf, cardsText, runLength } from './game.js';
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

const GAME = 'palace';
const SETTINGS_KEY = 'palace.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3'];
// 再生の間（ミリ秒）
const STEP_MS = { deal: 900, swap: 380, ready: 260, start: 800, play: 600, refill: 460, burn: 950, blind: 1000, take: 760, end: 300 };
const AUTO_MS = 1500;  // 出せる札がなく、取るだけのとき、自動で取るまでの間

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const clampCount = (value) => Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, Math.round(Number(value)) || 4));

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = JSON.parse(localStorage.getItem(key) ?? '{}');
        return { level: normalizeLevel(saved.level), count: clampCount(saved.count ?? 4) };
    } catch {
        return { level: 'normal', count: 4 };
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
        this.autoTimer = null;
        this.lastSeq = 0;
        this.sel = [];          // 出すために選んだ札（同じ数字）
        this.swapSel = { hand: null, up: null };   // 入れ替えるために選んだ札
        this.fresh = [];        // 補った札・取った札（しばらく印を付ける）
        this.hint = null;
        this.logLines = [];
        this.logSeen = 0;
        this.couldAct = false;
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'パレス',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 1100,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [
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
        $('#title-art').innerHTML = ['2S', 'TH', 'AC', 'KD', 'QC'].map((card, i) => cardHtml(card, { cls: `fan-${i}` })).join('');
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
        this.sel = [];
        this.swapSel = { hand: null, up: null };
        this.fresh = [];
        this.queue = [];
        this.couldAct = false;
        this.logLines = [];
        this.logSeen = 0;
        this.view = this.controller.getView();
        this.collectLogs();
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        const events = this.view.events;
        if (events[0]?.type === 'deal' && events.every(e => e.type === 'deal' || e.type === 'swap' || e.type === 'ready')) {
            // 始まったばかりなら、配るところから見せる
            this.lastSeq = events.at(-1).seq;
            this.display = this.withState(events[0]);
            this.queue = [...events];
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
        this.startGame({ players, options: {}, level: this.settings.level });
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
        clearTimeout(this.autoTimer);
        this.timer = null;
        this.autoTimer = null;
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
        $('#discard').addEventListener('click', () => this.tapPile());
        window.addEventListener('resize', () => splitFan($('#hand')));
        $('#hand').addEventListener('click', (event) => {
            const card = event.target.closest('.card[data-card]');
            if (card) this.tapCard(card.dataset.card, 'hand');
        });
        $('#me').addEventListener('click', (event) => {
            const card = event.target.closest('.card[data-card]');
            if (card) return this.tapCard(card.dataset.card, 'up');
            const down = event.target.closest('.card[data-index]');
            if (down) this.tapBlind(Number(down.dataset.index));
            return undefined;
        });
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (!button || button.disabled) return;
            if (button.dataset.act === 'play') this.playSelected();
            if (button.dataset.act === 'all') this.selectAll();
            if (button.dataset.act === 'take') this.take();
            if (button.dataset.act === 'ready') this.ready();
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
        segment('#level', Object.entries(LEVELS), this.settings.level);
    }

    // ---- 操作 ----

    idle() {
        return this.queue.length === 0 && this.timer === null && !this.stepping;
    }

    // 今、自分が札を出せる番か（再生が終わっていて、自分の番）
    canAct() {
        const view = this.view;
        return !!view && this.idle() && view.phase === 'play' && view.you !== null && view.turn === view.you;
    }

    // 入れ替えの最中で、自分がまだ終えていないか
    canSwap() {
        const view = this.view;
        return !!view && this.idle() && view.phase === 'swap' && view.you !== null && !view.ready[view.you];
    }

    legal() {
        return this.canAct() ? this.view.playable : [];
    }

    // 自分が今出す札の置き場の札（手札か上の札）
    source() {
        const view = this.view;
        if (!view || view.you === null) return [];
        return view.stage === 'hand' ? view.hand : view.stage === 'up' ? view.players[view.you].up : [];
    }

    // 札を押す：入れ替えのときは入れ替える札を選ぶ。出すときは、出せる札を選ぶ。選んだ1枚だけの札をもう一度押したら出す
    tapCard(card, zone) {
        if (this.canSwap()) return this.tapSwap(card, zone);
        if (!this.canAct()) return undefined;
        if (zone !== this.view.stage) {
            if (this.view.stage === 'hand') this.toast('手札を先に使います');
            return undefined;
        }
        const legal = this.legal();
        if (!legal.includes(card)) {
            music.play('error');
            const rank = rankOf(this.view.top) === 'T' ? '10' : rankOf(this.view.top);
            this.toast(`${rank}以上か、2・10を出せます`);
            return undefined;
        }
        const copies = legal.filter(c => rankOf(c) === rankOf(card)).length;
        if (this.sel.includes(card)) {
            if (this.sel.length === 1 && copies === 1) return this.playSelected();
            this.sel = this.sel.filter(c => c !== card);
        } else if (this.sel.length > 0 && rankOf(this.sel[0]) === rankOf(card)) {
            this.sel = [...this.sel, card];
        } else {
            this.sel = [card];
        }
        music.play('select');
        this.refreshCards();
        return undefined;
    }

    // 入れ替え：手札と上の札を1枚ずつ選ぶと、入れ替わる
    tapSwap(card, zone) {
        const key = zone === 'hand' ? 'hand' : 'up';
        this.swapSel[key] = this.swapSel[key] === card ? null : card;
        music.play('select');
        const { hand, up } = this.swapSel;
        if (hand && up) {
            this.swapSel = { hand: null, up: null };
            this.hint = null;
            this.controller?.send({ type: 'swap', hand, up });
            return;
        }
        this.refreshCards();
    }

    refreshCards() {
        this.renderHand();
        this.renderMe();
        this.renderActions();
    }

    selectAll() {
        if (!this.canAct() || this.sel.length === 0) return;
        const rank = rankOf(this.sel[0]);
        this.sel = this.legal().filter(card => rankOf(card) === rank);
        music.play('select');
        this.refreshCards();
    }

    playSelected() {
        if (!this.canAct() || this.sel.length === 0) return;
        const legal = this.legal();
        if (!this.sel.every(card => legal.includes(card))) return;
        const cards = this.sel;
        this.sel = [];
        this.hint = null;
        this.controller?.send({ type: 'play', cards });
    }

    // 下の札を、見ずに1枚めくる
    tapBlind(index) {
        if (!this.canAct() || this.view.stage !== 'down') return;
        this.hint = null;
        this.controller?.send({ type: 'blind', index });
    }

    // 出せる札がないとき、場の札を取る
    canTake() {
        return this.canAct() && this.view.stage !== 'down' && this.view.playable.length === 0;
    }

    take() {
        if (!this.canTake()) return;
        clearTimeout(this.autoTimer);
        this.autoTimer = null;
        this.hint = null;
        this.controller?.send({ type: 'take' });
    }

    tapPile() {
        if (this.canTake()) return this.take();
        return undefined;
    }

    ready() {
        if (!this.canSwap()) return;
        this.swapSel = { hand: null, up: null };
        this.hint = null;
        this.controller?.send({ type: 'ready' });
    }

    // ---- 再生 ----

    onUpdate() {
        if (!this.controller) return;
        this.view = this.controller.getView();
        this.recordLocalResult(this.view); // 勝敗は、結果の窓を待たずに記録する（窓が出る前に戻っても残る）
        this.collectLogs();
        const fresh = this.view.events.filter(e => e.seq > this.lastSeq);
        this.lastSeq = this.view.events.at(-1)?.seq ?? this.lastSeq;
        this.queue.push(...fresh);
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
        this.pumpAfter(delay);
    }

    // delay ミリ秒の間を置いて、次のイベントへ
    pumpAfter(delay) {
        const wait = delay;
        if (wait === 0) return this.pump();
        Motion.read(delay);
        clearTimeout(this.timer);
        this.timer = setTimeout(() => this.pump(), wait);
        return undefined;
    }

    fromView(view) {
        return structuredClone(view);
    }

    // イベントの状態に、自分の手札を足す
    withState(event) {
        return { ...structuredClone(event.state), you: this.view.you, hand: [...event.hand], stage: this.stageOf(event) };
    }

    // イベントの時点で、自分が出す札の置き場
    stageOf(event) {
        const you = this.view.you;
        if (you === null) return null;
        if (event.hand.length > 0) return 'hand';
        return event.state.players[you].up.length > 0 ? 'up' : 'down';
    }

    // イベントを display に当てて描く。次までの間（ミリ秒）を返す
    step(event) {
        this.playSound(event);
        const you = this.view.you;
        switch (event.type) {
        case 'deal':
            this.display = this.withState(event);
            this.sel = [];
            this.render();
            this.dealIn();
            return STEP_MS.deal;
        case 'swap':
            this.display = this.withState(event);
            this.render();
            if (event.seat !== you) this.bump(this.seatEl(event.seat));
            return STEP_MS.swap;
        case 'ready':
            this.display = this.withState(event);
            this.render();
            return STEP_MS.ready;
        case 'start':
            this.display = this.withState(event);
            this.render();
            return STEP_MS.start;
        case 'play': return this.stepPlay(event);
        case 'refill': return this.stepRefill(event);
        case 'burn': return this.stepBurn(event);
        case 'blind': return this.stepBlind(event);
        case 'take': return this.stepTake(event);
        case 'end':
            this.display = this.withState(event);
            this.render();
            if (event.stalled) this.toast('なかなか終わらないので、ここで終わります');
            return STEP_MS.end;
        default:
            return 0;
        }
    }

    // 出す：札を、手札・上の札（かほかの人の席）から場へ飛ばす
    stepPlay(event) {
        const you = this.view.you;
        const { seat, cards } = event;
        this.lastPlay = cardsText(cards);
        const froms = cards.map(card => rectOf(seat === you ? this.cardEl(card) : this.seatEl(seat)));
        this.display = this.withState(event);
        if (seat === you) this.sel = [];
        this.render();
        const top = $('#discard .card');
        const to = rectOf(top);
        cards.forEach((card, i) => fly(cardHtml(card), froms[i], to, { delay: i * 70, hide: i === cards.length - 1 ? top : null, size: to }));
        if (seat !== you) this.toast(`${this.display.players[seat].name}が${cardsText(cards)}を出しました`);
        return STEP_MS.play + (cards.length - 1) * 70;
    }

    // 補う：山札から、補った人へ。自分の札は表のまま
    stepRefill(event) {
        const you = this.view.you;
        const { seat, cards } = event;
        const from = rectOf($('#draw-pile .card') ?? $('#draw-pile'));
        this.display = this.withState(event);
        if (seat === you && cards) this.fresh = [...cards];
        this.render();
        for (let i = 0; i < event.count; i++) {
            if (seat === you && cards) {
                const target = this.cardEl(cards[i]);
                fly(cardHtml(cards[i]), from, rectOf(target), { delay: i * 90, hide: target, size: rectOf(target) });
            } else {
                fly(backHtml(), from, rectOf(this.seatEl(seat)), { delay: i * 90, size: from });
            }
        }
        return STEP_MS.refill + (event.count - 1) * 90;
    }

    // 焼却：場の札が消える
    stepBurn(event) {
        const pile = $('#discard');
        const before = rectOf(pile);
        this.display = this.withState(event);
        this.render();
        if (before && !reducedMotion()) {
            pile.animate([{ opacity: 0, transform: 'scale(1.25)' }, { opacity: 1, transform: 'scale(1)' }], { duration: Motion.ms(420) });
        }
        const who = event.seat === this.view.you ? 'あなた' : this.display.players[event.seat].name;
        const what = this.lastPlay ? `${who}が${this.lastPlay}を出して、` : '';
        this.toast(`${what}${event.reason === 'ten' ? '' : '4枚そろって'}焼却！${who}がもう一度出します`);
        return STEP_MS.burn;
    }

    // 下の札：めくった札を場へ
    stepBlind(event) {
        const you = this.view.you;
        const { seat, card, index } = event;
        this.lastPlay = cardsText([card]);
        const fromEl = seat === you ? $(`#me .card[data-index="${index}"]`) : this.seatEl(seat);
        const from = rectOf(fromEl);
        this.display = this.withState(event);
        this.render();
        const top = $('#discard .card');
        const to = rectOf(top);
        fly(cardHtml(card), from, to, { hide: top, size: to });
        this.toast(`${seat === you ? 'あなた' : this.display.players[seat].name}が下の札をめくった：${event.ok ? '出せた' : '出せない'}`);
        return STEP_MS.blind;
    }

    // 取る：場の札が、取った人の手札へ
    stepTake(event) {
        const you = this.view.you;
        const { seat, cards } = event;
        const from = rectOf($('#discard .card'));
        this.display = this.withState(event);
        if (seat === you) this.fresh = [...cards];
        this.render();
        const to = seat === you ? rectOf($('#hand')) : rectOf(this.seatEl(seat));
        cards.slice(-4).forEach((card, i) => fly(cardHtml(card), from, to, { delay: i * 80, size: from }));
        this.toast(`${seat === you ? 'あなた' : this.display.players[seat].name}が場の札${cards.length}枚を取りました`);
        return STEP_MS.take + 240;
    }

    // 出来事の音。自分の操作は place・draw、ほかの人の手は notify
    playSound(event) {
        const you = this.view.you;
        switch (event.type) {
        case 'deal': return music.play('shuffle');
        case 'swap': return event.seat === you ? undefined : music.play('select');
        case 'play': return music.play(event.seat === you ? 'place' : 'notify');
        case 'refill': return event.seat === you ? music.play('draw') : undefined;
        case 'burn': return music.play(event.seat === you ? 'gain' : 'notify');
        case 'blind': return music.play(event.ok ? 'place' : 'error');
        case 'take': return music.play(event.seat === you ? 'pay' : 'capture');
        case 'end':
            if (you === null) return music.play('notify');
            if (event.winners.length === this.view.players.length) return music.play('notify');
            return music.play(event.winners.includes(you) ? 'win' : 'lose');
        default: return undefined;
        }
    }

    // ---- ヒント ----

    showHint() {
        if ((!this.canAct() && !this.canSwap()) || this.controller?.isOnline) return;
        const command = suggest(this.controller.game, this.view.you);
        if (!command) return;
        music.play('select');
        this.hint = { at: this.view.logCount, command };
        if (command.type === 'play') this.sel = [...command.cards];
        this.swapSel = { hand: null, up: null };
        this.refreshCards();
        this.markHint();
    }

    // おすすめの札・ボタンに .recommended を付ける。操作したら消える
    markHint() {
        const can = this.canAct() || this.canSwap();
        $('#hint').hidden = Boolean(this.controller?.isOnline); // ヒントはローカル対戦だけ
        $('#hint').disabled = !can;
        document.querySelectorAll('.recommended').forEach(el => el.classList.remove('recommended'));
        const hint = this.hint;
        if (!hint || this.controller?.isOnline || !can || hint.at !== this.view.logCount) {
            if (!can || (hint && hint.at !== this.view.logCount)) this.hint = null;
            return;
        }
        const { command } = hint;
        if (command.type === 'play') {
            command.cards.forEach(card => this.cardEl(card)?.classList.add('recommended'));
            $('#actions [data-act="play"]')?.classList.add('recommended');
        }
        if (command.type === 'swap') {
            this.cardEl(command.hand)?.classList.add('recommended');
            this.cardEl(command.up)?.classList.add('recommended');
        }
        if (command.type === 'blind') $(`#me .card[data-index="${command.index}"]`)?.classList.add('recommended');
        if (command.type === 'take') $('#actions [data-act="take"]')?.classList.add('recommended');
        if (command.type === 'ready') $('#actions [data-act="ready"]')?.classList.add('recommended');
    }

    // ---- 動き ----

    // 札の要素（手札か、自分の上の札）
    cardEl(card) {
        return card ? $(`#hand .card[data-card="${card}"], #me .card[data-card="${card}"]`) : null;
    }

    // 席の要素（自分は自分の欄）
    seatEl(seat) {
        return seat === this.view.you ? $('#me') : $(`.seat[data-seat="${seat}"]`);
    }

    // 配った手札を、左から順に置く
    dealIn() {
        if (reducedMotion()) return;
        document.querySelectorAll('#hand .card, #me .card').forEach((el, i) => {
            el.animate([{ transform: 'translateY(-30px)', opacity: 0 }, { transform: 'none', opacity: 1 }],
                { duration: Motion.ms(260), delay: Motion.ms(i * 40), easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' });
        });
    }

    bump(el) {
        if (!el || reducedMotion()) return;
        el.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.06)', offset: 0.4 }, { transform: 'scale(1)' }], { duration: Motion.ms(320) });
    }

    // 再生が終わったあと：選んでいた札を、今できることに合わせる。終わっていれば結果を出す
    afterIdle() {
        const view = this.view;
        const legal = this.legal();
        this.sel = this.sel.filter(card => legal.includes(card));
        if (!this.canSwap()) this.swapSel = { hand: null, up: null };
        this.renderHand();
        this.renderTable();
        this.renderMe();
        this.renderActions();
        const can = this.canAct();
        if (can && !this.couldAct) music.play('turn', { delay: 0.15 });
        this.couldAct = can;
        clearTimeout(this.autoTimer);
        this.autoTimer = null;
        // 出せる札がなく、場の札を取るだけなら、自動で取る（出せる札が1枚だけでも、自分で選ぶまでは出さない）
        if (this.canTake()) {
            const key = view.logCount;
            this.autoTimer = setTimeout(() => {
                this.autoTimer = null;
                if (!this.controller || this.view.logCount !== key || !this.canAct()) return;
                this.take();
            }, AUTO_MS);
        }
        if (view.phase === 'end' && this.idle() && !$('#result').open) this.showResult();
    }

    // ---- 描く ----

    render() {
        if (!this.display) return;
        const d = this.display;
        $('#mode-info').textContent = d.phase === 'swap' ? '入れ替え' : `山札 ${d.drawCount}`;
        this.renderSeats();
        this.renderTable();
        this.renderMe();
        this.renderHand();
        this.renderActions();
    }

    // 上の札と下の札：1列ごとに、下の札（伏せ）の上に上の札を重ねる。me のときは、押せるようにする
    tableauHtml(p, { mine = false } = {}) {
        const d = this.display;
        const view = this.view;
        const cols = Math.max(p.up.length, p.downCount);
        const legal = mine && this.idle() ? this.legal() : [];
        const upActive = mine && this.idle() && (this.canAct() && view.stage === 'up');
        const swapping = mine && this.canSwap();
        const blind = mine && this.canAct() && view.stage === 'down';
        let html = '';
        for (let i = 0; i < cols; i++) {
            let col = '';
            if (i < p.downCount) {
                const attrs = mine ? `data-index="${i}" ${blind ? 'role="button" aria-label="下の札"' : ''}` : '';
                col += backHtml({ cls: `down ${blind ? 'pickable' : ''}`, attrs });
            }
            if (i < p.up.length) {
                const card = p.up[i];
                const ok = legal.includes(card);
                const cls = [
                    'up',
                    mine && ok ? 'playable' : '',
                    upActive && !ok ? 'dim' : '',
                    mine && this.sel.includes(card) ? 'picked' : '',
                    swapping && this.swapSel.up === card ? 'picked' : '',
                    swapping ? 'swappable' : ''
                ].join(' ');
                col += cardHtml(card, { cls, attrs: mine && (upActive || swapping) ? 'role="button"' : '' });
            }
            html += `<div class="col">${col}</div>`;
        }
        return `<div class="tableau ${mine ? 'mine' : ''}" data-phase="${d.phase}">${html}</div>`;
    }

    // 席の枚数の表示（手札・下の札）
    infoHtml(p) {
        return `<span class="mini-back" aria-hidden="true"></span><span class="count">手札<b>${p.count}</b></span><span class="count down-count">下<b>${p.downCount}</b></span>`;
    }

    renderSeats() {
        const d = this.display;
        const you = this.view.you;
        const count = d.players.length;
        const first = you === null ? 0 : you + 1;
        const others = Array.from({ length: you === null ? count : count - 1 }, (_, i) => d.players[(first + i) % count]);
        $('#seats').innerHTML = others.map(p => {
            const active = d.phase === 'play' && d.turn === p.id;
            const waiting = d.phase === 'swap' && !d.ready[p.id];
            const status = d.phase === 'swap' && d.ready[p.id] ? '<span class="s-ready">OK</span>' : '';
            return `<div class="seat ${active ? 'active' : ''}" data-seat="${p.id}">
                <div class="s-head"><span class="s-name">${escapeHtml(p.name)}</span>${active || waiting ? '<span class="thinking" aria-label="考えています"><i></i><i></i><i></i></span>' : ''}${status}</div>
                <div class="s-info">${this.infoHtml(p)}</div>
                ${this.tableauHtml(p)}
            </div>`;
        }).join('');
    }

    // 場：山札と、場の札。今何をするかの案内
    renderTable() {
        const d = this.display;
        if (!d) return;
        const view = this.view;
        const settled = this.idle();
        const draw = $('#draw-pile');
        draw.innerHTML = `${d.drawCount > 0 ? backHtml() : '<span class="pile-empty"></span>'}<span class="pile-count">山札 <b>${d.drawCount}</b></span>`;
        const pile = $('#discard');
        const status = d.phase !== 'swap' && d.pileCount > 0 && rankOf(d.top) === '2' ? 'リセット' : '';
        // 同じ数字が続いている枚数（4枚で焼却）
        const run = d.run ?? runLength(d.pile ?? []);
        const same = run >= 2 ? `${rankOf(d.top) === 'T' ? '10' : rankOf(d.top)}が${run}枚` : '';
        const note = [status, same].filter(Boolean).join('・');
        pile.innerHTML = `${d.top ? cardHtml(d.top, { cls: `top-card ${d.pileCount > 3 ? 'deep' : ''}` }) : '<span class="pile-empty"></span>'}
            <span class="pile-count">場 <b>${d.pileCount}</b>${d.goneCount > 0 ? `<small>焼却 ${d.goneCount}</small>` : ''}</span>
            ${note ? `<span class="pile-status">${note}</span>` : ''}`;
        pile.classList.toggle('can', settled && this.canTake());
        const you = view.you;
        const name = (seat) => (seat === you ? '<b class="you">あなた</b>' : `<b>${escapeHtml(d.players[seat].name)}</b>`);
        let text = '';
        if (d.phase === 'end') text = '終わり';
        else if (d.phase === 'swap') {
            if (you === null) text = '入れ替えています';
            else if (d.ready[you]) text = 'ほかの人を待っています';
            else text = '手札と上の札を入れ替えられます';
        } else if (d.turn === null) text = '札を配っています';
        else if (settled && this.canAct()) {
            if (view.stage === 'down') text = '下の札を、見ずに1枚えらびます';
            else if (view.playable.length === 0) text = '出せる札がありません。場の札を取ります';
            else if (d.pileCount === 0 || (d.top && rankOf(d.top) === '2')) text = '何でも出せます';
            else text = '同じか大きい数字の札を出します';
        } else text = `${name(d.turn)}の番`;
        $('#stage-title').innerHTML = text;
        this.markHint();
    }

    // 自分の席：名前・枚数と、上の札・下の札
    renderMe() {
        const d = this.display;
        if (!d) return;
        const you = this.view.you;
        if (you === null) {
            $('#me').className = 'me';
            $('#me').innerHTML = '<span class="me-name">観戦しています</span>';
            return;
        }
        const me = d.players[you];
        const active = (d.phase === 'play' && d.turn === you) || (d.phase === 'swap' && !d.ready[you]);
        $('#me').className = `me ${active ? 'active' : ''}`;
        $('#me').innerHTML = `<div class="me-info"><span class="me-name">${escapeHtml(me.name)}</span><span class="s-info">${this.infoHtml(me)}</span></div>${this.tableauHtml(me, { mine: true })}`;
        this.markHint();
    }

    renderHand() {
        const d = this.display;
        if (!d) return;
        const hand = d.hand;
        const legal = this.idle() && this.view.stage === 'hand' ? this.legal() : [];
        const acting = this.idle() && this.canAct() && this.view.stage === 'hand';
        const swapping = this.canSwap();
        const fan = $('#hand');
        const scrolled = fan.scrollTop; // 描き直しても、送った位置を保つ
        fan.style.setProperty('--n', Math.max(1, hand.length));
        fan.innerHTML = hand.map(card => {
            const ok = legal.includes(card);
            const cls = [
                ok ? 'playable' : '', acting && !ok ? 'dim' : '',
                this.sel.includes(card) || (swapping && this.swapSel.hand === card) ? 'picked' : '',
                swapping ? 'swappable' : '',
                this.fresh.includes(card) ? 'fresh' : ''
            ].join(' ');
            return cardHtml(card, { cls, attrs: `role="button" ${acting && !ok ? 'aria-disabled="true"' : ''}` });
        }).join('');
        splitFan(fan);
        fan.scrollTop = scrolled;
        this.markHint();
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
        if (you !== null && this.idle()) {
            if (this.canSwap()) {
                html = '<button class="btn primary" data-act="ready">これでよい</button>';
            } else if (view.phase === 'swap' && view.ready[you]) {
                html = '<span class="act-label muted">ほかの人を待っています</span>';
            } else if (this.canAct()) {
                if (this.sel.length > 0) {
                    html = `<button class="btn primary" data-act="play">出す${this.sel.length > 1 ? `（${this.sel.length}枚）` : ''}</button>`;
                    const copies = this.legal().filter(card => rankOf(card) === rankOf(this.sel[0])).length;
                    if (copies > this.sel.length) html += '<button class="btn secondary" data-act="all">全部選ぶ</button>';
                } else if (this.canTake()) {
                    html = '<button class="btn primary" data-act="take">場の札を取る</button>';
                }
            } else if (d.phase === 'play' && d.turn !== null && d.turn !== you) {
                html = `<span class="act-label muted">${escapeHtml(d.players[d.turn].name)}の番</span>`;
            }
        }
        $('#actions').innerHTML = html;
        this.markHint();
    }

    // ---- 結果・ダイアログ ----

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id はシードから作る（同じ対戦を2回数えない）
    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || !view || view.phase !== 'end') return;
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
        const tie = view.winners.length > 1 && view.winners.length === players.length;
        const names = view.winners.map(seat => (seat === you ? 'あなた' : players[seat].name)).join('・');
        $('#result-title').textContent = you === null ? `${names}の勝ち` : tie ? '引き分け' : view.winners.includes(you) ? (view.winners.length > 1 ? '同点で1位' : 'あなたの勝ち') : `${names}の勝ち`;
        $('#result-note').textContent = view.stalled ? 'なかなか終わらなかったので、残りの札が少ない人の勝ちです' : '全部の札を最初になくした人の勝ちです';
        // 残りの札が少ない順（同じなら同じ順位）
        const order = players.map(p => p.id).sort((a, b) => players[a].left - players[b].left || a - b);
        let place = 0;
        $('#result-list').innerHTML = order.map((seat, i) => {
            if (i === 0 || players[seat].left !== players[order[i - 1]].left) place = i + 1;
            return `<li class="${view.winners.includes(seat) ? 'winner' : ''} ${seat === you ? 'mine' : ''}">
                <span class="r-place">${place}位</span>
                <span class="r-name">${seat === you ? 'あなた' : escapeHtml(players[seat].name)}</span>
                <span class="r-score"><span><b>${players[seat].left}</b>枚</span><small>残り</small></span></li>`;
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
