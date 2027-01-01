/**
 * 画面（タイトル・ゲーム・結果・履歴・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 届いたイベントを順に再生して見せる（各イベントには、その時点の全員に見せてよい状態と、自分の手札が付いている）
 * 自分の操作は、何も再生していないときだけ受け付ける
 * ほかの人の席は、自分の次の席から順に、上に並べる
 */

import { MIN_PLAYERS, MAX_PLAYERS, HANDS_CHOICES, DEFAULT_HANDS, READY_MS, STREET_NAMES, normalizeHands, KNOCKOUT_CHOICES, splitResult, endNote, variantText, handRules, sceneOf } from './game.js';
import { LEVELS, normalizeLevel, advise } from './cpu-player.js';
import { estimateEquity, evaluateHand, describeHand, holeText } from './hand.js';
import { createRandom } from './random.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { renderHelpPictures } from './help-pictures.js';
import { symbolsSvg, cardHtml, backHtml, slotHtml, chipHtml, chipTone, dealerButton, blindTag } from './art.js';
import { fly, rectOf, reducedMotion } from './animator.js';
import * as Motion from './motion/motion.js';
import { notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'texas-holdem';
const SETTINGS_KEY = 'texas-holdem.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3', 'CPU4', 'CPU5'];
// 再生の間（ミリ秒）
const STEP_MS = { deal: 900, action: 620, mine: 260, street: 760, showdown: 1900, ready: 0, end: 0 };
const EQUITY_SAMPLES = 300;

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const clampCount = (value) => Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, Math.round(Number(value)) || 4));
const round5 = (x) => Math.round(x / 5) * 5;
// 勝ち残り戦の間隔（0 はしない）
const normalizeKnockout = (value) => (KNOCKOUT_CHOICES.includes(Number(value)) ? Number(value) : 0);
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = JSON.parse(localStorage.getItem(key) ?? '{}');
        return { level: normalizeLevel(saved.level), count: clampCount(saved.count ?? 4), hands: normalizeHands(saved.hands), odds: saved.odds !== 'off', four: saved.four === true, pine: saved.pine === true && saved.four !== true, short: saved.short === true, knockout: normalizeKnockout(saved.knockout) };
    } catch {
        return { level: 'normal', count: 4, hands: DEFAULT_HANDS, odds: true, four: false, pine: false, short: false, knockout: 0 };
    }
}

function saveSettings(settings) {
    try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify({ ...settings, odds: settings.odds ? 'on' : 'off' }));
    } catch { /* 保存できない環境でも遊べるようにする */ }
}

