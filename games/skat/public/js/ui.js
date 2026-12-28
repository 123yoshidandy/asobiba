/**
 * 画面（タイトル・ゲーム・ゲームの結果・最後の結果・ゲームを選ぶ・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 届いたイベントを順に再生して見せる（各イベントには、その時点の全員に見せてよい状態が付いている）
 * 自分の手札は、配る・拾う・決める・出すのイベントで追いかける（再生の途中では、ビューの手札より遅れている）
 * 席は、自分を下にして、時計回りに 左 → 右 と並べる
 */

import {
    PLAYERS, GAME_TYPES, GAME_NAMES, BASE, BID_VALUES, ROUND_CHOICES, normalizeRounds, minGameValue, handValueRange, isSuitGame, sumPoints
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

const GAME = 'skat';
const SETTINGS_KEY = 'skat.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2'];
const POSITIONS = ['bottom', 'left', 'right'];
const ROLE_NAMES = ['先手', '中手', '後手'];
// 再生の間（ミリ秒）
const STEP_MS = { deal: 550, bid: 650, hold: 450, declarer: 800, take: 600, declare: 1000, play: 400, trick: 750, sweep: 520 };

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');

// ゲームの名前に、スートの記号を添える
const gameHtml = (game, { icon = true } = {}) => `${icon && isSuitGame(game) ? suitIcon(game, 'inline') : ''}${GAME_NAMES[game]}`;

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = loadJson(key, {});
        return { level: normalizeLevel(saved.level), rounds: normalizeRounds(saved.rounds) };
    } catch {
        return { level: 'normal', rounds: normalizeRounds() };
    }
}

function saveSettings(settings) {
    saveJson(SETTINGS_KEY, settings);
}

