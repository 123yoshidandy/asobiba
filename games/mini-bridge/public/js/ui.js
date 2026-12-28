/**
 * 画面（タイトル・ゲーム・配りの結果・最後の結果・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 届いたイベントを順に再生して見せる（各イベントには、その時点の全員に見せてよい状態と、自分の手札が付いている）
 * 席は、自分を下にして、時計回りに 左 → 上 → 右 と並べる。上の席が味方。観戦者は席0を下にする
 */

import {
    SUIT_NAMES, LEVEL_NAMES, DEALS, DEFAULT_DEALS, PLAYERS, HAND_SIZE, TRUMPS, LEVEL_IDS,
    normalizeDeals, suitOf, teamOf, tricksNeeded
} from './game.js';
import { LEVELS, normalizeLevel, suggest } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { renderHelpPictures as renderScenes } from './help-pictures.js';
import { symbolsSvg, suitIcon, cardHtml, cardName } from './art.js';
import { fly, rectOf, reducedMotion } from './animator.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'mini-bridge';
const SETTINGS_KEY = 'mini-bridge.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3'];
const POSITIONS = ['bottom', 'left', 'top', 'right'];

// 再生の間（ミリ秒）
const STEP_MS = { deal: 1100, contract: 900, play: 400, trick: 750, sweep: 520 };

