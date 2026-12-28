/**
 * 画面（タイトル・ゲーム・ラウンドの結果・最後の結果・履歴・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 届いたイベントを順に再生して見せる（各イベントには、その時点の全員に見せてよい状態が付いている）
 * 自分の手札は、配る・出すのイベントで追いかける（再生の途中では、ビューの手札より遅れている）
 * 席は、自分を下にして、ほかの人を手番の順に左から並べる
 *
 * 手札の1枚を選んで、「出す」を押す。場のいちばん上と同じランクの札と J は、場を取れるので「取れる」の印を付ける
 */

import { MIN_PLAYERS, MAX_PLAYERS, TARGET_CHOICES, normalizeTarget, targetLabel, rankOf, isJack, captures, pishtiPoints, cardPoints, POINTS } from './game.js';
import { LEVELS, normalizeLevel, suggest } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { renderHelpPictures } from './help-pictures.js';
import { symbolsSvg, suitIcon, cardHtml, backHtml } from './art.js';
import { fly, rectOf, reducedMotion } from './animator.js';
import * as Motion from './motion/motion.js';
import { notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'pishti';
const SETTINGS_KEY = 'pishti.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3'];
// 再生の間（ミリ秒）
const STEP_MS = { deal: 700, place: 520, capture: 1050, sweep: 900 };
const LEG_MS = 460; // 取るときの、出した札が場へ着くまでの間
const BANNER_MS = 1100;

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const clampCount = (count) => Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, Number(count) || 2));
const targetText = (target) => (target === 0 ? '1ラウンドだけ' : `目標 ${target}点`);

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
        this.picked = null;     // 出すために選んだ手札
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）。部屋の設定で、目標の点と CPU の強さを選ぶ
        this.online = new NetplayLobby({
            title: 'ピシュティ',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 800,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [
                { key: 'target', label: '目標点', options: TARGET_CHOICES.map(n => ({ value: String(n), label: targetLabel(n) })) },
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
        this.picked = null;
        this.queue = [];
        this.paused = false;
        this.couldAct = false;
        this.display = null;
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
        this.resultClosed = false;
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
            if (card) this.pickHand(card.dataset.card);
        });
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (!button || button.disabled) return;
            if (button.dataset.act === 'clear') {
                music.play('cancel');
                this.picked = null;
                this.renderPlayArea();
            } else {
                this.submit();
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
        $('#target').innerHTML = TARGET_CHOICES.map(n => segment('target', n, targetLabel(n), n === s.target)).join('');
    }

    renderTitleArt() {
        $('#title-art').innerHTML = ['AS', '10D', 'JH', '2C', 'JS'].map((card, i) => cardHtml(card, { cls: `fan fan-${i}` })).join('');
    }

    // ---- 操作 ----

    idle() {
        return this.queue.length === 0 && this.timer === null && !this.stepping && !this.paused;
    }

    canPlay() {
        const view = this.view;
        return !!view && this.idle() && view.phase === 'play' && view.turn === view.you;
    }

    pickHand(card) {
        if (!this.canPlay() || !this.view.hand.includes(card)) return;
        if (this.picked === card) {
            music.play('cancel');
            this.picked = null;
        } else {
            music.play('select');
            this.picked = card;
        }
        this.renderPlayArea();
    }

    submit() {
        if (!this.canPlay() || !this.picked) return;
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

    // 場の、今の画面での位置（いちばん上の札があればその札）
    pileRect() {
        return rectOf($('#pile .card.top')) ?? rectOf($('#pile'));
    }

    // イベントを display に当てて描く。次までの間（ミリ秒）を返す。null なら止める
    step(event) {
        const you = this.view.you;
        this.playSound(event);
        switch (event.type) {
        case 'deal':
            this.display = this.withState(event, { hand: event.hand });
            this.picked = null;
            this.render();
            this.dealIn();
            if (event.dealNo === 1) this.toast(`第${event.round}ラウンド`);
            return STEP_MS.deal;
        case 'play': {
            const mine = event.seat === you;
            const from = mine ? rectOf($(`#hand .card[data-card="${event.card}"]`)) : rectOf(this.seatEl(event.seat));
            const pile = this.pileRect();
            const hand = mine ? this.display.hand.filter(c => c !== event.card) : this.display.hand;
            this.display = this.withState(event, { hand });
            if (mine) this.picked = null;
            this.render();
            if (!event.capture) {
                const target = $('#pile .card.top');
                fly(cardHtml(event.card), from, rectOf(target), { hide: target, size: rectOf(target) });
                return STEP_MS.place;
            }
            // 出した札が場のところへ着いてから、場の札をまとめて取った人の席へ飛ばす
            const to = rectOf(this.seatEl(event.seat));
            const at = pile ?? rectOf($('#pile'));
            fly(cardHtml(event.card), from, at, { size: at });
            if (event.before) fly(cardHtml(event.before), at, to, { delay: LEG_MS, size: at });
            if (event.taken > 1) fly(backHtml(), at, to, { delay: LEG_MS + 70, size: at });
            if (at) setTimeout(() => fly(cardHtml(event.card), at, to, { size: at }), Motion.ms(LEG_MS));
            if (event.pishti > 0) this.banner(event.pishti >= POINTS.jackPishti ? 'ジャック・ピシュティ！' : 'ピシュティ！', 'big');
            else if (isJack(event.card)) this.banner('ジャックで取る', 'little');
            this.bump(this.seatEl(event.seat));
            return STEP_MS.capture + (event.pishti > 0 ? 400 : 0);
        }
        case 'sweep': {
            const at = this.pileRect();
            this.display = this.withState(event);
            this.render();
            const to = rectOf(this.seatEl(event.seat));
            fly(backHtml(), at, to, { size: at });
            this.toast(`${this.nameOf(event.seat)}が、場に残った札${event.count}枚を取りました`);
            return STEP_MS.sweep;
        }
        case 'roundEnd':
            this.display = this.withState(event, { hand: [] });
            this.picked = null;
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
            if (event.seat !== you) return music.play(event.pishti > 0 ? 'gain' : 'notify');
            music.play(event.capture ? 'capture' : 'place');
            if (event.pishti > 0) music.play('gain', { delay: 0.2 });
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
        this.picked = command.card;
        this.renderPlayArea();
    }

    // おすすめの札と「出す」のボタンに .recommended を付ける。盤面が進んだら消す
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
            document.querySelectorAll('#pile .card').forEach((el, i) => {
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
        if (!canAct || (this.picked && !this.view.hand.includes(this.picked))) this.picked = null;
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
        this.renderPile();
        this.renderMe();
        this.renderHand();
        this.renderActions();
    }

    // 手札・操作（選びが変わったときに描き直す）
    renderPlayArea() {
        this.renderHand();
        this.renderActions();
    }

    renderTop() {
        const d = this.display;
        $('#round-info').textContent = d.phase === 'end' ? '結果' : `第${d.round}ラウンド`;
        $('#target-chip').textContent = targetText(d.target);
    }

    // 取った札の数・見えている点札の点・ピシュティの回数
    statsHtml(p) {
        const pts = p.aces * POINTS.ace + p.jacks * POINTS.jack + (p.twoClubs ? POINTS.twoClubs : 0) + (p.tenDiamonds ? POINTS.tenDiamonds : 0);
        return `<span class="stat cards" title="取った札">${p.cards}</span>`
            + `<span class="stat star" title="取った点札（A・J・クラブの2・ダイヤの10）の点">点札${pts}</span>`
            + (p.pishti > 0 ? `<span class="stat special" title="ピシュティの回数">ピシュティ×${p.pishti}</span>` : '');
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

    // 場：いちばん上の札だけを表にして、下に伏せた札を重ねる。見えている札の点と枚数も出す
    renderPile() {
        const d = this.display;
        const n = d.pileCount;
        const backs = Math.min(3, Math.max(0, n - 1));
        $('#pile').innerHTML = n === 0
            ? '<div class="pile-empty">場は空</div>'
            : `<div class="pile-stack" style="--back:${backs}">${Array.from({ length: backs }, (_, i) => `<div class="card back under" style="--i:${i + 1}"></div>`).join('')}${cardHtml(d.top, { cls: 'top' })}</div>`;
        $('#deck-chip').textContent = `山札 ${d.deckCount}`;
        const shown = d.pileKnown.reduce((s, c) => s + cardPoints(c), 0);
        $('#pile-chip').innerHTML = n === 0 ? '' : `場 <b>${n}</b>枚${shown > 0 ? `・見えている点札 <b>${shown}</b>点` : ''}`;
        let note = '';
        if (d.phase === 'play' && d.turn !== null) note = d.turn === this.view.you ? '' : `<b>${escapeHtml(this.nameOf(d.turn))}</b>の番`;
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
            const takes = playing && captures(card, d.top);
            const cls = [
                this.picked === card ? 'picked' : '',
                takes ? 'can' : '',
                takes && pishtiPoints(card, d.top, d.pileCount) > 0 ? 'pishti' : ''
            ].join(' ');
            return cardHtml(card, { cls, attrs: playing ? 'role="button"' : '' });
        };
        $('#hand').className = `hand ${playing ? 'playable' : ''}`;
        $('#hand').innerHTML = d.hand.map(cardOf).join('');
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
        let html = '';
        const label = (text, cls = '') => `<span class="act-label ${cls}">${text}</span>`;
        if (this.canPlay()) {
            const card = this.picked;
            if (!card) {
                const canTake = view.hand.some(c => captures(c, view.top));
                html = label(canTake ? '出す札を選んでください（印の札は、場を取れます）' : '場を取れる札がありません。出す札を選んでください', 'muted');
            } else {
                const takes = captures(card, view.top);
                const pts = pishtiPoints(card, view.top, view.pileCount);
                let text;
                let cls = '';
                if (takes && pts > 0) text = `<b>ピシュティ！</b>${pts}点（場の1枚を取ります）`;
                else if (takes) text = `場の<b>${view.pileCount}</b>枚を取ります${isJack(card) && rankOf(view.top) !== 'J' ? '（J は、どんな札でも取れる）' : ''}`;
                else {
                    text = view.pileCount === 0 ? '場に出します（取るものはありません）' : `${rankOf(view.top)} と違うので、場に重ねます`;
                    cls = 'muted';
                }
                html = `${label(text, cls)}<div class="act-buttons">`
                    + `<button class="btn tiny secondary" data-act="clear" aria-label="選び直す" title="選び直す">×</button>`
                    + `<button class="btn primary" data-act="play">出す</button></div>`;
            }
        } else if (this.idle() && view.phase === 'play' && view.turn !== null) {
            html = label(`${escapeHtml(view.players[view.turn].name)}の番`, 'muted');
        }
        $('#actions').innerHTML = html;
        this.markHint();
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
        const countCell = (seat, count, each, text) => `<td class="${count > 0 ? 'win' : ''} ${seat === you ? 'mine' : ''}">${count > 0 ? `${text}×${count}<i>+${count * each}</i>` : '－'}</td>`;
        const row = (name, note, cells) => `<tr><th scope="row">${name}<small>${note}</small></th>${cells}</tr>`;
        const seats = players.map((_, i) => i);
        const { cards, aces, jacks, twoClubs, tenDiamonds, pishti, points } = details;
        const rows = [
            row('札の枚数', `一番多い ${POINTS.cards}点`, seats.map(i => cell(i, cards.winner, cards.counts[i], POINTS.cards)).join('')),
            row('クラブの2', `${POINTS.twoClubs}点`, seats.map(i => cell(i, twoClubs, twoClubs === i ? `2${suitIcon('C')}` : '－', POINTS.twoClubs)).join('')),
            row('ダイヤの10', `${POINTS.tenDiamonds}点`, seats.map(i => cell(i, tenDiamonds, tenDiamonds === i ? `10${suitIcon('D')}` : '－', POINTS.tenDiamonds)).join('')),
            row('A', `1枚${POINTS.ace}点`, seats.map(i => countCell(i, aces.counts[i], POINTS.ace, 'A')).join('')),
            row('J', `1枚${POINTS.jack}点`, seats.map(i => countCell(i, jacks.counts[i], POINTS.jack, 'J')).join('')),
            row('ピシュティ', `${POINTS.pishti}点`, seats.map(i => countCell(i, pishti.normal[i], POINTS.pishti, 'P')).join('')),
            row('J ピシュティ', `${POINTS.jackPishti}点`, seats.map(i => countCell(i, pishti.jack[i], POINTS.jackPishti, 'P')).join(''))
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
        $('#round-score').innerHTML = `<span class="muted">合計（${targetText(this.view.target)}）</span> ${players.map((p, i) => `<span class="${i === you ? 'mine' : ''}">${escapeHtml(p.name)} <b>${event.scores[i]}</b></span>`).join('')}`;
        $('#round-note').textContent = '札の枚数は、同数だとだれにも入りません';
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
        this.recordLocalResult(this.view);
        if ($('#result').open || this.resultClosed) return;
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