// 負けの点の式。過大ビッドは、ビッド以上で最小の基本の点の倍数を2倍して引く
export function lossText({ game, bid, result }) {
    const lost = -result.delta / 2;
    return `負け：${lost} × 2 ＝ ${signed(result.delta)}${result.overbid && game !== 'N' ? `（${lost} は、ビッド ${bid} 以上の ${BASE[game]} の倍数）` : ''}`;
}

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.display = null;    // 画面に描いている状態（再生の途中ではビューより遅れている）
        this.queue = [];        // まだ再生していないイベント
        this.timer = null;
        this.paused = false;    // ゲームの結果を見ている間は、再生を止める
        this.lastSeq = 0;
        this.picked = null;     // 出すために選んだ札
        this.discardPick = [];  // 捨てるために選んだ札
        this.bidSel = null;     // ビッドで選んでいる値
        this.bidKey = '';
        this.hint = null;
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）。部屋の設定で、ゲーム数と CPU の強さを選ぶ
        this.online = new NetplayLobby({
            title: 'スカート',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 800,
            minPlayers: PLAYERS,
            maxPlayers: PLAYERS,
            settings: [
                { key: 'rounds', label: 'ゲーム数', options: ROUND_CHOICES.map(n => ({ value: String(n), label: `${n}回` })) },
                { key: 'level', label: 'CPU の強さ', options: Object.entries(LEVELS).map(([value, label]) => ({ value, label })) }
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
        this.discardPick = [];
        this.bidSel = null;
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
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, ...CPU_NAMES.map(name => ({ name, isCPU: true }))];
        this.startGame({ players, options: { rounds: this.settings.rounds }, level: this.settings.level });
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
        ['#round-result', '#result', '#game-dialog'].forEach(id => { if ($(id).open) $(id).close(); });
    }

    // ---- 固定の部品 ----

    bindStatic() {
        const choose = (selector, attr, apply) => $(selector).addEventListener('click', (event) => {
            const button = event.target.closest(`button[${attr}]`);
            if (!button) return;
            apply(button);
            saveSettings(this.settings);
            this.renderSetup();
        });
        choose('#level', 'data-level', (b) => { this.settings.level = normalizeLevel(b.dataset.level); });
        choose('#rounds', 'data-rounds', (b) => { this.settings.rounds = normalizeRounds(b.dataset.rounds); });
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
        $('#game-options').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-game]');
            if (button) this.chooseGame(button.dataset.game);
        });
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (!button || button.disabled) return;
            this.act(button.dataset.act);
        });

        // 長押しでメニューが出ないようにする
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    renderSetup() {
        const segment = (attr, key, label, on) => `<button data-${attr}="${key}" role="radio" aria-checked="${on}" class="${on ? 'on' : ''}">${label}</button>`;
        $('#level').innerHTML = Object.entries(LEVELS).map(([key, label]) => segment('level', key, label, key === this.settings.level)).join('');
        $('#rounds').innerHTML = ROUND_CHOICES.map(n => segment('rounds', n, `${n}回`, n === this.settings.rounds)).join('');
    }

    renderTitleArt() {
        $('#title-art').innerHTML = ['JC', 'JS', 'AS', 'TH', 'JH'].map((card, i) => cardHtml(card, { cls: `fan fan-${i}` })).join('');
    }

    renderHelpPictures() {
        renderScenes($('#help'));
    }

    // ---- 操作 ----

    idle() {
        return this.queue.length === 0 && this.timer === null && !this.stepping && !this.paused;
    }

    canBid() {
        const v = this.view;
        return !!v && this.idle() && v.phase === 'bid' && v.turn === v.you;
    }

    canSkat() {
        const v = this.view;
        return !!v && this.idle() && v.phase === 'skat' && v.declarer === v.you;
    }

    canDiscard() {
        const v = this.view;
        return !!v && this.idle() && v.phase === 'discard' && v.declarer === v.you;
    }

    canPlay() {
        const v = this.view;
        return !!v && this.idle() && v.phase === 'play' && v.turn === v.you;
    }

    // ビッドで選べる値（今の値より大きいもの）
    bidChoices() {
        const standing = this.view.bid?.standing ?? 0;
        return BID_VALUES.filter(v => v > standing);
    }

    // ビッドの値の選択を、今の場面に合わせる（場面が変わったら、いちばん小さい値に戻す）
    syncBidSel() {
        const v = this.view;
        const key = `${v.round}:${v.bid?.stage}:${v.bid?.standing}:${v.bid?.expect}`;
        const choices = this.bidChoices();
        if (key !== this.bidKey || !choices.includes(this.bidSel)) {
            this.bidKey = key;
            this.bidSel = choices[0] ?? null;
        }
    }

    stepBid(dir) {
        const choices = this.bidChoices();
        const i = Math.max(0, choices.indexOf(this.bidSel));
        const next = choices[Math.min(choices.length - 1, Math.max(0, i + dir))];
        if (next !== undefined) this.bidSel = next;
        music.play('select');
        this.renderActions();
    }

    act(name) {
        const send = (command) => this.controller?.send(command);
        if (name === 'up' || name === 'down') return this.stepBid(name === 'up' ? 1 : -1);
        if (name === 'bid' && this.canBid()) return send({ type: 'bid', value: this.bidSel });
        if (name === 'hold' && this.canBid()) return send({ type: 'bid' });
        if (name === 'pass' && this.canBid()) return send({ type: 'pass' });
        if (name === 'take' && this.canSkat()) return send({ type: 'take' });
        if (name === 'handmode' && this.canSkat()) return this.openGameDialog('hand');
        if (name === 'choose' && this.canDiscard() && this.discardPick.length === 2) return this.openGameDialog('discard');
        if (name === 'play' && this.canPlay() && this.picked) this.playPicked();
    }

    // 遊ぶゲームを選ぶダイアログ（mode：discard＝2枚を捨てた場合、hand＝ハンド）
    openGameDialog(mode) {
        const v = this.view;
        this.gameMode = mode;
        const hand = mode === 'hand';
        // ミット／オーネを数える札：拾ったあとの12枚（ハンドは手札10枚で、伏せた2枚しだいで値が変わる）
        const cards = v.hand;
        $('#game-title').textContent = hand ? 'ハンドで遊ぶゲームを選ぶ' : 'ゲームを選ぶ';
        $('#game-sub').textContent = hand
            ? `ビッド ${v.bidValue}。値は、伏せた2枚がどれでも下回らない最低の値です（2枚やシュナイダーなどで増えます）`
            : `ビッド ${v.bidValue}。値は、今の手札から分かる最低の値です（シュナイダーなどで増えます）`;
        $('#game-options').innerHTML = GAME_TYPES.map(game => {
            const range = hand ? handValueRange(game, cards) : null;
            const value = range ? range.min : minGameValue(game, cards, false);
            const short = value < v.bidValue;
            const shortNote = range && range.max >= v.bidValue ? '足りないかも' : 'ビッドに足りない';
            return `<button class="game-opt ${short ? 'short' : ''}" data-game="${game}">
                <span class="go-name">${gameHtml(game)}</span><b class="go-value">${value}</b>
                <span class="go-note">${short ? shortNote : `基本 ${BASE[game]}`}</span></button>`;
        }).join('');
        $('#game-dialog').showModal();
        const recommended = this.hint?.command.game;
        if (recommended) $(`#game-options [data-game="${recommended}"]`)?.classList.add('recommended');
    }

    chooseGame(game) {
        $('#game-dialog').close();
        if (this.gameMode === 'hand' && this.canSkat()) return this.controller?.send({ type: 'hand', game });
        if (this.gameMode === 'discard' && this.canDiscard() && this.discardPick.length === 2) {
            const cards = this.discardPick;
            this.discardPick = [];
            this.controller?.send({ type: 'discard', cards, game });
        }
    }

    pickCard(card) {
        if (this.canDiscard()) {
            const i = this.discardPick.indexOf(card);
            music.play(i >= 0 ? 'cancel' : 'select');
            if (i >= 0) this.discardPick.splice(i, 1);
            else if (this.discardPick.length < 2) this.discardPick.push(card);
            else this.discardPick = [this.discardPick[1], card]; // 3枚目を押したら、先に選んだ札と入れ替える
            this.renderHand();
            this.renderActions();
            return;
        }
        if (!this.canPlay()) return;
        if (!this.view.legal.includes(card)) {
            music.play('error');
            this.toast(this.illegalReason(card));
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
    illegalReason(card) {
        const v = this.view;
        const lead = v.trick[0]?.card;
        if (!lead) return 'その札は出せません';
        if (v.gameType === 'N') return '出されたスートを出します'; // ヌルに切り札はなく、ジャックもそのスートの札
        const isTrumpLead = lead[0] === 'J' || (v.gameType !== 'G' && lead[1] === v.gameType);
        return isTrumpLead ? '切り札を出します（ジャックも切り札です）' : '出されたスートを出します（ジャックは切り札なので、スートには数えません）';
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
        return { ...structuredClone(view), fresh: [...view.skat], winner: null };
    }

    // イベントの状態に、画面で追いかける自分の手札などを足す
    withState(event, change = {}) {
        return { ...structuredClone(event.state), you: this.view.you, hand: this.display.hand, fresh: this.display.fresh ?? [], winner: null, ...change };
    }

    // イベントを display に当てて描く。次までの間（ミリ秒）を返す。null なら止める
    step(event) {
        const you = this.view.you;
        this.playSound(event);
        switch (event.type) {
        case 'deal':
            this.display = this.withState(event, { hand: event.hand, fresh: [] });
            this.discardPick = [];
            this.render();
            this.dealIn();
            return STEP_MS.deal;
        case 'bid':
            this.display = this.withState(event);
            this.render();
            return event.kind === 'hold' ? STEP_MS.hold : STEP_MS.bid;
        case 'allPass':
            this.toast('全員がパスしたので、このゲームは流れました');
            return 900;
        case 'declarer':
            this.display = this.withState(event);
            this.render();
            return STEP_MS.declarer;
        case 'take': {
            const mineTake = event.seat === you;
            this.display = this.withState(event, { hand: mineTake ? event.hand : this.display.hand, fresh: mineTake ? event.skat : [] });
            this.render();
            return STEP_MS.take;
        }
        case 'declare':
            this.display = this.withState(event, { hand: event.hand, fresh: [] });
            this.render();
            this.toast(`${this.nameOf(event.seat)}：${GAME_NAMES[event.game]}${event.isHand ? '（ハンド）' : ''}`);
            return STEP_MS.declare;
        case 'play': {
            const from = event.seat === you ? rectOf($(`#hand .card[data-card="${event.card}"]`)) : rectOf(this.seatEl(event.seat));
            const hand = event.seat === you ? this.display.hand.filter(c => c !== event.card) : this.display.hand;
            this.display = this.withState(event, { hand });
            this.render();
            const target = $(`#trick .card[data-card="${event.card}"]`);
            fly(cardHtml(event.card), from, rectOf(target), { hide: target, size: rectOf(target) });
            return STEP_MS.play;
        }
        case 'trick':
            // 3枚を見せたまま、取る札を光らせる。続けて取った人へ集める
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
            this.display = this.withState(event, { hand: [], fresh: [] });
            this.render();
            if (event.allPass) return 0;
            this.showRoundResult(event);
            this.paused = true;
            return null;
        case 'end':
            this.display = this.withState(event, { hand: [], fresh: [] });
            this.render();
            this.showResult(event);
            return null;
        default:
            return 0;
        }
    }

    nameOf(seat) {
        return seat === this.view.you ? 'あなた' : this.view.players[seat].name;
    }

    // 出来事の音。自分の札は置く、ほかの人の札は notify。取ったトリックに点があれば capture
    playSound(event) {
        const you = this.view.you;
        switch (event.type) {
        case 'deal': return music.play('shuffle');
        case 'bid': return music.play(event.kind === 'pass' ? 'cancel' : 'notify');
        case 'take': return music.play('draw');
        case 'declare': return music.play('gain');
        case 'play': return music.play(event.seat === you ? 'place' : 'notify');
        case 'trick':
            if (event.winner === you) music.play(event.points > 0 ? 'capture' : 'place', { delay: 0.15 });
            return;
        case 'roundEnd': return music.play(event.deltas?.[you] < 0 ? 'lose' : event.deltas?.[you] > 0 ? 'win' : 'notify');
        case 'end': return music.play(event.winners.includes(you) ? 'win' : 'lose');
        }
    }

    // ---- ヒント ----

    showHint() {
        const can = this.canBid() || this.canSkat() || this.canDiscard() || this.canPlay();
        if (!can || this.controller?.isOnline) return;
        const command = suggest(this.controller.game, this.view.you);
        if (!command) return;
        music.play('select');
        this.hint = { at: this.controller.game.commands.length, command };
        if (command.type === 'discard') this.discardPick = [...command.cards];
        else if (command.type === 'play') this.picked = command.card;
        else if (command.type === 'bid' && command.value) this.bidSel = command.value;
        this.renderHand();
        this.renderActions();
    }

    // おすすめの札と操作のボタンに .recommended を付ける。盤面が進んだら消す
    markHint() {
        const can = this.canBid() || this.canSkat() || this.canDiscard() || this.canPlay();
        $('#hint').hidden = Boolean(this.controller?.isOnline); // ヒントはローカル対戦だけ
        $('#hint').disabled = !can;
        document.querySelectorAll('.recommended').forEach(el => el.classList.remove('recommended'));
        const hint = this.hint;
        if (!hint || this.controller?.isOnline || hint.at !== this.controller?.game.commands.length || !can) {
            this.hint = null;
            return;
        }
        const c = hint.command;
        const target = {
            bid: c.value ? 'bid' : 'hold',
            pass: 'pass', take: 'take', hand: 'handmode', discard: 'choose', play: 'play'
        }[c.type];
        if (c.type === 'discard') c.cards.forEach(card => $(`#hand .card[data-card="${card}"]`)?.classList.add('recommended'));
        if (c.type === 'play') $(`#hand .card[data-card="${c.card}"]`)?.classList.add('recommended');
        $(`#actions [data-act="${target}"]`)?.classList.add('recommended');
    }

    // 席の要素（自分は自分の欄）
    seatEl(seat) {
        return seat === this.view.you ? $('#me') : $(`.seat[data-pos="${this.posOf(seat)}"]`);
    }

    posOf(seat) {
        return POSITIONS[(seat - this.view.you + PLAYERS) % PLAYERS];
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
        if (!this.canDiscard()) this.discardPick = [];
        // 出せる札が1枚だけなら、選んだ状態にしておく
        if (this.canPlay() && this.view.legal.length === 1) this.picked = this.view.legal[0];
        if (this.view.phase === 'bid' && this.view.turn === this.view.you) this.syncBidSel();
        this.renderHand();
        this.renderActions();
        // 自分が操作できるようになったら知らせる
        const canAct = this.canBid() || this.canSkat() || this.canDiscard() || this.canPlay();
        if (canAct && !this.couldAct) music.play('turn', { delay: 0.15 });
        this.couldAct = canAct;
        if (this.view.phase === 'end' && !$('#result').open) this.showResult({ scores: this.view.players.map(p => p.score), winners: this.view.winners });
    }

    // ---- 描く ----

    render() {
        if (!this.display) return;
        this.renderTop();
        this.renderNote();
        this.renderSeats();
        this.renderTrick();
        this.renderMe();
        this.renderHand();
        this.renderActions();
    }

    renderTop() {
        const d = this.display;
        // 上の帯は短く（スートの記号とビッド。グランド・ヌルは名前）。ゲーム名は、盤の上の1行に出す
        const info = d.gameType ? `${isSuitGame(d.gameType) ? suitIcon(d.gameType, 'inline') : GAME_NAMES[d.gameType]} ${d.bidValue}` : '';
        $('#round-info').innerHTML = d.phase === 'end' ? '結果' : `<span class="ri-main">第${d.round}/${d.rounds}</span><span class="dir">${info}</span>`;
    }

    // 盤の上の1行：ゲームの様子（宣言者の点・守りの点）
    renderNote() {
        const d = this.display;
        let html = '';
        if (d.phase === 'bid') {
            const b = d.bid;
            html = b?.expect === 'decide' ? '全員がパス：先手が18でやるか決めます' : `ビッド中${b?.standing ? `（いま ${b.standing}）` : ''}`;
        } else if (d.phase === 'skat') {
            html = `${escapeHtml(this.nameOf(d.declarer))}が宣言者（${d.bidValue}）。拾うか選びます`;
        } else if (d.phase === 'discard') {
            html = `${escapeHtml(this.nameOf(d.declarer))}：2枚を捨ててゲームを決めます`;
        } else if (d.phase === 'play' || d.gameType) {
            const decl = d.players[d.declarer];
            if (d.gameType === 'N') {
                html = `ヌル${d.isHand ? '（ハンド）' : ''}・${escapeHtml(this.nameOf(d.declarer))}：取ったら負け`;
            } else {
                const def = d.players.filter(p => p.id !== d.declarer).reduce((s, p) => s + p.points, 0);
                html = `${gameHtml(d.gameType)}${d.isHand ? '（ハンド）' : ''} ・ 宣言者 <b>${decl.points}</b>点 ・ 守り <b>${def}</b>点`;
            }
        }
        $('#note').innerHTML = html;
    }

    // 席の呼び名（先手・中手・後手）と宣言者の印
    badgesHtml(p) {
        const d = this.display;
        const role = ROLE_NAMES[(p.id - d.dealer - 1 + PLAYERS) % PLAYERS];
        const decl = d.declarer === p.id ? '<span class="badge decl">宣言者</span>' : '';
        return `<span class="badge role">${role}</span>${decl}`;
    }

    sayHtml(p) {
        if (!p.say) return '';
        return `<span class="say ${p.say === 'パス' ? 'pass' : p.say === 'はい' ? 'ok' : 'bid'}">${escapeHtml(p.say)}</span>`;
    }

    renderSeats() {
        const d = this.display;
        d.players.filter(p => p.id !== this.view.you).forEach(p => {
            const el = $(`.seat[data-pos="${this.posOf(p.id)}"]`);
            const waiting = ['bid', 'play'].includes(d.phase) ? d.turn === p.id : ['skat', 'discard'].includes(d.phase) && d.declarer === p.id;
            const status = waiting ? '<span class="thinking" aria-label="考えています"><i></i><i></i><i></i></span>' : '';
            el.className = `seat seat-${this.posOf(p.id)} ${waiting ? 'active' : ''}`;
            el.dataset.seat = p.id;
            el.innerHTML = `<div class="s-head"><span class="s-name">${escapeHtml(p.name)}</span>${status}</div>
                <div class="s-badges">${this.badgesHtml(p)}${this.sayHtml(p)}</div>
                <div class="s-score"><span class="total" title="合計の点">${p.score}</span><span class="taken" title="取った札の点">${p.points}点</span></div>`;
        });
    }

    renderTrick() {
        const d = this.display;
        $('#trick').innerHTML = d.trick.map(t => `<div class="slot slot-${this.posOf(t.seat)}">${cardHtml(t.card, { cls: t.card === d.winner ? 'winning' : '' })}</div>`).join('');
    }

    renderMe() {
        const d = this.display;
        const me = d.players[this.view.you];
        const active = (['bid', 'play'].includes(d.phase) && d.turn === me.id) || (['skat', 'discard'].includes(d.phase) && d.declarer === me.id);
        $('#me').className = `me ${active ? 'active' : ''}`;
        $('#me').innerHTML = `<span class="me-name">${escapeHtml(me.name)}</span>${this.badgesHtml(me)}${this.sayHtml(me)}
            <span class="s-score"><span class="total" title="合計の点">${me.score}</span><span class="taken" title="取った札の点">${me.points}点</span></span>`;
    }

    renderHand() {
        const d = this.display;
        if (!d) return;
        const playing = this.canPlay();
        const discarding = this.canDiscard();
        const legal = playing ? this.view.legal : null;
        const hand = d.hand;
        // 2段に分ける（10枚は5＋5、12枚は6＋6）
        const half = Math.ceil(hand.length / 2);
        const rowHtml = (cards) => `<div class="hand-row">${cards.map(card => {
            const cls = [
                legal && !legal.includes(card) ? 'disabled' : '',
                card === this.picked || this.discardPick.includes(card) ? 'picked' : '',
                (d.fresh ?? []).includes(card) ? 'received' : ''
            ].join(' ');
            return cardHtml(card, { cls, attrs: playing || discarding ? 'role="button"' : '' });
        }).join('')}</div>`;
        const el = $('#hand');
        el.className = `hand ${playing || discarding ? 'playable' : ''}`;
        el.style.setProperty('--per', Math.max(5, half));
        el.innerHTML = rowHtml(hand.slice(0, half)) + rowHtml(hand.slice(half));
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
        if (this.canBid()) {
            const b = view.bid;
            if (b.expect === 'call') {
                this.syncBidSel();
                html = `<button class="step" data-act="down" aria-label="値を下げる">−</button><b class="bid-val">${this.bidSel ?? '—'}</b><button class="step" data-act="up" aria-label="値を上げる">＋</button>
                    <button class="btn primary" data-act="bid" ${this.bidSel ? '' : 'disabled'}>ビッド</button><button class="btn secondary" data-act="pass">パス</button>`;
            } else if (b.expect === 'answer') {
                html = `<span class="act-label"><b class="bid-val">${b.standing}</b>でやる？</span>
                    <button class="btn primary" data-act="hold">はい</button><button class="btn secondary" data-act="pass">パス</button>`;
            } else {
                html = `<span class="act-label">全員パス。<b class="bid-val">18</b>で</span>
                    <button class="btn primary" data-act="hold">やる</button><button class="btn secondary" data-act="pass">流す</button>`;
            }
        } else if (this.canSkat()) {
            html = `<button class="btn primary" data-act="take">スカートを拾う</button><button class="btn secondary" data-act="handmode">ハンドで遊ぶ</button>`;
        } else if (this.canDiscard()) {
            html = `<span class="act-label">捨てる札<b class="count">${this.discardPick.length}/2</b></span>
                <button class="btn primary" data-act="choose" ${this.discardPick.length === 2 ? '' : 'disabled'}>ゲームを選ぶ</button>`;
        } else if (this.canPlay()) {
            html = this.picked
                ? `${cardHtml(this.picked, { cls: 'tiny' })}<button class="btn primary" data-act="play">出す</button>`
                : '<span class="act-label muted">出す札を選ぶ</span><button class="btn primary" data-act="play" disabled>出す</button>';
        } else if (this.idle() && view.phase !== 'end') {
            const who = ['bid', 'play'].includes(view.phase) ? view.turn : view.declarer;
            html = `<span class="act-label muted">${who === null || who === undefined ? '' : `${escapeHtml(this.nameOf(who))}の番`}</span>`;
        }
        $('#actions').innerHTML = html;
        this.markHint();
    }

    // ---- ダイアログ ----

    // ゲームの結果：宣言者の勝ち負け、点の内訳、スカート、合計
    showRoundResult(event) {
        const players = this.view.players;
        const you = this.view.you;
        $('#round-title').textContent = `第${event.round}/${this.view.rounds}ゲームの結果`;
        const r = event.result;
        const declName = this.nameOf(event.declarer);
        let body = '';
        if (r) {
            const parts = [];
            if (event.game !== 'N') {
                const m = r.mult;
                parts.push(`${r.spitzenWith ? 'ミット' : 'オーネ'}${m.spitzen}`, 'ゲーム');
                if (m.hand) parts.push('ハンド');
                if (m.schneider) parts.push('シュナイダー');
                if (m.schwarz) parts.push('シュヴァルツ');
            }
            const calc = event.game === 'N' ? `${r.value}（ヌル${event.isHand ? '・ハンド' : ''}）` : `${BASE[event.game]} × ${r.mult.total}（${parts.join('・')}）＝ ${r.value}`;
            const verdict = r.won ? `勝ち ${signed(r.delta)}`
                : r.overbid ? `ビッド超過で負け ${signed(r.delta)}`
                : `負け ${signed(r.delta)}`;
            const detail = event.game === 'N'
                ? `取ったトリック <b>${r.tricks}</b>回`
                : `宣言者の点 <b>${r.points}</b>（守り ${r.defenderPoints}）・取ったトリック ${r.tricks}回`;
            body = `<p class="rr-head"><b>${escapeHtml(declName)}</b>：${gameHtml(event.game)}${event.isHand ? '・ハンド' : ''}（ビッド ${event.bid}）</p>
                <p class="rr-verdict ${r.won ? 'won' : 'lost'}">${verdict}</p>
                <p>${detail}</p>
                <p>値：${calc}${r.overbid ? `<br><span class="warn">値 ${r.value} がビッド ${event.bid} に届きません</span>` : ''}</p>
                ${r.won ? '' : `<p>${lossText(event)}</p>`}
                <div class="rr-skat"><span>${event.isHand ? 'スカート（ハンド）' : '捨てた札'}</span>${event.skat.map(c => cardHtml(c, { cls: 'tiny' })).join('')}<span class="muted">${sumPoints(event.skat)}点</span></div>`;
        }
        $('#round-body').innerHTML = body;
        const order = [...players.keys()];
        $('#round-list').innerHTML = order.map(seat => `<li class="${seat === you ? 'mine' : ''}">
            <span class="r-name">${escapeHtml(players[seat].name)}</span>
            <span class="r-plus ${event.deltas[seat] < 0 ? 'minus' : ''}">${event.deltas[seat] !== 0 ? signed(event.deltas[seat]) : ''}</span>
            <b class="r-score">${event.scores[seat]}</b></li>`).join('');
        $('#next-round').textContent = this.queue[0]?.type === 'end' ? '最後の結果へ' : '次へ';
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
        const players = this.view.players;
        const you = this.view.you;
        const youWon = winners.includes(you);
        $('#result-title').textContent = youWon ? (winners.length > 1 ? (winners.length === players.length ? '引き分け' : '同点で勝ち') : 'あなたの勝ち') : `${winners.map(id => players[id].name).join('と')}の勝ち`;
        const order = [...players.keys()].sort((a, b) => scores[b] - scores[a]);
        $('#result-list').innerHTML = order.map(seat => `<li class="${winners.includes(seat) ? 'winner' : ''} ${seat === you ? 'mine' : ''}">
            <span class="r-name">${escapeHtml(players[seat].name)}</span>
            <b class="r-score ${scores[seat] < 0 ? 'over' : ''}">${scores[seat]}</b></li>`).join('');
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
