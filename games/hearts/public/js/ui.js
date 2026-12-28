/**
 * 画面（タイトル・ゲーム・ラウンドの結果・最後の結果・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 届いたイベントを順に再生して見せる（各イベントには、その時点の全員に見せてよい状態が付いている）
 * 自分の手札は、配る・渡す・出すのイベントで追いかける（再生の途中では、ビューの手札より遅れている）
 * 席は、自分を下にして、時計回りに 左 → 上 → 右 と並べる
 */

import { suitOf, QUEEN, END_SCORE, PASS_COUNT, PASS_COUNTS, MOON_RULES, PLAYERS, partnerOf, teamTotals } from './game.js';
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
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'hearts';
const SETTINGS_KEY = 'hearts.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3'];
const POSITIONS = ['bottom', 'left', 'top', 'right'];
const DIRECTIONS = { 1: '左', 3: '右', 2: '向かい', 0: null };
// 再生の間（ミリ秒）
const STEP_MS = { deal: 550, exchange: 950, play: 400, trick: 750, sweep: 520 };

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = loadJson(key, {});
        return {
            level: normalizeLevel(saved.level), team: saved.team === true,
            passCount: PASS_COUNTS.includes(saved.passCount) ? saved.passCount : PASS_COUNT,
            moon: MOON_RULES.includes(saved.moon) ? saved.moon : 'add',
            jack: saved.jack === true
        };
    } catch {
        return { level: 'normal', team: false, passCount: PASS_COUNT, moon: 'add', jack: false };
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
        this.paused = false;    // ラウンドの結果を見ている間は、再生を止める
        this.lastSeq = 0;
        this.picked = null;     // 出すために選んだ札
        this.passPick = [];     // 渡すために選んだ札
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'ハーツ',
            game: 'hearts',
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 700,
            minPlayers: PLAYERS,
            maxPlayers: PLAYERS,
            settings: [
                { key: 'team', label: '対戦の形', options: [{ value: 'solo', label: '個人戦' }, { value: 'team', label: 'チーム戦（向かいが味方）' }] },
                { key: 'pass', label: '渡す枚数', options: [...PASS_COUNTS].reverse().map(n => ({ value: String(n), label: n ? `${n}枚` : 'なし' })) },
                { key: 'moon', label: '全部取ったら', options: [{ value: 'add', label: 'ほかの人に+26' }, { value: 'subtract', label: '自分が−26' }] },
                { key: 'jack', label: 'ダイヤのJ', options: [{ value: 'off', label: 'ふつうの札' }, { value: 'on', label: '取ると−10点' }] },
                cpuLevelSetting()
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
        this.renderHelpPictures();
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
        this.passPick = [];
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
        const { team, passCount, moon, jack, level } = this.settings;
        this.startGame({ players, options: { ...(team ? { team } : {}), ...(passCount !== PASS_COUNT ? { passCount } : {}), ...(moon !== 'add' ? { moon } : {}), ...(jack ? { jack } : {}) }, level });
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
        ['#round-result', '#result'].forEach(id => { if ($(id).open) $(id).close(); });
    }

    // ---- 固定の部品 ----

    bindStatic() {
        $('#team').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-team]');
            if (!button) return;
            this.settings.team = button.dataset.team === 'team';
            saveSettings(this.settings);
            this.renderSetup();
        });
        $('#pass-count').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-pass]');
            if (!button) return;
            this.settings.passCount = Number(button.dataset.pass);
            saveSettings(this.settings);
            this.renderSetup();
        });
        $('#moon').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-moon]');
            if (!button) return;
            this.settings.moon = button.dataset.moon;
            saveSettings(this.settings);
            this.renderSetup();
        });
        $('#jack').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-jack]');
            if (!button) return;
            this.settings.jack = button.dataset.jack === 'on';
            saveSettings(this.settings);
            this.renderSetup();
        });
        $('#level').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-level]');
            if (!button) return;
            this.settings.level = button.dataset.level;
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
            if (card) this.pickCard(card.dataset.card);
        });
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (!button || button.disabled) return;
            if (button.dataset.act === 'pass' && this.canPass() && this.passPick.length === this.passSize()) {
                const cards = this.passPick;
                this.passPick = [];
                this.controller?.send({ type: 'pass', cards });
            }
            if (button.dataset.act === 'play' && this.canPlay() && this.picked) this.playPicked();
        });

        // 長押しでメニューが出ないようにする
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    renderSetup() {
        const choice = (name, value, key, label) => `<button data-${name}="${value}" role="radio" aria-checked="${value === key}" class="${value === key ? 'on' : ''}">${label}</button>`;
        $('#pass-count').innerHTML = [3, 2, 1, 0].map(n => choice('pass', n, this.settings.passCount, n ? `${n}枚` : 'なし')).join('');
        const jack = this.settings.jack ? 'on' : 'off';
        $('#jack').innerHTML = choice('jack', 'off', jack, 'なし') + choice('jack', 'on', jack, '−10点');
        $('#moon').innerHTML = choice('moon', 'add', this.settings.moon, '相手+26') + choice('moon', 'subtract', this.settings.moon, '自分−26');
        $('#level').innerHTML = Object.entries(LEVELS).map(([key, label]) =>
            `<button data-level="${key}" role="radio" aria-checked="${key === this.settings.level}" class="${key === this.settings.level ? 'on' : ''}">${label}</button>`).join('');
        const team = this.settings.team ? 'team' : 'solo';
        $('#team').innerHTML = [['solo', '個人戦'], ['team', 'チーム戦']].map(([key, label]) =>
            `<button data-team="${key}" role="radio" aria-checked="${key === team}" class="${key === team ? 'on' : ''}">${label}</button>`).join('');
    }

    renderTitleArt() {
        $('#title-art').innerHTML = ['AH', 'KH', 'QS', 'JH', 'TH'].map((card, i) => cardHtml(card, { cls: `fan fan-${i}` })).join('');
    }

    renderHelpPictures() {
        $('#help-points').innerHTML = `<div class="mini-row">${cardHtml('7H')}<span class="mini-pts">1点</span>${cardHtml(QUEEN)}<span class="mini-pts">13点</span></div>`;
        renderScenes($('#help'));
    }

    // ---- 操作 ----

    idle() {
        return this.queue.length === 0 && this.timer === null && !this.stepping && !this.paused;
    }

    // この対局で渡す枚数
    passSize() {
        return this.view?.passCount ?? PASS_COUNT;
    }

    canPass() {
        const view = this.view;
        return !!view && this.idle() && view.phase === 'pass' && view.myPass === null;
    }

    canPlay() {
        const view = this.view;
        return !!view && this.idle() && view.phase === 'play' && view.turn === view.you;
    }

    pickCard(card) {
        if (this.canPass()) {
            const i = this.passPick.indexOf(card);
            music.play(i >= 0 ? 'cancel' : 'select');
            if (i >= 0) this.passPick.splice(i, 1);
            else if (this.passPick.length < this.passSize()) this.passPick.push(card);
            else this.passPick = [...this.passPick.slice(1), card]; // 枚数を超えて押したら、一番前に選んだ札と入れ替える
            this.renderHand();
            this.renderActions();
            return;
        }
        if (!this.canPlay()) return;
        if (!this.view.legal.includes(card)) {
            music.play('error');
            this.toast(this.illegalReason(card));
            return;
        }
        // 選んだ札をもう一度押したら出す
        if (this.picked === card) return this.playPicked();
        music.play('select');
        this.picked = card;
        this.renderHand();
        this.renderActions();
    }

    // 出せない理由（ルールの言葉で短く）
    illegalReason(card) {
        const view = this.view;
        if (view.trick.length === 0) return view.trickNo === 1 ? 'クラブの2から始めます' : 'ハートはまだ割れていません';
        const suit = suitOf(view.trick[0].card);
        if (suitOf(card) !== suit && view.hand.some(c => suitOf(c) === suit)) return '出されたスートを出します';
        return '最初のトリックでは失点の札を出せません';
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
        return { ...structuredClone(view), received: this.display?.round === view.round ? this.display.received ?? [] : [], winner: null };
    }

    // イベントの状態に、画面で追いかける自分の手札などを足す
    withState(event, change = {}) {
        return { ...structuredClone(event.state), you: this.view.you, hand: this.display.hand, received: this.display.received ?? [], winner: null, ...change };
    }

    // イベントを display に当てて描く。次までの間（ミリ秒）を返す。null なら止める
    step(event) {
        const you = this.view.you;
        this.playSound(event);
        switch (event.type) {
        case 'deal':
            this.display = this.withState(event, { hand: event.hand, received: [] });
            this.passPick = [];
            this.render();
            this.dealIn();
            return STEP_MS.deal;
        case 'passReady':
            this.display.players[event.seat].passed = true;
            this.renderSeats();
            return 0;
        case 'exchange': {
            // 渡した札は相手の席へ飛び、もらった札は相手の席から手札へ入る
            const to = this.seatEl((you + event.offset) % 4);
            const from = this.seatEl((you + 4 - event.offset) % 4);
            const sentRects = event.sent.map(c => rectOf($(`#hand .card[data-card="${c}"]`)));
            this.display = this.withState(event, { hand: event.hand, received: event.received });
            this.render();
            event.sent.forEach((c, i) => fly(cardHtml(c), sentRects[i], rectOf(to), { delay: i * 60 }));
            event.received.forEach((c, i) => {
                const target = $(`#hand .card[data-card="${c}"]`);
                fly(cardHtml(c), rectOf(from), rectOf(target), { delay: 360 + i * 60, hide: target, size: rectOf(target) });
            });
            return STEP_MS.exchange;
        }
        case 'lead':
            this.display = this.withState(event);
            this.render();
            return 0;
        case 'play': {
            const from = event.seat === you ? rectOf($(`#hand .card[data-card="${event.card}"]`)) : rectOf(this.seatEl(event.seat));
            const hand = event.seat === you ? this.display.hand.filter(c => c !== event.card) : this.display.hand;
            this.display = this.withState(event, { hand });
            this.render();
            const target = $(`#trick .card[data-card="${event.card}"]`);
            fly(cardHtml(event.card), from, rectOf(target), { hide: target, size: rectOf(target) });
            if (event.breaks) this.toast('ハートが割れました');
            return STEP_MS.play;
        }
        case 'trick':
            // 4枚を見せたまま、取る札を光らせる。続けて取った人へ集める
            this.display.winner = event.cards.find(t => t.seat === event.winner).card;
            this.renderTrick();
            this.queue.unshift({ type: 'sweep', winner: event.winner, state: event.state });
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
        case 'roundEnd':
            this.display = this.withState(event, { hand: [] });
            this.render();
            if (this.queue[0]?.type === 'end') {
                this.lastRound = event; // 最後の回の点は、終わりの画面に添える
                return 0;
            }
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

    // 出来事の音。自分の札は置く、ほかの人の札は notify。取ったトリックに失点があれば pay
    playSound(event) {
        const you = this.view.you;
        switch (event.type) {
        case 'deal': return music.play('shuffle');
        case 'exchange': return music.play('draw');
        case 'play': return music.play(event.seat === you ? 'place' : 'notify');
        case 'trick':
            if (event.winner === you) music.play(event.points > 0 ? 'pay' : 'capture', { delay: 0.15 });
            return;
        case 'roundEnd': return music.play('notify');
        case 'end': return music.play(event.winners.includes(you) ? 'win' : 'lose');
        }
    }

    // ---- ヒント ----

    // おすすめの印は読み上げに伝わらないので、文でも知らせる（画面には出さない）
    sayHint(text) {
        const el = $('#hint-say');
        el.textContent = `おすすめ：${text}`;
        clearTimeout(this.sayTimer);
        this.sayTimer = setTimeout(() => { el.textContent = ''; }, 4000);
    }

    showHint() {
        if ((!this.canPass() && !this.canPlay()) || this.controller?.isOnline) return;
        const command = suggest(this.controller.game, this.view.you);
        if (!command) return;
        music.play('select');
        this.hint = { at: this.controller.game.commands.length, command };
        if (command.type === 'pass') this.passPick = [...command.cards];
        else this.picked = command.card;
        this.sayHint((command.type === 'pass' ? command.cards : [command.card]).map(cardName).join('、'));
        this.renderHand();
        this.renderActions();
    }

    // おすすめの札と操作のボタンに .recommended を付ける。盤面が進んだら消す
    markHint() {
        const can = this.canPass() || this.canPlay();
        $('#hint').hidden = Boolean(this.controller?.isOnline); // ヒントはローカル対戦だけ
        $('#hint').disabled = !can;
        document.querySelectorAll('.recommended').forEach(el => el.classList.remove('recommended'));
        const hint = this.hint;
        if (!hint || this.controller?.isOnline || hint.at !== this.controller?.game.commands.length || !can) {
            this.hint = null;
            return;
        }
        const c = hint.command;
        (c.type === 'pass' ? c.cards : [c.card]).forEach(card => $(`#hand .card[data-card="${card}"]`)?.classList.add('recommended'));
        $(`#actions [data-act="${c.type}"]`)?.classList.add('recommended');
    }

    // 席の要素（自分は自分の欄）
    seatEl(seat) {
        return seat === this.view.you ? $('#me') : $(`.seat[data-pos="${this.posOf(seat)}"]`);
    }

    posOf(seat) {
        return POSITIONS[(seat - this.view.you + 4) % 4];
    }

    // 配った手札を、左から順に置く
    dealIn() {
        if (reducedMotion()) return;
        document.querySelectorAll('#hand .card').forEach((el, i) => {
            el.animate([{ transform: 'translateY(-30px)', opacity: 0 }, { transform: 'none', opacity: 1 }],
                { duration: Motion.ms(260), delay: Motion.ms(i * 25), easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' });
        });
    }

    bump(el) {
        if (!el || reducedMotion()) return;
        el.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.06)', offset: 0.4 }, { transform: 'scale(1)' }], { duration: Motion.ms(320), delay: Motion.ms(380) });
    }

    // 再生が終わったあと：選んでいた札を、今できることに合わせる。終わっていれば結果を出す
    afterIdle() {
        if (!this.canPlay() || !this.view.legal.includes(this.picked)) this.picked = null;
        if (!this.canPass()) this.passPick = [];
        // 出せる札が1枚だけなら、選んだ状態にしておく
        if (this.canPlay() && this.view.legal.length === 1) this.picked = this.view.legal[0];
        this.renderHand();
        this.renderActions();
        // 自分が操作できるようになったら知らせる
        const canAct = this.canPass() || this.canPlay();
        if (canAct && !this.couldAct) music.play('turn', { delay: 0.15 });
        this.couldAct = canAct;
        if (this.view.phase === 'end' && !$('#result').open) this.showResult({ scores: this.view.players.map(p => p.score), winners: this.view.winners });
    }

    // ---- 描く ----

    render() {
        if (!this.display) return;
        this.renderTop();
        this.renderSeats();
        this.renderTrick();
        this.renderMe();
        this.renderHand();
        this.renderActions();
    }

    renderTop() {
        const d = this.display;
        const direction = DIRECTIONS[d.offset];
        $('#round-info').innerHTML = d.phase === 'end' ? '結果'
            : `第${d.round}ラウンド<span class="dir">${direction ? `${direction}へ渡す` : '渡さない'}</span>`;
    }

    // 取った失点（ハートの数とクイーン）と、ダイヤのJ
    takenHtml(p) {
        const hearts = p.points - (p.queen ? 13 : 0);
        return `<span class="taken">${hearts > 0 ? `${suitIcon('H')}<b>${hearts}</b>` : ''}${p.queen ? `<span class="q-mark">${suitIcon('S')}Q</span>` : ''}${p.jack ? `<span class="j-mark">${suitIcon('D')}J</span>` : ''}</span>`;
    }

    // チーム戦の味方の印（自分の味方でなければ空）
    mateTag(seat) {
        return this.view.team && seat === partnerOf(this.view.you) ? '<span class="mate">味方</span>' : '';
    }

    // チーム戦の点。自分のチームを先に [{ label, total, mine }]
    teamRows(scores) {
        const totals = teamTotals(scores);
        const mine = this.view.you % 2;
        return [mine, 1 - mine].map(team => ({ label: team === mine ? '味方' : '相手', total: totals[team], mine: team === mine }));
    }

    teamHtml(scores) {
        return this.teamRows(scores).map(t => `<span class="${t.mine ? 'ours' : ''}">${t.label}<b>${t.total}</b></span>`).join('');
    }

    renderTeamScore() {
        const el = $('#team-score');
        el.hidden = !this.view.team;
        if (this.view.team) el.innerHTML = this.teamHtml(this.display.players.map(p => p.score));
    }

    renderSeats() {
        const d = this.display;
        this.renderTeamScore();
        d.players.filter(p => p.id !== this.view.you).forEach(p => {
            const el = $(`.seat[data-pos="${this.posOf(p.id)}"]`);
            const active = d.phase === 'play' && d.turn === p.id;
            const status = d.phase === 'pass' ? (p.passed ? '<span class="done" title="選びました">✓</span>' : '<span class="thinking"><i></i><i></i><i></i></span>')
                : active ? '<span class="thinking" aria-label="考えています"><i></i><i></i><i></i></span>' : '';
            el.className = `seat seat-${this.posOf(p.id)} ${active ? 'active' : ''} ${this.mateTag(p.id) ? 'partner' : ''}`;
            el.dataset.seat = p.id;
            el.innerHTML = `<div class="s-head">${this.mateTag(p.id)}<span class="s-name">${escapeHtml(p.name)}</span>${status}</div>
                <div class="s-score"><span class="total" title="失点の合計">${p.score}</span>${this.takenHtml(p)}</div>`;
        });
    }

    renderTrick() {
        const d = this.display;
        $('#trick').innerHTML = d.trick.map(t => `<div class="slot slot-${this.posOf(t.seat)}">${cardHtml(t.card, { cls: t.card === d.winner ? 'winning' : '' })}</div>`).join('');
    }

    renderMe() {
        const d = this.display;
        const me = d.players[this.view.you];
        const active = (d.phase === 'play' && d.turn === me.id) || this.canPass();
        $('#me').className = `me ${active ? 'active' : ''}`;
        $('#me').innerHTML = `<span class="me-name">${escapeHtml(me.name)}</span>
            <span class="s-score"><span class="total" title="失点の合計">${me.score}</span>${this.takenHtml(me)}</span>`;
    }

    renderHand() {
        const d = this.display;
        if (!d) return;
        const playing = this.canPlay();
        const passing = this.canPass();
        const legal = playing ? this.view.legal : null;
        const sentNow = d.phase === 'pass' && this.idle() ? this.view.myPass ?? [] : [];
        const hand = d.hand.filter(c => !sentNow.includes(c));
        // 2段に分ける（上に7枚、下に6枚）
        const half = Math.ceil(hand.length / 2);
        const rowHtml = (cards) => `<div class="hand-row">${cards.map(card => {
            const cls = [
                legal && !legal.includes(card) ? 'disabled' : '',
                card === this.picked || this.passPick.includes(card) ? 'picked' : '',
                (d.received ?? []).includes(card) && d.trickNo <= 1 ? 'received' : ''
            ].join(' ');
            return cardHtml(card, { cls, attrs: playing || passing ? 'role="button"' : '' });
        }).join('')}</div>`;
        $('#hand').className = `hand ${playing || passing ? 'playable' : ''}`;
        $('#hand').innerHTML = rowHtml(hand.slice(0, half)) + rowHtml(hand.slice(half));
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
        if (this.canPass()) {
            const direction = DIRECTIONS[view.offset];
            html = `<span class="act-label">${direction}へ渡す札<b class="count">${this.passPick.length}/${this.passSize()}</b></span>
                <button class="btn primary" data-act="pass" ${this.passPick.length === this.passSize() ? '' : 'disabled'}>渡す</button>`;
        } else if (this.canPlay()) {
            html = this.picked
                ? `${cardHtml(this.picked, { cls: 'tiny' })}<button class="btn primary" data-act="play">出す</button>`
                : '<span class="act-label muted">出す札を選ぶ</span><button class="btn primary" data-act="play" disabled>出す</button>';
        } else if (this.idle() && view.phase === 'pass') {
            html = '<span class="act-label muted">ほかの人を待っています</span>';
        } else if (this.idle() && view.phase === 'play') {
            html = `<span class="act-label muted">${escapeHtml(view.players[view.turn].name)}の番</span>`;
        }
        $('#actions').innerHTML = html;
        this.markHint();
    }

    // ---- ダイアログ ----

    // シュート・ザ・ムーンの1文（なければ隠す）
    showMoon(el, seat) {
        el.hidden = seat === null;
        const effect = this.view.moon === 'subtract' ? '取った人が26点引かれます' : this.view.team ? '相手のチームの2人に13点ずつ' : 'ほかの全員に26点';
        el.textContent = seat === null ? '' : `${seat === this.view.you ? 'あなた' : this.view.players[seat].name}がシュート・ザ・ムーン。${effect}`;
    }

    showRoundResult(event) {
        const players = this.view.players;
        $('#round-title').textContent = `第${event.round}ラウンドの結果`;
        this.showMoon($('#round-moon'), event.moon);
        this.showTeams($('#round-teams'), event.scores);
        $('#round-note').textContent = this.view.team ? `どちらかのチームの合計が${END_SCORE}点に達したら終わりです` : `だれかが${END_SCORE}点に達したら終わりです`;
        const order = [...players.keys()].sort((a, b) => event.scores[a] - event.scores[b]);
        $('#round-list').innerHTML = order.map(seat => `<li class="${seat === this.view.you ? 'mine' : ''}">
            <span class="r-name">${escapeHtml(players[seat].name)}</span>${this.mateTag(seat)}${this.takenHtml(event.state.players[seat])}
            <span class="r-plus">${event.added[seat] > 0 ? `+${event.added[seat]}` : event.added[seat] < 0 ? `−${-event.added[seat]}` : ''}</span>
            <b class="r-score">${event.scores[seat]}</b></li>`).join('');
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
        const youWon = winners.includes(you);
        let title = youWon ? (winners.length > 1 ? (winners.length === players.length ? '引き分け' : '同点で勝ち') : 'あなたの勝ち') : `${winners.map(id => players[id].name).join('と')}の勝ち`;
        if (this.view.team && you !== null && winners.length < players.length) title = youWon ? 'あなたのチームの勝ち' : '相手のチームの勝ち';
        $('#result-title').textContent = title;
        this.showTeams($('#result-teams'), scores);
        const order = [...players.keys()].sort((a, b) => scores[a] - scores[b]);
        this.showMoon($('#result-moon'), this.lastRound?.moon ?? null);
        $('#result-list').innerHTML = order.map(seat => `<li class="${winners.includes(seat) ? 'winner' : ''} ${seat === you ? 'mine' : ''}">
            <span class="r-name">${escapeHtml(players[seat].name)}</span>${this.mateTag(seat)}${this.lastRound ? this.takenHtml(this.lastRound.state.players[seat]) : ''}
            ${this.lastRound?.added !== undefined ? `<span class="r-plus">最後 ${this.lastRound.added[seat] < 0 ? '−' : '+'}${Math.abs(this.lastRound.added[seat])}</span>` : ''}<b class="r-score ${!this.view.team && scores[seat] >= END_SCORE ? 'over' : ''}">${scores[seat]}</b></li>`).join('');
        $('#result').showModal();
    }

    showTeams(el, scores) {
        el.hidden = !this.view.team;
        el.innerHTML = this.view.team ? this.teamHtml(scores) : '';
    }

    toast(message) {
        const el = $('#toast');
        el.textContent = message;
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 1800);
    }
}
