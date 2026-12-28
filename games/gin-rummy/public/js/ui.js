/**
 * 画面（タイトル・ゲーム・ハンドの結果・最後の結果・履歴・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 届いたイベントを順に再生して見せる（各イベントには、その時点の全員に見せてよい状態が付いている）
 * 自分の手札は、配る・引く・捨てる・レイオフのイベントで追いかける（再生の途中では、ビューの手札より遅れている）
 * 席は、相手を上に、自分を下に置く
 */

import {
    TARGET_CHOICES, MIN_PLAYERS, MAX_PLAYERS, KNOCK_MAX, GIN_BONUS, UNDERCUT_BONUS, cardText, sortCards, bestArrangement, deadwoodOf,
    canLayoff, layoffMoves, normalizeTarget, handPoints, rankOf, VOID_STOCK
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
import * as Motion from './motion/motion.js';
import { notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'gin-rummy';
const SETTINGS_KEY = 'gin-rummy.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3', 'CPU4'];
const SORT_MODES = { meld: '組順', rank: '数字順', suit: 'マーク順' };
// 再生の間（ミリ秒）
const STEP_MS = { deal: 700, pass: 600, draw: 420, discard: 400, knock: 1100, layoff: 520 };
const BANNER_MS = 1000;
// ノックの上限の決め方
const LIMITS = { off: '10点まで', on: '最初の札' };
const limitOf = (state) => state.knockMax ?? KNOCK_MAX;
const SCORING = { off: '1本勝負', on: 'ハリウッド' };
// 席の点の表示。ハリウッド式は3本を並べ、取った勝負に★
const scoreText = (games, seat, score) => (games
    ? games.map(g => `${g.winner === seat ? '★' : ''}${g.scores[seat]}`).join(' / ')
    : `${score}点`);
const KIND_TEXT = { knock: 'ノック', gin: 'ジン', undercut: 'アンダーカット', draw: '流れた' };

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const normalizeSort = (mode) => (Object.hasOwn(SORT_MODES, mode) ? mode : 'meld');
const withoutCard = (hand, card) => hand.filter(c => c !== card);

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = JSON.parse(localStorage.getItem(key) ?? '{}');
        return { level: normalizeLevel(saved.level), target: normalizeTarget(saved.target), sort: normalizeSort(saved.sort), oklahoma: saved.oklahoma === 'on' ? 'on' : 'off', hollywood: saved.hollywood === 'on' ? 'on' : 'off' };
    } catch {
        return { level: 'normal', target: normalizeTarget(), sort: 'meld', oklahoma: 'off', hollywood: 'off' };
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
        this.paused = false;    // ハンドの結果を見ている間は、再生を止める
        this.lastSeq = 0;
        this.picked = null;     // 選んだ札（1枚）
        this.fresh = [];        // 取ったばかりの札（印を付ける）
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）。部屋の設定で、目標の点と CPU の強さを選ぶ
        this.online = new NetplayLobby({
            title: 'ジンラミー',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 600,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [
                { key: 'target', label: '目標点', options: TARGET_CHOICES.map(n => ({ value: String(n), label: `${n}点` })) },
                { key: 'oklahoma', label: 'ノックの上限', options: Object.entries(LIMITS).map(([value, label]) => ({ value, label })) },
                { key: 'hollywood', label: '点の付け方', options: Object.entries(SCORING).map(([value, label]) => ({ value, label })) },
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
        this.fresh = [];
        this.queue = [];
        this.paused = false;
        this.couldAct = false;
        clearTimeout(this.timer);
        this.timer = null;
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

    // オンライン対戦は、確かめてから部屋を出る（自分で出たら負け）
    goHome() {
        if (this.controller?.isOnline) return this.online.confirmLeave();
        this.showTitle();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const { target, level, oklahoma, hollywood } = this.settings;
        const cpuName = CPU_NAMES[0];
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, { name: cpuName, isCPU: true }];
        this.startGame({ players, options: { target, ...(oklahoma === 'on' ? { oklahoma: true } : {}), ...(hollywood === 'on' ? { hollywood: true } : {}) }, level });
    }

    // 結果の「もう一度」：終わった対局を始めたときの設定で始める（タイトルの選びは変えない）
    playAgain() {
        if (!loadStartSettings(START_KEY)) return this.newGame();
        const chosen = this.settings;
        this.settings = { ...chosen, ...loadSettings(START_KEY), sort: chosen.sort };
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
        choose('#target', 'data-target', (b) => { this.settings.target = normalizeTarget(b.dataset.target); });
        choose('#limit', 'data-limit', (b) => { this.settings.oklahoma = b.dataset.limit === 'on' ? 'on' : 'off'; });
        choose('#scoring', 'data-scoring', (b) => { this.settings.hollywood = b.dataset.scoring === 'on' ? 'on' : 'off'; });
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
        $('#stock-btn').addEventListener('click', () => this.drawFrom('stock'));
        $('#discard-btn').addEventListener('click', () => this.drawFrom('discard'));
        $('#melds').addEventListener('click', (event) => {
            const meld = event.target.closest('.meld[data-meld]');
            if (meld) this.tapMeld(meld.dataset.meld);
        });
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (!button || button.disabled) return;
            this.act(button.dataset.act);
        });
        $('#me').addEventListener('click', (event) => {
            if (!event.target.closest('.sort-btn')) return;
            const modes = Object.keys(SORT_MODES);
            this.settings.sort = modes[(modes.indexOf(this.settings.sort) + 1) % modes.length];
            saveSettings(this.settings);
            this.renderMe();
            this.renderHand();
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
        $('#target').innerHTML = TARGET_CHOICES.map(n => segment('target', n, `${n}点`, n === s.target)).join('');
        $('#limit').innerHTML = Object.entries(LIMITS).map(([key, label]) => segment('limit', key, label, key === s.oklahoma)).join('');
        $('#scoring').innerHTML = Object.entries(SCORING).map(([key, label]) => segment('scoring', key, label, key === s.hollywood)).join('');
        const notes = [s.oklahoma === 'on' ? '上限は最初の札' : '', s.hollywood === 'on' ? 'ハリウッド' : ''].filter(Boolean);
        $('.more-note').textContent = notes.length ? `：${notes.join('・')}` : '';
    }

    renderTitleArt() {
        $('#title-art').innerHTML = ['AS', 'KH', 'QD', 'JC', 'TS'].map((card, i) => cardHtml(card, { cls: `fan fan-${i}` })).join('');
    }

    // ---- 操作 ----

    idle() {
        return this.queue.length === 0 && this.timer === null && !this.paused;
    }

    mine() {
        const view = this.view;
        return !!view && this.idle() && view.turn === view.you;
    }

    // 自分の番の、取る段階か・捨てる段階か・レイオフの段階か
    canDraw() {
        return this.mine() && this.view.phase === 'draw';
    }

    canDiscard() {
        return this.mine() && this.view.phase === 'discard';
    }

    canLayoffNow() {
        return this.mine() && this.view.phase === 'layoff';
    }

    canAct() {
        return this.canDiscard() || this.canLayoffNow();
    }

    drawFrom(from) {
        if (!this.canDraw()) return;
        if (this.view.offer === 3 && from === 'discard') {
            music.play('error');
            this.toast('2人ともパスしたので、山札から引きます');
            return;
        }
        if ((this.view.offer === 1 || this.view.offer === 2) && from === 'stock') {
            music.play('error');
            this.toast('はじめの上札を、取るかパスします');
            return;
        }
        this.picked = null;
        this.controller?.send({ type: 'draw', from });
    }

    pickCard(card) {
        if (this.canDraw()) {
            music.play('error');
            this.toast('先に、山札か捨て札を取ります');
            return;
        }
        if (!this.canAct()) return;
        music.play(this.picked === card ? 'cancel' : 'select');
        this.picked = this.picked === card ? null : card;
        this.renderHand();
        this.renderMelds();
        this.renderActions();
        this.renderMe();
    }

    reject(message) {
        music.play('error');
        this.toast(message);
    }

    act(act) {
        if (act === 'draw-stock') return this.drawFrom('stock');
        if (act === 'draw-discard') return this.drawFrom('discard');
        if (act === 'pass') {
            if (!this.canDraw()) return undefined;
            this.picked = null;
            return this.controller?.send({ type: 'pass' });
        }
        if (act === 'done') {
            if (!this.canLayoffNow()) return undefined;
            this.picked = null;
            return this.controller?.send({ type: 'done' });
        }
        if (!this.canDiscard()) return undefined;
        const card = this.picked;
        if (!card) return this.reject('捨てる札を選びます');
        if (card === this.view.taken) return this.reject('取った捨て札は、その番には捨てられません');
        this.picked = null;
        return this.controller?.send({ type: act === 'knock' ? 'knock' : 'discard', card });
    }

    // 選んだ札を、ノックされた組に足す
    tapMeld(id) {
        if (!this.canLayoffNow()) return;
        const meld = this.view.show?.melds.find(m => m.id === id);
        if (!meld) return;
        if (!this.picked) return this.reject('足す札を選んでから、足したい組を押します');
        if (!canLayoff(meld, this.picked)) return this.reject('その札は、その組には足せません');
        const card = this.picked;
        this.picked = null;
        this.controller?.send({ type: 'layoff', card, meld: id });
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
            this.fresh = this.freshFrom(this.view);
            this.render();
            this.afterIdle();
            return;
        }
        const event = this.queue.shift();
        this.timer = 'playing'; // 描いているあいだは、操作を受け付けない
        const delay = this.step(event);
        if (delay === null) return;
        const wait = delay;
        if (wait === 0) return this.pump();
        Motion.read(delay);
        this.timer = setTimeout(() => this.pump(), wait);
    }

    fromView(view) {
        return structuredClone(view);
    }

    // 取ったばかりの札（捨て札から取って、まだ手札にある札）に印を付ける
    freshFrom(view) {
        const me = view.players[view.you];
        return view.you !== null && me ? [...me.known] : [];
    }

    // イベントの状態に、画面で追いかける自分の手札を足す
    withState(event, change = {}) {
        return { ...structuredClone(event.state), you: this.view.you, hand: this.display.hand, ...change };
    }

    nameOf(seat) {
        return seat === this.view.you ? 'あなた' : this.view.players[seat].name;
    }

    // 札が出る前の位置（自分の手札の札か、相手の席）
    sourceRect(seat, card) {
        return seat === this.view.you ? rectOf($(`#hand .card[data-card="${card}"]`)) ?? rectOf($('#me')) : rectOf(this.seatEl(seat));
    }

    // イベントを display に当てて描く。次までの間（ミリ秒）を返す。null なら止める
    step(event) {
        const you = this.view.you;
        this.playSound(event);
        switch (event.type) {
        case 'deal':
            this.display = this.withState(event, { hand: event.hand });
            this.picked = null;
            this.fresh = [];
            this.render();
            this.dealIn();
            return STEP_MS.deal;
        case 'turn':
            this.display = this.withState(event);
            this.picked = null;
            this.render();
            return 0;
        case 'pass':
            this.display = this.withState(event);
            this.render();
            this.banner(`${this.nameOf(event.seat)}：パス`);
            return STEP_MS.pass;
        case 'draw': {
            const mine = event.seat === you;
            const from = rectOf(event.from === 'stock' ? $('#stock-btn .card') : $('#discard-btn .card')) ?? rectOf(event.from === 'stock' ? $('#stock-btn') : $('#discard-btn'));
            const hand = mine && event.card ? [...this.display.hand, event.card] : this.display.hand;
            this.display = this.withState(event, { hand });
            this.fresh = mine && event.from === 'discard' ? [event.card] : [];
            this.render();
            const html = event.card ? cardHtml(event.card) : backHtml();
            if (mine) {
                const target = $(`#hand .card[data-card="${event.card}"]`);
                fly(html, from, rectOf(target), { hide: target, size: rectOf(target) });
            } else {
                fly(event.from === 'discard' ? html : backHtml(), from, rectOf(this.seatEl(event.seat)));
            }
            return STEP_MS.draw;
        }
        case 'discard':
        case 'knock': {
            const from = this.sourceRect(event.seat, event.card);
            this.display = this.withState(event, { hand: event.seat === you ? withoutCard(this.display.hand, event.card) : this.display.hand });
            this.fresh = this.fresh.filter(c => this.display.hand.includes(c));
            this.render();
            const target = $('#discard-btn .card');
            fly(cardHtml(event.card), from, rectOf(target), { hide: target, size: rectOf(target) });
            if (event.type === 'knock') this.banner(event.gin ? 'ジン！' : 'ノック！');
            return event.type === 'knock' ? STEP_MS.knock : STEP_MS.discard;
        }
        case 'layoff': {
            const from = this.sourceRect(event.seat, event.card);
            this.display = this.withState(event, { hand: event.seat === you ? withoutCard(this.display.hand, event.card) : this.display.hand });
            this.render();
            const target = $(`#melds .meld[data-meld="${event.meldId}"] .card[data-card="${event.card}"]`);
            fly(cardHtml(event.card), from, rectOf(target), { hide: target, size: rectOf(target) });
            return STEP_MS.layoff;
        }
        case 'roundEnd':
            this.display = this.withState(event, { hand: [] });
            this.picked = null;
            this.fresh = [];
            this.render();
            this.showRoundResult(event, this.queue[0]?.type === 'end');
            this.paused = true;
            return null;
        case 'end':
            this.display = this.withState(event, { hand: [] });
            this.render();
            this.showResult(event);
            this.timer = null;
            return null;
        default:
            return 0;
        }
    }

    // 出来事の音。自分の札は置く、相手の札は notify
    playSound(event) {
        const you = this.view.you;
        switch (event.type) {
        case 'deal': return music.play('shuffle');
        case 'draw': return event.seat === you ? music.play('draw') : undefined;
        case 'pass': return event.seat === you ? music.play('cancel') : undefined;
        case 'discard': return event.seat === you ? music.play('place') : music.play('notify');
        case 'knock': return music.play('capture');
        case 'layoff': return music.play(event.seat === you ? 'place' : 'notify');
        case 'roundEnd': return event.winner === null ? music.play('notify') : music.play(event.winner === you ? 'gain' : 'notify');
        case 'end': return music.play(event.winners.includes(you) ? 'win' : 'lose');
        }
    }

    // ---- ヒント ----

    showHint() {
        if (!(this.canDraw() || this.canAct()) || this.controller?.isOnline) return;
        const command = suggest(this.controller.game, this.view.you);
        if (!command) return;
        music.play('select');
        this.hint = { at: this.controller.game.commands.length, command };
        this.picked = command.card ?? null;
        this.renderHand();
        this.renderMelds();
        this.renderActions();
        this.renderPiles();
        this.renderMe();
    }

    // おすすめの札・山札・組・操作のボタンに .recommended を付ける。盤面が進んだら消す
    markHint() {
        const can = this.canDraw() || this.canAct();
        $('#hint').hidden = Boolean(this.controller?.isOnline); // ヒントはローカル対戦だけ
        $('#hint').disabled = !can;
        document.querySelectorAll('.recommended').forEach(el => el.classList.remove('recommended'));
        const hint = this.hint;
        if (!hint || this.controller?.isOnline || hint.at !== this.controller?.game.commands.length || !can) {
            this.hint = null;
            return;
        }
        const c = hint.command;
        if (c.type === 'draw') {
            $(c.from === 'stock' ? '#stock-btn' : '#discard-btn')?.classList.add('recommended');
            $(`#actions [data-act="draw-${c.from}"]`)?.classList.add('recommended');
            return;
        }
        if (c.card) $(`#hand .card[data-card="${c.card}"]`)?.classList.add('recommended');
        if (c.meld) $(`#melds .meld[data-meld="${c.meld}"]`)?.classList.add('recommended');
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
                { duration: Motion.ms(260), delay: Motion.ms(i * 30), easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' });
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
        const canAct = this.canDraw() || this.canAct();
        this.picked = this.canAct() && this.view.hand.includes(this.picked) ? this.picked : null;
        this.renderHand();
        this.renderMelds();
        this.renderPiles();
        this.renderActions();
        this.renderMe();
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
        this.renderPiles();
        this.renderMelds();
        this.renderMe();
        this.renderHand();
        this.renderActions();
    }

    renderTop() {
        const d = this.display;
        $('#round-info').textContent = d.phase === 'end' ? '結果' : `ハンド${d.round}・目標${d.target}点${d.knockMax === undefined ? '' : `・${d.knockMax === 0 ? 'ジンのみ' : `上限${d.knockMax}`}${d.multiplier === 2 ? '(2倍)' : ''}`}`;
    }

    // 席の様子（考え中）
    thinkingHtml(p) {
        const d = this.display;
        const acting = d.phase !== 'end' && d.turn === p.id;
        return acting && p.id !== this.view.you ? '<span class="thinking" aria-label="考えています"><i></i><i></i><i></i></span>' : '';
    }

    renderSeats() {
        const d = this.display;
        const you = this.view.you;
        const p = d.players[1 - you];
        const active = d.phase !== 'end' && d.turn === p.id;
        const backs = Array.from({ length: p.count }, () => backHtml()).join('');
        const dealer = d.dealer === p.id ? '<span class="s-tag" title="このハンドの配る人">親</span>' : '';
        $('#seats').innerHTML = `<div class="seat ${active ? 'active' : ''}" data-seat="${p.id}">
            <div class="s-line"><span class="s-name">${escapeHtml(p.name)}</span>${dealer}${this.thinkingHtml(p)}<span class="s-score">${scoreText(d.games, p.id, p.score)}</span></div>
            <div class="opp-hand" aria-label="手札 ${p.count}枚">${backs}</div>
        </div>`;
    }

    // 山札と捨て札。取れるときは光る
    renderPiles() {
        const d = this.display;
        if (!d) return;
        const draw = this.canDraw();
        const top = d.discard.at(-1);
        const takeable = draw && top !== undefined && d.offer !== 3;
        const stockable = draw && d.offer !== 1 && d.offer !== 2;
        const stock = $('#stock-btn');
        const discard = $('#discard-btn');
        stock.className = `pile ${stockable ? 'tap' : draw ? 'no' : ''}`;
        stock.innerHTML = d.stockCount > 0 ? `${backHtml()}<span class="pile-count">${d.stockCount}</span>` : '';
        discard.className = `pile ${takeable ? 'tap' : draw ? 'no' : ''}`;
        discard.innerHTML = top ? `${cardHtml(top)}<span class="pile-count">${d.discard.length}</span>` : '';
        let note = '';
        const turnName = d.turn === null ? '' : this.nameOf(d.turn);
        if (d.phase === 'end') note = 'ゲーム終了';
        else if (d.turn === this.view.you) {
            if (d.phase === 'draw') {
                note = d.offer === 1 || d.offer === 2 ? 'はじめの上札を、取るか、パスします'
                    : d.offer === 3 ? '2人ともパスしたので、山札から引きます' : '山札か捨て札から取ります';
            } else if (d.phase === 'discard' && d.stockCount <= VOID_STOCK) note = '1枚捨てます。<b>ノックしないと、このハンドは流れます</b>';
            else if (d.phase === 'discard') {
                note = limitOf(d) === 0 ? '1枚捨てます。このハンドは<b>ジンのときだけ</b>ノックできます'
                    : `1枚捨てます。デッドウッドが<b>${limitOf(d)}点以下</b>になる札なら、ノックできます`;
            }
            else note = 'ノックされました。相手の組に足せる札を足します';
        } else note = `<b>${escapeHtml(turnName)}</b>の番`;
        $('#field-note').innerHTML = note;
    }

    // ノックされた手札（組とデッドウッド）。レイオフできる組は光る
    renderMelds() {
        const d = this.display;
        if (!d) return;
        const show = d.show;
        if (!show) {
            $('#melds').innerHTML = '';
            return;
        }
        const acting = this.canLayoffNow();
        const picked = acting ? this.picked : null;
        const owner = d.players[show.knocker];
        const laid = new Set(show.layoffs.map(l => l.card));
        const melds = show.melds.map(meld => {
            const fits = picked !== null && canLayoff(meld, picked);
            const cards = meld.cards.map(c => cardHtml(c, { cls: laid.has(c) ? 'laid' : '' })).join('');
            return `<button type="button" class="meld ${acting ? 'target' : ''} ${fits ? 'can' : picked ? 'dim' : ''}" data-meld="${meld.id}">
                <span class="m-owner">${meld.type === 'set' ? 'セット' : 'ラン'}</span>
                <span class="m-cards">${cards}</span></button>`;
        }).join('');
        const dead = show.deadwood.length > 0
            ? `<div class="meld dead"><span class="m-owner">デッドウッド ${handPoints(show.deadwood)}点</span><span class="m-cards">${show.deadwood.map(c => cardHtml(c)).join('')}</span></div>` : '';
        $('#melds').innerHTML = `<div class="show-head">${escapeHtml(show.knocker === this.view.you ? 'あなた' : owner.name)}の${show.gin ? 'ジン' : 'ノック'}</div>${melds}${dead}`;
    }

    // 手札のデッドウッド：捨てる段階なら、1枚捨てたあとの最小（札を選んでいればその札を捨てたとき）
    deadwoodInfo() {
        const hand = this.display.hand;
        if (hand.length === 0) return null;
        if (hand.length <= 10) return { points: deadwoodOf(hand), after: false };
        if (this.picked && hand.includes(this.picked)) return { points: deadwoodOf(withoutCard(hand, this.picked)), after: true, picked: true };
        const allowed = hand.filter(c => c !== this.view.taken);
        return { points: Math.min(...allowed.map(c => deadwoodOf(withoutCard(hand, c)))), after: true, picked: false };
    }

    renderMe() {
        const d = this.display;
        const me = d.players[this.view.you];
        const active = d.phase !== 'end' && d.turn === me.id;
        const info = this.deadwoodInfo();
        const dead = info ? `<span class="s-dead ${info.points <= limitOf(d) ? 'ok' : ''}" title="デッドウッド">デッドウッド <b>${info.points}</b></span>` : '';
        const dealer = d.dealer === me.id ? '<span class="s-tag" title="このハンドの配る人">親</span>' : '';
        $('#me').className = `me ${active ? 'active' : ''}`;
        $('#me').innerHTML = `<span class="me-name">${escapeHtml(me.name)}</span>${dealer}${dead}
            <button type="button" class="sort-btn" aria-label="手札の並び">${SORT_MODES[this.settings.sort]}</button>
            <span class="s-score">${scoreText(d.games, me.id, me.score)}</span>`;
    }

    // 手札を並べる（組順は、組ごとに間をあける）。{ rows: [[札...]...], gaps: 間をあけて始める札, melded: 組に入っている札 }
    layoutHand(hand) {
        const mode = this.settings.sort;
        const { melds, deadwood } = bestArrangement(hand);
        const melded = new Set(melds.flat());
        let groups;
        if (mode === 'meld') {
            const sorted = [...melds.map(m => sortCards(m, 'suit')).sort((a, b) => rankOf(sortCards(a, 'rank')[0]) - rankOf(sortCards(b, 'rank')[0])), sortCards(deadwood, 'rank')].filter(g => g.length > 0);
            groups = sorted;
        } else groups = [sortCards(hand, mode)];
        const cards = groups.flat();
        const gaps = new Set(groups.slice(1).map(g => g[0]));
        // 1段に8枚まで。9枚以上は、組の境目の近くで2段にする
        let split = cards.length;
        if (cards.length > 8) {
            const bounds = groups.slice(0, -1).reduce((acc, g) => [...acc, (acc.at(-1) ?? 0) + g.length], []);
            const fit = bounds.filter(b => b <= 8 && cards.length - b <= 8);
            split = fit.length > 0 ? fit.sort((a, b) => Math.abs(a - cards.length / 2) - Math.abs(b - cards.length / 2))[0] : Math.ceil(cards.length / 2);
        }
        return { rows: split < cards.length ? [cards.slice(0, split), cards.slice(split)] : [cards], gaps, melded };
    }

    renderHand() {
        const d = this.display;
        if (!d) return;
        const acting = this.canAct();
        const { rows, gaps, melded } = this.layoutHand(d.hand);
        // レイオフの段階は、どれかの組に足せる札を光らせる
        const layable = this.canLayoffNow() && d.show ? new Set(layoffMoves(d.show.melds, d.hand).map(m => m.card)) : null;
        const cardOf = (card) => {
            const cls = [this.picked === card ? 'picked' : '', this.fresh.includes(card) ? 'fresh' : '', melded.has(card) ? 'melded' : '', gaps.has(card) ? 'gap' : '',
                card === this.view.taken && this.canDiscard() ? 'taken' : '', layable ? (layable.has(card) ? 'layable' : 'unlayable') : ''].join(' ');
            return cardHtml(card, { cls, attrs: acting ? 'role="button"' : '' });
        };
        $('#hand').className = `hand ${acting ? 'playable' : ''}`;
        $('#hand').innerHTML = rows.map(row => `<div class="hand-row">${row.map(cardOf).join('')}</div>`).join('');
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
        if (this.canDraw()) {
            if (view.offer === 1 || view.offer === 2) {
                html = `${label('はじめの上札を、取りますか？', 'muted')}<div class="act-buttons">
                    <button class="btn secondary" data-act="pass">パス</button>
                    <button class="btn primary" data-act="draw-discard">上札を取る</button></div>`;
            } else if (view.offer === 3) {
                html = `${label('2人ともパスしたので、山札から引きます', 'muted')}<div class="act-buttons">
                    <button class="btn primary" data-act="draw-stock">山札から引く</button></div>`;
            } else {
                html = `${label('山札か捨て札から、1枚取ります', 'muted')}<div class="act-buttons">
                    <button class="btn secondary" data-act="draw-stock">山札から引く</button>
                    <button class="btn primary" data-act="draw-discard">捨て札を取る</button></div>`;
            }
        } else if (this.canDiscard()) {
            const info = this.deadwoodInfo();
            const picked = this.picked;
            let text;
            let cls = 'muted';
            let canKnock = false;
            if (!picked) text = '捨てる札を選びます';
            else if (picked === view.taken) {
                text = '取った捨て札は、その番には捨てられません';
                cls = 'warn';
            } else {
                canKnock = info.points <= limitOf(view);
                text = `${cardText(picked)}を捨てると、デッドウッド<span class="count">${info.points}点</span>${info.points === 0 ? '：ジンできます' : canKnock ? '：ノックできます' : ''}`;
                cls = canKnock ? '' : 'muted';
            }
            const knockLabel = picked && info?.points === 0 ? 'ジン' : 'ノック';
            html = `${label(text, cls)}<div class="act-buttons">
                <button class="btn secondary" data-act="discard" ${picked && picked !== view.taken ? '' : 'disabled'}>捨てる</button>
                <button class="btn primary" data-act="knock" ${canKnock ? '' : 'disabled'}>${knockLabel}</button></div>`;
        } else if (this.canLayoffNow()) {
            const picked = this.picked;
            const text = picked ? '足したい組を押します' : '光っている札が足せます（足さなければ、終えます）';
            html = `${label(text, 'muted')}<div class="act-buttons">
                <button class="btn primary" data-act="done">レイオフを終える</button></div>`;
        } else if (this.idle() && view.phase !== 'end' && view.turn !== null && view.turn !== view.you) {
            html = label(`${escapeHtml(view.players[view.turn].name)}の番`, 'muted');
        }
        $('#actions').innerHTML = html;
        this.markHint();
    }

    // ---- ダイアログ ----

    showLog() {
        const logs = this.view?.logs ?? [];
        $('#log').innerHTML = logs.map(text => `<li class="${/^第\d+ハンド$/.test(text) ? 'head' : ''}">${escapeHtml(text)}</li>`).join('');
        $('#log-dialog').showModal();
        $('#log').scrollTop = $('#log').scrollHeight;
    }

    // 手札を、組ごとにまとめて小さく並べる
    miniHand(arrangement, laid = new Set()) {
        const groups = arrangement.melds.map(m => `<span class="mini-group">${m.map(c => cardHtml(c, { cls: laid.has(c) ? 'laid' : '' })).join('')}</span>`).join('');
        const dead = arrangement.deadwood.length > 0 ? `<span class="mini-group dead">${arrangement.deadwood.map(c => cardHtml(c)).join('')}</span>` : '';
        return `<span class="mini-hand">${groups}${dead}</span>`;
    }

    showRoundResult(event, last) {
        const players = this.view.players;
        const you = this.view.you;
        const who = event.winner === null ? '' : event.winner === you ? 'あなた' : players[event.winner].name;
        const title = event.kind === 'draw' ? 'このハンドは流れました'
            : event.kind === 'undercut' ? `アンダーカット！ ${who}の得点`
                : `${event.knocker === you ? 'あなた' : players[event.knocker].name}の${KIND_TEXT[event.kind]}`;
        $('#round-title').textContent = title;
        // ノックした人の組に足された札（相手の側の行に枚数を出し、組の中では色を付ける）
        const laid = new Set((this.display.show?.layoffs ?? []).map(l => l.card));
        $('#round-list').innerHTML = players.map((p, seat) => {
            const won = seat === event.winner;
            const gain = won ? event.points : 0;
            const arrangement = event.reveal[seat];
            const role = seat === event.knocker ? (event.kind === 'gin' ? 'ジン' : 'ノック') : event.kind === 'draw' ? '' : 'レイオフ後';
            return `<li class="wrap ${seat === you ? 'mine' : ''} ${won ? 'winner' : ''}">
                <span class="r-name">${escapeHtml(seat === you ? 'あなた' : p.name)}</span>${role ? `<span class="r-tag">${role}</span>` : ''}
                <span class="${gain > 0 ? 'r-plus' : 'r-zero'}">${gain > 0 ? `+${gain}` : ''}</span>
                <b class="r-score">${event.games ? '' : event.scores[seat]}</b>
                ${event.games ? `<span class="r-games">3本の点 ${scoreText(event.games, seat)}</span>` : ''}
                <span class="r-sub">デッドウッド ${arrangement.points}点${laid.size > 0 && seat !== event.knocker ? `（${laid.size}枚を足した）` : ''}</span>${this.miniHand(arrangement, laid)}</li>`;
        }).join('');
        const note = event.kind === 'draw' ? `山札が残り${VOID_STOCK}枚になったので、このハンドは点が動きません`
            : event.kind === 'gin' ? `相手のデッドウッドの点に、ジンのボーナス${GIN_BONUS}点が加わります`
                : event.kind === 'undercut' ? `相手のデッドウッドが同じか少ないので、差の点にアンダーカットのボーナス${UNDERCUT_BONUS}点が加わります`
                    : 'ノックした人のデッドウッドと、相手の（レイオフしたあとの）デッドウッドとの差が、ノックした人の得点です';
        const lines = event.added?.length ? `。${event.added.map(i => i + 1).join('・')}本目に入ります` : '';
        $('#round-note').textContent = (event.doubled ? `${note}。上札がスペードなので、点は2倍です` : note) + lines;
        $('#next-round').textContent = last ? '結果へ' : '次のハンドへ';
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
        $('#result-title').textContent = youWon ? (winners.length > 1 ? '同点で勝ち' : 'あなたの勝ち') : `${winners.map(id => players[id].name).join('と')}の勝ち`;
        const games = this.view.games;
        const taken = (seat) => games?.filter(g => g.winner === seat).length ?? 0;
        const order = [...players.keys()].sort((a, b) => (games ? taken(b) - taken(a) : scores[b] - scores[a]));
        $('#result-list').innerHTML = order.map((seat, i) => `<li class="${winners.includes(seat) ? 'winner' : ''} ${seat === you ? 'mine' : ''}">
            <span class="r-rank">${i + 1}</span><span class="r-name">${escapeHtml(players[seat].name)}</span>
            ${games ? `<span class="r-games">${scoreText(games, seat)}</span>` : ''}
            <b class="r-score">${games ? `${taken(seat)}勝` : scores[seat]}</b></li>`).join('');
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
