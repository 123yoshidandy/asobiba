/**
 * 画面（タイトル・ゲーム・結果・履歴・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 届いたイベントを順に再生して見せる（各イベントには、その時点で見る人に見せてよい状態が付いている）
 * 画面は上から、ディーラー・ほかの席・自分の席・自分の札とベット・ボタン。全員が同時に進める
 */

import { handName, OUTCOME_TEXT, ANTE_STEPS, PAIR_PLUS_STEPS, MIN_ANTE, START_CHIPS, ROUND_COUNTS, betRange, pairPlusMax } from './game.js';
import { LEVELS, normalizeLevel, suggestFromView } from './cpu-player.js';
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

const GAME = 'three-card-poker';
const SETTINGS_KEY = 'three-card-poker.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3', 'CPU4'];
const COUNTS = { 1: '1人', 2: '2人', 3: '3人', 4: '4人', 5: '5人' };
const ROUNDS = Object.fromEntries(ROUND_COUNTS.map(n => [n, `${n}回`]));
// 再生の間（ミリ秒）
const STEP_MS = { round: 350, bet: 220, deal: 420, play: 300, fold: 260, reveal: 1000, settle: 1300, timeup: 500 };
const ACTION_LABELS = { play: 'プレイ', fold: 'フォールド', next: '次のラウンド', bet: 'ベット' };

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : '±0');

// 勝ち負けの内訳 [{ label, value }]。value の合計は hand.net と同じ
export function breakdownOf(hand) {
    const parts = [{ label: hand.decision === 'fold' ? 'アンティ' : 'アンティ・プレイ', value: hand.mainNet }];
    if (hand.bonus > 0) parts.push({ label: 'ボーナス', value: hand.bonus });
    if (hand.pairPlus > 0) parts.push({ label: 'ペアプラス', value: hand.pairPlusNet });
    return parts;
}

// 対戦が終わった理由（回数の終わりか、チップ切れ）
export function endReason({ round, rules }) {
    return round >= rules.rounds ? `${rules.rounds}回戦が終了` : `チップが足りなくなったので、${round}回戦で終了`;
}

function loadSettings(key = SETTINGS_KEY) {
    const fallback = { count: 3, level: 'normal', rounds: 20 };
    try {
        const saved = loadJson(key, {});
        return {
            count: Object.hasOwn(COUNTS, saved.count) ? Number(saved.count) : fallback.count,
            level: normalizeLevel(saved.level),
            rounds: ROUND_COUNTS.includes(saved.rounds) ? saved.rounds : fallback.rounds
        };
    } catch {
        return fallback;
    }
}

function saveSettings(settings) {
    saveJson(SETTINGS_KEY, settings);
}

const options = (map) => Object.entries(map).map(([value, label]) => ({ value, label }));

