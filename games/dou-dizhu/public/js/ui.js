/**
 * 画面（タイトル・ゲーム・局の結果・最後の結果・履歴・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 届いたイベントを順に再生して見せる（各イベントには、その時点の全員に見せてよい状態が付いている）
 * 自分の手札は、配る・地主が決まる・出すのイベントで追いかける（再生の途中では、ビューの手札より遅れている）
 * 席は、自分を下にして、ほかの人を手番の順に左から並べる
 *
 * 札の選び方：札を押して選び（何枚でも）、選んだ札の形を下に出す。出せない札は暗くする。
 * 「候補」は、出せる組み合わせを弱いほうから順に選ぶ（先に選んだ札があれば、それを含むものだけ）
 */

import {
    ROUND_CHOICES, MIN_PLAYERS, MAX_PLAYERS, readPlay, legalPlays, usableCards, shapeText, wildText, isWild, rankText, isBombLike, normalizeRounds, settleScore
} from './game.js';
import { LEVELS, normalizeLevel, suggest } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { renderHelpPictures } from './help-pictures.js';
import { symbolsSvg, cardHtml, backHtml } from './art.js';
import { fly, rectOf, reducedMotion } from './animator.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import * as Motion from './motion/motion.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'dou-dizhu';
const SETTINGS_KEY = 'dou-dizhu.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2'];
// 再生の間（ミリ秒）
const STEP_MS = { deal: 700, bid: 650, landlord: 1200, play: 460, fx: 560, pass: 380, flush: 420, redeal: 600 };
const BANNER_MS = 1000;
const FX_WORDS = { bomb: '爆弾', rocket: 'ロケット', plane: '飛行機', plane1: '飛行機', plane2: '飛行機' };

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
// ワイルド（癩子）の有無
const WILDS = { off: 'なし', on: 'あり' };
const signed = (n) => (n > 0 ? `+${n}` : String(n));

function loadSettings(key = SETTINGS_KEY) {
    const saved = loadJson(key, {}) ?? {};
    return { level: normalizeLevel(saved.level), rounds: normalizeRounds(saved.rounds), laizi: saved.laizi === 'on' ? 'on' : 'off' };
}

