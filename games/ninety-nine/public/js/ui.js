/**
 * 画面（タイトル・ゲーム・結果・履歴・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 届いたイベントを順に再生して見せる（各イベントには、その時点の全員に見せてよい状態と、自分の手札が付いている）
 * ほかの人の席は、自分の次の席から順に、上に左から並べる
 */

import { MIN_PLAYERS, MAX_PLAYERS, LIMIT, deltasOf, SUIT_NAMES } from './game.js';
import { LEVELS, normalizeLevel, suggest } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { renderHelpPictures } from './help-pictures.js';
import { symbolsSvg, cardHtml, backHtml, cardName } from './art.js';
import { fly, rectOf, reducedMotion } from './animator.js';
import * as Motion from './motion/motion.js';
import { notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'ninety-nine';
const SETTINGS_KEY = 'ninety-nine.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3', 'CPU4'];
// 再生の間（ミリ秒）
const STEP_MS = { deal: 900, play: 620, draw: 520, out: 2600, reshuffle: 800, end: 300 };

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const clampCount = (value) => Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, Math.round(Number(value)) || 4));
const signed = (delta) => (delta < 0 ? `−${-delta}` : `+${delta}`);
const SUIT_MARKS = { S: '♠', H: '♥', D: '♦', C: '♣' };
const cardShort = (card) => `${SUIT_MARKS[card[1]]}${card[0] === 'T' ? '10' : card[0]}`;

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
        this.fresh = null;      // 引いたばかりの札（しばらく印を付ける）
        this.lastPlay = null;   // 最後に出された札：{ seat, card, delta }
        this.hint = null;
        this.logLines = [];
        this.logSeen = 0;
        this.couldAct = false;
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'ナインティナイン',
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
        $('#title-art').innerHTML = ['9S', '9H', 'KC', '9D', '9C'].map((card, i) => cardHtml(card, { cls: `fan-${i}` })).join('');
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
        this.sel = null;
        this.fresh = null;
        this.lastPlay = null;
        this.queue = [];
        this.couldAct = false;
        this.logLines = [];
        this.logSeen = 0;
        this.outInfo = new Map(); // 脱落した席の、そのときの合計と手札
        this.view = this.controller.getView();
        this.collectLogs();
        this.collectOuts();
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        const events = this.view.events;
        if (events[0]?.type === 'deal' && events.every(e => e.type !== 'play')) {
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
        $('#hand').addEventListener('click', (event) => {
            const card = event.target.closest('.card[data-card]');
            if (card) this.tapCard(card.dataset.card);
        });
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (!button || button.disabled) return;
            if (button.dataset.act === 'play') this.playSelected(null);
            if (button.dataset.act === 'delta') this.playSelected(Number(button.dataset.delta));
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

    // 今、自分が操作できるか（再生が終わっていて、自分の番）
    canAct() {
        const view = this.view;
        return !!view && this.idle() && view.phase === 'play' && view.you !== null && view.turn === view.you;
    }

    legal() {
        return this.canAct() ? this.view.playable : [];
    }

    // card を出すときの足し方（A と 10 は2通り）
    deltasFor(card) {
        return deltasOf(card, this.view.total);
    }

    // 札を押す：出せる札なら選ぶ。足し方が1通りなら、選んだ札をもう一度押したら出す（A と 10 は、足す数のボタンで決める）
    tapCard(card) {
        if (!this.canAct()) return;
        if (!this.legal().includes(card)) {
            if (this.view.hand.includes(card)) {
                music.play('error');
                this.toast(`${cardName(card)}を出すと、合計が${LIMIT}を超えます`);
            }
            return;
        }
        if (this.sel === card && this.deltasFor(card).length === 1) return this.playSelected(null);
        music.play('select');
        this.sel = this.sel === card ? null : card;
        this.renderHand();
        this.renderActions();
    }

    // delta：A と 10 で選んだ足す数（足し方が1通りなら null）
    playSelected(delta) {
        const card = this.sel;
        if (!this.canAct() || card === null || !this.legal().includes(card)) return;
        const options = this.deltasFor(card);
        if (options.length > 1 && !options.includes(delta)) return;
        this.sel = null;
        this.hint = null;
        this.controller?.send({ type: 'play', card, delta: options.length > 1 ? delta : null });
    }

    // ---- 再生 ----

    onUpdate() {
        if (!this.controller) return;
        this.view = this.controller.getView();
        this.recordLocalResult(this.view); // 勝敗は、結果の窓を待たずに記録する（窓が出る前に戻っても残る）
        this.collectLogs();
        this.collectOuts();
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

    // 結果の窓に出すために、脱落の出来事を控える（出来事が残っていない席は、内訳を出さない）
    collectOuts() {
        this.view.events.filter(e => e.type === 'out' && e.reveal && e.state)
            .forEach(e => this.outInfo.set(e.seat, { total: e.state.total, reveal: e.reveal }));
    }

    // イベントを1つ再生し、間を置いて次へ。なくなったらビューにそろえる
    pump() {
        this.timer = null;
        if (!this.controller) return;
        $('#banner').hidden = true; // 脱落の知らせは、次へ進むときに閉じる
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
    }

    // 脱落の表示を読んでいる間に押されたら、次へ進む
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
        return { ...structuredClone(event.state), you: this.view.you, hand: [...event.hand], discards: this.view.discards };
    }

    // イベントを display に当てて描く。次までの間（ミリ秒）を返す
    step(event) {
        this.playSound(event);
        switch (event.type) {
        case 'deal':
            this.display = this.withState(event);
            this.sel = null;
            this.render();
            this.dealIn();
            return STEP_MS.deal;
        case 'play': return this.stepPlay(event);
        case 'draw': return this.stepDraw(event);
        case 'out': return this.stepOut(event);
        case 'reshuffle':
            this.display = this.withState(event);
            this.render();
            this.toast('山札がなくなったので、捨て札を切り直しました');
            return STEP_MS.reshuffle;
        case 'end':
            this.display = this.withState(event);
            this.render();
            return STEP_MS.end;
        default:
            return 0;
        }
    }

    // 出す：札を、手札（かほかの人の席）から場へ飛ばす。合計の変わり方を見せる
    stepPlay(event) {
        const you = this.view.you;
        const { seat, card } = event;
        const from = rectOf(seat === you ? this.handCard(card) : this.seatEl(seat));
        this.display = this.withState(event);
        this.lastPlay = { seat, card, delta: event.delta };
        if (seat === you) this.sel = null;
        this.render();
        const top = $('#discard .card');
        const to = rectOf(top);
        fly(cardHtml(card), from, to, { hide: top, size: to });
        this.bump($('#total'));
        if (event.reversed) this.bump($('#mode-info'));
        return STEP_MS.play;
    }

    // 引く：山札から、引いた人へ。自分が引いた札は表のまま、手札の行き先へ
    stepDraw(event) {
        const you = this.view.you;
        const { seat, card } = event;
        const from = rectOf($('#draw-pile .card') ?? $('#draw-pile'));
        this.display = this.withState(event);
        this.fresh = seat === you ? card : this.fresh;
        this.render();
        if (seat === you && card) {
            const target = this.handCard(card);
            fly(cardHtml(card), from, rectOf(target), { hide: target, size: rectOf(target) });
        } else {
            const to = rectOf(this.seatEl(seat));
            fly(backHtml(), from, to, { size: from });
        }
        return STEP_MS.draw;
    }

    // 脱落：手札を全員に見せる。押すと先へ進む
    stepOut(event) {
        this.display = this.withState(event);
        this.render();
        const you = this.view.you;
        const name = event.seat === you ? 'あなた' : this.display.players[event.seat].name;
        const cards = event.reveal.map(card => cardHtml(card, { cls: 'tiny' })).join('');
        $('#banner').innerHTML = `<div class="banner-card" role="status">
            <h3>${escapeHtml(name)}は脱落</h3>
            <p class="banner-note">出せる札がありません（合計 ${this.display.total}）</p>
            <div class="banner-cards">${cards}</div>
            <p class="banner-next">タップで先へ</p>
        </div>`;
        $('#banner').hidden = false;
        return STEP_MS.out;
    }

    // 出来事の音。自分の操作は place・draw、ほかの人の手は notify
    playSound(event) {
        const you = this.view.you;
        switch (event.type) {
        case 'deal':
        case 'reshuffle': return music.play('shuffle');
        case 'play': return music.play(event.seat === you ? 'place' : 'notify');
        case 'draw': return event.seat === you ? music.play('draw') : undefined;
        case 'out': return music.play(event.seat === you ? 'lose' : 'gain');
        case 'end':
            if (you === null) return music.play('notify');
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
        this.sel = command.card;
        this.renderHand();
        this.renderActions();
        this.markHint();
    }

    // おすすめの札と、足す数のボタン（か「出す」）に .recommended を付ける。操作したら消える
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
        this.handCard(command.card)?.classList.add('recommended');
        if (command.delta !== null && command.delta !== undefined) $(`#actions [data-delta="${command.delta}"]`)?.classList.add('recommended');
        else $('#actions [data-act="play"]')?.classList.add('recommended');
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
        if (view.phase === 'end' && this.idle() && !$('#result').open) this.showResult();
    }

    // ---- 描く ----

    render() {
        if (!this.display) return;
        const d = this.display;
        const forward = d.dir === 1;
        $('#mode-info').textContent = forward ? '順番：右回り' : '順番：左回り（逆）';
        this.renderSeats();
        this.renderTable();
        this.renderMe();
        this.renderHand();
        this.renderActions();
    }

    // 席の残りの枚数
    infoHtml(p) {
        return p.alive
            ? `<span class="mini-back" aria-hidden="true"></span><span class="count"><b>${p.count}</b>枚</span>`
            : '<span class="out-label">脱落</span>';
    }

    renderSeats() {
        const d = this.display;
        const you = this.view.you;
        const count = d.players.length;
        const first = you === null ? 0 : you + 1;
        const others = Array.from({ length: you === null ? count : count - 1 }, (_, i) => d.players[(first + i) % count]);
        const next = this.nextSeat();
        $('#seats').innerHTML = others.map(p => {
            const active = d.phase === 'play' && d.turn === p.id;
            return `<div class="seat ${active ? 'active' : ''} ${p.alive ? '' : 'out'}" data-seat="${p.id}">
                <div class="s-head"><span class="s-name">${escapeHtml(p.name)}</span>${active ? '<span class="thinking" aria-label="考えています"><i></i><i></i><i></i></span>' : ''}${p.id === next ? '<span class="next-tag">次</span>' : ''}</div>
                <div class="s-info">${this.infoHtml(p)}</div>
            </div>`;
        }).join('');
    }

    // 今の番の次の席（3人以上が残っているときだけ。脱落した席は飛ばす）
    nextSeat() {
        const d = this.display;
        const count = d.players.length;
        if (d.phase !== 'play' || d.turn === null || d.players.filter(p => p.alive).length < 3) return null;
        for (let i = 1; i < count; i++) {
            const seat = (d.turn + d.dir * i + count * i) % count;
            if (d.players[seat].alive) return seat;
        }
        return null;
    }

    // 場：合計・山札・最後に出された札。今何をするかの案内
    renderTable() {
        const d = this.display;
        if (!d) return;
        const view = this.view;
        const settled = this.idle();
        const draw = $('#draw-pile');
        draw.innerHTML = `${d.drawCount > 0 ? backHtml() : '<span class="pile-empty"></span>'}<span class="pile-count">山札 <b>${d.drawCount}</b></span>`;
        const last = this.lastPlay;
        const you = view.you;
        const name = (seat) => (seat === you ? '<b class="you">あなた</b>' : `<b>${escapeHtml(d.players[seat].name)}</b>`);
        $('#total').setAttribute('aria-label', `合計 ${d.total}`);
        $('#total-num').textContent = d.total;
        $('#total-num').classList.toggle('danger', d.total >= 90);
        $('#total-bar').style.setProperty('--ratio', `${Math.min(100, d.total / LIMIT * 100)}%`);
        $('#total-note').innerHTML = last
            ? `${name(last.seat)}が${escapeHtml(cardName(last.card))}${last.delta ? `（${signed(last.delta)}）` : ''}`
            : `${LIMIT}を超えたら脱落`;
        $('#discard').innerHTML = `${d.top ? cardHtml(d.top, { cls: 'top-card' }) : '<span class="pile-empty"></span>'}<span class="pile-count">場の札</span>`;
        let text = '';
        if (d.phase === 'end') text = '終わり';
        else if (d.turn === null) text = '札を配っています';
        else if (settled && this.canAct()) text = `手札から1枚出します（合計${LIMIT}まで）`;
        else text = `${name(d.turn)}の番`;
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
        $('#me').className = `me ${d.phase === 'play' && d.turn === you ? 'active' : ''} ${me.alive ? '' : 'out'}`;
        $('#me').innerHTML = `<span class="me-name">${escapeHtml(me.name)}</span>${this.nextSeat() === you ? '<span class="next-tag">次</span>' : ''}<span class="s-info">${this.infoHtml(me)}</span>`;
    }

    renderHand() {
        const d = this.display;
        if (!d) return;
        const hand = d.hand;
        const legal = this.idle() ? this.legal() : [];
        const acting = this.idle() && this.canAct();
        if (this.sel !== null && !hand.includes(this.sel)) this.sel = null;
        const fan = $('#hand');
        fan.style.setProperty('--n', hand.length);
        fan.innerHTML = hand.map(card => {
            const ok = legal.includes(card);
            const cls = [ok ? 'playable' : '', acting && !ok ? 'dim' : '', card === this.sel ? 'picked' : '', card === this.fresh ? 'fresh' : ''].join(' ');
            return cardHtml(card, { cls, fx: true, attrs: `role="button" ${acting && !ok ? 'aria-disabled="true"' : ''}` });
        }).join('');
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
            if (this.idle() && this.canAct()) {
                const card = this.sel;
                const options = card === null ? [] : this.deltasFor(card);
                if (options.length > 1) {
                    html = options.map(delta => `<button type="button" class="delta-btn" data-act="delta" data-delta="${delta}" aria-label="${signed(delta)}にする（合計${view.total + delta}）"><b>${signed(delta)}</b><span>合計 ${view.total + delta}</span></button>`).join('');
                } else if (card !== null) {
                    html = `<button class="btn primary" data-act="play">出す（合計 ${view.total + options[0]}）</button>`;
                }
            } else if (d.phase === 'play' && !d.players[you].alive) {
                html = `<span class="act-label muted">脱落しました。${this.controller?.isOnline ? '残りの対戦を見ています' : '残りを早送りしています'}</span>`;
            } else if (d.phase === 'play' && d.turn !== null && d.turn !== you) {
                html = `<span class="act-label muted">${escapeHtml(d.players[d.turn].name)}の番</span>`;
            }
        }
        $('#actions').innerHTML = html;
        this.markHint();
    }

    // ---- 結果 ----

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
        $('#banner').hidden = true;
        const you = view.you;
        const players = view.players;
        const winner = view.winners[0];
        $('#result-title').textContent = you === null ? `${players[winner].name}の勝ち` : winner === you ? 'あなたの勝ち' : `${players[winner].name}の勝ち`;
        $('#result-note').textContent = '最後まで脱落せずに残った人の勝ちです';
        // 順位：勝った人、あとに脱落した人の順
        const order = [winner, ...[...view.out].reverse()];
        // 脱落した人は、そのときの合計と手札（全員に見せた札）を添える
        const reason = (seat) => {
            const info = this.outInfo.get(seat);
            return info ? `<small>合計 ${info.total} で ${info.reveal.map(cardShort).join(' ')}</small>` : '';
        };
        $('#result-list').innerHTML = order.map((seat, i) => `<li class="${i === 0 ? 'winner' : ''} ${seat === you ? 'mine' : ''}">
                <span class="r-place">${i + 1}位</span>
                <span class="r-name">${seat === you ? 'あなた' : escapeHtml(players[seat].name)}</span>
                <span class="r-score">${i === 0 ? '<b>勝ち</b>' : `<small>${view.out.indexOf(seat) + 1}番目に脱落</small>${reason(seat)}`}</span></li>`).join('');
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
