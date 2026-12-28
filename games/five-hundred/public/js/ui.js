/**
 * 画面（タイトル・ゲーム・配りの結果・最後の結果・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 届いた出来事を順に再生して見せる（各出来事には、その時点の全員に見せてよい状態と、自分の手札が付いている）
 * 席は、自分を下にして、時計回りに 左 → 上 → 右 と並べる。上の席が味方
 */

import { LEVELS, normalizeLevel } from './cpu-player.js';
import {
    PLAYERS, KITTY_SIZE, JOKER, SUITS, STRAINS, LEVEL_CHOICES, SUIT_NAMES,
    teamOf, partnerOf, bidValue, canBid, jokerLeadSuits, isMisere
} from './rules.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl, GAME } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { renderHelpPictures } from './help-pictures.js';
import { symbolsSvg, suitIcon, strainHtml, cardHtml, backHtml } from './art.js';
import { fly, rectOf } from './animator.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const SETTINGS_KEY = 'five-hundred.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3'];
const POSITIONS = ['bottom', 'left', 'top', 'right'];
const STEP_MS = { deal: 500, bid: 550, kitty: 800, discard: 500, play: 400, trick: 800, sweep: 450, redeal: 900 };

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const bidHtml = (bid) => (bid.kind === 'tricks' ? `${bid.tricks}${strainHtml(bid.suit)}` : bid.kind === 'misere' ? 'ミゼール' : 'オープン');
const loadSettings = (key = SETTINGS_KEY) => ({ level: normalizeLevel((loadJson(key, {}) ?? {}).level) });

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.display = null;        // 画面に描いている状態（再生の途中ではビューより遅れている）
        this.queue = [];
        this.timer = null;
        this.paused = false;        // 配りの結果を見ている間は、再生を止める
        this.lastSeq = 0;
        this.picked = [];           // 出す（捨てる）ために選んだ札
        this.level = 7;             // 宣言の段で選んでいるトリックの数
        this.jokerSuit = null;      // 捨てるときに指定するジョーカーのスート
        this.hint = null;
        this.online = new NetplayLobby({
            title: 'ファイブハンドレッド',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 800,
            minPlayers: PLAYERS,
            maxPlayers: PLAYERS,
            settings: [cpuLevelSetting()],
            onStart: (controller) => this.beginGame(controller),
            onUpdate: () => this.onUpdate(),
            onError: (message) => this.onError(message),
            onExit: () => {
                this.controller = null;
                this.showTitle();
            }
        });
        $('#symbols').innerHTML = symbolsSvg();
        this.bindStatic();
        $('#title-art').innerHTML = ['AH', 'KH', 'JD', 'JH', JOKER].map((card, i) => cardHtml(card, { cls: `fan fan-${i}`, trump: 'H' })).join('');
        renderHelpPictures($('#help'));
    }

    // ---- 画面の切り替え ----

    showTitle() {
        this.stopGame();
        $('#screen-game').hidden = true;
        $('#screen-title').hidden = false;
        $('#resume').hidden = !peekSavedGame();
        $('#start').className = $('#resume').hidden ? 'btn primary' : 'btn secondary';
        $('#online-button').hidden = !this.online.available;
        this.renderSetup();
    }

    startGame(setup) {
        let controller;
        try {
            controller = new LocalGameController(setup, {
                onUpdate: () => this.onUpdate(),
                onError: (message) => this.onError(message)
            });
        } catch (error) {
            console.error(error);
            clearSavedGame();
            this.showTitle();
            return;
        }
        this.beginGame(controller);
    }

    beginGame(controller) {
        if (this.controller !== controller) this.stopGame();
        else {
            clearTimeout(this.timer);
            this.timer = null;
            document.querySelectorAll('dialog[open]').forEach(d => d.close());
        }
        this.controller = controller;
        this.hint = null;
        this.picked = [];
        this.jokerSuit = null;
        this.level = 7;
        this.queue = [];
        this.paused = false;
        this.shownResult = null;
        this.view = controller.getView();
        this.lastSeq = this.view.events.at(-1)?.seq ?? 0;
        this.display = this.fromView(this.view);
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.render();
        this.afterIdle();
        if (!controller.isOnline) controller.scheduleCpu();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const { level } = this.settings;
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, ...CPU_NAMES.map(name => ({ name, isCPU: true, cpuLevel: level }))];
        this.startGame({ players, options: { startedAt: Date.now() } });
    }

    playAgain() {
        if (!loadStartSettings(START_KEY)) return this.newGame();
        const chosen = this.settings;
        this.settings = loadSettings(START_KEY);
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
        this.paused = false;
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
    }

    bindStatic() {
        $('#level').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-value]');
            if (!button) return;
            this.settings.level = normalizeLevel(button.dataset.value);
            saveJson(SETTINGS_KEY, this.settings);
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
        const again = () => {
            if (!this.controller?.isOnline) return this.playAgain();
            $('#result').close();
            this.online.rematch();
        };
        $('#again').addEventListener('click', again);
        $('#result-look').addEventListener('click', () => $('#result').close());
        $('#result-home').addEventListener('click', () => (this.controller?.isOnline ? this.online.leave() : this.showTitle()));
        $('#home').addEventListener('click', () => (this.controller?.isOnline ? this.online.confirmLeave() : this.showTitle()));
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());
        $('#open-log').addEventListener('click', () => this.showLog());
        $('#next-round').addEventListener('click', () => $('#round-result').close());
        $('#round-result').addEventListener('close', () => {
            if ($('#round-result').open || !this.controller || !this.paused) return;
            this.paused = false;
            this.pump();
        });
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
            if (button && !button.disabled) this.act(button.dataset.act, button.dataset);
            const end = event.target.closest('[data-end]')?.dataset.end;
            if (end === 'result' && !$('#result').open) $('#result').showModal();
            if (end === 'again') again();
        });
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    renderSetup() {
        $('#level').innerHTML = Object.entries(LEVELS).map(([value, label]) =>
            `<button type="button" data-value="${value}" role="radio" aria-checked="${value === this.settings.level}" class="${value === this.settings.level ? 'on' : ''}">${label}</button>`).join('');
    }

    // ---- 操作 ----

    idle() {
        return this.queue.length === 0 && this.timer === null && !this.stepping && !this.paused;
    }

    // いま自分が操作する段階（'bid'・'kitty'・'play'）。番でなければ null
    myPhase() {
        const view = this.view;
        return view && this.idle() && view.you !== null && view.turn === view.you ? view.phase : null;
    }

    // 指定のないジョーカーを最初に出すので、スートを決める
    naming() {
        const view = this.view;
        if (this.myPhase() !== 'play' || this.picked[0] !== JOKER || view.trick.length) return false;
        const { contract } = view;
        const trumpless = contract.kind !== 'tricks' || contract.suit === 'N';
        return trumpless && !view.jokerSuit && jokerLeadSuits(view).length > 0;
    }

    act(name, data) {
        const phase = this.myPhase();
        if (!phase) return;
        if (name === 'level') this.level = Number(data.value);
        else if (name === 'joker-suit') this.jokerSuit = data.suit || null;
        else if (phase === 'bid') {
            music.play('select');
            this.hint = null;
            if (name === 'bid') this.controller.send({ type: 'bid', tricks: Number(data.tricks), suit: data.suit });
            else this.controller.send({ type: name });
            return;
        } else if (name === 'discard' && this.picked.length === KITTY_SIZE) {
            const cards = this.picked;
            const jokerSuit = this.canNameJoker() ? this.jokerSuit : null;
            this.picked = [];
            this.hint = null;
            this.controller.send({ type: 'discard', cards, jokerSuit });
            return;
        } else if (name === 'play') return this.playPicked(data.suit ?? null);
        music.play('select');
        this.renderActions();
    }

    canNameJoker() {
        const { contract, hand } = this.view;
        return (contract.kind !== 'tricks' || contract.suit === 'N') && hand.includes(JOKER) && !this.picked.includes(JOKER);
    }

    pickCard(card) {
        const phase = this.myPhase();
        if (phase === 'kitty') {
            music.play('select');
            if (this.picked.includes(card)) this.picked = this.picked.filter(c => c !== card);
            else if (this.picked.length < KITTY_SIZE) this.picked = [...this.picked, card];
            else this.toast('捨てるのは3枚です');
        } else if (phase === 'play') {
            if (!this.view.legal.includes(card)) {
                music.play('error');
                this.toast(this.illegalReason(card));
                return;
            }
            const again = this.picked[0] === card;
            this.picked = [card];
            if (again && !this.naming()) return this.playPicked(null);
            music.play('select');
        } else return;
        this.renderHand();
        this.renderActions();
    }

    illegalReason(card) {
        const { view } = this;
        if (!view.trick.length) return 'ジョーカーは、もう最後の1枚でしか出せません';
        const led = view.trick[0].led;
        const misere = isMisere(view.contract);
        if (misere && view.legal.length === 1 && view.legal[0] === JOKER) return 'ミゼールでは、出されたスートがなければジョーカーを出します';
        if (card === JOKER && !view.jokerSuit) return 'ジョーカーは、出されたスートがないときに出せます';
        return `${SUIT_NAMES[led]}を出します`;
    }

    playPicked(suit) {
        const card = this.picked[0];
        if (!card || (this.naming() && !suit)) return;
        this.picked = [];
        this.hint = null;
        this.controller?.send({ type: 'play', card, suit });
    }

    showHint() {
        if (!this.myPhase() || this.controller.isOnline) return;
        const command = this.controller.hint();
        if (!command) return;
        music.play('select');
        this.hint = { at: this.controller.game.commands.length, command };
        if (command.type === 'play') this.picked = [command.card];
        if (command.type === 'discard') {
            this.picked = [...command.cards];
            this.jokerSuit = command.jokerSuit;
        }
        if (command.type === 'bid') this.level = command.tricks;
        this.renderHand();
        this.renderActions();
    }

    markHint() {
        const can = Boolean(this.myPhase());
        $('#hint').hidden = Boolean(this.controller?.isOnline);
        $('#hint').disabled = !can;
        document.querySelectorAll('.recommended').forEach(el => el.classList.remove('recommended'));
        const hint = this.hint;
        if (!hint || !can || hint.at !== this.controller?.game?.commands.length) return;
        const c = hint.command;
        const mark = (selector) => $(selector)?.classList.add('recommended');
        if (c.type === 'play') {
            mark(`#hand .card[data-card="${c.card}"]`);
            mark(c.suit ? `#actions [data-act="play"][data-suit="${c.suit}"]` : '#actions [data-act="play"]');
        } else if (c.type === 'discard') {
            c.cards.forEach(card => mark(`#hand .card[data-card="${card}"]`));
            mark('#actions [data-act="discard"]');
        } else mark(c.type === 'bid' ? `#actions [data-act="bid"][data-suit="${c.suit}"]` : `#actions [data-act="${c.type}"]`);
    }

    onError(message) {
        music.play('error');
        this.toast(message);
    }

    // ---- 再生 ----

    onUpdate() {
        if (!this.controller) return;
        this.view = this.controller.getView();
        this.record(this.view);
        const fresh = this.view.events.filter(e => e.seq > this.lastSeq);
        this.lastSeq = this.view.events.at(-1)?.seq ?? this.lastSeq;
        this.queue.push(...fresh);
        if (this.timer === null && !this.paused) this.pump();
    }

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
        this.stepping = true;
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
        return { ...structuredClone(view), winner: null };
    }

    withState(event, change = {}) {
        return { ...structuredClone(event.state), you: this.view.you, hand: event.hand, winner: null, ...change };
    }

    step(event) {
        const you = this.view.you;
        this.playSound(event);
        switch (event.type) {
        case 'deal':
        case 'kitty':
        case 'discard':
            this.display = this.withState(event);
            this.picked = [];
            this.render();
            return STEP_MS[event.type];
        case 'bid':
            this.display = this.withState(event);
            this.render();
            return STEP_MS.bid;
        case 'redeal':
            this.toast('全員がパスしたので、配り直します');
            return STEP_MS.redeal;
        case 'play': {
            const from = event.seat === you ? rectOf($(`#hand .card[data-card="${event.card}"]`)) : rectOf(this.seatEl(event.seat));
            this.display = this.withState(event);
            this.render();
            const target = $(`#trick .card[data-card="${event.card}"]`);
            fly(cardHtml(event.card), from, rectOf(target), { hide: target, size: rectOf(target) });
            if (event.named) this.toast(`ジョーカー：${SUIT_NAMES[event.named]}を出します`);
            return STEP_MS.play;
        }
        case 'trick':
            this.display.winner = event.cards.find(t => t.seat === event.winner).card;
            this.renderTrick();
            this.queue.unshift({ type: 'sweep', winner: event.winner, state: event.state, hand: event.hand });
            return STEP_MS.trick;
        case 'sweep': {
            const rects = [...document.querySelectorAll('#trick .card')].map(el => ({ card: el.dataset.card, rect: rectOf(el) }));
            this.display = this.withState(event);
            this.render();
            const to = rectOf(this.seatEl(event.winner));
            rects.forEach(({ card, rect }, i) => fly(cardHtml(card), rect, to, { delay: i * 40 }));
            return STEP_MS.sweep;
        }
        case 'handEnd':
            this.display = this.withState(event, { hand: [] });
            this.render();
            this.lastRound = event;
            if (this.queue.some(e => e.type === 'end')) return 0;
            this.showRoundResult(event);
            this.paused = true;
            return null;
        case 'end':
            this.display = this.withState(event, { hand: [] });
            this.render();
            this.showResult();
            return null;
        default:
            return 0;
        }
    }

    playSound(event) {
        const you = this.view.you;
        switch (event.type) {
        case 'deal': return music.play('shuffle');
        case 'bid': return event.seat === you ? undefined : music.play(event.bid ? 'notify' : 'select');
        case 'kitty': return music.play('draw');
        case 'play': return music.play(event.seat === you ? 'place' : 'notify');
        case 'trick':
            if (you !== null && teamOf(event.winner) === teamOf(you)) music.play('capture', { delay: 0.15 });
            return;
        case 'handEnd': return music.play(you !== null && event.delta[teamOf(you)] >= 0 && (teamOf(event.contract.seat) === teamOf(you)) === event.made ? 'gain' : 'pay');
        case 'end': return music.play(!event.winners.length ? 'notify' : event.winners.includes(you) ? 'win' : 'lose');
        }
    }

    afterIdle() {
        const view = this.view;
        const phase = this.myPhase();
        if (phase === 'play') {
            this.picked = this.picked.filter(c => view.legal.includes(c));
            if (view.legal.length === 1) this.picked = [view.legal[0]];
        } else if (phase !== 'kitty') this.picked = [];
        if (phase === 'bid') {
            const lowest = LEVEL_CHOICES.find(t => STRAINS.some(s => canBid({ kind: 'tricks', tricks: t, suit: s }, view.contract))) ?? 10;
            if (this.level < lowest) this.level = lowest;
        }
        this.renderHand();
        this.renderActions();
        if (phase && !this.couldAct) music.play('turn', { delay: 0.15 });
        this.couldAct = Boolean(phase);
        if (view.phase === 'end') this.showResult();
    }

    // ---- 描く ----

    // 席から見た位置（観戦者は席0を下にする）
    get base() {
        return this.view.you ?? 0;
    }

    posOf(seat) {
        return POSITIONS[(seat - this.base + 4) % 4];
    }

    seatEl(seat) {
        return this.posOf(seat) === 'bottom' ? $('#me') : $(`.seat[data-pos="${this.posOf(seat)}"]`);
    }

    nameOf(seat) {
        return seat === this.view.you ? 'あなた' : this.view.players[seat].name;
    }

    render() {
        if (!this.display) return;
        const d = this.display;
        $('#round-info').textContent = d.phase === 'end' ? '結果' : `第${d.round}回`;
        this.renderStatus();
        this.renderSeats();
        this.renderTrick();
        this.renderHand();
        this.renderActions();
    }

    renderStatus() {
        const d = this.display;
        const mine = teamOf(this.base);
        const c = d.contract;
        const made = c ? d.players[c.seat].tricks + d.players[partnerOf(c.seat)].tricks : 0;
        const contract = !c ? '<span class="trump-chip none">競りの途中</span>'
            : `<span class="trump-chip">${bidHtml(c)}<b>${bidValue(c)}点</b></span>${d.phase === 'bid' ? '' : `<span class="tricks-chip">${teamOf(c.seat) === mine ? '味方' : '相手'} <b>${made}</b>${c.kind === 'tricks' ? `/${c.tricks}` : ''}</span>`}`;
        const joker = d.jokerSuit ? `<span class="tricks-chip">JK=${suitIcon(d.jokerSuit)}</span>` : '';
        $('#status').innerHTML = `<span class="score"><span class="team mine">味方 <b>${d.scores[mine]}</b></span><span class="team">相手 <b>${d.scores[1 - mine]}</b></span></span><span class="trump">${contract}${joker}</span>`;
    }

    // 席の2行目：競りの言葉か、役と取ったトリック
    seatSub(p) {
        const d = this.display;
        if (d.phase === 'bid') {
            const bid = d.bids.findLast(b => b.seat === p.id);
            if (!bid) return '';
            return bid.bid ? `<span class="say call">${bidHtml(bid.bid)}</span>` : '<span class="say pass">パス</span>';
        }
        if (d.sitOut === p.id) return '<span class="role out">休み</span>';
        const role = d.contract?.seat === p.id ? '<span class="role maker">落札</span>' : '';
        return `${role}<span class="tricks">取 <b>${p.tricks}</b></span>`;
    }

    renderSeats() {
        const d = this.display;
        d.players.forEach(p => {
            const pos = this.posOf(p.id);
            const active = d.turn === p.id && d.phase !== 'end';
            const dealer = d.dealer === p.id ? '<span class="dealer" title="親">親</span>' : '';
            const cls = `${active ? 'active' : ''} ${d.sitOut === p.id ? 'out' : ''}`;
            const html = `<span class="s-name">${escapeHtml(p.name)}</span>${dealer}`;
            if (pos === 'bottom') {
                $('#me').className = `me ${cls}`;
                $('#me').innerHTML = `${html}<span class="s-sub">${this.seatSub(p)}</span>`;
                return;
            }
            const el = $(`.seat[data-pos="${pos}"]`);
            el.className = `seat seat-${pos} ${cls} ${teamOf(p.id) === teamOf(this.base) ? 'ally' : ''}`;
            el.innerHTML = `<div class="s-head">${html}<span class="count">${p.count}枚</span></div><div class="s-sub">${this.seatSub(p)}</div>`;
        });
    }

    renderTrick() {
        const d = this.display;
        let html = d.trick.map(t => `<div class="slot slot-${this.posOf(t.seat)}">${cardHtml(t.card, { cls: t.card === d.winner ? 'winning' : '' })}</div>`).join('');
        if (d.phase === 'bid') html = `<div class="slot slot-center">${backHtml()}<span class="up-note">場の3枚</span></div>`;
        $('#trick').innerHTML = html;
        // オープンミゼールの手札
        const open = d.openHand && d.contract.seat !== this.view.you ? d.openHand : null;
        const box = $('#open-hand');
        box.hidden = !open;
        box.innerHTML = open ? `<span class="open-name">${escapeHtml(this.nameOf(d.contract.seat))}の手札</span>${open.map(c => cardHtml(c, { cls: 'tiny' })).join('')}` : '';
    }

    renderHand() {
        const d = this.display;
        if (!d) return;
        const phase = this.myPhase();
        const legal = phase === 'play' ? this.view.legal : null;
        const trump = d.contract?.kind === 'tricks' && d.contract.suit !== 'N' && d.phase !== 'bid' ? d.contract.suit : null;
        const el = $('#hand');
        el.className = `hand ${phase === 'play' || phase === 'kitty' ? 'playable' : ''} ${d.hand.length > 7 ? 'two-rows' : ''}`;
        const split = d.hand.length > 7 ? Math.ceil(d.hand.length / 2) : d.hand.length;
        const rows = [d.hand.slice(0, split), d.hand.slice(split)].filter(r => r.length);
        el.innerHTML = rows.map(row => `<div class="hand-row">${row.map(card => {
            const cls = [legal && !legal.includes(card) ? 'disabled' : '', this.picked.includes(card) ? 'picked' : ''].join(' ');
            return cardHtml(card, { cls, trump, attrs: phase === 'play' || phase === 'kitty' ? 'role="button"' : '' });
        }).join('')}</div>`).join('');
    }

    renderActions() {
        const view = this.view;
        const d = this.display;
        if (!view || !d) return;
        const box = $('#actions');
        const row = (label, buttons = '') => `<div class="act-label">${label}</div>${buttons}`;
        const group = (buttons, cls = '') => `<div class="act-buttons ${cls}">${buttons}</div>`;
        const phase = this.myPhase();
        let html = '';
        if (phase === 'bid') {
            const high = view.contract;
            const levels = LEVEL_CHOICES.map(t => {
                const open = STRAINS.some(s => canBid({ kind: 'tricks', tricks: t, suit: s }, high));
                return `<button type="button" class="chip-btn ${t === this.level ? 'on' : ''}" data-act="level" data-value="${t}" aria-pressed="${t === this.level}" ${open ? '' : 'disabled'}>${t}</button>`;
            }).join('');
            const suits = STRAINS.map(s => {
                const bid = { kind: 'tricks', tricks: this.level, suit: s };
                return `<button type="button" class="btn primary bid-btn" data-act="bid" data-tricks="${this.level}" data-suit="${s}" aria-label="${this.level}の${SUIT_NAMES[s]}" ${canBid(bid, high) ? '' : 'disabled'}><span>${strainHtml(s)}</span><small>${bidValue(bid)}</small></button>`;
            }).join('');
            const special = [['pass', 'パス', 'secondary', true], ['misere', 'ミゼール', 'primary', canBid({ kind: 'misere' }, high)], ['open', 'オープン', 'primary', canBid({ kind: 'open' }, high)]]
                .map(([act, label, cls, ok]) => `<button type="button" class="btn ${cls} special-btn" data-act="${act}" ${ok ? '' : 'disabled'}>${label}</button>`).join('');
            html = row('取る数を選んで、切り札を押します', group(levels, 'levels') + group(suits, 'suits') + group(special));
        } else if (phase === 'kitty') {
            let joker = '';
            if (this.canNameJoker()) {
                joker = group(['', ...SUITS].map(s => `<button type="button" class="chip-btn ${(this.jokerSuit ?? '') === s ? 'on' : ''}" data-act="joker-suit" data-suit="${s}" aria-pressed="${(this.jokerSuit ?? '') === s}" aria-label="${s ? SUIT_NAMES[s] : '指定しない'}">${s ? suitIcon(s) : 'なし'}</button>`).join(''), 'joker-row');
            }
            html = row(`捨てる札を3枚選びます（${this.picked.length}/3）${joker ? '。JK のスート' : ''}`,
                joker + group(`<button type="button" class="btn primary" data-act="discard" ${this.picked.length === KITTY_SIZE ? '' : 'disabled'}>捨てる</button>`));
        } else if (phase === 'play') {
            if (this.naming()) {
                html = row('ジョーカー：出すスートを指定します', group(jokerLeadSuits(view).map(s => `<button type="button" class="btn primary suit-btn" data-act="play" data-suit="${s}" aria-label="${SUIT_NAMES[s]}">${suitIcon(s)}</button>`).join('')));
            } else {
                html = row(this.picked.length ? 'この札を出します' : '出す札を選びます', group(`<button type="button" class="btn primary" data-act="play" ${this.picked.length ? '' : 'disabled'}>出す</button>`));
            }
        } else if (view.phase === 'end') {
            // 「盤を見る」で閉じたあとも、結果と次の対局へ戻れるようにする
            if (d.phase === 'end') {
                const again = view.you === null ? '' : '<button type="button" class="btn primary" data-end="again">もう一度</button>';
                html = `<span class="end-actions"><button type="button" class="btn secondary" data-end="result">結果</button>${again}</span>`;
            }
        } else if (view.you !== null && d.sitOut === view.you) {
            html = row('<span class="muted">味方がミゼールなので、この回は休みです</span>');
        } else if (this.idle()) {
            const who = escapeHtml(this.nameOf(view.turn));
            html = row(`<span class="muted">${view.phase === 'kitty' ? `${who}が札を入れ替えています` : `${who}の番`}</span>`);
        }
        box.className = `actions ${phase === 'bid' ? 'bidding' : ''}`;
        box.innerHTML = html;
        this.markHint();
    }

    // ---- ダイアログ ----

    teamName(team) {
        const names = [team, team + 2].map(seat => this.nameOf(seat));
        return `${team === teamOf(this.base) ? '味方' : '相手'}（${names.join('・')}）`;
    }

    showLog() {
        const logs = this.view?.logs ?? [];
        $('#log').innerHTML = logs.map(text => `<li class="${/^第\d+回/.test(text) ? 'head' : ''}">${escapeHtml(text)}</li>`).join('');
        $('#log-dialog').showModal();
        $('#log').scrollTop = $('#log').scrollHeight;
    }

    summaryHtml(hand) {
        const c = hand.contract;
        const good = (teamOf(c.seat) === teamOf(this.base)) === hand.made;
        const need = c.kind === 'tricks' ? `（${c.tricks}以上で成功）` : '（1つも取らなければ成功）';
        return `<div><b>${escapeHtml(this.nameOf(c.seat))}</b>の宣言：${bidHtml(c)}</div>
            <div>落札した組は <b>${hand.tricks}</b> トリック${need}</div>
            <div class="kind ${good ? 'good' : 'bad'}">${hand.made ? (hand.slam ? '全部取って成功' : '成功') : '失敗'}</div>`;
    }

    scoreRows(scores, delta, winTeam = null) {
        const mine = teamOf(this.base);
        return [mine, 1 - mine].map(team => `<li class="${team === mine ? 'mine' : ''} ${team === winTeam ? 'winner' : ''}">
            <span class="r-name">${escapeHtml(this.teamName(team))}</span>
            <span class="r-plus">${delta && delta[team] ? (delta[team] > 0 ? `+${delta[team]}` : delta[team]) : ''}</span>
            <b class="r-score">${scores[team]}</b></li>`).join('');
    }

    showRoundResult(hand) {
        $('#round-title').textContent = `第${hand.round}回の結果`;
        $('#round-summary').innerHTML = this.summaryHtml(hand);
        $('#round-list').innerHTML = this.scoreRows(hand.scores, hand.delta);
        $('#round-result').showModal();
    }

    // ローカル対戦の結果を記録に送る。オンラインはサーバーが記録する
    record(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || view.phase !== 'end') return;
        const id = `${GAME}-${controller.game.options.startedAt}`;
        if (this.recordedId === id) return;
        this.recordedId = id;
        recordResult({ game: GAME, id, outcome: outcomeFromWinners(view.winners, view.you, PLAYERS) });
    }

    showResult() {
        const view = this.view;
        if (!view || view.phase !== 'end' || this.shownResult === this.controller) return;
        this.shownResult = this.controller;
        this.record(view);
        const winTeam = view.winners.length ? teamOf(view.winners[0]) : null;
        $('#result-title').textContent = winTeam === null ? '引き分け'
            : view.you === null ? `${view.winners.map(seat => view.players[seat].name).join('・')}の組の勝ち` : winTeam === teamOf(this.base) ? '味方の勝ち' : '相手の勝ち';
        const last = view.lastHand;
        $('#result-summary').hidden = !last;
        $('#result-summary').innerHTML = last ? this.summaryHtml(last) : '';
        $('#result-list').innerHTML = this.scoreRows(view.scores, last?.delta, winTeam);
        $('#again').hidden = view.you === null;
        $('#result').showModal();
    }

    toast(message) {
        const el = $('#toast');
        el.textContent = message;
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 1900);
    }
}
