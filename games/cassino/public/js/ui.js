/**
 * 画面（タイトル・ゲーム・ラウンドの結果・最後の結果・履歴・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 届いたイベントを順に再生して見せる（各イベントには、その時点の全員に見せてよい状態が付いている）
 * 自分の手札は、配る・出すのイベントで追いかける（再生の途中では、ビューの手札より遅れている）
 * 席は、自分を下にして、ほかの人を手番の順に左から並べる
 *
 * 手札の1枚を選ぶと、取れる・組める場の札が光る。場の札を押して選び、「取る」「組む」「置く」のどれかを押す
 */

import { MIN_PLAYERS, MAX_PLAYERS, TARGET_CHOICES, normalizeTarget, valueOf, rankOf, suitOf, isBuildId, BIG_CASSINO, LITTLE_CASSINO, captureProblem, buildProblem, buildValueOf, captureOptions, buildOptions, POINTS } from './game.js';
import { LEVELS, normalizeLevel, suggest } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { renderHelpPictures } from './help-pictures.js';
import { symbolsSvg, suitIcon, cardHtml, buildHtml } from './art.js';
import { fly, rectOf, reducedMotion } from './animator.js';
import * as Motion from './motion/motion.js';
import { notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'cassino';
const SETTINGS_KEY = 'cassino.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3'];
// 再生の間（ミリ秒）
const STEP_MS = { deal: 700, place: 520, build: 700, capture: 1050, sweep: 900 };
const LEG_MS = 460; // 取るときの、出した札が場へ着くまでの間
const BANNER_MS = 1000;

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const clampCount = (count) => Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, Number(count) || 2));

const SUIT_MARKS = { S: '♠', H: '♥', D: '♦', C: '♣' };
const MOVE_CARDS = 4; // 直前の手の文に並べる札の数

const shortCard = (card) => `${SUIT_MARKS[suitOf(card)]}${rankOf(card)}`;

// 出した手（play の出来事）の文。出した札と場の札は、全員に見えている
export function moveText(event) {
    if (event.action === 'trail') return `${shortCard(event.card)}を置いた`;
    if (event.action === 'build') return `${shortCard(event.card)}で ${event.build.value}の組を作った`;
    // 大カシノ・小カシノは、省かれないように先に書く
    const special = (card) => (card === BIG_CASSINO || card === LITTLE_CASSINO ? 0 : 1);
    const cards = [...event.cards].sort((a, b) => special(a) - special(b));
    const rest = cards.length - MOVE_CARDS;
    return `${shortCard(event.card)}で ${cards.slice(0, MOVE_CARDS).map(shortCard).join('・')}${rest > 0 ? ` ほか${rest}枚` : ''} を取った`;
}

// 画面に残す直前の手：ほかの人の、いちばん新しい手。自分が出したあとと、ラウンドの始めは null
export function lastMoveOf(events, you) {
    for (let i = events.length - 1; i >= 0; i--) {
        const event = events[i];
        if (event.type === 'play') return event.seat === you ? null : event;
        if (event.type === 'deal' && event.dealNo === 1) return null;
    }
    return null;
}

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = JSON.parse(localStorage.getItem(key) ?? '{}');
        return { level: normalizeLevel(saved.level), count: clampCount(saved.count), target: normalizeTarget(saved.target) };
    } catch {
        return { level: 'normal', count: 2, target: normalizeTarget() };
    }
}

