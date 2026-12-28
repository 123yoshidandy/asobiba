/**
 * 画面（タイトル・ゲーム・結果・履歴・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 届いたイベントを順に再生して見せる（各イベントには、その時点の全員に見せてよい状態が付いている）
 * 画面は上から、ディーラー・ほかの席・自分の席（札とベット）・ボタン。全員が同時に進める
 */

import { handValue, cardValue, isNatural, handNet, OUTCOME_TEXT, BET_STEPS, MIN_BET, MAX_BET, START_CHIPS, DECK_COUNTS, ROUND_COUNTS, betRange, betRange2 } from './game.js';
import { LEVELS, normalizeLevel, suggestFromView } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { renderHelpPictures } from './help-pictures.js';
import { symbolsSvg, cardHtml, backHtml, chipHtml } from './art.js';
import { fly, rectOf, reducedMotion } from './animator.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'blackjack';
const SETTINGS_KEY = 'blackjack.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3', 'CPU4'];
const COUNTS = { 1: '1人', 2: '2人', 3: '3人', 4: '4人', 5: '5人' };
const DECKS = Object.fromEntries(DECK_COUNTS.map(n => [n, `${n}`]));
const ROUNDS = Object.fromEntries(ROUND_COUNTS.map(n => [n, `${n}回`]));
const SOFT17 = { stand: 'スタンド', hit: 'ヒット' };
const EXPOSED = { off: '1枚伏せる', on: '2枚見せる' };
const DEALERS = { 1: '1人', 2: '2人' };
const SPANISH = { off: 'ふつう', on: 'スパニッシュ21' };
// ほかの席の狭い欄に出す、短い勝敗
const SHORT_OUTCOME = { blackjack: 'BJ', win: '勝ち', push: '引分', lose: '負け', bust: 'バスト' };
// 再生の間（ミリ秒）
const STEP_MS = { shuffle: 600, round: 350, bet: 220, deal: 380, hit: 460, dealerHit: 700, split: 600, stand: 240, bust: 420, reveal: 800, settle: 1300, timeup: 500, final: 2800 };
const ACTION_LABELS = { hit: 'ヒット', stand: 'スタンド', double: 'ダブル', split: 'スプリット', next: '次のラウンド', bet: 'ベット' };

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : '±0');

function loadSettings(key = SETTINGS_KEY) {
    const fallback = { count: 3, level: 'normal', decks: 6, rounds: 20, soft17: 'stand', exposed: 'off', dealers: 1, spanish: 'off' };
    try {
        const saved = loadJson(key, {});
        return {
            count: Object.hasOwn(COUNTS, saved.count) ? Number(saved.count) : fallback.count,
            level: normalizeLevel(saved.level),
            decks: DECK_COUNTS.includes(saved.decks) ? saved.decks : fallback.decks,
            rounds: ROUND_COUNTS.includes(saved.rounds) ? saved.rounds : fallback.rounds,
            soft17: saved.soft17 === 'hit' ? 'hit' : 'stand',
            exposed: saved.exposed === 'on' && saved.spanish !== 'on' ? 'on' : 'off',
            dealers: saved.dealers === 2 ? 2 : 1,
            spanish: saved.spanish === 'on' ? 'on' : 'off'
        };
    } catch {
        return fallback;
    }
}

function saveSettings(settings) {
    saveJson(SETTINGS_KEY, settings);
}

const options = (map) => Object.entries(map).map(([value, label]) => ({ value, label }));

// 手の合計の表示（ソフトなら 7/17）
function totalLabel(cards) {
    const shown = cards.filter(Boolean);
    if (shown.length === 0) return '';
    const { total, soft } = handValue(shown);
    return total > 21 ? `${total}` : soft && total < 21 ? `${total - 10}/${total}` : `${total}`;
}

