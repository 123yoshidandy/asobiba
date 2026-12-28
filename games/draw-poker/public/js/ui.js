/**
 * 画面（タイトル・ゲーム・結果・履歴・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 届いたイベントを順に再生して見せる（各イベントには、その時点の全員に見せてよい状態と、自分の手札が付いている）
 * ほかの人の席は上に横に並べ、真ん中にポットと、ショーダウンで開いた手を出し、自分の手札は下に置く
 */

import { MAX_RAISES, BADUGI_DRAWS, handSize, HAND_COUNTS, WILDS, normalizeWild, evaluate, ruleKey, splitResult } from './game.js';
import { LEVELS, normalizeLevel, adviceFromView } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { renderHelpPictures } from './help-pictures.js';
import { symbolsSvg, cardHtml, backHtml, chipHtml } from './art.js';
import { fly, rectOf, reducedMotion } from './animator.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'draw-poker';
const SETTINGS_KEY = 'draw-poker.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3', 'CPU4'];
const COUNTS = { 2: '2人', 3: '3人', 4: '4人', 5: '5人' };
const HANDS = Object.fromEntries(HAND_COUNTS.map(n => [n, `${n}回`]));
// 再生の間（ミリ秒）
const STEP_MS = { deal: 1000, check: 500, bet: 700, raise: 700, call: 650, fold: 600, draw: 850, showdown: 4200, win: 2200, out: 1200 };

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

// 勝ち方（'badugi' は4枚の遊び方）
const GOALS = { off: '強い手', on: '弱い手(2-7)', badugi: 'バドゥーギ' };
const goalOf = (settings) => (settings.badugi ? 'badugi' : settings.lowball ? 'on' : 'off');

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = loadJson(key, {});
        const count = Number(saved.count);
        return {
            count: count >= 2 && count <= 5 ? count : 4,
            level: normalizeLevel(saved.level),
            hands: HAND_COUNTS.includes(Number(saved.hands)) ? Number(saved.hands) : 10,
            wild: normalizeWild(saved.wild),
            lowball: saved.lowball === true && normalizeWild(saved.wild) === 'none',
            badugi: saved.badugi === true && saved.lowball !== true && normalizeWild(saved.wild) === 'none'
        };
    } catch {
        return { count: 4, level: 'normal', hands: 10, wild: 'none', lowball: false, badugi: false };
    }
}

function saveSettings(settings) {
    saveJson(SETTINGS_KEY, settings);
}

