/**
 * 画面（タイトル・ゲーム・配りの結果・最後の結果・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 届いた出来事を順に再生して見せる（各出来事には、その時点の全員に見せてよい状態と、自分の手札が付いている）
 * 席は、自分を下にして、番の順に 右 → 上 → 左 と並べる（3人は 右 → 左）
 */

import { LEVELS, normalizeLevel } from './cpu-player.js';
import {
    CHIEN_SIZE, EXCUSE, BIDS, BID_NAMES, BID_MULTIPLIERS, TARGETS, PLAYER_CHOICES,
    isTrump, isBout, sortCards, discardable, tallyTricks, cardText
} from './rules.js';
import { CYCLE_CHOICES, normalizeCycles, normalizePlayers } from './game.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl, GAME } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { renderHelpPictures } from './help-pictures.js';
import { symbolsSvg, cardHtml, backHtml } from './art.js';
import { fly, rectOf } from './animator.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const SETTINGS_KEY = 'french-tarot.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3'];
const POSITIONS = { 3: ['bottom', 'right', 'left'], 4: ['bottom', 'right', 'top', 'left'] };
const STEP_MS = { deal: 600, bid: 550, chien: 2400, start: 500, poignee: 1600, play: 400, trick: 800, sweep: 450, redeal: 900 };

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const loadSettings = (key = SETTINGS_KEY) => {
    const saved = loadJson(key, {}) ?? {};
    return { level: normalizeLevel(saved.level), players: normalizePlayers(saved.players), cycles: normalizeCycles(saved.cycles) };
};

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
        this.chelem = false;        // 伏せるときに、全部取る宣言をするか
        this.hint = null;
        this.online = new NetplayLobby({
            title: 'フレンチタロット',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 800,
            minPlayers: 3,
            maxPlayers: 4,
            settings: [
                { key: 'cycles', label: '回数', options: CYCLE_CHOICES.map(n => ({ value: String(n), label: `${n}周` })) },
                cpuLevelSetting()
            ],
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
        $('#title-art').innerHTML = ['KH', EXCUSE, 'a21', 'a01', 'QS'].map((card, i) => cardHtml(card, { cls: `fan fan-${i}` })).join('');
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
        else document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        this.hint = null;
        this.picked = [];
        this.chelem = false;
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
        const { level, players: count, cycles } = this.settings;
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, ...CPU_NAMES.slice(0, count - 1).map(name => ({ name, isCPU: true, cpuLevel: level }))];
        this.startGame({ players, options: { startedAt: Date.now(), cycles } });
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
        const choose = (id, apply) => $(id).addEventListener('click', (event) => {
            const button = event.target.closest('button[data-value]');
            if (!button) return;
            apply(button.dataset.value);
            saveJson(SETTINGS_KEY, this.settings);
            this.renderSetup();
        });
        choose('#level', (v) => { this.settings.level = normalizeLevel(v); });
        choose('#count', (v) => { this.settings.players = normalizePlayers(v); });
        choose('#cycles', (v) => { this.settings.cycles = normalizeCycles(v); });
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
            const end = event.target.closest('[data-end]')?.dataset.end;
            if (end === 'result') return $('#result').showModal();
            if (end === 'again') return $('#again').click();
            const button = event.target.closest('button[data-act]');
            if (button && !button.disabled) this.act(button.dataset.act, button.dataset);
        });
        // 結果の窓を閉じたら（盤を見る）、操作の欄に「結果」と「もう一度」を出す
        $('#result').addEventListener('close', () => {
            if (!this.controller || $('#result').open || this.view?.phase !== 'end') return;
            this.renderActions();
        });
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    renderSetup() {
        const segment = (id, list, current) => {
            $(id).innerHTML = list.map(([value, label]) => `<button type="button" data-value="${value}" role="radio" aria-checked="${value === String(current)}" class="${value === String(current) ? 'on' : ''}">${label}</button>`).join('');
        };
        segment('#count', PLAYER_CHOICES.map(n => [String(n), `${n}人`]), this.settings.players);
        segment('#level', Object.entries(LEVELS), this.settings.level);
        segment('#cycles', CYCLE_CHOICES.map(n => [String(n), `${n}周`]), this.settings.cycles);
    }

    // ---- 操作 ----

    idle() {
        return this.queue.length === 0 && this.timer === null && !this.stepping && !this.paused;
    }

    // いま自分が操作する段階（'bid'・'discard'・'play'）。番でなければ null
    myPhase() {
        const view = this.view;
        return view && this.idle() && view.you !== null && view.turn === view.you ? view.phase : null;
    }

    act(name, data) {
        const phase = this.myPhase();
        if (!phase) return;
        if (name === 'chelem') {
            this.chelem = !this.chelem;
            music.play('select');
            return this.renderActions();
        }
        if (name === 'play') return this.playPicked();
        this.hint = null;
        if (phase === 'bid') {
            music.play('select');
            this.controller.send(name === 'pass' ? { type: 'pass' } : { type: 'bid', bid: data.bid });
        } else if (name === 'discard' && this.picked.length === CHIEN_SIZE) {
            const cards = this.picked;
            this.picked = [];
            this.controller.send({ type: 'discard', cards, chelem: this.chelem });
        } else if (name === 'poignee') this.controller.send({ type: 'poignee' });
    }

    pickCard(card) {
        const phase = this.myPhase();
        if (phase === 'discard') {
            music.play('select');
            const rule = discardable(this.view.hand);
            if (this.picked.includes(card)) this.picked = this.picked.filter(c => c !== card);
            else if (!rule.cards.includes(card)) return this.reject(isBout(card) || card[0] === 'K' ? '王と1・21・愚者は伏せられません' : '切り札は、ほかに伏せる札がないときだけ伏せられます');
            else if (this.picked.length < CHIEN_SIZE) this.picked = [...this.picked, card];
            else this.toast('伏せるのは6枚です');
        } else if (phase === 'play') {
            if (!this.view.legal.includes(card)) return this.reject(this.illegalReason());
            const again = this.picked[0] === card;
            this.picked = [card];
            if (again) return this.playPicked();
            music.play('select');
        } else return;
        this.renderHand();
        this.renderActions();
    }

    reject(message) {
        music.play('error');
        this.toast(message);
    }

    illegalReason() {
        const { legal, trick } = this.view;
        if (legal.some(c => isTrump(c))) {
            const first = trick.find(t => t.card !== EXCUSE);
            return first && !isTrump(first.card) && legal.some(c => !isTrump(c) && c !== EXCUSE) ? '出されたスートを出します' : '出ている切り札より強い切り札があれば、それを出します';
        }
        return '出されたスートを出します';
    }

    playPicked() {
        const card = this.picked[0];
        if (!card) return;
        this.picked = [];
        this.hint = null;
        this.controller?.send({ type: 'play', card });
    }

    showHint() {
        if (!this.myPhase() || this.controller.isOnline) return;
        const command = this.controller.hint();
        if (!command) return;
        music.play('select');
        this.hint = { at: this.controller.game.commands.length, command };
        if (command.type === 'play') this.picked = [command.card];
        if (command.type === 'discard') this.picked = [...command.cards];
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
        if (c.type === 'play') mark(`#hand .card[data-card="${c.card}"]`);
        if (c.type === 'discard') c.cards.forEach(card => mark(`#hand .card[data-card="${card}"]`));
        mark(c.type === 'bid' ? `#actions [data-act="bid"][data-bid="${c.bid}"]` : `#actions [data-act="${c.type}"]`);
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
        return { ...structuredClone(view), winner: null, chienShown: null };
    }

    withState(event, change = {}) {
        return { ...structuredClone(event.state), you: this.view.you, hand: event.hand, winner: null, chienShown: null, tricksDone: this.display.tricksDone ?? [], ...change };
    }

    step(event) {
        const you = this.view.you;
        this.playSound(event);
        switch (event.type) {
        case 'deal':
            this.display = this.withState(event, { tricksDone: [] });
            this.picked = [];
            this.chelem = false;
            this.render();
            return STEP_MS.deal;
        case 'bid':
        case 'start':
            this.display = this.withState(event);
            this.picked = [];
            this.render();
            return STEP_MS[event.type];
        case 'chien':
            this.display = this.withState(event, { chienShown: event.added });
            this.picked = [];
            this.render();
            this.toast(`${this.nameOf(event.seat)}が場の6枚を取ります`);
            return STEP_MS.chien;
        case 'poignee':
            this.display = this.withState(event);
            this.render();
            this.toast(`${this.nameOf(event.seat)}がポワニエ（切り札${event.cards.length}枚）`);
            return STEP_MS.poignee;
        case 'redeal':
            this.toast('全員がパスしたので、配り直します');
            return STEP_MS.redeal;
        case 'play': {
            const from = event.seat === you ? rectOf($(`#hand .card[data-card="${event.card}"]`)) : rectOf(this.seatEl(event.seat));
            this.display = this.withState(event);
            this.render();
            const target = $(`#trick .card[data-card="${event.card}"]`);
            fly(cardHtml(event.card), from, rectOf(target), { hide: target, size: rectOf(target) });
            return STEP_MS.play;
        }
        case 'trick':
            this.display.trick = event.cards;
            this.display.winner = event.cards.find(t => t.seat === event.winner).card;
            this.renderTrick();
            this.queue.unshift({ type: 'sweep', winner: event.winner, cards: event.cards, state: event.state, hand: event.hand });
            return STEP_MS.trick;
        case 'sweep': {
            const rects = [...document.querySelectorAll('#trick .card')].map(el => ({ card: el.dataset.card, rect: rectOf(el) }));
            this.display = this.withState(event, { tricksDone: [...(this.display.tricksDone ?? []), { plays: event.cards, winner: event.winner }] });
            this.render();
            const to = rectOf(this.seatEl(event.winner));
            rects.forEach(({ card, rect }, i) => fly(cardHtml(card), rect, to, { delay: i * 40 }));
            return STEP_MS.sweep;
        }
        case 'handEnd':
            this.display = this.withState(event, { hand: [] });
            this.render();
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
        case 'chien': return music.play('draw');
        case 'poignee': return music.play('notify');
        case 'play': return music.play(event.seat === you ? 'place' : 'notify');
        case 'trick':
            if (event.winner === you) music.play('capture', { delay: 0.15 });
            return;
        case 'handEnd': return music.play(you !== null && event.deltas[you] >= 0 ? 'gain' : 'pay');
        case 'end': return music.play(!event.winners.length ? 'notify' : event.winners.includes(you) ? 'win' : 'lose');
        }
    }

    afterIdle() {
        const view = this.view;
        const phase = this.myPhase();
        if (phase === 'play') {
            this.picked = this.picked.filter(c => view.legal.includes(c));
            if (view.legal.length === 1) this.picked = [view.legal[0]];
        } else if (phase !== 'discard') this.picked = [];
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
        const n = this.view.players.length;
        return POSITIONS[n][(seat - this.base + n) % n];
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
        $('#round-info').textContent = d.phase === 'end' ? '結果' : `第${d.round}/${d.deals}回`;
        this.renderStatus();
        this.renderSeats();
        this.renderTrick();
        this.renderHand();
        this.renderActions();
    }

    // 帯：宣言と、宣言した側が取った点（トリックの分）と要る点
    renderStatus() {
        const d = this.display;
        const c = d.contract;
        if (!c || d.phase === 'bid') {
            $('#status').innerHTML = `<span class="trump-chip none">${c ? `いまの宣言：${BID_NAMES[c.bid]}` : '競りの途中'}</span>`;
            return;
        }
        const { half, bouts } = tallyTricks(d.tricksDone ?? [], c.seat, []);
        $('#status').innerHTML = `<span class="trump-chip">${escapeHtml(this.nameOf(c.seat))}：${BID_NAMES[c.bid]}${d.chelem ? '・シュレム' : ''}</span>
            <span class="tricks-chip" title="宣言した人が取った点（伏せた札は含まない）と、要る点">取 <b>${half / 2}</b>点／要 <b>${TARGETS[bouts]}</b></span>`;
    }

    seatSub(p) {
        const d = this.display;
        if (d.phase === 'bid') {
            const bid = d.bids.find(b => b.seat === p.id);
            if (!bid) return '';
            return bid.bid ? `<span class="say call">${BID_NAMES[bid.bid].replace('ガルド・', '')}</span>` : '<span class="say pass">パス</span>';
        }
        const role = d.contract?.seat === p.id ? '<span class="role maker">宣言</span>' : '';
        return `${role}<span class="tricks">取 <b>${p.tricks}</b></span>`;
    }

    renderSeats() {
        const d = this.display;
        document.querySelectorAll('.seat').forEach(el => { el.hidden = !POSITIONS[d.players.length].includes(el.dataset.pos); });
        d.players.forEach(p => {
            const pos = this.posOf(p.id);
            const active = d.turn === p.id && d.phase !== 'end';
            const dealer = d.dealer === p.id ? '<span class="dealer" title="親">親</span>' : '';
            const cls = active ? 'active' : '';
            const html = `<span class="s-name">${escapeHtml(p.name)}</span>${dealer}`;
            if (pos === 'bottom') {
                $('#me').className = `me ${cls}`;
                $('#me').innerHTML = `${html}<span class="s-sub">${this.seatSub(p)}</span><span class="s-score">${p.score}点</span>`;
                return;
            }
            const el = $(`.seat[data-pos="${pos}"]`);
            el.className = `seat seat-${pos} ${cls}`;
            el.innerHTML = `<div class="s-head">${html}</div><div class="s-sub">${this.seatSub(p)}</div><div class="s-sub"><span class="s-score">${p.score}点</span><span class="count">${p.count}枚</span></div>`;
        });
    }

    renderTrick() {
        const d = this.display;
        let html = d.trick.map(t => `<div class="slot slot-${this.posOf(t.seat)}">${cardHtml(t.card, { cls: t.card === d.winner ? 'winning' : '' })}</div>`).join('');
        if (d.phase === 'bid') html = `<div class="slot slot-center">${backHtml()}<span class="up-note">場の6枚</span></div>`;
        $('#trick').innerHTML = html;
        // 場の6枚を取るときと、ポワニエは、卓の下に並べて見せる
        const box = $('#open-hand');
        const poignee = d.phase === 'play' && (d.tricksDone ?? []).length === 0 && d.trick.length === 0 ? d.poignees?.at(-1) : null;
        const open = d.chienShown ?? poignee?.cards ?? null;
        box.hidden = !open;
        box.innerHTML = open ? `<span class="open-name">${d.chienShown ? '場の6枚' : 'ポワニエ'}</span>${open.map(c => cardHtml(c, { cls: 'tiny' })).join('')}` : '';
    }

    renderHand() {
        const d = this.display;
        if (!d) return;
        const phase = this.myPhase();
        const legal = phase === 'play' ? this.view.legal : phase === 'discard' ? discardable(this.view.hand).cards : null;
        const cards = sortCards(d.hand);
        const rows = Math.max(1, Math.ceil(cards.length / 10));
        const per = Math.ceil(cards.length / rows) || 1;
        const el = $('#hand');
        el.className = `hand ${phase === 'play' || phase === 'discard' ? 'playable' : ''} rows-${rows}`;
        el.style.setProperty('--per', Math.max(8, per));
        el.innerHTML = Array.from({ length: rows }, (_, i) => cards.slice(i * per, (i + 1) * per)).map(row => `<div class="hand-row">${row.map(card => {
            const cls = [legal && !legal.includes(card) ? 'disabled' : '', this.picked.includes(card) ? 'picked' : ''].join(' ');
            return cardHtml(card, { cls, attrs: phase === 'play' || phase === 'discard' ? 'role="button"' : '' });
        }).join('')}</div>`).join('');
    }

    // 終局の盤を見ている間の、操作の欄（観戦者には「もう一度」を出さない）
    renderEndActions() {
        const again = this.view.you === null ? '' : '<button type="button" class="btn primary" data-end="again">もう一度</button>';
        return `<div class="act-buttons"><button type="button" class="btn secondary" data-end="result">結果</button>${again}</div>`;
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
            const high = view.contract ? BIDS.indexOf(view.contract.bid) : -1;
            const bids = BIDS.map((bid, i) => `<button type="button" class="btn primary bid-btn" data-act="bid" data-bid="${bid}" ${i > high ? '' : 'disabled'}><span>${BID_NAMES[bid].replace('ガルド・', '')}</span><small>×${BID_MULTIPLIERS[bid]}</small></button>`).join('');
            html = row('宣言するか、パスします', group(bids, 'suits') + group('<button type="button" class="btn secondary" data-act="pass">パス</button>'));
        } else if (phase === 'discard') {
            html = row(`伏せる札を6枚選びます（${this.picked.length}/6）`, group(`<button type="button" class="btn toggle ${this.chelem ? 'on' : ''}" data-act="chelem" aria-pressed="${this.chelem}">シュレム宣言</button>
                <button type="button" class="btn primary" data-act="discard" ${this.picked.length === CHIEN_SIZE ? '' : 'disabled'}>伏せる</button>`));
        } else if (phase === 'play') {
            const poignee = view.canPoignee ? '<button type="button" class="btn secondary" data-act="poignee">ポワニエを見せる</button>' : '';
            html = row(this.picked.length ? `${cardText(this.picked[0])}を出します` : '出す札を選びます', group(`${poignee}<button type="button" class="btn primary" data-act="play" ${this.picked.length ? '' : 'disabled'}>出す</button>`));
        } else if (view.phase === 'end') {
            html = $('#result').open || !this.idle() ? '' : this.renderEndActions();
        } else if (this.idle()) {
            const who = escapeHtml(this.nameOf(view.turn));
            html = row(`<span class="muted">${view.phase === 'discard' ? `<span class="nm">${who}</span>が札を伏せています` : `<span class="nm">${who}</span>の番`}</span>`);
        }
        box.className = `actions ${phase === 'bid' ? 'bidding' : ''}`;
        box.innerHTML = html;
        this.markHint();
    }

    // ---- ダイアログ ----

    showLog() {
        const logs = this.view?.logs ?? [];
        $('#log').innerHTML = logs.map(text => `<li class="${/^第\d+回/.test(text) ? 'head' : ''}">${escapeHtml(text)}</li>`).join('');
        $('#log-dialog').showModal();
        $('#log').scrollTop = $('#log').scrollHeight;
    }

    summaryHtml(hand) {
        const c = hand.contract;
        const good = (c.seat === this.base) === hand.made;
        const signed = (n) => (n >= 0 ? `+${n}` : `−${-n}`);
        const extra = [
            hand.petit ? `切り札の1を最後に${hand.petit > 0 ? '取った' : '取られた'}（${signed(hand.petit * 10 * BID_MULTIPLIERS[c.bid])}）` : '',
            hand.poignee ? `ポワニエ ${hand.poignee}点` : '',
            hand.chelem ? `シュレム ${signed(hand.chelem)}` : ''
        ].filter(Boolean).map(text => `<div>${text}</div>`).join('');
        const chien = hand.chien.length ? `<div class="chien">場の6枚 ${hand.chien.map(card => cardHtml(card, { cls: 'tiny' })).join('')}</div>` : '';
        return `<div><b>${escapeHtml(this.nameOf(c.seat))}</b>の宣言：${BID_NAMES[c.bid]}（×${BID_MULTIPLIERS[c.bid]}）</div>
            <div>取った点 <b>${hand.half / 2}</b> ／ 要る点 <b>${TARGETS[hand.bouts]}</b>（1・21・愚者 ${hand.bouts}枚）</div>${extra}${chien}
            <div class="kind ${good ? 'good' : 'bad'}">${hand.made ? '成功' : '失敗'}：相手1人につき ${signed(hand.score)}点</div>`;
    }

    scoreRows(scores, deltas, winners = []) {
        const order = [...scores.keys()].sort((a, b) => scores[b] - scores[a]);
        return order.map(seat => `<li class="${seat === this.view.you ? 'mine' : ''} ${winners.includes(seat) ? 'winner' : ''}">
            <span class="r-name">${escapeHtml(this.nameOf(seat))}</span>
            <span class="r-plus">${deltas ? (deltas[seat] > 0 ? `+${deltas[seat]}` : deltas[seat]) : ''}</span>
            <b class="r-score">${scores[seat]}</b></li>`).join('');
    }

    showRoundResult(hand) {
        $('#round-title').textContent = `第${hand.round}回の結果`;
        $('#round-summary').innerHTML = this.summaryHtml(hand);
        $('#round-list').innerHTML = this.scoreRows(hand.scores, hand.deltas);
        $('#round-result').showModal();
    }

    // ローカル対戦の結果を記録に送る。オンラインはサーバーが記録する
    record(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || view.phase !== 'end') return;
        const id = `${GAME}-${controller.game.options.startedAt}`;
        if (this.recordedId === id) return;
        this.recordedId = id;
        recordResult({ game: GAME, id, outcome: outcomeFromWinners(view.winners, view.you, view.players.length) });
    }

    showResult() {
        const view = this.view;
        if (!view || view.phase !== 'end' || this.shownResult === this.controller) return;
        this.shownResult = this.controller;
        this.record(view);
        const { winners } = view;
        $('#result-title').textContent = !winners.length ? '引き分け' : winners.includes(view.you) ? (winners.length > 1 ? '同点で勝ち' : 'あなたの勝ち') : `${winners.map(i => this.nameOf(i)).join('と')}の勝ち`;
        const last = view.lastHand;
        $('#result-summary').hidden = !last;
        $('#result-summary').innerHTML = last ? this.summaryHtml(last) : '';
        $('#result-list').innerHTML = this.scoreRows(view.players.map(p => p.score), last?.deltas, winners);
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
