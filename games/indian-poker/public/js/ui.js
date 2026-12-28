/**
 * 画面（タイトル・ゲーム・結果・履歴・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 届いたイベントを順に再生して見せる（各イベントには、その時点の全員に見せてよい状態と、見える札が付いている）
 * 自分の札は、ラウンドが終わるまで、ビューに入っていない（裏の「？」で描く）。ほかの人の札は表で描く
 * 自分の操作は、何も再生していないときだけ受け付ける
 * ほかの人の席は、自分の次の席から順に、上に並べる
 */

import { MIN_PLAYERS, MAX_PLAYERS, ROUND_CHOICES, DEFAULT_ROUNDS, READY_MS, normalizeRounds, cardLabel } from './game.js';
import { LEVELS, normalizeLevel, advise, observationFromView, analyzeObservation, PROFILES } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { renderHelpPictures } from './help-pictures.js';
import { cardHtml, backHtml, chipHtml, chipTone, dealerButton } from './art.js';
import { fly, rectOf, reducedMotion } from './animator.js';
import * as Motion from './motion/motion.js';
import { notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'indian-poker';
const SETTINGS_KEY = 'indian-poker.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3'];
// 再生の間（ミリ秒）
const STEP_MS = { deal: 900, action: 620, mine: 260, showdown: 1900, ready: 0, end: 0 };
const POWER_ORDER = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 1];

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const clampCount = (value) => Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, Math.round(Number(value)) || 3));
const round5 = (x) => Math.round(x / 5) * 5;
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = JSON.parse(localStorage.getItem(key) ?? '{}');
        return { level: normalizeLevel(saved.level), count: clampCount(saved.count ?? 3), rounds: normalizeRounds(saved.rounds), odds: saved.odds !== 'off' };
    } catch {
        return { level: 'normal', count: 3, rounds: DEFAULT_ROUNDS, odds: true };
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
    default: return '';
    }
}

