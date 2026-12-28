/**
 * 画面（タイトル・ゲーム・結果・統計・履歴・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 届いたイベントを順に再生して見せる（各イベントには、その時点の全員に見せてよい状態が付いている）
 * 画面は上から、円盤と結果・席の一覧・ベットの盤・チップの額・ボタン。全員が同時に賭ける
 * 賭け（置いたチップ）は、「ベット」を押すまで画面の中だけにある（draft）。押すと、まとめて controller.send() に送る
 */

import { START_CHIPS, CHIP_VALUES, ROUND_COUNTS, colorOf, COLOR_TEXT, totalOf, fitBets } from './game.js';
import { LEVELS, normalizeLevel, suggestFromView, hintText } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { renderHelpPictures } from './help-pictures.js';
import { symbolsSvg, titleArtHtml, chipHtml, numberHtml } from './art.js';
import { tableHtml } from './table-view.js';
import { statsHtml, numberFacts } from './stats-view.js';
import Wheel, { SPIN_MS } from './wheel-view.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'roulette';
const SETTINGS_KEY = 'roulette.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3', 'CPU4'];
const MODES = { versus: '対戦', free: '遊び放題' };
const CPUS = { 0: 'なし', 1: '1人', 2: '2人', 3: '3人', 4: '4人' };
const ROUNDS = Object.fromEntries(ROUND_COUNTS.map(n => [n, `${n}回`]));
// 再生の間（ミリ秒）
const PLAYING = -1; // timer の印：イベントを再生している最中（まだ次を待つタイマーを張っていない）
const STEP_MS = { round: 300, bet: 260, spin: SPIN_MS + 300, settle: 1500, timeup: 500, final: 2800 };

const $ = (selector) => document.querySelector(selector);
// 中身が同じなら作り直さない（ほかの席の賭けを映す間に、押している途中のマスやボタンが入れ替わらないように）
const setHtml = (el, html) => {
    if (el.shownHtml === html) return;
    el.innerHTML = html;
    el.shownHtml = html;
};
const CONFIRM_GUARD_MS = 450; // 二度押しの確かめで、続けざまの2回目を受け付けない間
const CONFIRM_MS = 4000; // 確かめの表示を戻すまで
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : '±0');

