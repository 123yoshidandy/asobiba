/**
 * 画面（タイトル・ゲーム・結果・履歴・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 届いたイベントを順に再生して見せる（各イベントには、その時点の全員に見せてよい状態が付いている）
 * ほかの人の席は、自分の次の席から順に、上に左から並べる。自分の6枚（2行×3列）は下に大きく置く
 */

import { MIN_PLAYERS, MAX_PLAYERS, ROUND_CHOICES, GRID_SIZE, normalizeRounds } from './game.js';
import { LEVELS, normalizeLevel, suggest } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { renderHelpPictures } from './help-pictures.js';
import { symbolsSvg, cardHtml, backHtml, gridHtml } from './art.js';
import { fly, rectOf, reducedMotion } from './animator.js';
import * as Motion from './motion/motion.js';
import { notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'card-golf';
const SETTINGS_KEY = 'card-golf.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3'];
// 再生の間（ミリ秒）
const STEP_MS = { deal: 900, reveal: 520, begin: 200, draw: 560, take: 560, swap: 760, discard: 760, final: 1100, reshuffle: 800, roundEnd: 6000, end: 300 };

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const clampCount = (value) => Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, Math.round(Number(value)) || 4));
const downPositions = (grid) => grid.map((card, pos) => (card ? -1 : pos)).filter(pos => pos >= 0);

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = JSON.parse(localStorage.getItem(key) ?? '{}');
        return { level: normalizeLevel(saved.level), count: clampCount(saved.count ?? 4), rounds: normalizeRounds(saved.rounds) };
    } catch {
        return { level: 'normal', count: 4, rounds: 9 };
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
        this.lastSeq = 0;
        this.sel = null;        // 選んだ自分の札の位置
        this.last = null;       // 直前に動いた札（{ seat, pos }）。印を付ける
        this.hint = null;
        this.logLines = [];
        this.logSeen = 0;
        this.couldAct = false;
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'カードゴルフ',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 1100,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [
                { key: 'rounds', label: 'ホール数', options: ROUND_CHOICES.map(n => ({ value: String(n), label: `${n}ホール` })) },
                { key: 'cpuLevel', label: 'CPU の強さ', options: Object.entries(LEVELS).map(([value, label]) => ({ value, label })) }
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
        $('#title-art').innerHTML = ['KS', '2H', 'AD', 'KC', '5S'].map((card, i) => cardHtml(card, { cls: `fan-${i}` })).join('');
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
        this.sel = null;
        this.last = null;
        this.queue = [];
        this.couldAct = false;
        this.logLines = [];
        this.logSeen = 0;
        this.view = this.controller.getView();
        this.collectLogs();
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        const events = this.view.events;
        if (events[0]?.type === 'deal' && events.every(e => !['draw', 'take', 'swap', 'discard'].includes(e.type))) {
            // 始まったばかりなら、配るところから見せる
            this.lastSeq = events.at(-1).seq;
            this.display = this.withState(events[0]);
            this.queue = [...events];
            this.render();
            this.pump();
        } else {
            this.lastSeq = events.at(-1)?.seq ?? 0; // 始めた時点までの出来事は再生しない
            this.display = this.fromView(this.view);
            this.render();
            this.afterIdle();
        }
        if (!this.controller.isOnline) this.controller.scheduleCpu();
    }

    // オンライン対戦は、確かめてから部屋を出る（抜けた席は CPU が引き継ぐ）
    goHome() {
        if (this.controller?.isOnline) return this.online.confirmLeave();
        this.showTitle();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const cpus = CPU_NAMES.slice(0, this.settings.count - 1).map(name => ({ name, isCPU: true }));
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, ...cpus];
        this.startGame({ players, options: { rounds: this.settings.rounds }, level: this.settings.level });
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
        this.waitingTap = false;
        this.controller?.stop();
        this.controller = null;
        clearTimeout(this.timer);
        this.timer = null;
        this.queue = [];
        $('#banner').hidden = true;
        ['#result', '#log-dialog'].forEach(id => { if ($(id).open) $(id).close(); });
    }

    // ---- 固定の部品 ----

    bindStatic() {
        const choose = (id, key, parse = (v) => v) => $(id).addEventListener('click', (event) => {
            const button = event.target.closest('button[data-value]');
            if (!button) return;
            this.settings[key] = parse(button.dataset.value);
            saveSettings(this.settings);
            this.renderSetup();
        });
        choose('#level', 'level', normalizeLevel);
        choose('#count', 'count', clampCount);
        choose('#rounds', 'rounds', normalizeRounds);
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
        $('#open-log').addEventListener('click', () => {
            $('#log').innerHTML = this.logLines.map(line => `<li>${escapeHtml(line)}</li>`).join('');
            $('#log-dialog').showModal();
            $('#log').scrollTop = $('#log').scrollHeight;
        });
        $('#banner').addEventListener('click', (event) => this.skipWait(event));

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
        $('#draw-pile').addEventListener('click', () => this.tapDrawPile());
        $('#discard').addEventListener('click', () => this.tapDiscard());
        $('#grid').addEventListener('click', (event) => {
            const card = event.target.closest('.card[data-pos]');
            if (card) this.tapCard(Number(card.dataset.pos));
        });
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (!button || button.disabled) return;
            this.doAction(button.dataset.act);
        });

        // 長押しでメニューが出ないようにする
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    renderSetup() {
        const segment = (id, options, current) => {
            $(id).innerHTML = options.map(([value, label]) =>
                `<button data-value="${value}" ${id === '#level' ? `data-level="${value}"` : ''} role="radio" aria-checked="${String(value) === String(current)}" class="${String(value) === String(current) ? 'on' : ''}">${label}</button>`).join('');
        };
        const counts = Array.from({ length: MAX_PLAYERS - MIN_PLAYERS + 1 }, (_, i) => [MIN_PLAYERS + i, `${MIN_PLAYERS + i}人`]);
        segment('#count', counts, this.settings.count);
        segment('#rounds', ROUND_CHOICES.map(n => [n, `${n}`]), this.settings.rounds);
        segment('#level', Object.entries(LEVELS), this.settings.level);
    }

    // ---- 操作 ----

    idle() {
        return this.queue.length === 0 && this.timer === null && !this.stepping && !this.waitingTap;
    }

    // 今、自分が操作できるか（再生が終わっていて、自分の番）
    canAct() {
        const view = this.view;
        return !!view && this.idle() && view.phase === 'play' && view.you !== null && view.turn === view.you;
    }

    myGrid() {
        return this.view.players[this.view.you].grid;
    }

    // 自分の番に、いま選べる札の位置
    targets() {
        if (!this.canAct()) return [];
        const view = this.view;
        if (view.step === 'setup') return downPositions(this.myGrid());
        if (view.step === 'place') return Array.from({ length: GRID_SIZE }, (_, pos) => pos);
        return [];
    }

    // 山札から引いたとき：入れ替えずに捨てられる（めくる札があるなら、めくる札を選ぶ）
    fromDeck() {
        return this.view.holding?.source === 'deck';
    }

    // 札を押す：選ぶ。選んだ札をもう一度押したら、いちばんありそうな操作（めくる・入れ替える）をする
    tapCard(pos) {
        if (!this.canAct()) return;
        if (!this.targets().includes(pos)) {
            if (this.view.step === 'setup') {
                music.play('error');
                this.toast('伏せた札を選んでください');
            } else if (this.view.step === 'draw') {
                music.play('error');
                this.toast('先に、山札か捨て札を選んでください');
            }
            return;
        }
        if (this.sel === pos) return this.doAction(this.view.step === 'setup' ? 'reveal' : 'swap');
        music.play('select');
        this.sel = pos;
        this.hint = null;
        this.renderGrid();
        this.renderActions();
    }

    doAction(act) {
        if (!this.canAct()) return;
        const view = this.view;
        const pos = this.sel;
        const send = (command) => {
            this.sel = null;
            this.hint = null;
            this.controller?.send(command);
        };
        if (act === 'reveal' && view.step === 'setup' && pos !== null) return send({ type: 'reveal', pos });
        if (view.step !== 'place') return undefined;
        if (act === 'swap' && pos !== null) return send({ type: 'swap', pos });
        if (act === 'flip' && pos !== null && this.fromDeck() && !this.myGrid()[pos]) return send({ type: 'discard', pos });
        if (act === 'discard' && this.fromDeck() && downPositions(this.myGrid()).length === 0) return send({ type: 'discard', pos: null });
        return undefined;
    }

    tapDrawPile() {
        if (!this.canAct()) return;
        const view = this.view;
        if (view.step === 'draw') {
            if (view.drawCount === 0 && view.discardCount <= 1) {
                music.play('error');
                return this.toast('山札がありません。捨て札を取ります');
            }
            this.hint = null;
            return this.controller?.send({ type: 'draw' });
        }
        music.play('error');
        return this.toast(view.step === 'place' ? '手に入れた札を置いてください' : '先に、表にする札を選んでください');
    }

    tapDiscard() {
        if (!this.canAct()) return;
        const view = this.view;
        if (view.step === 'draw') {
            this.hint = null;
            return this.controller?.send({ type: 'take' });
        }
        music.play('error');
        return this.toast(view.step === 'place' ? '手に入れた札を置いてください' : '先に、表にする札を選んでください');
    }

    // ---- 再生 ----

    onUpdate() {
        if (!this.controller) return;
        this.view = this.controller.getView();
        // 結果の窓が出る前に戻っても残るように、終局を受け取った時点で記録する
        this.recordLocalResult(this.view);
        this.collectLogs();
        const fresh = this.view.events.filter(e => e.seq > this.lastSeq);
        this.lastSeq = this.view.events.at(-1)?.seq ?? this.lastSeq;
        this.queue.push(...fresh);
        if (this.timer === null) this.pump();
    }

    // ログは、届いた分を足していく（オンラインでは、前に届いた分は送られてこない）
    collectLogs() {
        const view = this.view;
        const added = Math.min(view.logCount - this.logSeen, view.logs.length);
        if (added > 0) this.logLines.push(...view.logs.slice(-added));
        this.logSeen = view.logCount;
    }

    // イベントを1つ再生し、間を置いて次へ。なくなったらビューにそろえる
    pump() {
        this.timer = null;
        if (!this.controller || this.waitingTap) return;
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
        this.pumpAfter(delay);
    }

    // delay ミリ秒の間を置いて、次のイベントへ。null なら、押されるまで待つ
    pumpAfter(delay) {
        if (delay === null) {
            this.waitingTap = true;
            return;
        }
        const wait = delay;
        if (wait === 0) return this.pump();
        Motion.read(delay);
        clearTimeout(this.timer);
        this.timer = setTimeout(() => this.pump(), wait);
    }

    // ホールの結果を読んでいる間に押されたら、次へ進む
    // 端末内の対戦は、ボタンを押すまで閉じない（オンラインは、どこを押しても閉じ、時間でも閉じる）
    skipWait(event) {
        if ($('#banner').hidden) return;
        if (this.waitingTap) {
            if (!event.target.closest('.banner-go')) return;
            this.waitingTap = false;
            $('#banner').hidden = true;
            this.pump();
            return;
        }
        $('#banner').hidden = true;
        if (this.timer === null) return;
        clearTimeout(this.timer);
        this.pump();
    }

    // 手に持っている札（自分が山札から引いた札は、ビューかイベントだけが知っている）
    fromView(view) {
        return { ...structuredClone(view), heldPrivate: view.held };
    }

    // イベントの状態に、自分だけが知っていること（引いた札）を足す
    withState(event) {
        return { ...structuredClone(event.state), you: this.view.you, heldPrivate: event.type === 'draw' ? event.card : null };
    }

    heldCard(d = this.display) {
        return d.holding ? (d.holding.card ?? (d.holding.seat === this.view.you ? d.heldPrivate : null)) : null;
    }

    // イベントを display に当てて描く。次までの間（ミリ秒）を返す
    step(event) {
        this.playSound(event);
        switch (event.type) {
        case 'deal':
            $('#banner').hidden = true; // 前の回の結果の帯
            this.display = this.withState(event);
            this.sel = null;
            this.last = null;
            this.render();
            this.dealIn();
            return STEP_MS.deal;
        case 'reveal': return this.stepReveal(event);
        case 'begin':
            this.display = this.withState(event);
            this.render();
            return STEP_MS.begin;
        case 'draw':
        case 'take': return this.stepGet(event);
        case 'swap': return this.stepSwap(event);
        case 'discard': return this.stepDiscard(event);
        case 'final':
            this.display = this.withState(event);
            this.render();
            this.toast(event.seat === this.view.you ? '6枚すべてが表になりました。ほかの人が最後に1手ずつ打ちます' : `${this.display.players[event.seat].name}の6枚がすべて表になりました。最後に1手ずつ打ちます`);
            return STEP_MS.final;
        case 'reshuffle':
            this.display = this.withState(event);
            this.render();
            this.toast('山札がなくなったので、捨て札を切り直しました');
            return STEP_MS.reshuffle;
        case 'roundEnd':
            this.display = this.withState(event);
            this.render();
            return this.showBanner(event);
        case 'end':
            this.display = this.withState(event);
            this.render();
            return STEP_MS.end;
        default:
            return 0;
        }
    }

    // 最初の札を表にする：その札をひっくり返す
    stepReveal(event) {
        this.display = this.withState(event);
        this.last = { seat: event.seat, pos: event.pos };
        if (event.seat === this.view.you) this.sel = null;
        this.render();
        this.flipCard(this.gridCardEl(event.seat, event.pos));
        return STEP_MS.reveal;
    }

    // 札を手に入れる：山札・捨て札から、手に持つ札の置き場所へ。自分が引いた札は表のまま
    stepGet(event) {
        const from = rectOf(event.type === 'draw' ? ($('#draw-pile .card') ?? $('#draw-pile')) : $('#discard .card'));
        this.display = this.withState(event);
        this.last = null;
        this.render();
        const slot = $('#held .card');
        const card = this.heldCard();
        fly(card ? cardHtml(card) : backHtml(), from, rectOf(slot), { hide: slot, size: rectOf(slot) });
        return STEP_MS[event.type];
    }

    // 入れ替える：手に持つ札が、置き場所へ。もとの札が、捨て札へ
    stepSwap(event) {
        const { seat, pos } = event;
        const heldFrom = rectOf($('#held .card'));
        const oldCell = rectOf(this.gridCardEl(seat, pos));
        this.display = this.withState(event);
        this.last = { seat, pos };
        if (seat === this.view.you) this.sel = null;
        this.render();
        const cell = this.gridCardEl(seat, pos);
        const top = $('#discard .card');
        fly(cardHtml(event.card), heldFrom ?? rectOf(this.seatEl(seat)), rectOf(cell), { hide: cell, size: rectOf(cell) });
        fly(cardHtml(event.out), oldCell, rectOf(top), { hide: top, size: rectOf(top), delay: 120 });
        return STEP_MS.swap;
    }

    // 捨てて、伏せた札をめくる：手に持つ札が捨て札へ。めくった札をひっくり返す
    stepDiscard(event) {
        const heldFrom = rectOf($('#held .card'));
        this.display = this.withState(event);
        this.last = event.pos === null ? null : { seat: event.seat, pos: event.pos };
        if (event.seat === this.view.you) this.sel = null;
        this.render();
        const top = $('#discard .card');
        fly(cardHtml(event.card), heldFrom ?? rectOf(this.seatEl(event.seat)), rectOf(top), { hide: top, size: rectOf(top) });
        if (event.pos !== null) this.flipCard(this.gridCardEl(event.seat, event.pos), 300);
        return STEP_MS.discard;
    }

    // 出来事の音。自分の操作は place・draw、ほかの人の手は notify
    playSound(event) {
        const you = this.view.you;
        switch (event.type) {
        case 'deal':
        case 'reshuffle': return music.play('shuffle');
        case 'reveal': return event.seat === you ? music.play('select') : undefined;
        case 'draw': return event.seat === you ? music.play('draw') : undefined;
        case 'take': return event.seat === you ? music.play('draw') : music.play('notify');
        case 'swap':
        case 'discard': return music.play(event.seat === you ? 'place' : 'notify');
        case 'roundEnd': return music.play(event.winners.includes(you) ? 'gain' : 'pay');
        case 'end':
            if (you === null) return music.play('notify');
            if (event.winners.length === this.view.players.length) return music.play('notify');
            return music.play(event.winners.includes(you) ? 'win' : 'lose');
        }
        return undefined;
    }

    // ---- ヒント ----

    showHint() {
        if (!this.canAct() || this.controller?.isOnline) return;
        const command = suggest(this.controller.game, this.view.you);
        if (!command) return;
        music.play('select');
        this.hint = { at: this.view.logCount, command };
        this.sel = command.pos ?? null;
        this.renderGrid();
        this.renderActions();
        this.markHint();
    }

    // おすすめの札・ボタン・山札・捨て札に .recommended を付ける。操作したら消える
    markHint() {
        const can = this.canAct();
        $('#hint').hidden = Boolean(this.controller?.isOnline); // ヒントはローカル対戦だけ
        $('#hint').disabled = !can;
        document.querySelectorAll('.recommended').forEach(el => el.classList.remove('recommended'));
        const hint = this.hint;
        if (!hint || this.controller?.isOnline || !can || hint.at !== this.view.logCount) {
            if (!can || (hint && hint.at !== this.view.logCount)) this.hint = null;
            return;
        }
        const { command } = hint;
        if (command.type === 'draw') $('#draw-pile')?.classList.add('recommended');
        if (command.type === 'take') $('#discard')?.classList.add('recommended');
        if (command.pos !== undefined && command.pos !== null) this.myCard(command.pos)?.classList.add('recommended');
        const act = { reveal: 'reveal', swap: 'swap', discard: command.pos === null ? 'discard' : 'flip' }[command.type];
        if (act) $(`#actions [data-act="${act}"]`)?.classList.add('recommended');
    }

    // ---- 動き ----

    myCard(pos) {
        return $(`#grid .card[data-pos="${pos}"]`);
    }

    // 席の札の要素（自分は自分の6枚）
    gridCardEl(seat, pos) {
        return seat === this.view.you ? this.myCard(pos) : $(`.seat[data-seat="${seat}"] .card[data-pos="${pos}"]`);
    }

    // 席の要素（自分は自分の欄）
    seatEl(seat) {
        return seat === this.view.you ? $('#me') : $(`.seat[data-seat="${seat}"]`);
    }

    // 札が表になるところを見せる（横に縮んで開く）
    flipCard(el, delay = 0) {
        if (!el || reducedMotion()) return;
        el.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }],
            { duration: Motion.ms(260), delay: Motion.ms(delay), easing: 'ease-out', fill: 'backwards' });
    }

    // 配った札を、左から順に置く
    dealIn() {
        if (reducedMotion()) return;
        document.querySelectorAll('#grid .card').forEach((el, i) => {
            el.animate([{ transform: 'translateY(-30px)', opacity: 0 }, { transform: 'none', opacity: 1 }],
                { duration: Motion.ms(260), delay: Motion.ms(i * 50), easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' });
        });
    }

    // 再生が終わったあと：選んでいた札を、今できることに合わせる。終わっていれば結果を出す
    afterIdle() {
        const view = this.view;
        if (!this.targets().includes(this.sel)) this.sel = null;
        this.renderGrid();
        this.renderTable();
        this.renderActions();
        const can = this.canAct();
        if (can && !this.couldAct) music.play('turn', { delay: 0.15 });
        this.couldAct = can;
        if (view.phase === 'end' && this.idle() && !$('#result').open) this.showResult();
    }

    // ---- 描く ----

    render() {
        if (!this.display) return;
        const d = this.display;
        $('#mode-info').textContent = `${d.round + 1}/${d.rounds}ホール`;
        this.renderSeats();
        this.renderTable();
        this.renderMe();
        this.renderGrid();
        this.renderActions();
    }

    // 席：名前・見えている点・合計と、6枚（小さく）
    renderSeats() {
        const d = this.display;
        const you = this.view.you;
        const count = d.players.length;
        const first = you === null ? 0 : you + 1;
        const others = Array.from({ length: you === null ? count : count - 1 }, (_, i) => d.players[(first + i) % count]);
        const seats = $('#seats');
        seats.className = `seats n${others.length}`;
        seats.innerHTML = others.map(p => {
            const active = d.phase === 'play' && d.turn === p.id;
            const last = this.last?.seat === p.id ? this.last.pos : null;
            return `<div class="seat ${active ? 'active' : ''} ${d.ender === p.id ? 'ender' : ''}" data-seat="${p.id}">
                <div class="s-head"><span class="s-name">${escapeHtml(p.name)}</span>${active ? '<span class="thinking" aria-label="考えています"><i></i><i></i><i></i></span>' : ''}</div>
                <div class="mini-grid">${gridHtml(p.grid, { cls: 'mini', last })}</div>
                <div class="s-info">${this.infoHtml(p)}</div>
            </div>`;
        }).join('');
    }

    infoHtml(p) {
        return `<span class="score">今<b>${p.score}</b></span><span class="total">計<b>${p.total}</b>点</span>`;
    }

    // 場：山札・捨て札・手に持つ札。今何をするかの案内
    renderTable() {
        const d = this.display;
        if (!d) return;
        const view = this.view;
        const settled = this.idle();
        const acting = settled && this.canAct() && view.step === 'draw';
        const draw = $('#draw-pile');
        draw.innerHTML = `${d.drawCount > 0 ? backHtml() : '<span class="pile-empty"></span>'}<span class="pile-count">山札 <b>${d.drawCount}</b></span>`;
        draw.classList.toggle('can', acting);
        const discard = $('#discard');
        discard.innerHTML = `${d.top ? cardHtml(d.top, { cls: 'top-card' }) : '<span class="pile-empty"></span>'}<span class="pile-count">捨て札 <b>${d.discardCount}</b></span>`;
        discard.classList.toggle('can', acting);
        const you = view.you;
        const name = (seat) => (seat === you ? '<b class="you">あなた</b>' : `<b>${escapeHtml(d.players[seat].name)}</b>`);
        const held = this.heldCard();
        let heldHtml = '<span class="pile-empty"></span><span class="pile-count">手に持つ札</span>';
        if (d.holding) {
            const owner = d.holding.seat === you ? 'あなたの手' : `${escapeHtml(d.players[d.holding.seat].name)}の手`;
            heldHtml = `${held ? cardHtml(held, { cls: 'held-card' }) : backHtml({ cls: 'held-card' })}<span class="pile-count">${owner}</span>`;
        }
        $('#held').innerHTML = heldHtml;
        let text = '';
        if (d.phase === 'end') text = '終わり';
        else if (d.turn === null) text = '札を配っています';
        else if (d.turn === you && settled) text = this.promptFor(d);
        else if (d.step === 'setup') text = `${name(d.turn)}が、最初に表にする札を選んでいます`;
        else text = `${name(d.turn)}の番${d.ender !== null && d.ender !== d.turn ? '（最後の1手）' : ''}`;
        $('#stage-title').innerHTML = text;
        this.markHint();
    }

    // 自分の番の案内
    promptFor(d) {
        const left = 2 - d.players[d.turn].grid.filter(Boolean).length;
        if (d.step === 'setup') return `表にする札を選びます（あと${left}枚）`;
        const last = d.ender !== null ? '（最後の1手）' : '';
        if (d.step === 'draw') return `山札を引くか、捨て札を取ります${last}`;
        if (d.holding?.source === 'deck') return downPositions(d.players[d.turn].grid).length > 0 ? '入れ替える札を選ぶか、伏せた札を選んで「捨ててめくる」' : '入れ替える札を選ぶか、「捨てる」';
        return '入れ替える札を選びます（捨て札から取った札は、必ず入れ替えます）';
    }

    renderMe() {
        const d = this.display;
        const you = this.view.you;
        if (you === null) {
            $('#me').className = 'me';
            $('#me').innerHTML = '<span class="me-name">観戦しています</span>';
            return;
        }
        const me = d.players[you];
        $('#me').className = `me ${d.phase === 'play' && d.turn === you ? 'active' : ''} ${d.ender === you ? 'ender' : ''}`;
        $('#me').innerHTML = `<span class="me-name">${escapeHtml(me.name)}</span><span class="s-info">${this.infoHtml(me)}</span>`;
    }

    renderGrid() {
        const d = this.display;
        if (!d) return;
        const you = this.view.you;
        const grid = $('#grid');
        if (you === null) {
            grid.innerHTML = '';
            return;
        }
        const targets = this.idle() ? this.targets() : [];
        if (this.sel !== null && !targets.includes(this.sel)) this.sel = null;
        grid.innerHTML = gridHtml(d.players[you].grid, {
            last: this.last?.seat === you ? this.last.pos : null, interactive: true, selected: this.sel, targets
        });
        this.markHint();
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
        const you = view.you;
        let html = '';
        if (view.phase === 'play' && you !== null) {
            if (this.idle() && this.canAct()) {
                const pos = this.sel;
                const grid = this.myGrid();
                if (view.step === 'setup' && pos !== null) html = '<button class="btn primary" data-act="reveal">めくる</button>';
                if (view.step === 'place') {
                    if (pos !== null) html += '<button class="btn primary" data-act="swap">入れ替える</button>';
                    if (this.fromDeck() && pos !== null && !grid[pos]) html += '<button class="btn secondary" data-act="flip">捨ててめくる</button>';
                    if (this.fromDeck() && downPositions(grid).length === 0) html += '<button class="btn secondary" data-act="discard">捨てる</button>';
                }
            } else if (d.phase === 'play' && d.turn !== null && d.turn !== you) {
                html = `<span class="act-label muted">${escapeHtml(d.players[d.turn].name)}の番</span>`;
            }
        }
        $('#actions').innerHTML = html;
        this.markHint();
    }

    // ---- ホールの結果・ダイアログ ----

    // ホールが終わったときの表示（全員の6枚を表にして、点を見せる）。間（ミリ秒。押されるまで待つなら null）を返す
    showBanner(event) {
        const d = this.display;
        const you = this.view.you;
        const players = d.players;
        const winnerNames = event.winners.map(seat => (seat === you ? 'あなた' : escapeHtml(players[seat].name))).join('・');
        const note = event.capped ? '手数の上限で終わりました' : event.ender === null ? '' : `${event.ender === you ? 'あなた' : escapeHtml(players[event.ender].name)}の6枚がすべて表になって終わりました`;
        const rows = players.map(p => {
            const grid = event.grids[p.id];
            const best = event.winners.includes(p.id);
            return `<li class="${best ? 'won' : ''} ${p.id === you ? 'mine' : ''}">
                <span class="b-name">${p.id === you ? 'あなた' : escapeHtml(p.name)}</span>
                <span class="b-grid">${gridHtml(grid, { cls: 'tiny' })}</span>
                <span class="b-pts">${event.points[p.id]}点</span>
                <span class="b-total">計${p.total}点</span>
            </li>`;
        }).join('');
        const last = d.round + 1 >= d.rounds;
        const waits = !this.controller.isOnline;
        $('#banner').innerHTML = `<div class="banner-card" role="status">
            <h3>第${event.round + 1}ホールの結果</h3>
            <p class="banner-note">${winnerNames}が最少${note ? `（${note}）` : ''}</p>
            <ul class="banner-list">${rows}</ul>
            ${waits
                ? `<button type="button" class="btn primary banner-go">${last ? '最終結果へ' : '次のホールへ'}</button>`
                : `<p class="banner-next">${last ? 'タップで最終結果へ' : 'タップで次のホールへ'}</p>`}
        </div>`;
        $('#banner').hidden = false;
        return waits ? null : STEP_MS.roundEnd;
    }

    // ローカル対戦（人間1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id はシードから作る（同じ対戦を2回数えない）
    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || !view || view.phase !== 'end') return;
        const id = `${GAME}-${controller.game.options.seed}`;
        if (this.recordedId === id) return;
        this.recordedId = id;
        recordResult({ game: GAME, id, outcome: outcomeFromWinners(view.winners, view.you, view.players.length) });
    }

    showResult() {
        if (this.lookedAt && this.lookedAt === this.controller) return; // 盤を見ている間は、出し直さない
        const view = this.view;
        this.recordLocalResult(view);
        if ($('#result').open) return;
        $('#banner').hidden = true;
        const you = view.you;
        const players = view.players;
        const tie = view.winners.length > 1 && view.winners.length === players.length;
        const names = view.winners.map(seat => (seat === you ? 'あなた' : players[seat].name)).join('・');
        $('#result-title').textContent = you === null ? `${names}の勝ち` : tie ? '引き分け' : view.winners.includes(you) ? (view.winners.length > 1 ? '同点で1位' : 'あなたの勝ち') : `${names}の勝ち`;
        $('#result-note').textContent = `${view.rounds}ホールの点の合計が、最も少ない人の勝ちです`;
        // 合計の少ない順（同点は同じ順位）
        const order = players.map(p => p.id).sort((a, b) => view.totals[a] - view.totals[b] || a - b);
        let place = 0;
        $('#result-list').innerHTML = order.map((seat, i) => {
            if (i === 0 || view.totals[seat] !== view.totals[order[i - 1]]) place = i + 1;
            const holes = view.history.map(h => h.points[seat]).join(' / ');
            return `<li class="${view.winners.includes(seat) ? 'winner' : ''} ${seat === you ? 'mine' : ''}">
                <span class="r-place">${place}位</span>
                <span class="r-name">${seat === you ? 'あなた' : escapeHtml(players[seat].name)}</span>
                <span class="r-score"><span><b>${view.totals[seat]}</b>点</span></span>
                <small class="r-holes">${holes}</small></li>`;
        }).join('');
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
