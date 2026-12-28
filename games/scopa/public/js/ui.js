/**
 * 画面（タイトル・ゲーム・ラウンドの結果・最後の結果・履歴・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 届いたイベントを順に再生して見せる（各イベントには、その時点の全員に見せてよい状態が付いている）
 * 自分の手札は、配る・出すのイベントで追いかける（再生の途中では、ビューの手札より遅れている）
 * 席は、自分を下にして、ほかの人を手番の順に左から並べる
 *
 * 手札の1枚を選ぶと、取れる場の札が光る。取れる組み合わせが1つならそのまま選ばれ、複数なら取る札を押して選ぶ
 */

import { MIN_PLAYERS, MAX_PLAYERS, TARGET_CHOICES, normalizeTarget, valueOf, primeOf, SETTEBELLO, SCOPONE_PLAYERS } from './game.js';
import { LEVELS, normalizeLevel, suggest } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { renderHelpPictures } from './help-pictures.js';
import { symbolsSvg, suitIcon, cardHtml } from './art.js';
import { fly, rectOf, reducedMotion } from './animator.js';
import * as Motion from './motion/motion.js';
import { notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'scopa';
const SETTINGS_KEY = 'scopa.settings';
const RULE_NAMES = { scopa: 'スコパ', scopone: 'スコポーネ' };
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3'];
// 再生の間（ミリ秒）
const STEP_MS = { deal: 700, place: 520, capture: 1050, sweep: 900 };
const LEG_MS = 460; // 取るときの、出した札が場へ着くまでの間
const BANNER_MS = 1000;

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const clampCount = (count) => Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, Number(count) || 2));
const sameSet = (a, b) => a.length === b.length && a.every(c => b.includes(c));

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = JSON.parse(localStorage.getItem(key) ?? '{}');
        return { level: normalizeLevel(saved.level), count: clampCount(saved.count), target: normalizeTarget(saved.target), rule: saved.rule === 'scopone' ? 'scopone' : 'scopa' };
    } catch {
        return { level: 'normal', count: 2, target: normalizeTarget(), rule: 'scopa' };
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
        this.picked = { card: null, take: [] }; // 出すために選んだ手札と、取る場の札
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）。部屋の設定で、目標の点と CPU の強さを選ぶ
        this.online = new NetplayLobby({
            title: 'スコパ',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 800,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [
                { key: 'rule', label: 'ルール', options: Object.entries(RULE_NAMES).map(([value, label]) => ({ value, label })) },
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
        const { target, level, rule } = this.settings;
        const count = rule === 'scopone' ? SCOPONE_PLAYERS : this.settings.count;
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, ...CPU_NAMES.slice(0, count - 1).map(name => ({ name, isCPU: true }))];
        this.startGame({ players, options: { target, ...(rule === 'scopone' ? { scopone: true } : {}) }, level });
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
        choose('#rule', 'data-rule', (b) => { this.settings.rule = b.dataset.rule; });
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
        $('#table-cards').addEventListener('click', (event) => {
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
            } else if (button.dataset.act === 'play' && this.canSubmit()) {
                const { card, take } = this.picked;
                this.picked = { card: null, take: [] };
                this.controller?.send({ type: 'play', card, take: [...take] });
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
        const scopone = s.rule === 'scopone';
        $('#rule').innerHTML = Object.entries(RULE_NAMES).map(([key, label]) => segment('rule', key, label, key === s.rule)).join('');
        $('#count').innerHTML = counts.map(n => segment('count', n, `${n}人`, n === (scopone ? SCOPONE_PLAYERS : s.count))).join('');
        document.querySelectorAll('#count button').forEach(b => { b.disabled = scopone && Number(b.dataset.count) !== SCOPONE_PLAYERS; });
        $('#rule-note').hidden = !scopone;
        $('#level').innerHTML = Object.entries(LEVELS).map(([key, label]) => segment('level', key, label, key === s.level)).join('');
        $('#target').innerHTML = TARGET_CHOICES.map(n => segment('target', n, `${n}点`, n === s.target)).join('');
    }

    renderTitleArt() {
        $('#title-art').innerHTML = ['7D', 'AC', 'KS', '3B', 'QD'].map((card, i) => cardHtml(card, { cls: `fan fan-${i}` })).join('');
    }

    // ---- 操作 ----

    idle() {
        return this.queue.length === 0 && this.timer === null && !this.stepping && !this.paused;
    }

    canPlay() {
        const view = this.view;
        return !!view && this.idle() && view.phase === 'play' && view.turn === view.you;
    }

    // card を出したときの、取れる組み合わせ（取れなければ空）
    optionsFor(card) {
        return (this.view?.legal ?? []).filter(m => m.card === card && m.take.length > 0).map(m => m.take);
    }

    // 今の選びと矛盾しない組み合わせ（取る札を選びかけているとき、まだ届く組み合わせ）
    consistentOptions() {
        const { card, take } = this.picked;
        return card ? this.optionsFor(card).filter(option => take.every(c => option.includes(c))) : [];
    }

    canSubmit() {
        const { card, take } = this.picked;
        if (!card || !this.canPlay()) return false;
        const options = this.optionsFor(card);
        return options.length === 0 ? take.length === 0 : options.some(option => sameSet(option, take));
    }

    pickHand(card) {
        if (!this.canPlay() || !this.view.hand.includes(card)) return;
        if (this.picked.card === card) {
            music.play('cancel');
            this.picked = { card: null, take: [] };
        } else {
            music.play('select');
            const options = this.optionsFor(card);
            this.picked = { card, take: options.length === 1 ? [...options[0]] : [] }; // 取れる組み合わせが1つなら、そのまま選ぶ
        }
        this.renderPlayArea();
    }

    pickTable(card) {
        if (!this.canPlay()) return;
        if (!this.picked.card) {
            music.play('error');
            this.toast('先に、出す手札を選んでください');
            return;
        }
        const options = this.optionsFor(this.picked.card);
        if (options.length === 0) return;
        const take = this.picked.take;
        const i = take.indexOf(card);
        if (i >= 0) {
            music.play('cancel');
            take.splice(i, 1);
        } else if (this.consistentOptions().some(option => option.includes(card))) {
            music.play('select');
            take.push(card);
        } else {
            music.play('error');
            this.toast(options.some(option => option.includes(card)) ? 'その札とは、いっしょに取れません' : 'その札は取れません');
            return;
        }
        this.renderPlayArea();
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

    // 場の札の、今の画面での位置
    tableRects(cards) {
        return cards.map(c => rectOf($(`#table-cards .card[data-card="${c}"]`)));
    }

    // イベントを display に当てて描く。次までの間（ミリ秒）を返す。null なら止める
    step(event) {
        const you = this.view.you;
        this.playSound(event);
        switch (event.type) {
        case 'deal':
            this.display = this.withState(event, { hand: event.hand });
            this.picked = { card: null, take: [] };
            this.render();
            this.dealIn();
            if (event.dealNo === 1) this.toast(`第${event.round}ラウンド`);
            return STEP_MS.deal;
        case 'play': {
            const mine = event.seat === you;
            const from = mine ? rectOf($(`#hand .card[data-card="${event.card}"]`)) : rectOf(this.seatEl(event.seat));
            const old = this.tableRects(event.take);
            const hand = mine ? this.display.hand.filter(c => c !== event.card) : this.display.hand;
            this.display = this.withState(event, { hand });
            if (mine) this.picked = { card: null, take: [] };
            this.render();
            if (event.take.length === 0) {
                const target = $(`#table-cards .card[data-card="${event.card}"]`);
                fly(cardHtml(event.card), from, rectOf(target), { hide: target, size: rectOf(target) });
                return STEP_MS.place;
            }
            // 出した札が場の札のところへ着いてから、まとめて取った人の席へ飛ばす
            const to = rectOf(this.seatEl(event.seat));
            fly(cardHtml(event.card), from, old[0], { size: old[0] });
            event.take.forEach((c, i) => fly(cardHtml(c), old[i], to, { delay: LEG_MS }));
            const played = old[0];
            setTimeout(() => fly(cardHtml(event.card), played, to, { size: played }), Motion.ms(LEG_MS));
            if (event.scopa) this.banner(event.seat === you ? 'スコパ！' : 'のスコパ！', 'scopa', event.seat === you ? '' : this.view.players[event.seat].name);
            else if (event.card === SETTEBELLO || event.take.includes(SETTEBELLO)) this.banner('セッテベッロ', 'sette');
            this.bump(this.seatEl(event.seat));
            return STEP_MS.capture + (event.scopa || event.take.includes(SETTEBELLO) || event.card === SETTEBELLO ? 300 : 0);
        }
        case 'sweep': {
            const old = this.tableRects(this.display.table);
            this.display = this.withState(event);
            this.render();
            const to = rectOf(this.seatEl(event.seat));
            event.cards.forEach((c, i) => fly(cardHtml(c), old[i], to, { delay: i * 40 }));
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
            music.play(event.take.length > 0 ? 'capture' : 'place');
            if (event.scopa) music.play('gain', { delay: 0.2 });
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
        c.take.forEach(card => $(`#table-cards .card[data-card="${card}"]`)?.classList.add('recommended'));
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

    // who：前に添える名前。長いときは名前のほうを省略記号で縮める
    banner(text, cls = '', who = '') {
        const el = $('#banner');
        el.textContent = text;
        if (who) {
            const name = document.createElement('span');
            name.className = 'banner-who';
            name.textContent = who;
            el.prepend(name);
        }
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

    // 取った札・コイン・スコパ・セッテベッロの数
    statsHtml(p) {
        return `<span class="stat cards" title="取った札">${p.cards}</span>`
            + `<span class="stat coins" title="取ったコイン">${suitIcon('D')}${p.coins}</span>`
            + `<span class="stat scopes" title="スコパ">★${p.scopes}</span>`
            + (p.settebello ? `<span class="stat sette" title="セッテベッロ（コインの7）">7${suitIcon('D')}</span>` : '');
    }

    // スコポーネの組の呼び方（自分の組・相手の組。観戦者には A組・B組）
    teamLabel(team) {
        const you = this.view.you;
        return you === null ? `${team === 0 ? 'A' : 'B'}組` : team === you % 2 ? 'あなたの組' : '相手の組';
    }

    // 席の名前に添える、味方か相手かの印
    mateTag(seat) {
        const d = this.display;
        const you = this.view.you;
        if (!d.scopone) return '';
        const text = you === null ? (seat % 2 === 0 ? 'A' : 'B') : seat % 2 === you % 2 ? '味方' : '敵';
        return `<span class="mate${you !== null && seat % 2 === you % 2 ? ' ally' : ''}">${text}</span>`;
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
                <div class="s-line">${this.mateTag(p.id)}<span class="s-name">${escapeHtml(p.name)}</span>${thinking}<span class="s-score">${p.score}点</span></div>
                <div class="s-line stats"><span class="s-count" title="手札">${p.count}</span>${this.statsHtml(p)}</div>
            </div>`;
        }).join('');
    }

    // 場の札。手札を選んでいるとき、取れる札を光らせ、取れない札を暗くする
    renderTable() {
        const d = this.display;
        const playing = this.canPlay();
        const { card, take } = this.picked;
        const options = playing && card ? this.optionsFor(card) : [];
        const reach = new Set(this.consistentOptions().flat());
        const n = d.table.length;
        const rows = n <= 6 ? 1 : n <= 12 ? 2 : 3;
        // 札の大きさは .table が決める（段の数と1段の枚数から）
        $('#table').style.setProperty('--rows', rows);
        $('#table').style.setProperty('--per', Math.max(4, Math.ceil(n / rows)));
        $('#table-cards').innerHTML = d.table.map(c => {
            const cls = [
                take.includes(c) ? 'picked' : '',
                options.length > 0 && reach.has(c) && !take.includes(c) ? 'cand' : '',
                options.length > 0 && !reach.has(c) && !take.includes(c) ? 'dim' : ''
            ].join(' ');
            return cardHtml(c, { cls, attrs: playing && card ? 'role="button"' : '' });
        }).join('');
        $('#deck-chip').textContent = `山札 ${d.deckCount}`;
        let note = '';
        if (d.phase === 'play' && d.turn !== null) note = d.turn === this.view.you ? '' : `<b>${escapeHtml(this.nameOf(d.turn))}</b>の番`;
        if (n === 0 && d.phase === 'play') note = note || '場に札がありません';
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
                playing && this.optionsFor(card).length > 0 ? 'can' : ''
            ].join(' ');
            return cardHtml(card, { cls, attrs: playing ? 'role="button"' : '' });
        };
        $('#hand').className = `hand ${playing ? 'playable' : ''} ${d.scopone ? 'many' : ''}`;
        $('#hand').innerHTML = d.hand.map(cardOf).join('');
    }

    // 選んだ札と取る札の式（例：7 ＝ 3 ＋ 4）
    equation(card, take) {
        return `<b class="eq-card">${valueOf(card)}</b> ＝ ${take.map(c => `<b>${valueOf(c)}</b>`).join(' ＋ ')}`;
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
            const { card, take } = this.picked;
            if (!card) {
                const canTake = view.hand.some(c => this.optionsFor(c).length > 0);
                html = label(canTake ? '出す札を選んでください（印の札は取れます）' : '取れる札がありません。出す札を選んで、場に置きます', 'muted');
            } else {
                const options = this.optionsFor(card);
                let text;
                let cls = '';
                if (options.length === 0) {
                    text = `${valueOf(card)}は取れる札がないので、場に置きます`;
                } else if (take.length === 0) {
                    text = `取る札を選んでください（${options.length}通り）`;
                    cls = 'muted';
                } else if (this.canSubmit()) {
                    text = this.equation(card, take);
                } else {
                    text = `${valueOf(card)} になる札を選んでください（今は ${take.reduce((s, c) => s + valueOf(c), 0)}）`;
                    cls = 'warn';
                }
                const ready = this.canSubmit();
                html = `${label(text, cls)}<div class="act-buttons">
                    <button class="btn secondary" data-act="clear">選び直す</button>
                    <button class="btn primary" data-act="play" ${ready ? '' : 'disabled'}>${options.length > 0 ? '取る' : '置く'}</button></div>`;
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
        // スコポーネは、組ごとの表にする
        if (details.teams) {
            players = [0, 1].map(team => ({ name: this.teamLabel(team) }));
            you = you === null ? null : you % 2;
        }
        const head = `<tr><th></th>${players.map((p, i) => `<th class="${i === you ? 'mine' : ''}">${escapeHtml(p.name)}</th>`).join('')}</tr>`;
        const cell = (seat, win, text) => `<td class="${win === seat ? 'win' : ''} ${seat === you ? 'mine' : ''}">${text}${win === seat ? '<i>+1</i>' : ''}</td>`;
        const row = (name, note, cells) => `<tr><th scope="row">${name}<small>${note}</small></th>${cells}</tr>`;
        const seats = players.map((_, i) => i);
        const { cards, coins, settebello, prime, scopes, points } = details;
        const rows = [
            row('カード', '一番多い', seats.map(i => cell(i, cards.winner, cards.counts[i])).join('')),
            row('コイン', '一番多い', seats.map(i => cell(i, coins.winner, `${suitIcon('D')}${coins.counts[i]}`)).join('')),
            row('セッテベッロ', 'コインの7', seats.map(i => cell(i, settebello, settebello === i ? `7${suitIcon('D')}` : '－')).join('')),
            row('プリミエラ', '一番大きい', seats.map(i => cell(i, prime.winner, prime.totals[i] === null
                ? '<span class="none">不成立</span>'
                : `${prime.totals[i]}<small class="prime-parts">${prime.best[i].map(primeOf).join('・')}</small>`)).join('')),
            row('スコパ', '1回1点', seats.map(i => `<td class="${scopes[i] > 0 ? 'win' : ''} ${i === you ? 'mine' : ''}">${scopes[i] > 0 ? `★${scopes[i]}<i>+${scopes[i]}</i>` : '－'}</td>`).join(''))
        ];
        const total = `<tr class="total"><th scope="row">今回</th>${seats.map(i => `<td class="${i === you ? 'mine' : ''}"><b>+${points[i]}</b></td>`).join('')}</tr>`;
        return `<table class="breakdown"><thead>${head}</thead><tbody>${rows.join('')}${total}</tbody></table>`;
    }

    // ラウンド後の合計の並び。スコポーネは組ごと
    totalsHtml({ scores, details }) {
        const you = this.view.you;
        const span = (label, score, mine) => `<span class="${mine ? 'mine' : ''}">${escapeHtml(label)} <b>${score}</b></span>`;
        if (details.teams) return [0, 1].map(team => span(this.teamLabel(team), scores[team], you !== null && you % 2 === team)).join('');
        return this.view.players.map((p, i) => span(p.name, scores[i], i === you)).join('');
    }

    showRoundResult(event) {
        const players = this.view.players;
        const you = this.view.you;
        const final = this.queue[0]?.type === 'end';
        $('#round-title').textContent = `第${event.round}ラウンドの結果`;
        $('#round-body').innerHTML = this.breakdownHtml(event.details, players, you);
        $('#round-score').innerHTML = `<span class="muted">合計（目標 ${this.view.target}点）</span> ${this.totalsHtml(event)}`;
        $('#round-note').textContent = '同数・同点の項目は、だれにも点が入りません';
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
        const team = this.view.scopone && winners.length === 2;
        $('#result-title').textContent = team ? `${this.teamLabel(winners[0] % 2)}の勝ち`
            : youWon ? (winners.length > 1 ? (winners.length === players.length ? '引き分け' : '同点で勝ち') : 'あなたの勝ち') : `${winners.map(id => players[id].name).join('と')}の勝ち`;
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