function loadSettings(key = SETTINGS_KEY) {
    const fallback = { mode: 'versus', cpus: 3, level: 'normal', rounds: 20, chip: 10, zoom: false };
    try {
        const saved = loadJson(key, {});
        return {
            mode: saved.mode === 'free' ? 'free' : 'versus',
            cpus: Object.hasOwn(CPUS, saved.cpus) ? Number(saved.cpus) : fallback.cpus,
            level: normalizeLevel(saved.level),
            rounds: ROUND_COUNTS.includes(saved.rounds) ? saved.rounds : fallback.rounds,
            chip: CHIP_VALUES.includes(saved.chip) ? saved.chip : fallback.chip,
            zoom: saved.zoom === true
        };
    } catch {
        return fallback;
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
        this.draft = [];        // 置いたチップ（置いた順。やり直しのため）。[{ key, amount }]
        this.spinning = false;  // 玉が回っている間
        this.hint = null;
        this.wheel = null;
        this.armed = null;        // 2回押しの確かめを待っているボタン
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'ルーレット',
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
        this.wheel = new Wheel($('#wheel'), { onSound: (name) => music.play(name) });
        this.bindStatic();
        $('#title-art').innerHTML = titleArtHtml();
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
        this.spinning = false;
        this.draft = [];
        this.view = this.controller.getView();
        this.lastSeq = this.view.events.at(-1)?.seq ?? 0; // 始めた時点までの出来事は再生しない
        this.display = this.fromView(this.view);
        this.wheel.rest(this.view.history.at(-1) ?? null);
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
        const { mode, cpus, level, rounds } = this.settings;
        const me = { name: currentUser() || 'あなた', isCPU: false };
        if (mode === 'free') return this.startGame({ players: [me], options: { mode: 'free' }, level });
        const players = [me, ...CPU_NAMES.slice(0, cpus).map(name => ({ name, isCPU: true }))];
        this.startGame({ players, options: { mode: 'versus', rounds }, level });
    }

    // 結果の「もう一度」：終わった対局を始めたときの設定で始める（タイトルの選びは変えない）
    playAgain() {
        if (!loadStartSettings(START_KEY)) return this.newGame();
        const chosen = this.settings;
        this.settings = { ...chosen, ...loadSettings(START_KEY), chip: chosen.chip, zoom: chosen.zoom };
        try {
            this.newGame();
        } finally {
            this.settings = chosen;
        }
    }

    stopGame() {
        this.disarm();
        this.controller?.stop();
        this.controller = null;
        clearTimeout(this.timer);
        this.timer = null;
        this.wheel?.cancel();
        ['#result', '#log-dialog', '#stats-dialog'].forEach(id => { if ($(id).open) $(id).close(); });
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
        choose('#mode', 'mode', value => (value === 'free' ? 'free' : 'versus'));
        choose('#cpus', 'cpus', Number);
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
        $('#result-home').addEventListener('click', () => (this.controller?.isOnline ? this.online.leave() : this.showTitle()));
        $('#home').addEventListener('click', () => this.goHome());
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());
        $('#open-log').addEventListener('click', () => this.showLog());
        $('#open-stats').addEventListener('click', () => this.showStats());
        $('#stats-end').addEventListener('click', (event) => this.confirmTwice($('#stats-end'), event, '終わりにする？', () => {
            $('#stats-dialog').close();
            if (this.controller && !this.controller.isOnline) this.controller.send({ type: 'quit' });
        }));
        $('#stats-dialog').addEventListener('close', () => this.disarm());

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
        $('#table').addEventListener('click', (event) => {
            const spot = event.target.closest('[data-bet]');
            if (spot) this.place(spot.dataset.bet);
        });
        $('#chips').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-chip]');
            if (!button || button.disabled) return;
            this.settings.chip = Number(button.dataset.chip);
            saveSettings(this.settings);
            music.play('select');
            this.renderChips();
        });
        $('#zoom').addEventListener('click', () => {
            this.settings.zoom = !this.settings.zoom;
            saveSettings(this.settings);
            music.play('select');
            this.renderTable();
        });
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (!button || button.disabled || !this.canAct()) return;
            if (button.dataset.act !== 'quit') return this.act(button.dataset.act);
            this.confirmTwice(button, event, '終わりにする？', () => this.canAct() && this.act('quit'));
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
        const { mode, cpus } = this.settings;
        segment('#mode', MODES, mode);
        segment('#cpus', CPUS, cpus);
        segment('#level', LEVELS, this.settings.level);
        segment('#rounds', ROUNDS, this.settings.rounds);
        const free = mode === 'free';
        $('#row-cpus').hidden = free;
        $('#row-rounds').hidden = free;
        $('#row-level').hidden = free || cpus === 0; // 自分だけの卓には CPU がいない
        $('#mode-note').textContent = free
            ? 'ゲーム内の持ち点（1000）で、尽きるまで遊べます。出た目の統計つき。換金はできません'
            : 'ゲーム内の持ち点（1000）で遊びます。持ち点が多い人の勝ち。換金はできません';
    }

    // ---- 操作 ----

    idle() {
        return this.queue.length === 0 && this.timer === null;
    }

    // 自分が操作できるか（再生が終わっていて、玉が回っていなくて、ゲームが終わっていない）
    canAct() {
        const view = this.view;
        return !!view && !this.spinning && view.phase !== 'end' && view.you !== null && (this.idle() || this.othersBetting());
    }

    // 再生の途中でも、残りがほかの席の賭けだけで、同じ回のベットをまだ送っていなければ、操作を止めない
    // （次の回・玉を回す・時間切れが控えているあいだは、止めたまま）
    othersBetting() {
        const view = this.view;
        return !!view.legal?.bet && this.display?.phase === 'bet' && this.display.round === view.round
            && this.queue.every(event => event.type === 'bet' && event.seat !== view.you);
    }

    // 2回押して run する（二度押しの勢いの2回目は無視する。キーボードは detail が 0 なので待たせない）
    confirmTwice(button, event, label, run) {
        if (this.armed?.button !== button) {
            this.disarm();
            this.armed = { button, html: button.innerHTML, guardUntil: performance.now() + CONFIRM_GUARD_MS, timer: setTimeout(() => this.disarm(), CONFIRM_MS) };
            button.textContent = label;
            return;
        }
        if (event.detail > 0 && performance.now() < this.armed.guardUntil) return;
        this.disarm();
        run();
    }

    disarm() {
        const armed = this.armed;
        if (!armed) return;
        clearTimeout(armed.timer);
        armed.button.innerHTML = armed.html;
        this.armed = null;
    }

    // いま、盤にチップを置けるか
    canBet() {
        return this.canAct() && !!this.view.legal.bet;
    }

    // 置きかけのチップを盤に出す段階か（ベットの段階で、まだ送っていない。ほかの席の出来事を再生している間も、置いたチップは消さない）
    showingDraft() {
        return this.display?.phase === 'bet' && !!this.view?.legal.bet;
    }

    draftTotal() {
        return totalOf(this.draft);
    }

    myChips() {
        const me = this.view?.you === null ? null : this.view?.players[this.view.you];
        return me ? me.chips : 0;
    }

    // 盤のマスをタップ：選んだチップを置く
    place(key) {
        if (!this.canBet()) return;
        const amount = this.settings.chip;
        if (this.draftTotal() + amount > this.myChips()) {
            music.play('error');
            return this.toast('持ち点が足りません');
        }
        this.draft.push({ key, amount });
        this.hint = null;
        music.play('place');
        this.renderTable();
        this.renderSeats();
        this.renderChips();
        this.renderActions();
    }

    // 同じ場所のチップをまとめた賭け（送る形）
    draftBets() {
        const sums = new Map();
        this.draft.forEach(({ key, amount }) => sums.set(key, (sums.get(key) ?? 0) + amount));
        return [...sums].map(([key, amount]) => ({ key, amount }));
    }

    act(type) {
        const { legal } = this.view;
        if (type === 'bet') {
            if (!legal.bet) return;
            const bets = this.draftBets();
            this.draft = [];
            return this.controller?.send({ type: 'bet', bets });
        }
        if (type === 'undo' || type === 'clear' || type === 'rebet') {
            if (!legal.bet) return;
            if (type === 'undo') this.draft.pop();
            else if (type === 'clear') this.draft = [];
            else this.draft = fitBets(this.view.lastBets, this.myChips()).map(b => ({ ...b }));
            this.hint = null;
            music.play(type === 'rebet' ? 'place' : 'cancel');
            this.renderTable();
            this.renderSeats();
            this.renderChips();
            return this.renderActions();
        }
        if (type === 'quit') return this.controller?.send({ type: 'quit' });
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
            this.spinning = false;
            this.display = this.fromView(this.view);
            if (!this.wheel.spinning) this.wheel.rest(this.display.history.at(-1) ?? null);
            this.render();
            this.afterIdle();
            return;
        }
        const event = this.queue.shift();
        // 再生している間は、操作を受けない（step の中の描き直しでも、ボタンが押せる形で出ないように、先に印を付ける）
        this.timer = PLAYING;
        const delay = this.step(event);
        if (delay === null) {
            this.timer = null;
            this.renderActions();
            return;
        }
        // たまった出来事（CPU がまとめて進めたとき）は、速く流す。玉の回る間は縮めない
        const wait = event.type !== 'spin' && this.queue.length > 8 ? delay * 0.4 : delay;
        if (wait === 0) return this.pump();
        Motion.read(delay);
        this.timer = setTimeout(() => this.pump(), wait);
    }

    fromView(view) {
        return { ...structuredClone(view), says: null };
    }

    withState(event, change = {}) {
        return { ...structuredClone(event.state), you: this.view.you, says: null, ...change };
    }

    // イベントを display に当てて描く。次までの間（ミリ秒）を返す。null なら止める
    step(event) {
        const you = this.view.you;
        this.playSound(event);
        switch (event.type) {
        case 'round':
            this.display = this.withState(event);
            this.draft = [];
            this.render();
            return STEP_MS.round;
        case 'bet':
            this.display = this.withState(event);
            this.render();
            return STEP_MS.bet;
        case 'spin':
            this.display = this.withState(event);
            this.spinning = true;
            this.render();
            this.wheel.spin(event.number);
            return STEP_MS.spin;
        case 'settle':
            this.spinning = false;
            this.display = this.withState(event);
            this.wheel.rest(event.number);
            this.render();
            if (you !== null) this.toast(this.settleText(event));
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
            this.spinning = false;
            this.display = this.withState(event);
            this.render();
            this.showResult();
            return null;
        default:
            return 0;
        }
    }

    settleText(event) {
        const me = event.state.players[this.view.you];
        const head = `${event.number}（${COLOR_TEXT[colorOf(event.number)]}）`;
        if (!me || me.stake === 0) return `${head}　見送り`;
        return `${head}　${signed(me.net)}${me.payout > 0 ? `（払い戻し ${me.payout}）` : ''}`;
    }

    // 出来事の音。自分のことは大きく、ほかの席は控えめ
    playSound(event) {
        const you = this.view.you;
        switch (event.type) {
        case 'bet': return event.seat === you && event.count > 0 ? music.play('place') : undefined;
        case 'spin': return music.play('spin');
        case 'settle': {
            const me = you === null ? null : event.state.players[you];
            if (!me || me.stake === 0) return music.play('notify');
            return music.play(me.net > 0 ? 'gain' : me.net < 0 ? 'pay' : 'cancel');
        }
        case 'end': {
            const me = event.state.players[you];
            if (!me) return music.play('notify');
            return music.play(this.wonGame(event.state, you) ? 'win' : 'lose');
        }
        default: return undefined;
        }
    }

    // ---- ヒント ----

    showHint() {
        if (!this.canBet()) return;
        const command = suggestFromView(this.view);
        if (!command || command.type !== 'bet') return;
        music.play('select');
        this.draft = command.bets.map(b => ({ ...b }));
        this.hint = { at: this.view.moves };
        this.toast(hintText(this.view, command));
        this.renderTable();
        this.renderSeats();
        this.renderChips();
        this.renderActions();
    }

    // おすすめを置いたあとは、「ベット」のボタンに .recommended を付ける。盤面が進んだら消す
    markHint() {
        const can = this.canBet();
        $('#hint').disabled = !can;
        document.querySelectorAll('.recommended').forEach(el => el.classList.remove('recommended'));
        const hint = this.hint;
        if (!hint || hint.at !== this.view?.moves || !can) {
            this.hint = null;
            return;
        }
        $('#actions [data-act="bet"]')?.classList.add('recommended');
    }

    // 再生が終わったあと
    afterIdle() {
        const can = this.canAct();
        const acting = can && (this.view.legal.bet || this.view.legal.next);
        this.renderTable();
        this.renderSeats();
        this.renderChips();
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
        this.renderStage();
        this.renderSeats();
        this.renderTable();
        this.renderChips();
        this.renderActions();
    }

    renderTop() {
        const d = this.display;
        $('#turn-info').textContent = d.phase === 'end' ? '結果'
            : d.rules.rounds > 0 ? `${d.round} / ${d.rules.rounds} 回戦` : `${d.round} 回目`;
        $('#open-stats').hidden = false;
    }

    // 結果の札と、履歴の帯
    renderStage() {
        const d = this.display;
        const last = d.history.at(-1);
        let badge;
        if (this.spinning) badge = '<span class="rb-wait">玉が回っています…</span>';
        else if (d.phase === 'end' && last !== undefined) badge = `${numberHtml(last, 'big')}<span class="rb-facts">おしまい</span>`;
        else if (d.phase === 'result' && d.number !== null) badge = `${numberHtml(d.number, 'big')}<span class="rb-facts">${escapeHtml(numberFacts(d.number))}</span>`;
        else if (last !== undefined) badge = `<span class="rb-prev">前回</span>${numberHtml(last, 'big dim')}<span class="rb-facts">賭けてください</span>`;
        else badge = '<span class="rb-wait">盤にチップを置いて賭けましょう</span>';
        $('#result-badge').innerHTML = badge;
        // 玉が回っている間は、出る目をまだ見せない（display の履歴は、まだ新しい目を含まない）
        $('#history').innerHTML = [...d.history].reverse().slice(0, 14).map((n, i) => numberHtml(n, i === 0 ? 'now' : '')).join('');
    }

    seatStatus(p) {
        const d = this.display;
        if (p.status === 'broke') return '休み';
        if (d.phase === 'bet') return p.betPlaced ? 'ベット済み' : '考え中…';
        if (this.spinning) return p.stake > 0 ? `賭け ${p.stake}` : '見送り';
        if (d.phase === 'result' || d.phase === 'end') return p.stake > 0 ? signed(p.net) : '見送り';
        return '';
    }

    renderSeats() {
        const d = this.display;
        const you = this.view.you;
        const drafting = this.showingDraft() ? this.draftTotal() : 0;
        $('#seats').dataset.n = d.players.length;
        $('#seats').innerHTML = d.players.map(p => {
            const status = this.seatStatus(p);
            const net = d.phase !== 'bet' && !this.spinning && p.stake > 0 ? (p.net > 0 ? 'plus' : p.net < 0 ? 'minus' : '') : '';
            const chips = p.id === you ? p.chips - drafting : p.chips;
            const stake = p.id === you && drafting > 0 ? `<small class="s-stake">賭け ${drafting}</small>` : '';
            return `<div class="seat ${p.id === you ? 'me' : ''} ${p.status === 'broke' ? 'rested' : ''}" data-seat="${p.id}">
                <span class="s-name">${escapeHtml(p.id === you ? `${p.name}（自分）`.replace('あなた（自分）', 'あなた') : p.name)}</span>
                <span class="s-chips" title="持ち点">${chipHtml('', 'tiny')}<b>${chips}</b></span>
                <span class="s-status ${net}">${stake || escapeHtml(status)}</span>
            </div>`;
        }).join('');
    }

    // 盤：ベットの段階では、置きかけのチップ（draft）か、送った賭け。ほかの段階では、今回の賭けと結果
    renderTable() {
        const d = this.display;
        if (!d) return;
        const you = this.view.you;
        const wrap = $('#table-wrap');
        const marks = new Map();
        const add = (key, amount, hit = null) => marks.set(key, { amount: (marks.get(key)?.amount ?? 0) + amount, hit });
        const active = this.canBet();
        if (you !== null) {
            if (d.phase === 'bet') {
                const mine = this.showingDraft() ? this.draftBets() : this.view.myBets;
                mine.forEach(b => add(b.key, b.amount));
            } else {
                d.players[you].bets.forEach(b => add(b.key, b.amount, b.hit));
            }
        }
        const win = d.phase === 'result' && !this.spinning ? d.number : null;
        const scroll = wrap.scrollTop;
        setHtml($('#table'), tableHtml({ marks, win }));
        wrap.scrollTop = scroll;
        wrap.classList.toggle('zoom', this.settings.zoom);
        wrap.classList.toggle('active', active);
        $('#zoom').setAttribute('aria-pressed', String(this.settings.zoom));
    }

    renderChips() {
        const can = this.canBet();
        const left = this.myChips() - this.draftTotal();
        setHtml($('#chips'), CHIP_VALUES.map(v => `<button type="button" role="radio" class="chip-btn ${v === this.settings.chip ? 'on' : ''}" data-chip="${v}" aria-checked="${v === this.settings.chip}" ${can ? '' : 'disabled'} aria-label="チップ ${v}" ${can && v > left ? 'data-over' : ''}>${chipHtml(v)}</button>`).join(''));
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
                const total = this.draftTotal();
                html = `<button class="btn secondary" data-act="undo" ${this.draft.length ? '' : 'disabled'}>やり直し</button>`
                    + `<button class="btn secondary" data-act="clear" ${this.draft.length ? '' : 'disabled'}>全部戻す</button>`
                    + `<button class="btn secondary" data-act="rebet" ${view.lastBets.length ? '' : 'disabled'}>前回と同じ</button>`
                    + `<button class="btn primary" data-act="bet">${total > 0 ? `ベット<small>${total}</small>` : '見送る'}</button>`;
            } else if (legal.next) {
                html = `${legal.quit ? '<button class="btn secondary" data-act="quit">やめる</button>' : ''}<button class="btn primary" data-act="next">次のラウンド</button>`;
            } else if (me?.status === 'broke') {
                html = '<span class="act-label muted">持ち点がなくなったので、見ています</span>';
            } else if (view.phase === 'bet') {
                html = '<span class="act-label muted">ほかの人のベットを待っています</span>';
            } else {
                html = '<span class="act-label muted">ほかの人を待っています</span>';
            }
        } else if (this.spinning) {
            html = '<span class="act-label muted">玉が回っています…</span>';
        } else if (this.idle() && view.phase !== 'end') {
            html = '<span class="act-label muted">しばらくお待ちください</span>';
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

    showStats() {
        if (!this.view) return;
        $('#stats-body').innerHTML = statsHtml(this.view);
        $('#stats-end').hidden = !(this.view.rules.mode === 'free' && !this.controller?.isOnline && this.view.phase !== 'end');
        $('#stats-dialog').showModal();
    }

    // 勝ちか：一人だけの席は初めより増えたか、複数の席は持ち点がいちばん多いか
    wonGame(state, seat) {
        const chips = state.players[seat].chips;
        if (state.players.length === 1) return chips > START_CHIPS;
        return chips === Math.max(...state.players.map(p => p.chips));
    }

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id はシードから作る（同じ対戦を2回数えない）。勝ち：いちばん多い（全員同じなら引き分け）。一人だけなら、初めより増えたら勝ち
    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || !view || view.phase !== 'end') return;
        const id = `${GAME}-${controller.game.options.seed}`;
        if (this.recordedId === id) return;
        this.recordedId = id;
        const chips = view.players[view.you].chips;
        let outcome;
        if (view.players.length === 1) outcome = chips > START_CHIPS ? 'win' : chips === START_CHIPS ? 'draw' : 'loss';
        else if (view.players.every(p => p.chips === chips)) outcome = 'draw';
        else outcome = this.wonGame(view, view.you) ? 'win' : 'loss';
        recordResult({ game: GAME, id, outcome });
    }

    showResult() {
        const view = this.view;
        if (view.phase !== 'end') return;
        this.recordLocalResult(view);
        if ($('#result').open) return;
        const you = view.you;
        const mine = view.ranking.find(r => r.seat === you);
        const free = view.rules.mode === 'free';
        let title = '結果';
        if (mine) {
            if (view.players.length === 1) title = free ? (mine.chips > START_CHIPS ? '遊び放題：増えました' : mine.chips === START_CHIPS ? '遊び放題：±0' : '遊び放題：おしまい') : (mine.chips > START_CHIPS ? 'あなたの勝ち' : mine.chips === START_CHIPS ? '引き分け' : 'あなたの負け');
            else title = view.players.every(p => p.chips === mine.chips) ? '引き分け' : this.wonGame(view, you) ? (view.ranking.filter(r => r.chips === mine.chips).length > 1 ? '同点で1位' : 'あなたの勝ち') : 'あなたの負け';
        }
        $('#result-title').textContent = title;
        const extra = free ? `<li class="plain"><span class="r-name">玉を回した回数</span><span class="r-how">${view.spins}回</span></li>` : '';
        // 最後の回の増減（再開した直後などで分からないときは出さない）
        const lastNet = (p) => p?.net;
        const lastHtml = (seat) => {
            const net = lastNet(this.lastSettle?.state?.players?.[seat]);
            return Number.isFinite(net) ? `<span class="r-last">最後 ${signed(net)}</span>` : '';
        };
        $('#result-list').innerHTML = view.ranking.map(({ seat, rank, chips }) => `<li class="${this.wonGame(view, seat) ? 'winner' : ''} ${seat === you ? 'mine' : ''}">
            <b class="r-rank">${view.ranking.length > 1 ? `${rank}位` : ''}</b>
            <span class="r-name">${escapeHtml(view.players[seat].name)}</span>
            ${lastHtml(seat)}<span class="r-how">${chips}<small class="${chips >= START_CHIPS ? 'plus' : 'minus'}">${signed(chips - START_CHIPS)}</small></span></li>`).join('') + extra;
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

