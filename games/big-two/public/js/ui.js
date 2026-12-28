/**
 * 画面（タイトル・ゲーム・局の結果・最後の結果・履歴・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 届いたイベントを順に再生して見せる（各イベントには、その時点の全員に見せてよい状態が付いている）
 * 自分の手札は、配る・出すのイベントで追いかける（再生の途中では、ビューの手札より遅れている）
 * 席は、自分を下にして、ほかの人を手番の順に左から並べる
 *
 * 札の選び方：札を押して選び（5枚まで）、選んだ札の役と、出せないときの理由を下に出す。今の場に使えない札は暗くする。
 * 「候補」は、出せる組み合わせを弱いほうから順に選ぶ（先に選んだ札があれば、それを含むものだけ）
 */

import {
    ROUND_CHOICES, MIN_PLAYERS, MAX_PLAYERS, rulesFor, shapeText, shapeLabel, normalizeRounds, penaltyMultiplier, cardText
} from './game.js';
import { LEVELS, normalizeLevel, suggest } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { renderHelpPictures } from './help-pictures.js';
import { symbolsSvg, cardHtml } from './art.js';
import { fly, rectOf, reducedMotion } from './animator.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import * as Motion from './motion/motion.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'big-two';
const SETTINGS_KEY = 'big-two.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const SORT_KEY = 'big-two.sort';
const PLAYER_CHOICES = [2, 3, 4];
// 再生の間（ミリ秒）
const STEP_MS = { deal: 700, play: 480, fx: 500, pass: 380, flush: 420 };
const BANNER_MS = 1000;
const FIVE_KINDS = ['straight', 'flush', 'fullhouse', 'four', 'straightflush'];

const $ = (selector) => document.querySelector(selector);
const RULE_NAMES = { bigtwo: 'ビッグツー', tienlen: 'ティエンレン' };
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function loadSettings(key = SETTINGS_KEY) {
    const saved = loadJson(key, {}) ?? {};
    return {
        count: PLAYER_CHOICES.includes(saved.count) ? saved.count : 4,
        level: normalizeLevel(saved.level),
        rounds: normalizeRounds(saved.rounds),
        rule: saved.rule === 'tienlen' ? 'tienlen' : 'bigtwo'
    };
}