// 直前の動きの表示
function lastText(last) {
    if (!last) return '';
    switch (last.kind) {
    case 'fold': return 'フォールド';
    case 'check': return 'チェック';
    case 'call': return last.allIn ? 'コール・オールイン' : `コール ${last.add}`;
    case 'bet': return last.allIn ? `ベット ${last.to}・オールイン` : `ベット ${last.to}`;
    case 'raise': return last.allIn ? `レイズ ${last.to}・オールイン` : `レイズ ${last.to}`;
    case 'blind': return ''; // 額は、賭け金のチップで見える
    default: return '';
    }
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
        this.raiseTo = null;    // 上げる額（この回の賭け金の合計）
        this.hint = null;
        this.bar = null;        // 持ち時間の、残りを見せる動き
        this.barKey = null;
        this.couldAct = false;
        this.equityKey = null;
        this.equity = null;
        this.logLines = [];
        this.logSeen = 0;
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'テキサスホールデム',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 900,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [
                { key: 'hands', label: 'ハンド数', options: HANDS_CHOICES.map(n => ({ value: String(n), label: `${n}回` })) },
                { key: 'knockout', label: '勝ち残り戦（上がる間隔）', options: [{ value: 'off', label: 'しない' }, ...KNOCKOUT_CHOICES.map(n => ({ value: String(n), label: `${n}回` }))] },
                { key: 'holeCards', label: '手札', options: [{ value: '2', label: '2枚' }, { value: '3', label: '3枚(1枚捨て)' }, { value: '4', label: '4枚' }] },
                { key: 'deck', label: '山札', options: [{ value: 'full', label: '52枚' }, { value: 'short', label: '短い36枚' }] },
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
        $('#title-art').innerHTML = [cardHtml('AS', { cls: 'fan-0' }), cardHtml('AH', { cls: 'fan-1' }), cardHtml('KD', { cls: 'fan-2' }), cardHtml('QC', { cls: 'fan-3' }), cardHtml('JS', { cls: 'fan-4' })].join('')
            + `<span class="title-chips" aria-hidden="true">${chipHtml({ tone: 'red' })}${chipHtml({ tone: 'blue' })}${chipHtml({ tone: 'black' })}</span>`
            + '<span class="title-bubble" aria-hidden="true">オールイン！</span>';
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
        this.raiseTo = null;
        this.queue = [];
        this.couldAct = false;
        this.barKey = null;
        this.logLines = [];
        this.logSeen = 0;
        this.view = this.controller.getView();
        this.collectLogs();
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        const events = this.view.events;
        if (events[0]?.type === 'deal' && events.length === 1) {
            // 始まったばかりなら、配るところから見せる
            this.lastSeq = events.at(-1).seq;
            this.display = this.withState(events[0]);
            this.queue = [];
            this.render();
            this.dealIn();
            this.timer = setTimeout(() => this.pump(), STEP_MS.deal);
            Motion.read(STEP_MS.deal);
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
        const { hands, level, four, pine, short, knockout } = this.settings;
        this.startGame({ players, options: { hands, ...(four ? { holeCards: 4 } : pine ? { holeCards: 3 } : {}), ...(short ? { shortDeck: true } : {}), ...(knockout ? { knockout } : {}) }, level });
    }

    // 結果の「もう一度」：終わった対局を始めたときの設定で始める（タイトルの選びは変えない）
    playAgain() {
        if (!loadStartSettings(START_KEY)) return this.newGame();
        const chosen = this.settings;
        this.settings = { ...chosen, ...loadSettings(START_KEY), odds: chosen.odds };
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
        this.stopBar();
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
        choose('#hands', 'hands', normalizeHands);
        choose('#knockout', 'knockout', normalizeKnockout);
        choose('#odds', 'odds', (v) => v === 'on');
        $('#variants').addEventListener('click', (event) => {
            const key = event.target.closest('button[data-variant]:not(:disabled)')?.dataset.variant;
            if (!key) return;
            this.settings[key] = !this.settings[key];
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
        $('#hole-cards').addEventListener('click', (event) => {
            const card = event.target.closest('.card[data-card]')?.dataset.card;
            if (!card || !this.canDiscard()) return;
            music.play('select');
            this.pick = card;
            this.hint = null;
            this.renderHole();
            this.renderActions();
        });
        $('#hand-info').addEventListener('click', (event) => {
            if (!event.target.closest('[data-act="odds"]')) return;
            this.settings.odds = !this.settings.odds;
            saveSettings(this.settings);
            this.renderHole();
        });
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (!button || button.disabled) return;
            this.act(button.dataset.act);
        });
        $('#presets').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-preset]');
            if (!button) return;
            music.play('select');
            this.setRaise(this.presetAmount(button.dataset.preset));
        });
        $('#raise-range').addEventListener('input', (event) => {
            const lim = this.limits();
            if (!lim) return;
            const v = Number(event.target.value);
            this.setRaise(v >= 100 ? lim.maxTo : v <= 0 ? lim.minTo : clamp(round5(lim.minTo + (lim.maxTo - lim.minTo) * v / 100), lim.minTo, lim.maxTo), true);
        });
        $('#raise-panel').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-step]');
            if (!button) return;
            const lim = this.limits();
            if (!lim) return;
            music.play('select');
            this.setRaise(clamp((this.raiseTo ?? lim.minTo) + Number(button.dataset.step) * this.display.blinds.bb, lim.minTo, lim.maxTo));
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
        segment('#hands', HANDS_CHOICES.map(n => [n, `${n}回`]), this.settings.hands);
        segment('#knockout', [[0, 'しない'], ...KNOCKOUT_CHOICES.map(n => [n, `${n}回毎`])], this.settings.knockout);
        $('#hands-row').hidden = Boolean(this.settings.knockout); // 勝ち残り戦は、ハンド数を決めない
        segment('#level', Object.entries(LEVELS), this.settings.level);
        segment('#odds', [['on', 'あり'], ['off', 'なし']], this.settings.odds ? 'on' : 'off');
        // 手札4枚とパイナップル（3枚）は、手札の枚数が違うので一緒に選べない
        const blocked = { four: this.settings.pine, pine: this.settings.four };
        $('#variants').innerHTML = [['four', '手札4枚'], ['pine', 'パイナップル'], ['short', '短い山札']].map(([key, label]) =>
            `<button type="button" data-variant="${key}" aria-pressed="${this.settings[key]}" class="${this.settings[key] ? 'on' : ''}"${blocked[key] ? ' disabled' : ''}>${label}</button>`).join('');
        $('#variant-note').hidden = !this.settings.four && !this.settings.pine;
        $('#variant-note').textContent = `${this.settings.four ? 'パイナップル' : '手札4枚'}は、${this.settings.four ? '手札4枚' : 'パイナップル'}と一緒には選べません`;
    }

    // ---- 操作 ----

    idle() {
        return this.queue.length === 0 && this.timer === null;
    }

    me() {
        return this.view && this.view.you !== null ? this.view.players[this.view.you] : null;
    }

    canAct() {
        const view = this.view;
        const me = this.me();
        return !!me && this.idle() && view.phase === 'bet' && view.turn === view.you && !me.folded && !me.out;
    }

    // パイナップル：自分の捨てる札を選べるか
    canDiscard() {
        const me = this.me();
        return !!me && this.idle() && this.view.phase === 'discard' && !me.folded && this.view.hand.length === 3;
    }

    canReady() {
        const me = this.me();
        return !!me && this.idle() && this.view.phase === 'showdown' && !me.out && !me.ready;
    }

    // 自分が今できる、賭け金の範囲（表示用。ルールの判定はゲームの側）
    limits() {
        const d = this.display ?? this.view;
        const me = this.me();
        if (!d || !me || d.phase !== 'bet') return null;
        const mine = d.players[this.view.you];
        const maxTo = mine.bet + mine.chips;
        const toCall = Math.max(0, Math.min(d.currentBet - mine.bet, mine.chips));
        const minTo = Math.min(Math.max(d.currentBet + d.minRaise, d.blinds.bb), maxTo);
        return { toCall, maxTo, minTo, canRaise: maxTo > d.currentBet, canCheck: mine.bet >= d.currentBet, pot: d.pot, currentBet: d.currentBet };
    }

    presetAmount(preset) {
        const lim = this.limits();
        if (!lim) return 0;
        const potAfter = lim.pot + lim.toCall;
        const fraction = { min: 0, half: 0.5, three: 0.75, pot: 1 }[preset];
        if (preset === 'allin') return lim.maxTo;
        return clamp(round5(lim.currentBet + potAfter * fraction), lim.minTo, lim.maxTo);
    }

    setRaise(amount, fromSlider = false) {
        const lim = this.limits();
        if (!lim) return;
        this.raiseTo = clamp(Math.round(amount), lim.minTo, lim.maxTo);
        this.hint = null;
        if (!fromSlider) $('#raise-range').value = String(lim.maxTo === lim.minTo ? 100 : Math.round((this.raiseTo - lim.minTo) / (lim.maxTo - lim.minTo) * 100));
        this.paintRaiseButton();
    }

    act(type) {
        // seen は、どの場面への操作か（オンラインで、遅れて届いた操作が次の場面に当たらないように）
        const seen = this.view && sceneOf(this.view);
        if (type === 'ready') {
            if (!this.canReady()) return;
            this.hint = null;
            music.play('select');
            this.controller?.send({ type: 'ready', seen });
            return;
        }
        if (type === 'discard') {
            if (!this.canDiscard() || !this.pick) return;
            const card = this.pick;
            this.pick = null;
            this.hint = null;
            music.play('place');
            this.controller?.send({ type: 'discard', card, seen });
            return;
        }
        if (!this.canAct()) return;
        const lim = this.limits();
        this.hint = null;
        if (type === 'fold') music.play('cancel');
        else if (type === 'check') music.play('select');
        else music.play('place');
        if (type === 'raise') {
            const to = this.raiseTo ?? lim.minTo;
            this.controller?.send(to >= lim.maxTo ? { type: 'allin', seen } : { type: 'raise', amount: to, seen });
        } else {
            this.controller?.send({ type, seen });
        }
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
        this.timer = 'playing'; // 再生しているあいだは、操作を受け付けない
        const delay = this.step(event);
        const wait = delay;
        this.timer = null;
        if (wait === 0) return this.pump();
        Motion.read(delay);
        this.timer = setTimeout(() => this.pump(), wait);
    }

    fromView(view) {
        return structuredClone(view);
    }

    // イベントの状態に、自分の手札を足す
    withState(event) {
        return { ...structuredClone(event.state), you: this.view.you, hand: [...event.hand] };
    }

    // イベントを display に当てて描く。次までの間（ミリ秒）を返す
    step(event) {
        this.playSound(event);
        this.display = this.withState(event);
        this.hint = null;
        this.render();
        switch (event.type) {
        case 'deal':
            this.dealIn();
            return STEP_MS.deal;
        case 'action': {
            const from = event.seat === this.view.you ? rectOf($('#me')) : rectOf(this.seatEl(event.seat));
            if (event.add > 0) fly(chipHtml({ tone: chipTone(event.add) }), from, rectOf($('#pot')), { size: { width: 20, height: 20 } });
            this.bump(this.seatEl(event.seat));
            return event.seat === this.view.you ? STEP_MS.mine : STEP_MS.action;
        }
        case 'street':
            this.flipIn(event.cards.length);
            return STEP_MS.street;
        case 'discard':
            return event.seat === this.view.you ? STEP_MS.mine : STEP_MS.action / 2;
        case 'showdown': {
            const pot = rectOf($('#pot'));
            event.state.result?.payouts.forEach((amount, seat) => {
                if (amount > 0) {
                    fly(chipHtml({ tone: 'black' }), pot, seat === this.view.you ? rectOf($('#me')) : rectOf(this.seatEl(seat)), { delay: 500, size: { width: 22, height: 22 } });
                    this.bump(this.seatEl(seat));
                }
            });
            return STEP_MS.showdown;
        }
        default:
            return 0;
        }
    }

    // 出来事の音。ほかの人の動きは notify、自分の勝ちは capture、負けは pay
    playSound(event) {
        const you = this.view.you;
        switch (event.type) {
        case 'deal': return music.play('shuffle');
        case 'action': return event.seat !== you && music.play('notify');
        case 'street': return music.play('place');
        case 'discard': return event.seat !== you && music.play('notify');
        case 'showdown': {
            if (you === null) return music.play('notify');
            const split = event.state.result && splitResult(event.state.result, event.state.players);
            const won = split?.won[you] ?? 0;
            const put = event.state.players[you].total - (split?.refund?.seat === you ? split.refund.amount : 0);
            if (won > put) return music.play('capture');
            if (put > 0 && won === 0) return music.play('pay');
            return undefined;
        }
        case 'end':
            if (event.winners.includes(you)) return music.play('win', { delay: 0.2 });
            return you === null ? undefined : music.play('lose', { delay: 0.2 });
        default: return undefined;
        }
    }

    // ---- ヒント ----

    // おすすめの印は読み上げに伝わらないので、文でも知らせる（画面には出さない）
    sayHint(text) {
        const el = $('#hint-say');
        el.textContent = `おすすめ：${text}`;
        clearTimeout(this.sayTimer);
        this.sayTimer = setTimeout(() => { el.textContent = ''; }, 4000);
    }

    showHint() {
        if (this.controller?.isOnline || (!this.canAct() && !this.canReady() && !this.canDiscard())) return;
        const advice = advise(this.controller.game, this.view.you);
        if (!advice?.command) return;
        music.play('select');
        this.hint = { at: this.controller.game.commands.length, advice };
        if (advice.command.type === 'raise') this.setRaise(advice.command.amount);
        if (advice.command.type === 'discard') {
            this.pick = advice.command.card;
            this.renderHole();
        }
        this.sayHint(`${this.commandText(advice.command)}。${advice.note ?? ''}`);
        this.hint = { at: this.controller.game.commands.length, advice };
        this.renderActions();
        this.markHint();
    }

    commandText(command) {
        const lim = this.limits();
        switch (command.type) {
        case 'fold': return 'フォールド';
        case 'check': return 'チェック';
        case 'call': return `コール${lim ? ` ${lim.toCall}` : ''}`;
        case 'raise': return `${lim?.currentBet ? 'レイズ' : 'ベット'}（${command.amount}）`;
        case 'allin': return 'オールイン';
        case 'ready': return '次のハンドへ';
        case 'discard': return `${{ S: '♠', H: '♥', D: '♦', C: '♣' }[command.card[1]]}${command.card[0] === 'T' ? '10' : command.card[0]} を捨てる`;
        default: return '';
        }
    }

    // おすすめの動きのボタンに .recommended を付け、理由を出す。操作したら消す
    markHint() {
        const can = this.canAct() || this.canReady() || this.canDiscard();
        $('#hint').hidden = Boolean(this.controller?.isOnline); // ヒントはローカル対戦だけ
        $('#hint').disabled = !can;
        document.querySelectorAll('.recommended').forEach(el => el.classList.remove('recommended'));
        const advice = $('#advice');
        const hint = this.hint;
        if (!hint || this.controller?.isOnline || !can || hint.at !== this.controller.game.commands.length) {
            if (!can || (hint && hint.at !== this.controller?.game.commands.length)) this.hint = null;
            advice.hidden = true;
            return;
        }
        const { command, note } = hint.advice;
        const target = command.type === 'allin' ? 'raise' : command.type;
        $(`#actions [data-act="${target}"]`)?.classList.add('recommended');
        advice.hidden = false;
        advice.innerHTML = `おすすめ：<b>${escapeHtml(this.commandText(command))}</b>${note ? `<span class="advice-note">${escapeHtml(note)}</span>` : ''}`;
    }

    // ---- 動き ----

    // 席の要素（自分は自分の欄）
    seatEl(seat) {
        return seat === this.view.you ? $('#me') : $(`.seat[data-seat="${seat}"]`);
    }

    // 配った手札を、左から順に置く
    dealIn() {
        if (reducedMotion()) return;
        document.querySelectorAll('#hole-cards .card').forEach((el, i) => {
            el.animate([{ transform: 'translateY(-30px)', opacity: 0 }, { transform: 'none', opacity: 1 }],
                { duration: Motion.ms(260), delay: Motion.ms(i * 120), easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' });
        });
        document.querySelectorAll('.seat .s-cards .card').forEach((el, i) => {
            el.animate([{ transform: 'translateY(-14px)', opacity: 0 }, { transform: 'none', opacity: 1 }],
                { duration: Motion.ms(220), delay: Motion.ms(i * 40), easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' });
        });
    }

    // 新しく開いた場のカードを、めくって見せる
    flipIn(count) {
        if (reducedMotion()) return;
        const cards = [...document.querySelectorAll('#board .card:not(.slot)')].slice(-count);
        cards.forEach((el, i) => {
            el.animate([{ transform: 'rotateY(90deg) scale(.85)', opacity: 0.2 }, { transform: 'none', opacity: 1 }],
                { duration: Motion.ms(380), delay: Motion.ms(i * 110), easing: 'ease-out', fill: 'backwards' });
        });
    }

    bump(el) {
        if (!el || reducedMotion()) return;
        el.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.06)', offset: 0.4 }, { transform: 'scale(1)' }], { duration: Motion.ms(320), delay: Motion.ms(120) });
    }

    // 持ち時間の残りを、棒が縮んで見せる（時間切れの判定は、オンラインはサーバー。ローカル対戦は時間切れなし）
    startBar(ms) {
        this.stopBar();
        const bar = $('#window');
        bar.hidden = false;
        this.bar = $('#window i').animate([{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }], { duration: ms, easing: 'linear', fill: 'forwards' });
    }

    stopBar() {
        this.bar?.cancel();
        this.bar = null;
        $('#window').hidden = true;
    }

    // 再生が終わったあと：今できることに合わせる。終わっていれば結果を出す
    afterIdle() {
        const view = this.view;
        if (!this.canAct()) this.raiseTo = null;
        this.render();
        // 自分の番になったら知らせる
        const can = this.canAct() || this.canDiscard();
        if (can && !this.couldAct) music.play('turn', { delay: 0.15 });
        this.couldAct = can;
        // 持ち時間の棒（オンライン対戦：期限があるときだけ）。同じ場面では1回だけ始める
        // 捨てる間は、だれかが捨てても期限は変わらない
        const key = view.deadline === null || view.deadline === undefined ? null : `${view.handNo}:${view.phase}:${view.phase === 'discard' ? '' : view.logCount}`;
        if (key !== null && view.phase !== 'end') {
            if (this.barKey !== key) this.startBar(view.phase === 'showdown' ? READY_MS : view.turnMs);
            this.barKey = key;
        } else {
            this.stopBar();
            this.barKey = null;
        }
        if (view.phase === 'end' && !$('#result').open) this.showResult();
    }

    // ---- 描く ----

    render() {
        if (!this.display) return;
        const d = this.display;
        $('#mode-info').innerHTML = `<span>第${d.handNo}${d.knockout ? '' : `/${d.maxHands}`}ハンド</span><small>${variantText(d) || (d.knockout ? '勝ち残り' : 'ブラインド')} ${d.blinds.sb}/${d.blinds.bb}</small>`;
        this.renderSeats();
        this.renderTable();
        this.renderMe();
        this.renderHole();
        this.renderActions();
    }

    // ショーダウンで、勝った手に使われた札（場と手札）。なければ null
    usedCards() {
        const d = this.display;
        if (d.phase === 'bet' || !d.result || d.result.uncontested) return null;
        const used = new Set();
        splitResult(d.result, d.players).winners.forEach(seat => d.result.hands[seat]?.cards.forEach(card => used.add(card)));
        return used;
    }

    // 結果で席に出す、勝ち取った分（gain）と、返ってきた分（back）
    payoutHtml(d, seat) {
        if (d.phase === 'bet' || !d.result) return { gain: '', back: '' };
        const { won, refund } = splitResult(d.result, d.players);
        const gain = won[seat] > 0 ? `<span class="gain">+${won[seat]}</span>` : '';
        const back = !gain && refund?.seat === seat ? `<span class="returned">戻り ${refund.amount}</span>` : '';
        return { gain, back };
    }

    tagsHtml(d, p) {
        const bigBlind = d.blindSeats?.bb;
        return [p.id === d.dealer ? dealerButton() : '', p.id === bigBlind ? blindTag('BB') : '', p.id === d.blindSeats?.sb ? blindTag('SB') : ''].join('');
    }

    seatHtml(d, p, used) {
        const active = d.phase === 'bet' && d.turn === p.id;
        const hands = d.result?.hands ?? [];
        let cards = '';
        if (p.shown) cards = p.shown.map(c => cardHtml(c, { cls: `tiny ${used ? (used.has(c) ? 'use' : 'dim') : ''}` })).join('');
        else if (p.inHand) cards = backHtml({ cls: 'tiny' }).repeat(p.cards ?? d.holeCards ?? 2);
        let status = '';
        if (d.phase !== 'bet' && d.result && hands[p.id]) status = hands[p.id].category;
        else if (p.out) status = '脱落';
        else if (p.allIn && p.inHand) status = 'オールイン';
        else status = lastText(p.last);
        const { gain, back } = this.payoutHtml(d, p.id);
        const bet = d.phase === 'bet' && p.bet > 0 ? `<span class="bet">${chipHtml({ tone: chipTone(p.bet) })}${p.bet}</span>` : '';
        const thinking = active ? '<span class="thinking" aria-label="考えています"><i></i><i></i><i></i></span>' : '';
        return `<div class="seat ${active ? 'active' : ''} ${p.folded && !p.out ? 'folded' : ''} ${p.out ? 'out' : ''} ${gain ? 'winner' : ''}" data-seat="${p.id}">
            <div class="s-head"><span class="s-name">${escapeHtml(p.name)}</span>${this.tagsHtml(d, p)}${thinking}</div>
            <div class="s-row"><span class="s-cards ${(p.cards ?? d.holeCards ?? 2) > 2 ? 'four' : ''}">${cards}</span><span class="s-chips"><b>${p.chips}</b></span></div>
            <div class="s-foot"><span class="s-status">${escapeHtml(status)}</span>${gain || back || bet}</div>
        </div>`;
    }

    renderSeats() {
        const d = this.display;
        const you = this.view.you ?? 0;
        const count = d.players.length;
        const skip = this.view.you === null ? 0 : 1;
        const used = this.usedCards();
        const others = Array.from({ length: count - skip }, (_, i) => d.players[(you + i + skip) % count]);
        $('#seats').dataset.count = String(others.length);
        $('#seats').innerHTML = others.map(p => this.seatHtml(d, p, used)).join('');
    }

    // 場：ポット・回・場のカード・今の状況
    renderTable() {
        const d = this.display;
        if (!d) return;
        const used = this.usedCards();
        $('#pot').innerHTML = `${chipHtml({ tone: 'black' })}ポット <b>${d.pot}</b>`;
        $('#street').textContent = d.phase === 'end' ? '終了' : STREET_NAMES[d.street];
        $('#board').innerHTML = Array.from({ length: 5 }, (_, i) => (d.board[i]
            ? cardHtml(d.board[i], { cls: `${used ? (used.has(d.board[i]) ? 'use' : 'dim') : ''}` })
            : slotHtml())).join('');
        $('#message').innerHTML = this.messageHtml(d);
        this.markHint();
    }

    messageHtml(d) {
        const you = this.view.you;
        const name = (seat) => (seat === you ? '<b class="you">あなた</b>' : `<b>${escapeHtml(d.players[seat].name)}</b>`);
        if (d.phase === 'discard') return `<div class="msg-title">${you !== null && d.hand.length === 3 && !d.players[you].folded ? '<b class="you">捨てる札を1枚選ぶ</b>' : 'ほかの人が捨てる札を選んでいます'}</div>`;
        if (d.phase === 'end') return `<div class="msg-title">${d.winners.map(name).join('・')}の勝ち</div>`;
        if (d.phase === 'showdown' && d.result) {
            const r = d.result;
            if (r.uncontested) return `<div class="msg-title">${name(r.winners[0])}が、ほかの全員が降りて <b>${r.pots[0].amount}</b> を獲得</div>`;
            const { pots, refund } = splitResult(r, d.players);
            const label = (i) => (pots.length === 1 ? 'ポット' : i === 0 ? 'メインポット' : `サイドポット${i}`);
            const returned = refund ? `<div class="msg-pot">${name(refund.seat)}に ${refund.amount} を返す</div>` : '';
            return pots.map((pot, i) => `<div class="msg-pot">${label(i)} ${pot.amount}：${pot.winners.map(seat => `${name(seat)}（${escapeHtml(r.hands[seat].name)}）`).join('・')}${pot.winners.length > 1 ? 'で分ける' : ''}</div>`).join('') + returned;
        }
        if (d.phase === 'bet' && d.turn !== null) {
            if (d.turn === you) {
                const lim = this.limits();
                return `<div class="msg-title"><b class="you">あなたの番</b>${lim ? `：${lim.toCall > 0 ? `合わせるには ${lim.toCall}` : 'チェックできます'}` : ''}</div>`;
            }
            return `<div class="msg-title">${name(d.turn)}の番</div>`;
        }
        return '';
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
        const active = d.phase === 'bet' && d.turn === you;
        const hands = d.result?.hands ?? [];
        let status = d.phase !== 'bet' && hands[you] ? hands[you].category : me.out ? '脱落' : me.allIn && me.inHand ? 'オールイン' : lastText(me.last);
        const { gain, back } = this.payoutHtml(d, you);
        const bet = d.phase === 'bet' && me.bet > 0 ? `<span class="bet">${chipHtml({ tone: chipTone(me.bet) })}${me.bet}</span>` : '';
        $('#me').className = `me ${active ? 'active' : ''} ${me.folded ? 'folded' : ''}`;
        $('#me').innerHTML = `<span class="me-name">${escapeHtml(me.name)}</span>${this.tagsHtml(d, me)}<span class="s-status">${escapeHtml(status)}</span>${gain || back || bet}<span class="me-chips">チップ <b>${me.chips}</b></span>`;
    }

    // 自分の手札と、いまの役・勝つ確率の目安
    renderHole() {
        const d = this.display;
        if (!d) return;
        const hand = d.hand;
        const used = this.usedCards();
        const me = this.me() ? d.players[this.view.you] : null;
        const out = !me || me.out || hand.length < 2;
        $('#hole-cards').className = `hole-cards ${hand.length > 2 ? 'four' : ''} ${me?.folded ? 'folded' : ''}`;
        const choosing = !out && d.phase === 'discard' && hand.length === 3 && !me.folded;
        if (!choosing || !hand.includes(this.pick)) this.pick = null;
        $('#hole-cards').innerHTML = out ? '' : hand.map(card => cardHtml(card, { cls: used ? (used.has(card) ? 'use' : 'dim') : '' })).join('');
        if (choosing) {
            [...$('#hole-cards').children].forEach((el, i) => {
                el.dataset.card = hand[i];
                el.classList.add('choosable');
                el.classList.toggle('picked', hand[i] === this.pick);
            });
        }
        if (out) {
            $('#hand-info').innerHTML = me?.out ? '<div class="hand-name muted">チップがなくなりました（観戦）</div>' : '';
            return;
        }
        const rules = handRules(d);
        // 3枚のまま場が開いたら（捨てる前）は、役を出さない
        const nameText = d.board.length === 0 || (rules.pineapple && hand.length === 3) ? holeText(hand) : describeHand(evaluateHand(hand, d.board, rules));
        let equityHtml = '';
        if (this.settings.odds) {
            const opponents = d.players.filter(p => p.inHand && p.id !== this.view.you).length;
            const key = `${hand.join('')}|${d.board.join('')}|${opponents}|${me.folded}`;
            if (this.equityKey !== key) {
                this.equityKey = key;
                this.equity = me.folded ? null : estimateEquity({ hole: hand, board: d.board, opponents, samples: rules.omaha ? EQUITY_SAMPLES / 2 : EQUITY_SAMPLES, random: createRandom(hand.join('').length * 7919 + d.board.length), rules });
            }
            const percent = this.equity === null ? null : Math.round(this.equity * 100);
            equityHtml = percent === null ? '' : `<div class="equity" aria-label="勝つ確率の目安 ${percent}%"><span>勝つ確率の目安</span><b>${percent}%</b><span class="equity-bar"><i style="width:${percent}%"></i></span></div>`;
        }
        $('#hand-info').innerHTML = `<div class="hand-name"><span>${d.board.length === 0 || (rules.pineapple && hand.length === 3) ? '手札' : 'いまの役'}</span><b>${escapeHtml(nameText)}</b></div>${equityHtml}
            <button type="button" class="odds-toggle" data-act="odds" aria-pressed="${this.settings.odds}">勝つ確率の目安 ${this.settings.odds ? 'ON' : 'OFF'}</button>`;
    }

    // 賭け金のボタンと、上げる額の選び方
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
        const label = (text) => `<span class="act-label muted">${text}</span>`;
        const raisePanel = $('#raise-panel');
        raisePanel.hidden = true;
        let html = '';
        const me = you === null ? null : d.players[you];
        if (you === null) html = label(view.phase === 'end' ? '終わりました' : '観戦しています');
        else if (view.phase === 'end') html = label('終わりました');
        else if (me.out) html = label(view.phase === 'showdown' ? 'ほかの人を待っています' : '観戦しています');
        else if (view.phase === 'showdown') {
            html = this.canReady()
                ? `<button class="btn primary wide" data-act="ready">${view.final ? '結果を見る' : '次のハンドへ'}</button>`
                : label(me.ready ? 'ほかの人を待っています' : '');
        } else if (this.canAct()) {
            const lim = this.limits();
            this.raiseTo = lim.canRaise ? clamp(this.raiseTo ?? lim.minTo, lim.minTo, lim.maxTo) : null;
            const call = lim.toCall > 0
                ? `<button class="btn secondary" data-act="call">コール <b>${lim.toCall}</b>${lim.toCall >= me.chips ? '<small>全部</small>' : ''}</button>`
                : '<button class="btn secondary" data-act="check">チェック</button>';
            // ただでチェックできる番のフォールドは、目立たせない（押し間違いを防ぐ）
            const foldClass = lim.toCall > 0 ? 'btn danger' : 'btn secondary quiet';
            const raise = lim.canRaise ? '<button class="btn primary" data-act="raise"></button>' : '';
            html = `<button class="${foldClass}" data-act="fold">フォールド</button>${call}${raise}`;
            if (lim.canRaise) {
                const presets = [['min', '最小'], ['half', '½'], ['three', '¾'], ['pot', 'ポット'], ['allin', 'オールイン']];
                $('#presets').innerHTML = presets.map(([id, text]) => `<button type="button" data-preset="${id}">${text}</button>`).join('');
                raisePanel.hidden = false;
            }
        } else if (view.phase === 'discard') {
            html = this.canDiscard()
                ? `<button class="btn primary wide" data-act="discard"${this.pick ? '' : ' disabled'}>${this.pick ? 'この札を捨てる' : '捨てる札を選んでください'}</button>`
                : label('ほかの人を待っています');
        } else if (view.phase === 'bet') {
            html = label(d.turn === you ? 'あなたの番' : d.turn === null ? '' : `${escapeHtml(d.players[d.turn].name)}の番`);
        }
        $('#actions').innerHTML = html;
        if (!raisePanel.hidden) {
            const lim = this.limits();
            $('#raise-range').value = String(lim.maxTo === lim.minTo ? 100 : Math.round((this.raiseTo - lim.minTo) / (lim.maxTo - lim.minTo) * 100));
            this.paintRaiseButton();
        }
        this.markHint();
    }

    paintRaiseButton() {
        const button = $('#actions [data-act="raise"]');
        const lim = this.limits();
        if (!button || !lim) return;
        const to = this.raiseTo ?? lim.minTo;
        button.innerHTML = to >= lim.maxTo ? `オールイン <b>${to}</b>` : `${lim.currentBet > 0 ? 'レイズ' : 'ベット'} <b>${to}</b>`;
        document.querySelectorAll('#presets button').forEach(b => b.classList.toggle('on', this.presetAmount(b.dataset.preset) === to));
    }

    // ---- ダイアログ ----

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
        const tied = view.winners.length > 1;
        $('#result-title').textContent = you !== null && view.winners.includes(you) ? (tied ? (view.winners.length === players.length ? '引き分け' : '同点で1位') : '優勝！') : tied && view.winners.length === players.length ? '引き分け' : `${view.winners.map(id => players[id].name).join('・')}の勝ち`;
        const variant = variantText(view);
        $('#result-note').textContent = `${endNote(view)}${variant ? `（${variant}）` : ''}`;
        // チップの多い順（同じなら席の順）
        const order = [...players].sort((a, b) => b.chips - a.chips || a.id - b.id);
        let place = 0;
        $('#result-list').innerHTML = order.map((p, i) => {
            if (i === 0 || p.chips !== order[i - 1].chips) place = i + 1;
            const win = view.winners.includes(p.id);
            return `<li class="${win ? 'winner' : ''} ${p.id === you ? 'mine' : ''}">
                <span class="r-place">${place}位</span>
                <span class="r-name">${escapeHtml(p.name)}</span>
                <span class="r-card">${p.chips} チップ</span></li>`;
        }).join('');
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
