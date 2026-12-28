/**
 * 画面（タイトル・ゲーム・結果・履歴・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 届いたイベントを順に再生して見せる（各イベントには、その時点の全員に見せてよい状態が付いている）
 * 輪は、真ん中に場を置いて、伏せた札を楕円に並べる（めくった場所は空く）
 * ほかの人の席は、自分の次の席から順に、上に左から並べる
 */

import { MIN_PLAYERS, MAX_PLAYERS, RING_SIZE, matches, rankText, suitOf, cardText } from './game.js';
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

const GAME = 'pig-tail';
const SETTINGS_KEY = 'pig-tail.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3'];
// 再生の間（ミリ秒）
const STEP_MS = { deal: 900, play: 560, collect: 620, end: 500 };
const TAKE_HOLD_MS = 1000;       // そろったときに、引き取る前に止めて見せる時間
const BACKLOG_EVENTS = 2;        // この数より多くの出来事が待っているときは、止めない（遅れをためない）
const SHOWN_CHIPS = 8;
const SUIT_MARKS = { S: '♠', H: '♥', D: '♦', C: '♣' };

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const clampCount = (value) => Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, Math.round(Number(value)) || 4));

// 横半径 a・縦半径 b の楕円を、周の長さで count 等分する角度（上から時計回り）。
// 等しい角度で並べると、横長の楕円では左右の端の間隔が詰まる
function ringAngles(a, b, count) {
    const steps = count * 40;
    const at = (k) => -Math.PI / 2 + (k * 2 * Math.PI) / steps;
    const lengths = [0];
    for (let k = 0; k < steps; k++) {
        const mid = at(k + 0.5);
        lengths.push(lengths[k] + Math.hypot(a * Math.sin(mid), b * Math.cos(mid)));
    }
    let k = 0;
    return Array.from({ length: count }, (_, i) => {
        const goal = (lengths[steps] * i) / count;
        while (lengths[k + 1] < goal) k++;
        return at(k + (goal - lengths[k]) / (lengths[k + 1] - lengths[k]));
    });
}

// 輪の場所ごとの位置。--cx・--sy は楕円の上の位置、--rot は札の向き
const slotStyle = (angle) => ({ '--cx': Math.cos(angle).toFixed(4), '--sy': Math.sin(angle).toFixed(4), '--rot': `${((angle * 180) / Math.PI + 90).toFixed(2)}deg` });
// 場の大きさを測る前は、円として並べる
let slotStyles = ringAngles(1, 1, RING_SIZE).map(slotStyle);
const styleText = (style) => Object.entries(style).map(([name, value]) => `${name}:${value}`).join(';');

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

// 手元の札を小さな文字で（相手の手元は全員から見える）
const chipHtml = (card) => `<span class="chip ${'HD'.includes(suitOf(card)) ? 'red' : 'black'}">${SUIT_MARKS[suitOf(card)]}${rankText(card)}</span>`;