const options = (map) => Object.entries(map).map(([value, label]) => ({ value, label }));

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.display = null;    // 画面に描いている状態（再生の途中ではビューより遅れている）
        this.queue = [];        // まだ再生していないイベント
        this.timer = null;
        this.lastSeq = 0;
        this.discards = new Set(); // 交換のために選んだ札
        this.hint = null;
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'ドローポーカー',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 1100,
            minPlayers: 2,
            maxPlayers: 5,
            settings: [
                { key: 'level', label: 'CPU の強さ', options: options(LEVELS) },
                { key: 'hands', label: 'ハンド数', options: options(HANDS) },
                { key: 'wild', label: 'ワイルド', options: options(WILDS) },
                { key: 'lowball', label: '勝ち方', options: options(GOALS) }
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
        this.discards = new Set();
        this.queue = [];
        this.couldAct = false;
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
        const { count, level, hands, wild, lowball, badugi } = this.settings;
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, ...CPU_NAMES.slice(0, count - 1).map(name => ({ name, isCPU: true }))];
        this.startGame({ players, options: { hands, wild, ...(lowball ? { lowball: true } : {}), ...(badugi ? { badugi: true } : {}) }, level });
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
        clearTimeout(this.timer);
        this.timer = null;
        ['#result', '#log-dialog'].forEach(id => { if ($(id).open) $(id).close(); });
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
        choose('#count', 'count', Number);
        choose('#level', 'level', normalizeLevel);
        choose('#hands', 'hands', Number);
        choose('#wild', 'wild', normalizeWild);
        // 勝ち方は、2-7（lowball）とバドゥーギ（badugi）の2つの設定に分けて持つ
        $('#goal').addEventListener('click', event => {
            const value = event.target.closest('button[data-value]')?.dataset.value;
            if (!value) return;
            Object.assign(this.settings, { lowball: value === 'on', badugi: value === 'badugi' });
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
        $('#open-log').addEventListener('click', () => this.showLog());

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
            if (card) this.toggleDiscard(card.dataset.card);
        });
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (!button || button.disabled) return;
            if (button.dataset.act === 'skip') return this.skipToEnd();
            if (!this.canAct()) return;
            this.act(button.dataset.act);
        });
        // ショーダウンの結果は、タップで先へ進められる
        $('#center').addEventListener('click', () => this.skipWait());

        // 長押しでメニューが出ないようにする
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    renderSetup() {
        const segment = (id, map, current) => {
            $(id).innerHTML = Object.entries(map).map(([value, label]) =>
                `<button data-value="${value}" ${id === '#level' ? `data-level="${value}"` : ''} role="radio" aria-checked="${value === String(current)}" class="${value === String(current) ? 'on' : ''}">${label}</button>`).join('');
        };
        segment('#count', COUNTS, this.settings.count);
        segment('#level', LEVELS, this.settings.level);
        segment('#hands', HANDS, this.settings.hands);
        segment('#wild', WILDS, this.settings.wild);
        segment('#goal', GOALS, goalOf(this.settings));
        $('.more-note').textContent = this.settings.badugi ? '：バドゥーギ' : this.settings.lowball ? '：弱い手が勝つ' : '';
        // 弱い手が勝つ遊び方とワイルドは併用できない（選べない側のボタンを止めて、理由を出す）
        const { wild } = this.settings;
        const lowball = this.settings.lowball || this.settings.badugi;
        $('#goal').querySelectorAll('button:not([data-value="off"])').forEach(button => { button.disabled = wild !== 'none'; });
        $('#wild').querySelectorAll('button:not([data-value="none"])').forEach(button => { button.disabled = lowball; });
        $('#goal-note').hidden = !lowball && wild === 'none';
        $('#goal-note').textContent = this.settings.badugi ? 'バドゥーギでは、ワイルドは使えません' : lowball ? '弱い手が勝つ遊び方では、ワイルドは使えません' : 'ワイルドを使うときは、弱い手が勝つ遊び方とバドゥーギは選べません';
    }

    renderTitleArt() {
        $('#title-art').innerHTML = ['AS', 'KS', 'QS', 'JS', 'TS'].map((card, i) => cardHtml(card, { cls: `fan fan-${i}` })).join('');
    }

    // ---- 操作 ----

    idle() {
        return this.queue.length === 0 && this.timer === null && !this.stepping;
    }

    // 自分の番で、操作できるか
    canAct() {
        const view = this.view;
        return !!view && this.idle() && view.phase !== 'end' && view.you !== null && view.turn === view.you;
    }

    toggleDiscard(card) {
        if (!this.canAct() || this.view.phase !== 'draw') return;
        const limit = this.view.legal.draw;
        if (this.discards.has(card)) {
            this.discards.delete(card);
            music.play('cancel');
        } else {
            if (this.discards.size >= limit) {
                music.play('error');
                this.toast(`替えられるのは${limit}枚までです${limit === 3 ? '（A を持っていれば4枚）' : ''}`);
                return;
            }
            this.discards.add(card);
            music.play('select');
        }
        this.renderPick();
    }

    act(kind) {
        if (kind === 'draw') {
            const cards = [...this.discards];
            this.discards = new Set();
            this.controller?.send({ type: 'draw', cards });
            return;
        }
        this.controller?.send({ type: kind });
    }

    renderPick() {
        this.renderHand();
        this.renderActions();
    }

    // チップがなくなったあと、結果まで進む（端末内の対局だけ）
    skipToEnd() {
        if (!this.controller || this.controller.isOnline || this.controller.fast || this.view.phase === 'end') return;
        music.play('select');
        this.controller.skipToEnd();
        this.queue = [];
        clearTimeout(this.timer);
        this.pump();
    }

    // ---- 再生 ----

    onUpdate() {
        if (!this.controller) return;
        this.view = this.controller.getView();
        // 結果の窓が出る前に戻っても残るように、終局を受け取った時点で記録する
        this.recordLocalResult(this.view);
        const fresh = this.view.events.filter(e => e.seq > this.lastSeq);
        this.lastSeq = this.view.events.at(-1)?.seq ?? this.lastSeq;
        if (this.controller.fast) {
            // 結果まで進めているあいだは、再生せずに今の様子だけを描く
            this.queue = [];
            clearTimeout(this.timer);
            this.pump();
            return;
        }
        this.queue.push(...fresh);
        if (this.timer === null) this.pump();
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
        if (delay === null) return;
        const wait = delay;
        if (wait === 0) return this.pump();
        Motion.read(delay);
        this.timer = setTimeout(() => this.pump(), wait);
    }

    // ショーダウンなど、長い間のあとの出来事を、タップで先へ進める
    skipWait() {
        if (this.timer === null || !this.display?.reveal) return;
        clearTimeout(this.timer);
        this.pump();
    }

    fromView(view) {
        return { ...structuredClone(view), says: null, reveal: null };
    }

    // イベントの状態に、自分の手札と、席の吹き出し（says）・開いた手（reveal）を足す
    withState(event, change = {}) {
        return { ...structuredClone(event.state), you: this.view.you, hand: event.hand ?? [], says: null, reveal: null, ...change };
    }

    // イベントを display に当てて描く。次までの間（ミリ秒）を返す。null なら止める
    step(event) {
        const you = this.view.you;
        const name = (seat) => (seat === you ? 'あなた' : this.view.players[seat].name);
        this.playSound(event);
        switch (event.type) {
        case 'deal':
            this.display = this.withState(event);
            this.discards = new Set();
            this.render();
            this.dealIn();
            this.toast(`第${event.no}ハンド（親は${name(event.dealer)}）`);
            return STEP_MS.deal;
        case 'check':
            this.display = this.withState(event, { says: { seat: event.seat, text: 'チェック' } });
            this.render();
            return STEP_MS.check;
        case 'bet': case 'raise': case 'call': {
            const text = { bet: `ベット ${event.amount}`, raise: `レイズ ${event.to}`, call: `コール ${event.amount}` }[event.type];
            this.display = this.withState(event, { says: { seat: event.seat, text } });
            this.render();
            fly(chipHtml(), rectOf(this.seatEl(event.seat)), rectOf($('#pot-amount')), { size: { width: 18, height: 18 } });
            return STEP_MS[event.type];
        }
        case 'fold':
            this.display = this.withState(event, { says: { seat: event.seat, text: 'フォールド' } });
            this.render();
            return STEP_MS.fold;
        case 'draw':
            this.display = this.withState(event, { says: { seat: event.seat, text: event.count === 0 ? 'そのまま' : `${event.count}枚交換` } });
            this.render();
            if (event.seat === you) this.flashDrawn(event.drawn ?? []);
            return STEP_MS.draw;
        case 'showdown':
            this.display = this.withState(event, { reveal: { kind: 'showdown', shown: event.shown, payouts: event.payouts, pots: event.pots } });
            this.render();
            return STEP_MS.showdown;
        case 'win':
            this.display = this.withState(event, { says: { seat: event.seat, text: `+${event.amount}` }, reveal: { kind: 'win', seat: event.seat, amount: event.amount } });
            this.render();
            return STEP_MS.win;
        case 'out':
            this.display = this.withState(event, { says: { seat: event.seat, text: '脱落' } });
            this.render();
            return STEP_MS.out;
        case 'end':
            this.display = this.withState(event);
            this.render();
            this.showResult();
            return null;
        default:
            return 0;
        }
    }

    // 出来事の音
    playSound(event) {
        const you = this.view.you;
        const mine = event.seat === you;
        switch (event.type) {
        case 'deal': return music.play('shuffle');
        case 'check': return music.play(mine ? 'select' : 'notify');
        case 'bet': case 'raise': case 'call': return music.play(mine ? 'pay' : 'notify');
        case 'fold': return music.play(mine ? 'cancel' : 'notify');
        case 'draw': return music.play(mine ? 'draw' : 'notify');
        case 'showdown': {
            if (you === null || !event.shown.some(s => s.seat === you)) return music.play('notify');
            return music.play((splitResult(event, event.state.players).won[you] ?? 0) > 0 ? 'win' : 'lose');
        }
        case 'win': return music.play(mine ? 'gain' : 'notify');
        case 'out': return music.play(mine ? 'lose' : 'notify');
        case 'end': {
            const rank = event.ranking.find(r => r.seat === you)?.rank;
            if (rank === undefined) return music.play('notify');
            return music.play(rank === 1 ? 'win' : rank === event.ranking.length ? 'lose' : 'notify');
        }
        }
    }

    // 引いた札を、少し浮かせて知らせる
    flashDrawn(cards) {
        if (reducedMotion()) return;
        cards.forEach(card => {
            $(`#hand .card[data-card="${card}"]`)?.animate([{ transform: 'translateY(-26px)', opacity: 0.2 }, { transform: 'none', opacity: 1 }],
                { duration: Motion.ms(360), easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' });
        });
    }

    // ---- ヒント ----

    showHint() {
        if (!this.canAct()) return;
        const advice = adviceFromView(this.view);
        if (!advice) return;
        music.play('select');
        this.hint = { at: this.view.moves, advice };
        if (advice.command.type === 'draw') this.discards = new Set(advice.command.cards);
        this.render();
    }

    hintText() {
        const advice = this.hint.advice;
        const c = advice.command;
        const legal = this.view.legal;
        const move = c.type === 'draw'
            ? (c.cards.length === 0 ? 'そのまま（交換しない）' : `${c.cards.length}枚交換（印の付いた札を捨てる）`)
            : { fold: 'フォールド', check: 'チェック', call: `コール（${legal.call}）`, bet: `ベット（${legal.bet}）`, raise: `レイズ（${legal.raise}）` }[c.type];
        return `<b>この手：</b>${move}<br><b>いまの手：</b>${escapeHtml(advice.label)}・上位${advice.top}%`;
    }

    // おすすめのボタン・札に .recommended を付ける。盤面が進んだら消す
    markHint() {
        const can = this.canAct();
        $('#hint').disabled = !can;
        document.querySelectorAll('.recommended').forEach(el => el.classList.remove('recommended'));
        const hint = this.hint;
        if (!hint || hint.at !== this.view?.moves || !can) {
            this.hint = null;
            return;
        }
        const c = hint.advice.command;
        if (c.type === 'draw') {
            c.cards.forEach(card => $(`#hand .card[data-card="${card}"]`)?.classList.add('recommended'));
            $('#actions [data-act="draw"]')?.classList.add('recommended');
        } else {
            $(`#actions [data-act="${c.type}"]`)?.classList.add('recommended');
        }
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
                { duration: Motion.ms(260), delay: Motion.ms(i * 60), easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' });
        });
    }

    // 再生が終わったあと：選んでいた札を、今できることに合わせる。終わっていれば結果を出す
    afterIdle() {
        const can = this.canAct();
        if (!can || this.view.phase !== 'draw') {
            if (this.discards.size > 0) this.discards = new Set();
        } else {
            this.discards = new Set([...this.discards].filter(card => this.view.hand.includes(card)));
        }
        this.render();
        // 自分が操作できるようになったら知らせる
        if (can && !this.couldAct) music.play('turn', { delay: 0.15 });
        this.couldAct = can;
        if (this.view.phase === 'end' && !$('#result').open) this.showResult();
    }

    // ---- 描く ----

    render() {
        if (!this.display) return;
        this.renderTop();
        this.renderSeats();
        this.renderCenter();
        this.renderMe();
        this.renderHand();
        this.renderActions();
    }

    renderTop() {
        const d = this.display;
        const you = this.view.you;
        $('#turn-info').textContent = d.phase === 'end' ? '結果' : d.turn === null ? '勝負' : d.turn === you ? 'あなたの番' : `${d.players[d.turn].name}の番`;
    }

    saysHtml(seat) {
        const says = this.display.says;
        return says && says.seat === seat ? `<span class="says">${escapeHtml(says.text)}</span>` : '';
    }

    // 席の状態の1行（降り・脱落・賭けた額・交換の枚数）
    // 賭けた額は、ベットのラウンド中だけ出す（交換のあとや、ポットを渡したあとは、もう場にない）
    infoHtml(p) {
        if (p.status === 'out') return '<span class="badge out">脱落</span>';
        if (this.display.phase === 'end') return '';
        if (!p.inHand) return '<span class="badge fold">降り</span>';
        const parts = [];
        if (p.allIn) parts.push('<span class="badge allin">オールイン</span>');
        else if (p.street > 0 && this.betting()) parts.push(`<span class="s-bet">賭け ${p.street}</span>`);
        if (p.drew !== null && p.drew !== undefined) parts.push(`<span class="s-drew">${p.drew === 0 ? 'そのまま' : `${p.drew}枚交換`}</span>`);
        return parts.join('') || `<span class="s-count">${backHtml('tiny')}<b>${p.count}</b></span>`;
    }

    renderSeats() {
        const d = this.display;
        const you = this.view.you ?? 0;
        const count = d.players.length;
        const shift = this.view.you === null ? 0 : 1;
        const others = Array.from({ length: count - shift }, (_, i) => d.players[(you + shift + i) % count]);
        $('#seats').innerHTML = others.map(p => {
            const active = d.phase !== 'end' && d.turn === p.id;
            const rested = (!p.inHand && d.phase !== 'end') || p.status === 'out';
            return `<div class="seat ${active ? 'active' : ''} ${rested ? 'rested' : ''}" data-seat="${p.id}">
                <div class="s-head"><span class="s-name">${escapeHtml(p.name)}</span>${d.dealer === p.id ? '<span class="dealer" title="親">親</span>' : ''}${active ? '<span class="thinking" aria-label="考えています"><i></i><i></i><i></i></span>' : ''}</div>
                <div class="s-chips">${chipHtml()}<b>${p.chips}</b></div>
                <div class="s-info">${this.infoHtml(p)}</div>
                ${this.saysHtml(p.id)}
            </div>`;
        }).join('');
    }

    // 画面に描いている状態が、ベットのラウンド中か
    betting() {
        const d = this.display;
        return (d.phase === 'bet1' || d.phase === 'bet2') && !d.reveal && d.turn !== null;
    }

    phaseText(d) {
        if (d.phase === 'end') return '終了';
        if (d.reveal) return `第${d.handNo}/${d.handTotal}ハンド・ショーダウン`;
        const badugi = Boolean(d.rules.badugi);
        const round = d.phase === 'draw' ? `札の交換${badugi ? `（${d.draws}/${BADUGI_DRAWS}回目）` : ''}` : `${badugi ? d.draws + 1 : d.phase === 'bet1' ? '1' : '2'}回目のベット（単位${d.unit}）`;
        const raise = d.phase !== 'draw' && d.current > 0 ? `・レイズあと${MAX_RAISES - d.raises}回` : '';
        return `第${d.handNo}/${d.handTotal}ハンド・${round}${raise}`;
    }

    // 真ん中：ポットと、場面に応じた表示（開いた手・ヒント・直前のハンドの結果）
    renderCenter() {
        const d = this.display;
        let note = '';
        if (d.reveal) note = this.revealHtml(d);
        else if (this.hint && this.canAct()) note = `<div class="note hint-note">${this.hintText()}</div>`;
        else if (d.lastHand) note = `<div class="note muted">${this.lastHandText(d)}</div>`;
        // 開いた手を並べるときは、場所を空けるために、ポットを小さくして、フェーズの行を省く
        $('#center').className = `center ${d.reveal?.kind === 'showdown' ? 'compact' : ''}`;
        const split = d.reveal?.kind === 'showdown' ? splitResult(d.reveal, d.players) : null;
        const pot = split && (split.pots.length > 1 || split.refund)
            ? `<div class="pot-split">${this.potsLine(d, split.pots, split.refund)}</div>`
            : `<div class="pot"><span class="pot-label">ポット</span>${chipHtml('big')}<b id="pot-amount">${d.pot}</b></div>`;
        $('#center').innerHTML = `${pot}
            ${d.reveal?.kind === 'showdown' ? '' : `<div class="phase">${escapeHtml(this.phaseText(d))}</div>`}${note}`;
    }

    lastHandText(d) {
        const last = d.lastHand;
        const name = (seat) => (seat === this.view.you ? 'あなた' : d.players[seat].name);
        const winners = last.winners.map(name).join('・');
        const amount = Object.values(last.payouts).reduce((s, v) => s + v, 0);
        if (last.kind === 'win') return `前のハンド：${escapeHtml(winners)}が、ほかの全員を降ろして ${amount} を取った`;
        const labelOf = (seat) => escapeHtml(last.shown.find(s => s.seat === seat)?.label ?? '');
        // 古い版のサーバーの結果には pots がないので、全員の取り分をまとめて出す
        const pots = last.pots ?? [{ amount, winners: last.winners }];
        const same = pots.every(pot => pot.winners.join() === pots[0].winners.join());
        if (!same) return `前のハンド：${this.potsLine(d, pots, last.refund)}`;
        const taken = pots.reduce((s, pot) => s + pot.amount, 0);
        return `前のハンド：${escapeHtml(pots[0].winners.map(name).join('・'))}が ${labelOf(pots[0].winners[0])} で ${taken} を取った${pots[0].winners.length > 1 ? '（引き分け）' : ''}`;
    }

    // ポットごとの取った人（返す分があれば添える）
    potsLine(d, pots, refund) {
        const name = (seat) => escapeHtml(seat === this.view.you ? 'あなた' : d.players[seat].name);
        const label = (i) => (pots.length === 1 ? 'ポット' : i === 0 ? 'メイン' : `サイド${i}`);
        const parts = pots.map((pot, i) => `${label(i)} ${pot.amount}：${pot.winners.map(name).join('・')}${pot.winners.length > 1 ? 'で分ける' : ''}`);
        if (refund) parts.push(`${name(refund.seat)}に ${refund.amount} を返す`);
        return parts.join('／');
    }

    // ショーダウン：開いた手を並べる。降りた人の札は出さない
    revealHtml(d) {
        const r = d.reveal;
        const name = (seat) => (seat === this.view.you ? 'あなた' : d.players[seat].name);
        if (r.kind === 'win') return `<div class="note reveal-win"><b>${escapeHtml(name(r.seat))}</b>が、ほかの全員を降ろして ${r.amount} を取る<br><small>札は見せません</small></div>`;
        const { won: taken, refund } = splitResult(r, d.players);
        const rows = r.shown.map(s => {
            const won = taken[s.seat] ?? 0;
            return `<div class="reveal-row ${won > 0 ? 'won' : ''}">
                <span class="r-name">${escapeHtml(name(s.seat))}</span>
                <span class="r-cards">${s.hand.map(card => cardHtml(card)).join('')}</span>
                <span class="r-label">${escapeHtml(s.label)}</span>
                <b class="r-pay">${won > 0 ? `+${won}` : refund?.seat === s.seat ? `<small>戻り${refund.amount}</small>` : ''}</b></div>`;
        }).join('');
        return `<div class="reveal">${rows}</div>`;
    }

    renderMe() {
        const d = this.display;
        const you = this.view.you;
        if (you === null) {
            $('#me').className = 'me';
            $('#me').innerHTML = '<span class="me-name">観戦中</span>';
            return;
        }
        const me = d.players[you];
        const active = d.phase !== 'end' && d.turn === you;
        $('#me').className = `me ${active ? 'active' : ''}`;
        const ev = d.hand.length === handSize(d.rules) ? evaluate(d.hand, ruleKey(d.rules)) : null;
        const label = ev && me.inHand ? `<span class="me-hand" title="いまの手">${escapeHtml(ev.label)}</span>` : '';
        const state = me.status === 'out' ? '<span class="badge out">脱落</span>' : d.phase === 'end' ? '' : !me.inHand ? '<span class="badge fold">降り</span>' : me.allIn ? '<span class="badge allin">オールイン</span>' : me.street > 0 && this.betting() ? `<span class="s-bet">賭け ${me.street}</span>` : '';
        $('#me').innerHTML = `<span class="me-name">${escapeHtml(me.name)}</span>${d.dealer === you ? '<span class="dealer" title="親">親</span>' : ''}${this.saysHtml(you)}
            <span class="me-info"><span class="s-chips">${chipHtml()}<b>${me.chips}</b></span>${state}</span>${label}`;
    }

    renderHand() {
        const d = this.display;
        if (!d) return;
        const drawing = this.canAct() && this.view.phase === 'draw';
        const folded = this.view.you !== null && d.phase !== 'end' && !d.players[this.view.you]?.inHand;
        const cards = d.hand.length > 0 ? d.hand : [];
        $('#hand').className = `hand ${drawing ? 'playable' : ''} ${folded ? 'folded' : ''}`;
        $('#hand').innerHTML = `<div class="hand-row">${cards.map(card => cardHtml(card, {
            cls: this.discards.has(card) ? 'picked' : '',
            attrs: drawing ? 'role="button"' : ''
        })).join('')}</div>`;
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
        const out = view.you !== null && d.players[view.you]?.status === 'out' && view.phase !== 'end';
        if (out && !this.controller.isOnline) {
            html = this.controller.fast
                ? '<span class="act-label muted">結果まで進めています…</span>'
                : '<span class="act-label muted">チップがなくなりました</span><button class="btn primary" data-act="skip">結果まで進む</button>';
        } else if (this.canAct()) {
            const { legal } = view;
            if (view.phase === 'draw') {
                const n = this.discards.size;
                html = `<span class="act-label">捨てる札を選ぶ（${legal.draw}枚まで）</span>
                    <button class="btn primary" data-act="draw">${n === 0 ? 'そのまま' : `${n}枚交換`}</button>`;
            } else {
                const mid = legal.check
                    ? '<button class="btn secondary" data-act="check">チェック</button>'
                    : `<button class="btn secondary" data-act="call">コール<small>${legal.call}</small></button>`;
                const last = legal.bet !== null
                    ? `<button class="btn primary" data-act="bet">ベット<small>${legal.bet}</small></button>`
                    : `<button class="btn primary" data-act="raise" ${legal.raise !== null ? '' : 'disabled'}>レイズ<small>${legal.raise ?? (view.raises >= MAX_RAISES ? '上限' : 'チップ不足')}</small></button>`;
                html = `<button class="btn danger" data-act="fold" ${legal.fold ? '' : 'disabled'}>フォールド</button>${mid}${last}`;
            }
        } else if (this.idle() && view.phase !== 'end') {
            const me = view.you === null ? null : view.players[view.you];
            const text = me && me.status === 'out' ? 'チップがなくなりました。終わるまで見ています'
                : me && !me.inHand ? '降りました。次のハンドを待っています'
                    : `${escapeHtml(view.players[view.turn].name)}の番`;
            html = `<span class="act-label muted">${text}</span>`;
        }
        $('#actions').innerHTML = html;
        this.markHint();
    }

    // ---- ダイアログ ----

    showLog() {
        $('#log').innerHTML = (this.view?.logs ?? []).map(line => `<li>${escapeHtml(line)}</li>`).join('');
        $('#log-dialog').showModal();
        $('#log').scrollTop = $('#log').scrollHeight;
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
        if (view.phase !== 'end') return;
        this.recordLocalResult(view);
        if ($('#result').open) return;
        const you = view.you;
        const mine = view.ranking.find(r => r.seat === you);
        const tie = view.ranking.filter(r => r.rank === 1).length > 1;
        $('#result-title').textContent = !mine ? '結果' : mine.rank === 1 ? (tie ? (view.ranking.every(r => r.rank === 1) ? '引き分け' : 'あなたは同点で1位') : 'あなたの勝ち') : `あなたは${mine.rank}位`;
        $('#result-list').innerHTML = view.ranking.map(({ seat, rank, chips }) => `<li class="${rank === 1 ? 'winner' : ''} ${seat === you ? 'mine' : ''}">
            <b class="r-rank">${rank}位</b>
            <span class="r-name">${escapeHtml(view.players[seat].name)}</span>
            <span class="r-how ${view.players[seat].status}">${view.players[seat].status === 'out' ? 'チップ切れ' : ''}</span>
            <b class="r-chips">${chips}</b></li>`).join('');
        $('#result').showModal();
    }

    toast(message) {
        const el = $('#toast');
        el.textContent = message;
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
    }
}
