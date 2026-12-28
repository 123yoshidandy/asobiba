/**
 * 画面（タイトル・ゲーム・配りの結果・最後の結果・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 届いたイベントを順に再生して見せる（各イベントには、その時点の全員に見せてよい状態と、自分の手札が付いている）
 * 席は、自分を下にして、時計回りに 左 → 上 → 右 と並べる。上の席が味方
 */

import {
    SUIT_NAMES, TARGETS, DEFAULT_TARGET, PLAYERS, DUEL_PLAYERS, HAND_SIZE, VARIANTS, VARIANT_NAMES,
    normalizeTarget, normalizeVariant, playersFor, suitOf, teamOf, cardText
} from './game.js';
import { LEVELS, normalizeLevel, suggest } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { renderHelpPictures as renderScenes } from './help-pictures.js';
import { symbolsSvg, suitIcon, cardHtml } from './art.js';
import { fly, rectOf, reducedMotion } from './animator.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'whist';
const SETTINGS_KEY = 'whist.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3'];
const POSITIONS = ['bottom', 'left', 'top', 'right'];
// 手札の見せ方：切り札を左に、そのあとはできるだけ赤と黒が交互になる順（画面だけの並び。強い順はそのまま）
function alternateColors(hand) {
    const red = (suit) => suit === 'H' || suit === 'D';
    const suits = [...new Set(hand.map(suitOf))];
    const order = suits.splice(0, 1);
    while (suits.length > 0) {
        const last = red(order.at(-1));
        const count = (isRed) => suits.filter(s => red(s) === isRed).length;
        // 前と違う色を選ぶ。同じ色しか残っていなければ、そのまま続ける
        const color = count(!last) > 0 ? !last : last;
        order.push(...suits.splice(suits.findIndex(s => red(s) === color), 1));
    }
    return order.flatMap(suit => hand.filter(c => suitOf(c) === suit));
}