// 重なった札の見える幅が 24px を割るときは、2段以上に分ける
const MIN_STEP = 24;
function splitFan(fan) {
    fan.querySelectorAll('.row-break').forEach(el => el.remove());
    fan.classList.remove('rows');
    const cards = [...fan.querySelectorAll('.card')];
    fan.style.setProperty('--n', cards.length);
    const width = fan.clientWidth;
    if (!width || !cards.length) return;
    const perRow = Math.max(1, Math.floor((width - cards[0].offsetWidth - 2) / MIN_STEP) + 1);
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
        this.pick = null;       // 選んだ手：{ kind: 'slot', slot } か { kind: 'card', card }
        this.hint = null;
        this.taking = null;     // そろって引き取る前の知らせ（止めて見せている間だけ）
        this.logLines = [];
        this.logSeen = 0;
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'ブタのしっぽ',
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
        $('#title-art').innerHTML = ['7S', 'QH', '7D', 'KC', '7H'].map((card, i) => cardHtml(card, { cls: `fan-${i}` })).join('');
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
        this.taking = null;
        this.queue = [];
        this.couldAct = false;
        this.logLines = [];
        this.logSeen = 0;
        this.view = this.controller.getView();
        this.collectLogs();
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        const events = this.view.events;
        if (events[0]?.type === 'deal' && events.every(e => e.type !== 'play')) {
            // 始まったばかりなら、輪を並べるところから見せる
            this.lastSeq = events.at(-1).seq;
            this.display = structuredClone(events[0].state);
            this.display.you = this.view.you;
            this.queue = events.slice();
            this.render();
            this.pump();
        } else {
            this.lastSeq = events.at(-1)?.seq ?? 0; // 始めた時点までの出来事は再生しない
            this.display = structuredClone(this.view);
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
        this.timer = null;
        this.queue = [];
        this.taking = null;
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
        $('#ring').addEventListener('click', (event) => {
            const slot = event.target.closest('.slot[data-slot]');
            if (slot) this.choose({ kind: 'slot', slot: Number(slot.dataset.slot) });
        });
        window.addEventListener('resize', () => splitFan($('#hand')));
        if (window.ResizeObserver) new ResizeObserver(() => this.placeRing()).observe($('#ring'));
        $('#hand').addEventListener('click', (event) => {
            const card = event.target.closest('.card[data-card]');
            if (card) this.choose({ kind: 'card', card: card.dataset.card });
        });
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (button && !button.disabled && button.dataset.act === 'go') this.act();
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

    canAct() {
        const view = this.view;
        return !!view && this.idle() && view.phase === 'play' && view.you !== null && view.turn === view.you;
    }

    same(a, b) {
        return !!a && !!b && a.kind === b.kind && (a.kind === 'slot' ? a.slot === b.slot : a.card === b.card);
    }

    // 選んだ札をもう一度押したら出す
    choose(pick) {
        if (!this.canAct()) return;
        if (this.same(this.pick, pick)) return this.act();
        music.play('select');
        this.pick = pick;
        this.renderRing();
        this.renderHand();
        this.renderActions();
    }

    act() {
        if (!this.canAct() || !this.pick) return;
        const pick = this.pick;
        this.pick = null;
        this.hint = null;
        this.controller?.send(pick.kind === 'slot' ? { type: 'flip', slot: pick.slot } : { type: 'play', card: pick.card });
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
            this.display = structuredClone(this.view);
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

    withState(event) {
        return { ...structuredClone(event.state), you: this.view.you };
    }

    // イベントを display に当てて描く。次までの間（ミリ秒）を返す
    step(event) {
        this.playSound(event);
        switch (event.type) {
        case 'deal':
            this.display = this.withState(event);
            this.render();
            this.dealIn();
            return STEP_MS.deal;
        case 'play': return this.stepPlay(event);
        case 'collect': return this.stepCollect(event);
        case 'end':
            this.display = this.withState(event);
            this.render();
            return STEP_MS.end;
        default:
            return 0;
        }
    }

    // めくる・出す：札を場へ飛ばす。そろったら、場の札を全部見せてから、引き取る（collect）
    stepPlay(event) {
        const you = this.view.you;
        const { seat, card, source, slot, take, taken } = event;
        const slotEl = source === 'ring' ? $(`#ring .slot[data-slot="${slot}"]`) : null;
        const from = rectOf(slotEl ?? (seat === you ? this.handCard(card) : this.seatEl(seat)));
        // 飛ばす札の大きさ：輪の札は、傾いていない大きさ。ほかの人の手元からは、小さな札
        const size = slotEl ? { width: slotEl.offsetWidth, height: slotEl.offsetHeight } : seat === you ? rectOf(this.handCard(card)) : { width: 36, height: 50 };
        this.pick = null;
        const state = this.withState(event);
        let delay = STEP_MS.play;
        this.taking = null;
        if (take) {
            // だれの何と何がそろって、何枚引き取るか（履歴の文と同じ名前と札）
            this.taking = `${state.players[seat].name}：${cardText(taken.at(-2))} と ${cardText(card)} がそろった（${taken.length}枚を引き取る）`;
            if (this.queue.length <= BACKLOG_EVENTS) delay += TAKE_HOLD_MS;
            // 引き取る直前の様子：場に出た札が積まれていて、引き取る人の手元には、まだ入っていない
            const gained = new Set(taken);
            const mid = structuredClone(state);
            mid.table = [...taken];
            const player = mid.players[seat];
            player.hand = player.hand.filter(c => !gained.has(c));
            player.count = player.hand.length;
            this.display = mid;
            this.queue.unshift({ type: 'collect', seat, taken, state: event.state });
        } else {
            this.display = state;
        }
        this.render();
        const top = $('#ring .pile-cards .card:last-child');
        if (top) fly(cardHtml(card), from, rectOf(top), { hide: top, size });
        return delay;
    }

    // 引き取る：場の札を、引き取る人へ集める
    stepCollect(event) {
        const you = this.view.you;
        const { seat } = event;
        const pile = $('#ring .pile-cards');
        const from = rectOf(pile);
        const to = rectOf(seat === you ? $('#hand') : this.seatEl(seat));
        this.taking = null;
        this.display = this.withState(event);
        this.render();
        const size = from ? { width: from.width, height: from.height } : null;
        event.taken.slice(-4).forEach((card, i) => fly(cardHtml(card), from, to, { delay: i * 60, size }));
        this.bump(this.seatEl(seat));
        return STEP_MS.collect;
    }

    // 出来事の音。自分の手は draw・place、引き取りは自分なら pay、ほかの人なら gain
    playSound(event) {
        const you = this.view.you;
        switch (event.type) {
        case 'deal': return music.play('shuffle');
        case 'play':
            if (event.take) return music.play(event.seat === you ? 'pay' : 'gain');
            return music.play(event.seat === you ? (event.source === 'ring' ? 'draw' : 'place') : 'notify');
        case 'end':
            if (you === null) return music.play('notify');
            return music.play(event.winners.includes(you) ? 'win' : 'lose');
        }
    }

    // ---- ヒント ----

    showHint() {
        if (!this.canAct() || this.controller?.isOnline) return;
        const command = suggest(this.controller.game, this.view.you);
        if (!command) return;
        music.play('select');
        this.hint = command;
        this.pick = command.type === 'flip' ? { kind: 'slot', slot: command.slot } : { kind: 'card', card: command.card };
        this.renderRing();
        this.renderHand();
        this.renderActions();
    }

    // おすすめの札と「めくる」「出す」に .recommended を付ける。選び直したら消す
    markHint() {
        const can = this.canAct();
        $('#hint').hidden = Boolean(this.controller?.isOnline); // ヒントはローカル対戦だけ
        $('#hint').disabled = !can;
        document.querySelectorAll('.recommended').forEach(el => el.classList.remove('recommended'));
        const hint = this.hint;
        if (!hint || this.controller?.isOnline || !can) {
            if (!can) this.hint = null;
            return;
        }
        const target = hint.type === 'flip' ? $(`#ring .slot[data-slot="${hint.slot}"]`) : this.handCard(hint.card);
        target?.classList.add('recommended');
        const picked = hint.type === 'flip' ? this.pick?.slot === hint.slot : this.pick?.card === hint.card;
        if (picked && this.pick?.kind === (hint.type === 'flip' ? 'slot' : 'card')) $('#actions [data-act="go"]')?.classList.add('recommended');
    }

    // ---- 動き ----

    handCard(card) {
        return card ? $(`#hand .card[data-card="${card}"]`) : null;
    }

    // 席の要素（自分は自分の欄）
    seatEl(seat) {
        return seat === this.view.you ? $('#me') : $(`.seat[data-seat="${seat}"]`);
    }

    // 輪の札を、順に並べる
    dealIn() {
        if (reducedMotion()) return;
        document.querySelectorAll('#ring .slot').forEach((el, i) => {
            el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: Motion.ms(220), delay: Motion.ms(i * 10), easing: 'ease-out', fill: 'backwards' });
        });
    }

    bump(el) {
        if (!el || reducedMotion()) return;
        el.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.07)', offset: 0.4 }, { transform: 'scale(1)' }], { duration: Motion.ms(320), delay: Motion.ms(200) });
    }

    // 再生が終わったあと：選んでいた札を、今できることに合わせる。終わっていれば結果を出す
    afterIdle() {
        const view = this.view;
        const me = view.you === null ? null : view.players[view.you];
        if (!this.canAct()
            || (this.pick?.kind === 'slot' && !view.ring[this.pick.slot])
            || (this.pick?.kind === 'card' && !me?.hand.includes(this.pick.card))) this.pick = null;
        this.render();
        // 自分の番になったら知らせる
        const can = this.canAct();
        if (can && !this.couldAct) music.play('turn', { delay: 0.15 });
        this.couldAct = can;
        if (view.phase === 'end' && !$('#result').open) this.showResult();
    }

    // ---- 描く ----

    render() {
        if (!this.display) return;
        $('#mode-info').textContent = this.display.phase === 'end' ? '終わり' : `輪 ${this.display.ringCount}枚`;
        this.renderSeats();
        this.renderRing();
        this.renderMe();
        this.renderHand();
        this.renderActions();
    }

    renderSeats() {
        const d = this.display;
        const you = this.view.you;
        const count = d.players.length;
        const first = you === null ? 0 : you + 1;
        const others = Array.from({ length: count - (you === null ? 0 : 1) }, (_, i) => d.players[(first + i) % count]);
        $('#seats').innerHTML = others.map(p => {
            const active = d.phase === 'play' && d.turn === p.id;
            const win = d.phase === 'end' && d.winners.includes(p.id);
            const chips = p.hand.slice(0, SHOWN_CHIPS).map(chipHtml).join('') + (p.hand.length > SHOWN_CHIPS ? `<span class="chip more">+${p.hand.length - SHOWN_CHIPS}</span>` : '');
            return `<div class="seat ${active ? 'active' : ''} ${win ? 'win' : ''}" data-seat="${p.id}">
                <div class="s-head"><span class="s-name">${escapeHtml(p.name)}</span>${active ? '<span class="thinking" aria-label="考えています"><i></i><i></i><i></i></span>' : ''}</div>
                <div class="s-info"><span class="mini-back" aria-hidden="true"></span><span class="count"><b>${p.count}</b>枚</span>${win ? '<span class="place">勝ち</span>' : ''}</div>
                <div class="chips">${chips}</div>
            </div>`;
        }).join('');
    }

    // 輪（伏せた札を楕円に並べる）と、真ん中の場
    renderRing() {
        const d = this.display;
        if (!d) return;
        const playable = this.canAct();
        const slots = d.ring.map((on, i) => (on
            ? backHtml({ cls: `slot ${playable && this.pick?.kind === 'slot' && this.pick.slot === i ? 'picked' : ''}`, attrs: `data-slot="${i}" style="${styleText(slotStyles[i])}" ${playable ? `role="button" aria-label="輪の${i + 1}番目"` : 'aria-hidden="true"'}` })
            : '')).join('');
        const shown = d.table.slice(-4);
        const taking = this.taking;
        // そろった2枚（いちばん上と、その下）は、左右に開いて目立たせる
        const pile = shown.length === 0
            ? '<span class="pile-empty">場</span>'
            : shown.map((card, i) => {
                const side = taking ? i - (shown.length - 2) : -1;
                if (side >= 0) return cardHtml(card, { cls: 'matched', attrs: `style="--r:0deg;--dx:calc(var(--cw) * ${side === 0 ? -0.55 : 0.55})"` });
                return cardHtml(card, { attrs: `style="--r:${(((d.table.length - shown.length + i) * 37) % 25) - 12}deg;--dx:${(((d.table.length - shown.length + i) * 53) % 9) - 4}px"` });
            }).join('');
        $('#ring').className = `ring ${playable ? 'playable' : ''}`;
        $('#ring').innerHTML = `${slots}<div class="center${taking ? ' taking' : ''}"><span class="pile-cards">${pile}</span><span class="pile-label">場 <b>${d.table.length}</b>枚</span>${taking ? `<p class="take-note" role="status">${escapeHtml(taking)}</p>` : ''}</div>`;
        this.placeRing();
        this.markHint();
    }

    // 輪の場の大きさに合わせて、札を周に沿って同じ間隔に置き直す（楕円の半径は css/style.css の .slot と同じ式）
    placeRing() {
        const ring = $('#ring');
        const slot = ring.querySelector?.('.slot');
        if (!slot) return;
        const inset = slot.offsetHeight * 0.62;
        const a = ring.clientWidth / 2 - inset;
        const b = ring.clientHeight / 2 - inset;
        if (!(a > 0 && b > 0)) return;
        slotStyles = ringAngles(a, b, RING_SIZE).map(slotStyle);
        ring.querySelectorAll('.slot').forEach(el => {
            for (const [name, value] of Object.entries(slotStyles[el.dataset.slot])) el.style.setProperty(name, value);
        });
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
        const win = d.phase === 'end' && d.winners.includes(you);
        $('#me').className = `me ${d.phase === 'play' && d.turn === you ? 'active' : ''} ${win ? 'win' : ''}`;
        $('#me').innerHTML = `<span class="me-name">${escapeHtml(me.name)}</span><span class="s-info"><span class="mini-back" aria-hidden="true"></span><span class="count">手元 <b>${me.count}</b>枚</span>${win ? '<span class="place">勝ち</span>' : ''}</span>`;
    }

    renderHand() {
        const d = this.display;
        if (!d) return;
        const hand = this.view.you === null ? [] : d.players[this.view.you].hand;
        const top = d.table.at(-1) ?? null;
        const fan = $('#hand');
        const scrolled = fan.scrollTop; // 段に分けて送っていたときは、描き直しても位置を保つ
        fan.innerHTML = hand.map(card => {
            const cls = [this.pick?.kind === 'card' && this.pick.card === card ? 'picked' : '', matches(card, top) ? 'match' : ''].join(' ');
            return cardHtml(card, { cls, attrs: 'role="button"' });
        }).join('') || (this.view.you === null ? '' : '<p class="hand-note">手元に札はありません</p>');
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
        if (view.phase === 'play' && you !== null) {
            if (this.canAct()) {
                const label = !this.pick ? '札を選ぶ' : this.pick.kind === 'slot' ? 'めくる' : '出す';
                html = `<span class="act-label">あなたの番</span><button class="btn primary" data-act="go" ${this.pick ? '' : 'disabled'}>${label}</button>`;
            } else {
                html = `<span class="act-label muted">${d.turn === null ? '' : d.turn === you ? 'あなたの番' : `${escapeHtml(d.players[d.turn].name)}の番`}</span>`;
            }
        }
        $('#actions').innerHTML = html;
        this.markHint();
    }

    // ---- ダイアログ ----

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id はシードから作る（同じ対戦を2回数えない）
    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || !view || view.phase !== 'end' || view.you === null) return;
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
        const won = you !== null && view.winners.includes(you);
        $('#result-title').textContent = you === null ? '結果' : view.winners.length > 1 && view.winners.length === view.players.length ? '引き分け' : won ? (view.winners.length > 1 ? '同点で1位' : '勝ち！') : '負け';
        $('#result-note').textContent = `輪の札がなくなりました。手元の札がいちばん少ない人の勝ちです（場に残った${view.table.length}枚は数えません）`;
        const order = [...players].sort((a, b) => a.count - b.count || a.id - b.id);
        let place = 0;
        $('#result-list').innerHTML = order.map((p, i) => {
            if (i === 0 || p.count !== order[i - 1].count) place = i + 1;
            const win = view.winners.includes(p.id);
            return `<li class="${win ? 'best' : ''} ${p.id === you ? 'mine' : ''}">
                <span class="r-place">${place}位</span>
                <span class="r-name">${escapeHtml(p.name)}</span>
                <span class="r-count"><b>${p.count}</b>枚</span></li>`;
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