// 札の位置の一覧（新しく置かれた札を見つけるため）
function positionsOf(state) {
    const list = state.dealer.cards.map((card, i) => ({ pos: `d-${i}`, card }));
    state.dealer2?.cards.forEach((card, i) => list.push({ pos: `e-${i}`, card }));
    state.players.forEach(p => p.hands.forEach((hand, h) => hand.cards.forEach((card, i) => list.push({ pos: `p${p.id}-${h}-${i}`, card }))));
    return list;
}

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.display = null;    // 画面に描いている状態（再生の途中ではビューより遅れている）
        this.queue = [];        // まだ再生していないイベント
        this.timer = null;
        this.lastSeq = 0;
        this.betDraft = 50;     // ベットの入力中の額
        this.lastBet = 0;
        this.betDraft2 = 50;    // 親が2人のときの、親2への額
        this.lastBet2 = 0;
        this.betTarget = 0;     // チップを足す親（0：親1、1：親2）
        this.hint = null;
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'ブラックジャック',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 0,      // CPU の手は、届いた出来事を画面が順に再生して見せる（ここでは待たせない）
            minPlayers: 2,
            maxPlayers: 5,
            settings: [
                { key: 'level', label: 'CPU の強さ', options: options(LEVELS) },
                { key: 'decks', label: 'デッキ数', options: options(DECKS) },
                { key: 'rounds', label: '回数', options: options(ROUNDS) },
                { key: 'soft17', label: 'ソフト17', options: options(SOFT17) },
                { key: 'exposed', label: '親の札', options: options(EXPOSED) },
                { key: 'dealers', label: '親の人数', options: options(DEALERS) },
                { key: 'spanish', label: '遊び方', options: options(SPANISH) }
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
        this.queue = [];
        this.lastSettle = null;
        this.couldAct = false;
        this.lastBet = 0;
        this.lastBet2 = 0;
        this.betTarget = 0;
        this.view = this.controller.getView();
        this.lastSeq = this.view.events.at(-1)?.seq ?? 0; // 始めた時点までの出来事は再生しない
        this.display = this.fromView(this.view);
        this.resetBetDraft();
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.render();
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
        const { count, level, decks, rounds, soft17, exposed, dealers, spanish } = this.settings;
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, ...CPU_NAMES.slice(0, count - 1).map(name => ({ name, isCPU: true }))];
        this.startGame({ players, options: { decks, rounds, soft17, ...(exposed === 'on' && { exposed: true }), ...(dealers === 2 && { dealers: 2 }), ...(spanish === 'on' && { spanish: true }) }, level });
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
            // スパニッシュ21 と、親の札を2枚見せるは、あとから選んだ方を残す
            if (key === 'spanish' && this.settings.spanish === 'on') this.settings.exposed = 'off';
            if (key === 'exposed' && this.settings.exposed === 'on') this.settings.spanish = 'off';
            saveSettings(this.settings);
            this.renderSetup();
        });
        choose('#count', 'count', Number);
        choose('#level', 'level', normalizeLevel);
        choose('#decks', 'decks', Number);
        choose('#rounds', 'rounds', Number);
        choose('#soft17', 'soft17', value => (value === 'hit' ? 'hit' : 'stand'));
        choose('#exposed', 'exposed', value => (value === 'on' ? 'on' : 'off'));
        choose('#dealers', 'dealers', Number);
        choose('#spanish', 'spanish', value => (value === 'on' ? 'on' : 'off'));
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
            const target = event.target.closest('button[data-target]');
            if (target) {
                this.betTarget = Number(target.dataset.target);
                this.renderHand();
                return;
            }
            const chip = event.target.closest('button[data-chip]');
            if (chip && !chip.disabled) this.addBet(Number(chip.dataset.chip));
        });
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (!button || button.disabled || !this.canAct()) return;
            this.act(button.dataset.act);
        });

        // 長押しでメニューが出ないようにする
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    renderSetup() {
        const segment = (id, optionsMap, current) => {
            $(id).innerHTML = Object.entries(optionsMap).map(([value, label]) =>
                `<button data-value="${value}" ${id === '#level' ? `data-level="${value}"` : ''} role="radio" aria-checked="${value === String(current)}" class="${value === String(current) ? 'on' : ''}">${label}</button>`).join('');
        };
        segment('#count', COUNTS, this.settings.count);
        segment('#level', LEVELS, this.settings.level);
        segment('#decks', DECKS, this.settings.decks);
        segment('#rounds', ROUNDS, this.settings.rounds);
        segment('#soft17', SOFT17, this.settings.soft17);
        segment('#exposed', EXPOSED, this.settings.exposed);
        segment('#dealers', DEALERS, this.settings.dealers);
        segment('#spanish', SPANISH, this.settings.spanish);
        // 自分だけの卓には CPU がいない
        $('#row-level').hidden = this.settings.count === 1;
    }

    renderTitleArt() {
        $('#title-art').innerHTML = `${cardHtml('AS', { cls: 'fan fan-0' })}${cardHtml('KH', { cls: 'fan fan-1' })}${chipHtml(100, 'art-chip a1')}${chipHtml(500, 'art-chip a2')}`;
    }

    // ---- 操作 ----

    idle() {
        return this.queue.length === 0 && this.timer === null && !this.stepping;
    }

    // 自分が操作できるか（再生が終わっていて、ゲームが終わっていない）
    canAct() {
        const view = this.view;
        return !!view && this.idle() && view.phase !== 'end' && view.you !== null;
    }

    resetBetDraft() {
        const me = this.view?.you === null ? null : this.view?.players[this.view.you];
        if (!me) return;
        if (this.view.rules.dealers === 2) {
            const { min, max, min2 } = betRange2(me.chips);
            this.betDraft = Math.max(min, Math.min(max, this.lastBet || 50));
            this.betDraft2 = Math.max(min2, Math.min(MAX_BET, me.chips - this.betDraft, this.lastBet2 || 50));
            return;
        }
        const range = betRange(me.chips);
        this.betDraft = Math.max(range.min, Math.min(range.max, this.lastBet || 50));
    }

    // いま入力している賭け（範囲に収める）。親が1人のときは amount2 がない
    betValues(range) {
        const amount = Math.max(range.min, Math.min(range.max, this.betDraft));
        if (!range.two) return { amount };
        const chips = this.view.players[this.view.you].chips;
        return { amount, amount2: Math.max(range.min2, Math.min(MAX_BET, chips - amount, this.betDraft2)) };
    }

    // いま足せる上限（親が2人のときは、もう片方の賭けを引いた手持ちまで）
    betCap(range, target) {
        if (!range.two) return range.max;
        const { amount, amount2 } = this.betValues(range);
        const chips = this.view.players[this.view.you].chips;
        return Math.min(MAX_BET, chips - (target === 0 ? amount2 : amount));
    }

    addBet(step) {
        if (!this.canAct() || !this.view.legal.bet) return;
        const range = this.view.legal.bet;
        const key = range.two && this.betTarget === 1 ? 'betDraft2' : 'betDraft';
        this[key] = Math.min(this.betCap(range, this.betTarget), (this[key] || 0) + step);
        music.play('select');
        this.renderHand();
        this.renderActions();
    }

    act(type) {
        const { legal } = this.view;
        if (type === 'bet') {
            if (!legal.bet) return;
            const values = this.betValues(legal.bet);
            this.lastBet = values.amount;
            if (legal.bet.two) this.lastBet2 = values.amount2;
            return this.controller?.send({ type: 'bet', ...values });
        }
        if (type === 'clear') {
            this.betDraft = legal.bet?.min ?? MIN_BET;
            this.betDraft2 = legal.bet?.min2 ?? MIN_BET;
            music.play('cancel');
            this.renderHand();
            return this.renderActions();
        }
        if (!legal[type]) {
            music.play('error');
            return;
        }
        this.controller?.send({ type });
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
        // たまった出来事（CPU がまとめて進めたとき）は、速く流す
        const wait = this.queue.length > 8 ? delay * 0.4 : delay;
        if (wait === 0) return this.pump();
        Motion.read(delay);
        this.timer = setTimeout(() => this.pump(), wait);
    }

    fromView(view) {
        return { ...structuredClone(view), says: null };
    }

    // イベントの状態に、席の吹き出し（says）を足す
    withState(event, change = {}) {
        return { ...structuredClone(event.state), you: this.view.you, says: null, ...change };
    }

    // イベントを display に当てて描く。次までの間（ミリ秒）を返す。null なら止める
    step(event) {
        const you = this.view.you;
        const name = (seat) => (seat === you ? 'あなた' : this.view.players[seat].name);
        const before = this.display;
        this.playSound(event);
        switch (event.type) {
        case 'shuffle':
            this.display = this.withState(event);
            this.render();
            if (this.view.round > 0 && before && before.round > 0) this.toast('シューをシャッフルしました');
            return STEP_MS.shuffle;
        case 'round':
            this.display = this.withState(event);
            this.resetBetDraft();
            this.render();
            return STEP_MS.round;
        case 'bet':
            this.display = this.withState(event, { says: { seat: event.seat, text: `${event.amount}` } });
            this.render();
            return STEP_MS.bet;
        case 'deal': {
            this.display = this.withState(event);
            this.render();
            const count = this.flyNew(before, this.display);
            return STEP_MS.deal + count * 150;
        }
        case 'hit':
        case 'double':
        case 'dealerHit':
        case 'split': {
            const text = { hit: 'ヒット', double: 'ダブル', split: 'スプリット' }[event.type];
            this.display = this.withState(event, text ? { says: { seat: event.seat, text } } : {});
            this.render();
            const count = this.flyNew(before, this.display);
            return STEP_MS[event.type] + Math.max(0, count - 1) * 120;
        }
        case 'stand':
            this.display = this.withState(event, { says: { seat: event.seat, text: 'スタンド' } });
            this.render();
            return STEP_MS.stand;
        case 'bust':
            this.display = this.withState(event, { says: { seat: event.seat, text: 'バスト' } });
            this.render();
            return STEP_MS.bust;
        case 'reveal':
            this.display = this.withState(event);
            this.render();
            if (event.blackjack) this.toast(`${event.dealer === undefined ? 'ディーラー' : `親${event.dealer + 1}`}はブラックジャックです`);
            return STEP_MS.reveal;
        case 'settle':
            this.display = this.withState(event);
            this.render();
            if (you !== null) this.toast(this.settleText(event.state.players[you]));
            // 最後の回は「次のラウンド」がないので、清算を読めるだけ待ってから結果を出す
            if (this.queue[0]?.type !== 'end') return STEP_MS.settle;
            this.lastSettle = event;
            return STEP_MS.final;
        case 'timeup':
            this.display = this.withState(event);
            this.render();
            this.toast('時間切れです');
            return STEP_MS.timeup;
        case 'end':
            this.display = this.withState(event);
            this.render();
            this.showResult();
            return null;
        default:
            return 0;
        }
    }

    // 新しく置かれた札を、シューから飛ばす。飛ばした枚数を返す
    flyNew(before, after) {
        if (!before || reducedMotion()) return 0;
        const known = new Set(positionsOf(before).map(item => item.pos));
        const fresh = positionsOf(after).filter(item => !known.has(item.pos));
        const from = rectOf($('#shoe'));
        fresh.forEach((item, i) => {
            const target = $(`[data-pos="${item.pos}"]`);
            fly(backHtml(), from, rectOf(target), { delay: i * 150, hide: target, size: rectOf(target) });
        });
        return fresh.length;
    }

    settleText(me) {
        const total = me.hands.reduce((sum, h) => sum + handNet(h), 0);
        const names = me.hands.map(h => (h.outcome2 === undefined
            ? (h.bonus ?? OUTCOME_TEXT[h.outcome])
            : [h.outcome, h.outcome2].map((o, i) => (o ? `親${i + 1}${OUTCOME_TEXT[o]}` : '')).filter(Boolean).join(' '))).join('・');
        return `${names}（${signed(total)}）`;
    }

    // 出来事の音。自分のことは大きく、ほかの席は控えめ
    playSound(event) {
        const you = this.view.you;
        const mine = event.seat === you;
        switch (event.type) {
        case 'shuffle': return music.play('shuffle');
        case 'bet': return mine ? music.play('place') : undefined;
        case 'deal': return music.play('draw');
        case 'hit': case 'double': case 'dealerHit': case 'split': return music.play('draw');
        case 'stand': return mine ? music.play('select') : undefined;
        case 'bust': return mine ? music.play('error') : undefined;
        case 'reveal': return music.play('notify');
        case 'settle': {
            const me = you === null ? null : event.state.players[you];
            if (!me || me.hands.length === 0) return undefined;
            const net = me.hands.reduce((sum, h) => sum + handNet(h), 0);
            return music.play(net > 0 ? 'gain' : net < 0 ? 'pay' : 'cancel');
        }
        case 'end': {
            const me = event.state.players[you];
            if (!me) return music.play('notify');
            return music.play(me.chips > START_CHIPS ? 'win' : 'lose');
        }
        default: return undefined;
        }
    }

    // ---- ヒント ----

    showHint() {
        if (!this.canAct()) return;
        const command = suggestFromView(this.view);
        if (!command) return;
        music.play('select');
        this.hint = { at: this.view.moves, command };
        if (command.type === 'bet') this.betDraft = command.amount;
        if (command.type === 'bet' && command.amount2 !== undefined) this.betDraft2 = command.amount2;
        this.toast(command.type === 'bet' ? `基本戦略では、ベットは手持ちの5%ほど（${command.amount2 === undefined ? command.amount : `親1に ${command.amount}・親2に ${command.amount2}`}）` : `基本戦略ではこの手：${ACTION_LABELS[command.type]}`);
        this.renderHand();
        this.renderActions();
    }

    // おすすめのボタンに .recommended を付ける。盤面が進んだら消す
    markHint() {
        const can = this.canAct() && suggestFromView(this.view) !== null;
        $('#hint').disabled = !can;
        document.querySelectorAll('.recommended').forEach(el => el.classList.remove('recommended'));
        const hint = this.hint;
        if (!hint || hint.at !== this.view?.moves || !can) {
            this.hint = null;
            return;
        }
        $(`#actions [data-act="${hint.command.type}"]`)?.classList.add('recommended');
    }

    // 再生が終わったあと
    afterIdle() {
        const can = this.canAct();
        const acting = can && (this.view.legal.bet || this.view.legal.hit || this.view.legal.next);
        this.renderHand();
        this.renderActions();
        // 自分が操作できるようになったら知らせる
        if (acting && !this.couldAct) music.play('turn', { delay: 0.15 });
        this.couldAct = !!acting;
        if (this.view.phase === 'end' && !$('#result').open) this.showResult();
    }

    // ---- 描く ----

    render() {
        if (!this.display) return;
        this.renderTop();
        this.renderDealer();
        this.renderSeats();
        this.renderMe();
        this.renderHand();
        this.renderActions();
    }

    renderTop() {
        const d = this.display;
        $('#turn-info').textContent = d.phase === 'end' ? '結果' : `${d.round} / ${d.rules.rounds} 回戦`;
    }

    saysHtml(seat) {
        const says = this.display.says;
        return says && says.seat === seat ? `<span class="says">${escapeHtml(says.text)}</span>` : '';
    }

    cardsHtml(cards, prefix) {
        return cards.map((card, i) => (card
            ? cardHtml(card, { attrs: `data-pos="${prefix}-${i}"` })
            : backHtml('', `data-pos="${prefix}-${i}"`))).join('');
    }

    // mine：自分の席は1行ずつ長い書き方、ほかの席は短い書き方。short は親が2人のときの呼び方
    outcomeHtml(hand, mine = true) {
        const tag = (outcome, net, who) => (outcome ? `<span class="outcome ${outcome}">${who}${mine ? (outcome === 'win' && hand.bonus) || OUTCOME_TEXT[outcome] : SHORT_OUTCOME[outcome]} ${signed(net)}</span>` : '');
        if (hand.outcome2 === undefined) return hand.outcome ? `<span class="outcome ${hand.outcome}">${(mine && hand.bonus) || OUTCOME_TEXT[hand.outcome]} ${signed(hand.net)}</span>` : '';
        const both = tag(hand.outcome, hand.net, '親1 ') + tag(hand.outcome2, hand.net2, '親2 ');
        return both ? `<span class="outcomes">${both}</span>` : '';
    }

    dealerTotalHtml(dealer) {
        if (dealer.hidden || dealer.cards.length === 0) return '';
        const { total } = handValue(dealer.cards.filter(Boolean));
        const bj = dealer.cards.length === 2 && total === 21;
        return `<b class="h-total ${total > 21 ? 'bust' : ''}">${bj ? 'ブラックジャック' : totalLabel(dealer.cards)}${total > 21 ? '・バスト' : ''}</b>`;
    }

    renderDealer() {
        const d = this.display;
        const two = d.rules.dealers === 2;
        $('#screen-game').classList.toggle('two-dealers', two);
        const shoe = `<span id="shoe" class="shoe" role="img" aria-label="シューの残り ${d.shoeLeft}枚" title="シューの残り">${backHtml('tiny')}<b>${d.shoeLeft}</b></span>`;
        const cardsBox = (dealer, prefix) => (dealer.cards.length ? this.cardsHtml(dealer.cards, prefix) : '<span class="d-empty">札はまだ配られていません</span>');
        if (two) {
            const box = (dealer, i) => `<div class="d-box" role="group" aria-label="親${i + 1}"><div class="d-head"><span class="d-name">親${i + 1}</span>${this.dealerTotalHtml(dealer)}</div>
                <div class="d-cards">${cardsBox(dealer, i === 0 ? 'd' : 'e')}</div></div>`;
            $('#dealer').innerHTML = `<div class="d-head"><span class="d-name">ディーラー2人</span>${shoe}</div>
                <div class="d-two">${box(d.dealer, 0)}${box(d.dealer2, 1)}${this.saysHtml('dealer')}</div>`;
            return;
        }
        $('#dealer').innerHTML = `<div class="d-head"><span class="d-name">ディーラー</span>${this.dealerTotalHtml(d.dealer)}
            ${shoe}</div>
            <div class="d-cards">${cardsBox(d.dealer, 'd')}${this.saysHtml('dealer')}</div>`;
    }

    // 手の賭け（親が2人のときは、親1・親2の順）
    betHtml(hand) {
        return hand.bet2 === undefined ? `${hand.bet}` : `${hand.bet}・${hand.bet2}`;
    }

    handHtml(p, hand, index, current, mine = false) {
        const total = totalLabel(hand.cards);
        const busted = hand.cards.length > 0 && handValue(hand.cards).total > 21;
        return `<div class="hand-box ${current ? 'current' : ''} ${hand.done ? 'done' : ''}">
            <div class="mini-cards">${this.cardsHtml(hand.cards, `p${p.id}-${index}`)}</div>
            <div class="h-info"><b class="h-total ${busted ? 'bust' : ''}">${total}</b><span class="h-bet" title="${hand.bet2 === undefined ? 'ベット' : 'ベット（親1・親2）'}">${chipHtml('', 'tiny')}${this.betHtml(hand)}</span>${hand.doubled ? '<span class="tag">2倍</span>' : ''}</div>
            ${this.outcomeHtml(hand, mine)}
        </div>`;
    }

    seatBody(p) {
        const d = this.display;
        if (p.status === 'broke') return '<span class="s-note">チップがなくなりました</span>';
        if (p.hands.length === 0) return d.phase === 'bet' ? `<span class="s-note">ベットを考え中<span class="thinking" aria-hidden="true"><i></i><i></i><i></i></span></span>` : '';
        if (d.phase === 'bet') return `<span class="s-note">ベット <b>${this.betHtml(p.hands[0])}</b></span>`;
        const current = d.phase === 'play' ? p.hands.findIndex(h => !h.done) : -1;
        return p.hands.map((hand, i) => this.handHtml(p, hand, i, i === current)).join('');
    }

    renderSeats() {
        const d = this.display;
        const you = this.view.you;
        const others = d.players.filter(p => p.id !== you);
        $('#seats').dataset.n = others.length;
        $('#seats').innerHTML = others.map(p => {
            const waiting = d.phase === 'play' && p.hands.some(h => !h.done);
            return `<div class="seat ${p.status === 'broke' ? 'rested' : ''} ${waiting ? 'active' : ''}" data-seat="${p.id}">
                <div class="s-head"><span class="s-name">${escapeHtml(p.name)}</span><span class="s-chips" title="チップ">${chipHtml('', 'tiny')}${p.chips}</span></div>
                <div class="s-body">${this.seatBody(p)}</div>
                ${this.saysHtml(p.id)}
            </div>`;
        }).join('');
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
        const waiting = d.phase === 'play' && me.hands.some(h => !h.done);
        $('#me').className = `me ${waiting ? 'active' : ''}`;
        $('#me').innerHTML = `<span class="me-name">${escapeHtml(me.name)}</span>${this.saysHtml(you)}
            <span class="me-info"><span class="s-chips" title="チップ">${chipHtml('', 'tiny')}<b>${me.chips}</b></span></span>`;
    }

    // 自分の札（ベットのときは、ベットの入力）
    renderHand() {
        const d = this.display;
        if (!d) return;
        const you = this.view.you;
        const box = $('#hand');
        if (you === null) {
            box.innerHTML = '';
            return;
        }
        const me = d.players[you];
        const can = this.canAct();
        if (d.phase === 'bet' && me.status === 'seated' && me.hands.length === 0) {
            const range = this.view.legal.bet ?? (d.rules.dealers === 2 ? betRange2(me.chips) : betRange(me.chips));
            const { amount, amount2 } = this.betValues(range);
            const draft = range.two && this.betTarget === 1 ? amount2 : amount;
            const cap = this.betCap(range, this.betTarget);
            const heading = range.two
                ? `<div class="bet-amount bet-two" role="group" aria-label="チップを足す親">${[amount, amount2].map((v, i) => `<button type="button" data-target="${i}" aria-pressed="${this.betTarget === i}" class="${this.betTarget === i ? 'on' : ''}">親${i + 1}に <b>${v}</b></button>`).join('')}</div>`
                : `<div class="bet-amount"><span>ベット</span><b>${draft}</b><small>（${range.min}〜${range.max}）</small></div>`;
            box.className = 'hand betting';
            box.innerHTML = `<div class="bet-panel">
                ${heading}
                <div class="chip-row">${BET_STEPS.map(v => `<button type="button" class="chip-btn" data-chip="${v}" ${can && draft + v <= cap ? '' : 'disabled'} aria-label="${v} を足す">${chipHtml(v)}</button>`).join('')}</div>
            </div>`;
            return;
        }
        if (me.status === 'broke') {
            box.className = 'hand';
            box.innerHTML = '<div class="hand-note">チップがなくなりました</div>';
            return;
        }
        if (me.hands.length === 0) {
            box.className = 'hand';
            box.innerHTML = '';
            return;
        }
        const current = d.phase === 'play' ? me.hands.findIndex(h => !h.done) : -1;
        box.className = `hand n${me.hands.length}`;
        box.innerHTML = me.hands.map((hand, i) => this.handHtml(me, hand, i, i === current, true)).join('');
    }

    renderActions() {
        const view = this.view;
        const d = this.display;
        if (!view || !d) return;
        let html = '';
        const me = view.you === null ? null : view.players[view.you];
        if (this.canAct()) {
            const { legal } = view;
            if (legal.bet) {
                const { amount, amount2 } = this.betValues(legal.bet);
                html = `<button class="btn secondary" data-act="clear">最小に戻す</button><button class="btn primary" data-act="bet">ベット<small>${amount2 === undefined ? amount : `${amount}＋${amount2}`}</small></button>`;
            } else if (legal.hit) {
                // ダブル・スプリットの形なのにチップが足りないときは、理由を添える
                const hand = me.hands.find(h => !h.done);
                // ダブル・スプリットで足りるチップ（ブラックジャックだった親の分は要らない）
                const open = (dealer) => !(dealer.cards.every(Boolean) && isNatural({ cards: dealer.cards }));
                const cost = hand && ((open(view.dealer) ? hand.bet : 0) + (view.dealer2 && open(view.dealer2) ? hand.bet2 : 0));
                const short = hand?.cards.length === 2 && me.chips < cost;
                const lacking = {
                    double: short,
                    split: short && me.hands.length === 1 && cardValue(hand.cards[0]) === cardValue(hand.cards[1])
                };
                html = ['hit', 'stand', 'double', 'split'].map(type =>
                    `<button class="btn ${type === 'hit' ? 'primary' : 'secondary'}" data-act="${type}" ${legal[type] ? '' : 'disabled'}>${ACTION_LABELS[type]}${lacking[type] ? '<small>チップ不足</small>' : ''}</button>`).join('');
            } else if (legal.next) {
                html = `<button class="btn primary" data-act="next">次のラウンド</button>`;
            } else if (me?.status === 'broke') {
                html = '<span class="act-label muted">チップがなくなったので、見ています</span>';
            } else if (view.phase === 'bet') {
                html = '<span class="act-label muted">ほかの人のベットを待っています</span>';
            } else if (view.phase === 'play') {
                html = '<span class="act-label muted">ほかの人を待っています</span>';
            } else {
                html = '<span class="act-label muted">ほかの人を待っています</span>';
            }
        } else if (this.idle() && view.phase !== 'end') {
            html = '<span class="act-label muted">ディーラーが進めています</span>';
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
    // id はシードから作る（同じ対戦を2回数えない）。最後のチップが初めより多ければ勝ち、同じなら引き分け
    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || !view || view.phase !== 'end') return;
        const id = `${GAME}-${controller.game.options.seed}`;
        if (this.recordedId === id) return;
        this.recordedId = id;
        const chips = view.players[view.you].chips;
        recordResult({ game: GAME, id, outcome: chips > START_CHIPS ? 'win' : chips === START_CHIPS ? 'draw' : 'loss' });
    }

    showResult() {
        const view = this.view;
        if (view.phase !== 'end') return;
        this.recordLocalResult(view);
        if ($('#result').open) return;
        const you = view.you;
        const mine = view.ranking.find(r => r.seat === you);
        $('#result-title').textContent = !mine ? '結果' : mine.chips > START_CHIPS ? 'あなたの勝ち' : mine.chips === START_CHIPS ? '引き分け' : 'あなたの負け';
        // 最後の回の増減（再開した直後などで分からないときは出さない）
        const lastNet = (p) => (p?.hands.length ? p.hands.reduce((sum, h) => sum + handNet(h), 0) : null);
        const lastHtml = (seat) => {
            const net = lastNet(this.lastSettle?.state?.players?.[seat]);
            return Number.isFinite(net) ? `<span class="r-last">最後 ${signed(net)}</span>` : '';
        };
        $('#result-list').innerHTML = view.ranking.map(({ seat, rank, chips }) => `<li class="${chips > START_CHIPS ? 'winner' : ''} ${seat === you ? 'mine' : ''}">
            <b class="r-rank">${rank}位</b>
            <span class="r-name">${escapeHtml(view.players[seat].name)}</span>
            ${lastHtml(seat)}<span class="r-how">${chips}<small class="${chips >= START_CHIPS ? 'plus' : 'minus'}">${signed(chips - START_CHIPS)}</small></span></li>`).join('');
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