// 札の位置の一覧（新しく置かれた札・開かれた札を見つけるため）
function positionsOf(state) {
    const list = state.dealer.cards.map((card, i) => ({ pos: `d-${i}`, card }));
    state.players.forEach(p => { if (p.hand) p.hand.cards.forEach((card, i) => list.push({ pos: `p${p.id}-${i}`, card })); });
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
        this.betDraft = { ante: 50, pairPlus: 0 };  // ベットの入力中の額
        this.lastBet = null;    // 前のラウンドのベット（最初の額に使う）
        this.hint = null;
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'スリーカードポーカー',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 0,      // CPU の手は、届いた出来事を画面が順に再生して見せる（ここでは待たせない）
            minPlayers: 2,
            maxPlayers: 5,
            settings: [
                { key: 'level', label: 'CPU の強さ', options: options(LEVELS) },
                { key: 'rounds', label: '回数', options: options(ROUNDS) }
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
        this.couldAct = false;
        this.lastBet = null;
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
        const { count, level, rounds } = this.settings;
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, ...CPU_NAMES.slice(0, count - 1).map(name => ({ name, isCPU: true }))];
        this.startGame({ players, options: { rounds }, level });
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
        choose('#rounds', 'rounds', Number);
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
        // 結果の窓は、閉じても（盤を見る・戻る操作）、操作の欄から開き直せる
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
            const chip = event.target.closest('button[data-chip]');
            if (chip && !chip.disabled) this.addChip(chip.dataset.kind, Number(chip.dataset.chip));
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
        segment('#rounds', ROUNDS, this.settings.rounds);
        // 自分だけの卓には CPU がいない
        $('#row-level').hidden = this.settings.count === 1;
    }

    renderTitleArt() {
        $('#title-art').innerHTML = `${cardHtml('QS', { cls: 'fan fan-0' })}${cardHtml('QH', { cls: 'fan fan-1' })}${cardHtml('QD', { cls: 'fan fan-2' })}${chipHtml(50, 'art-chip a1')}${chipHtml(100, 'art-chip a2')}`;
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

    // ベットの入力を、今の手持ちで出せる範囲に収める
    clampDraft() {
        const me = this.view?.you === null ? null : this.view?.players[this.view.you];
        const range = me ? (this.view.legal.bet ?? betRange(me.chips)) : null;
        if (!range) return;
        const ante = Math.max(range.min, Math.min(range.max, this.betDraft.ante));
        const pairMax = Math.floor(pairPlusMax(me.chips, ante) / MIN_ANTE) * MIN_ANTE;
        this.betDraft = { ante, pairPlus: Math.max(0, Math.min(pairMax, this.betDraft.pairPlus)) };
    }

    resetBetDraft() {
        this.betDraft = { ante: this.lastBet?.ante || 50, pairPlus: this.lastBet?.pairPlus || 0 };
        this.clampDraft();
    }

    addChip(kind, step) {
        if (!this.canAct() || !this.view.legal.bet) return;
        if (kind === 'ante') this.betDraft.ante += step;
        else this.betDraft.pairPlus += step;
        this.clampDraft();
        music.play('select');
        this.renderHand();
        this.renderActions();
    }

    act(type) {
        const { legal } = this.view;
        if (type === 'bet') {
            if (!legal.bet) return;
            this.clampDraft();
            this.lastBet = { ...this.betDraft };
            return this.controller?.send({ type: 'bet', ante: this.betDraft.ante, pairPlus: this.betDraft.pairPlus });
        }
        if (type === 'clear') {
            this.betDraft = { ante: legal.bet?.min ?? MIN_ANTE, pairPlus: 0 };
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
        this.recordLocalResult(this.view); // 勝敗は、結果の窓を待たずに記録する（窓が出る前に戻っても残る）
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
        const before = this.display;
        this.playSound(event);
        switch (event.type) {
        case 'round':
            this.display = this.withState(event);
            this.resetBetDraft();
            this.render();
            return STEP_MS.round;
        case 'bet': {
            const text = event.pairPlus > 0 ? `${event.ante}＋PP ${event.pairPlus}` : `${event.ante}`;
            this.display = this.withState(event, { says: { seat: event.seat, text } });
            this.render();
            return STEP_MS.bet;
        }
        case 'deal': {
            this.display = this.withState(event);
            this.render();
            const count = this.flyNew(before, this.display);
            return STEP_MS.deal + count * 110;
        }
        case 'play':
            this.display = this.withState(event, { says: { seat: event.seat, text: 'プレイ' } });
            this.render();
            return STEP_MS.play;
        case 'fold':
            this.display = this.withState(event, { says: { seat: event.seat, text: 'フォールド' } });
            this.render();
            return STEP_MS.fold;
        case 'reveal':
            this.display = this.withState(event);
            this.render();
            this.flipRevealed(before, this.display);
            this.toast(`ディーラー：${handName(event.state.dealer.cards)}（${event.qualifies ? '資格あり' : '資格なし'}）`);
            return STEP_MS.reveal;
        case 'settle':
            this.display = this.withState(event);
            this.render();
            if (you !== null && event.state.players[you].hand) this.toast(this.settleText(event.state.players[you].hand));
            return STEP_MS.settle;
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

    // 新しく置かれた札を、山から飛ばす。飛ばした枚数を返す
    flyNew(before, after) {
        if (!before || reducedMotion()) return 0;
        const known = new Set(positionsOf(before).map(item => item.pos));
        const fresh = positionsOf(after).filter(item => !known.has(item.pos));
        const from = rectOf($('#shoe'));
        fresh.forEach((item, i) => {
            const target = $(`[data-pos="${item.pos}"]`);
            fly(backHtml(), from, rectOf(target), { delay: i * 110, hide: target, size: rectOf(target) });
        });
        return fresh.length;
    }

    // 勝負で開かれた札を、めくって見せる
    flipRevealed(before, after) {
        if (!before || reducedMotion()) return;
        const hidden = new Set(positionsOf(before).filter(item => !item.card).map(item => item.pos));
        positionsOf(after).filter(item => item.card && hidden.has(item.pos)).forEach(item => {
            $(`[data-pos="${item.pos}"]`)?.classList.add('flip');
        });
    }

    settleText(hand) {
        const parts = [OUTCOME_TEXT[hand.outcome]];
        if (hand.bonus > 0) parts.push(`ボーナス ${signed(hand.bonus)}`);
        if (hand.pairPlus > 0) parts.push(`ペアプラス ${signed(hand.pairPlusNet)}`);
        return `${parts.join('・')}（${signed(hand.net)}）`;
    }

    // 出来事の音。自分のことは大きく、ほかの席は控えめ
    playSound(event) {
        const you = this.view.you;
        const mine = event.seat === you;
        switch (event.type) {
        case 'bet': return mine ? music.play('place') : undefined;
        case 'deal': return music.play('draw');
        case 'play': return mine ? music.play('place') : undefined;
        case 'fold': return mine ? music.play('cancel') : undefined;
        case 'reveal': return music.play('notify');
        case 'settle': {
            const hand = you === null ? null : event.state.players[you].hand;
            if (!hand) return undefined;
            return music.play(hand.net > 0 ? 'gain' : hand.net < 0 ? 'pay' : 'cancel');
        }
        case 'end': {
            const me = you === null ? null : event.state.players[you];
            if (!me) return music.play('notify');
            return music.play(this.outcomeOf(event.state) === 'win' ? 'win' : 'lose');
        }
        default: return undefined;
        }
    }

    // 終わった状態での、自分の勝ち・負け・引き分け
    outcomeOf(view) {
        const you = view.you ?? this.view.you;
        if (you === null) return null;
        const count = view.players.length;
        const chips = view.players[you].chips;
        if (count === 1) return chips > START_CHIPS ? 'win' : chips === START_CHIPS ? 'draw' : 'loss';
        const top = Math.max(...view.players.map(p => p.chips));
        const leaders = view.players.filter(p => p.chips === top).map(p => p.id);
        return outcomeFromWinners(leaders, you, count);
    }

    // ---- ヒント ----

    showHint() {
        if (!this.canAct()) return;
        const command = suggestFromView(this.view);
        if (!command) return;
        music.play('select');
        this.hint = { at: this.view.moves, command };
        if (command.type === 'bet') this.betDraft = { ante: command.ante, pairPlus: command.pairPlus };
        this.clampDraft();
        this.toast(command.type === 'bet'
            ? `アンティの目安は手持ちの5%ほど（${command.ante}）。額で有利不利は変わりません。ペアプラスは見送り`
            : `基本戦略ではこの手：${ACTION_LABELS[command.type]}`);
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
        const acting = can && (this.view.legal.bet || this.view.legal.play || this.view.legal.next);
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

    // 役の名前（開いている札だけ）
    rankPill(cards, short = false) {
        return cards.length === 3 && cards.every(Boolean) ? `<b class="h-total">${handName(cards, { short })}</b>` : '';
    }

    outcomeHtml(hand) {
        if (!hand?.outcome) return '';
        return `<span class="outcome ${hand.outcome}" title="${escapeHtml(this.settleText(hand))}">${OUTCOME_TEXT[hand.outcome]} ${signed(hand.net)}</span>`;
    }

    renderDealer() {
        const d = this.display;
        const cards = d.dealer.cards;
        const qualify = d.showdown ? `<span class="tag ${d.dealer.qualifies ? '' : 'no'}">${d.dealer.qualifies ? '資格あり' : '資格なし'}</span>` : '';
        $('#dealer').innerHTML = `<div class="d-head"><span class="d-name">ディーラー</span>${d.showdown ? this.rankPill(cards) : ''}${qualify}
            <span id="shoe" class="shoe" role="img" aria-label="山札" title="山札">${backHtml('tiny')}</span></div>
            <div class="d-cards">${cards.length ? this.cardsHtml(cards, 'd') : '<span class="d-empty">札はまだ配られていません</span>'}${this.saysHtml('dealer')}</div>
            <div class="d-rule">Q ハイ以上で資格あり</div>`;
    }

    // ほかの席の中身
    seatBody(p) {
        const d = this.display;
        if (p.status === 'broke') return '<span class="s-note">チップが足りません</span>';
        if (!p.hand) return d.phase === 'bet' ? `<span class="s-note">ベットを考え中<span class="thinking" aria-hidden="true"><i></i><i></i><i></i></span></span>` : '';
        const hand = p.hand;
        if (hand.cards.length === 0) return `<span class="s-note">アンティ <b>${hand.ante}</b>${hand.pairPlus > 0 ? `・PP <b>${hand.pairPlus}</b>` : ''}</span>`;
        const state = d.showdown ? '' : hand.decision === 'play' ? '<span class="tag play">プレイ</span>'
            : hand.decision === 'fold' ? '<span class="tag fold">フォールド</span>'
                : `<span class="s-note">考え中<span class="thinking" aria-hidden="true"><i></i><i></i><i></i></span></span>`;
        return `<div class="mini-cards">${this.cardsHtml(hand.cards, `p${p.id}`)}</div>
            <div class="h-info">${d.showdown ? this.rankPill(hand.cards, true) : ''}${state}<span class="h-bet" title="アンティ">${chipHtml('', 'tiny')}${hand.ante + hand.play}</span></div>
            ${this.outcomeHtml(hand)}`;
    }

    renderSeats() {
        const d = this.display;
        const you = this.view.you;
        const others = d.players.filter(p => p.id !== you);
        $('#seats').dataset.n = others.length;
        $('#seats').innerHTML = others.map(p => {
            const waiting = d.phase === 'decide' && p.hand && p.hand.decision === null;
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
        const waiting = d.phase === 'decide' && me.hand && me.hand.decision === null;
        $('#me').className = `me ${waiting ? 'active' : ''}`;
        $('#me').innerHTML = `<span class="me-name">${escapeHtml(me.name)}</span>${this.saysHtml(you)}
            <span class="me-info"><span class="s-chips" title="チップ">${chipHtml('', 'tiny')}<b>${me.chips}</b></span></span>`;
    }

    // ベットの入力
    betPanelHtml(me, can) {
        const range = this.view.legal.bet ?? betRange(me.chips);
        const { ante, pairPlus } = this.betDraft;
        const pairMax = Math.floor(pairPlusMax(me.chips, ante) / MIN_ANTE) * MIN_ANTE;
        const chips = (kind, steps, value, max) => steps.map(v => `<button type="button" class="chip-btn" data-kind="${kind}" data-chip="${v}" ${can && value + v <= max ? '' : 'disabled'} aria-label="${kind === 'ante' ? 'アンティ' : 'ペアプラス'}に ${v} を足す">${chipHtml(v)}</button>`).join('');
        return `<div class="bet-panel">
            <div class="bet-row"><div class="bet-head"><span class="bet-label">アンティ</span><small>プレイで同額</small></div><b class="bet-amount">${ante}</b>
                <div class="chip-row">${chips('ante', ANTE_STEPS, ante, range.max)}</div></div>
            <div class="bet-row"><div class="bet-head"><span class="bet-label">ペアプラス</span><small>任意</small></div><b class="bet-amount ${pairPlus ? '' : 'zero'}">${pairPlus}</b>
                <div class="chip-row">${chips('pair', PAIR_PLUS_STEPS, pairPlus, pairMax)}</div></div>
        </div>`;
    }

    // 自分の札（ベットのときは、ベットの入力）
    renderHand() {
        const d = this.display;
        if (!d) return;
        const you = this.view.you;
        const box = $('#hand');
        if (you === null) {
            box.className = 'hand';
            box.innerHTML = '';
            return;
        }
        const me = d.players[you];
        const can = this.canAct();
        if (d.phase === 'bet' && me.status === 'seated' && !me.hand) {
            box.className = 'hand betting';
            box.innerHTML = this.betPanelHtml(me, can);
            return;
        }
        if (me.status === 'broke') {
            box.className = 'hand';
            box.innerHTML = '<div class="hand-note">チップが足りないので、見ています</div>';
            return;
        }
        if (!me.hand) {
            box.className = 'hand';
            box.innerHTML = '';
            return;
        }
        const hand = me.hand;
        const bets = [`<span class="tag">アンティ ${hand.ante}</span>`];
        if (hand.play > 0) bets.push(`<span class="tag">プレイ ${hand.play}</span>`);
        if (hand.pairPlus > 0) bets.push(`<span class="tag">ペアプラス ${hand.pairPlus}</span>`);
        if (hand.decision === 'fold' && !hand.outcome) bets.push('<span class="tag fold">フォールド</span>');
        // 勝ち負けが決まったら、ベットの札の代わりに、内訳を1行で出す
        const info = hand.outcome
            ? `<div class="h-info">${this.rankPill(hand.cards)}${this.outcomeHtml(hand)}</div>
            <div class="breakdown">${breakdownOf(hand).map(p => `${p.label} ${signed(p.value)}`).join('・')}</div>`
            : `<div class="h-info">${this.rankPill(hand.cards)}${bets.join('')}</div>`;
        box.className = 'hand';
        box.innerHTML = `<div class="hand-box ${d.phase === 'decide' && hand.decision === null ? 'current' : ''}">
            <div class="mini-cards">${this.cardsHtml(hand.cards, `p${you}`)}</div>
            ${info}
        </div>`;
    }

    // 終局して結果の窓を閉じたあと（盤を見る）は、操作の欄に「結果」と「もう一度」を出す。出したら true
    renderEndActions() {
        const view = this.view;
        if (!view || view.phase !== 'end') {
            this.lookedAt = null;
            return false;
        }
        if (!this.lookedAt || this.lookedAt !== this.controller) return false;
        const again = view.you === null ? '' : '<button type="button" class="btn primary" data-end="again">もう一度</button>';
        $('#actions').innerHTML = `<span class="end-actions"><button type="button" class="btn secondary" data-end="result">結果</button>${again}</span>`;
        this.markHint();
        return true;
    }

    renderActions() {
        if (this.renderEndActions()) return;
        const view = this.view;
        const d = this.display;
        if (!view || !d) return;
        let html = '';
        const me = view.you === null ? null : view.players[view.you];
        if (this.canAct()) {
            const { legal } = view;
            if (legal.bet) {
                const { ante, pairPlus } = this.betDraft;
                html = `<button class="btn secondary" data-act="clear">クリア</button><button class="btn primary" data-act="bet">ベット<small>${ante}${pairPlus ? `＋${pairPlus}` : ''}</small></button>`;
            } else if (legal.play) {
                const ante = me.hand.ante;
                html = `<button class="btn secondary" data-act="fold">フォールド</button><button class="btn primary" data-act="play">プレイ<small>＋${ante}</small></button>`;
            } else if (legal.next) {
                html = `<button class="btn primary" data-act="next">次のラウンド</button>`;
            } else if (me?.status === 'broke') {
                html = '<span class="act-label muted">チップが足りないので、見ています</span>';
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
    // id はシードから作る（同じ対戦を2回数えない）。1席だけなら、初めより多ければ勝ち。2席以上なら、チップがいちばん多い席が勝ち
    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || !view || view.phase !== 'end') return;
        const id = `${GAME}-${controller.game.options.seed}`;
        if (this.recordedId === id) return;
        this.recordedId = id;
        recordResult({ game: GAME, id, outcome: this.outcomeOf(view) });
    }

    showResult() {
        if (this.lookedAt && this.lookedAt === this.controller) return; // 盤を見ている間は、出し直さない
        const view = this.view;
        if (view.phase !== 'end') return;
        this.recordLocalResult(view);
        if ($('#result').open) return;
        const you = view.you;
        const outcome = this.outcomeOf(view);
        $('#result-title').textContent = !outcome ? '結果' : outcome === 'win' ? 'あなたの勝ち' : outcome === 'draw' ? '引き分け' : 'あなたの負け';
        $('#result-note').textContent = endReason(view);
        $('#result-list').innerHTML = view.ranking.map(({ seat, rank, chips }) => `<li class="${view.winners.includes(seat) ? 'winner' : ''} ${seat === you ? 'mine' : ''}">
            <b class="r-rank">${rank}位</b>
            <span class="r-name">${escapeHtml(view.players[seat].name)}</span>
            <span class="r-how">${chips}<small class="${chips >= START_CHIPS ? 'plus' : 'minus'}">${signed(chips - START_CHIPS)}</small></span></li>`).join('');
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
