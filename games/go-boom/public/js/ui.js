/**
 * 画面（タイトル・ゲーム・ラウンドの結果・最後の結果・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 届いたイベントを順に再生して見せる（各イベントには、その時点の全員に見せてよい状態が付いている）
 * 自分の手札は、配る・出す・引くのイベントで追いかける（再生の途中では、ビューの手札より遅れている）
 * 席は、自分を下にして、時計回りに 左 → 上 → 右 と並べる（2人なら上だけ、3人なら左と右）
 */

import { suitOf, MIN_PLAYERS, MAX_PLAYERS, TARGETS, normalizeTarget, sortCards } from './game.js';
import { LEVELS, normalizeLevel, suggest } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { renderHelpPictures as renderScenes } from './help-pictures.js';
import { symbolsSvg, suitIcon, cardHtml, backHtml, rankLabel, SUIT_NAMES } from './art.js';
import { fly, rectOf, reducedMotion } from './animator.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'go-boom';
const SETTINGS_KEY = 'go-boom.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3'];
// 自分から時計回りに数えた席の位置（人数ごと）
const POSITIONS = { 2: ['bottom', 'top'], 3: ['bottom', 'left', 'right'], 4: ['bottom', 'left', 'top', 'right'] };
// 再生の間（ミリ秒）
const STEP_MS = { deal: 550, play: 400, draw: 520, pass: 650, trick: 750, sweep: 520 };
const clampCount = (value) => Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, Math.round(Number(value)) || MAX_PLAYERS));

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = loadJson(key, {});
        return { level: normalizeLevel(saved.level), count: clampCount(saved.count ?? MAX_PLAYERS), target: normalizeTarget(saved.target) };
    } catch {
        return { level: 'normal', count: MAX_PLAYERS, target: normalizeTarget() };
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
        this.paused = false;    // ラウンドの結果を見ている間は、再生を止める
        this.lastSeq = 0;
        this.picked = null;     // 出すために選んだ札
        this.hint = null;
        this.couldAct = false;
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'ゴー・ブーム',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 900,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [
                { key: 'target', label: '目標の点数', options: TARGETS.map(n => ({ value: String(n), label: `${n}点` })) },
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
        this.renderTitleArt();
        this.renderHelpPictures();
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

    // オンライン対戦は、確かめてから部屋を出る（抜けた席は CPU が引き継ぐ）
    goHome() {
        if (this.controller?.isOnline) return this.online.confirmLeave();
        this.showTitle();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const cpus = CPU_NAMES.slice(0, this.settings.count - 1).map(name => ({ name, isCPU: true }));
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, ...cpus];
        this.startGame({ players, options: { target: this.settings.target }, level: this.settings.level });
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
        this.controller?.stop();
        this.controller = null;
        this.lastRound = null;
        clearTimeout(this.timer);
        this.timer = null;
        ['#round-result', '#result'].forEach(id => { if ($(id).open) $(id).close(); });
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
        choose('#count', 'count', clampCount);
        choose('#target', 'target', normalizeTarget);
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
        // 「次へ」でも、Esc や「戻る」でも、窓が閉じたら1回だけ先へ進める
        $('#next-round').addEventListener('click', () => $('#round-result').close());
        $('#round-result').addEventListener('close', () => {
            if ($('#round-result').open || !this.controller || !this.paused) return;
            this.paused = false;
            this.pump();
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
        $('#hand').addEventListener('click', (event) => {
            const card = event.target.closest('.card[data-card]');
            if (card) this.pickCard(card.dataset.card);
        });
        $('#stock').addEventListener('click', () => this.drawCard());
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (!button || button.disabled) return;
            if (button.dataset.act === 'draw') this.drawCard();
            if (button.dataset.act === 'play' && this.canPlay() && this.picked) this.playPicked();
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
        segment('#count', Array.from({ length: MAX_PLAYERS - MIN_PLAYERS + 1 }, (_, i) => [MIN_PLAYERS + i, `${MIN_PLAYERS + i}人`]), this.settings.count);
        segment('#target', TARGETS.map(n => [n, `${n}点`]), this.settings.target);
        segment('#level', Object.entries(LEVELS), this.settings.level);
    }

    renderTitleArt() {
        $('#title-art').innerHTML = ['7S', '7H', 'KS', '7D', '7C'].map((card, i) => cardHtml(card, { cls: `fan fan-${i}` })).join('');
    }

    renderHelpPictures() {
        $('#help-points').innerHTML = `<div class="mini-row">${cardHtml('AS')}<span class="mini-pts">1点</span>${cardHtml('7H')}<span class="mini-pts">7点</span>${cardHtml('KD')}<span class="mini-pts">10点</span></div>`;
        renderScenes($('#help'));
    }

    // ---- 操作 ----

    idle() {
        return this.queue.length === 0 && this.timer === null && !this.stepping && !this.paused;
    }

    canPlay() {
        const view = this.view;
        return !!view && this.idle() && view.phase === 'play' && view.turn === view.you && view.legal.length > 0;
    }

    canDraw() {
        return !!this.view && this.idle() && this.view.canDraw;
    }

    pickCard(card) {
        if (!this.canPlay()) {
            if (this.canDraw()) {
                music.play('error');
                this.toast('出せる札がありません。山札から引きます');
            }
            return;
        }
        if (!this.view.legal.includes(card)) {
            music.play('error');
            this.toast(this.illegalReason());
            return;
        }
        // 選んだ札をもう一度押したら出す
        if (this.picked === card) return this.playPicked();
        music.play('select');
        this.picked = card;
        this.renderHand();
        this.renderActions();
    }

    // 出せない理由（ルールの言葉で短く）
    illegalReason() {
        return this.view.trick.length === 0 ? 'その札は出せません' : '最初の札と同じスートか、同じ数字を出します';
    }

    playPicked() {
        const card = this.picked;
        this.picked = null;
        this.controller?.send({ type: 'play', card });
    }

    drawCard() {
        if (!this.canDraw()) return;
        this.controller?.send({ type: 'draw' });
    }

    // ---- 再生 ----

    onUpdate() {
        if (!this.controller) return;
        this.view = this.controller.getView();
        // 結果の窓が出る前に戻っても残るように、終局を受け取った時点で記録する
        this.recordLocalResult(this.view);
        const fresh = this.view.events.filter(e => e.seq > this.lastSeq);
        this.lastSeq = this.view.events.at(-1)?.seq ?? this.lastSeq;
        this.queue.push(...fresh);
        if (this.timer === null && !this.paused) this.pump();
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
        return { ...structuredClone(view), fresh: null, winner: null };
    }

    // イベントの状態に、画面で追いかける自分の手札などを足す
    withState(event, change = {}) {
        return { ...structuredClone(event.state), you: this.view.you, hand: this.display.hand, fresh: null, winner: null, ...change };
    }

    // イベントを display に当てて描く。次までの間（ミリ秒）を返す。null なら止める
    step(event) {
        const you = this.view.you;
        this.playSound(event);
        switch (event.type) {
        case 'deal':
            this.display = this.withState(event, { hand: event.hand });
            this.render();
            this.dealIn();
            return STEP_MS.deal;
        case 'play': {
            const from = event.seat === you ? rectOf($(`#hand .card[data-card="${event.card}"]`)) : rectOf(this.seatEl(event.seat));
            const hand = event.seat === you ? this.display.hand.filter(c => c !== event.card) : this.display.hand;
            this.display = this.withState(event, { hand });
            this.render();
            const target = $(`#trick .card[data-card="${event.card}"]`);
            fly(cardHtml(event.card), from, rectOf(target), { hide: target, size: rectOf(target) });
            return STEP_MS.play;
        }
        case 'draw': {
            // 自分が引いた札は手札へ、ほかの人が引いた札は、その人の席へ飛ぶ
            const mine = event.seat === you;
            const from = rectOf($('#stock .card'));
            const hand = mine ? sortCards([...this.display.hand, event.card]) : this.display.hand;
            this.display = this.withState(event, { hand, fresh: mine ? event.card : null });
            this.render();
            if (mine) {
                const target = $(`#hand .card[data-card="${event.card}"]`);
                fly(cardHtml(event.card), from, rectOf(target), { hide: target, size: rectOf(target) });
            } else {
                fly(backHtml(), from, rectOf(this.seatEl(event.seat)), { size: from });
            }
            return STEP_MS.draw;
        }
        case 'pass':
            this.display = this.withState(event);
            this.render();
            this.toast(`${event.seat === you ? 'あなた' : this.display.players[event.seat].name}はパス（山札がありません）`);
            return STEP_MS.pass;
        case 'trick':
            // 全員が出した札を見せたまま、取る札を光らせる。続けて取った人へ集める
            this.display.winner = event.cards.find(t => t.seat === event.winner).card;
            this.renderTrick();
            this.queue.unshift({ type: 'sweep', winner: event.winner, state: event.state });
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
        case 'roundEnd':
            this.display = this.withState(event, { hand: event.winner === you ? [] : this.display.hand });
            this.render();
            if (this.queue[0]?.type === 'end') {
                this.lastRound = event; // 最後の回の点は、終わりの画面に添える
                return 0;
            }
            this.showRoundResult(event);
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

    // 出来事の音。自分の札は置く、ほかの人の札は notify。取ったトリックは capture
    playSound(event) {
        const you = this.view.you;
        switch (event.type) {
        case 'deal': return music.play('shuffle');
        case 'play': return music.play(event.seat === you ? 'place' : 'notify');
        case 'draw': return music.play('draw');
        case 'pass': return music.play('cancel');
        case 'trick':
            if (event.winner === you) music.play('capture', { delay: 0.15 });
            return;
        case 'roundEnd': return music.play(event.winner === you ? 'gain' : 'notify');
        case 'end': return music.play(event.winners.includes(you) ? 'win' : 'lose');
        }
    }

    // ---- ヒント ----

    showHint() {
        if ((!this.canDraw() && !this.canPlay()) || this.controller?.isOnline) return;
        const command = suggest(this.controller.game, this.view.you);
        if (!command) return;
        music.play('select');
        this.hint = { at: this.controller.game.commands.length, command };
        if (command.type === 'play') this.picked = command.card;
        this.renderHand();
        this.renderActions();
        this.renderStock();
    }

    // おすすめの札と操作のボタンに .recommended を付ける。盤面が進んだら消す
    markHint() {
        const can = this.canDraw() || this.canPlay();
        $('#hint').hidden = Boolean(this.controller?.isOnline); // ヒントはローカル対戦だけ
        $('#hint').disabled = !can;
        document.querySelectorAll('.recommended').forEach(el => el.classList.remove('recommended'));
        const hint = this.hint;
        if (!hint || this.controller?.isOnline || hint.at !== this.controller?.game.commands.length || !can) {
            this.hint = null;
            return;
        }
        const c = hint.command;
        if (c.type === 'play') $(`#hand .card[data-card="${c.card}"]`)?.classList.add('recommended');
        else $('#stock')?.classList.add('recommended');
        $(`#actions [data-act="${c.type}"]`)?.classList.add('recommended');
    }

    // 席の要素（自分は自分の欄）
    seatEl(seat) {
        return seat === this.view.you ? $('#me') : $(`.seat[data-pos="${this.posOf(seat)}"]`);
    }

    posOf(seat) {
        const count = this.view.players.length;
        return POSITIONS[count][(seat - this.view.you + count) % count];
    }

    // 配った手札を、左から順に置く
    dealIn() {
        if (reducedMotion()) return;
        document.querySelectorAll('#hand .card').forEach((el, i) => {
            el.animate([{ transform: 'translateY(-30px)', opacity: 0 }, { transform: 'none', opacity: 1 }],
                { duration: Motion.ms(260), delay: Motion.ms(i * 25), easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' });
        });
    }

    bump(el) {
        if (!el || reducedMotion()) return;
        el.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.06)', offset: 0.4 }, { transform: 'scale(1)' }], { duration: Motion.ms(320), delay: Motion.ms(380) });
    }

    // 再生が終わったあと：選んでいた札を、今できることに合わせる。終わっていれば結果を出す
    afterIdle() {
        if (!this.canPlay() || !this.view.legal.includes(this.picked)) this.picked = null;
        // 出せる札が1枚だけなら、選んだ状態にしておく
        if (this.canPlay() && this.view.legal.length === 1) this.picked = this.view.legal[0];
        this.renderHand();
        this.renderActions();
        this.renderStock();
        // 自分が操作できるようになったら知らせる
        const canAct = this.canDraw() || this.canPlay();
        if (canAct && !this.couldAct) music.play('turn', { delay: 0.15 });
        this.couldAct = canAct;
        if (this.view.phase === 'end' && !$('#result').open) this.showResult({ scores: this.view.players.map(p => p.score), winners: this.view.winners });
    }

    // ---- 描く ----

    render() {
        if (!this.display) return;
        this.renderTop();
        this.renderSeats();
        this.renderTrick();
        this.renderStock();
        this.renderMe();
        this.renderHand();
        this.renderActions();
    }

    renderTop() {
        const d = this.display;
        $('#round-info').textContent = d.phase === 'end' ? '結果' : `第${d.round}ラウンド`;
        $('#goal').innerHTML = `目標<b>${d.target}</b>点`;
    }

    // 残りの枚数
    leftHtml(p) {
        return `<span class="left"><i class="mini-back" aria-hidden="true"></i><b>${p.count}</b>枚</span>`;
    }

    renderSeats() {
        const d = this.display;
        const used = new Set(d.players.filter(p => p.id !== this.view.you).map(p => this.posOf(p.id)));
        ['top', 'left', 'right'].filter(pos => !used.has(pos)).forEach(pos => {
            const el = $(`.seat[data-pos="${pos}"]`);
            el.hidden = true;
            el.innerHTML = '';
        });
        d.players.filter(p => p.id !== this.view.you).forEach(p => {
            const el = $(`.seat[data-pos="${this.posOf(p.id)}"]`);
            const active = d.phase === 'play' && d.turn === p.id;
            el.hidden = false;
            el.className = `seat seat-${this.posOf(p.id)} ${active ? 'active' : ''}`;
            el.dataset.seat = p.id;
            el.innerHTML = `<div class="s-head"><span class="s-name">${escapeHtml(p.name)}</span>${active ? '<span class="thinking" aria-label="考えています"><i></i><i></i><i></i></span>' : ''}</div>
                <div class="s-score"><span class="total" title="失点の合計">${p.score}</span>${this.leftHtml(p)}</div>`;
        });
    }

    renderTrick() {
        const d = this.display;
        $('#trick').innerHTML = d.trick.map(t => `<div class="slot slot-${this.posOf(t.seat)}">${cardHtml(t.card, { cls: t.card === d.winner ? 'winning' : '' })}</div>`).join('');
    }

    // 山札。出せる札がなくて引けるときは、光らせて押せるようにする
    renderStock() {
        const d = this.display;
        if (!d) return;
        const stock = $('#stock');
        stock.innerHTML = `${d.drawCount > 0 ? backHtml() : '<span class="pile-empty"></span>'}<span class="pile-count">山札 <b>${d.drawCount}</b></span>`;
        stock.classList.toggle('can', this.canDraw());
        stock.disabled = !this.canDraw();
    }

    renderMe() {
        const d = this.display;
        const me = d.players[this.view.you];
        const active = d.phase === 'play' && d.turn === me.id;
        $('#me').className = `me ${active ? 'active' : ''}`;
        $('#me').innerHTML = `<span class="me-name">${escapeHtml(me.name)}</span>
            <span class="s-score"><span class="total" title="失点の合計">${me.score}</span>${this.leftHtml(me)}</span>`;
    }

    renderHand() {
        const d = this.display;
        if (!d) return;
        const playing = this.canPlay();
        const drawing = this.canDraw();
        // 出せる札がなければ、すべて暗くする（引く）
        const legal = playing ? this.view.legal : drawing ? [] : null;
        const hand = d.hand;
        // 7枚までは1段。それより多いときは2段にして、1段の枚数を増やす（札は細くなる）。
        // 札が 24px より細くなるときは、段を増やす
        const fit = Math.max(7, Math.floor((($('#hand').clientWidth || 340) + 4) / 28));
        const cols = Math.min(fit, Math.max(7, Math.ceil(hand.length / 2)));
        const rows = [];
        for (let i = 0; i < hand.length; i += cols) rows.push(hand.slice(i, i + cols));
        const rowHtml = (cards) => `<div class="hand-row">${cards.map(card => {
            const cls = [
                legal && !legal.includes(card) ? 'disabled' : '',
                card === this.picked ? 'picked' : '',
                card === d.fresh ? 'fresh' : ''
            ].join(' ');
            return cardHtml(card, { cls, attrs: playing ? 'role="button"' : '' });
        }).join('')}</div>`;
        $('#hand').className = `hand ${playing ? 'playable' : ''}`;
        $('#hand').style.setProperty('--cols', cols);
        $('#hand').innerHTML = rows.map(rowHtml).join('');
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
        if (this.renderEndActions()) return;
        const view = this.view;
        const d = this.display;
        if (!view || !d) return;
        let html = '';
        if (this.canDraw()) {
            html = '<span class="act-label">出せる札がありません</span><button class="btn primary" data-act="draw">山札から引く</button>';
        } else if (this.canPlay()) {
            let label = '好きな札を出す';
            if (view.trick.length > 0) {
                const lead = view.trick[0].card;
                label = `${suitIcon(suitOf(lead))}${SUIT_NAMES[suitOf(lead)]}か「${rankLabel(lead)}」を出す`;
            }
            html = this.picked
                ? `${cardHtml(this.picked, { cls: 'tiny' })}<button class="btn primary" data-act="play">出す</button>`
                : `<span class="act-label muted">${label}</span><button class="btn primary" data-act="play" disabled>出す</button>`;
        } else if (this.idle() && view.phase === 'play' && view.turn !== null) {
            html = `<span class="act-label muted">${escapeHtml(view.players[view.turn].name)}の番</span>`;
        }
        $('#actions').innerHTML = html;
        this.markHint();
    }

    // ---- ダイアログ ----

    showRoundResult(event) {
        const players = this.view.players;
        const you = this.view.you;
        const target = this.view.target;
        const winnerName = event.winner === you ? 'あなた' : players[event.winner].name;
        $('#round-title').textContent = `第${event.round}ラウンドの結果`;
        $('#round-sub').textContent = `${winnerName}が手札をなくしました`;
        const order = [...players.keys()].sort((a, b) => event.scores[a] - event.scores[b]);
        $('#round-list').innerHTML = order.map(seat => `<li class="${seat === you ? 'mine' : ''}">
            <span class="r-name">${escapeHtml(players[seat].name)}${seat === event.winner ? '<span class="r-hand">（あがり）</span>' : `<span class="r-hand">（残り${event.left[seat].length}枚）</span>`}</span>
            <span class="r-plus">${event.added[seat] > 0 ? `+${event.added[seat]}` : ''}</span>
            <b class="r-score">${event.scores[seat]}</b></li>`).join('');
        $('#round-note').textContent = `だれかが${target}点に達したら終わりです`;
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
        if (this.lookedAt && this.lookedAt === this.controller) return; // 盤を見ている間は、出し直さない
        this.recordLocalResult(this.view);
        if ($('#result').open) return;
        const players = this.view.players;
        const you = this.view.you;
        const target = this.view.target;
        const youWon = winners.includes(you);
        $('#result-title').textContent = youWon ? (winners.length > 1 ? (winners.length === players.length ? '引き分け' : '同点で勝ち') : 'あなたの勝ち') : `${winners.map(id => players[id].name).join('と')}の勝ち`;
        const order = [...players.keys()].sort((a, b) => scores[a] - scores[b]);
        $('#result-list').innerHTML = order.map(seat => `<li class="${winners.includes(seat) ? 'winner' : ''} ${seat === you ? 'mine' : ''}">
            <span class="r-name">${escapeHtml(players[seat].name)}</span>
            ${this.lastRound?.added !== undefined ? `<span class="r-plus">最後 +${this.lastRound.added[seat]}</span>` : ''}<b class="r-score ${scores[seat] >= target ? 'over' : ''}">${scores[seat]}</b></li>`).join('');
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
