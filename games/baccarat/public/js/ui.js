/**
 * 画面（タイトル・ゲーム・結果・履歴・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 届いたイベントを順に再生して見せる（各イベントには、その時点の全員に見せてよい状態が付いている）
 * 画面は上から、卓（プレイヤーとバンカーの手・履歴）・ほかの席・自分の席・ベットの入力・ボタン。全員が同時に賭ける
 */

import { BET_STEPS, MIN_BET, START_CHIPS, DECK_COUNTS, ROUND_COUNTS, COMMISSIONS, SPOTS, SPOT_SHORT, SPOT_NAMES, OUTCOME_TEXT, betRange, betsTotal, emptyBets, betProblem, handTotal, signedText as signed } from './game.js';
import { betEdges, bestSide, percentText } from './odds.js';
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

const GAME = 'baccarat';
const SETTINGS_KEY = 'baccarat.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3', 'CPU4'];
const COUNTS = { 1: '1人', 2: '2人', 3: '3人', 4: '4人', 5: '5人' };
const DECKS = Object.fromEntries(DECK_COUNTS.map(n => [n, `${n}`]));
const ROUNDS = Object.fromEntries(ROUND_COUNTS.map(n => [n, `${n}回`]));
const COMMISSION = { normal: 'あり', none: 'なし' };
const SIDE_NAMES = { player: 'プレイヤー', banker: 'バンカー' };
const OPPOSITE = { player: 'banker', banker: 'player' };
// 再生の間（ミリ秒）
const STEP_MS = { shuffle: 600, round: 350, bet: 220, deal: 1000, playerDraw: 750, bankerDraw: 750, settle: 1300, timeup: 500, final: 2800 };

const $ = (selector) => document.querySelector(selector);
// 中身が同じなら作り直さない（ほかの席の賭けを映す間に、押している途中のボタンが入れ替わらないように）
const setHtml = (el, html) => {
    if (el.shownHtml === html) return;
    el.innerHTML = html;
    el.shownHtml = html;
};
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const oddsText = (spot, commission) => ({ player: '1倍', banker: commission === 'none' ? '1倍' : '0.95倍', tie: '8倍', playerPair: '11倍', bankerPair: '11倍' }[spot]);

function loadSettings(key = SETTINGS_KEY) {
    const fallback = { count: 3, level: 'normal', decks: 8, rounds: 20, commission: 'normal' };
    try {
        const saved = loadJson(key, {});
        return {
            count: Object.hasOwn(COUNTS, saved.count) ? Number(saved.count) : fallback.count,
            level: normalizeLevel(saved.level),
            decks: DECK_COUNTS.includes(saved.decks) ? saved.decks : fallback.decks,
            rounds: ROUND_COUNTS.includes(saved.rounds) ? saved.rounds : fallback.rounds,
            commission: COMMISSIONS.includes(saved.commission) ? saved.commission : 'normal'
        };
    } catch {
        return fallback;
    }
}

function saveSettings(settings) {
    saveJson(SETTINGS_KEY, settings);
}

const options = (map) => Object.entries(map).map(([value, label]) => ({ value, label }));

