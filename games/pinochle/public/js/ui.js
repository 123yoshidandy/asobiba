/**
 * 画面（タイトル・ゲーム・役の宣言・配りの結果・最後の結果・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 届いたイベントを順に再生して見せる（各イベントには、その時点の全員に見せてよい状態と、自分の手札が付いている）
 * 2人用：自分が下、相手が上
 */

import { SUIT_NAMES, GOALS, GOAL_LABELS, PLAYERS, HAND_SIZE, normalizeGoal, suitOf, rankPower, countCards } from './game.js';
import { LEVELS, normalizeLevel, suggest } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { renderHelpPictures as renderScenes } from './help-pictures.js';
import { symbolsSvg, suitIcon, cardHtml, backHtml, cardName } from './art.js';
import { fly, rectOf, reducedMotion } from './animator.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'pinochle';
const SETTINGS_KEY = 'pinochle.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1'];
const TRICKS = HAND_SIZE * 2;
// 再生の間（ミリ秒）
const STEP_MS = { deal: 900, play: 400, trick: 750, sweep: 520, meld: 1100, draw: 450 };
const MELD_GUARD_MS = 450; // 役の窓が開いた直後は、手札を押すつもりの指が「宣言しない」に当たらないように待つ

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = loadJson(key, {});
        return { level: normalizeLevel(saved.level), goal: normalizeGoal(saved.goal) };
    } catch {
        return { level: 'normal', goal: normalizeGoal() };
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
        this.pickedMeld = null; // 宣言するために選んだ役
        this.meldHidden = null; // 「盤を見る」で役の窓を閉じた場面
        this.meldGuardUntil = 0; // これより前の指・マウスの click は、役の窓で受け付けない
        this.hint = null;
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'ピノクル',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 800,
            minPlayers: PLAYERS,
            maxPlayers: PLAYERS,
            settings: [
                { key: 'level', label: 'CPU の強さ', options: Object.entries(LEVELS).map(([value, label]) => ({ value, label })) },
                { key: 'goal', label: '勝負', options: GOALS.map(value => ({ value, label: GOAL_LABELS[value] })) }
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
        this.pickedMeld = null;
        this.meldHidden = null;
        this.lastRound = null;
        this.queue = [];
        this.paused = false;
        this.view = this.controller.getView();
        this.lastSeq = this.view.events.at(-1)?.seq ?? 0; // 始めた時点までの出来事は再生しない
        this.display = this.fromView(this.view);
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.render();
        this.dealIn();
        // 始めた時点の配りは再生しないので、めくった9の点はここで知らせる
        if (this.view.trickNo === 1 && this.view.trick.length === 0 && this.view.upDix) this.toastUpDix(this.view.dealer);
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
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, ...CPU_NAMES.map(name => ({ name, isCPU: true }))];
        this.startGame({ players, options: { goal: this.settings.goal }, level: this.settings.level });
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
        this.lastRound = null;
        clearTimeout(this.timer);
        this.timer = null;
        ['#round-result', '#result', '#meld-dialog', '#log'].forEach(id => { if ($(id).open) $(id).close(); });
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
        choose('#goal', 'goal', normalizeGoal);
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
            if (dialog.id === 'result' || dialog.id === 'round-result' || dialog.id === 'meld-dialog') {
                dialog.addEventListener('cancel', event => event.preventDefault());
                return;
            }
            dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
        });

        $('#hint').addEventListener('click', () => this.showHint());
        $('#meld-hint').addEventListener('click', () => this.showHint());
        $('#meld-list').addEventListener('click', (event) => {
            const row = event.target.closest('.meld-row[data-kind]');
            if (!row || !this.canMeld()) return;
            music.play('select');
            this.pickedMeld = row.dataset.kind;
            this.renderMeldDialog();
        });
        // 指・マウスの click は、窓が開いた直後だけ受けない（キーボードの click は detail が 0）
        $('#meld-dialog').addEventListener('click', (event) => {
            if (event.detail > 0 && performance.now() < this.meldGuardUntil) {
                event.preventDefault();
                event.stopPropagation();
            }
        }, true);
        $('#meld-look').addEventListener('click', () => {
            this.meldHidden = this.meldKey();
            $('#meld-dialog').close();
            this.renderActions();
        });
        $('#open-log').addEventListener('click', () => {
            this.renderLog();
            $('#log').showModal();
            $('#log-list').scrollTop = $('#log-list').scrollHeight;
        });
        $('#meld-go').addEventListener('click', () => this.declare());
        $('#meld-pass').addEventListener('click', () => this.declare(true));
        ['#my-melds', '#opp-melds'].forEach(id => $(id).addEventListener('click', (event) => {
            const chip = event.target.closest('.chip[data-cards]');
            if (chip) this.toast(`${chip.dataset.name}：${chip.dataset.cards}`);
        }));
        $('#hand').addEventListener('click', (event) => {
            const card = event.target.closest('.card[data-card]');
            if (card) this.pickCard(card.dataset.card);
        });
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (!button || button.disabled) return;
            this.act(button.dataset.act, button.dataset);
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
        segment('#goal', GOALS.map(value => [value, GOAL_LABELS[value]]), this.settings.goal);
    }

    renderTitleArt() {
        $('#title-art').innerHTML = ['KH', 'AS', 'QS', 'JD', 'TC'].map((card, i) => cardHtml(card, { cls: `fan fan-${i}` })).join('');
    }

    // ---- 操作 ----

    idle() {
        return this.queue.length === 0 && this.timer === null && !this.stepping && !this.paused;
    }

    canPlay() {
        const view = this.view;
        return !!view && this.idle() && view.phase === 'play' && view.turn === view.you;
    }

    canMeld() {
        const view = this.view;
        return !!view && this.idle() && view.phase === 'meld' && view.turn === view.you && view.options.length > 0;
    }

    // 役を宣言する（pass なら宣言しない）
    declare(pass = false) {
        if (!this.canMeld()) return;
        if (!pass && !this.pickedMeld) return;
        const kind = this.pickedMeld;
        this.pickedMeld = null;
        $('#meld-dialog').close();
        this.controller?.send(pass ? { type: 'pass' } : { type: 'meld', kind });
    }

    // 操作のボタン（data-act）を実行する
    act(name) {
        if (name === 'play' && this.canPlay() && this.picked) this.playPicked();
        if (name === 'open-meld' && this.canMeld()) this.openMeldDialog();
    }

    pickCard(card) {
        if (!this.canPlay()) return;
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
        const led = this.view.trick[0] ? suitOf(this.view.trick[0].card) : null;
        if (!led) return 'その札は出せません';
        const hand = this.view.hand;
        if (hand.some(c => suitOf(c) === led)) {
            const lead = this.view.trick[0].card;
            return hand.some(c => suitOf(c) === led && rankPower(c) > rankPower(lead)) ? `${SUIT_NAMES[led]}の、勝てる札を出します` : `${SUIT_NAMES[led]}を出します`;
        }
        return `切り札（${SUIT_NAMES[this.view.trump]}）を出します`;
    }

    playPicked() {
        const card = this.picked;
        this.picked = null;
        this.controller?.send({ type: 'play', card });
    }

    // ---- 再生 ----

    onUpdate() {
        if (!this.controller) return;
        this.view = this.controller.getView();
        this.recordLocalResult(this.view); // 勝敗は、結果の窓を待たずに記録する（窓が出る前に戻っても残る）
        if ($('#log').open) this.renderLog();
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
            if (this.display.upDix) this.toastUpDix(this.display.dealer);
            return STEP_MS.deal;
        case 'play': {
            const from = event.seat === you ? rectOf($(`#hand .card[data-card="${event.card}"]`)) : rectOf(this.seatEl(event.seat));
            this.display = this.withState(event);
            this.render();
            const target = $(`#trick .card[data-card="${event.card}"]`);
            fly(cardHtml(event.card), from, rectOf(target), { hide: target, size: rectOf(target) });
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
            rects.forEach(({ card, rect }, i) => fly(cardHtml(card), rect, to, { delay: i * 40 }));
            this.bump(this.seatEl(event.winner));
            return STEP_MS.sweep;
        }
        case 'meld':
            this.display = this.withState(event);
            this.render();
            this.toast(`${event.seat === you ? 'あなた' : this.nameOf(event.seat)}：${event.name} ${event.points}点`);
            return STEP_MS.meld;
        case 'draw':
            this.display = this.withState(event);
            this.render();
            this.dealNew(event);
            return STEP_MS.draw;
        case 'handEnd':
            this.display = this.withState(event, { hand: [] });
            this.render();
            if (this.queue[0]?.type === 'end') this.lastRound = event; // 最後の回の点は、終わりの画面にも添える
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

    // 出来事の音。自分の札は置く、ほかの人の札は notify。取った人が味方なら capture
    playSound(event) {
        const you = this.view.you;
        switch (event.type) {
        case 'deal': return music.play('shuffle');
        case 'play': return music.play(event.seat === you ? 'place' : 'notify');
        case 'trick':
            if (event.winner === you) music.play('capture', { delay: 0.15 });
            return;
        case 'meld': return music.play(event.seat === you ? 'gain' : 'notify');
        case 'draw': return music.play('place');
        case 'handEnd': return music.play(event.detail[you].total >= event.detail[1 - you].total ? 'gain' : 'pay');
        case 'end': return music.play(event.winners.includes(you) ? 'win' : 'lose');
        }
    }

    // ---- ヒント ----

    showHint() {
        if (this.controller?.isOnline || !(this.canPlay() || this.canMeld())) return;
        const command = suggest(this.controller.game, this.view.you);
        if (!command) return;
        music.play('select');
        this.hint = { at: this.controller.game.commands.length, command };
        if (command.type === 'play') {
            this.picked = command.card;
            this.renderHand();
            this.renderActions();
        } else {
            this.pickedMeld = command.type === 'meld' ? command.kind : null;
            if ($('#meld-dialog').open) this.renderMeldDialog();
            else this.renderActions();
        }
    }

    // おすすめの札と操作のボタンに .recommended を付ける。盤面が進んだら消す
    markHint() {
        const can = this.canPlay() || this.canMeld();
        $('#hint').hidden = Boolean(this.controller?.isOnline); // ヒントはローカル対戦だけ
        $('#hint').disabled = !can;
        document.querySelectorAll('.recommended').forEach(el => el.classList.remove('recommended'));
        const hint = this.hint;
        if (!hint || this.controller?.isOnline || hint.at !== this.controller?.game.commands.length || !can) {
            this.hint = null;
            return;
        }
        if (hint.command.type === 'play') {
            $(`#hand .card[data-card="${hint.command.card}"]`)?.classList.add('recommended');
            $('#actions [data-act="play"]')?.classList.add('recommended');
        } else {
            $('#actions [data-act="open-meld"]')?.classList.add('recommended');
        }
    }

    // 席の要素（自分は自分の欄）
    seatEl(seat) {
        return seat === this.view.you ? $('#me') : $(`.seat[data-pos="${this.posOf(seat)}"]`);
    }

    posOf(seat) {
        return seat === this.view.you ? 'bottom' : 'top';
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

    // 引いた札を、手札の中で持ち上げて見せる
    dealNew(event) {
        const card = event.drawn?.[this.view.you];
        if (!card || reducedMotion()) return;
        const el = [...document.querySelectorAll('#hand .card')].find(e => e.dataset.card === card);
        el?.animate([{ transform: 'translateY(-26px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: Motion.ms(300), easing: 'cubic-bezier(.2,.8,.3,1)' });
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
        // 自分が操作できるようになったら知らせる
        const canAct = this.canPlay();
        if (canAct && !this.couldAct) music.play('turn', { delay: 0.15 });
        this.couldAct = canAct;
        if (this.canMeld() && !$('#meld-dialog').open && this.meldHidden !== this.meldKey()) this.openMeldDialog();
        if (this.view.phase === 'end' && !$('#result').open) this.showResult({ scores: this.view.scores, winners: this.view.winners });
    }

    // ---- 描く ----

    render() {
        if (!this.display) return;
        this.renderTop();
        this.renderStatus();
        this.renderSeats();
        this.renderMelds();
        this.renderStock();
        this.renderTrick();
        this.renderMe();
        this.renderHand();
        this.renderActions();
    }

    renderTop() {
        const d = this.display;
        $('#round-info').innerHTML = d.phase === 'end' ? '結果' : `第${d.round}局<span class="dir">${Math.min(d.trickNo, TRICKS)}/${TRICKS}</span>`;
    }

    // 得点・切り札
    renderStatus() {
        const d = this.display;
        const you = this.view.you;
        const goal = d.goal === 'p1000' ? '/1000点' : `/${d.goal.slice(1)}局`;
        const trump = `<span class="trump-chip" title="切り札">切り札 ${suitIcon(d.trump)}<b>${SUIT_NAMES[d.trump]}</b></span>`;
        $('#status').innerHTML = `<span class="score"><span class="team mine">あなた <b>${d.scores[you]}</b></span><span class="team">相手 <b>${d.scores[1 - you]}</b></span><span class="goal" title="先に着いた（局数なら合計が高い）ほうの勝ち">${goal}</span></span>
            <span class="trump">${trump}</span>`;
    }

    // 席の2行目：手札の枚数と、取った札の点
    seatSub(p) {
        // この局の役の点（めくった9のディクスを含む。最後のトリックの10点は含めない）
        const meld = p.melds.reduce((s, m) => s + m.points, 0) + (p.id === this.display.dealer && this.display.upDix ? 10 : 0);
        return `<span class="cnt">手札 ${p.count}</span>${meld > 0 ? `<span class="meld-pts" title="この局の役の点">役 <b>${meld}</b>点</span>` : ''}<span class="tricks" title="取った札の点札">取 <b>${p.takenPoints}</b>点</span>`;
    }

    seatHead(p, status = '') {
        const dealer = this.display.dealer === p.id ? '<span class="dealer" title="親">親</span>' : '';
        return `<span class="s-name">${escapeHtml(p.name)}</span>${dealer}${status}`;
    }

    renderSeats() {
        const d = this.display;
        d.players.filter(p => p.id !== this.view.you).forEach(p => {
            const el = $('.seat[data-pos="top"]');
            const active = this.actorSeat(d) === p.id;
            const status = active ? '<span class="thinking" aria-label="考えています"><i></i><i></i><i></i></span>' : '';
            el.className = `seat seat-top ${active ? 'active' : ''}`;
            el.dataset.seat = p.id;
            el.innerHTML = `<div class="s-head">${this.seatHead(p, status)}</div><div class="s-sub">${this.seatSub(p)}</div>`;
            // 役で見せて、まだ手に残っている札（公開の札だけ）
            const known = p.known ?? [];
            $('#opp-known').innerHTML = known.length > 0 ? `<span class="known-label">見せた札</span>${known.map(c => cardHtml(c)).join('')}` : '';
        });
    }

    // 宣言した役のチップ。押すと使った札を見られる
    meldChips(p, showEmpty) {
        const chips = p.melds.map(m => `<button type="button" class="chip" data-name="${escapeHtml(m.name)}" data-cards="${m.cards.map(c => cardName(c)).join('・')}">${escapeHtml(m.name)} <b>${m.points}</b></button>`);
        if (p.id === this.display.dealer && this.display.upDix) chips.unshift('<span class="chip">ディクス <b>10</b></span>');
        if (chips.length === 0 && showEmpty) chips.push('<span class="chip empty">役はまだありません</span>');
        return chips.join('');
    }

    renderMelds() {
        const d = this.display;
        const me = d.players[this.view.you];
        const opp = d.players[1 - this.view.you];
        $('#opp-melds').innerHTML = this.meldChips(opp, false);
        $('#my-melds').innerHTML = this.meldChips(me, true);
    }

    // 山札と、めくった札
    renderStock() {
        const d = this.display;
        if (d.stockCount > 0) {
            $('#stock').innerHTML = `<div class="pile">${backHtml()}<span class="cnt">${d.stockCount}</span></div>${d.trumpCard ? `<div class="up">${cardHtml(d.trumpCard, { cls: 'trump-card' })}<span class="stock-note">切り札</span></div>` : ''}`;
        } else {
            $('#stock').innerHTML = '<span class="chip empty">山札なし</span>';
        }
    }

    // いま操作する席
    actorSeat(d) {
        return d.phase === 'play' || d.phase === 'meld' ? d.turn : null;
    }

    // 場のトリック：相手が左、自分が右
    renderTrick() {
        const d = this.display;
        const html = d.trick.map(t => `<div class="slot slot-${this.posOf(t.seat)}">${cardHtml(t.card, { cls: t.card === d.winner ? 'winning' : '' })}</div>`).join('');
        $('#trick').innerHTML = html;
    }

    renderMe() {
        const d = this.display;
        const me = d.players[this.view.you];
        const active = this.actorSeat(d) === me.id && (this.canPlay() || this.canMeld());
        $('#me').className = `me ${active ? 'active' : ''}`;
        $('#me').innerHTML = `<span class="me-name">${escapeHtml(me.name)}</span>${d.dealer === me.id ? '<span class="dealer" title="親">親</span>' : ''}
            <span class="s-sub">${this.seatSub(me)}</span>`;
    }

    renderHand() {
        const d = this.display;
        if (!d) return;
        const playing = this.canPlay();
        const legal = playing ? this.view.legal : null;
        $('#hand').className = `hand ${playing ? 'playable' : ''}`;
        // 役で見せた札に印を付ける（同じ札が2枚なら、見せた枚数だけ）
        const shown = countCards(d.players[this.view.you].known);
        $('#hand').innerHTML = `<div class="hand-row">${d.hand.map(card => {
            const isShown = (shown[card] ?? 0) > 0;
            if (isShown) shown[card]--;
            const cls = [
                legal && !legal.includes(card) ? 'disabled' : '',
                card === this.picked ? 'picked' : '',
                isShown ? 'melded' : ''
            ].join(' ');
            return cardHtml(card, { cls, attrs: playing ? 'role="button"' : '' });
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
        const row = (label, buttons = '') => `<div class="act-label">${label}</div><div class="act-buttons">${buttons}</div>`;
        let html = '';
        if (this.canPlay()) {
            html = this.picked
                ? row('この札を出します', `${cardHtml(this.picked, { cls: 'tiny' })}<button class="btn primary" data-act="play">出す</button>`)
                : row(view.trick.length > 0 ? `${SUIT_NAMES[suitOf(view.trick[0].card)]}が出ています。出す札を選びます` : '最初の札を選びます', '<button class="btn primary" data-act="play" disabled>出す</button>');
        } else if (this.canMeld()) {
            html = row('役を宣言できます', '<button class="btn primary" data-act="open-meld">役を選ぶ</button>');
        } else if (this.idle() && view.phase !== 'end') {
            html = row(`<span class="muted">${escapeHtml(this.nameOf(this.actorSeat(view)))}の番</span>`);
        }
        $('#actions').innerHTML = html;
        this.markHint();
    }

    // ---- 役の宣言 ----

    // 役を選ぶ場面の目印（局とトリックごとに1回）
    meldKey() {
        return `${this.view.round}-${this.view.trickNo}`;
    }

    openMeldDialog() {
        this.meldHidden = null;
        this.meldGuardUntil = performance.now() + MELD_GUARD_MS;
        if (!this.view.options.some(m => m.kind === this.pickedMeld)) this.pickedMeld = null;
        this.renderMeldDialog();
        $('#meld-dialog').showModal();
    }

    renderMeldDialog() {
        const options = this.view.options;
        const rec = this.hint?.command;
        $('#meld-list').innerHTML = options.map(m => `<button type="button" class="meld-row ${m.kind === this.pickedMeld ? 'on' : ''} ${rec?.type === 'meld' && rec.kind === m.kind ? 'recommended' : ''}" role="option" aria-selected="${m.kind === this.pickedMeld}" data-kind="${m.kind}">
            <span class="m-name">${escapeHtml(m.name)}</span><span class="m-cards">${m.cards.map(c => cardHtml(c)).join('')}</span><span class="m-pts">${m.points}</span></button>`).join('');
        $('#meld-go').disabled = !this.pickedMeld;
        $('#meld-go').classList.toggle('recommended', rec?.type === 'meld' && rec.kind === this.pickedMeld);
        $('#meld-pass').classList.toggle('recommended', rec?.type === 'pass');
        $('#meld-hint').hidden = Boolean(this.controller?.isOnline);
    }

    // ---- ダイアログ ----

    showRoundResult(event) {
        const you = this.view.you;
        const [me, opp] = [event.detail[you], event.detail[1 - you]];
        $('#round-title').textContent = `第${event.round}局の結果`;
        const row = (label, a, b) => `<span>${label}</span><span class="n">${a}</span><span class="n">${b}</span>`;
        $('#round-summary').innerHTML = `<div>切り札：${suitIcon(event.trump)}<b>${SUIT_NAMES[event.trump]}</b></div>
            <div class="detail"><span class="h"></span><span class="h n">あなた</span><span class="h n">相手</span>
            ${row('役', me.meld, opp.meld)}${row('点札', me.counters, opp.counters)}${row('最後のトリック', me.last, opp.last)}${row('この局', `<b>${me.total}</b>`, `<b>${opp.total}</b>`)}</div>
            <div class="kind ${me.total >= opp.total ? 'good' : 'bad'}">${me.total > opp.total ? 'この局は あなたの勝ち' : me.total < opp.total ? 'この局は 相手の勝ち' : 'この局は 引き分け'}</div>`;
        $('#round-list').innerHTML = [you, 1 - you].map(seat => `<li class="${seat === you ? 'mine' : ''}">
            <span class="r-name">${escapeHtml(seat === you ? 'あなた' : this.view.players[seat].name)}</span>
            <span class="r-plus">${event.detail[seat].total > 0 ? `+${event.detail[seat].total}` : ''}</span>
            <b class="r-score">${event.scores[seat]}</b></li>`).join('');
        $('#round-goal').textContent = this.view.goal === 'p1000' ? '1000点に先に着いた人の勝ち（配りの終わりに決まります）' : `${this.view.goal.slice(1)}局の合計が高い人の勝ち`;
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
        this.recordLocalResult(this.view);
        if ($('#result').open || this.resultClosed) return;
        const you = this.view.you;
        const youWon = winners.includes(you);
        $('#result-title').textContent = you === null ? `${winners.map(seat => this.view.players[seat].name).join('・')}の勝ち` : youWon ? 'あなたの勝ち' : '相手の勝ち';
        const order = [winners[0], 1 - winners[0]];
        $('#result-list').innerHTML = order.map(seat => `<li class="${seat === winners[0] ? 'winner' : ''} ${seat === you ? 'mine' : ''}">
            <span class="r-name">${escapeHtml(seat === you ? 'あなた' : this.view.players[seat].name)}</span>
            ${this.lastRound?.detail !== undefined ? `<span class="r-plus">最後 +${this.lastRound.detail[seat].total}</span>` : ''}<b class="r-score">${scores[seat]}</b></li>`).join('');
        $('#result').showModal();
    }

    renderLog() {
        $('#log-list').innerHTML = (this.view?.logs ?? []).map(text => `<li>${escapeHtml(text)}</li>`).join('');
    }

    toastUpDix(dealer) {
        this.toast(`${dealer === this.view.you ? 'あなた' : this.nameOf(dealer)}：ディクス（めくった9）10点`);
    }

    toast(message) {
        const el = $('#toast');
        el.textContent = message;
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 1800);
    }
}