const trumpLabel = (trump) => (trump === 'N' ? '<b>なし</b>' : `${suitIcon(trump)}<b>${SUIT_NAMES[trump]}</b>`);

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = loadJson(key, {});
        return { level: normalizeLevel(saved.level), deals: normalizeDeals(saved.deals) };
    } catch {
        return { level: 'normal', deals: DEFAULT_DEALS };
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
        this.pickedTrump = null; // 宣言で選んでいる切り札
        this.hint = null;
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'ミニブリッジ',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 800,
            minPlayers: PLAYERS,
            maxPlayers: PLAYERS,
            settings: [
                { key: 'level', label: 'CPU の強さ', options: Object.entries(LEVELS).map(([value, label]) => ({ value, label })) },
                { key: 'deals', label: '回数', options: DEALS.map(value => ({ value, label: `${value}回` })) }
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
        this.pickedTrump = null;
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
        this.startGame({ players, options: { deals: this.settings.deals }, level: this.settings.level });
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
        choose('#level', 'level', normalizeLevel);
        choose('#deals', 'deals', normalizeDeals);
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
        ['#hand', '#dummy'].forEach(id => $(id).addEventListener('click', (event) => {
            const card = event.target.closest('.card[data-card]');
            if (card) this.pickCard(card.dataset.card, id);
        }));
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
        segment('#deals', DEALS.map(value => [value, `${value}回`]), this.settings.deals);
    }

    renderTitleArt() {
        $('#title-art').innerHTML = ['AS', 'KH', 'QD', 'JC', 'AH'].map((card, i) => cardHtml(card, { cls: `fan fan-${i}` })).join('');
    }

    // ---- 操作 ----

    idle() {
        return this.queue.length === 0 && this.timer === null && !this.stepping && !this.paused;
    }

    canPlay() {
        const view = this.view;
        return !!view && this.idle() && view.phase === 'play' && view.you !== null && view.legal.length > 0;
    }

    canDeclare() {
        const view = this.view;
        return !!view && this.idle() && view.phase === 'contract' && view.declarer === view.you;
    }

    // いま札を出す手（自分の手札か、ダミー）の場所
    sourceOf() {
        return this.view.turn === this.view.you ? '#hand' : '#dummy';
    }

    // 操作のボタン（data-act）を実行する
    act(name, data) {
        if (name === 'play' && this.canPlay() && this.picked) this.playPicked();
        if (name === 'trump' && this.canDeclare() && TRUMPS.includes(data.trump)) {
            music.play('select');
            this.pickedTrump = data.trump;
            this.renderActions();
        }
        if (name === 'declare' && this.canDeclare() && this.pickedTrump && LEVEL_IDS.includes(data.level)) {
            const trump = this.pickedTrump;
            this.pickedTrump = null;
            this.controller?.send({ type: 'contract', trump, level: data.level });
        }
    }

    pickCard(card, from) {
        if (!this.canPlay()) return;
        if (from !== this.sourceOf()) {
            music.play('error');
            this.toast(this.view.turn === this.view.you ? '今は自分の手札から出します' : '今はダミーの札を出します');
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
        this.renderDummy();
        this.renderActions();
    }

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
        // 観戦者は「次へ」を押さないことがあるので、対局が終わったら、回の結果や残りの再生で止まらず結果まで進める
        if (this.view.you === null && this.view.phase === 'end') return this.skipToEnd();
        // 観戦者は、次の回の札が出始めたら、回の結果の窓を閉じて進める
        if (this.view.you === null && this.paused && this.queue.some(e => e.type === 'play')) {
            this.paused = false;
            if ($('#round-result').open) $('#round-result').close();
        }
        if (this.timer === null && !this.paused) this.pump();
    }

    // 再生の残りを飛ばして、終局の盤と結果を出す
    skipToEnd() {
        clearTimeout(this.timer);
        this.timer = null;
        this.queue = [];
        this.paused = false;
        this.lastRound = null; // 最後の回の点は、ビューの履歴から出す
        if ($('#round-result').open) $('#round-result').close();
        this.display = this.fromView(this.view);
        this.render();
        this.afterIdle();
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
        this.announce(event);
        switch (event.type) {
        case 'deal':
            this.display = this.withState(event, { received: [] });
            this.picked = null;
            this.pickedTrump = null;
            this.render();
            this.dealIn();
            return STEP_MS.deal;
        case 'contract':
            this.display = this.withState(event);
            this.render();
            return STEP_MS.contract;
        case 'play': {
            const own = document.querySelector(`#hand .card[data-card="${event.card}"], #dummy .card[data-card="${event.card}"]`);
            const from = rectOf(own ?? this.seatEl(event.seat));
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
        case 'handEnd':
            this.display = this.withState(event, { hand: [], turn: null });
            this.render();
            this.lastRound = event;
            if (this.queue[0]?.type === 'end') return 0; // 最後の回の点は、終わりの画面に添える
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

    // 読み上げ用の知らせ
    announce(event) {
        const text = {
            deal: () => `第${event.round}回。${this.nameOf(event.declarer)}が宣言者です`,
            contract: () => `${this.nameOf(event.seat)}は${SUIT_NAMES[event.contract.trump]}の${LEVEL_NAMES[event.contract.level]}を宣言しました`,
            play: () => `${this.nameOf(event.seat)}が${cardName(event.card)}を出しました`,
            trick: () => `${this.nameOf(event.winner)}がトリックを取りました`
        }[event.type];
        if (text) $('#announce').textContent = text();
    }

    // 出来事の音。自分の札は置く、ほかの人の札は notify。味方が取れば capture
    playSound(event) {
        const you = this.view.you;
        const mine = teamOf(you ?? 0);
        // 席のない観戦の人には、どちらの組の勝ち負けの音も鳴らさない
        if (you === null && event.type === 'trick') return;
        if (you === null && (event.type === 'handEnd' || event.type === 'end')) return music.play('notify');
        switch (event.type) {
        case 'deal': return music.play('shuffle');
        case 'contract': return music.play('notify');
        case 'play': return music.play(event.seat === you ? 'place' : 'notify');
        case 'trick':
            if (teamOf(event.winner) === mine) music.play('capture', { delay: 0.15 });
            return;
        case 'handEnd': return music.play(event.gained[mine] > 0 ? 'gain' : 'pay');
        case 'end': return music.play(event.winners.includes(you) ? 'win' : 'lose');
        }
    }

    // ---- ヒント ----

    showHint() {
        if (!(this.canPlay() || this.canDeclare()) || this.controller?.isOnline) return;
        const command = suggest(this.controller.game, this.view.you);
        if (!command) return;
        music.play('select');
        this.hint = { at: this.controller.game.commands.length, command };
        if (command.type === 'play') this.picked = command.card;
        else this.pickedTrump = command.trump;
        this.renderHand();
        this.renderDummy();
        this.renderActions();
    }

    // おすすめの札と操作のボタンに .recommended を付ける。盤面が進んだら消す
    markHint() {
        const can = this.canPlay() || this.canDeclare();
        $('#hint').hidden = Boolean(this.controller?.isOnline); // ヒントはローカル対戦だけ
        $('#hint').disabled = !can;
        document.querySelectorAll('.recommended').forEach(el => el.classList.remove('recommended'));
        const hint = this.hint;
        if (!hint || this.controller?.isOnline || hint.at !== this.controller?.game.commands.length || !can) {
            this.hint = null;
            return;
        }
        if (hint.command.type === 'play') {
            document.querySelector(`${this.sourceOf()} .card[data-card="${hint.command.card}"]`)?.classList.add('recommended');
            $('#actions [data-act="play"]')?.classList.add('recommended');
        } else {
            $(`#actions [data-trump="${hint.command.trump}"]`)?.classList.add('recommended');
            $(`#actions [data-level="${hint.command.level}"]`)?.classList.add('recommended');
        }
    }

    // 席の要素（自分は自分の欄）
    seatEl(seat) {
        return seat === this.view.you ? $('#me') : $(`.seat[data-pos="${this.posOf(seat)}"]`) ?? $('#me');
    }

    posOf(seat) {
        return POSITIONS[(seat - (this.view.you ?? 0) + 4) % 4];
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
        this.renderDummy();
        this.renderActions();
        const canAct = this.canPlay() || this.canDeclare();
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
        this.renderDummy();
        this.renderTrick();
        this.renderMe();
        this.renderHand();
        this.renderActions();
    }

    renderTop() {
        const d = this.display;
        $('#round-info').innerHTML = d.phase === 'end' ? '結果' : `第${d.round}/${d.deals}回<span class="dir">${Math.min(d.trickNo, HAND_SIZE)}/${HAND_SIZE}</span>`;
    }

    teamLabel(team) {
        if (this.view.you === null) return `組${team + 1}`;
        return team === teamOf(this.view.you) ? '味方' : '相手';
    }

    // 得点・宣言・宣言側の取ったトリック
    renderStatus() {
        const d = this.display;
        const mine = teamOf(this.view.you ?? 0);
        const side = d.declarer === null ? 0 : teamOf(d.declarer);
        const contract = d.contract
            ? `<span class="trump-chip" title="宣言">${trumpLabel(d.contract.trump)} ${LEVEL_NAMES[d.contract.level]}</span><span class="tricks-chip" title="宣言した組が取ったトリック／必要な数">${this.teamLabel(side)} <b>${d.teamTricks[side]}</b>/${d.contract.need}</span>`
            : '<span class="trump-chip none">宣言を待っています</span>';
        const own = this.view.you === null ? '' : ' mine';
        $('#status').innerHTML = `<span class="score"><span class="team${own}">${this.teamLabel(mine)} <b>${d.scores[mine]}</b></span><span class="team">${this.teamLabel(1 - mine)} <b>${d.scores[1 - mine]}</b></span></span>
            <span class="trump">${contract}</span>`;
    }

    // 席の2行目：手札の点と取ったトリック
    seatSub(p) {
        return `<span class="points" title="配られた手札の点">点 <b>${this.display.points[p.id]}</b></span><span class="tricks" title="取ったトリック">取 <b>${p.tricks}</b></span>`;
    }

    badges(seat) {
        const d = this.display;
        if (d.declarer === seat) return '<span class="dealer" title="宣言者">宣言</span>';
        return d.dummy === seat ? '<span class="dealer dummy-badge" title="ダミー（手札を公開）">ダミー</span>' : '';
    }

    renderSeats() {
        const d = this.display;
        document.querySelectorAll('.seat').forEach(el => { el.innerHTML = ''; });
        d.players.filter(p => p.id !== this.view.you).forEach(p => {
            const el = $(`.seat[data-pos="${this.posOf(p.id)}"]`);
            if (!el) return;
            const active = this.actorSeat(d) === p.id;
            const status = active ? '<span class="thinking" aria-label="考えています"><i></i><i></i><i></i></span>' : '';
            const ally = this.view.you !== null && teamOf(p.id) === teamOf(this.view.you);
            el.className = `seat seat-${this.posOf(p.id)} ${active ? 'active' : ''} ${ally ? 'ally' : ''}`;
            el.dataset.seat = p.id;
            el.innerHTML = `<div class="s-head"><span class="s-name">${escapeHtml(p.name)}</span>${status}</div><div class="s-tags">${this.badges(p.id)}${ally ? '<span class="ally-tag">味方</span>' : ''}</div><div class="s-sub">${this.seatSub(p)}</div>`;
        });
    }

    // いま操作する席
    actorSeat(d) {
        if (d.phase === 'contract') return d.declarer;
        if (d.phase !== 'play' || d.turn === null) return null;
        return d.turn === d.dummy ? d.declarer : d.turn;
    }

    // ダミー（自分がダミーのときは、下の手札がそれ）
    renderDummy() {
        const d = this.display;
        if (!d) return;
        const show = d.dummy !== null && d.dummy !== this.view.you && d.phase !== 'end' && d.dummyHand.length > 0;
        const el = $('#dummy');
        el.hidden = !show;
        if (!show) return;
        const playing = this.canPlay() && this.view.turn === d.dummy;
        const cards = d.dummyHand.map(card => cardHtml(card, {
            cls: [playing && !this.view.legal.includes(card) ? 'disabled' : '', playing && card === this.picked ? 'picked' : ''].join(' '),
            attrs: playing ? 'role="button"' : ''
        })).join('');
        el.className = `dummy ${playing ? 'playable' : ''}`;
        el.innerHTML = `<div class="dummy-label">ダミー：${escapeHtml(this.nameOf(d.dummy))}の手札（全員に公開）</div><div class="hand-row">${cards}</div>`;
    }

    // 場のトリック。宣言を決めるまでは、言い合った点を見せる
    renderTrick() {
        const d = this.display;
        let html = '';
        if (d.phase === 'contract') {
            const mine = teamOf(this.view.you ?? 0);
            const total = (team) => d.points[team] + d.points[team + 2];
            html = `<div class="slot slot-center"><span class="count-note">手札の点<br>${this.teamLabel(mine)} <b>${total(mine)}</b>・${this.teamLabel(1 - mine)} <b>${total(1 - mine)}</b><br>宣言者：${escapeHtml(this.nameOf(d.declarer))}</span></div>`;
        }
        html += d.trick.map(t => `<div class="slot slot-${this.posOf(t.seat)}">${cardHtml(t.card, { cls: t.card === d.winner ? 'winning' : '' })}</div>`).join('');
        $('#trick').innerHTML = html;
    }

    renderMe() {
        const d = this.display;
        const me = d.players[this.view.you ?? 0];
        const active = this.actorSeat(d) === me.id && (this.canPlay() || this.canDeclare());
        $('#me').className = `me ${active ? 'active' : ''}`;
        const name = this.view.you === null ? `観戦中（下の席：${me.name}）` : me.name;
        $('#me').innerHTML = `<span class="me-name">${escapeHtml(name)}</span>${this.badges(me.id)}<span class="s-sub">${this.seatSub(me)}</span>`;
    }

    renderHand() {
        const d = this.display;
        if (!d) return;
        const playing = this.canPlay() && this.view.turn === this.view.you;
        const legal = playing ? this.view.legal : null;
        $('#hand').className = `hand ${playing ? 'playable' : ''}`;
        $('#hand').innerHTML = `<div class="hand-row">${d.hand.map(card => {
            const cls = [legal && !legal.includes(card) ? 'disabled' : '', playing && card === this.picked ? 'picked' : ''].join(' ');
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
        if (this.view?.phase !== 'end') this.resultClosed = false;
        else if (this.resultClosed) return this.renderEndActions();
        const view = this.view;
        const d = this.display;
        if (!view || !d) return;
        const row = (label, buttons = '') => `<div class="act-label">${label}</div><div class="act-buttons">${buttons}</div>`;
        let html = '';
        if (this.canDeclare()) {
            const trumps = TRUMPS.map(t => `<button type="button" class="trump-btn ${this.pickedTrump === t ? 'on' : ''}" data-act="trump" data-trump="${t}" aria-pressed="${this.pickedTrump === t}" aria-label="${SUIT_NAMES[t]}">${t === 'N' ? 'なし' : suitIcon(t)}</button>`).join('');
            const levels = LEVEL_IDS.map(level => `<button type="button" class="btn ${level === 'game' ? 'primary' : 'secondary'}" data-act="declare" data-level="${level}" ${this.pickedTrump ? '' : 'disabled'}>${LEVEL_NAMES[level]}${this.pickedTrump ? `（${tricksNeeded(this.pickedTrump, level)}）` : ''}</button>`).join('');
            html = `<div class="act-buttons trumps">${trumps}</div><div class="act-buttons">${levels}</div>`;
        } else if (this.canPlay()) {
            const where = view.turn === view.you ? '' : 'ダミーの';
            html = this.picked
                ? row(`${where}この札を出します`, `${cardHtml(this.picked, { cls: 'tiny' })}<button class="btn primary" data-act="play">出す</button>`)
                : row(view.trick.length > 0 ? `${SUIT_NAMES[suitOf(view.trick[0].card)]}が出ています。${where}札を選びます` : `${where || ''}最初の札を選びます`, '<button class="btn primary" data-act="play" disabled>出す</button>');
        } else if (this.idle() && view.phase !== 'end') {
            const actor = this.actorSeat(view);
            let text = `${escapeHtml(this.nameOf(actor))}の番`;
            if (view.phase === 'contract') text = `${escapeHtml(this.nameOf(actor))}が宣言を考えています`;
            else if (view.you !== null && view.you === view.dummy) text = `あなたはダミー。${escapeHtml(this.nameOf(view.declarer))}があなたの手札も出します`;
            html = row(`<span class="muted">${text}</span>`);
        }
        $('#actions').innerHTML = html;
        this.markHint();
    }

    // ---- ダイアログ ----

    // 組の名前
    teamName(team) {
        const names = [team, team + 2].map(seat => this.nameOf(seat));
        return `${this.teamLabel(team)}（${names.join('・')}）`;
    }

    showLog() {
        const logs = this.view?.logs ?? [];
        $('#log').innerHTML = logs.map(text => `<li class="${/^第\d+回/.test(text) ? 'head' : ''}">${escapeHtml(text)}</li>`).join('');
        $('#log-dialog').showModal();
        $('#log').scrollTop = $('#log').scrollHeight;
    }

    // 1回の結果の要約
    handSummaryHtml(result) {
        const side = teamOf(result.declarer);
        const gained = result.gained[0] + result.gained[1];
        const winner = result.made ? side : 1 - side;
        // 観戦では、どちらの組の目線でもない色にする（勝った組は文で分かる）
        const tone = this.view.you === null ? '' : winner === teamOf(this.view.you) ? ' good' : ' bad';
        return `<div>宣言：${escapeHtml(this.nameOf(result.declarer))}の ${trumpLabel(result.contract.trump)} ${LEVEL_NAMES[result.contract.level]}</div>
            <div>トリック：<b>${result.tricks}</b>（必要 ${result.contract.need}）</div>
            <div class="kind${tone}">${result.made ? '達成' : '失敗'}：${this.teamLabel(winner)}に <b>${gained}</b> 点</div>`;
    }

    resultRows(scores, order, winners, last) {
        const mine = this.view.you === null ? null : teamOf(this.view.you);
        return order.map(team => `<li class="${winners?.includes(team) && winners.length < PLAYERS ? 'winner' : ''} ${team === mine ? 'mine' : ''}">
            <span class="r-name">${escapeHtml(this.teamName(team))}</span>
            <span class="r-plus">${last?.gained[team] ? `+${last.gained[team]}` : ''}</span><b class="r-score">${scores[team]}</b></li>`).join('');
    }

    showRoundResult(result) {
        const mine = teamOf(this.view.you ?? 0);
        $('#round-title').textContent = `第${result.round}回の結果`;
        $('#round-summary').innerHTML = this.handSummaryHtml(result);
        $('#round-list').innerHTML = this.resultRows(result.scores, [mine, 1 - mine], null, result);
        $('#round-goal').textContent = `全${this.view.deals}回の合計の点で勝負します`;
        $('#round-result').showModal();
    }

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || !view || view.phase !== 'end') return;
        const id = `${GAME}-${controller.game.options.seed}`;
        if (this.recordedId === id) return;
        this.recordedId = id;
        recordResult({ game: GAME, id, outcome: outcomeFromWinners(view.winners, view.you, view.players.length) });
    }

    showResult({ scores, winners }) {
        this.recordLocalResult(this.view);
        if ($('#result').open || this.resultClosed) return;
        const you = this.view.you;
        const draw = winners.length === PLAYERS;
        const winTeam = draw ? teamOf(you ?? 0) : teamOf(winners[0]);
        $('#result-title').textContent = draw ? '引き分け' : you === null ? `組${winTeam + 1}の勝ち` : winners.includes(you) ? '味方の勝ち' : '相手の勝ち';
        const last = this.lastRound ?? this.view.history.at(-1) ?? null;
        $('#result-list').innerHTML = this.resultRows(scores, you === null ? [0, 1] : [winTeam, 1 - winTeam], winners.map(teamOf), last);
        $('#result-summary').hidden = !last;
        $('#result-summary').innerHTML = last ? this.handSummaryHtml(last) : '';
        $('#again').hidden = you === null;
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