// 札の位置の一覧（新しく置かれた札を見つけるため）
function positionsOf(state) {
    const list = [];
    state.table.player.forEach((card, i) => list.push({ pos: `P-${i}`, card }));
    state.table.banker.forEach((card, i) => list.push({ pos: `B-${i}`, card }));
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
        this.draft = emptyBets(); // ベットの入力中の賭け
        this.spot = 'banker';     // チップを足す賭け先
        this.hint = null;
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'バカラ',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 0,      // CPU の手は、届いた出来事を画面が順に再生して見せる（ここでは待たせない）
            minPlayers: 2,
            maxPlayers: 5,
            settings: [
                { key: 'level', label: 'CPU の強さ', options: options(LEVELS) },
                { key: 'decks', label: 'デッキ数', options: options(DECKS) },
                { key: 'rounds', label: '回数', options: options(ROUNDS) },
                { key: 'commission', label: 'コミッション', options: options(COMMISSION) }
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
        const { count, level, decks, rounds, commission } = this.settings;
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, ...CPU_NAMES.slice(0, count - 1).map(name => ({ name, isCPU: true }))];
        this.startGame({ players, options: { decks, rounds, commission }, level });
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
        choose('#decks', 'decks', Number);
        choose('#rounds', 'rounds', Number);
        choose('#commission', 'commission', value => (value === 'none' ? 'none' : 'normal'));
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
            const spot = event.target.closest('button[data-spot]');
            if (spot && !spot.disabled && this.canAct()) {
                this.spot = spot.dataset.spot;
                music.play('select');
                return this.renderHand();
            }
            const chip = event.target.closest('button[data-chip]');
            if (chip && !chip.disabled) return chip.dataset.chip === 'all' ? this.addAll() : this.addBet(Number(chip.dataset.chip));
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
        segment('#commission', COMMISSION, this.settings.commission);
        // 自分だけの卓には CPU がいない
        $('#row-level').hidden = this.settings.count === 1;
    }

    renderTitleArt() {
        $('#title-art').innerHTML = `${cardHtml('KS', { cls: 'fan fan-0' })}${cardHtml('9H', { cls: 'fan fan-1' })}${chipHtml(100, 'art-chip a1')}${chipHtml(500, 'art-chip a2')}`;
    }

    // ---- 操作 ----

    idle() {
        return this.queue.length === 0 && this.timer === null && !this.stepping;
    }

    // 自分が操作できるか（再生が終わっていて、ゲームが終わっていない）
    canAct() {
        const view = this.view;
        return !!view && view.phase !== 'end' && view.you !== null && (this.idle() || this.othersBetting());
    }

    // 再生の途中でも、残りがほかの席の賭けだけで、同じ回のベットをまだ送っていなければ、操作を止めない
    // （次の回・配札・時間切れが控えているあいだは、止めたまま）
    othersBetting() {
        const view = this.view;
        return !!view.legal?.bet && this.display?.phase === 'bet' && this.display.round === view.round
            && this.queue.every(event => event.type === 'bet' && event.seat !== view.you);
    }

    // ベットの入力の初めの値：前回の賭け（払えるなら）、なければ期待値の高い側に 50
    resetBetDraft() {
        const me = this.view?.you === null ? null : this.view?.players[this.view.you];
        if (!me) return;
        const range = betRange(me.chips);
        const side = bestSide(this.view.rules);
        const last = me.lastBets && betsTotal(me.lastBets) > 0 && !betProblem(me.lastBets, me.chips) ? me.lastBets : null;
        this.draft = last ? { ...last } : { ...emptyBets(), [side]: Math.min(50, range.spotMax) };
        this.spot = SPOTS.find(s => this.draft[s] > 0) ?? side;
    }

    // 選んでいる賭け先に足したあとの賭け。プレイヤーとバンカーは、足した側に置き換える
    betsAfter(step) {
        const bets = { ...this.draft };
        const other = OPPOSITE[this.spot];
        if (other) bets[other] = 0;
        bets[this.spot] += step;
        return bets;
    }

    // 足したあとが決まりに合うか（合わなければ理由）
    addProblem(step) {
        const me = this.view.players[this.view.you];
        const range = betRange(me.chips);
        const bets = this.betsAfter(step);
        if (bets[this.spot] > range.spotMax) return `1つの賭け先は ${range.spotMax} までです`;
        if (betsTotal(bets) > range.max) return '手持ちのチップが足りません';
        return null;
    }

    addBet(step) {
        if (!this.canAct() || !this.view.legal.bet) return;
        const problem = this.addProblem(step);
        if (problem) {
            music.play('error');
            return this.toast(problem);
        }
        const other = OPPOSITE[this.spot];
        const replaced = other && this.draft[other] > 0;
        this.draft = this.betsAfter(step);
        if (replaced) this.toast(`${SIDE_NAMES[other]}の賭けを外して、${SIDE_NAMES[this.spot]}にしました`);
        music.play('select');
        this.renderHand();
        this.renderActions();
    }

    // 持ち点が最小の賭け（10）に満たないときは、選んでいる賭け先に全部を賭ける
    addAll() {
        if (!this.canAct() || !this.view.legal.bet) return;
        const me = this.view.players[this.view.you];
        const bets = { ...emptyBets(), [this.spot]: me.chips };
        if (betProblem(bets, me.chips)) return;
        this.draft = bets;
        music.play('select');
        this.renderHand();
        this.renderActions();
    }

    act(type) {
        const { legal } = this.view;
        if (type === 'bet') {
            if (!legal.bet) return;
            const me = this.view.players[this.view.you];
            const problem = betProblem(this.draft, me.chips);
            if (problem) {
                music.play('error');
                return this.toast(problem);
            }
            return this.controller?.send({ type: 'bet', bets: { ...this.draft } });
        }
        if (type === 'clear') {
            this.draft[this.spot] = 0;
            music.play('cancel');
            this.renderHand();
            return this.renderActions();
        }
        if (type !== 'next' || !legal.next) {
            music.play('error');
            return;
        }
        this.controller?.send({ type: 'next' });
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
            this.display = this.withState(event, { says: { seat: event.seat, text: `${event.total}` } });
            this.render();
            return STEP_MS.bet;
        case 'deal':
        case 'playerDraw':
        case 'bankerDraw': {
            this.display = this.withState(event);
            this.render();
            const count = this.flyNew(before, this.display);
            return STEP_MS[event.type] + Math.max(0, count - 1) * 150;
        }
        case 'settle':
            this.display = this.withState(event);
            this.render();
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

    // 出来事の音。自分のことは大きく、ほかの席は控えめ
    playSound(event) {
        const you = this.view.you;
        switch (event.type) {
        case 'shuffle': return music.play('shuffle');
        case 'bet': return event.seat === you ? music.play('place') : undefined;
        case 'deal': case 'playerDraw': case 'bankerDraw': return music.play('draw');
        case 'settle': {
            const me = you === null ? null : event.state.players[you];
            if (!me || !me.bets) return music.play('notify');
            return music.play(me.net > 0 ? 'gain' : me.net < 0 ? 'pay' : 'cancel');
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

    // 各賭けの期待値を知らせ、いちばん損の少ない賭け先を光らせる
    showHint() {
        if (!this.canAct()) return;
        const command = suggestFromView(this.view);
        if (!command) return;
        music.play('select');
        this.hint = { at: this.view.moves, command };
        if (command.type === 'bet') {
            this.draft = { ...command.bets };
            this.spot = SPOTS.find(s => command.bets[s] > 0) ?? this.spot;
            const e = betEdges(this.view.rules);
            this.toast(`各賭けの期待値（賭け金あたり）\nバンカー ${percentText(e.banker)}・プレイヤー ${percentText(e.player)}\nタイ ${percentText(e.tie)}・ペア ${percentText(e.playerPair)}`);
        } else {
            this.toast('結果を見たら、次のラウンドへ');
        }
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
        if (hint.command.type === 'next') return $('#actions [data-act="next"]')?.classList.add('recommended');
        const side = SPOTS.find(s => hint.command.bets[s] > 0);
        $(`#hand [data-spot="${side}"]`)?.classList.add('recommended');
    }

    // 再生が終わったあと
    afterIdle() {
        const can = this.canAct();
        const acting = can && (this.view.legal.bet || this.view.legal.next);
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
        this.renderTable();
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
        return cards.map((card, i) => cardHtml(card, { attrs: `data-pos="${prefix}-${i}"` })).join('');
    }

    // 賭けの札（バンカー 50）。結果が出ていれば、当たり・外れ・戻りを色で示す
    betTagsHtml(p, big = false) {
        if (!p.bets) return '';
        return SPOTS.filter(spot => p.bets[spot] > 0).map(spot => {
            const net = p.results?.[spot];
            const kind = net === undefined ? '' : net > 0 ? 'win' : net < 0 ? 'lose' : 'push';
            const gain = net === undefined ? '' : `<i>${signed(net)}</i>`;
            return `<span class="bt ${spot} ${kind} ${big ? 'big' : ''}" title="${SPOT_NAMES[spot]}">${SPOT_SHORT[spot]} <b>${p.bets[spot]}</b>${gain}</span>`;
        }).join('');
    }

    // 卓：履歴・プレイヤーとバンカーの手・結果
    renderTable() {
        const d = this.display;
        const t = d.table;
        const history = d.history.slice(-24).map(h => `<i class="hd ${h}">${h}</i>`).join('');
        const hand = (side) => {
            const cards = t[side];
            const win = t.outcome === side;
            return `<div class="t-hand ${side} ${win ? 'win' : ''}">
                <div class="t-title">${SIDE_NAMES[side]}${cards.length ? `<b class="h-total">${handTotal(cards)}</b>` : ''}</div>
                <div class="t-cards">${cards.length ? this.cardsHtml(cards, side === 'player' ? 'P' : 'B') : '<span class="d-empty">札はまだ</span>'}</div>
            </div>`;
        };
        const result = t.outcome ? `<span class="t-out ${t.outcome}">${OUTCOME_TEXT[t.outcome]}${t.natural ? '・ナチュラル' : ''}</span>` : '';
        $('#table').innerHTML = `<div class="t-head"><span class="hist" aria-label="これまでの結果（P プレイヤー・B バンカー・T タイ）">${history || '<span class="d-empty">まだ結果はありません</span>'}</span>
            <span id="shoe" class="shoe" role="img" aria-label="シューの残り ${d.shoeLeft}枚" title="シューの残り">${backHtml('tiny')}<b>${d.shoeLeft}</b></span></div>
            <div class="t-hands">${hand('player')}${hand('banker')}</div>
            <div class="t-result">${result}</div>`;
    }

    seatBody(p) {
        const d = this.display;
        if (p.status === 'broke') return '<span class="s-note">チップがなくなりました</span>';
        if (!p.bets) return d.phase === 'bet' ? '<span class="s-note">ベットを考え中<span class="thinking" aria-hidden="true"><i></i><i></i><i></i></span></span>' : '';
        return `<div class="bets">${this.betTagsHtml(p)}</div>${p.results ? `<b class="net ${p.net > 0 ? 'plus' : p.net < 0 ? 'minus' : ''}">${signed(p.net)}</b>` : ''}`;
    }

    renderSeats() {
        const d = this.display;
        const you = this.view.you;
        const others = d.players.filter(p => p.id !== you);
        $('#seats').dataset.n = others.length;
        $('#seats').innerHTML = others.map(p => `<div class="seat ${p.status === 'broke' ? 'rested' : ''}" data-seat="${p.id}">
                <div class="s-head"><span class="s-name">${escapeHtml(p.name)}</span><span class="s-chips" title="チップ">${chipHtml('', 'tiny')}${p.chips}</span></div>
                <div class="s-body">${this.seatBody(p)}</div>
                ${this.saysHtml(p.id)}
            </div>`).join('');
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
        $('#me').className = 'me';
        const net = me.results ? `<b class="net ${me.net > 0 ? 'plus' : me.net < 0 ? 'minus' : ''}">${signed(me.net)}</b>` : '';
        $('#me').innerHTML = `<span class="me-name">${escapeHtml(me.name)}</span>${this.saysHtml(you)}
            <span class="me-info">${net}<span class="s-chips" title="チップ">${chipHtml('', 'tiny')}<b>${me.chips}</b></span></span>`;
    }

    // 自分の賭け（ベットのときは、ベットの入力）
    renderHand() {
        const d = this.display;
        if (!d) return;
        const you = this.view.you;
        const box = $('#hand');
        if (you === null) {
            setHtml(box, '');
            return;
        }
        const me = d.players[you];
        const can = this.canAct();
        if (d.phase === 'bet' && me.status === 'seated' && !me.bets) {
            const stepOk = (v) => can && !this.addProblem(v);
            const chips = me.chips < MIN_BET
                ? `<button type="button" class="chip-btn" data-chip="all" ${can ? '' : 'disabled'} aria-label="${SPOT_NAMES[this.spot]}に全部（${me.chips}）を賭ける"><span class="chip chip-all" aria-hidden="true"><b>全部（${me.chips}）</b></span></button>`
                : BET_STEPS.map(v => `<button type="button" class="chip-btn" data-chip="${v}" ${stepOk(v) ? '' : 'disabled'} aria-label="${SPOT_NAMES[this.spot]}に ${v} を足す">${chipHtml(v)}</button>`).join('');
            box.className = 'hand betting';
            setHtml(box, `<div class="bet-panel">
                <div class="spot-row">${SPOTS.map(spot => `<button type="button" class="spot ${spot} ${spot === this.spot ? 'sel' : ''}" data-spot="${spot}" aria-pressed="${spot === this.spot}" aria-label="${SPOT_NAMES[spot]} ${oddsText(spot, d.rules.commission)}" ${can ? '' : 'disabled'}>
                    <span class="sp-name">${SPOT_SHORT[spot]}</span><b class="sp-amount">${this.draft[spot] || '−'}</b><small>${oddsText(spot, d.rules.commission)}</small></button>`).join('')}</div>
                <div class="chip-row">${chips}</div>
            </div>`);
            return;
        }
        if (me.status === 'broke') {
            box.className = 'hand';
            setHtml(box, '<div class="hand-note">チップがなくなりました</div>');
            return;
        }
        if (!me.bets) {
            box.className = 'hand';
            setHtml(box, '');
            return;
        }
        box.className = 'hand mine';
        setHtml(box, `<div class="my-bets">${this.betTagsHtml(me, true)}</div>`);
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
                const total = betsTotal(this.draft);
                html = `<button class="btn secondary" data-act="clear">クリア</button><button class="btn primary" data-act="bet" ${betProblem(this.draft, me.chips) ? 'disabled' : ''}>ベット<small>${total}</small></button>`;
            } else if (legal.next) {
                html = '<button class="btn primary" data-act="next">次のラウンド</button>';
            } else if (me?.status === 'broke') {
                html = '<span class="act-label muted">チップがなくなったので、見ています</span>';
            } else if (view.phase === 'bet') {
                html = '<span class="act-label muted">ほかの人のベットを待っています</span>';
            } else {
                html = '<span class="act-label muted">ほかの人を待っています</span>';
            }
        } else if (this.idle() && view.phase !== 'end') {
            html = '<span class="act-label muted">ディーラーが進めています</span>';
        }
        setHtml($('#actions'), html);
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
        const lastNet = (p) => p?.net;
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
