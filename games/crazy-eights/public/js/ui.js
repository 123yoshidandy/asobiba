/**
 * 画面（タイトル・ゲーム・結果・履歴・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 届いたイベントを順に再生して見せる（各イベントには、その時点の全員に見せてよい状態と、自分の手札が付いている）
 * ほかの人の席は、自分の次の席から順に、上に左から並べる
 */

import { MIN_PLAYERS, MAX_PLAYERS, ROUND_CHOICES, SUITS, normalizeRounds, isWild, suitOf, SUIT_NAMES, EXCHANGE, rankOf } from './game.js';
import { LEVELS, normalizeLevel, suggest } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { renderHelpPictures } from './help-pictures.js';
import { playableHint, drawnPasses } from './game-view.js';
import { symbolsSvg, cardHtml, backHtml, suitIcon } from './art.js';
import { fly, rectOf, reducedMotion } from './animator.js';
import * as Motion from './motion/motion.js';
import { RoundRecap } from './round-recap.js';
import { notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'crazy-eights';
const SETTINGS_KEY = 'crazy-eights.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3'];
// 再生の間（ミリ秒）
const STEP_MS = { deal: 900, play: 560, draw: 560, pass: 420, skip: 700, reshuffle: 800, roundEnd: 4200, end: 300, swap: 1300 };
const HOLD = -1;       // 局の結果を、押されるまで出したままにする印（タイマーの代わりに timer に入れる）
const AUTO_MS = 650;   // 出せる札がなく、引くだけのとき、自動で引くまでの間

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const clampCount = (value) => Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, Math.round(Number(value)) || 4));

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = JSON.parse(localStorage.getItem(key) ?? '{}');
        return { level: normalizeLevel(saved.level), count: clampCount(saved.count ?? 4), rounds: normalizeRounds(saved.rounds), stack: saved.stack === true, swap: saved.swap === true };
    } catch {
        return { level: 'normal', count: 4, rounds: 3, stack: false, swap: false };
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
        this.sel = null;        // 出すために選んだ手札
        this.more = [];         // 重ねて出すために選んだ、同じ数字の札（選んだ順。最後が一番上）
        this.fresh = null;      // 引いたばかりの札（しばらく印を付ける）
        this.hint = null;
        this.logLines = [];
        this.logSeen = 0;
        this.couldAct = false;
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: '8切り',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 1100,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [
                { key: 'rounds', label: '局数', options: ROUND_CHOICES.map(n => ({ value: String(n), label: `${n}局戦` })) },
                { key: 'stack', label: '重ねて出す', options: [{ value: 'off', label: 'なし' }, { value: 'on', label: 'あり' }] },
                { key: 'swap', label: '手札の交換', options: [{ value: 'off', label: 'なし' }, { value: 'on', label: '7と10' }] },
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
        this.recap = new RoundRecap({ key: `${GAME}.recap`, anchor: () => $('#seats'), dialog: $('#log-dialog'), open: () => $('#open-log').click() });
        $('#title-art').innerHTML = ['8S', '8H', 'KC', '8D', '8C'].map((card, i) => cardHtml(card, { cls: `fan-${i}` })).join('');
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
        this.recap.reset();
        this.hint = null;
        this.sel = null;
        this.fresh = null;
        this.queue = [];
        this.couldAct = false;
        this.logLines = [];
        this.logSeen = 0;
        this.view = this.controller.getView();
        this.collectLogs();
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        const events = this.view.events;
        if (events[0]?.type === 'deal' && events.every(e => e.type !== 'play' && e.type !== 'draw')) {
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
        this.startGame({ players, options: { rounds: this.settings.rounds, ...(this.settings.stack && { stack: true }), ...(this.settings.swap && { swap: true }) }, level: this.settings.level });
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
        this.recap?.reset();
        this.controller?.stop();
        this.controller = null;
        clearTimeout(this.timer);
        clearTimeout(this.autoTimer);
        this.timer = null;
        this.autoTimer = null;
        this.queue = [];
        $('#banner').hidden = true;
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
        choose('#stack', 'stack', (v) => v === 'on');
        choose('#swap', 'swap', (v) => v === 'on');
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
        $('#banner').addEventListener('click', () => this.skipWait());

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
        $('#draw-pile').addEventListener('click', () => this.tapDrawPile());
        window.addEventListener('resize', () => splitFan($('#hand')));
        $('#hand').addEventListener('click', (event) => {
            const card = event.target.closest('.card[data-card]');
            if (card) this.tapCard(card.dataset.card);
        });
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (!button || button.disabled) return;
            if (button.dataset.act === 'play') this.playSelected(null);
            if (button.dataset.act === 'suit') this.playSelected(button.dataset.suit);
            if (button.dataset.act === 'target') this.playSelected(null, Number(button.dataset.seat));
            if (button.dataset.act === 'pass') this.pass();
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
        segment('#rounds', ROUND_CHOICES.map(n => [n, `${n}局戦`]), this.settings.rounds);
        segment('#stack', [['off', 'なし'], ['on', 'あり']], this.settings.stack ? 'on' : 'off');
        segment('#swap', [['off', 'なし'], ['on', '7と10']], this.settings.swap ? 'on' : 'off');
        segment('#level', Object.entries(LEVELS), this.settings.level);
    }

    // ---- 操作 ----

    idle() {
        return this.queue.length === 0 && this.timer === null && !this.stepping;
    }

    // 今、自分が操作できるか（再生が終わっていて、自分の番）
    canAct() {
        const view = this.view;
        return !!view && this.idle() && view.phase === 'play' && view.you !== null && view.turn === view.you;
    }

    legal() {
        return this.canAct() ? this.view.playable : [];
    }

    // 引ける（この番にまだ引いていない。出せる札があっても引ける）
    canDraw() {
        const view = this.view;
        return this.canAct() && !view.drew && (view.drawCount > 0 || view.discardCount > 1);
    }

    // 引くだけが、できること（出せる札がなく、引ける）
    mustDraw() {
        return this.canDraw() && this.view.playable.length === 0;
    }

    // 札を押す：出せる札なら選ぶ。選んだ札をもう一度押したら出す（8は、スートのボタンで決める）
    tapCard(card) {
        if (!this.canAct()) return;
        // 重ねて出す：選んだ札と同じ数字の札は、足したり外したりする
        if (this.view.stack && this.sel !== null && card !== this.sel && this.view.hand.includes(card) && rankOf(card) === rankOf(this.sel)) {
            music.play('select');
            this.more = this.more.includes(card) ? this.more.filter(c => c !== card) : [...this.more, card];
            this.renderHand();
            this.renderTable();
            this.renderHand();
            this.renderActions();
            return;
        }
        if (!this.legal().includes(card)) {
            if (this.view.hand.includes(card)) {
                music.play('error');
                this.toast(playableHint(this.view.top, this.view.suit));
            }
            return;
        }
        const choosing = isWild(card) || this.needsTarget(card); // スートや相手を、ボタンで決める札
        if (this.sel === card && !choosing) return this.playSelected(null);
        music.play('select');
        this.sel = this.sel === card ? null : card;
        this.more = [];
        this.renderHand();
        this.renderTable();
        this.renderHand();
        this.renderActions();
    }

    // この札を出すと、交換する相手を選ぶ必要があるか（出して手札がなくなるなら要らない）
    needsTarget(card) {
        const count = card === this.sel ? this.more.length + 1 : 1;
        return !!this.view.swap && card !== null && rankOf(card) === EXCHANGE && this.view.hand.length > count;
    }

    playSelected(suit, target = null) {
        const card = this.sel;
        if (!this.canAct() || card === null || !this.legal().includes(card)) return;
        if (isWild(card) && !SUITS.includes(suit)) return;
        const needs = this.needsTarget(card);
        if (needs && target === null) return;
        const more = [...this.more];
        this.sel = null;
        this.more = [];
        this.hint = null;
        this.controller?.send({ type: 'play', card, suit: isWild(card) ? suit : null, ...(more.length && { more }), ...(needs && { target }) });
    }

    tapDrawPile() {
        if (this.canDraw()) return this.draw();
        if (!this.canAct()) return;
        music.play('error');
        this.toast(this.view.drew ? '山札から引くのは、1回だけです' : '山札がありません');
    }

    draw() {
        if (!this.canDraw()) return;
        clearTimeout(this.autoTimer);
        this.autoTimer = null;
        this.hint = null;
        this.sel = null;
        this.controller?.send({ type: 'draw' });
    }

    pass() {
        if (!this.canAct() || !this.view.drew) return;
        this.sel = null;
        this.hint = null;
        this.controller?.send({ type: 'pass' });
    }

    // ---- 再生 ----

    onUpdate() {
        if (!this.controller) return;
        this.view = this.controller.getView();
        // 結果の窓が出る前に戻っても残るように、終局を受け取った時点で記録する
        this.recordLocalResult(this.view);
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

    // delay ミリ秒の間を置いて、次のイベントへ。delay が null なら、押されるまで待つ
    pumpAfter(delay) {
        if (delay === null) {
            this.timer = HOLD;
            return;
        }
        const wait = delay;
        if (wait === 0) return this.pump();
        Motion.read(delay);
        clearTimeout(this.timer);
        this.timer = setTimeout(() => this.pump(), wait);
    }

    // 局の結果を読んでいる間に押されたら、次へ進む
    skipWait() {
        if ($('#banner').hidden) return;
        $('#banner').hidden = true;
        if (this.timer === null) return;
        clearTimeout(this.timer);
        this.pump();
    }

    fromView(view) {
        return structuredClone(view);
    }

    // イベントの状態に、自分の手札を足す
    withState(event) {
        return { ...structuredClone(event.state), you: this.view.you, hand: [...event.hand], discards: this.view.discards, lacks: this.view.lacks };
    }

    // イベントを display に当てて描く。次までの間（ミリ秒）を返す
    step(event) {
        this.playSound(event);
        switch (event.type) {
        case 'deal':
            $('#banner').hidden = true; // 前の局の結果の帯
            this.display = this.withState(event);
            this.sel = null;
            this.render();
            this.dealIn();
            return STEP_MS.deal;
        case 'play': return this.stepPlay(event);
        case 'draw': return this.stepDraw(event);
        case 'exchange':
        case 'rotate': return this.stepSwap(event);
        case 'pass':
            this.display = this.withState(event);
            this.render();
            if (event.seat !== this.view.you) this.toast(`${this.display.players[event.seat].name}はパス`);
            return STEP_MS.pass;
        case 'skip':
            this.display = this.withState(event);
            this.render();
            this.toast(`${this.display.players[event.seat].name}は出せる札も引く札もなく、パス`);
            return STEP_MS.skip;
        case 'reshuffle':
            this.display = this.withState(event);
            this.render();
            this.toast('山札がなくなったので、場の札を切り直しました');
            return STEP_MS.reshuffle;
        case 'roundEnd':
            this.display = this.withState(event);
            this.render();
            return this.showBanner(event);
        case 'end':
            this.display = this.withState(event);
            this.render();
            return STEP_MS.end;
        default:
            return 0;
        }
    }

    // 出す：札を、手札（かほかの人の席）から場へ飛ばす。8なら、決めたスートを知らせる
    stepPlay(event) {
        const you = this.view.you;
        const { seat, card } = event;
        const from = rectOf(seat === you ? this.handCard(card) : this.seatEl(seat));
        this.display = this.withState(event);
        if (seat === you) this.sel = null;
        this.render();
        const top = $('#discard .card');
        const to = rectOf(top);
        fly(cardHtml(card), from, to, { hide: top, size: to });
        if (isWild(card)) {
            this.bump($('#discard .suit-chip'));
            if (seat !== you) this.toast(`${this.display.players[seat].name}が8を出して、${SUIT_NAMES[event.suit]}にしました`);
        }
        event.out && this.bump(this.seatEl(seat));
        return STEP_MS.play;
    }

    // 手札の交換：新しい手札を配り直すように見せて、知らせる
    stepSwap(event) {
        const you = this.view.you;
        this.display = this.withState(event);
        this.sel = null;
        this.more = [];
        this.fresh = null;
        this.render();
        const name = (seat) => (seat === you ? 'あなた' : this.display.players[seat].name);
        this.toast(event.type === 'rotate' ? '全員が手札を次の人へ回しました' : `${name(event.seat)}と${name(event.target)}が手札を交換しました`);
        if (event.type === 'rotate' || event.seat === you || event.target === you) this.dealIn();
        return STEP_MS.swap;
    }

    // 引く：山札から、引いた人へ。自分が引いた札は表のまま、手札の行き先へ
    stepDraw(event) {
        const you = this.view.you;
        const { seat, card } = event;
        const from = rectOf($('#draw-pile .card') ?? $('#draw-pile'));
        this.display = this.withState(event);
        this.fresh = seat === you ? card : this.fresh;
        this.render();
        if (seat === you && drawnPasses(event)) this.toast('出せる札がないので、次の人の番です');
        if (seat === you && card) {
            const target = this.handCard(card);
            fly(cardHtml(card), from, rectOf(target), { hide: target, size: rectOf(target) });
        } else {
            const to = rectOf(this.seatEl(seat));
            fly(backHtml(), from, to, { size: from });
        }
        return STEP_MS.draw;
    }

    // 出来事の音。自分の操作は place・draw、ほかの人の手は notify
    playSound(event) {
        const you = this.view.you;
        switch (event.type) {
        case 'deal':
        case 'exchange':
        case 'rotate':
        case 'reshuffle': return music.play('shuffle');
        case 'play': return music.play(event.seat === you ? 'place' : 'notify');
        case 'draw': return event.seat === you ? music.play('draw') : undefined;
        case 'roundEnd':
            if (this.display?.rounds === 1) return undefined;
            return music.play(event.winners.includes(you) ? 'gain' : 'pay');
        case 'end':
            if (you === null) return music.play('notify');
            if (event.winners.length === this.view.players.length) return music.play('notify');
            return music.play(event.winners.includes(you) ? 'win' : 'lose');
        }
        return undefined;
    }

    // ---- ヒント ----

    showHint() {
        if (!this.canAct() || this.controller?.isOnline) return;
        const command = suggest(this.controller.game, this.view.you);
        if (!command) return;
        music.play('select');
        this.hint = { at: this.view.logCount, command };
        if (command.type === 'play') {
            this.sel = command.card;
            this.more = [...(command.more ?? [])];
        }
        this.renderHand();
        this.renderTable();
        this.renderHand();
        this.renderActions();
        this.markHint();
    }

    // おすすめの札・スートのボタン・山札・パスに .recommended を付ける。操作したら消える
    markHint() {
        const can = this.canAct();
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
            [command.card, ...(command.more ?? [])].forEach(card => this.handCard(card)?.classList.add('recommended'));
            if (command.target !== undefined) $(`#actions [data-seat="${command.target}"]`)?.classList.add('recommended');
            else if (command.suit) $(`#actions [data-suit="${command.suit}"]`)?.classList.add('recommended');
            else $('#actions [data-act="play"]')?.classList.add('recommended');
        }
        if (command.type === 'draw') $('#draw-pile')?.classList.add('recommended');
        if (command.type === 'pass') $('#actions [data-act="pass"]')?.classList.add('recommended');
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
                { duration: Motion.ms(260), delay: Motion.ms(i * 40), easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' });
        });
    }

    bump(el) {
        if (!el || reducedMotion()) return;
        el.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.1)', offset: 0.4 }, { transform: 'scale(1)' }], { duration: Motion.ms(320), delay: Motion.ms(200) });
    }

    // 再生が終わったあと：選んでいた札を、今できることに合わせる。終わっていれば結果を出す
    afterIdle() {
        const view = this.view;
        if (!this.legal().includes(this.sel)) this.sel = null;
        this.renderHand();
        this.renderTable();
        this.renderActions();
        const can = this.canAct();
        if (can && !this.couldAct) music.play('turn', { delay: 0.15 });
        this.couldAct = can;
        clearTimeout(this.autoTimer);
        this.autoTimer = null;
        // 出せる札がなく、山札から引くだけなら、自動で引く（出せる札があるときは、自分で選ぶ）
        if (this.mustDraw()) {
            const key = view.logCount;
            this.autoTimer = setTimeout(() => {
                this.autoTimer = null;
                if (!this.controller || this.view.logCount !== key || !this.mustDraw()) return;
                this.draw();
            }, AUTO_MS);
        }
        if (view.phase === 'end' && this.idle() && !$('#result').open) this.showResult();
    }

    // ---- 描く ----

    render() {
        if (!this.display) return;
        const d = this.display;
        $('#mode-info').textContent = d.rounds > 1 ? `第${d.round + 1}局 / ${d.rounds}局` : '1局戦';
        this.renderSeats();
        this.renderTable();
        this.renderMe();
        this.renderHand();
        this.renderTable();
        this.renderHand();
        this.renderActions();
    }

    // 席の残りの枚数と、点の合計（局数が2以上のとき）
    infoHtml(p) {
        const d = this.display;
        const total = d.rounds > 1 ? `<span class="total">計<b>${p.total}</b>点</span>` : '';
        return `<span class="mini-back" aria-hidden="true"></span><span class="count"><b>${p.count}</b>枚</span>${total}`;
    }

    renderSeats() {
        const d = this.display;
        const you = this.view.you;
        const count = d.players.length;
        const first = you === null ? 0 : you + 1;
        const others = Array.from({ length: you === null ? count : count - 1 }, (_, i) => d.players[(first + i) % count]);
        $('#seats').innerHTML = others.map(p => {
            const active = d.phase === 'play' && d.turn === p.id;
            return `<div class="seat ${active ? 'active' : ''}" data-seat="${p.id}">
                <div class="s-head"><span class="s-name">${escapeHtml(p.name)}</span>${active ? '<span class="thinking" aria-label="考えています"><i></i><i></i><i></i></span>' : ''}</div>
                <div class="s-info">${this.infoHtml(p)}</div>
            </div>`;
        }).join('');
    }

    // 場：山札と、場の札（宣言されたスートの印つき）。今何をするかの案内
    renderTable() {
        const d = this.display;
        if (!d) return;
        const view = this.view;
        const settled = this.idle();
        const draw = $('#draw-pile');
        draw.innerHTML = `${d.drawCount > 0 ? backHtml() : '<span class="pile-empty"></span>'}<span class="pile-count">山札 <b>${d.drawCount}</b></span>`;
        draw.classList.toggle('can', settled && this.canDraw());
        $('#discard').innerHTML = `${d.top ? cardHtml(d.top, { cls: 'top-card' }) : ''}
            <span class="suit-chip" aria-label="場のスート ${SUIT_NAMES[d.suit] ?? ''}">${d.suit ? suitIcon(d.suit) : ''}<b>${d.suit ? SUIT_NAMES[d.suit] : ''}</b></span>`;
        const you = view.you;
        const name = (seat) => (seat === you ? '<b class="you">あなた</b>' : `<b>${escapeHtml(d.players[seat].name)}</b>`);
        let text = '';
        if (d.phase === 'end') text = '終わり';
        else if (d.turn === null) text = '札を配っています';
        else if (settled && this.canAct()) {
            if (this.sel !== null && this.needsTarget(this.sel)) text = '手札を交換する相手を選びます';
            else if (this.sel !== null && view.stack && view.hand.some(c => c !== this.sel && rankOf(c) === rankOf(this.sel))) text = '同じ数字は重ねて出せます（最後に選んだ札が上）';
            else if (view.drew) text = '出せる札があります。出すか、パスします';
            else if (view.playable.length === 0) text = view.drawCount > 0 || view.discardCount > 1 ? '出せる札がありません。山札から引きます' : '出せる札がありません';
            else text = this.canDraw() ? '札を出すか、山札から引きます' : '同じスートか同じ数字の札を出します';
        } else text = `${name(d.turn)}の番`;
        $('#stage-title').innerHTML = text;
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
        $('#me').className = `me ${d.phase === 'play' && d.turn === you ? 'active' : ''}`;
        $('#me').innerHTML = `<span class="me-name">${escapeHtml(me.name)}</span><span class="s-info">${this.infoHtml(me)}</span>`;
    }

    renderHand() {
        const d = this.display;
        if (!d) return;
        const hand = d.hand;
        const legal = this.idle() ? this.legal() : [];
        const acting = this.idle() && this.canAct();
        if (this.sel !== null && !hand.includes(this.sel)) this.sel = null;
        this.more = this.sel === null ? [] : this.more.filter(card => hand.includes(card) && rankOf(card) === rankOf(this.sel));
        const fan = $('#hand');
        const scrolled = fan.scrollTop; // 描き直しても、送った位置を保つ
        fan.style.setProperty('--n', hand.length);
        fan.innerHTML = hand.map(card => {
            const ok = legal.includes(card);
            const picked = card === this.sel || this.more.includes(card);
            const addable = acting && !!this.view.stack && this.sel !== null && rankOf(card) === rankOf(this.sel);
            const cls = [ok ? 'playable' : '', acting && !ok && !addable ? 'dim' : '', picked ? 'picked' : '', card === this.fresh ? 'fresh' : ''].join(' ');
            return cardHtml(card, { cls, attrs: `role="button" ${acting && !ok && !addable ? 'aria-disabled="true"' : ''}` });
        }).join('');
        splitFan(fan);
        fan.scrollTop = scrolled;
        this.markHint();
    }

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
        if (this.view) this.recap.update({ lines: this.logLines, total: this.view.logCount, names: this.view.players.map(p => p.name), you: this.view.you, myTurn: this.canAct() });
        if (this.renderEndActions()) return;
        const view = this.view;
        const d = this.display;
        if (!view || !d) return;
        const you = view.you;
        let html = '';
        if (view.phase === 'play' && you !== null) {
            if (this.idle() && this.canAct()) {
                const card = this.sel;
                if (card !== null && isWild(card)) {
                    html = SUITS.map(suit => `<button type="button" class="suit-btn" data-act="suit" data-suit="${suit}" aria-label="${SUIT_NAMES[suit]}にする">${suitIcon(suit)}<span>${SUIT_NAMES[suit]}</span></button>`).join('');
                } else if (card !== null && this.needsTarget(card)) {
                    html = view.players.filter(p => p.id !== you).map(p => `<button type="button" class="suit-btn target-btn" data-act="target" data-seat="${p.id}" aria-label="${escapeHtml(p.name)}と交換する"><b>${escapeHtml(p.name)}</b><span>${p.count}枚</span></button>`).join('');
                } else if (card !== null) {
                    html = '<button class="btn primary" data-act="play">出す</button>';
                }
                if (view.drew) html += '<button class="btn secondary" data-act="pass">パス</button>';
            } else if (d.phase === 'play' && d.turn !== null && d.turn !== you) {
                html = `<span class="act-label muted">${escapeHtml(d.players[d.turn].name)}の番</span>`;
            }
        }
        $('#actions').innerHTML = html;
        this.markHint();
    }

    // ---- 局の結果・ダイアログ ----

    // 局が終わったときの表示（残った札と点）。間（ミリ秒）を返す。端末の中の対局は null（押されるまで出したまま）
    showBanner(event) {
        const d = this.display;
        const single = d.rounds === 1;
        const you = this.view.you;
        const players = d.players;
        const winnerNames = event.winners.map(seat => (seat === you ? 'あなた' : players[seat].name)).join('・');
        const title = event.blocked ? 'だれも出せなくなりました' : `${winnerNames}が手札をなくしました`;
        const rows = players.map(p => {
            const cards = event.reveal[p.id].map(card => cardHtml(card, { cls: 'tiny' })).join('');
            const best = event.winners.includes(p.id);
            return `<li class="${best ? 'won' : ''} ${p.id === you ? 'mine' : ''}">
                <span class="b-name">${p.id === you ? 'あなた' : escapeHtml(p.name)}</span>
                <span class="b-cards">${cards || '<span class="b-empty">なし</span>'}</span>
                <span class="b-pts">+${event.points[p.id]}</span>
                <span class="b-total">${single ? '' : `計${p.total}点`}</span>
            </li>`;
        }).join('');
        const last = d.round + 1 >= d.rounds;
        $('#banner').innerHTML = `<div class="banner-card" role="status">
            <h3>${single ? '結果' : `第${event.round + 1}局の結果`}</h3>
            <p class="banner-note">${escapeHtml(title)}</p>
            <ul class="banner-list">${rows}</ul>
            <p class="banner-next">${last ? 'タップで最終結果へ' : 'タップで次の局へ'}</p>
        </div>`;
        $('#banner').hidden = false;
        return this.controller.isOnline ? STEP_MS.roundEnd : null;
    }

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
        if (this.lookedAt && this.lookedAt === this.controller) return; // 盤を見ている間は、出し直さない
        const view = this.view;
        this.recordLocalResult(view);
        if ($('#result').open) return;
        $('#banner').hidden = true;
        const you = view.you;
        const players = view.players;
        const tie = view.winners.length > 1 && view.winners.length === players.length;
        const names = view.winners.map(seat => (seat === you ? 'あなた' : players[seat].name)).join('・');
        $('#result-title').textContent = you === null ? `${names}の勝ち` : tie ? '引き分け' : view.winners.includes(you) ? (view.winners.length > 1 ? '同点で1位' : 'あなたの勝ち') : `${names}の勝ち`;
        $('#result-note').textContent = view.rounds > 1 ? `${view.rounds}局の点の合計が、最も少ない人の勝ちです` : '手札に残った点が、最も少ない人の勝ちです';
        // 合計の少ない順（同点は同じ順位）
        const order = players.map(p => p.id).sort((a, b) => view.totals[a] - view.totals[b] || a - b);
        let place = 0;
        $('#result-list').innerHTML = order.map((seat, i) => {
            if (i === 0 || view.totals[seat] !== view.totals[order[i - 1]]) place = i + 1;
            const rounds = view.history.map(h => h.points[seat]).join(' / ');
            return `<li class="${view.winners.includes(seat) ? 'winner' : ''} ${seat === you ? 'mine' : ''}">
                <span class="r-place">${place}位</span>
                <span class="r-name">${seat === you ? 'あなた' : escapeHtml(players[seat].name)}</span>
                <span class="r-score"><span><b>${view.totals[seat]}</b>点</span>${view.rounds > 1 ? `<small>${rounds}</small>` : ''}</span></li>`;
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