// チェックできるときの「フォールド」の2回押し：2回目を待つ時間と、続けざまの押下を数えない時間（ミリ秒）
const FOLD_ARM_MS = 4000;
const FOLD_GUARD_MS = 450;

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
        this.foldArm = null;    // 「フォールド」を1回押した状態
        this.bar = null;        // 持ち時間の、残りを見せる動き
        this.barKey = null;
        this.couldAct = false;
        this.readKey = null;
        this.read = null;       // 自分の札の読み（勝つ確率と、札ごとの見込み）
        this.logLines = [];
        this.logSeen = 0;
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'インディアンポーカー',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 900,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [
                { key: 'rounds', label: 'ラウンド数', options: ROUND_CHOICES.map(n => ({ value: String(n), label: `${n}回` })) },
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
        this.bindStatic();
        $('#title-art').innerHTML = [cardHtml(13, { cls: 'fan-0' }), cardHtml(1, { cls: 'fan-1' }), backHtml({ cls: 'fan-2', mark: true }), cardHtml(7, { cls: 'fan-3' }), cardHtml(4, { cls: 'fan-4' })].join('')
            + `<span class="title-chips" aria-hidden="true">${chipHtml({ tone: 'red' })}${chipHtml({ tone: 'blue' })}${chipHtml({ tone: 'black' })}</span>`
            + '<span class="title-bubble" aria-hidden="true">私の札は？</span>';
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
        this.startGame({ players, options: { rounds: this.settings.rounds }, level: this.settings.level });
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
        this.controller?.stop();
        this.controller = null;
        clearTimeout(this.timer);
        this.timer = null;
        this.queue = [];
        this.disarmFold();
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
        choose('#rounds', 'rounds', normalizeRounds);
        choose('#odds', 'odds', (v) => v === 'on');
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
        $('#again').addEventListener('click', () => {
            if (!this.controller?.isOnline) return this.playAgain();
            $('#result').close();
            this.online.rematch(); // ロビーを出し、ホストの「もう一度」で再戦する
        });
        // 結果の窓は、閉じても（盤を見る・Esc・戻る）、操作の欄から開き直せる
        $('#result-look').addEventListener('click', () => $('#result').close());
        $('#result').addEventListener('close', () => {
            const view = this.view;
            if ($('#result').open || !view || view.phase !== 'end') return;
            this.lookedAt = this.controller;
            this.renderEndActions();
        });
        $('#actions').addEventListener('click', (event) => {
            const act = event.target.closest('[data-end]')?.dataset.end;
            if (act === 'result') $('#result').showModal();
            if (act === 'again') $('#again').click();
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
        $('#hand-info').addEventListener('click', (event) => {
            if (!event.target.closest('[data-act="odds"]')) return;
            this.settings.odds = !this.settings.odds;
            saveSettings(this.settings);
            this.renderHole();
        });
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (!button || button.disabled) return;
            this.act(button.dataset.act, event);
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
            this.setRaise(clamp((this.raiseTo ?? lim.minTo) + Number(button.dataset.step) * this.display.ante, lim.minTo, lim.maxTo));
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
        segment('#rounds', ROUND_CHOICES.map(n => [n, `${n}回`]), this.settings.rounds);
        segment('#level', Object.entries(LEVELS), this.settings.level);
        segment('#odds', [['on', 'あり'], ['off', 'なし']], this.settings.odds ? 'on' : 'off');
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
        const minTo = Math.min(Math.max(d.currentBet + d.minRaise, d.ante), maxTo);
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

    // 1回目を押したときの場面。回や手番が変わったら、押していない状態に戻す
    foldKey() {
        const view = this.view;
        return `${view.round}/${view.turn}/${view.history.length}`;
    }

    foldArmed() {
        if (this.foldArm && (!this.canAct() || this.foldArm.key !== this.foldKey())) this.disarmFold();
        return !!this.foldArm;
    }

    armFold() {
        const timer = setTimeout(() => {
            this.foldArm = null;
            this.renderActions();
        }, FOLD_ARM_MS);
        this.foldArm = { key: this.foldKey(), at: performance.now(), timer };
        this.renderActions();
    }

    disarmFold() {
        clearTimeout(this.foldArm?.timer);
        this.foldArm = null;
    }

    act(type, event) {
        if (type === 'ready') {
            if (!this.canReady()) return;
            this.hint = null;
            music.play('select');
            this.controller?.send({ type: 'ready' });
            return;
        }
        if (!this.canAct()) return;
        const lim = this.limits();
        // 払わずに残れるのに降りるのは取り消せないので、2回押して決める
        if (type === 'fold' && lim.canCheck) {
            if (!this.foldArmed()) {
                this.armFold();
                // キーボードで押したときは、描き直したボタンにフォーカスを戻す（detail はキーボードだと 0）
                if (event?.detail === 0) $('#actions [data-act="fold"]')?.focus();
                return;
            }
            if (event?.detail > 0 && performance.now() - this.foldArm.at < FOLD_GUARD_MS) return;
        }
        this.disarmFold();
        this.hint = null;
        if (type === 'fold') music.play('cancel');
        else if (type === 'check') music.play('select');
        else music.play('place');
        if (type === 'raise') {
            const to = this.raiseTo ?? lim.minTo;
            this.controller?.send(to >= lim.maxTo ? { type: 'allin' } : { type: 'raise', amount: to });
        } else {
            this.controller?.send({ type });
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

    // イベントの状態に、見える札を足す（自分の札は、開くまで入っていない）
    withState(event) {
        return { ...structuredClone(event.state), you: this.view.you, cards: [...event.cards], history: structuredClone(event.state.history) };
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
        case 'showdown': {
            this.flipMine();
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
        case 'showdown': {
            if (you === null) return music.play('notify');
            const won = event.state.result?.payouts[you] ?? 0;
            const put = event.state.players[you].total;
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

    showHint() {
        if (this.controller?.isOnline || (!this.canAct() && !this.canReady())) return;
        const advice = advise(this.controller.game, this.view.you);
        if (!advice?.command) return;
        music.play('select');
        this.hint = { at: this.controller.game.commands.length, advice };
        if (advice.command.type === 'raise') this.setRaise(advice.command.amount);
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
        case 'ready': return '次のラウンドへ';
        default: return '';
        }
    }

    // おすすめの動きのボタンに .recommended を付け、理由を出す。操作したら消す
    markHint() {
        const can = this.canAct() || this.canReady();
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

    // 配った札を、順に置く
    dealIn() {
        if (reducedMotion()) return;
        document.querySelectorAll('#hole-cards .card').forEach((el, i) => {
            el.animate([{ transform: 'translateY(-30px)', opacity: 0 }, { transform: 'none', opacity: 1 }],
                { duration: Motion.ms(260), delay: Motion.ms(i * 120), easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' });
        });
        document.querySelectorAll('.seat .s-card .card').forEach((el, i) => {
            el.animate([{ transform: 'translateY(-14px)', opacity: 0 }, { transform: 'none', opacity: 1 }],
                { duration: Motion.ms(220), delay: Motion.ms(i * 80), easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' });
        });
    }

    // 札が開いたとき、自分の札をめくって見せる
    flipMine() {
        if (reducedMotion()) return;
        document.querySelectorAll('#hole-cards .card').forEach(el => {
            el.animate([{ transform: 'rotateY(90deg) scale(.85)', opacity: 0.2 }, { transform: 'none', opacity: 1 }],
                { duration: Motion.ms(420), easing: 'ease-out', fill: 'backwards' });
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
        const can = this.canAct();
        if (can && !this.couldAct) music.play('turn', { delay: 0.15 });
        this.couldAct = can;
        // 持ち時間の棒（オンライン対戦：期限があるときだけ）。同じ場面では1回だけ始める
        const key = view.deadline === null || view.deadline === undefined ? null : `${view.round}:${view.phase}:${view.logCount}`;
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
        $('#mode-info').innerHTML = `<span>第${d.round}/${d.maxRounds}回</span><small>アンティ ${d.ante}</small>`;
        this.renderSeats();
        this.renderTable();
        this.renderMe();
        this.renderHole();
        this.renderActions();
    }

    // 勝った席（ラウンドの結果が出ているとき）
    winnerSeats() {
        const d = this.display;
        return d.phase !== 'bet' && d.result ? new Set(d.result.winners) : new Set();
    }

    tagsHtml(d, p) {
        return p.id === d.dealer ? dealerButton() : '';
    }

    seatHtml(d, p, winners) {
        const active = d.phase === 'bet' && d.turn === p.id;
        const card = d.cards[p.id];
        let cardHtmlText = '';
        if (card) cardHtmlText = cardHtml(card, { cls: `${winners.has(p.id) ? 'use' : d.phase !== 'bet' && d.result && !winners.has(p.id) ? 'dim' : ''} ${p.folded ? 'fallen' : ''}` });
        let status = '';
        if (p.out) status = '脱落';
        else if (p.allIn && p.inHand) status = 'オールイン';
        else status = lastText(p.last);
        const gain = d.phase !== 'bet' && d.result && d.result.payouts[p.id] > 0 ? `<span class="gain">+${d.result.payouts[p.id]}</span>` : '';
        const bet = d.phase === 'bet' && p.bet > 0 ? `<span class="bet">${chipHtml({ tone: chipTone(p.bet) })}${p.bet}</span>` : '';
        const thinking = active ? '<span class="thinking" aria-label="考えています"><i></i><i></i><i></i></span>' : '';
        return `<div class="seat ${active ? 'active' : ''} ${p.folded && !p.out ? 'folded' : ''} ${p.out ? 'out' : ''} ${gain ? 'winner' : ''}" data-seat="${p.id}">
            <div class="s-head"><span class="s-name">${escapeHtml(p.name)}</span>${this.tagsHtml(d, p)}${thinking}</div>
            <div class="s-row"><span class="s-card">${cardHtmlText}</span><span class="s-chips"><b>${p.chips}</b></span></div>
            <div class="s-foot"><span class="s-status">${escapeHtml(status)}</span>${gain || bet}</div>
        </div>`;
    }

    renderSeats() {
        const d = this.display;
        const you = this.view.you ?? 0;
        const count = d.players.length;
        const skip = this.view.you === null ? 0 : 1;
        const winners = this.winnerSeats();
        const others = Array.from({ length: count - skip }, (_, i) => d.players[(you + i + skip) % count]);
        $('#seats').dataset.count = String(others.length);
        $('#seats').innerHTML = others.map(p => this.seatHtml(d, p, winners)).join('');
    }

    // 卓：ポット・今の状況
    renderTable() {
        const d = this.display;
        if (!d) return;
        $('#pot').innerHTML = `${chipHtml({ tone: 'black' })}ポット <b>${d.pot}</b>`;
        $('#street').textContent = d.phase === 'end' ? '終了' : d.phase === 'showdown' ? '結果' : '賭け';
        $('#message').innerHTML = this.messageHtml(d);
        this.markHint();
    }

    messageHtml(d) {
        const you = this.view.you;
        const name = (seat) => (seat === you ? '<b class="you">あなた</b>' : `<b>${escapeHtml(d.players[seat].name)}</b>`);
        const label = (seat) => (d.cards[seat] ? cardLabel(d.cards[seat]) : '');
        if (d.phase === 'end') return `<div class="msg-title">${d.winners.map(name).join('・')}の勝ち</div>`;
        if (d.phase === 'showdown' && d.result) {
            const r = d.result;
            const mine = you !== null && d.cards[you] ? `<div class="msg-pot">あなたの札は <b class="you">${cardLabel(d.cards[you])}</b> でした</div>` : '';
            if (r.uncontested) return `<div class="msg-title">${name(r.winners[0])}が、ほかの全員が降りて <b>${r.pots[0].amount}</b> を獲得</div>${mine}`;
            const pots = (i) => (r.pots.length === 1 ? 'ポット' : i === 0 ? 'メインポット' : `サイドポット${i}`);
            return r.pots.map((pot, i) => `<div class="msg-pot">${pots(i)} ${pot.amount}：${pot.winners.map(seat => `${name(seat)}（${label(seat)}）`).join('・')}${pot.winners.length > 1 ? 'で分ける' : ''}</div>`).join('') + mine;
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
        const status = me.out ? '脱落' : me.allIn && me.inHand ? 'オールイン' : lastText(me.last);
        const gain = d.phase !== 'bet' && d.result && d.result.payouts[you] > 0 ? `<span class="gain">+${d.result.payouts[you]}</span>` : '';
        const bet = d.phase === 'bet' && me.bet > 0 ? `<span class="bet">${chipHtml({ tone: chipTone(me.bet) })}${me.bet}</span>` : '';
        $('#me').className = `me ${active ? 'active' : ''} ${me.folded ? 'folded' : ''} ${gain ? 'winner' : ''}`;
        $('#me').innerHTML = `<span class="me-name">${escapeHtml(me.name)}</span>${this.tagsHtml(d, me)}<span class="s-status">${escapeHtml(status)}</span>${gain || bet}<span class="me-chips">チップ <b>${me.chips}</b></span>`;
    }

    // 自分の札の読み（勝つ確率と、札ごとの見込み）。見えている札と、これまでの動きだけから、ヒントと同じ考え方で出す
    readOf(d) {
        const me = d.players[this.view.you];
        if (d.revealed || me.folded || me.out || d.phase !== 'bet') return null;
        const key = `${d.cards.join(',')}|${d.history.length}|${d.round}`;
        if (this.readKey !== key) {
            this.readKey = key;
            this.read = analyzeObservation(observationFromView({ you: this.view.you, cards: d.cards, players: d.players, history: d.history }), PROFILES.hint.evidence, PROFILES.hint.model);
        }
        return this.read;
    }

    // 自分の札（額に付けた札。開くまでは裏の？）と、読み
    renderHole() {
        const d = this.display;
        if (!d) return;
        const you = this.view.you;
        const me = this.me() ? d.players[you] : null;
        const card = me ? d.cards[you] : null;
        const hasCard = !!me && !me.out && (d.revealed ? !!card : true);
        $('#hole-cards').className = `hole-cards ${me?.folded && !d.revealed ? 'folded' : ''}`;
        if (!hasCard) {
            $('#hole-cards').innerHTML = '';
            $('#hand-info').innerHTML = me?.out ? '<div class="hand-name muted">チップがなくなりました（観戦）</div>' : '';
            return;
        }
        const winners = this.winnerSeats();
        $('#hole-cards').innerHTML = d.revealed && card
            ? cardHtml(card, { cls: winners.has(you) ? 'use' : d.result && !winners.has(you) ? 'dim' : '' })
            : backHtml({ mark: true });
        const name = d.revealed && card ? cardLabel(card) : '？';
        const sub = d.revealed ? 'あなたの札' : 'あなたの札（自分には見えません）';
        let readHtml = '';
        const read = this.settings.odds ? this.readOf(d) : null;
        if (read) {
            const percent = Math.round(read.equity * 100);
            const top = Math.max(...read.post);
            const bars = POWER_ORDER.map(r => `<i title="${cardLabel(r)}" style="height:${Math.max(6, Math.round((read.post[r] / top) * 100))}%"></i>`).join('');
            readHtml = `<div class="equity" aria-label="勝つ確率の目安 ${percent}%"><span>勝つ確率の目安</span><b>${percent}%</b><span class="equity-bar"><i style="width:${percent}%"></i></span></div>
                <div class="guess" role="img" aria-label="自分の札の読み（弱い順に 2 から A まで）"><span class="guess-bars">${bars}</span><span class="guess-axis"><small>2</small><small>弱い ← 読み → 強い</small><small>A</small></span></div>`;
        }
        $('#hand-info').innerHTML = `<div class="hand-name"><span>${sub}</span><b>${escapeHtml(name)}</b></div>${readHtml}
            <button type="button" class="odds-toggle" data-act="odds" aria-pressed="${this.settings.odds}">札の読み ${this.settings.odds ? 'ON' : 'OFF'}</button>`;
    }

    // 賭け金のボタンと、上げる額の選び方
    // 終局して結果の窓を閉じたあと（盤を見る）は、操作の欄に「結果」と「もう一度」を出す。出したら true
    renderEndActions() {
        const view = this.view;
        if (!view || view.phase !== 'end') {
            this.lookedAt = null;
            return false;
        }
        if (!this.lookedAt || this.lookedAt !== this.controller) return false;
        const again = view.you === null ? '' : '<button type="button" class="btn primary small" data-end="again">もう一度</button>';
        $('#actions').innerHTML = `<span class="end-actions"><button type="button" class="btn secondary small" data-end="result">結果</button>${again}</span>`;
        return true;
    }

    renderActions() {
        if (this.renderEndActions()) return;
        const view = this.view;
        const d = this.display;
        if (!view || !d) return;
        const you = view.you;
        const label = (text) => `<span class="act-label muted">${text}</span>`;
        const raisePanel = $('#raise-panel');
        raisePanel.hidden = true;
        let html = '';
        const armed = this.foldArmed(); // できなくなったら、ここで戻る
        const me = you === null ? null : d.players[you];
        if (you === null) html = label(view.phase === 'end' ? '終わりました' : '観戦しています');
        else if (view.phase === 'end') html = label('終わりました');
        else if (me.out) html = label(view.phase === 'showdown' ? 'ほかの人を待っています' : '観戦しています');
        else if (view.phase === 'showdown') {
            html = this.canReady()
                ? `<button class="btn primary wide" data-act="ready">${view.final ? '結果を見る' : '次のラウンドへ'}</button>`
                : label(me.ready ? 'ほかの人を待っています' : '');
        } else if (this.canAct()) {
            const lim = this.limits();
            this.raiseTo = lim.canRaise ? clamp(this.raiseTo ?? lim.minTo, lim.minTo, lim.maxTo) : null;
            const call = lim.toCall > 0
                ? `<button class="btn secondary" data-act="call">コール <b>${lim.toCall}</b>${lim.toCall >= me.chips ? '<small>全部</small>' : ''}</button>`
                : '<button class="btn secondary" data-act="check">チェック</button>';
            const raise = lim.canRaise ? '<button class="btn primary" data-act="raise"></button>' : '';
            const fold = armed && lim.canCheck;
            html = `<button class="btn danger${fold ? ' armed' : ''}" data-act="fold">${fold ? 'もう一度で降りる' : 'フォールド'}</button>${call}${raise}`;
            if (lim.canRaise) {
                const presets = [['min', '最小'], ['half', '½'], ['three', '¾'], ['pot', 'ポット'], ['allin', 'オールイン']];
                $('#presets').innerHTML = presets.map(([id, text]) => `<button type="button" data-preset="${id}">${text}</button>`).join('');
                raisePanel.hidden = false;
            }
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

    // 終わった理由。決めた回の前に、自分のチップがなくなって終わったときは、そう書く
    // （人が複数のオンライン対戦で、先に脱落して、あとで残り1人になったときは、ふつうの文）
    resultNote(view) {
        const me = view.you === null ? null : view.players[view.you];
        const alone = view.players.filter(p => !p.isCPU).length === 1;
        const busted = !!me?.out && view.round < view.maxRounds && (alone || view.players.filter(p => !p.out).length > 1);
        return busted ? `あなたのチップがなくなったので、${view.round}ラウンドで終了です。チップがいちばん多い人の勝ちです`
            : `${view.round}ラウンドを戦って、チップがいちばん多い人の勝ちです`;
    }

    showResult() {
        if (this.lookedAt && this.lookedAt === this.controller) return; // 盤を見ている間は、出し直さない
        const view = this.view;
        this.recordLocalResult(view);
        if ($('#result').open) return;
        const you = view.you;
        const players = view.players;
        const first = view.winners[0];
        const tied = view.winners.length > 1;
        $('#result-title').textContent = you !== null && view.winners.includes(you) ? (tied ? (view.winners.length === players.length ? '引き分け' : '同点で1位') : '優勝！') : tied && view.winners.length === players.length ? '引き分け' : `${view.winners.map(id => players[id].name).join('・')}の勝ち`;
        $('#result-note').textContent = this.resultNote(view);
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
