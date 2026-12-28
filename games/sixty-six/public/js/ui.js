/**
 * 画面（タイトル・ゲーム・配りの結果・最後の結果・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 届いたイベントを順に再生して見せる（各イベントには、その時点の全員に見せてよい状態と、自分の手札が付いている）
 * 席は、自分を下、相手を上に置く
 */

import { SUIT_NAMES, TARGETS, DEFAULT_TARGET, PLAYERS, GOAL, normalizeTarget, suitOf, marriagePoints } from './game.js';
import { LEVELS, normalizeLevel, suggest } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { renderHelpPictures as renderScenes } from './help-pictures.js';
import { symbolsSvg, suitIcon, cardHtml, backHtml } from './art.js';
import { fly, rectOf, reducedMotion } from './animator.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'sixty-six';
const SETTINGS_KEY = 'sixty-six.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAME = 'CPU1';
// 「山札を閉じる」の2回押し：2回目を待つ時間と、続けざまの押下を数えない時間（ミリ秒）
const CLOSE_ARM_MS = 4000;
const CLOSE_GUARD_MS = 450;
// 再生の間（ミリ秒）
const STEP_MS = { deal: 600, swap: 800, close: 750, play: 420, marry: 900, trick: 750, sweep: 520, draw: 360 };

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = loadJson(key, {});
        return { level: normalizeLevel(saved.level), target: normalizeTarget(saved.target) };
    } catch {
        return { level: 'normal', target: DEFAULT_TARGET };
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
        this.picked = null;     // 出すために選んだ札
        this.hint = null;
        this.closeArm = null;   // 「山札を閉じる」を1回押した状態
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'シックスティシックス',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 800,
            minPlayers: PLAYERS,
            maxPlayers: PLAYERS,
            settings: [
                { key: 'level', label: 'CPU の強さ', options: Object.entries(LEVELS).map(([value, label]) => ({ value, label })) },
                { key: 'target', label: '目標のゲーム点', options: TARGETS.map(value => ({ value, label: `${value}点` })) }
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
        this.resultClosed = false;
        this.controller?.stop();
        this.controller = null;
        this.disarmClose();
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
        // 戻る操作などで窓が閉じたときも、先へ進める
        $('#round-result').addEventListener('close', () => this.resumeAfterResult());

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
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (!button || button.disabled) return;
            this.act(button.dataset.act, event);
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
        segment('#target', TARGETS.map(value => [value, `${value}点`]), this.settings.target);
    }

    renderTitleArt() {
        $('#title-art').innerHTML = ['TS', 'KH', 'QH', 'AD', 'JC'].map((card, i) => cardHtml(card, { cls: `fan fan-${i}`, trump: 'H' })).join('');
    }

    // ---- 操作 ----

    idle() {
        return this.queue.length === 0 && this.timer === null && !this.stepping && !this.paused;
    }

    canAct() {
        const view = this.view;
        return !!view && this.idle() && view.phase === 'play' && view.turn === view.you;
    }

    // 操作のボタン（data-act）を実行する
    act(name, event) {
        if (!this.canAct()) return;
        if (name === 'swap' && this.view.canSwap) {
            music.play('select');
            this.picked = null;
            return this.controller?.send({ type: 'swap' });
        }
        if (name === 'close' && this.view.canClose) {
            // 失敗すると取り消せないので、2回押して決める
            if (!this.closeArmed()) {
                this.armClose();
                // キーボードで押したときは、描き直したボタンにフォーカスを戻す（detail はキーボードだと 0）
                if (event?.detail === 0) $('#actions [data-act="close"]')?.focus();
                return;
            }
            if (event?.detail > 0 && performance.now() - this.closeArm.at < CLOSE_GUARD_MS) return;
            this.disarmClose();
            music.play('select');
            this.picked = null;
            return this.controller?.send({ type: 'close' });
        }
        if ((name === 'play' || name === 'play-marry') && this.picked) this.playPicked(name === 'play-marry');
    }

    // 1回目を押したときの手番・手札・選んだ札。どれかが変わったら、押していない状態に戻す
    closeKey() {
        const view = this.view;
        return [view.round, view.turn, view.hand.join(), this.picked].join('/');
    }

    closeArmed() {
        if (this.closeArm && (!this.canAct() || !this.view.canClose || this.closeArm.key !== this.closeKey())) this.disarmClose();
        return !!this.closeArm;
    }

    armClose() {
        const timer = setTimeout(() => {
            this.closeArm = null;
            this.renderActions();
        }, CLOSE_ARM_MS);
        this.closeArm = { key: this.closeKey(), at: performance.now(), timer };
        this.renderActions();
    }

    disarmClose() {
        clearTimeout(this.closeArm?.timer);
        this.closeArm = null;
    }

    pickCard(card) {
        if (!this.canAct()) return;
        if (!this.view.legal.includes(card)) {
            music.play('error');
            this.toast(this.illegalReason());
            return;
        }
        // 選んだ札をもう一度押したら出す（マリッジを宣言できる札なら、宣言して出す）
        if (this.picked === card) return this.playPicked(this.view.marriage.includes(card));
        music.play('select');
        this.picked = card;
        this.renderHand();
        this.renderActions();
    }

    // 出せない理由（山札を閉じたあと・なくなったあとの決まり）
    illegalReason() {
        const view = this.view;
        const led = view.trick[0] ? suitOf(view.trick[0].card) : null;
        if (!led) return 'その札は出せません';
        return view.hand.some(c => suitOf(c) === led) ? `${SUIT_NAMES[led]}を出します（勝てる札があれば勝てる札）` : '切り札があれば、切り札を出します';
    }

    playPicked(marry) {
        const card = this.picked;
        this.picked = null;
        this.controller?.send(marry ? { type: 'play', card, marry: true } : { type: 'play', card });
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
        if (!this.controller || !this.paused || $('#round-result').open) return;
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
            this.render();
            this.dealIn();
            return STEP_MS.deal;
        case 'swap': {
            // 取った札が、表向きの切り札の位置から、交換した人の席（自分なら手札）へ飛ぶ
            const from = rectOf($('#stock .stock-trump .card'));
            this.display = this.withState(event, { received: event.seat === you ? [event.took] : [] });
            this.render();
            const target = event.seat === you ? $(`#hand .card[data-card="${event.took}"]`) : this.seatEl(event.seat);
            fly(cardHtml(event.took, { trump: event.state.trump }), from, rectOf(target), { hide: event.seat === you ? target : null, size: event.seat === you ? rectOf(target) : null });
            this.toast(`${this.nameOf(event.seat)}が切り札の9を交換しました`);
            return STEP_MS.swap;
        }
        case 'close':
            this.display = this.withState(event);
            this.render();
            this.toast(`${this.nameOf(event.seat)}が山札を閉じました`);
            return STEP_MS.close;
        case 'play': {
            const from = event.seat === you ? rectOf($(`#hand .card[data-card="${event.card}"]`)) : rectOf(this.seatEl(event.seat));
            this.display = this.withState(event);
            this.render();
            const target = $(`#trick .card[data-card="${event.card}"]`);
            fly(cardHtml(event.card, { trump: event.state.trump }), from, rectOf(target), { hide: target, size: rectOf(target) });
            if (event.marry) {
                this.toast(`${this.nameOf(event.seat)}のマリッジ！ ${SUIT_NAMES[event.marry.suit]} +${event.marry.points}点`);
                return STEP_MS.marry;
            }
            return STEP_MS.play;
        }
        case 'trick':
            // 取る札を光らせて見せる。続けて取った人へ集める
            this.display.winner = event.cards.find(t => t.seat === event.winner).card;
            this.renderTrick();
            this.queue.unshift({ type: 'sweep', winner: event.winner, state: event.state, hand: event.hand });
            return STEP_MS.trick;
        case 'sweep': {
            const rects = [...document.querySelectorAll('#trick .card')].map(el => ({ card: el.dataset.card, rect: rectOf(el) }));
            this.display = this.withState(event);
            this.render();
            const to = rectOf(this.seatEl(event.winner));
            rects.forEach(({ card, rect }, i) => fly(cardHtml(card, { trump: event.state.trump }), rect, to, { delay: i * 40 }));
            this.bump(this.seatEl(event.winner));
            return STEP_MS.sweep;
        }
        case 'draw': {
            // 山札から、引いた人の席（自分なら手札）へ飛ぶ
            const from = rectOf($('#stock .stock-pile .card')) ?? rectOf($('#stock .stock-trump .card'));
            const before = this.display.hand;
            const received = event.seat === you ? event.hand.filter(c => !before.includes(c)) : [];
            this.display = this.withState(event, { received });
            this.render();
            const target = event.seat === you ? $(`#hand .card[data-card="${received[0]}"]`) : this.seatEl(event.seat);
            fly(backHtml(), from, rectOf(target), { hide: event.seat === you ? target : null, size: event.seat === you ? rectOf(target) : null });
            return STEP_MS.draw;
        }
        case 'dealEnd':
            this.display = this.withState(event, { hand: [] });
            this.render();
            if (this.queue[0]?.type === 'end') return 0; // 最後の回は、終わりの画面に理由と点を出す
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
        case 'swap': return music.play('draw');
        case 'close': return music.play('notify');
        case 'play':
            if (event.marry) music.play('gain', { delay: 0.12 });
            return music.play(event.seat === you ? 'place' : 'notify');
        case 'trick':
            if (event.winner === you) music.play('capture', { delay: 0.15 });
            return;
        case 'draw': return event.seat === you ? music.play('draw') : undefined;
        case 'dealEnd': return music.play(event.winner === you ? 'gain' : 'pay');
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
        if (command.type === 'play') this.picked = command.card;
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
            $(`#actions [data-act="${c.marry ? 'play-marry' : 'play'}"]`)?.classList.add('recommended');
        }
        if (c.type === 'swap' || c.type === 'close') $(`#actions [data-act="${c.type}"]`)?.classList.add('recommended');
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
                { duration: Motion.ms(260), delay: Motion.ms(i * 40), easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' });
        });
    }

    bump(el) {
        if (!el || reducedMotion()) return;
        el.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.06)', offset: 0.4 }, { transform: 'scale(1)' }], { duration: Motion.ms(320), delay: Motion.ms(380) });
    }

    // 再生が終わったあと：選んでいた札を、今できることに合わせる。終わっていれば結果を出す
    afterIdle() {
        if (!this.canAct() || !this.view.legal.includes(this.picked)) this.picked = null;
        // 出せる札が1枚だけなら、選んだ状態にしておく
        if (this.canAct() && this.view.legal.length === 1) this.picked = this.view.legal[0];
        this.renderHand();
        this.renderActions();
        // 自分が操作できるようになったら知らせる
        const canAct = this.canAct();
        if (canAct && !this.couldAct) music.play('turn', { delay: 0.15 });
        this.couldAct = canAct;
        if (this.view.phase === 'end' && !$('#result').open) this.showResult({ gamePoints: this.view.gamePoints, winners: this.view.winners });
    }

    // ---- 描く ----

    render() {
        if (!this.display) return;
        this.renderTop();
        this.renderStatus();
        this.renderSeats();
        this.renderTable();
        this.renderMe();
        this.renderHand();
        this.renderActions();
    }

    renderTop() {
        const d = this.display;
        const you = this.view.you;
        $('#round-info').innerHTML = d.phase === 'end' ? '結果'
            : `第${d.round}回<span class="dir" title="ゲーム点（あなた－相手）">ゲーム <b>${d.gamePoints[you]}</b>－<b>${d.gamePoints[1 - you]}</b>／${d.target}</span>`;
    }

    // 札の点（この配りで取った点）と切り札
    renderStatus() {
        const d = this.display;
        const you = this.view.you;
        const me = d.players[you];
        const opp = d.players[1 - you];
        $('#status').innerHTML = `<span class="score"><span class="team mine" title="あなたの点">あなた <b>${me.points}</b></span><span class="team" title="相手の点">相手 <b>${opp.points}</b></span><span class="goal" title="先に着いたほうがこの配りの勝ち">/${GOAL}点</span></span>
            <span class="trump"><span class="trump-chip" title="切り札">${suitIcon(d.trump)}<b>切り札 ${SUIT_NAMES[d.trump]}</b></span></span>`;
    }

    // 席の2行目：宣言したマリッジ・取ったトリック
    seatSub(p) {
        const d = this.display;
        const melds = d.melds.filter(m => m.seat === p.id).map(m => `<span class="meld" title="${SUIT_NAMES[m.suit]}のマリッジ ${m.points}点">${suitIcon(m.suit)}${m.points}</span>`).join('');
        const closed = d.closedBy === p.id ? '<span class="role closer">閉じた</span>' : '';
        return `${closed}${melds}<span class="tricks" title="取ったトリック">取 <b>${p.tricks}</b></span>`;
    }

    seatHead(p, status = '') {
        const dealer = this.display.dealer === p.id ? '<span class="dealer" title="親">親</span>' : '';
        return `<span class="s-name">${escapeHtml(p.name)}</span>${dealer}${status}`;
    }

    // いま操作する席
    actorSeat(d) {
        return d.phase === 'play' ? d.turn : null;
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
        el.innerHTML = `<div class="s-main"><div class="s-head">${this.seatHead(p, status)}</div><div class="s-sub">${this.seatSub(p)}</div></div><div class="opp-hand" aria-label="相手の手札 ${p.count}枚">${backs}</div>`;
    }

    // 卓：山札と表向きの切り札、出されたトリック
    renderTable() {
        const d = this.display;
        let stock = '';
        if (d.stockCount > 0 || d.trumpCard) {
            const trumpCard = d.trumpCard ? `<div class="stock-trump ${d.closedBy !== null ? 'dim' : ''}">${cardHtml(d.trumpCard, { trump: d.trump })}</div>` : '';
            const pile = d.stockCount > 1 ? `<div class="stock-pile">${backHtml()}<span class="stock-count" title="山札の枚数">${d.stockCount}</span>${d.closedBy !== null ? '<span class="stock-closed">閉</span>' : ''}</div>` : '';
            stock = `${trumpCard}${pile}`;
        }
        $('#stock').innerHTML = stock;
        $('#stock').className = `stock ${d.closedBy !== null ? 'closed' : ''} ${d.stockCount <= 1 ? 'last' : ''}`;
        this.renderTrick();
    }

    renderTrick() {
        const d = this.display;
        $('#trick').innerHTML = d.trick.map(t => {
            const pos = t.seat === this.view.you ? 'bottom' : 'top';
            return `<div class="slot slot-${pos}">${cardHtml(t.card, { cls: t.card === d.winner ? 'winning' : '', trump: d.trump })}</div>`;
        }).join('');
    }

    renderMe() {
        const d = this.display;
        const me = d.players[this.view.you];
        const active = this.actorSeat(d) === me.id && this.canAct();
        $('#me').className = `me ${active ? 'active' : ''}`;
        $('#me').innerHTML = `<span class="me-name">${escapeHtml(me.name)}</span>${d.dealer === me.id ? '<span class="dealer" title="親">親</span>' : ''}
            <span class="s-sub">${this.seatSub(me)}</span>`;
    }

    renderHand() {
        const d = this.display;
        if (!d) return;
        const playing = this.canAct();
        const legal = playing ? this.view.legal : null;
        $('#hand').className = `hand ${playing ? 'playable' : ''}`;
        $('#hand').innerHTML = `<div class="hand-row">${d.hand.map(card => {
            const cls = [
                legal && !legal.includes(card) ? 'disabled' : '',
                card === this.picked ? 'picked' : '',
                (d.received ?? []).includes(card) ? 'received' : '',
                playing && this.view.marriage.includes(card) ? 'marriage' : ''
            ].join(' ');
            return cardHtml(card, { cls, trump: d.trump, attrs: playing ? 'role="button"' : '' });
        }).join('')}</div>`;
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
        const row = (label, buttons = '', extra = '') => `<div class="act-label"><span class="act-text">${label}</span>${extra}</div><div class="act-buttons">${buttons}</div>`;
        let html = '';
        const armed = this.closeArmed(); // できなくなったら、ここで戻る
        if (this.canAct()) {
            const picked = this.picked;
            const marry = picked && view.marriage.includes(picked);
            const extra = `${view.canSwap ? '<button class="btn chip" data-act="swap" aria-label="切り札の9を交換" title="切り札の9を表向きの切り札と交換">9を交換</button>' : ''}${view.canClose ? `<button class="btn chip${armed ? ' armed' : ''}" data-act="close">${armed ? 'もう一度押すと閉じる' : '山札を閉じる'}</button>` : ''}`;
            let label;
            let buttons;
            if (!picked) {
                label = '出す札を選びます';
                buttons = '<button class="btn primary" data-act="play" disabled>出す</button>';
            } else if (marry) {
                const points = marriagePoints(suitOf(picked), view.trump);
                label = `${cardHtml(picked, { cls: 'tiny', trump: d.trump })}<b>マリッジ +${points}</b>`;
                buttons = '<button class="btn primary" data-act="play-marry">宣言して出す</button><button class="btn secondary" data-act="play">宣言せず出す</button>';
            } else {
                label = `${cardHtml(picked, { cls: 'tiny', trump: d.trump })}<span>この札を出します</span>`;
                buttons = '<button class="btn primary" data-act="play">出す</button>';
            }
            html = row(label, buttons, extra);
        } else if (this.idle() && view.phase !== 'end') {
            const seat = this.actorSeat(view);
            html = row(`<span class="muted">${escapeHtml(this.nameOf(seat))}${seat === view.you ? 'の番' : 'が考えています'}</span>`);
        }
        $('#actions').innerHTML = html;
        this.markHint();
    }

    // ---- ダイアログ ----

    // 配りの終わりの説明
    dealText(event) {
        const you = this.view.you;
        const who = this.nameOf(event.winner);
        if (event.reason === 'closeFail') {
            return event.winner === you ? '相手が山札を閉じたのに、66点に着けませんでした' : '山札を閉じたのに、66点に着けませんでした';
        }
        if (event.reason === 'lastTrick') return `だれも66点に着かず、最後のトリックを取った${who}の勝ち`;
        const how = event.kind === 'schwarz' ? '（負けた人はトリックなし）' : event.kind === 'schneider' ? '（負けた人は33点未満）' : '';
        return `${who}が66点に着きました${how}`;
    }

    showDealResult(event) {
        const you = this.view.you;
        $('#round-title').textContent = `第${event.round}回の結果`;
        $('#round-summary').innerHTML = `<div>${escapeHtml(this.dealText(event))}</div>
            <div class="kind ${event.winner === you ? 'good' : 'bad'}">${event.winner === you ? 'あなた' : escapeHtml(this.nameOf(event.winner))}に <b>${event.gain}</b> ゲーム点</div>`;
        const order = [you, 1 - you];
        $('#round-list').innerHTML = order.map(seat => `<li class="${seat === you ? 'mine' : ''}">
            <span class="r-name">${escapeHtml(this.view.players[seat].name)}<small>${event.points[seat]}点</small></span>
            <span class="r-plus">${event.winner === seat ? `+${event.gain}` : ''}</span>
            <b class="r-score">${event.gamePoints[seat]}</b></li>`).join('');
        $('#round-goal').textContent = `ゲーム点が${this.view.target}点に先に着いた人の勝ちです`;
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

    showResult({ gamePoints, winners }) {
        this.recordLocalResult(this.view);
        if ($('#result').open || this.resultClosed) return;
        const you = this.view.you;
        $('#result-title').textContent = winners.includes(you) ? 'あなたの勝ち' : `${this.view.players[winners[0]].name}の勝ち`;
        const order = [winners[0], 1 - winners[0]];
        // 最後の配りが終わった理由と、その配りの札の点
        const last = this.view.events.findLast(e => e.type === 'dealEnd');
        $('#result-deal').hidden = !last;
        $('#result-deal').textContent = last ? this.dealText(last) : '';
        $('#result-list').innerHTML = order.map(seat => `<li class="${seat === winners[0] ? 'winner' : ''} ${seat === you ? 'mine' : ''}">
            <span class="r-name">${escapeHtml(this.nameOf(seat))}${last ? `<small>最後の配り ${last.points[seat]}点</small>` : ''}</span>
            ${last ? `<span class="r-plus">最後 +${last.winner === seat ? last.gain : 0}</span>` : ''}<b class="r-score">${gamePoints[seat]}</b></li>`).join('');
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