const saveSettings = (settings) => saveJson(SETTINGS_KEY, settings);

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.sort = loadJson(SORT_KEY, 'rank') === 'suit' ? 'suit' : 'rank';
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
            title: 'ビッグツー',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 700,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [
                { key: 'rule', label: 'ルール', options: Object.entries(RULE_NAMES).map(([value, label]) => ({ value, label })) },
                { key: 'rounds', label: '局数', options: ROUND_CHOICES.map(n => ({ value: String(n), label: `${n}局` })) },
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
        const { count, rounds, level, rule } = this.settings;
        const players = [{ name: currentUser() || 'あなた', isCPU: false }];
        for (let i = 1; i < count; i++) players.push({ name: `CPU${i}`, isCPU: true });
        this.startGame({ players, options: { rounds, ...(rule === 'tienlen' ? { tienlen: true } : {}) }, level });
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
        choose('#rule', 'data-rule', (b) => { this.settings.rule = b.dataset.rule; });
        choose('#count', 'data-count', (b) => { this.settings.count = Number(b.dataset.count); });
        choose('#level', 'data-level', (b) => { this.settings.level = normalizeLevel(b.dataset.level); });
        choose('#rounds', 'data-rounds', (b) => { this.settings.rounds = normalizeRounds(b.dataset.rounds); });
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
        $('#sort').addEventListener('click', () => {
            this.sort = this.sort === 'rank' ? 'suit' : 'rank';
            saveJson(SORT_KEY, this.sort);
            music.play('select');
            this.renderHand();
            this.markHint();
        });
        $('#hand').addEventListener('click', (event) => {
            const card = event.target.closest('.card[data-card]');
            if (card) this.pickCard(card.dataset.card);
        });
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (!button || button.disabled || !this.canPlay()) return;
            const act = button.dataset.act;
            if (act === 'play') {
                const cards = [...this.picked];
                this.clearPick();
                this.controller?.send({ type: 'play', cards });
            } else if (act === 'pass') {
                this.clearPick();
                this.controller?.send({ type: 'pass' });
            } else if (act === 'clear') {
                music.play('cancel');
                this.clearPick();
                this.renderHand();
                this.renderActions();
            } else if (act === 'next') {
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
        $('#rule').innerHTML = Object.entries(RULE_NAMES).map(([key, label]) => segment('rule', key, label, key === s.rule)).join('');
        $('#count').innerHTML = PLAYER_CHOICES.map(n => segment('count', n, `${n}人`, n === s.count)).join('');
        $('#level').innerHTML = Object.entries(LEVELS).map(([key, label]) => segment('level', key, label, key === s.level)).join('');
        $('#rounds').innerHTML = ROUND_CHOICES.map(n => segment('rounds', n, `${n}局`, n === s.rounds)).join('');
    }

    renderTitleArt() {
        $('#title-art').innerHTML = ['3D', 'KC', 'AH', '2S', '2H'].map((card, i) => cardHtml(card, { cls: `fan fan-${i}` })).join('');
    }

    // ---- 操作 ----

    idle() {
        return this.queue.length === 0 && this.timer === null && !this.stepping && !this.paused;
    }

    canPlay() {
        const view = this.view;
        return !!view && this.idle() && view.phase === 'play' && view.turn === view.you;
    }

    // 今出せる形と、そのどれかに入る札（ビューごとに1回だけ求める）
    legal() {
        if (this.legalOf !== this.view) {
            const view = this.view;
            const mine = view.phase === 'play' && view.turn === view.you;
            const plays = mine ? rulesFor(view).legal(view.hand, view.field, view.opening) : [];
            this.legalOf = view;
            this.legalCache = { plays, usable: new Set(plays.flatMap(p => p.cards)) };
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
        const max = rulesFor(this.view).maxPick;
        if (i < 0 && this.picked.length >= max) {
            music.play('error');
            this.toast(`一度に出せるのは${max}枚までです`);
            return;
        }
        music.play(i >= 0 ? 'cancel' : 'select');
        if (i >= 0) this.picked.splice(i, 1);
        else this.picked.push(card);
        this.cand = null;
        this.renderHand();
        this.renderActions();
    }

    // 「候補」で順に選ぶ組み合わせ（弱いほうから）。選んだ札があれば、それを含むものだけ
    candidateList() {
        const all = [...this.legal().plays].sort((a, b) => a.count - b.count || a.level - b.level || a.key - b.key);
        const picked = this.picked;
        const contain = all.filter(p => picked.every(c => p.cards.includes(c)));
        // 選んだ札そのものは、もう選んでいるので、ほかにあるときは外す
        const others = contain.filter(p => p.cards.length !== picked.length);
        if (others.length > 0) return others;
        return contain.length > 0 ? contain : all;
    }

    nextCandidate() {
        if (this.legal().plays.length === 0) return;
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
        if (delay === 0) return this.pump();
        Motion.read(delay);
        this.timer = setTimeout(() => this.pump(), delay);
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
            this.clearPick();
            this.render();
            this.dealIn();
            return STEP_MS.deal;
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
            const big = ['four', 'straightflush', 'quad', 'pairrun'].includes(event.shape);
            if (big) this.banner(`${shapeText(event.state.field)}！`, 'rev');
            return STEP_MS.play + (big ? STEP_MS.fx : 0);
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

    // 出来事の音
    playSound(event) {
        const you = this.view.you;
        switch (event.type) {
        case 'deal': return music.play('shuffle');
        case 'play': return music.play(event.seat === you ? 'place' : 'notify');
        case 'pass': return event.seat === you ? music.play('cancel') : undefined;
        case 'roundEnd':
            if (this.queue[0]?.type === 'end') return undefined;
            return music.play(event.winner === you ? 'gain' : 'pay');
        case 'end': return music.play(event.winners.includes(you) ? 'win' : 'lose');
        default: return undefined;
        }
    }

    // ---- ヒント ----

    showHint() {
        if (!this.canPlay() || this.controller?.isOnline) return;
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
        (c.cards ?? []).forEach(card => $(`#hand .card[data-card="${card}"]`)?.classList.add('recommended'));
        $(`#actions [data-act="${c.type}"]`)?.classList.add('recommended');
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
        this.picked = canAct ? this.picked.filter(c => this.view.hand.includes(c)) : [];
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

    // 席の様子（考え中・パス）
    statusHtml(p) {
        const d = this.display;
        if (d.phase !== 'play') return '';
        // 場の札を出した席の次から、続けてパスした数だけが「パス」
        const after = d.field ? (p.id - d.field.seat + d.players.length) % d.players.length : null;
        const passed = d.tienlen ? d.passed.includes(p.id) : after !== null && after > 0 && after <= d.passes;
        if (passed) return '<span class="s-status pass">パス</span>';
        if (d.turn === p.id && p.id !== this.view.you) return '<span class="thinking" aria-label="考えています"><i></i><i></i><i></i></span>';
        return '';
    }

    renderSeats() {
        const d = this.display;
        const n = d.players.length;
        const you = this.view.you;
        const first = you ?? n - 1;
        const others = Array.from({ length: you === null ? n : n - 1 }, (_, i) => d.players[(first + 1 + i) % n]);
        $('#seats').innerHTML = others.map(p => `<div class="seat ${d.turn === p.id ? 'active' : ''}" data-seat="${p.id}">
                <div class="s-line"><span class="s-name">${escapeHtml(p.name)}</span></div>
                <div class="s-line"><span class="s-count" title="手札">${p.count}</span>${this.statusHtml(p)}</div>
                <div class="s-line"><span class="s-score">失点 ${p.score}</span></div>
            </div>`).join('');
    }

    renderField() {
        const d = this.display;
        const cards = d.field?.cards ?? [];
        $('#field').innerHTML = cards.length === 0 ? '' : `<div class="field-row">${cards.map(c => cardHtml(c)).join('')}</div>`;
        this.fitField();
        let note = '';
        if (d.field) note = `<b>${escapeHtml(this.nameOf(d.field.seat))}</b>：${shapeText(d.field)}`;
        else if (d.phase === 'play' && d.turn !== null) {
            const who = d.turn === this.view.you ? 'あなた' : `<b>${escapeHtml(this.nameOf(d.turn))}</b>`;
            note = d.opening ? `${who}から（${cardText(d.opening)} を含めて出す）` : `${who}から好きな形で`;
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
            row.style.setProperty('--ov', `${n * cw + (n - 1) * gap <= width ? gap : (width - n * cw) / (n - 1)}px`);
        });
    }

    renderMe() {
        const d = this.display;
        const me = d.players[this.view.you];
        if (!me) { // 観戦者
            $('#me').className = 'me';
            $('#me').innerHTML = '<span class="me-name">観戦中</span>';
            return;
        }
        $('#me').className = `me ${d.turn === me.id ? 'active' : ''}`;
        $('#me').innerHTML = `<span class="me-name">${escapeHtml(me.name)}</span>${this.statusHtml(me)}
            <span class="s-score">失点 ${me.score}</span>`;
    }

    renderHand() {
        const d = this.display;
        if (!d) return;
        const playing = this.canPlay();
        const usable = playing ? this.legal().usable : null;
        const rules = rulesFor(d);
        const hand = this.sort === 'suit' ? rules.sortBySuit(d.hand) : rules.sort(d.hand);
        $('#sort').textContent = this.sort === 'suit' ? 'マーク順' : '数字順';
        $('#sort').setAttribute('aria-label', `並べ替え（今は${this.sort === 'suit' ? 'マーク順' : '数字順'}）`);
        $('#hand-count').textContent = hand.length > 0 ? `手札 ${hand.length}枚` : '';
        // 7枚までの段に、同じくらいの枚数ずつ並べる
        const rows = Math.max(1, Math.ceil(hand.length / 7));
        const per = Math.ceil(hand.length / rows);
        const cardOf = (card) => {
            const picked = this.picked.includes(card);
            const cls = [usable && !usable.has(card) ? 'disabled' : '', picked ? 'picked' : ''].join(' ');
            return cardHtml(card, { cls, attrs: playing ? `aria-pressed="${picked}"` : '' });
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

    // 選んだ札の様子：できた役と出せるか。まだ役になっていなければ、その札を含めて作れる役
    pickedText() {
        const view = this.view;
        const rules = rulesFor(view);
        const play = rules.analyze(this.picked);
        if (play) {
            const why = rules.why(play, view.field, view.opening);
            return { ok: !why, html: `<span><span class="made">${shapeText(play)}</span>：${why ?? '出せます'}</span>` };
        }
        const kinds = view.tienlen ? ['pair', 'triple', 'quad', 'run', 'pairrun'] : FIVE_KINDS.concat(['pair', 'triple']);
        const made = kinds.filter(kind =>
            this.legal().plays.some(p => p.kind === kind && this.picked.every(c => p.cards.includes(c))));
        const names = made.map(kind => shapeText({ kind }));
        return { ok: false, html: names.length > 0 ? `<span>作れる役：${names.join('・')}</span>` : '<span>この札を含めて、今出せる役はありません</span>' };
    }

    renderActions() {
        if (this.renderEndActions()) return;
        const view = this.view;
        const d = this.display;
        if (!view || !d) return;
        let html = '';
        const label = (text, cls = '') => `<div class="act-label ${cls}">${text}</div>`;
        if (this.canPlay()) {
            const total = this.legal().plays.length;
            let text;
            let cls = 'muted';
            let ok = false;
            if (this.picked.length === 0) {
                const shape = view.field && (view.tienlen ? `${shapeLabel(view.field)}で出す札を選ぶ` : `${view.field.count}枚で出す札を選ぶ`);
                text = total === 0 ? '出せる札がありません。パスを押します' : shape || (view.tienlen ? '1枚・同じ数字・階段・連続ペアで出す' : '1・2・3・5枚のどれかで出す');
            } else {
                const state = this.pickedText();
                ok = state.ok;
                text = state.html;
                cls = ok ? '' : 'warn';
            }
            const next = this.cand ? `候補 ${this.cand.shown}/${this.cand.list.length}` : '候補';
            html = `${label(text, cls)}<div class="act-buttons">
                <button class="btn ${total === 0 ? 'primary' : 'secondary'}" data-act="pass" ${view.field ? '' : 'disabled'}>パス</button>
                <button class="btn secondary" data-act="next" ${total > 0 ? '' : 'disabled'}>${next}</button>
                <button class="btn secondary" data-act="clear" ${this.picked.length > 0 ? '' : 'disabled'}>選び直し</button>
                <button class="btn primary" data-act="play" ${ok ? '' : 'disabled'}>出す</button></div>`;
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

    // 失点の倍率の札（10枚以上は2倍、13枚は3倍）
    multiplierTag(count) {
        const m = this.view.tienlen ? 1 : penaltyMultiplier(count);
        return m > 1 ? `<span class="r-tag">${m}倍</span>` : '';
    }

    showRoundResult(event) {
        const players = this.view.players;
        const you = this.view.you;
        $('#round-title').textContent = `第${event.round}局：${this.nameOf(event.winner)}が出しきりました`;
        $('#round-calc').textContent = '残った枚数が失点（少ないほうがよい）';
        $('#round-list').innerHTML = players.map((p, seat) => `<li class="${seat === you ? 'mine' : ''} ${seat === event.winner ? 'winner' : ''}">
            <span class="r-name">${escapeHtml(p.name)}</span>${this.multiplierTag(event.hands[seat].length)}
            <span class="r-plus">+${event.delta[seat]}</span><b class="r-score">${event.scores[seat]}</b></li>`).join('');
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

    showResult({ scores, winners }) {
        if (this.lookedAt && this.lookedAt === this.controller) return; // 盤を見ている間は、出し直さない
        this.recordLocalResult(this.view);
        if ($('#result').open) return;
        const players = this.view.players;
        const you = this.view.you;
        const youWon = winners.includes(you);
        $('#result-title').textContent = youWon ? (winners.length > 1 ? (winners.length === players.length ? '引き分け' : 'あなたも勝ち') : 'あなたの勝ち') : `${winners.map(id => players[id].name).join('と')}の勝ち`;
        const order = [...players.keys()].sort((a, b) => scores[a] - scores[b]);
        // 最後の局の内訳（再開などで、最後の局の出来事がないときは出さない）
        const last = this.lastRound;
        $('#result-calc').textContent = '失点の少ない順';
        $('#result-cards').innerHTML = last ? this.lastCardsHtml(last) : '';
        $('#result-list').innerHTML = order.map(seat => `<li class="${winners.includes(seat) ? 'winner' : ''} ${seat === you ? 'mine' : ''}">
            <span class="r-name">${escapeHtml(players[seat].name)}</span>
            ${last ? `<span class="r-plus">最後 +${last.delta[seat]}</span>` : ''}<b class="r-score">${scores[seat]}</b></li>`).join('');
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
