/**
 * 画面（タイトル・ゲーム・結果・履歴・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 届いたイベントを順に再生して見せる（各イベントには、その時点の全員に見せてよい状態と、自分の手札が付いている）
 * 上が相手、真ん中が組み上げの山、下が自分（個人の山札・捨て札の山・手札）
 */

import { STOCK_CHOICES, PILE_COUNT, IDLE_LIMIT, isWild, normalizeStock, valueName } from './game.js';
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

const GAME = 'spite-and-malice';
const SETTINGS_KEY = 'spite-and-malice.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAME = 'CPU1';
// 再生の間（ミリ秒）
const STEP_MS = { deal: 900, play: 520, discard: 520, pass: 420, end: 300 };
const AUTO_MS = 650;   // できることが1つだけのとき、自動で行うまでの間
const CONFIRM_GUARD_MS = 450; // 二度押しの確かめで、続けざまの2回目を受け付けない間

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function loadSettings(key = SETTINGS_KEY) {
    const saved = loadJson(key, {}) ?? {};
    return { level: normalizeLevel(saved.level), stock: normalizeStock(saved.stock) };
}

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.display = null;    // 画面に描いている状態（再生の途中ではビューより遅れている）
        this.queue = [];        // まだ再生していないイベント
        this.timer = null;
        this.autoTimer = null;
        this.lastSeq = 0;
        this.sel = null;        // 出すために選んだ札の元：{ from: 'hand'|'stock'|'discard', card, slot }
        this.discardPick = null; // 捨てる前の確かめ：{ sel, slot, guardUntil }（sel が変われば無効）
        this.fresh = [];        // 引いたばかりの札（しばらく印を付ける）
        this.hint = null;
        this.logLines = [];
        this.logSeen = 0;
        this.couldAct = false;
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'スパイト・アンド・マリス',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 1100,
            minPlayers: 2,
            maxPlayers: 2,
            settings: [
                { key: 'stock', label: '個人の山札', options: STOCK_CHOICES.map(n => ({ value: String(n), label: `${n}枚` })) },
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
        $('#title-art').innerHTML = ['AS', '2H', '3C', 'KD', 'QS'].map((card, i) => cardHtml(card, { cls: `fan-${i}` })).join('');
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
        this.fresh = [];
        this.queue = [];
        this.couldAct = false;
        this.logLines = [];
        this.logSeen = 0;
        this.view = this.controller.getView();
        this.collectLogs();
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        const events = this.view.events;
        if (events[0]?.type === 'deal' && events.every(e => e.type === 'deal' || e.type === 'draw')) {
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

    // オンライン対戦は、確かめてから部屋を出る（自分で出たら負け）
    goHome() {
        if (this.controller?.isOnline) return this.online.confirmLeave();
        this.showTitle();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, { name: CPU_NAME, isCPU: true }];
        this.startGame({ players, options: { stock: this.settings.stock }, level: this.settings.level });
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
        clearTimeout(this.autoTimer);
        this.timer = null;
        this.autoTimer = null;
        this.queue = [];
        ['#result', '#log-dialog', '#piles-dialog'].forEach(id => { if ($(id).open) $(id).close(); });
    }

    // ---- 固定の部品 ----

    bindStatic() {
        const choose = (id, key, parse = (v) => v) => $(id).addEventListener('click', (event) => {
            const button = event.target.closest('button[data-value]');
            if (!button) return;
            this.settings[key] = parse(button.dataset.value);
            saveJson(SETTINGS_KEY, this.settings);
            this.renderSetup();
        });
        choose('#level', 'level', normalizeLevel);
        choose('#stock', 'stock', normalizeStock);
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
        $('#open-log').addEventListener('click', () => {
            $('#log').innerHTML = this.logLines.map(line => `<li>${escapeHtml(line)}</li>`).join('');
            $('#log-dialog').showModal();
            $('#log').scrollTop = $('#log').scrollHeight;
        });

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
        $('#hand').addEventListener('click', (event) => {
            const card = event.target.closest('.card[data-card]');
            if (card) this.tapHand(card.dataset.card, event);
        });
        $('#me').addEventListener('click', (event) => {
            if (event.target.closest('.pile-peek')) return this.showPiles();
            const pile = event.target.closest('.pile');
            if (pile) this.tapMine(pile, event);
        });
        // 相手の捨て札の山は、押すと中身を見る
        $('#opp').addEventListener('click', (event) => {
            if (event.target.closest('.pile[data-zone="opp-discard"], .pile-peek')) this.showPiles();
        });
        // 札・山・ボタンでない所を押したら、選びを外す
        $('#screen-game').addEventListener('click', (event) => {
            if (!this.sel || event.target.closest('button, .card')) return;
            this.sel = null;
            this.renderAll();
        });
        $('#center').addEventListener('click', (event) => {
            const pile = event.target.closest('.pile[data-zone="build"]');
            if (pile) this.tapBuild(Number(pile.dataset.i));
        });
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (!button || button.disabled) return;
            if (button.dataset.act === 'pass') this.pass();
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
        segment('#stock', STOCK_CHOICES.map(n => [n, `${n}枚`]), this.settings.stock);
        segment('#level', Object.entries(LEVELS), this.settings.level);
    }

    // ---- 操作 ----

    idle() {
        return this.queue.length === 0 && this.timer === null && !this.stepping;
    }

    // 今、自分が操作できるか（再生が終わっていて、自分の番）
    canAct() {
        const view = this.view;
        return !!view && this.idle() && view.phase === 'play' && view.you !== null && view.turn === view.you;
    }

    plays() {
        return this.canAct() ? this.view.plays : [];
    }

    // 選んだ札を出せる、組み上げの山の番号（高さが同じ山は1つにまとめる）
    targets(sel = this.sel) {
        if (!sel) return [];
        const seen = new Set();
        return this.plays().filter(p => p.from === sel.from && (sel.from !== 'hand' || p.card === sel.card) && (sel.from !== 'discard' || p.slot === sel.slot))
            .map(p => p.to).filter(to => {
                const key = this.display.builds[to].length;
                if (seen.has(key)) return false;
                seen.add(key);
                return true;
            });
    }

    // 選んだ札を、同じ高さの山のうち、いちばん左に出す
    allTargets(sel = this.sel) {
        return this.plays().filter(p => sel && p.from === sel.from && (sel.from !== 'hand' || p.card === sel.card) && (sel.from !== 'discard' || p.slot === sel.slot)).map(p => p.to);
    }

    select(sel) {
        music.play('select');
        this.sel = sel;
        this.selGuardUntil = performance.now() + CONFIRM_GUARD_MS; // 二度押しで、そのまま出さない
        this.hint = null;
        this.renderAll();
    }

    sameSel(a, b) {
        return !!a && !!b && a.from === b.from && a.card === b.card && a.slot === b.slot;
    }

    // 選んだ札を、to の山に出す
    playTo(to) {
        const sel = this.sel;
        if (!sel || !this.canAct() || !this.allTargets(sel).includes(to)) return false;
        this.sel = null;
        this.hint = null;
        this.controller?.send({ type: 'play', from: sel.from, card: sel.from === 'hand' ? sel.card : null, slot: sel.from === 'discard' ? sel.slot : null, to });
        return true;
    }

    // 選んだ札をもう一度押したとき：出せる山が1つだけなら、そこへ出す。そうでなければ選びを外す
    tapSelected(event) {
        if (event?.detail > 0 && performance.now() < this.selGuardUntil) return;
        const targets = this.targets();
        if (targets.length === 1 && this.playTo(targets[0])) return;
        this.sel = null;
        this.renderAll();
    }

    tapHand(card, event) {
        if (!this.canAct()) return;
        const sel = { from: 'hand', card, slot: null };
        if (this.sameSel(this.sel, sel)) return this.tapSelected(event);
        this.select(sel);
    }

    // 自分の個人の山札・捨て札の山を押す
    tapMine(pile, event) {
        if (!this.canAct()) return;
        const zone = pile.dataset.zone;
        const me = this.display.players[this.view.you];
        if (zone === 'mine-stock') {
            if (!me.stockTop) return;
            const sel = { from: 'stock', card: me.stockTop, slot: null };
            if (this.sameSel(this.sel, sel)) return this.tapSelected(event);
            return this.select(sel);
        }
        const slot = Number(pile.dataset.slot);
        // 手札を選んでいるときは、その札を捨て札の山に置く（番が終わる）。1回目は捨て先を光らせ、同じ山をもう一度押すと捨てる
        if (this.sel?.from === 'hand') {
            const pick = this.discardPick;
            if (pick?.sel !== this.sel || pick.slot !== slot) {
                this.discardPick = { sel: this.sel, slot, guardUntil: performance.now() + CONFIRM_GUARD_MS };
                music.play('select');
                this.renderAll();
                return;
            }
            if (event?.detail > 0 && performance.now() < pick.guardUntil) return;
            const card = this.sel.card;
            this.discardPick = null;
            this.sel = null;
            this.hint = null;
            this.controller?.send({ type: 'discard', card, to: slot });
            return;
        }
        const top = me.discards[slot].at(-1);
        if (!top) return;
        const sel = { from: 'discard', card: top, slot };
        if (this.sameSel(this.sel, sel)) return this.tapSelected(event);
        this.select(sel);
    }

    tapBuild(to) {
        if (!this.canAct()) return;
        if (!this.sel) {
            this.toast('出す札を選んでください');
            return;
        }
        if (!this.playTo(to)) {
            music.play('error');
            this.toast('その札は、その山には出せません');
        }
    }

    pass() {
        if (!this.canAct() || this.view.hand.length > 0) return;
        this.sel = null;
        this.hint = null;
        this.controller?.send({ type: 'pass' });
    }

    // ---- 再生 ----

    onUpdate() {
        if (!this.controller) return;
        this.view = this.controller.getView();
        this.recordLocalResult(this.view); // 勝敗は、結果の窓を待たずに記録する（窓が出る前に戻っても残る）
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
        if (!this.controller) return;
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

    // delay ミリ秒の間を置いて、次のイベントへ
    pumpAfter(delay) {
        const wait = delay;
        if (wait === 0) return this.pump();
        Motion.read(delay);
        clearTimeout(this.timer);
        this.timer = setTimeout(() => this.pump(), wait);
    }

    fromView(view) {
        return structuredClone(view);
    }

    // イベントの状態に、自分の手札を足す
    withState(event) {
        return { ...structuredClone(event.state), you: this.view.you, hand: [...event.hand], plays: [], logCount: this.view.logCount };
    }

    // イベントを display に当てて描く。次までの間（ミリ秒）を返す
    step(event) {
        this.playSound(event);
        switch (event.type) {
        case 'deal':
            this.display = this.withState(event);
            this.sel = null;
            this.render();
            this.dealIn();
            return STEP_MS.deal;
        case 'draw': return this.stepDraw(event);
        case 'play': return this.stepPlay(event);
        case 'discard': return this.stepDiscard(event);
        case 'pass':
            this.display = this.withState(event);
            this.render();
            if (event.seat !== this.view.you) this.toast(`${this.display.players[event.seat].name}は手札がなく、パス`);
            return STEP_MS.pass;
        case 'end':
            this.display = this.withState(event);
            this.render();
            return STEP_MS.end;
        default:
            return 0;
        }
    }

    // 引く：引く山札から、引いた人へ。自分が引いた札は表のまま
    stepDraw(event) {
        const you = this.view.you;
        const { seat, cards } = event;
        const from = rectOf($('#draw-pile .card') ?? $('#draw-pile'));
        this.display = this.withState(event);
        this.fresh = seat === you ? [...cards] : this.fresh;
        this.render();
        if (seat === you) {
            const mine = [...document.querySelectorAll('#hand .card.fresh')];
            mine.forEach((el, i) => fly(cardHtml(el.dataset.card), from, rectOf(el), { delay: i * 70, hide: el, size: rectOf(el) }));
        } else {
            const to = rectOf($('#opp .z-head'));
            for (let i = 0; i < Math.min(3, event.count); i++) fly(backHtml(), from, to, { delay: i * 70, size: from });
        }
        return 300 + 90 * Math.min(event.count, 5);
    }

    // 出す：札を、元の場所から組み上げの山へ飛ばす
    stepPlay(event) {
        const you = this.view.you;
        const { seat, card, from: source, slot, to } = event;
        const mine = seat === (you ?? 0);
        let fromEl;
        if (source === 'hand') fromEl = mine && you !== null ? this.handCard(card) : $(`${mine ? '#me' : '#opp'} .z-head`);
        else if (source === 'stock') fromEl = $(`.pile[data-zone="${mine ? 'mine' : 'opp'}-stock"] .card`);
        else fromEl = $(`.pile[data-zone="${mine ? 'mine' : 'opp'}-discard"][data-slot="${slot}"] .card`);
        const from = rectOf(fromEl);
        this.display = this.withState(event);
        if (mine) this.sel = null;
        this.render();
        const targetEl = $(`.pile[data-zone="build"][data-i="${to}"] .card`);
        const target = rectOf(targetEl) ?? rectOf($(`.pile[data-zone="build"][data-i="${to}"]`));
        fly(cardHtml(card), from, target, { hide: targetEl, size: target });
        if (event.completed) {
            this.toast('Q まで積んで、山が片づきました');
            music.play('gain', { delay: 0.25 });
        }
        return STEP_MS.play;
    }

    // 捨てる：手札から、捨て札の山へ
    stepDiscard(event) {
        const you = this.view.you;
        const { seat, card, to } = event;
        const mine = seat === (you ?? 0);
        const from = rectOf(mine && you !== null ? this.handCard(card) : $(`${mine ? '#me' : '#opp'} .z-head`));
        this.display = this.withState(event);
        if (mine) this.sel = null;
        this.render();
        const targetEl = $(`.pile[data-zone="${mine ? 'mine' : 'opp'}-discard"][data-slot="${to}"] .card`);
        const target = rectOf(targetEl);
        fly(cardHtml(card), from, target, { hide: targetEl, size: target });
        return STEP_MS.discard;
    }

    // 出来事の音。自分の操作は place・draw、ほかの人の手は notify
    playSound(event) {
        const you = this.view.you;
        switch (event.type) {
        case 'deal': return music.play('shuffle');
        case 'play': return music.play(event.seat === you ? 'place' : 'notify');
        case 'discard': return music.play(event.seat === you ? 'place' : 'notify');
        case 'draw': return event.reshuffled ? music.play('shuffle') : event.seat === you ? music.play('draw') : undefined;
        case 'end':
            if (you === null || event.winners.length === 2) return music.play('notify');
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
        if (command.type === 'play') this.sel = { from: command.from, card: command.from === 'hand' ? command.card : this.sourceCard(command), slot: command.slot ?? null };
        else if (command.type === 'discard') this.sel = { from: 'hand', card: command.card, slot: null };
        else this.sel = null;
        this.renderAll();
    }

    sourceCard(command) {
        const me = this.view.players[this.view.you];
        return command.from === 'stock' ? me.stockTop : me.discards[command.slot].at(-1);
    }

    // おすすめの札・山に .recommended を付ける。操作したら消える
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
        if (command.type === 'play') {
            if (command.from === 'hand') this.handCard(command.card)?.classList.add('recommended');
            else if (command.from === 'stock') $('.pile[data-zone="mine-stock"]')?.classList.add('recommended');
            else $(`.pile[data-zone="mine-discard"][data-slot="${command.slot}"]`)?.classList.add('recommended');
            $(`.pile[data-zone="build"][data-i="${command.to}"]`)?.classList.add('recommended');
        }
        if (command.type === 'discard') {
            this.handCard(command.card)?.classList.add('recommended');
            $(`.pile[data-zone="mine-discard"][data-slot="${command.to}"]`)?.classList.add('recommended');
        }
        if (command.type === 'pass') $('#actions [data-act="pass"]')?.classList.add('recommended');
    }

    // ---- 動き ----

    handCard(card) {
        return card ? $(`#hand .card[data-card="${card}"]`) : null;
    }

    // 配った手札を、左から順に置く
    dealIn() {
        if (reducedMotion()) return;
        document.querySelectorAll('#hand .card').forEach((el, i) => {
            el.animate([{ transform: 'translateY(-30px)', opacity: 0 }, { transform: 'none', opacity: 1 }],
                { duration: Motion.ms(260), delay: Motion.ms(i * 40), easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' });
        });
    }

    // 再生が終わったあと：選んでいた札を、今できることに合わせる。終わっていれば結果を出す
    afterIdle() {
        const view = this.view;
        if (this.sel && !this.stillSelectable()) this.sel = null;
        this.fresh = this.fresh.filter(card => view.hand.includes(card));
        this.renderAll();
        const can = this.canAct();
        if (can && !this.couldAct) music.play('turn', { delay: 0.15 });
        this.couldAct = can;
        clearTimeout(this.autoTimer);
        this.autoTimer = null;
        // 手札がなく、出せる札もなければ、自動でパスする
        if (can && view.hand.length === 0 && view.plays.length === 0) {
            const key = view.logCount;
            this.autoTimer = setTimeout(() => {
                this.autoTimer = null;
                if (!this.controller || this.view.logCount !== key || !this.canAct()) return;
                this.pass();
            }, AUTO_MS);
        }
        if (view.phase === 'end' && this.idle() && !$('#result').open) this.showResult();
    }

    // 選んでいる札が、今も操作できる札か
    stillSelectable() {
        const sel = this.sel;
        const view = this.view;
        if (!this.canAct()) return false;
        const me = view.players[view.you];
        if (sel.from === 'hand') return view.hand.includes(sel.card);
        if (sel.from === 'stock') return me.stockTop === sel.card;
        return me.discards[sel.slot]?.at(-1) === sel.card;
    }

    // ---- 描く ----

    render() {
        this.renderAll();
    }

    renderAll() {
        if (!this.display) return;
        const d = this.display;
        $('#mode-info').textContent = `山札 ${d.stockSize}枚`;
        this.renderOpp();
        this.renderCenter();
        this.renderMe();
        this.renderHand();
        this.renderActions();
        this.renderStageTitle(d);
        this.markHint();
        if ($('#piles-dialog')?.open) this.renderPiles();
    }

    // 山の1つ。札の上に、札（なければ空の枠）と、下に小さな表示
    pileHtml({ zone, attrs = '', card = null, chip = '', cls = '', aria = '' }) {
        const body = card ? cardHtml(card) : '<span class="pile-empty"></span>';
        const label = chip === null ? '' : `<span class="pile-chip">${chip}</span>`;
        return `<button type="button" class="pile ${cls}" data-zone="${zone}" ${attrs} aria-label="${aria}">${body}${label}</button>`;
    }

    // 捨て札の山の下の枚数。押すと中身を見る
    peekHtml(count, slot) {
        if (!count) return '<span class="pile-peek"></span>';
        return `<button type="button" class="pile-peek pile-chip" aria-label="捨て札の山 ${slot + 1} の中身を見る（${count}枚）"><b>${count}</b>枚</button>`;
    }

    // 個人の山札と、4つの捨て札の山
    piecesHtml(prefix, p, { mine = false } = {}) {
        const sel = this.sel;
        const targetsDiscard = mine && sel?.from === 'hand' && this.canAct();
        const stock = this.pileHtml({
            zone: `${prefix}-stock`, card: p.stockTop, chip: `山札 <b>${p.stockCount}</b>`, cls: `stock ${mine && sel?.from === 'stock' ? 'picked' : ''}`,
            aria: `個人の山札 残り${p.stockCount}枚`
        });
        const aim = targetsDiscard && this.discardPick?.sel === sel ? this.discardPick.slot : null;
        const discards = p.discards.map((pile, slot) => `<span class="pile-col">${this.pileHtml({
            zone: `${prefix}-discard`, attrs: `data-slot="${slot}"`, card: pile.at(-1) ?? null, chip: null,
            cls: `discard ${mine && sel?.from === 'discard' && sel.slot === slot ? 'picked' : ''} ${targetsDiscard ? 'drop' : ''} ${aim === slot ? 'aim' : ''}`,
            aria: `捨て札の山 ${slot + 1}（${pile.length}枚）`
        })}${this.peekHtml(pile.length, slot)}</span>`).join('');
        return `${stock}<span class="z-gap"></span>${discards}`;
    }

    renderOpp() {
        const d = this.display;
        const bottom = this.view.you ?? 0;
        const p = d.players[1 - bottom];
        const active = d.phase === 'play' && d.turn === p.id;
        $('#opp').className = `zone opp ${active ? 'active' : ''}`;
        $('#opp').innerHTML = `<div class="z-head"><span class="z-name">${escapeHtml(p.name)}</span>${active ? '<span class="thinking" aria-label="考えています"><i></i><i></i><i></i></span>' : ''}<span class="z-hand"><span class="mini-back" aria-hidden="true"></span>手札 <b>${p.count}</b>枚</span></div>
            <div class="row5">${this.piecesHtml('opp', p)}</div>`;
    }

    renderMe() {
        const d = this.display;
        const bottom = this.view.you ?? 0;
        const p = d.players[bottom];
        const active = d.phase === 'play' && d.turn === p.id;
        $('#me').className = `zone mine ${active ? 'active' : ''}`;
        const name = this.view.you === null ? escapeHtml(p.name) : escapeHtml(p.name === 'あなた' ? 'あなた' : `${p.name}（あなた）`);
        $('#me').innerHTML = `<div class="z-head"><span class="z-name me-name">${name}</span>${this.view.you === null ? `<span class="z-hand">手札 <b>${p.count}</b>枚</span>` : ''}</div>
            <div class="row5">${this.piecesHtml('mine', p, { mine: true })}</div>`;
    }

    // 真ん中：引く山札と、4つの組み上げの山
    renderCenter() {
        const d = this.display;
        const targets = this.sel ? this.allTargets() : [];
        const draw = `<button type="button" id="draw-pile" class="pile draw" data-zone="draw" aria-label="引く山札 ${d.drawCount}枚" tabindex="-1">${d.drawCount > 0 ? backHtml() : '<span class="pile-empty"></span>'}<span class="pile-chip">引く <b>${d.drawCount}</b></span></button>`;
        const builds = d.builds.map((pile, i) => {
            const top = pile.at(-1) ?? null;
            const next = valueName(pile.length + 1);
            const lit = targets.includes(i);
            return this.pileHtml({
                zone: 'build', attrs: `data-i="${i}"`, card: top, chip: `次は <b>${next}</b>`,
                cls: `build ${lit ? 'target' : ''} ${this.sel && !lit ? 'closed' : ''}`, aria: `組み上げの山 ${i + 1}。次は${next}`
            });
        }).join('');
        $('#center').innerHTML = `${draw}<span class="z-gap"></span>${builds}`;
    }

    renderStageTitle(d) {
        const view = this.view;
        const you = view.you;
        let text;
        if (d.phase === 'end') text = d.stalled ? '決着がつきませんでした' : '終わり';
        else if (d.turn === null) text = '札を配っています';
        else if (this.canAct()) {
            if (view.hand.length === 0) text = view.plays.length ? '手札がありません。出せる札を出すか、パスします' : '手札がありません。パスします';
            else if (!this.sel) text = '出す札を選ぶか、手札を捨てて番を終えます';
            else if (this.sel.from === 'hand' && this.discardPick?.sel === this.sel) text = 'もう一度押すと、ここに捨てます';
            else if (this.sel.from === 'hand') text = '山へ出すか、捨て札の山に置いて番を終えます';
            else text = '真ん中の山へ出します';
        } else {
            const p = d.players[d.turn];
            text = `<b${d.turn === you ? ' class="you"' : ''}>${d.turn === you ? 'あなた' : escapeHtml(p.name)}</b>の番`;
        }
        $('#stage-title').innerHTML = text;
    }

    renderHand() {
        const d = this.display;
        if (!d) return;
        const hand = d.hand;
        const acting = this.idle() && this.canAct();
        const playable = new Set(acting ? this.view.plays.filter(p => p.from === 'hand').map(p => p.card) : []);
        const fan = $('#hand');
        fan.style.setProperty('--n', hand.length);
        let freshLeft = [...this.fresh];
        fan.innerHTML = hand.map(card => {
            const isFresh = freshLeft.includes(card) && (freshLeft.splice(freshLeft.indexOf(card), 1), true);
            const picked = this.sel?.from === 'hand' && this.sel.card === card;
            const cls = [playable.has(card) ? 'playable' : '', picked ? 'picked' : '', isFresh ? 'fresh' : ''].join(' ');
            return cardHtml(card, { cls, attrs: 'role="button"' });
        }).join('');
    }

    // 終局の盤を見ている間の、操作の欄（観戦者には「もう一度」を出さない）
    renderEndActions() {
        const spectator = [this.view.you, this.view.seat].includes(null);
        const again = spectator ? '' : '<button type="button" class="btn primary" data-end="again">もう一度</button>';
        $('#actions').innerHTML = `<button type="button" class="btn secondary" data-end="result">結果</button>${again}`;
    }

    renderActions() {
        // 終局の盤を見ている間は、「結果」と「もう一度」を出す
        if (this.view?.phase !== 'end') this.resultClosed = false;
        else if (this.resultClosed) return this.renderEndActions();
        const view = this.view;
        const d = this.display;
        if (!view || !d) return;
        let html = '';
        if (view.phase === 'play' && view.you !== null && this.canAct() && view.hand.length === 0) {
            html = '<button class="btn secondary" data-act="pass">パス</button>';
        }
        $('#actions').innerHTML = html;
    }

    // ---- 結果・ダイアログ ----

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

    showResult() {
        const view = this.view;
        this.recordLocalResult(view);
        if ($('#result').open || this.resultClosed) return;
        const you = view.you;
        const players = view.players;
        const tie = view.winners.length === players.length;
        const names = view.winners.map(seat => (seat === you ? 'あなた' : players[seat].name)).join('・');
        $('#result-title').textContent = tie ? '引き分け' : you !== null && view.winners.includes(you) ? 'あなたの勝ち' : `${names}の勝ち`;
        const stalled = tie ? '組み上げの山が進まない番が40回続いたので打ち切り。個人の山札が同じ枚数です' : '組み上げの山が進まない番が40回続いたので、個人の山札が少ない人の勝ちです';
        $('#result-note').textContent = view.stalled ? stalled.replace('40', IDLE_LIMIT) : '個人の山札を先に出し切った人の勝ちです';
        // 勝った人を先に、残りの枚数が少ない順
        const order = players.map(p => p.id).sort((a, b) => Number(view.winners.includes(b)) - Number(view.winners.includes(a)) || players[a].stockCount - players[b].stockCount || a - b);
        $('#result-list').innerHTML = order.map((seat, i) => `<li class="${view.winners.includes(seat) ? 'winner' : ''} ${seat === you ? 'mine' : ''}">
                <span class="r-place">${tie ? '同着' : `${i + 1}位`}</span>
                <span class="r-name">${seat === you ? 'あなた' : escapeHtml(players[seat].name)}</span>
                <span class="r-score">個人の山札 <b>${players[seat].stockCount}</b>枚</span></li>`).join('');
        $('#result').showModal();
    }

    // ---- 捨て札の山の中身（全員に見える情報） ----

    showPiles() {
        if (!this.display) return;
        this.renderPiles();
        $('#piles-dialog').showModal();
    }

    renderPiles() {
        const bottom = this.view.you ?? 0;
        $('#piles').innerHTML = [1 - bottom, bottom].map(seat => {
            const p = this.display.players[seat];
            const name = seat === this.view.you ? 'あなた' : escapeHtml(p.name);
            const columns = p.discards.map(pile => `<div class="peek-col">${[...pile].reverse().map(card => cardHtml(card)).join('') || '<span class="pic-empty"></span>'}<small>${pile.length}枚</small></div>`).join('');
            return `<h3>${name}</h3><div class="peek-row">${columns}</div>`;
        }).join('');
    }

    toast(message) {
        const el = $('#toast');
        el.textContent = message;
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 1800);
    }
}
