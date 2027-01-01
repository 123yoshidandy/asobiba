/**
 * 画面（タイトル・ゲーム・配りの結果・最後の結果・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 届いたイベントを順に再生して見せる（各イベントには、その時点の全員に見せてよい状態と、自分の手札が付いている）
 * 席は、自分を下、相手を上に置く
 */

import { SUIT_NAMES, TARGETS, DEFAULT_TARGET, PLAYERS, normalizeTarget, suitOf, BRISQUE_POINTS, LAST_TRICK_POINTS } from './game.js';
import { dealGoalText } from './game-view.js';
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

const GAME = 'bezique';
const SETTINGS_KEY = 'bezique.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAME = 'CPU1';
// 再生の間（ミリ秒）
const STEP_MS = { deal: 600, meld: 1100, play: 420, dix: 800, trick: 750, sweep: 520, draw: 360 };

const MELD_GUARD_MS = 450; // メルドの欄が出た直後は、指・マウスの click を受けない（押し間違いで決まらないように）
const KIND_NAMES = { marriage: 'マリッジ', sequence: 'シークエンス', bezique: 'ベジーク', double: 'ダブルベジーク', four: '同じ数の4枚' };
const SUIT_MARKS = { C: '♣', D: '♦', S: '♠', H: '♥' };
const meldCardsText = (cards) => cards.map(c => `${SUIT_MARKS[suitOf(c)]}\uFE0E${c[0] === 'T' ? '10' : c[0]}`).join(' ');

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
        this.picked = null;     // 出すために選んだ札 { card, table }
        this.hint = null;
        this.meldShown = null;  // メルドの欄を出した場面
        this.meldGuardUntil = 0;
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'ベジーク',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 800,
            minPlayers: PLAYERS,
            maxPlayers: PLAYERS,
            settings: [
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
        this.meldShown = null;
        this.lastRound = null; // オンラインの再戦は同じコントローラーなので、前の対戦の控えをここで消す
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
        this.controller?.stop();
        this.controller = null;
        this.lastRound = null;
        clearTimeout(this.timer);
        this.timer = null;
        ['#round-result', '#result', '#log'].forEach(id => { if ($(id).open) $(id).close(); });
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
        $('#open-log').addEventListener('click', () => {
            this.renderLog();
            $('#log').showModal();
            $('#log-list').scrollTop = $('#log-list').scrollHeight;
        });
        $('#hand').addEventListener('click', (event) => {
            const card = event.target.closest('.card[data-card]');
            if (card) this.pickCard(card.dataset.card, card.dataset.from === 'table', Number(card.dataset.i));
        });
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (!button || button.disabled) return;
            // キーボードの click（detail が 0）は待たせない
            const declaring = button.dataset.act === 'meld' || button.dataset.act === 'skip';
            if (declaring && event.detail > 0 && performance.now() < this.meldGuardUntil) return;
            this.act(button.dataset.act, button.dataset.meld ?? null);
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
        $('#title-art').innerHTML = ['QS', 'JD', 'KH', 'QH', 'AH'].map((card, i) => cardHtml(card, { cls: `fan fan-${i}`, trump: 'H' })).join('');
    }

    // ---- 操作 ----

    idle() {
        return this.queue.length === 0 && this.timer === null && !this.stepping && !this.paused;
    }

    canAct() {
        const view = this.view;
        return !!view && this.idle() && (view.phase === 'play' || view.phase === 'meld') && view.turn === view.you;
    }

    // 操作のボタン（data-act・data-meld）を実行する
    act(name, meldId = null) {
        if (!this.canAct()) return;
        if (name === 'meld' && this.view.phase === 'meld' && this.view.meld.some(o => o.id === meldId)) {
            music.play('select');
            return this.controller?.send({ type: 'meld', id: meldId });
        }
        if (name === 'skip' && this.view.phase === 'meld') {
            music.play('select');
            return this.controller?.send({ type: 'skip' });
        }
        if (name === 'play' && this.picked && this.view.phase === 'play') this.playPicked();
    }

    // card：札、fromTable：場の札を押したか、index：場の札の何枚目か
    pickCard(card, fromTable = false, index = -1) {
        const playing = this.canAct() && this.view.phase === 'play';
        // 場の札は、どのメルドに使ったかを知らせる（自分の番でなくても）
        const used = fromTable ? this.display?.players[this.view.you].table[index]?.kinds : null;
        if (used?.length) this.toast(`${used.map(k => KIND_NAMES[k] ?? k).join('・')}に使用済み`);
        if (!playing) {
            if (!fromTable && this.canAct() && this.view.phase === 'meld') this.toast('先にメルドを選ぶか「宣言しない」を押してください');
            return;
        }
        if (!this.view.legal.includes(card)) {
            music.play('error');
            this.toast(this.illegalReason());
            return;
        }
        // 選んだ札をもう一度押したら出す
        if (this.picked?.card === card && this.picked.table === fromTable) return this.playPicked();
        music.play('select');
        this.picked = { card, table: fromTable };
        this.renderHand();
        this.renderActions();
    }

    // 出せない理由（山札がなくなったあとの決まり）
    illegalReason() {
        const view = this.view;
        const led = view.trick[0] ? suitOf(view.trick[0].card) : null;
        if (!led) return 'その札は出せません';
        const own = [...view.hand, ...view.players[view.you].table.map(t => t.card)];
        return own.some(c => suitOf(c) === led) ? `${SUIT_NAMES[led]}を出します（勝てる札があれば勝てる札）` : '切り札があれば、切り札を出します';
    }

    playPicked() {
        const { card, table } = this.picked;
        this.picked = null;
        // 同じ札が手札と場にあるときだけ、場の札を出すと伝える
        const both = this.view.hand.includes(card) && this.view.players[this.view.you].table.some(t => t.card === card);
        this.controller?.send(both && table ? { type: 'play', card, table: true } : { type: 'play', card });
    }

    // ---- 再生 ----

    onUpdate() {
        if (!this.controller) return;
        this.view = this.controller.getView();
        // 結果の窓が出る前に戻っても残るように、終局を受け取った時点で記録する
        this.recordLocalResult(this.view);
        if ($('#log').open) this.renderLog();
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
            this.lastRound = null;
            this.display = this.withState(event, { received: [] });
            this.picked = null;
            this.render();
            this.dealIn();
            if (event.dix) this.toast(`${this.nameOf(event.state.dealer)}は、表向きの切り札が7なので +10点`);
            return STEP_MS.deal;
        case 'meld': {
            // 宣言した札を、場に出して見せる
            this.display = this.withState(event);
            this.render();
            this.toast(`${this.nameOf(event.seat)}の${this.meldLabel(event)}！ +${event.points}点`);
            return STEP_MS.meld;
        }
        case 'skip':
            this.display = this.withState(event);
            this.render();
            return 0;
        case 'play': {
            const own = event.seat === you;
            const fromEl = own ? $(`#hand .card[data-card="${event.card}"]${event.fromTable ? '[data-from="table"]' : ':not([data-from="table"])'}`) ?? $(`#hand .card[data-card="${event.card}"]`) : $(`.seat-top .s-table .card[data-card="${event.card}"]`) ?? this.seatEl(event.seat);
            const from = rectOf(fromEl);
            this.display = this.withState(event);
            this.render();
            const target = $(`#trick .card[data-card="${event.card}"]`);
            fly(cardHtml(event.card, { trump: event.state.trump }), from, rectOf(target), { hide: target, size: rectOf(target) });
            if (event.dix) {
                this.toast(`${this.nameOf(event.seat)}が切り札の7で +10点`);
                return STEP_MS.dix;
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
            const received = event.seat === you ? this.newCards(before, event.hand) : [];
            this.display = this.withState(event, { received });
            this.render();
            const target = event.seat === you ? $(`#hand .card[data-card="${received[0]}"]`) : this.seatEl(event.seat);
            fly(backHtml(), from, rectOf(target), { hide: event.seat === you ? target : null, size: event.seat === you ? rectOf(target) : null });
            return STEP_MS.draw;
        }
        case 'dealEnd':
            this.display = this.withState(event, { hand: [] });
            this.render();
            if (this.queue[0]?.type === 'end') this.lastRound = event; // 最後の回の点は、終わりの画面にも添える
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
        case 'meld': return music.play(event.seat === you ? 'gain' : 'notify');
        case 'play':
            if (event.dix) music.play('gain', { delay: 0.12 });
            return music.play(event.seat === you ? 'place' : 'notify');
        case 'trick':
            if (event.winner === you) music.play('capture', { delay: 0.15 });
            return;
        case 'draw': return event.seat === you ? music.play('draw') : undefined;
        case 'dealEnd': return music.play(event.gain[you] >= event.gain[1 - you] ? 'gain' : 'pay');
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
        if (command.type === 'play') {
            const fromTable = !this.view.hand.includes(command.card);
            this.picked = { card: command.card, table: fromTable };
        }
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
            $('#actions [data-act="play"]')?.classList.add('recommended');
        }
        if (c.type === 'meld') $(`#actions [data-meld="${c.id}"]`)?.classList.add('recommended');
        if (c.type === 'skip') $('#actions [data-act="skip"]')?.classList.add('recommended');
    }

    // 前の手札に、1枚足した手札から、足した札を探す（同じ札が2枚あっても、増えた分だけ）
    newCards(before, after) {
        const rest = [...before];
        return after.filter(card => {
            const i = rest.indexOf(card);
            if (i < 0) return true;
            rest.splice(i, 1);
            return false;
        });
    }

    meldLabel(event) {
        const suit = event.id.startsWith('marriage:') ? event.id.split(':')[1] : event.id === 'sequence' ? this.view.trump : null;
        return suit && event.id !== 'sequence' ? `${SUIT_NAMES[suit]}の${event.name}` : event.name;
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
        const playing = this.canAct() && this.view.phase === 'play';
        if (!playing || !this.view.legal.includes(this.picked?.card)) this.picked = null;
        // 出せる札が1枚だけなら、選んだ状態にしておく
        if (playing && this.view.legal.length === 1) this.picked = { card: this.view.legal[0], table: !this.view.hand.includes(this.view.legal[0]) };
        this.renderHand();
        this.renderActions();
        // 自分が操作できるようになったら知らせる
        const canAct = this.canAct();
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
        this.renderTable();
        this.renderMe();
        this.renderHand();
        this.renderActions();
    }

    renderTop() {
        const d = this.display;
        $('#round-info').innerHTML = d.phase === 'end' ? '結果'
            : `第${d.round}回<span class="dir" title="先に目標の点に着いた人の勝ち">目標 <b>${d.target}</b>点</span>`;
    }

    // 点（あなた・相手）と切り札
    renderStatus() {
        const d = this.display;
        const you = this.view.you;
        $('#status').innerHTML = `<span class="score"><span class="team mine" title="あなたの点">あなた <b>${d.scores[you]}</b></span><span class="team" title="相手の点">相手 <b>${d.scores[1 - you]}</b></span></span>
            <span class="trump"><span class="trump-chip" title="切り札">${suitIcon(d.trump)}<b>切り札 ${SUIT_NAMES[d.trump]}</b></span></span>`;
    }

    // 席の2行目：取ったブリスク（A・10）とトリック
    seatSub(p) {
        return `<span class="tricks" title="取ったブリスク（A・10）。1枚10点で、配りの終わりに数える">ブリスク <b>${p.brisques}</b></span><span class="tricks" title="取ったトリック">取 <b>${p.tricks}</b></span>`;
    }

    seatHead(p, status = '') {
        const dealer = this.display.dealer === p.id ? '<span class="dealer" title="親">親</span>' : '';
        return `<span class="s-name">${escapeHtml(p.name)}</span>${dealer}${status}`;
    }

    // いま操作する席
    actorSeat(d) {
        return d.phase === 'play' || d.phase === 'meld' ? d.turn : null;
    }

    renderSeats() {
        const d = this.display;
        const p = d.players[1 - this.view.you];
        const el = $('.seat-top');
        const active = this.actorSeat(d) === p.id;
        const status = active ? '<span class="thinking" aria-label="考えています"><i></i><i></i><i></i></span>' : '';
        el.className = `seat seat-top ${active ? 'active' : ''}`;
        el.dataset.seat = p.id;
        const backs = Array.from({ length: p.hidden }, () => '<i class="mini-back"></i>').join('');
        const melds = p.table.map(t => cardHtml(t.card, { cls: 'melded', trump: d.trump })).join('');
        el.innerHTML = `<div class="s-row"><div class="s-main"><div class="s-head">${this.seatHead(p, status)}</div><div class="s-sub">${this.seatSub(p)}</div></div><div class="opp-hand" aria-label="相手の手札 ${p.hidden}枚">${backs}</div></div>
            <div class="s-table" aria-label="相手が場に出したメルドの札">${melds || '<span class="muted">場の札なし</span>'}</div>`;
    }

    // 卓：山札と表向きの切り札、出されたトリック
    renderTable() {
        const d = this.display;
        let stock = '';
        if (d.stockCount > 0) {
            const trumpCard = d.trumpCard ? `<div class="stock-trump">${cardHtml(d.trumpCard, { trump: d.trump })}</div>` : '';
            const pile = d.stockCount > 1 ? `<div class="stock-pile">${backHtml()}<span class="stock-count" title="山札の枚数">${d.stockCount}</span></div>` : '';
            stock = `${trumpCard}${pile}`;
        }
        $('#stock').innerHTML = stock;
        $('#stock').className = `stock ${d.stockCount <= 1 ? 'last' : ''}`;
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

    // 手札：場に出したメルドの札（上の印つき）を左に、手札をその右に。合わせて8枚まで1段に並べる
    renderHand() {
        const d = this.display;
        if (!d) return;
        const playing = this.canAct() && this.view.phase === 'play';
        const legal = playing ? this.view.legal : null;
        const table = d.players[this.view.you].table;
        const picked = this.picked;
        const cell = (card, fromTable, index) => {
            const cls = [
                fromTable ? 'melded' : '',
                legal && !legal.includes(card) ? 'disabled' : '',
                picked && picked.card === card && picked.table === fromTable ? 'picked' : '',
                !fromTable && (d.received ?? []).includes(card) ? 'received' : ''
            ].join(' ');
            return cardHtml(card, { cls, trump: d.trump, attrs: `${playing ? 'role="button" ' : ''}data-from="${fromTable ? 'table' : 'hand'}"${fromTable ? ` data-i="${index}"` : ''}` });
        };
        $('#hand').className = `hand ${playing ? 'playable' : ''}`;
        $('#hand').innerHTML = `<div class="hand-row">${table.map((t, i) => cell(t.card, true, i)).join('')}${d.hand.map(card => cell(card, false)).join('')}</div>`;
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
        const row = (label, buttons = '', extra = '') => `<div class="act-label"><span class="act-text">${label}</span>${extra}</div><div class="act-buttons">${buttons}</div>`;
        let html = '';
        if (this.canAct() && view.phase === 'meld') {
            const shown = `${view.round}:${view.played.length}`;
            if (this.meldShown !== shown) {
                this.meldShown = shown;
                this.meldGuardUntil = performance.now() + MELD_GUARD_MS;
            }
            const buttons = view.meld.map(o => `<button class="btn chip meld-btn" data-act="meld" data-meld="${o.id}" title="${o.cards.map(c => cardName(c)).join('・')}"><span>${o.suit && o.kind === 'marriage' ? suitIcon(o.suit) : ''}${o.name} <b>+${o.points}</b></span><span class="meld-cards">${meldCardsText(o.cards)}</span></button>`).join('')
                + '<button class="btn secondary chip" data-act="skip">宣言しない</button>';
            html = `<div class="act-label meld-note"><span class="act-text">メルドは<b>1つだけ</b>。場の札は、同じ種類には使えません</span></div><div class="act-buttons wrap">${buttons}</div>`;
        } else if (this.canAct()) {
            const picked = this.picked;
            let label;
            let buttons;
            if (!picked) {
                label = '出す札を選びます';
                buttons = '<button class="btn primary" data-act="play" disabled>出す</button>';
            } else {
                label = `${cardHtml(picked.card, { cls: 'tiny', trump: d.trump })}<span>この札を出します</span>`;
                buttons = '<button class="btn primary" data-act="play">出す</button>';
            }
            html = row(label, buttons);
        } else if (this.idle() && view.phase !== 'end') {
            const seat = this.actorSeat(view);
            html = row(`<span class="muted">${escapeHtml(this.nameOf(seat))}${seat === view.you ? 'の番' : 'が考えています'}</span>`);
        }
        $('#actions').innerHTML = html;
        this.markHint();
    }

    // ---- ダイアログ ----

    showDealResult(event) {
        const you = this.view.you;
        const who = this.nameOf(event.lastWinner);
        $('#round-title').textContent = `第${event.round}回の結果`;
        $('#round-summary').innerHTML = `<div>取ったブリスク（A・10）は1枚 ${BRISQUE_POINTS}点。最後のトリックを取った${escapeHtml(who)}に ${LAST_TRICK_POINTS}点</div>${event.melds ? '<div class="muted">メルドと切り札の7の点は、配りの中で加算済みです</div>' : ''}`;
        const order = [you, 1 - you];
        $('#round-list').innerHTML = order.map(seat => `<li class="${seat === you ? 'mine' : ''}">
            <span class="r-name">${escapeHtml(this.view.players[seat].name)}<small>ブリスク ${event.brisques[seat]}枚${event.lastWinner === seat ? '＋最後のトリック' : ''}</small>${event.melds ? `<small>メルド ${event.melds[seat]}点・切り札の7 ${event.sevens[seat]}点</small>` : ''}</span>
            <span class="r-plus">+${event.gain[seat]}</span>
            <b class="r-score">${event.scores[seat]}</b></li>`).join('');
        $('#round-goal').textContent = dealGoalText(event.scores, this.view.target);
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
        const you = this.view.you;
        $('#result-title').textContent = winners.includes(you) ? 'あなたの勝ち' : `${this.view.players[winners[0]].name}の勝ち`;
        const order = [winners[0], 1 - winners[0]];
        // 配りの途中で終わったときは、配りの結果の表がないので、この回の点をここに添える
        const deal = (p) => (!this.lastRound && p.meldPoints !== undefined ? `<small>この回 メルド ${p.meldPoints}点・切り札の7 ${p.sevenPoints}点</small>` : '');
        $('#result-list').innerHTML = order.map(seat => `<li class="${seat === winners[0] ? 'winner' : ''} ${seat === you ? 'mine' : ''}">
            <span class="r-name">${escapeHtml(this.nameOf(seat))}${deal(this.view.players[seat])}</span>
            ${this.lastRound?.gain !== undefined ? `<span class="r-plus">最後 +${this.lastRound.gain[seat]}</span>` : ''}<b class="r-score">${scores[seat]}</b></li>`).join('');
        $('#result').showModal();
    }

    renderLog() {
        $('#log-list').innerHTML = (this.view?.logs ?? []).map(text => `<li>${escapeHtml(text)}</li>`).join('');
    }

    toast(message) {
        const el = $('#toast');
        el.textContent = message;
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 1800);
    }
}