// 再生の間（ミリ秒）
const STEP_MS = { deal: 900, play: 400, trick: 750, sweep: 520, draw: 900 };

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = loadJson(key, {});
        return { level: normalizeLevel(saved.level), target: normalizeTarget(saved.target), variant: normalizeVariant(saved.variant) };
    } catch {
        return { level: 'normal', target: DEFAULT_TARGET, variant: 'standard' };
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
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'ウィスト',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 800,
            minPlayers: DUEL_PLAYERS,
            maxPlayers: PLAYERS,
            settings: [
                { key: 'variant', label: '遊び方', options: VARIANTS.map(value => ({ value, label: VARIANT_NAMES[value] })) },
                { key: 'level', label: 'CPU の強さ', options: Object.entries(LEVELS).map(([value, label]) => ({ value, label })) },
                { key: 'target', label: '目標の点', options: TARGETS.map(value => ({ value, label: `${value}点` })) }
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
        // ロビーの人数の表示と「CPU を追加」は、部屋の設定に合わせる（サーバーの maxPlayersFor と同じ）
        Object.defineProperty(this.online, 'maxPlayers', {
            get: () => {
                const settings = this.online.controller?.lobby?.settings ?? {};
                return settings.variant === 'german' ? DUEL_PLAYERS : PLAYERS;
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

    // オンライン対戦は、確かめてから部屋を出る（抜けた席は CPU が引き継ぐ）
    goHome() {
        if (this.controller?.isOnline) return this.online.confirmLeave();
        this.showTitle();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const names = CPU_NAMES.slice(0, playersFor(this.settings.variant) - 1);
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, ...names.map(name => ({ name, isCPU: true }))];
        const options = { target: this.settings.target, ...(this.settings.variant === 'german' ? { variant: 'german' } : {}) };
        this.startGame({ players, options, level: this.settings.level });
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
        ['#round-result', '#result', '#log-dialog'].forEach(id => { if ($(id).open) $(id).close(); });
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
        choose('#variant', 'variant', normalizeVariant);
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
        $('#open-log').addEventListener('click', () => this.showLog());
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
        segment('#variant', [['standard', '4人組戦'], ['german', '2人ジャーマン']], this.settings.variant);
        segment('#level', Object.entries(LEVELS), this.settings.level);
        segment('#target', TARGETS.map(value => [value, `${value}点`]), this.settings.target);
    }

    renderTitleArt() {
        $('#title-art').innerHTML = ['AS', 'KH', 'QS', 'JD', 'TC'].map((card, i) => cardHtml(card, { cls: `fan fan-${i}` })).join('');
    }

    // ---- 操作 ----

    idle() {
        return this.queue.length === 0 && this.timer === null && !this.stepping && !this.paused;
    }

    canPlay() {
        const view = this.view;
        return !!view && this.idle() && view.phase === 'play' && view.turn === view.you;
    }

    // 操作のボタン（data-act）を実行する
    act(name) {
        if (name === 'play' && this.canPlay() && this.picked) this.playPicked();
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
        return led ? `${SUIT_NAMES[led]}を出します` : 'その札は出せません';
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
            const rects = [...document.querySelectorAll('#trick .slot:not(.slot-stock) .card')].map(el => ({ card: el.dataset.card, rect: rectOf(el) }));
            this.display = this.withState(event);
            this.render();
            const to = rectOf(this.seatEl(event.winner));
            rects.forEach(({ card, rect }, i) => fly(cardHtml(card), rect, to, { delay: i * 40 }));
            this.bump(this.seatEl(event.winner));
            return STEP_MS.sweep;
        }
        case 'draw': {
            // 表向きの札は取った人へ。引いた札は、自分の分だけわかる
            const before = this.display.hand;
            const from = rectOf($('#trick .slot-stock .card'));
            this.display = this.withState(event);
            this.render();
            const drawn = event.hand.find(c => !before.includes(c) && c !== event.card);
            const took = event.winner === you ? `あなたが ${cardText(event.card)} を取りました` : `${this.nameOf(event.winner)}が ${cardText(event.card)} を取り、あなたは ${drawn ? cardText(drawn) : '1枚'} を引きました`;
            this.toast(event.state.stage === 2 ? `${took}。ここから後半` : took);
            if (from) fly(cardHtml(event.card), from, rectOf(this.seatEl(event.winner)), {});
            return STEP_MS.draw;
        }
        case 'handEnd':
            this.display = this.withState(event, { hand: [] });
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

    // 出来事の音。自分の札は置く、ほかの人の札は notify。取った人が味方なら capture
    playSound(event) {
        const you = this.view.you;
        switch (event.type) {
        case 'deal': return music.play('shuffle');
        case 'play': return music.play(event.seat === you ? 'place' : 'notify');
        case 'trick':
            if (teamOf(event.winner) === teamOf(you)) music.play('capture', { delay: 0.15 });
            return;
        case 'handEnd': return music.play(event.team === teamOf(you) ? 'gain' : 'pay');
        case 'end': return music.play(event.winners.includes(you) ? 'win' : 'lose');
        }
    }

    // ---- ヒント ----

    showHint() {
        if (!this.canPlay() || this.controller?.isOnline) return;
        const command = suggest(this.controller.game, this.view.you);
        if (!command) return;
        music.play('select');
        this.hint = { at: this.controller.game.commands.length, command };
        this.picked = command.card;
        this.renderHand();
        this.renderActions();
    }

    // おすすめの札と操作のボタンに .recommended を付ける。盤面が進んだら消す
    markHint() {
        const can = this.canPlay();
        $('#hint').hidden = Boolean(this.controller?.isOnline); // ヒントはローカル対戦だけ
        $('#hint').disabled = !can;
        document.querySelectorAll('.recommended').forEach(el => el.classList.remove('recommended'));
        const hint = this.hint;
        if (!hint || this.controller?.isOnline || hint.at !== this.controller?.game.commands.length || !can) {
            this.hint = null;
            return;
        }
        $(`#hand .card[data-card="${hint.command.card}"]`)?.classList.add('recommended');
        $('#actions [data-act="play"]')?.classList.add('recommended');
    }

    // 席の要素（自分は自分の欄）
    seatEl(seat) {
        return seat === this.view.you ? $('#me') : $(`.seat[data-pos="${this.posOf(seat)}"]`);
    }

    posOf(seat) {
        if (this.duel()) return seat === this.view.you ? 'bottom' : 'top';
        return POSITIONS[(seat - this.view.you + 4) % 4];
    }

    // ジャーマンホイスト（2人）か
    duel() {
        return this.view.players.length === DUEL_PLAYERS;
    }

    // 自分の側の呼び名
    mineLabel() {
        return this.duel() ? 'あなた' : '味方';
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
        if (!this.canPlay() || !this.view.legal.includes(this.picked)) this.picked = null;
        // 出せる札が1枚だけなら、選んだ状態にしておく
        if (this.canPlay() && this.view.legal.length === 1) this.picked = this.view.legal[0];
        this.renderHand();
        this.renderActions();
        // 自分が操作できるようになったら知らせる
        const canAct = this.canPlay();
        if (canAct && !this.couldAct) music.play('turn', { delay: 0.15 });
        this.couldAct = canAct;
        if (this.view.phase === 'end' && !$('#result').open) this.showResult({ scores: this.view.scores, winners: this.view.winners });
    }

    // ---- 描く ----

    render() {
        if (!this.display) return;
        this.renderTop();
        this.renderStatus();
        this.renderSeats();
        this.renderTrick();
        this.renderMe();
        this.renderHand();
        this.renderActions();
    }

    renderTop() {
        const d = this.display;
        const stage = this.duel() ? (d.stage === 1 ? '前半' : '後半') : '';
        $('#round-info').innerHTML = d.phase === 'end' ? '結果' : `第${d.round}回<span class="dir">${stage}${Math.min(d.trickNo, HAND_SIZE)}/${HAND_SIZE}</span>`;
    }

    // 得点・切り札・取ったトリック
    renderStatus() {
        const d = this.display;
        const mine = teamOf(this.view.you);
        const trump = `<span class="trump-chip" title="切り札">切り札 ${suitIcon(d.trump)}<b>${SUIT_NAMES[d.trump]}</b></span><span class="tricks-chip" title="取ったトリック（${this.mineLabel()}－相手）">取 <b>${d.teamTricks[mine]}</b>－<b>${d.teamTricks[1 - mine]}</b></span>`;
        $('#status').innerHTML = `<span class="score"><span class="team mine">${this.mineLabel()} <b>${d.scores[mine]}</b></span><span class="team">相手 <b>${d.scores[1 - mine]}</b></span><span class="goal" title="先に着いたほうの勝ち">/${d.target}点</span></span>
            <span class="trump">${trump}</span>`;
    }

    // 席の2行目：取ったトリック
    seatSub(p) {
        return `<span class="tricks" title="取ったトリック">取 <b>${p.tricks}</b></span>`;
    }

    seatHead(p, status = '') {
        const dealer = this.display.dealer === p.id ? '<span class="dealer" title="親">親</span>' : '';
        return `<span class="s-name">${escapeHtml(p.name)}</span>${dealer}${status}`;
    }

    renderSeats() {
        const d = this.display;
        // 2人のときは左右の席を出さない
        document.querySelectorAll('#table .seat').forEach(el => { el.hidden = true; });
        d.players.filter(p => p.id !== this.view.you).forEach(p => {
            const el = $(`.seat[data-pos="${this.posOf(p.id)}"]`);
            el.hidden = false;
            const active = this.actorSeat(d) === p.id;
            const status = active ? '<span class="thinking" aria-label="考えています"><i></i><i></i><i></i></span>' : '';
            el.className = `seat seat-${this.posOf(p.id)} ${active ? 'active' : ''} ${teamOf(p.id) === teamOf(this.view.you) ? 'ally' : ''}`;
            el.dataset.seat = p.id;
            const ally = teamOf(p.id) === teamOf(this.view.you) ? '<span class="ally-tag">味方</span>' : '';
            el.innerHTML = `<div class="s-head">${this.seatHead(p, status)}</div><div class="s-sub">${ally}${this.seatSub(p)}</div>`;
        });
    }

    // いま操作する席
    actorSeat(d) {
        return d.phase === 'play' ? d.turn : null;
    }

    // 場のトリック。最初の札が出るまでは、親の表向きの札（切り札を決めた札）を見せる
    renderTrick() {
        const d = this.display;
        let html = '';
        if (d.variant !== 'german' && d.trick.length === 0 && d.trumpHeld && d.phase === 'play') {
            html = `<div class="slot slot-center">${cardHtml(d.trumpCard, { cls: 'trump-card' })}<span class="up-note">${escapeHtml(this.nameOf(d.dealer))}の最後の札＝切り札${SUIT_NAMES[d.trump]}</span></div>`;
        }
        if (d.variant === 'german' && d.stage === 1 && d.upcard) {
            html += `<div class="slot slot-stock">${cardHtml(d.upcard, { cls: 'trump-card' })}<span class="up-note">表向き・山${d.stockCount}</span></div>`;
        }
        html += d.trick.map(t => `<div class="slot slot-${this.posOf(t.seat)}">${cardHtml(t.card, { cls: t.card === d.winner ? 'winning' : '' })}</div>`).join('');
        $('#trick').innerHTML = html;
    }

    renderMe() {
        const d = this.display;
        const me = d.players[this.view.you];
        const active = this.actorSeat(d) === me.id && this.canPlay();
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
        // 親の手札では、表向きにした札に印を付ける
        const marked = d.dealer === this.view.you && d.trumpHeld ? d.trumpCard : null;
        $('#hand').innerHTML = `<div class="hand-row">${alternateColors(d.hand).map(card => {
            const cls = [
                legal && !legal.includes(card) ? 'disabled' : '',
                card === this.picked ? 'picked' : '',
                card === marked ? 'trump-card' : ''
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
        } else if (this.idle() && view.phase !== 'end') {
            html = row(`<span class="muted">${escapeHtml(this.nameOf(this.actorSeat(view)))}の番</span>`);
        }
        $('#actions').innerHTML = html;
        this.markHint();
    }

    // ---- ダイアログ ----

    // 組の名前（自分の組は「あなたの組」）
    teamName(team) {
        const you = this.view.you;
        const players = this.view.players;
        if (this.duel()) return team === you ? 'あなた' : players[team].name;
        const names = [team, team + 2].map(seat => (seat === you ? 'あなた' : players[seat].name));
        return `${team === teamOf(you) ? '味方' : '相手'}（${names.join('・')}）`;
    }

    showLog() {
        const logs = this.view?.logs ?? [];
        $('#log').innerHTML = logs.map(text => `<li class="${/^第\d+回/.test(text) ? 'head' : ''}">${escapeHtml(text)}</li>`).join('');
        $('#log-dialog').showModal();
        $('#log').scrollTop = $('#log').scrollHeight;
    }

    // 1回の結果の要約（回の窓と、最後の結果の窓で使う）
    handSummaryHtml(event) {
        const mine = teamOf(this.view.you);
        const kind = event.points === 0 ? '6トリックまでは点になりません' : `${event.team === mine ? this.mineLabel() : '相手'}に <b>${event.points}</b> 点`;
        return `<div>切り札：${suitIcon(event.trump)}<b>${SUIT_NAMES[event.trump]}</b></div>
            <div>${this.duel() ? '後半の' : ''}トリック：${this.mineLabel()} <b>${event.teamTricks[mine]}</b>－相手 <b>${event.teamTricks[1 - mine]}</b>（7以上で点）</div>
            <div class="kind ${event.team === mine ? 'good' : 'bad'}">${kind}</div>`;
    }

    showRoundResult(event) {
        const mine = teamOf(this.view.you);
        $('#round-title').textContent = `第${event.round}回の結果`;
        $('#round-summary').innerHTML = this.handSummaryHtml(event);
        const order = [mine, 1 - mine];
        $('#round-list').innerHTML = order.map(team => `<li class="${team === mine ? 'mine' : ''}">
            <span class="r-name">${escapeHtml(this.teamName(team))}</span>
            <span class="r-plus">${event.team === team && event.points > 0 ? `+${event.points}` : ''}</span>
            <b class="r-score">${event.scores[team]}</b></li>`).join('');
        $('#round-goal').textContent = `${this.view.target}点に先に着いた組の勝ちです`;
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
        const winTeam = teamOf(winners[0]);
        $('#result-title').textContent = you === null ? `${winners.map(seat => this.view.players[seat].name).join('・')}の${this.duel() ? '' : '組の'}勝ち`
            : youWon ? `${this.mineLabel()}の勝ち` : '相手の勝ち';
        const order = [winTeam, 1 - winTeam];
        $('#result-list').innerHTML = order.map(team => `<li class="${team === winTeam ? 'winner' : ''} ${team === teamOf(you) ? 'mine' : ''}">
            <span class="r-name">${escapeHtml(this.teamName(team))}</span>
            ${this.lastRound?.points !== undefined ? `<span class="r-plus">最後 +${this.lastRound.team === team ? this.lastRound.points : 0}</span>` : ''}<b class="r-score">${scores[team]}</b></li>`).join('');
        const last = this.lastRound?.teamTricks ? this.lastRound : null;
        $('#result-summary').hidden = !last;
        $('#result-summary').innerHTML = last ? this.handSummaryHtml(last) : '';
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
