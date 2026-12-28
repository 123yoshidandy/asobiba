/**
 * 画面（タイトル・ゲーム・結果・履歴・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 届いたイベントを順に再生して見せる（各イベントには、その時点の全員に見せてよい状態と、自分の手札が付いている）
 * 操作は、何も再生していないときだけ受け付ける
 * ほかの人の席は、自分の次の席から順に、上に左から並べる
 *
 * 操作：
 * - 攻める・足す：手札を選んで「出す」（最初は同じ数字だけ。足すときは、場にある数字）。足さないなら「おわり」
 * - 守る：手札を押して選び、受けられる札が1つならもう一度押して受ける（複数なら、そのあと場の札を押す）。受けられないなら「引き取る」
 */

import { MIN_PLAYERS, MAX_PLAYERS, TRANSFERS, normalizeTransfer, rankOf, beats, suitOf, transferBlock } from './game.js';
import { LEVELS, normalizeLevel, suggest } from './cpu-player.js';
import { placeText, roundText, defendTap } from './game-view.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { renderHelpPictures } from './help-pictures.js';
import { symbolsSvg, cardHtml, backHtml, suitIcon, SUIT_NAMES } from './art.js';
import { fly, rectOf, reducedMotion } from './animator.js';
import * as Motion from './motion/motion.js';
import { notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'durak';
const SETTINGS_KEY = 'durak.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3'];
// 再生の間（ミリ秒）
const STEP_MS = { deal: 900, attack: 750, defend: 650, transfer: 800, round: 1300 };
const GUARD_MS = 450; // ボタンや札の意味が入れ替わった直後の二度押しを、受け付けない間
// 1列に並べる手札の最大枚数（これより多いときは、重ねて2列・3列にする）
const ROW_MAX = 14;
const FLY_SIZE = { width: 40, height: 56 };

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const clampCount = (value) => Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, Math.round(Number(value)) || 3));

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = JSON.parse(localStorage.getItem(key) ?? '{}');
        return { level: normalizeLevel(saved.level), count: clampCount(saved.count ?? 3), transfer: normalizeTransfer(saved.transfer) };
    } catch {
        return { level: 'normal', count: 3, transfer: 'off' };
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
        this.sel = new Set();   // 選んだ手札の場所
        this.guardUntil = 0;    // これより前の指やマウスの押しは、受け・引き取る・出す・おわりにしない
        this.roundNote = '';    // 直前の攻めがどう終わったか（次の札が出るまで場に出す）
        this.hint = null;
        this.logLines = [];
        this.logSeen = 0;
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'ドゥラーク',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 1000,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [
                { key: 'transfer', label: '受け流し', options: Object.entries(TRANSFERS).map(([value, label]) => ({ value, label })) },
                { key: 'cpuLevel', label: 'CPU の強さ', options: Object.entries(LEVELS).map(([value, label]) => ({ value, label })) }
            ],
            onStart: (controller) => this.beginGame(controller),
            onUpdate: () => this.onUpdate(),
            onPending: () => this.redrawInput(),
            onError: (message) => this.showError(message),
            onExit: () => {
                this.controller = null;
                this.showTitle();
            }
        });
        $('#symbols').innerHTML = symbolsSvg();
        this.bindStatic();
        $('#title-art').innerHTML = [backHtml({ cls: 'fan-0' }), cardHtml('KH', { cls: 'fan-1' }), cardHtml('AS', { cls: 'fan-2' }), cardHtml('6D', { cls: 'fan-3' }), cardHtml('QC', { cls: 'fan-4' })].join('')
            + '<span class="title-bubble" aria-hidden="true">負けるな！</span>';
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
                onError: (message) => this.showError(message)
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
        this.sel = new Set();
        this.queue = [];
        this.couldAct = false;
        this.guardUntil = 0;
        this.roundNote = '';
        this.logLines = [];
        this.logSeen = 0;
        this.view = this.controller.getView();
        this.collectLogs();
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        const events = this.view.events;
        if (events[0]?.type === 'deal' && events.length === 1) {
            // 始まったばかりなら、配るところから見せる
            this.lastSeq = events.at(-1).seq;
            this.display = this.withState(events[0]);
            this.queue = [];
            this.render();
            this.dealIn();
            this.timer = setTimeout(() => this.pump(), STEP_MS.deal);
            Motion.read(STEP_MS.deal);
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
        this.startGame({ players, options: { transfer: this.settings.transfer }, level: this.settings.level });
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
        this.queue = [];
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
        choose('#transfer', 'transfer', normalizeTransfer);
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
            const card = event.target.closest('.card[data-i]');
            if (card) this.tapOwn(Number(card.dataset.i), event.detail);
        });
        $('#table').addEventListener('click', (event) => {
            const slot = event.target.closest('.slot[data-slot]');
            if (slot) this.tapSlot(Number(slot.dataset.slot));
        });
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (!button || button.disabled) return;
            const act = button.dataset.act;
            if (act !== 'clear' && this.guarded(event.detail)) return;
            if (act === 'play') this.playSelected();
            if (act === 'clear') this.clearSelection();
            if (act === 'done' || act === 'take') this.simple(act);
            if (act === 'transfer') this.transferSelected();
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
        segment('#transfer', Object.entries(TRANSFERS), this.settings.transfer);
        segment('#level', Object.entries(LEVELS), this.settings.level);
    }

    // ---- 操作 ----

    // 断られた操作：理由を出して、選びかけの表示を今の状態に描き直す
    showError(message) {
        music.play('error');
        this.toast(message);
        this.redrawInput();
    }

    redrawInput() {
        if (!this.view || !this.display) return;
        this.renderStage();
        this.renderHand();
        this.renderActions();
    }

    // オンラインで、送った操作の返事を待っている
    sending() {
        return Boolean(this.controller?.awaitingResponse);
    }

    idle() {
        return this.queue.length === 0 && this.timer === null && !this.stepping;
    }

    canAttack() {
        const view = this.view;
        return !!view && this.idle() && !this.sending() && view.phase === 'attack' && view.attacker === view.you;
    }

    canDefend() {
        const view = this.view;
        return !!view && this.idle() && !this.sending() && view.phase === 'defend' && view.defender === view.you;
    }

    // 場にある数字（出した札も、受けた札も）
    tableRanks() {
        return new Set(this.view.table.flatMap(slot => [slot.attack, slot.defense]).filter(Boolean).map(rankOf));
    }

    // 手札の index の札が受けられる、場の札（受けていないもの）の場所
    targetsOf(index) {
        const card = this.view.hand[index];
        return this.view.table.map((slot, i) => (slot.defense === null && beats(card, slot.attack, this.view.trump) ? i : -1)).filter(i => i >= 0);
    }

    // 受け流しに使える札か（場と同じ数字で、受け流せる状況）
    canTransferWith(index) {
        return this.sameRankAsTable(index) && !this.transferReason();
    }

    sameRankAsTable(index) {
        const view = this.view;
        return view.table.length > 0 && rankOf(view.hand[index]) === rankOf(view.table[0].attack);
    }

    transferReason() {
        const { transfer, table, players, attacker, defender } = this.view;
        return transferBlock({ transfer, table, counts: players.map(p => p.count), attacker, defender });
    }

    // 二度押しかどうか。キーボードからの操作（detail が 0）は待たせない
    guarded(detail) {
        return detail > 0 && performance.now() < this.guardUntil;
    }

    // 相手の番に押したときは理由を出す（再生中は黙る）
    explainWait() {
        const view = this.view;
        if (!view || view.phase === 'end' || view.you === null || !this.idle() || this.sending()) return;
        const actor = view.phase === 'attack' ? view.attacker : view.defender;
        if (actor !== view.you) this.toast('相手の番です');
    }

    tapOwn(index, detail = 0) {
        if (index >= this.view.hand.length) return;
        if (this.canAttack()) return this.tapAttackCard(index);
        if (this.canDefend()) return this.tapDefendCard(index, detail);
        this.explainWait();
    }

    tapAttackCard(index) {
        const view = this.view;
        if (this.sel.has(index)) {
            music.play('cancel');
            this.sel.delete(index);
        } else {
            const card = view.hand[index];
            if (view.table.length > 0) {
                if (!this.tableRanks().has(rankOf(card))) return this.toast('場にある数字の札だけを足せます');
                if (view.table.length + this.sel.size >= view.cap) return this.toast(`これ以上は出せません（守る人の手札まで・最大${view.cap}組）`);
            } else {
                // 最初は同じ数字だけ。ちがう数字を押したら、選びなおす
                if (this.sel.size > 0 && ![...this.sel].every(i => rankOf(view.hand[i]) === rankOf(card))) this.sel = new Set();
                if (this.sel.size >= view.cap) return this.toast(`守る人の手札の枚数（${view.cap}枚）までです`);
            }
            music.play('select');
            this.sel.add(index);
        }
        this.renderHand();
        this.renderActions();
    }

    tapDefendCard(index, detail) {
        const targets = this.targetsOf(index);
        const transfer = this.canTransferWith(index);
        const act = defendTap({ selected: this.sel.has(index), targets: targets.length, transfer });
        if (act === 'reject') {
            // 同じ数字の札なら、受け流せない理由を出す
            const why = this.view.transfer === 'on' && this.sameRankAsTable(index) ? this.transferReason() : null;
            return this.toast(why ?? 'その札では受けられません');
        }
        if (act === 'defend') return this.guarded(detail) ? undefined : this.defendWith(index, targets[0]);
        music.play(act === 'cancel' ? 'cancel' : 'select');
        this.sel = act === 'cancel' ? new Set() : new Set([index]);
        if (act === 'select') this.guardUntil = performance.now() + GUARD_MS;
        this.renderStage();
        this.renderHand();
        this.renderActions();
    }

    tapSlot(slot) {
        if (!this.canDefend()) return this.explainWait();
        if (this.sel.size !== 1) {
            if (this.view.table[slot]?.defense === null) this.toast('先に、受ける手札を押してください');
            return;
        }
        const index = [...this.sel][0];
        if (!this.targetsOf(index).includes(slot)) return this.toast('その札には、その札では受けられません');
        this.defendWith(index, slot);
    }

    defendWith(index, slot) {
        this.hint = null;
        this.sel = new Set();
        this.flyFrom = [rectOf(document.querySelector(`#hand .card[data-i="${index}"]`))];
        music.play('place');
        this.controller?.send({ type: 'defend', slot, index });
    }

    clearSelection() {
        if (this.sel.size === 0) return;
        music.play('cancel');
        this.sel = new Set();
        this.renderStage();
        this.renderHand();
        this.renderActions();
    }

    playSelected() {
        if (!this.canAttack() || this.sel.size === 0) return;
        const indices = [...this.sel].sort((a, b) => a - b);
        this.sel = new Set();
        this.hint = null;
        this.flyFrom = indices.map(i => rectOf(document.querySelector(`#hand .card[data-i="${i}"]`)));
        music.play('place');
        this.controller?.send({ type: 'attack', indices });
    }

    transferSelected() {
        if (!this.canDefend() || this.sel.size !== 1) return;
        const index = [...this.sel][0];
        this.sel = new Set();
        this.hint = null;
        this.flyFrom = [rectOf(document.querySelector(`#hand .card[data-i="${index}"]`))];
        music.play('place');
        this.controller?.send({ type: 'transfer', index });
    }

    // 「おわり」「引き取る」
    simple(type) {
        if (!(type === 'done' ? this.canAttack() : this.canDefend())) return;
        this.hint = null;
        this.sel = new Set();
        music.play(type === 'take' ? 'pay' : 'select');
        this.controller?.send({ type });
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
        const wait = delay;
        if (wait === 0) return this.pump();
        Motion.read(delay);
        this.timer = setTimeout(() => this.pump(), wait);
    }

    fromView(view) {
        return structuredClone(view);
    }

    // イベントの状態に、自分の手札を足す
    withState(event) {
        return { ...structuredClone(event.state), you: this.view.you, hand: [...event.hand] };
    }

    // イベントを display に当てて描く。次までの間（ミリ秒）を返す
    step(event) {
        this.playSound(event);
        switch (event.type) {
        case 'deal':
            this.roundNote = '';
            this.display = this.withState(event);
            this.render();
            this.dealIn();
            return STEP_MS.deal;
        case 'attack': return this.stepCards(event, event.cards, (k) => event.first + k, '.atk', STEP_MS.attack);
        case 'defend': return this.stepCards(event, [event.card], () => event.slot, '.def', STEP_MS.defend);
        case 'transfer': return this.stepCards(event, [event.card], () => this.table0Last(event), '.atk', STEP_MS.transfer);
        case 'round': return this.stepRound(event);
        default: return 0;
        }
    }

    table0Last(event) {
        return event.state.table.length - 1;
    }

    // 出した・受けた札を、出した人から場へ飛ばす
    stepCards(event, cards, slotOf, part, ms) {
        const you = this.view.you;
        const own = event.seat === you;
        const from = own ? (this.flyFrom ?? []).filter(Boolean) : [rectOf(this.seatEl(event.seat))];
        this.flyFrom = null;
        this.roundNote = '';
        this.display = this.withState(event);
        this.render();
        cards.forEach((card, k) => {
            const target = document.querySelector(`#table .slot[data-slot="${slotOf(k)}"] ${part} .card`);
            const rect = own ? from[k] ?? from[0] : from[0];
            fly(cardHtml(card), rect, rectOf(target), { delay: k * 80, hide: target, size: own ? null : FLY_SIZE });
        });
        return ms;
    }

    // 1回の攻めの終わり：場の札を、捨て札か引き取る人へ飛ばす。引いた札を置く
    stepRound(event) {
        const you = this.view.you;
        const before = [...document.querySelectorAll('#table .card')].map(el => ({ html: el.outerHTML, rect: rectOf(el) }));
        const previous = this.display?.hand ?? [];
        const cards = (this.display?.table ?? []).flatMap(slot => [slot.attack, slot.defense]).filter(Boolean);
        const who = event.defender === you ? 'あなた' : event.state.players[event.defender].name;
        this.roundNote = cards.length > 0 ? roundText(who, event.took, cards) : '';
        this.display = this.withState(event);
        this.render();
        const to = event.took
            ? rectOf(event.defender === you ? $('#me') : this.seatEl(event.defender))
            : rectOf($('#deck .discard'));
        before.slice(0, 10).forEach((item, k) => fly(item.html, item.rect, to, { delay: k * 50, size: FLY_SIZE }));
        this.bump(event.took ? this.seatEl(event.defender) : $('#deck'));
        this.drawIn(previous);
        if (event.loser !== null && event.loser !== undefined) this.bump(this.seatEl(event.loser));
        return STEP_MS.round;
    }

    // 出来事の音：引き取るのは pay、自分の手番は afterIdle の turn
    playSound(event) {
        const you = this.view.you;
        switch (event.type) {
        case 'deal': return music.play('shuffle');
        case 'attack':
        case 'transfer': return event.seat !== you && music.play('place');
        case 'defend': return event.seat !== you && music.play('capture');
        case 'round':
            if (event.loser !== null && event.loser !== undefined) return music.play(event.loser === you ? 'lose' : you === null ? 'notify' : 'win');
            if (event.draws.length > 0) music.play('draw', { delay: 0.2 });
            return event.took && event.defender === you ? music.play('pay') : undefined;
        default: return undefined;
        }
    }

    // ---- ヒント ----

    showHint() {
        if (this.controller?.isOnline || (!this.canAttack() && !this.canDefend())) return;
        const command = suggest(this.controller.game, this.view.you);
        if (!command) return;
        music.play('select');
        this.hint = { at: this.controller.game.commands.length, command };
        this.sel = new Set();
        if (command.type === 'attack') this.sel = new Set(command.indices);
        if (command.type === 'transfer') this.sel = new Set([command.index]);
        if (command.type === 'defend') this.sel = new Set([command.index]);
        this.renderStage();
        this.renderHand();
        this.renderActions();
    }

    // おすすめの札・場の札・押すボタンに .recommended を付ける。操作したら消す
    markHint() {
        const can = this.canAttack() || this.canDefend();
        $('#hint').hidden = Boolean(this.controller?.isOnline); // ヒントはローカル対戦だけ
        $('#hint').disabled = !can;
        document.querySelectorAll('.recommended').forEach(el => el.classList.remove('recommended'));
        const hint = this.hint;
        if (!hint || this.controller?.isOnline || !can || hint.at !== this.controller.game.commands.length) {
            if (!can || (hint && hint.at !== this.controller?.game.commands.length)) this.hint = null;
            return;
        }
        const { command } = hint;
        const mark = (selector) => document.querySelector(selector)?.classList.add('recommended');
        if (command.type === 'attack') {
            command.indices.forEach(i => mark(`#hand .card[data-i="${i}"]`));
            mark('#actions [data-act="play"]');
        } else if (command.type === 'defend') {
            mark(`#hand .card[data-i="${command.index}"]`);
            mark(`#table .slot[data-slot="${command.slot}"]`);
        } else if (command.type === 'transfer') {
            mark(`#hand .card[data-i="${command.index}"]`);
            mark('#actions [data-act="transfer"]');
        } else {
            mark(`#actions [data-act="${command.type}"]`);
        }
    }

    // ---- 動き ----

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

    // 引いた札（前の手札にはなかった札）を、山札の方から置く
    drawIn(previous) {
        if (reducedMotion()) return;
        const had = [...previous];
        document.querySelectorAll('#hand .card').forEach((el, i) => {
            const at = had.indexOf(el.dataset.card);
            if (at >= 0) {
                had.splice(at, 1);
                return;
            }
            el.animate([{ transform: 'translateY(-40px)', opacity: 0 }, { transform: 'none', opacity: 1 }],
                { duration: Motion.ms(300), delay: Motion.ms(500 + i * 40), easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' });
        });
    }

    bump(el) {
        if (!el || reducedMotion()) return;
        el.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.07)', offset: 0.4 }, { transform: 'scale(1)' }], { duration: Motion.ms(320), delay: Motion.ms(300) });
    }

    // 再生が終わったあと：今できることに合わせる。終わっていれば結果を出す
    afterIdle() {
        const view = this.view;
        if (!this.canAttack() && !this.canDefend()) this.sel = new Set();
        this.renderStage();
        this.renderHand();
        this.renderActions();
        // 自分が攻める・守る番になったら知らせる
        const can = this.canAttack() || this.canDefend();
        if (can && !this.couldAct) {
            music.play('turn', { delay: 0.15 });
            this.guardUntil = performance.now() + GUARD_MS; // 押せるボタンが入れ替わる
        }
        this.couldAct = can;
        if (view.phase === 'end' && !$('#result').open) this.showResult();
    }

    // ---- 描く ----

    render() {
        if (!this.display) return;
        const d = this.display;
        $('#mode-info').innerHTML = `<span>${d.players.length}人</span><small>受け流し${d.transfer === 'on' ? 'あり' : 'なし'}</small>`;
        this.renderSeats();
        this.renderStage();
        this.renderMe();
        this.renderHand();
        this.renderActions();
    }

    // 席の残りの枚数と、いまの役（攻め・守り・上がり）
    infoHtml(p) {
        const d = this.display;
        let role = '';
        if (d.out.includes(p.id)) role = `<span class="place">${placeText(d, p.id)}</span>`;
        else if (d.phase === 'end' && d.loser === p.id) role = '<span class="place lose">負け</span>';
        else if (d.attacker === p.id) role = '<span class="role atk">攻め</span>';
        else if (d.defender === p.id) role = '<span class="role def">守り</span>';
        return `<span class="mini-back" aria-hidden="true"></span><span class="count"><b>${p.count}</b>枚</span>${role}`;
    }

    renderSeats() {
        const d = this.display;
        const you = this.view.you ?? 0;
        const count = d.players.length;
        const skip = this.view.you === null ? 0 : 1;
        const others = Array.from({ length: count - skip }, (_, i) => d.players[(you + i + skip) % count]);
        $('#seats').innerHTML = others.map(p => {
            const active = d.phase !== 'end' && (d.phase === 'attack' ? d.attacker === p.id : d.defender === p.id);
            const cls = [active ? 'active' : '', d.out.includes(p.id) ? 'out' : ''].join(' ');
            return `<div class="seat ${cls}" data-seat="${p.id}">
                <div class="s-head"><span class="s-name">${escapeHtml(p.name)}</span>${active && p.isCPU ? '<span class="thinking" aria-label="考えています"><i></i><i></i><i></i></span>' : ''}</div>
                <div class="s-info">${this.infoHtml(p)}</div>
            </div>`;
        }).join('');
    }

    // 場：山札・切り札・捨て札、場の札（出した札と、受けた札）、いま何をするか
    renderStage() {
        const d = this.display;
        if (!d) return;
        const view = this.view;
        const you = view.you;
        const name = (seat) => (seat === you ? '<b class="you">あなた</b>' : `<b>${escapeHtml(d.players[seat].name)}</b>`);
        // 山札と切り札（山札の底に、切り札の札が横向きに見える）
        const stock = d.stockCount > 0
            ? `<span class="stock">${d.trumpInStock && d.stockCount >= 1 ? cardHtml(d.trumpInStock, { cls: 'trump-card' }) : ''}${d.stockCount > 1 ? backHtml({ cls: 'stock-top' }) : ''}</span>`
            : '<span class="stock empty"></span>';
        $('#deck').innerHTML = `<div class="stock-wrap">${stock}<span class="deck-label">山札<b>${d.stockCount}</b></span></div>
            <div class="trump-chip" title="切り札">切り札 ${suitIcon(d.trump)}<small>${SUIT_NAMES[d.trump]}</small></div>
            <div class="discard-wrap"><span class="discard">${d.discard.length > 0 ? backHtml() : ''}</span><span class="deck-label">捨て札<b>${d.discard.length}</b></span></div>`;
        // 場の札
        const sel = this.sel.size === 1 && this.canDefend() ? [...this.sel][0] : null;
        const targets = sel === null ? [] : this.targetsOf(sel);
        $('#table').innerHTML = d.table.map((slot, i) => `<div class="slot ${slot.defense === null ? 'open' : ''} ${targets.includes(i) ? 'target' : ''}" data-slot="${i}" role="button" aria-label="${slot.defense === null ? '受けていない札' : '受けた札'}">
            <div class="atk">${cardHtml(slot.attack)}</div>${slot.defense ? `<div class="def">${cardHtml(slot.defense)}</div>` : ''}</div>`).join('')
            || (this.roundNote ? `<p class="round-note">${escapeHtml(this.roundNote)}</p>` : '');
        // いま何をするか
        let message;
        if (d.phase === 'end') message = d.loser === null ? '引き分け' : `${name(d.loser)}がドゥラーク（負け）`;
        else if (d.phase === 'attack' && d.attacker === you) {
            message = d.table.length === 0 ? '<b class="you">あなた</b>が攻める番：札を選んで「出す」' : '足せる札があれば足す。なければ「おわり」';
        } else if (d.phase === 'defend' && d.defender === you) {
            message = '<b class="you">あなた</b>が守る番：札を押して受ける。受けられなければ「引き取る」';
            if (sel !== null && targets.length > 1) message = '受ける場の札を押してください';
            else if (sel !== null && targets.length === 1) message = this.canTransferWith(sel) ? '光る札を押して受けるか、「受け流し」' : 'もう一度押すと、光る札を受けます';
            else if (sel !== null) message = '「受け流し」を押してください';
        } else if (d.phase === 'attack') message = `${name(d.attacker)}が${d.table.length === 0 ? '攻める' : '足すか考えている'}`;
        else message = `${name(d.defender)}が守る番`;
        $('#stage-msg').innerHTML = `<span>${message}</span>`;
        this.markHint();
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
        const active = d.phase !== 'end' && (d.phase === 'attack' ? d.attacker === you : d.defender === you);
        $('#me').className = `me ${active ? 'active' : ''}`;
        $('#me').innerHTML = `<span class="me-name">${escapeHtml(me.name)}</span><span class="s-info">${this.infoHtml(me)}</span>`;
    }

    // 手札：切り札が右。多いときは、重ねて何列かに分ける。いま使えない札は薄くする
    renderHand() {
        const d = this.display;
        if (!d) return;
        const hand = d.hand;
        const fan = $('#hand');
        // 狭い欄では1段の枚数を減らして、重なった札も 24px は見えるようにする
        const rowMax = Math.min(ROW_MAX, Math.max(7, Math.floor(((fan.clientWidth || 340) - 46) / 24) + 1));
        const rows = Math.max(1, Math.ceil(hand.length / rowMax));
        const per = Math.ceil(hand.length / rows) || 1;
        fan.className = `hand ${rows >= 3 ? 'dense' : ''}`;
        const attacking = this.canAttack();
        const defending = this.canDefend();
        const view = this.view;
        const dim = (card, i) => {
            if (attacking && view.table.length > 0) return !this.tableRanks().has(rankOf(card));
            if (attacking && this.sel.size > 0 && view.table.length === 0) return false;
            if (defending) return this.targetsOf(i).length === 0 && !this.canTransferWith(i);
            return false;
        };
        fan.innerHTML = Array.from({ length: rows }, (_, r) => {
            const part = hand.slice(r * per, (r + 1) * per);
            return `<div class="fan hand-row" style="--n:${part.length}">${part.map((card, k) => {
                const i = r * per + k;
                const cls = [this.sel.has(i) && (attacking || defending) ? 'picked' : '', dim(card, i) ? 'dim' : '', suitOf(card) === d.trump ? 'is-trump' : ''].join(' ');
                return cardHtml(card, { cls, attrs: `data-i="${i}" role="button"` });
            }).join('')}</div>`;
        }).join('');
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
        const label = (text) => `<span class="act-label muted">${text}</span>`;
        let html = '';
        if (you === null) html = label(view.phase === 'end' ? '終わりました' : '観戦しています');
        else if (view.phase === 'end') html = label('終わりました');
        else if (this.sending()) html = label('送信中…');
        else if (this.canAttack()) {
            const n = this.sel.size;
            html = view.table.length === 0
                ? `<button class="btn secondary small" data-act="clear" ${n > 0 ? '' : 'disabled'}>選びなおす</button>`
                : '<button class="btn secondary small" data-act="done">おわり</button>';
            html += `<button class="btn primary" data-act="play" ${n > 0 ? '' : 'disabled'}>${n > 0 ? `${n}枚を出す` : (view.table.length === 0 ? '出す' : '足す')}</button>`;
        } else if (this.canDefend()) {
            const transfer = view.transfer === 'on' && view.hand.some((_, i) => this.canTransferWith(i));
            html = '<button class="btn danger small" data-act="take">引き取る</button>';
            if (transfer) html += `<button class="btn secondary small" data-act="transfer" ${this.sel.size === 1 && this.canTransferWith([...this.sel][0]) ? '' : 'disabled'}>受け流し</button>`;
        } else if (d.phase === 'attack') {
            html = label(d.attacker === you ? 'あなたの番' : `${escapeHtml(d.players[d.attacker].name)}の番`);
        } else if (d.phase === 'defend') {
            html = label(d.defender === you ? 'あなたが守る番' : `${escapeHtml(d.players[d.defender].name)}が守る番`);
        }
        $('#actions').innerHTML = html;
        this.markHint();
    }

    // ---- ダイアログ ----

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
        if (this.lookedAt && this.lookedAt === this.controller) return; // 盤を見ている間は、出し直さない
        const view = this.view;
        this.recordLocalResult(view);
        if ($('#result').open) return;
        const you = view.you;
        const players = view.players;
        const draw = view.loser === null;
        $('#result-title').textContent = draw ? '引き分け' : you === null ? `${players[view.loser].name}がドゥラーク` : view.loser === you ? 'ドゥラーク…（負け）' : '勝ち！';
        $('#result-note').textContent = draw ? '最後の札が、同時になくなりました' : '最後に手札が残った人が負けです';
        // 上がった順。最後に、手札が残った人
        const order = [...view.out, ...players.map(p => p.id).filter(id => !view.out.includes(id))];
        $('#result-list').innerHTML = order.map((seat) => {
            const lose = seat === view.loser;
            return `<li class="${lose ? 'loser' : 'winner'} ${seat === you ? 'mine' : ''}">
                <span class="r-place">${lose ? '負け' : draw ? '引き分け' : placeText(view, seat)}</span>
                <span class="r-name">${escapeHtml(players[seat].name)}</span>
                <span class="r-card">${lose ? `残り ${players[seat].count} 枚` : '上がり'}</span></li>`;
        }).join('');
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