function saveSettings(settings) {
    try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch { /* 保存できない環境でも遊べるようにする */ }
}

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.display = null;    // 画面に描いている状態（再生の途中ではビューより遅れている）
        this.queue = [];        // まだ再生していないイベント
        this.timer = null;
        this.paused = false;    // ラウンドの結果を見ている間は、再生を止める
        this.lastSeq = 0;
        this.picked = { card: null, take: [] }; // 出すために選んだ手札と、取る・組むために選んだ場の札・組
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）。部屋の設定で、目標の点と CPU の強さを選ぶ
        this.online = new NetplayLobby({
            title: 'カシノ',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 800,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [
                { key: 'target', label: '目標点', options: TARGET_CHOICES.map(n => ({ value: String(n), label: `${n}点` })) },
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
        this.picked = { card: null, take: [] };
        this.queue = [];
        this.paused = false;
        this.couldAct = false;
        this.display = null;
        this.view = this.controller.getView();
        this.lastSeq = this.view.events.at(-1)?.seq ?? 0; // 始めた時点までの出来事は再生しない
        this.lastMove = lastMoveOf(this.view.events, this.view.you);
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
        const { count, target, level } = this.settings;
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, ...CPU_NAMES.slice(0, count - 1).map(name => ({ name, isCPU: true }))];
        this.startGame({ players, options: { target }, level });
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
        ['#round-result', '#result', '#log-dialog'].forEach(id => { if ($(id).open) $(id).close(); });
    }

    // ---- 固定の部品 ----

    bindStatic() {
        const choose = (id, attr, apply) => $(id).addEventListener('click', (event) => {
            const button = event.target.closest(`button[${attr}]`);
            if (!button) return;
            apply(button);
            saveSettings(this.settings);
            this.renderSetup();
        });
        choose('#count', 'data-count', (b) => { this.settings.count = clampCount(b.dataset.count); });
        choose('#level', 'data-level', (b) => { this.settings.level = normalizeLevel(b.dataset.level); });
        choose('#target', 'data-target', (b) => { this.settings.target = normalizeTarget(b.dataset.target); });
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
        $('#hand').addEventListener('click', (event) => {
            const card = event.target.closest('.card[data-card]');
            if (card) this.pickHand(card.dataset.card);
        });
        $('#table-cards').addEventListener('click', (event) => {
            const build = event.target.closest('.build[data-build]');
            if (build) return this.pickTable(build.dataset.build);
            const card = event.target.closest('.card[data-card]');
            if (card) this.pickTable(card.dataset.card);
        });
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (!button || button.disabled) return;
            if (button.dataset.act === 'clear') {
                music.play('cancel');
                this.picked = { card: null, take: [] };
                this.renderPlayArea();
            } else {
                this.submit(button.dataset.act);
            }
        });

        // 長押しでメニューが出ないようにする
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    renderSetup() {
        const s = this.settings;
        const segment = (attr, value, label, on) => `<button data-${attr}="${value}" role="radio" aria-checked="${on}" class="${on ? 'on' : ''}">${label}</button>`;
        const counts = Array.from({ length: MAX_PLAYERS - MIN_PLAYERS + 1 }, (_, i) => MIN_PLAYERS + i);
        $('#count').innerHTML = counts.map(n => segment('count', n, `${n}人`, n === s.count)).join('');
        $('#level').innerHTML = Object.entries(LEVELS).map(([key, label]) => segment('level', key, label, key === s.level)).join('');
        $('#target').innerHTML = TARGET_CHOICES.map(n => segment('target', n, `${n}点`, n === s.target)).join('');
    }

    renderTitleArt() {
        $('#title-art').innerHTML = ['AS', '10D', 'KH', '2S', 'QD'].map((card, i) => cardHtml(card, { cls: `fan fan-${i}` })).join('');
    }

    // ---- 操作 ----

    idle() {
        return this.queue.length === 0 && this.timer === null && !this.stepping && !this.paused;
    }

    canPlay() {
        const view = this.view;
        return !!view && this.idle() && view.phase === 'play' && view.turn === view.you;
    }

    // card を出したときの、取れる組み合わせと、作れる組
    captureOpts(card) {
        return captureOptions(card, this.view.table, this.view.builds);
    }

    buildOpts(card) {
        return buildOptions(card, this.view.hand, this.view.table, this.view.builds, this.view.you);
    }

    // 今の選びと矛盾しない組み合わせに含まれる、場の札・組（まだ選べるもの）
    reachable() {
        const { card, take } = this.picked;
        if (!card) return new Set();
        const options = [...this.captureOpts(card), ...this.buildOpts(card).map(o => o.take)];
        return new Set(options.filter(option => take.every(id => option.includes(id))).flat());
    }

    // 選んでいる札で、その操作ができるか（できなければ理由を返す）
    problemOf(action) {
        const { card, take } = this.picked;
        const view = this.view;
        if (!card || !this.canPlay()) return '今は操作できません';
        if (action === 'trail') return take.length > 0 ? '置くときは、場の札を選びません' : null;
        if (action === 'capture') return captureProblem(card, take, view.table, view.builds);
        return buildProblem(card, take, view.hand, view.table, view.builds, view.you);
    }

    pickHand(card) {
        if (!this.canPlay() || !this.view.hand.includes(card)) return;
        if (this.picked.card === card) {
            music.play('cancel');
            this.picked = { card: null, take: [] };
        } else {
            music.play('select');
            const captures = this.captureOpts(card);
            // 取れる組み合わせが1つで、組む手がなければ、そのまま選ぶ
            this.picked = { card, take: captures.length === 1 && this.buildOpts(card).length === 0 ? [...captures[0]] : [] };
        }
        this.renderPlayArea();
    }

    pickTable(id) {
        if (!this.canPlay()) return;
        if (!this.picked.card) {
            music.play('error');
            this.toast('先に、出す手札を選んでください');
            return;
        }
        const take = this.picked.take;
        const i = take.indexOf(id);
        if (i >= 0) {
            music.play('cancel');
            take.splice(i, 1);
        } else if (this.reachable().has(id)) {
            music.play('select');
            take.push(id);
        } else {
            music.play('error');
            this.toast(take.length > 0 ? 'その札とは、いっしょに選べません' : 'その札は、今の手札では取れません・組めません');
            return;
        }
        this.renderPlayArea();
    }

    submit(action) {
        if (this.problemOf(action)) return;
        const { card, take } = this.picked;
        this.picked = { card: null, take: [] };
        this.controller?.send({ type: 'play', card, action, take: [...take] });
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
        const { events, ...rest } = structuredClone(view);
        void events;
        return rest;
    }

    // イベントの状態に、画面で追いかける自分の手札を足す
    withState(event, change = {}) {
        return { ...structuredClone(event.state), you: this.view.you, hand: this.display.hand, ...change };
    }

    nameOf(seat) {
        return seat === this.view.you ? 'あなた' : this.view.players[seat].name;
    }

    // 場の札・組の、今の画面での位置（組は、いちばん上の札）
    tableRects(ids) {
        return ids.map(id => (isBuildId(id)
            ? rectOf($(`#table-cards .build[data-build="${id}"] .card:last-child`))
            : rectOf($(`#table-cards > .card[data-card="${id}"]`))));
    }

    // イベントを display に当てて描く。次までの間（ミリ秒）を返す。null なら止める
    step(event) {
        const you = this.view.you;
        this.playSound(event);
        switch (event.type) {
        case 'deal':
            this.display = this.withState(event, { hand: event.hand });
            this.picked = { card: null, take: [] };
            if (event.dealNo === 1) this.lastMove = null;
            this.render();
            this.dealIn();
            if (event.dealNo === 1) this.toast(`第${event.round}ラウンド`);
            return STEP_MS.deal;
        case 'play': {
            const mine = event.seat === you;
            const from = mine ? rectOf($(`#hand .card[data-card="${event.card}"]`)) : rectOf(this.seatEl(event.seat));
            const before = this.display;
            const old = this.tableRects(event.take);
            const hand = mine ? this.display.hand.filter(c => c !== event.card) : this.display.hand;
            this.display = this.withState(event, { hand });
            if (mine) this.picked = { card: null, take: [] };
            this.lastMove = mine ? null : event;
            this.render();
            if (event.action === 'trail') {
                const target = $(`#table-cards > .card[data-card="${event.card}"]`);
                fly(cardHtml(event.card), from, rectOf(target), { hide: target, size: rectOf(target) });
                return STEP_MS.place;
            }
            if (event.action === 'build') {
                const el = $(`#table-cards .build[data-build="${event.build.id}"]`);
                fly(cardHtml(event.card), from, rectOf(el?.querySelector('.card:last-child')), { hide: el });
                this.banner(`${event.build.value}の組`, 'build');
                return STEP_MS.build;
            }
            // 出した札が場の札のところへ着いてから、まとめて取った人の席へ飛ばす
            const to = rectOf(this.seatEl(event.seat));
            const first = old.find(Boolean);
            fly(cardHtml(event.card), from, first, { size: first });
            // 組は、いちばん上の札を代表にして飛ばす
            event.take.forEach((id, i) => {
                const card = isBuildId(id) ? before.builds.find(b => b.id === id)?.cards.at(-1) : id;
                if (card) fly(cardHtml(card), old[i], to, { delay: LEG_MS, size: old[i] });
            });
            if (first) setTimeout(() => fly(cardHtml(event.card), first, to, { size: first }), Motion.ms(LEG_MS));
            const special = event.big || event.little;
            if (event.big) this.banner('大カシノ！', 'big');
            else if (event.little) this.banner('小カシノ', 'little');
            this.bump(this.seatEl(event.seat));
            return STEP_MS.capture + (special ? 300 : 0);
        }
        case 'sweep': {
            const before = this.display;
            const ids = [...before.table, ...before.builds.map(b => b.id)];
            const old = this.tableRects(ids);
            this.display = this.withState(event);
            this.render();
            const to = rectOf(this.seatEl(event.seat));
            ids.forEach((id, i) => {
                const card = isBuildId(id) ? before.builds.find(b => b.id === id).cards.at(-1) : id;
                fly(cardHtml(card), old[i], to, { delay: i * 40 });
            });
            this.toast(`${this.nameOf(event.seat)}が、場に残った札${event.cards.length}枚を取りました`);
            return STEP_MS.sweep;
        }
        case 'roundEnd':
            this.display = this.withState(event, { hand: [] });
            this.picked = { card: null, take: [] };
            this.render();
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

    // 出来事の音。自分の札は置く・取る、ほかの人の手は notify
    playSound(event) {
        const you = this.view.you;
        switch (event.type) {
        case 'deal': return music.play(event.dealNo === 1 ? 'shuffle' : 'draw');
        case 'play':
            if (event.seat !== you) return music.play('notify');
            music.play(event.action === 'capture' ? 'capture' : 'place');
            if (event.big || event.little) music.play('gain', { delay: 0.2 });
            return;
        case 'roundEnd': return music.play('notify');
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
        this.picked = { card: command.card, take: [...command.take] };
        this.renderPlayArea();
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
        const c = hint.command;
        $(`#hand .card[data-card="${c.card}"]`)?.classList.add('recommended');
        c.take.forEach(id => $(isBuildId(id) ? `#table-cards .build[data-build="${id}"]` : `#table-cards > .card[data-card="${id}"]`)?.classList.add('recommended'));
        $(`#actions [data-act="${c.action}"]`)?.classList.add('recommended');
    }

    // 席の要素（自分は自分の欄）
    seatEl(seat) {
        return seat === this.view.you ? $('#me') : $(`.seat[data-seat="${seat}"]`);
    }

    // 配った手札を、左から順に置く。場の札は浮かび上がらせる
    dealIn() {
        if (reducedMotion()) return;
        document.querySelectorAll('#hand .card').forEach((el, i) => {
            el.animate([{ transform: 'translateY(-30px)', opacity: 0 }, { transform: 'none', opacity: 1 }],
                { duration: Motion.ms(260), delay: Motion.ms(i * 70), easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' });
        });
        if (this.display?.dealNo === 1) {
            document.querySelectorAll('#table-cards .card').forEach((el, i) => {
                el.animate([{ transform: 'scale(.6)', opacity: 0 }, { transform: 'none', opacity: 1 }],
                    { duration: Motion.ms(260), delay: Motion.ms(i * 60), easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' });
            });
        }
    }

    bump(el) {
        if (!el || reducedMotion()) return;
        el.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.06)', offset: 0.4 }, { transform: 'scale(1)' }], { duration: Motion.ms(320) });
    }

    banner(text, cls = '') {
        const el = $('#banner');
        el.textContent = text;
        el.className = `banner ${cls}`;
        void el.offsetWidth; // 動きをやり直す
        el.classList.add('show');
        clearTimeout(this.bannerTimer);
        this.bannerTimer = setTimeout(() => el.classList.remove('show'), BANNER_MS);
    }

    // 再生が終わったあと：選んでいた札を、今できることに合わせる。終わっていれば結果を出す
    afterIdle() {
        const canAct = this.canPlay();
        if (!canAct || (this.picked.card && !this.view.hand.includes(this.picked.card))) this.picked = { card: null, take: [] };
        this.renderPlayArea();
        // 自分が操作できるようになったら知らせる
        if (canAct && !this.couldAct) music.play('turn', { delay: 0.15 });
        this.couldAct = canAct;
        if (this.view.phase === 'end' && !$('#result').open) this.showResult({ scores: this.view.players.map(p => p.score), winners: this.view.winners });
    }

    // ---- 描く ----

    render() {
        if (!this.display) return;
        this.renderTop();
        this.renderSeats();
        this.renderTable();
        this.renderMe();
        this.renderHand();
        this.renderActions();
    }

    // 手札・場・操作（選びが変わったときに描き直す）
    renderPlayArea() {
        this.renderTable();
        this.renderHand();
        this.renderActions();
    }

    renderTop() {
        const d = this.display;
        $('#round-info').textContent = d.phase === 'end' ? '結果' : `第${d.round}ラウンド`;
        $('#target-chip').textContent = `目標 ${d.target}点`;
    }

    // 取った札・スペード・A・大カシノ・小カシノの数
    statsHtml(p) {
        return `<span class="stat cards" title="取った札">${p.cards}</span>`
            + `<span class="stat spades" title="取ったスペード">${suitIcon('S')}${p.spades}</span>`
            + `<span class="stat aces" title="取った A">A${p.aces}</span>`
            + (p.big ? `<span class="stat special" title="大カシノ（ダイヤの10）">10${suitIcon('D')}</span>` : '')
            + (p.little ? `<span class="stat special" title="小カシノ（スペードの2）">2${suitIcon('S')}</span>` : '');
    }

    renderSeats() {
        const d = this.display;
        const n = d.players.length;
        const you = this.view.you;
        const others = Array.from({ length: n - 1 }, (_, i) => d.players[(you + 1 + i) % n]);
        $('#seats').innerHTML = others.map(p => {
            const active = d.phase === 'play' && d.turn === p.id;
            const thinking = active ? '<span class="thinking" aria-label="考えています"><i></i><i></i><i></i></span>' : '';
            return `<div class="seat ${active ? 'active' : ''}" data-seat="${p.id}">
                <div class="s-line"><span class="s-name">${escapeHtml(p.name)}</span>${thinking}<span class="s-score">${p.score}点</span></div>
                <div class="s-line stats"><span class="s-count" title="手札">${p.count}</span>${this.statsHtml(p)}</div>
            </div>`;
        }).join('');
    }

    // 場の札と組。手札を選んでいるとき、取れる・組める札を光らせ、そうでない札を暗くする
    renderTable() {
        const d = this.display;
        const playing = this.canPlay();
        const { card, take } = this.picked;
        const options = playing && card ? [...this.captureOpts(card), ...this.buildOpts(card)] : [];
        const reach = this.reachable();
        const n = d.table.length + d.builds.length * 1.6;
        const rows = n <= 6 ? 1 : n <= 12 ? 2 : 3;
        // 札の大きさは .table が決める（段の数と1段の枚数から）
        $('#table').style.setProperty('--rows', rows);
        $('#table').style.setProperty('--per', Math.max(4, Math.ceil(n / rows)));
        const clsOf = (id) => [
            take.includes(id) ? 'picked' : '',
            options.length > 0 && reach.has(id) && !take.includes(id) ? 'cand' : '',
            options.length > 0 && !reach.has(id) && !take.includes(id) ? 'dim' : ''
        ].join(' ');
        const attrs = playing && card ? 'role="button"' : '';
        const ownerOf = (b) => (b.owner === this.view.you ? 'あなた' : d.players[b.owner].name);
        $('#table-cards').innerHTML = d.table.map(c => cardHtml(c, { cls: clsOf(c), attrs })).join('')
            + d.builds.map(b => buildHtml(b, { cls: clsOf(b.id), ownerName: escapeHtml(ownerOf(b)), attrs })).join('');
        $('#deck-chip').textContent = `山札 ${d.deckCount}`;
        let note = '';
        if (d.phase === 'play' && d.turn !== null) note = d.turn === this.view.you ? '' : `<b>${escapeHtml(this.nameOf(d.turn))}</b>の番`;
        if (d.table.length + d.builds.length === 0 && d.phase === 'play') note = note || '場に札がありません';
        // ほかの人の直前の手は、自分が次に出すまで残す（番は、席の枠と下の欄でも分かる）
        if (d.phase === 'play' && this.lastMove) note = `<b>${escapeHtml(this.nameOf(this.lastMove.seat))}</b>：${moveText(this.lastMove)}`;
        $('#field-note').innerHTML = note;
    }

    renderMe() {
        const d = this.display;
        const me = d.players[this.view.you];
        const active = d.phase === 'play' && d.turn === me.id;
        $('#me').className = `me ${active ? 'active' : ''}`;
        $('#me').innerHTML = `<span class="me-name">${escapeHtml(me.name)}</span><span class="stats">${this.statsHtml(me)}</span><span class="s-score">${me.score}点</span>`;
    }

    renderHand() {
        const d = this.display;
        if (!d) return;
        const playing = this.canPlay();
        const cardOf = (card) => {
            const cls = [
                this.picked.card === card ? 'picked' : '',
                playing && this.captureOpts(card).length > 0 ? 'can' : ''
            ].join(' ');
            return cardHtml(card, { cls, attrs: playing ? 'role="button"' : '' });
        };
        $('#hand').className = `hand ${playing ? 'playable' : ''}`;
        $('#hand').innerHTML = d.hand.map(cardOf).join('');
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
        const label = (text, cls = '') => `<span class="act-label ${cls}">${text}</span>`;
        if (this.canPlay()) {
            const { card, take } = this.picked;
            if (!card) {
                const canTake = view.hand.some(c => this.captureOpts(c).length > 0);
                html = label(canTake ? '出す札を選んでください（印の札は取れます）' : '取れる札がありません。出す札を選んで、場に置くか、組を作ります', 'muted');
            } else {
                const captures = this.captureOpts(card);
                const builds = this.buildOpts(card);
                const capture = this.problemOf('capture');
                const build = this.problemOf('build');
                let text;
                let cls = '';
                // 取るか組むか、両方選べるときは、両方を並べる
                const both = (first, second) => `<span>取る：${first}</span><span>組む：${second}</span>`;
                if (take.length === 0) {
                    text = captures.length + builds.length === 0 ? `${rankOf(card)}で取れる札・組める札はありません。場に置きます` : '場の札を選んで「取る」か「組む」。使わないなら「置く」';
                    cls = 'muted';
                } else if (!capture && !build) {
                    text = both(`${rankOf(card)} ＝ ${this.takeText(take)}`, `${buildValueOf(card, take, view.builds)} の組`);
                    cls = 'both';
                } else if (!capture) {
                    text = `取る：${rankOf(card)} ＝ ${this.takeText(take)}`;
                } else if (!build) {
                    text = `組む：${buildValueOf(card, take, view.builds)} の組（${rankOf(card)} ＋ ${this.takeText(take)}）`;
                } else if (captures.length > 0 && builds.length > 0 && capture !== build) {
                    text = both(capture, build);
                    cls = 'both warn';
                } else {
                    text = (captures.length > 0 ? capture : build);
                    cls = 'warn';
                }
                // 取れる札を選んでいる間は、「置く」を目立たせない
                const buttons = [
                    `<button class="btn tiny secondary" data-act="clear" aria-label="選び直す" title="選び直す">×</button>`,
                    captures.length > 0 ? `<button class="btn ${capture ? 'secondary' : 'primary'}" data-act="capture" ${capture ? 'disabled' : ''}>取る</button>` : '',
                    builds.length > 0 ? `<button class="btn secondary" data-act="build" ${build ? 'disabled' : ''}>組む</button>` : '',
                    `<button class="btn ${captures.length > 0 ? 'secondary' : 'primary'}" data-act="trail" ${this.problemOf('trail') ? 'disabled' : ''}>置く</button>`
                ].join('');
                html = `${label(text, cls)}<div class="act-buttons">${buttons}</div>`;
            }
        } else if (this.idle() && view.phase === 'play' && view.turn !== null) {
            html = label(`${escapeHtml(view.players[view.turn].name)}の番`, 'muted');
        }
        $('#actions').innerHTML = html;
        this.markHint();
    }

    // 選んだ場の札・組の数の式（例：3 ＋ 4。組は 9組 と書く）
    takeText(take) {
        return take.map(id => (isBuildId(id) ? `<b>${this.view.builds.find(b => b.id === id).value}</b>の組` : `<b>${valueOf(id)}</b>`)).join(' ＋ ');
    }

    // ---- ダイアログ ----

    showLog() {
        const logs = this.view?.logs ?? [];
        $('#log').innerHTML = logs.map(text => `<li class="${/^第\d+ラウンド$/.test(text) ? 'head' : ''}">${escapeHtml(text)}</li>`).join('');
        $('#log-dialog').showModal();
        $('#log').scrollTop = $('#log').scrollHeight;
    }

    // ラウンドの得点の内訳の表
    breakdownHtml(details, players, you) {
        const head = `<tr><th></th>${players.map((p, i) => `<th class="${i === you ? 'mine' : ''}">${escapeHtml(p.name)}</th>`).join('')}</tr>`;
        const cell = (seat, win, text, pts) => `<td class="${win === seat ? 'win' : ''} ${seat === you ? 'mine' : ''}">${text}${win === seat ? `<i>+${pts}</i>` : ''}</td>`;
        const row = (name, note, cells) => `<tr><th scope="row">${name}<small>${note}</small></th>${cells}</tr>`;
        const seats = players.map((_, i) => i);
        const { cards, spades, big, little, aces, points } = details;
        const rows = [
            row('札の枚数', `一番多い ${POINTS.cards}点`, seats.map(i => cell(i, cards.winner, cards.counts[i], POINTS.cards)).join('')),
            row('スペード', `一番多い ${POINTS.spades}点`, seats.map(i => cell(i, spades.winner, `${suitIcon('S')}${spades.counts[i]}`, POINTS.spades)).join('')),
            row('大カシノ', `ダイヤの10 ${POINTS.big}点`, seats.map(i => cell(i, big, big === i ? `10${suitIcon('D')}` : '－', POINTS.big)).join('')),
            row('小カシノ', `スペードの2 ${POINTS.little}点`, seats.map(i => cell(i, little, little === i ? `2${suitIcon('S')}` : '－', POINTS.little)).join('')),
            row('A', '1枚1点', seats.map(i => `<td class="${aces.counts[i] > 0 ? 'win' : ''} ${i === you ? 'mine' : ''}">${aces.counts[i] > 0 ? `A×${aces.counts[i]}<i>+${aces.counts[i]}</i>` : '－'}</td>`).join(''))
        ];
        const total = `<tr class="total"><th scope="row">今回</th>${seats.map(i => `<td class="${i === you ? 'mine' : ''}"><b>+${points[i]}</b></td>`).join('')}</tr>`;
        return `<table class="breakdown"><thead>${head}</thead><tbody>${rows.join('')}${total}</tbody></table>`;
    }

    showRoundResult(event) {
        const players = this.view.players;
        const you = this.view.you;
        const final = this.queue[0]?.type === 'end';
        $('#round-title').textContent = `第${event.round}ラウンドの結果`;
        $('#round-body').innerHTML = this.breakdownHtml(event.details, players, you);
        $('#round-score').innerHTML = `<span class="muted">合計（目標 ${this.view.target}点）</span> ${players.map((p, i) => `<span class="${i === you ? 'mine' : ''}">${escapeHtml(p.name)} <b>${event.scores[i]}</b></span>`).join('')}`;
        $('#round-note').textContent = '札の枚数とスペードは、同数だとだれにも入りません';
        $('#next-round').textContent = final ? '結果を見る' : '次のラウンドへ';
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
        const players = this.view.players;
        const you = this.view.you;
        const history = this.view.history;
        const youWon = winners.includes(you);
        $('#result-title').textContent = youWon ? (winners.length > 1 ? (winners.length === players.length ? '引き分け' : '同点で勝ち') : 'あなたの勝ち') : `${winners.map(id => players[id].name).join('と')}の勝ち`;
        const order = [...players.keys()].sort((a, b) => scores[b] - scores[a]);
        $('#result-list').innerHTML = order.map(seat => `<li class="${winners.includes(seat) ? 'winner' : ''} ${seat === you ? 'mine' : ''}">
            <span class="r-name">${escapeHtml(players[seat].name)}</span>
            <span class="r-rounds">${history.map(points => `+${points[seat]}`).join(' ')}</span>
            <b class="r-score">${scores[seat]}</b></li>`).join('');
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