const saveSettings = (settings) => saveJson(SETTINGS_KEY, settings);

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.display = null;    // 画面に描いている状態（再生の途中ではビューより遅れている）
        this.queue = [];        // まだ再生していないイベント
        this.timer = null;
        this.paused = false;    // 局の結果を見ている間は、再生を止める
        this.lastSeq = 0;
        this.picked = [];       // 出すために選んだ札
        this.cand = null;       // 「候補」の順送りの途中 { list, index }
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）。部屋の設定で、局の数・CPU の強さを選ぶ
        this.online = new NetplayLobby({
            title: '闘地主',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 700,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [
                { key: 'rounds', label: '局数', options: ROUND_CHOICES.map(n => ({ value: String(n), label: `${n}局` })) },
                { key: 'laizi', label: 'ワイルド', options: Object.entries(WILDS).map(([value, label]) => ({ value, label })) },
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
        this.picked = [];
        this.cand = null;
        this.newCards = null;
        this.lastRound = null;
        this.lastPlay = null;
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
        const { rounds, level, laizi } = this.settings;
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, ...CPU_NAMES.map(name => ({ name, isCPU: true }))];
        this.startGame({ players, options: { rounds, ...(laizi === 'on' ? { laizi: true } : {}) }, level });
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
        choose('#level', 'data-level', (b) => { this.settings.level = normalizeLevel(b.dataset.level); });
        choose('#rounds', 'data-rounds', (b) => { this.settings.rounds = normalizeRounds(b.dataset.rounds); });
        choose('#laizi', 'data-laizi', (b) => { this.settings.laizi = b.dataset.laizi === 'on' ? 'on' : 'off'; });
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
            if (card) this.pickCard(card.dataset.card);
        });
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (!button || button.disabled) return;
            const act = button.dataset.act;
            if (act === 'bid' && this.canBid()) {
                this.controller?.send({ type: 'bid', points: Number(button.dataset.points) });
            } else if (act === 'play' && this.canPlay()) {
                const cards = [...this.picked];
                this.clearPick();
                this.controller?.send({ type: 'play', cards });
            } else if (act === 'pass' && this.canPlay()) {
                this.clearPick();
                this.controller?.send({ type: 'pass' });
            } else if (act === 'clear' && this.canPlay()) {
                music.play('cancel');
                this.clearPick();
                this.renderHand();
                this.renderActions();
            } else if (act === 'next' && this.canPlay()) {
                this.nextCandidate();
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
        $('#level').innerHTML = Object.entries(LEVELS).map(([key, label]) => segment('level', key, label, key === s.level)).join('');
        $('#rounds').innerHTML = ROUND_CHOICES.map(n => segment('rounds', n, `${n}局`, n === s.rounds)).join('');
        $('#laizi').innerHTML = Object.entries(WILDS).map(([key, label]) => segment('laizi', key, label, key === s.laizi)).join('');
        $('.more-note').textContent = s.laizi === 'on' ? '：ワイルドあり' : '';
    }

    renderTitleArt() {
        $('#title-art').innerHTML = ['x1', 'KD', 'AH', '2S', 'x2'].map((card, i) => cardHtml(card, { cls: `fan fan-${i}` })).join('');
    }

    // ---- 操作 ----

    idle() {
        return this.queue.length === 0 && this.timer === null && !this.stepping && !this.paused;
    }

    canBid() {
        const view = this.view;
        return !!view && this.idle() && view.phase === 'bid' && view.bidTurn === view.you;
    }

    canPlay() {
        const view = this.view;
        return !!view && this.idle() && view.phase === 'play' && view.turn === view.you;
    }

    // 今出せる形と、そのどれかに入りうる札（ビューごとに1回だけ求める）
    legal() {
        if (this.legalOf !== this.view) {
            const view = this.view;
            const mine = view.phase === 'play' && view.turn === view.you;
            this.legalOf = view;
            this.legalCache = {
                plays: mine ? legalPlays(view.hand, view.field, view.laizi ?? null) : [],
                usable: mine ? usableCards(view.hand, view.field, view.laizi ?? null) : new Set()
            };
        }
        return this.legalCache;
    }

    clearPick() {
        this.picked = [];
        this.cand = null;
    }

    pickCard(card) {
        if (!this.canPlay()) return;
        const i = this.picked.indexOf(card);
        if (i < 0 && !this.legal().usable.has(card)) {
            music.play('error');
            this.toast(this.legal().plays.length === 0 ? '出せる札がありません。パスを押します' : 'その札は、今の場には出せません');
            return;
        }
        music.play(i >= 0 ? 'cancel' : 'select');
        if (i >= 0) this.picked.splice(i, 1);
        else this.picked.push(card);
        this.cand = null;
        this.renderHand();
        this.renderActions();
    }

    // 「候補」で順に選ぶ組み合わせ。弱いほうから（爆弾・ロケットは最後）。選んだ札があれば、それを含むものだけ
    candidateList() {
        const all = [...this.legal().plays].sort((a, b) => isBombLike(a) - isBombLike(b) || a.key - b.key || b.count - a.count);
        const picked = this.picked;
        if (picked.length === 0) return all;
        const contain = all.filter(p => picked.every(c => p.cards.includes(c)));
        // 選んだ札そのものは、もう選んでいるので、ほかにあるときは外す
        const others = contain.filter(p => p.cards.length !== picked.length);
        if (others.length > 0) return others;
        return contain.length > 0 ? contain : all;
    }

    nextCandidate() {
        if (this.legal().plays.length === 0) {
            music.play('error');
            this.toast('出せる札がありません。パスを押します');
            return;
        }
        if (!this.cand) this.cand = { list: this.candidateList(), index: 0, shown: 0 };
        const { list } = this.cand;
        const play = list[this.cand.index];
        this.cand.shown = this.cand.index + 1;
        this.cand.index = (this.cand.index + 1) % list.length;
        this.picked = [...play.cards];
        music.play('select');
        this.renderHand();
        this.renderActions();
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
        return structuredClone(view);
    }

    // イベントの状態に、画面で追いかける自分の手札を足す
    withState(event, change = {}) {
        return { ...structuredClone(event.state), you: this.view.you, hand: this.display.hand, ...change };
    }

    nameOf(seat) {
        return seat === this.view.you ? 'あなた' : this.view.players[seat].name;
    }

    // イベントを display に当てて描く。次までの間（ミリ秒）を返す。null なら止める
    step(event) {
        const you = this.view.you;
        this.playSound(event);
        switch (event.type) {
        case 'deal':
            this.display = this.withState(event, { hand: event.hand });
            this.newCards = null;
            this.clearPick();
            this.render();
            this.dealIn();
            if (event.redeal) this.toast('全員がパスしたので、配り直しました');
            return STEP_MS.deal;
        case 'redeal':
            return STEP_MS.redeal;
        case 'bid':
            this.display = this.withState(event);
            this.render();
            this.bump(this.seatEl(event.seat));
            return STEP_MS.bid;
        case 'landlord': {
            const mine = event.seat === you;
            this.display = this.withState(event, { hand: event.hand });
            this.render();
            if (mine) this.markNewCards(event.bottom);
            // だれも叫ばないまま地主が決まったのは、全員パスの配り直しが続いたとき
            const forced = event.state.bids.every(b => b.points === 0);
            const text = `${this.nameOf(event.seat)}が地主（${event.points}点）`;
            this.banner(forced ? `全員パスが続いたので\n${text}` : text, forced ? 'long' : '');
            this.bump(this.seatEl(event.seat));
            return STEP_MS.landlord;
        }
        case 'play': {
            const mine = event.seat === you;
            this.lastPlay = { seat: event.seat, cards: [...event.cards] };
            const from = event.cards.map(c => (mine ? rectOf($(`#hand .card[data-card="${c}"]`)) : rectOf(this.seatEl(event.seat))));
            const hand = mine ? this.display.hand.filter(c => !event.cards.includes(c)) : this.display.hand;
            this.display = this.withState(event, { hand });
            this.render();
            event.cards.forEach((c, i) => {
                const target = $(`#field .card[data-card="${c}"]`);
                fly(cardHtml(c), from[i], rectOf(target), { delay: i * 40, hide: target, size: rectOf(target) });
            });
            const word = FX_WORDS[event.bomb ? (event.shape === 'rocket' ? 'rocket' : 'bomb') : event.shape];
            if (word) this.banner(event.bomb ? `${word}！ 点が2倍` : `${word}！`, event.bomb ? 'rev' : '');
            return STEP_MS.play + (word ? STEP_MS.fx : 0);
        }
        case 'pass':
            this.display = this.withState(event);
            this.render();
            return STEP_MS.pass;
        case 'flush':
            this.display = this.withState(event);
            this.render();
            return STEP_MS.flush;
        case 'roundEnd':
            this.lastRound = event;
            this.display = this.withState(event, { hand: [] });
            this.clearPick();
            this.render();
            if (this.queue[0]?.type === 'end') return 0;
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

    // 地主札でもらった札の印
    markNewCards(cards) {
        cards.forEach(c => $(`#hand .card[data-card="${c}"]`)?.classList.add('received'));
        this.newCards = new Set(cards);
    }

    // 出来事の音。自分の札は置く（爆弾・ロケットは capture）、ほかの人の札は notify
    playSound(event) {
        const you = this.view.you;
        switch (event.type) {
        case 'deal': return music.play('shuffle');
        case 'bid': return music.play(event.seat === you ? (event.points === 0 ? 'cancel' : 'select') : 'notify');
        case 'landlord': return music.play(event.seat === you ? 'gain' : 'notify');
        case 'play':
            if (event.bomb) return music.play('capture');
            return music.play(event.seat === you ? 'place' : 'notify');
        case 'pass': return event.seat === you ? music.play('cancel') : undefined;
        case 'roundEnd': {
            if (this.queue[0]?.type === 'end') return undefined;
            const won = event.delta[you] > 0;
            return music.play(won ? 'gain' : 'pay');
        }
        case 'end': return music.play(event.winners.includes(you) ? 'win' : 'lose');
        default: return undefined;
        }
    }

    // ---- ヒント ----

    showHint() {
        if ((!this.canBid() && !this.canPlay()) || this.controller?.isOnline) return;
        const command = suggest(this.controller.game, this.view.you);
        if (!command) return;
        music.play('select');
        this.hint = { at: this.controller.game.commands.length, command };
        this.picked = command.type === 'play' ? [...command.cards] : [];
        this.cand = null;
        this.renderHand();
        this.renderActions();
    }

    // おすすめの札と操作のボタンに .recommended を付ける。盤面が進んだら消す
    markHint() {
        const can = this.canBid() || this.canPlay();
        $('#hint').hidden = Boolean(this.controller?.isOnline); // ヒントはローカル対戦だけ
        $('#hint').disabled = !can;
        document.querySelectorAll('.recommended').forEach(el => el.classList.remove('recommended'));
        const hint = this.hint;
        if (!hint || this.controller?.isOnline || hint.at !== this.controller?.game.commands.length || !can) {
            this.hint = null;
            return;
        }
        const c = hint.command;
        if (c.type === 'bid') $(`#actions [data-act="bid"][data-points="${c.points}"]`)?.classList.add('recommended');
        (c.cards ?? []).forEach(card => $(`#hand .card[data-card="${card}"]`)?.classList.add('recommended'));
        if (c.type !== 'bid') $(`#actions [data-act="${c.type}"]`)?.classList.add('recommended');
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
                { duration: Motion.ms(260), delay: Motion.ms(i * 22), easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' });
        });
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
        const canAct = this.canBid() || this.canPlay();
        this.picked = this.canPlay() ? this.picked.filter(c => this.view.hand.includes(c)) : [];
        if (this.picked.length === 0) this.cand = null;
        this.renderHand();
        this.renderActions();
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
        this.renderField();
        this.renderMe();
        this.renderHand();
        this.renderActions();
    }

    renderTop() {
        const d = this.display;
        $('#round-info').textContent = d.phase === 'end' ? '結果' : `第${d.round}局/${d.rounds}`;
    }

    roleBadge(role) {
        if (!role) return '';
        return role === 'landlord' ? '<span class="badge land">地主</span>' : '<span class="badge farm">農民</span>';
    }

    // 席の様子（叫び・考え中・パス）
    statusHtml(p) {
        const d = this.display;
        if (d.phase === 'bid') {
            const bid = d.bids.find(b => b.seat === p.id);
            if (bid) return `<span class="s-status ${bid.points === 0 ? 'pass' : 'bid'}">${bid.points === 0 ? 'パス' : `${bid.points}点`}</span>`;
            if (d.bidTurn === p.id && p.id !== this.view.you) return '<span class="thinking" aria-label="考えています"><i></i><i></i><i></i></span>';
            return '';
        }
        if (d.phase === 'play') {
            // 場の札を出した席の次から、続けてパスした数だけが「パス」。出した直後・パスした直後の席は、まだ手番の値でも考え中にしない
            const after = d.field ? (p.id - d.field.seat + d.players.length) % d.players.length : null;
            if (after !== null && after > 0 && after <= d.passes) return '<span class="s-status pass">パス</span>';
            const justPlayed = after === 0 && d.passes === 0;
            if (d.turn === p.id && p.id !== this.view.you && !justPlayed) return '<span class="thinking" aria-label="考えています"><i></i><i></i><i></i></span>';
        }
        return '';
    }

    renderSeats() {
        const d = this.display;
        const n = d.players.length;
        const you = this.view.you;
        const others = Array.from({ length: n - 1 }, (_, i) => d.players[(you + 1 + i) % n]);
        $('#seats').innerHTML = others.map(p => {
            const active = (d.phase === 'play' && d.turn === p.id) || (d.phase === 'bid' && d.bidTurn === p.id);
            return `<div class="seat ${active ? 'active' : ''}" data-seat="${p.id}">
                <div class="s-line"><span class="s-name">${escapeHtml(p.name)}</span><span class="s-score">${p.score}点</span></div>
                <div class="s-line"><span class="s-count" title="手札">${p.count}</span>${this.roleBadge(p.role)}${this.statusHtml(p)}</div>
            </div>`;
        }).join('');
    }

    renderField() {
        const d = this.display;
        const flags = [];
        if (d.laizi !== undefined) flags.push(`<span class="flag wild">ワイルド ${rankText(d.laizi)}</span>`);
        if (d.landlord !== null) {
            flags.push(`<span class="flag base">${d.base}点</span>`);
            if (d.bombs > 0) flags.push(`<span class="flag mult">爆弾 ×${d.multiplier}</span>`);
        }
        $('#flags').innerHTML = flags.join('');
        // 地主札：叫んでいる間は伏せ、地主が決まったら表にする
        $('#bottom').innerHTML = `<span class="bottom-label">地主札</span>${d.bottom
            ? d.bottom.map(c => cardHtml(c, { cls: 'xs' })).join('')
            : [0, 1, 2].map(() => backHtml('xs')).join('')}`;
        const cards = d.field?.cards ?? [];
        const rows = cards.length > 10 ? 2 : 1;
        const per = Math.ceil(cards.length / rows);
        $('#table').classList.toggle('two-rows', rows === 2);
        $('#field').innerHTML = Array.from({ length: cards.length === 0 ? 0 : rows }, (_, r) =>
            `<div class="field-row">${cards.slice(r * per, (r + 1) * per).map(c => cardHtml(c)).join('')}</div>`).join('');
        this.fitField();
        let note = '';
        if (d.phase === 'bid') {
            note = d.highBid ? `いちばん高い叫び：<b>${escapeHtml(this.nameOf(d.highBid.seat))}</b> ${d.highBid.points}点` : 'まだだれも叫んでいません';
        } else if (d.field) {
            note = `<b>${escapeHtml(this.nameOf(d.field.seat))}</b>：${shapeText(d.field)}${wildText(d.field)}`;
        } else if (d.phase === 'play' && d.turn !== null) {
            note = d.turn === this.view.you ? 'あなたから始めます' : `<b>${escapeHtml(this.nameOf(d.turn))}</b>から始めます`;
        }
        $('#field-note').innerHTML = note;
    }

    // 場の札が多いときは、重ねて収める
    fitField() {
        const width = $('#table').clientWidth - 8;
        document.querySelectorAll('#field .field-row').forEach(row => {
            const cards = row.children;
            const n = cards.length;
            const cw = cards[0]?.getBoundingClientRect().width ?? 0;
            if (n < 2 || cw === 0) return;
            const gap = 4;
            const overlap = n * cw + (n - 1) * gap <= width ? gap : (width - n * cw) / (n - 1);
            row.style.setProperty('--ov', `${overlap}px`);
        });
    }

    renderMe() {
        const d = this.display;
        const me = d.players[this.view.you];
        const active = (d.phase === 'play' && d.turn === me.id) || (d.phase === 'bid' && d.bidTurn === me.id);
        $('#me').className = `me ${active ? 'active' : ''}`;
        $('#me').innerHTML = `<span class="me-name">${escapeHtml(me.name)}</span>${this.roleBadge(me.role)}${this.statusHtml(me)}
            <span class="s-score">${me.score}点</span>`;
    }

    renderHand() {
        const d = this.display;
        if (!d) return;
        const playing = this.canPlay();
        const usable = playing ? this.legal().usable : null;
        const hand = d.hand;
        // 7枚までの段に、同じくらいの枚数ずつ並べる
        const rows = Math.max(1, Math.ceil(hand.length / 7));
        const per = Math.ceil(hand.length / rows);
        const cardOf = (card) => {
            const cls = [
                usable && !usable.has(card) ? 'disabled' : '',
                this.picked.includes(card) ? 'picked' : '',
                isWild(card, d.laizi) ? 'wild' : '',
                this.newCards?.has(card) && d.phase === 'play' && d.plays[this.view.you] === 0 ? 'received' : ''
            ].join(' ');
            return cardHtml(card, { cls, attrs: playing ? 'role="button"' : '' });
        };
        $('#hand').className = `hand ${playing ? 'playable' : ''}`;
        $('#hand').innerHTML = Array.from({ length: rows }, (_, r) =>
            `<div class="hand-row">${hand.slice(r * per, (r + 1) * per).map(cardOf).join('')}</div>`).join('');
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
        if (this.canBid()) {
            const high = view.highBid?.points ?? 0;
            const buttons = [0, 1, 2, 3].map(points => {
                const ok = points === 0 || points > high;
                return `<button class="btn ${points === 0 ? 'secondary' : 'primary'}" data-act="bid" data-points="${points}" ${ok ? '' : 'disabled'}>${points === 0 ? 'パス' : `${points}点`}</button>`;
            }).join('');
            html = `${label('地主になるなら、点を叫びます')}<div class="act-buttons bids">${buttons}</div>`;
        } else if (this.canPlay()) {
            let text;
            let cls = 'muted';
            let ok = false;
            if (this.picked.length === 0) {
                text = this.legal().plays.length === 0 ? '出せる札がありません。パスを押します' : view.field ? '出す札を選ぶ（何枚でも）' : '好きな形から始められます';
            } else {
                const { play, why } = readPlay(this.picked, view.field, view.laizi ?? null);
                ok = !why;
                text = ok ? `${shapeText(play)}${wildText(play)}` : why;
                cls = ok ? '' : 'warn';
            }
            const total = this.legal().plays.length;
            const next = this.cand ? `候補 ${this.cand.shown}/${this.cand.list.length}` : '候補';
            html = `${label(text, cls)}<div class="act-buttons">
                <button class="btn ${total === 0 ? 'primary' : 'secondary'}" data-act="pass" ${view.field ? '' : 'disabled'}>パス</button>
                <button class="btn secondary" data-act="next" ${total > 0 ? '' : 'disabled'}>${next}</button>
                <button class="btn secondary" data-act="clear" ${this.picked.length > 0 ? '' : 'disabled'}>選び直し</button>
                <button class="btn primary" data-act="play" ${ok ? '' : 'disabled'}>出す</button></div>`;
        } else if (this.idle() && view.phase === 'bid') {
            html = label(`${escapeHtml(view.players[view.bidTurn].name)}が叫んでいます`, 'muted');
        } else if (this.idle() && view.phase === 'play' && view.turn !== null) {
            html = label(`${escapeHtml(view.players[view.turn].name)}の番`, 'muted');
        }
        $('#actions').innerHTML = html;
        this.markHint();
    }

    // ---- ダイアログ ----

    showLog() {
        const logs = this.view?.logs ?? [];
        $('#log').innerHTML = logs.map(text => `<li class="${/^第\d+局$/.test(text) ? 'head' : ''}">${escapeHtml(text)}</li>`).join('');
        $('#log-dialog').showModal();
        $('#log').scrollTop = $('#log').scrollHeight;
    }

    showRoundResult(event) {
        const players = this.view.players;
        const you = this.view.you;
        const n = players.length;
        const order = Array.from({ length: n }, (_, i) => (you + i) % n);
        $('#round-title').textContent = `第${event.round}局：${event.landlordWon ? '地主' : '農民'}の勝ち`;
        $('#round-calc').textContent = this.calcText(event);
        $('#round-list').innerHTML = order.map(seat => `<li class="${seat === you ? 'mine' : ''}">
            ${this.roleBadge(seat === event.landlord ? 'landlord' : 'farmer')}<span class="r-name">${escapeHtml(players[seat].name)}</span>
            <span class="r-plus ${event.delta[seat] < 0 ? 'minus' : ''}">${signed(event.delta[seat])}</span>
            <b class="r-score">${event.scores[seat]}</b></li>`).join('');
        $('#round-cards').innerHTML = this.lastCardsHtml(event);
        $('#round-result').showModal();
    }

    // 局の終わりの札：上がりの一手と、残った手札
    lastCardsHtml(event) {
        const players = this.view.players;
        const row = (label, cards) => `<div class="last-row"><span>${label}</span><div>${cards.map(c => cardHtml(c, { cls: 'xs' })).join('')}</div></div>`;
        const rows = [];
        if (this.lastPlay && this.lastPlay.seat === event.winner) rows.push(row(`上がりの札（${escapeHtml(players[event.winner].name)}）`, this.lastPlay.cards));
        (event.hands ?? []).forEach((cards, seat) => {
            if (cards.length > 0) rows.push(row(`${escapeHtml(players[seat].name)}の残り ${cards.length}枚`, cards));
        });
        return rows.join('');
    }

    // 1局の点の内訳（叫んだ点 × 倍率）
    calcText(event) {
        const extras = [];
        if (event.bombs > 0) extras.push(`爆弾・ロケット ${event.bombs}回`);
        if (event.spring) extras.push('春');
        const { multiplier } = settleScore({ base: event.base, bombs: event.bombs, spring: event.spring, landlordWon: event.landlordWon });
        return `叫び ${event.base}点 × ${multiplier}倍${extras.length > 0 ? `（${extras.join('・')}）` : ''}。地主は2人分`;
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
        $('#result-title').textContent = youWon ? (winners.length > 1 ? (winners.length === players.length ? '引き分け' : 'あなたも勝ち') : 'あなたの勝ち') : `${winners.map(id => players[id].name).join('と')}の勝ち`;
        const order = [...players.keys()].sort((a, b) => scores[b] - scores[a]);
        // 最後の局の内訳（再開などで、最後の局の出来事がないときは出さない）
        const last = this.lastRound;
        $('#result-calc').textContent = last ? `第${last.round}局：${last.landlordWon ? '地主' : '農民'}の勝ち　${this.calcText(last)}` : '';
        $('#result-calc').hidden = !last;
        $('#result-cards').innerHTML = last ? this.lastCardsHtml(last) : '';
        $('#result-list').innerHTML = order.map(seat => `<li class="${winners.includes(seat) ? 'winner' : ''} ${seat === you ? 'mine' : ''}">
            ${last ? this.roleBadge(seat === last.landlord ? 'landlord' : 'farmer') : ''}<span class="r-name">${escapeHtml(players[seat].name)}</span>
            ${this.lastRound?.delta !== undefined ? `<span class="r-plus${this.lastRound?.delta?.[seat] < 0 ? ' minus' : ''}">最後 ${signed(this.lastRound.delta[seat])}</span>` : ''}<b class="r-score">${scores[seat]}</b></li>`).join('');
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

