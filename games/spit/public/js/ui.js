/**
 * 画面（タイトル・ゲーム・結果・履歴・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 届いたイベントを順に再生して見せる（各イベントには、その時点の全員に見せてよい状態が付いている）
 * 自分の列は下、相手の列は上。場の2つの山は、左が自分の山札をめくる山、右が相手の山札をめくる山
 */

import { MIN_PLAYERS, MAX_PLAYERS } from './game.js';
import { LEVELS, normalizeLevel, suggest } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { renderHelpPictures } from './help-pictures.js';
import { symbolsSvg, cardHtml, columnHtml } from './art.js';
import { fly, rectOf, reducedMotion } from './animator.js';
import * as Motion from './motion/motion.js';
import { notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';

const GAME = 'spit';
const SETTINGS_KEY = 'spit.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAME = 'CPU1';
// 再生の間（ミリ秒）
const STEP_MS = { deal: 900, play: 460, pass: 520, turnEnd: 260, flip: 1000, end: 300 };
const AUTO_MS = 800;   // 出せる札がなくパスするだけのとき、自動でパスするまでの間

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = JSON.parse(localStorage.getItem(key) ?? '{}');
        return { level: normalizeLevel(saved.level) };
    } catch {
        return { level: 'normal' };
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
        this.sel = null;        // 場の山を選ぶために選んだ列
        this.hint = null;
        this.logLines = [];
        this.logSeen = 0;
        this.couldAct = false;
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'スピット',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 800,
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
        $('#title-art').innerHTML = ['3S', '4H', '5C', '4D', '3H'].map((card, i) => cardHtml(card, { cls: `fan-${i}` })).join('');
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
        this.queue = [];
        this.couldAct = false;
        this.logLines = [];
        this.logSeen = 0;
        this.view = this.controller.getView();
        this.collectLogs();
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        const events = this.view.events;
        if (events[0]?.type === 'deal' && events.every(e => e.type !== 'play' && e.type !== 'pass')) {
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
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, { name: CPU_NAME, isCPU: true }];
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
        $('#level').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-value]');
            if (!button) return;
            this.settings.level = normalizeLevel(button.dataset.value);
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
        $('#me-cols').addEventListener('click', (event) => {
            const col = event.target.closest('.col[data-col]');
            if (col) this.tapCol(Number(col.dataset.col));
        });
        $('#piles').addEventListener('click', (event) => {
            const pile = event.target.closest('.pile[data-slot]');
            if (pile) this.tapPile(Number(pile.dataset.slot));
        });
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (!button || button.disabled) return;
            if (button.dataset.act === 'end') this.endTurn();
            if (button.dataset.act === 'pass') this.pass();
        });

        // 長押しでメニューが出ないようにする
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    renderSetup() {
        $('#level').innerHTML = Object.entries(LEVELS).map(([value, label]) =>
            `<button data-value="${value}" data-level="${value}" role="radio" aria-checked="${value === this.settings.level}" class="${value === this.settings.level ? 'on' : ''}">${label}</button>`).join('');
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

    // 画面の山（左から 0・1）が、ゲームの山のどれか。左は自分がめくる山
    pileOf(slot) {
        return this.view?.you === 1 ? 1 - slot : slot;
    }

    slotOf(pile) {
        return this.view?.you === 1 ? 1 - pile : pile;
    }

    // 列を押す：出せる山が1つならすぐ出す。2つなら、列を選んで山を押してもらう
    tapCol(col) {
        if (!this.canAct()) return;
        const moves = this.legal().filter(m => m.col === col);
        if (moves.length === 0) {
            if (this.view.players[this.view.you].cols[col].count > 0) {
                music.play('error');
                this.toast('その札は出せません。場の山の数字と1つ違う札を出します');
            }
            return;
        }
        if (moves.length === 1) return this.play(moves[0]);
        music.play('select');
        this.sel = this.sel === col ? null : col;
        this.render();
    }

    // 山を押す：列を選んであれば、その列の札を出す。選んでいなくて、その山に出せる札が1つだけなら、それを出す
    tapPile(slot) {
        if (!this.canAct()) return;
        const pile = this.pileOf(slot);
        const onPile = this.legal().filter(m => m.pile === pile);
        if (this.sel !== null) {
            const move = onPile.find(m => m.col === this.sel);
            if (move) return this.play(move);
            music.play('error');
            this.toast('その山には出せません');
            return;
        }
        if (onPile.length === 1) return this.play(onPile[0]);
        if (onPile.length === 0) {
            music.play('error');
            this.toast('その山に出せる札がありません');
        } else {
            this.toast('出す札（列）を先に選んでください');
        }
    }

    play({ col, pile }) {
        if (!this.canAct()) return;
        clearTimeout(this.autoTimer);
        this.autoTimer = null;
        this.sel = null;
        this.hint = null;
        this.controller?.send({ type: 'play', col, pile });
    }

    endTurn() {
        if (!this.canAct() || this.view.played === 0) return;
        this.sel = null;
        this.hint = null;
        this.controller?.send({ type: 'endTurn' });
    }

    pass() {
        if (!this.canAct() || this.view.played > 0 || this.legal().length > 0) return;
        clearTimeout(this.autoTimer);
        this.autoTimer = null;
        this.hint = null;
        this.controller?.send({ type: 'pass' });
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
    }

    fromView(view) {
        return structuredClone(view);
    }

    // イベントの状態を、画面に描く状態にする
    withState(event) {
        return { ...structuredClone(event.state), you: this.view.you };
    }

    // 席の見た目の位置（自分は下、相手は上。観戦は席0が下）
    bottomSeat() {
        return this.view.you ?? 0;
    }

    seatSide(seat) {
        return seat === this.bottomSeat() ? 'me' : 'opp';
    }

    zoneEl(seat) {
        return this.seatSide(seat) === 'me' ? $('#me-zone') : $('#opp-zone');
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
        case 'pass':
            this.display = this.withState(event);
            this.render();
            if (event.seat !== this.view.you) this.toast(`${this.display.players[event.seat].name}は出せずにパス`);
            else this.toast('出せる札がないので、パス');
            return STEP_MS.pass;
        case 'turnEnd':
            this.display = this.withState(event);
            this.render();
            if (event.seat !== this.view.you) this.toast(`${this.display.players[event.seat].name}が番を終えた`);
            return STEP_MS.turnEnd;
        case 'flip': return this.stepFlip(event);
        case 'end':
            this.display = this.withState(event);
            this.render();
            return STEP_MS.end;
        default:
            return 0;
        }
    }

    // 出す：列の一番上の札を、場の山へ飛ばす
    stepPlay(event) {
        const { seat, col, pile, card } = event;
        const from = rectOf(this.zoneEl(seat).querySelector(`.col[data-col="${col}"] .col-top`));
        this.display = this.withState(event);
        if (seat === this.view.you) this.sel = null;
        this.render();
        const top = $(`.pile[data-slot="${this.slotOf(pile)}"] .card`);
        const to = rectOf(top);
        fly(cardHtml(card), from, to, { hide: top, size: to });
        event.out && this.bump(this.zoneEl(seat));
        return STEP_MS.play;
    }

    // 山札をめくる：それぞれの山札から、場の山へ
    stepFlip(event) {
        // 場の札が急に替わらないように、理由を知らせる（直前の「パス」の知らせと入れ替わる）
        this.toast('2人とも出せないので、山札をめくります');
        const froms = event.cards.map((card, pile) => (card ? rectOf(this.zoneEl(pile).querySelector('.mini-back')) : null));
        this.display = this.withState(event);
        this.render();
        event.cards.forEach((card, pile) => {
            if (!card) return;
            const top = $(`.pile[data-slot="${this.slotOf(pile)}"] .card`);
            const to = rectOf(top);
            fly(cardHtml(card), froms[pile], to, { hide: top, size: to, delay: pile * 160 });
        });
        return STEP_MS.flip;
    }

    // 出来事の音。自分の操作は place、ほかの人の手は notify
    playSound(event) {
        const you = this.view.you;
        switch (event.type) {
        case 'deal': return music.play('shuffle');
        case 'flip': return music.play('draw');
        case 'play': return music.play(event.seat === you ? 'place' : 'notify');
        case 'end':
            if (you === null) return music.play('notify');
            if (event.winners.length === 2) return music.play('notify');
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
        this.markHint();
    }

    // おすすめの列・山・「番を終える」・パスに .recommended を付ける。操作したら消える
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
            $(`#me-cols .col[data-col="${command.col}"] .col-top`)?.classList.add('recommended');
            $(`.pile[data-slot="${this.slotOf(command.pile)}"]`)?.classList.add('recommended');
        }
        if (command.type === 'endTurn') $('#actions [data-act="end"]')?.classList.add('recommended');
        if (command.type === 'pass') $('#actions [data-act="pass"]')?.classList.add('recommended');
    }

    // ---- 動き ----

    dealIn() {
        if (reducedMotion()) return;
        document.querySelectorAll('.col').forEach((el, i) => {
            el.animate([{ transform: 'translateY(-14px)', opacity: 0 }, { transform: 'none', opacity: 1 }],
                { duration: Motion.ms(260), delay: Motion.ms(i * 30), easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' });
        });
    }

    bump(el) {
        if (!el || reducedMotion()) return;
        el.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.04)', offset: 0.4 }, { transform: 'scale(1)' }], { duration: Motion.ms(320), delay: Motion.ms(200) });
    }

    // 再生が終わったあと：選んでいた列を、今できることに合わせる。終わっていれば結果を出す
    afterIdle() {
        const view = this.view;
        if (this.sel !== null && !this.legal().some(m => m.col === this.sel)) this.sel = null;
        this.render();
        const can = this.canAct();
        if (can && !this.couldAct) music.play('turn', { delay: 0.15 });
        this.couldAct = can;
        clearTimeout(this.autoTimer);
        this.autoTimer = null;
        // 出せる札がなく、パスするだけなら、少し間を置いて自動でパスする
        if (can && view.played === 0 && view.playable.length === 0) {
            const key = view.logCount;
            this.autoTimer = setTimeout(() => {
                this.autoTimer = null;
                if (!this.controller || this.view.logCount !== key || !this.canAct()) return;
                this.pass();
            }, AUTO_MS);
        }
        if (view.phase === 'end' && this.idle() && !$('#result').open) this.showResult();
    }

    // ---- 描く ----

    render() {
        if (!this.display) return;
        const d = this.display;
        const bottom = this.bottomSeat();
        $('#mode-info').textContent = d.flips > 0 ? `山札をめくった ${d.flips}回` : 'スピット';
        this.renderZone($('#opp-zone'), 1 - bottom, 'opp');
        this.renderZone($('#me-zone'), bottom, 'me');
        this.renderPiles();
        this.renderStage();
        this.renderActions();
    }

    // 席の欄：名前・山札・残りの枚数と、5つの列
    renderZone(el, seat, side) {
        const d = this.display;
        const p = d.players[seat];
        const active = d.phase === 'play' && d.turn === seat;
        const mineActing = side === 'me' && this.idle() && this.canAct() && this.view.you === seat;
        const legalCols = new Set(mineActing ? this.legal().map(m => m.col) : []);
        const name = escapeHtml(p.name);
        el.className = `zone ${side} ${active ? 'active' : ''}`;
        el.querySelector('.z-head').innerHTML = `<span class="z-name">${name}</span>${active && !mineActing && side === 'opp' ? '<span class="thinking" aria-label="考えています"><i></i><i></i><i></i></span>' : ''}
            <span class="z-info"><span class="mini-back" aria-hidden="true"></span><span>山札 <b>${p.drawCount}</b></span><span class="z-sep" aria-hidden="true"></span><span>残り <b>${p.remaining}</b>枚</span></span>`;
        el.querySelector('.cols').innerHTML = p.cols.map((col, i) => {
            const cls = [legalCols.has(i) ? 'playable' : '', mineActing && col.count > 0 && !legalCols.has(i) ? 'dim' : '', this.sel === i && side === 'me' ? 'picked' : ''].join(' ');
            return columnHtml(col, { side, index: i, cls });
        }).join('');
    }

    // 場の2つの山（左が自分がめくる山）
    renderPiles() {
        const d = this.display;
        const acting = this.idle() && this.canAct();
        const legalPiles = new Set(acting ? this.legal().filter(m => this.sel === null || m.col === this.sel).map(m => m.pile) : []);
        $('#piles').innerHTML = [0, 1].map(slot => {
            const pile = this.pileOf(slot);
            const c = d.centers[pile];
            const cls = [acting && this.sel !== null && legalPiles.has(pile) ? 'target' : ''].join(' ');
            const label = slot === 0 ? '左の山' : '右の山';
            return `<button type="button" class="pile ${cls}" data-slot="${slot}" aria-label="${label}">${c.top ? cardHtml(c.top, { cls: 'top-card' }) : '<span class="pile-empty"></span>'}<span class="pile-count">${c.count}枚</span></button>`;
        }).join('');
    }

    // 今何をするかの案内
    renderStage() {
        const d = this.display;
        const view = this.view;
        const settled = this.idle();
        const you = view.you;
        const name = (seat) => (seat === you ? '<b class="you">あなた</b>' : `<b>${escapeHtml(d.players[seat].name)}</b>`);
        let text = '';
        if (d.phase === 'end') text = '終わり';
        else if (d.turn === null) text = '札を配っています';
        else if (settled && this.canAct()) {
            if (view.played > 0) text = '続けて出すか、「番を終える」を押します';
            else if (view.playable.length === 0) text = '出せる札がありません。パスします';
            else if (this.sel !== null) text = 'どちらの山に出しますか';
            else text = '場の山と数字が1つ違う札を出します';
        } else text = `${name(d.turn)}の番`;
        $('#stage-title').innerHTML = text;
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
        let html = '';
        if (view.phase === 'play' && view.you !== null && this.idle() && this.canAct()) {
            if (view.played > 0) html = '<button type="button" class="btn primary" data-act="end">番を終える</button>';
            else if (view.playable.length === 0) html = '<button type="button" class="btn secondary" data-act="pass">パス</button>';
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
        const tie = view.winners.length === players.length;
        const names = view.winners.map(seat => (seat === you ? 'あなた' : players[seat].name)).join('・');
        $('#result-title').textContent = you === null ? (tie ? '引き分け' : `${names}の勝ち`) : tie ? '引き分け' : view.winners.includes(you) ? 'あなたの勝ち' : `${names}の勝ち`;
        $('#result-note').textContent = view.reason === 'empty' ? '列の札を、先に出し切りました' : '行き詰まって山札もなくなったので、残りの札が少ない人の勝ちです';
        const order = players.map(p => p.id).sort((a, b) => players[a].remaining - players[b].remaining || a - b);
        $('#result-list').innerHTML = order.map(seat => {
            const p = players[seat];
            const inCols = p.cols.reduce((n, c) => n + c.count, 0);
            return `<li class="${view.winners.includes(seat) ? 'winner' : ''} ${seat === you ? 'mine' : ''}">
                <span class="r-place">${view.winners.includes(seat) ? (tie ? '同着' : '勝ち') : '負け'}</span>
                <span class="r-name">${seat === you ? 'あなた' : escapeHtml(p.name)}</span>
                <span class="r-score"><span class="r-count"><b>${p.remaining}</b>枚</span><small>列 ${inCols}・山札 ${p.drawCount}</small></span></li>`;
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
