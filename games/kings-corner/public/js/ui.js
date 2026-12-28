/**
 * 画面（タイトル・ゲーム・1回の結果・最後の結果・履歴・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 届いたイベントを順に再生して見せる（各イベントには、その時点の全員に見せてよい状態と、自分の手札が付いている）
 * 操作は2回のタップ：札（または動かす辺の列）を選ぶと、置ける列が光る。光った列を押すと置く（ドラッグはしない）
 */

import {
    ROUNDS, DEFAULT_ROUNDS, MIN_PLAYERS, MAX_PLAYERS, SLOT_NAMES, normalizeRounds, isKing, isCorner
} from './game.js';
import { LEVELS, normalizeLevel, suggest } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { renderHelpPictures as renderScenes } from './help-pictures.js';
import { symbolsSvg, cardHtml, backHtml, boardHtml } from './art.js';
import { fly, rectOf, reducedMotion } from './animator.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'kings-corner';
const SETTINGS_KEY = 'kings-corner.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3'];
const COUNTS = [2, 3, 4];
// 再生の間（ミリ秒）
const STEP_MS = { deal: 900, draw: 520, place: 440, move: 560, pass: 260 };

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = loadJson(key, {});
        const count = COUNTS.includes(saved.count) ? saved.count : 3;
        return { count, level: normalizeLevel(saved.level), rounds: normalizeRounds(saved.rounds) };
    } catch {
        return { count: 3, level: 'normal', rounds: DEFAULT_ROUNDS };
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
        this.paused = false;    // 1回の結果を見ている間は、再生を止める
        this.lastSeq = 0;
        this.picked = null;     // 選んだもの：{ card } か { pile }
        this.hint = null;
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'キングスコーナー',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 900,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [
                { key: 'level', label: 'CPU の強さ', options: Object.entries(LEVELS).map(([value, label]) => ({ value, label })) },
                { key: 'rounds', label: '回数', options: ROUNDS.map(value => ({ value, label: `${value}回` })) }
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
        renderScenes($('#help'));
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
        const { count, level, rounds } = this.settings;
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, ...CPU_NAMES.slice(0, count - 1).map(name => ({ name, isCPU: true }))];
        this.startGame({ players, options: { rounds }, level });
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
        const choose = (id, key, parse) => $(id).addEventListener('click', (event) => {
            const button = event.target.closest('button[data-value]');
            if (!button) return;
            this.settings[key] = parse(button.dataset.value);
            saveSettings(this.settings);
            this.renderSetup();
        });
        choose('#count', 'count', (v) => (COUNTS.includes(Number(v)) ? Number(v) : 3));
        choose('#level', 'level', normalizeLevel);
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
            if (card) this.tapCard(card.dataset.card);
        });
        $('#board').addEventListener('click', (event) => {
            const pile = event.target.closest('.pile[data-slot]');
            if (pile) this.tapPile(Number(pile.dataset.slot));
        });
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (!button || button.disabled) return;
            this.act(button.dataset.act);
        });

        // 長押しでメニューが出ないようにする
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    renderSetup() {
        const segment = (id, entries, current) => {
            $(id).innerHTML = entries.map(([value, label]) =>
                `<button data-value="${value}" role="radio" aria-checked="${String(value) === String(current)}" class="${String(value) === String(current) ? 'on' : ''}">${label}</button>`).join('');
        };
        segment('#count', COUNTS.map(value => [value, `${value}人`]), this.settings.count);
        segment('#level', Object.entries(LEVELS), this.settings.level);
        segment('#rounds', ROUNDS.map(value => [value, `${value}回`]), this.settings.rounds);
    }

    renderTitleArt() {
        $('#title-art').innerHTML = ['KS', 'KH', 'QC', 'KD', 'KC'].map((card, i) => cardHtml(card, { cls: `fan fan-${i}` })).join('');
    }

    // ---- 操作 ----

    idle() {
        return this.queue.length === 0 && this.timer === null && !this.stepping && !this.paused;
    }

    canPlay() {
        const view = this.view;
        return !!view && this.idle() && view.phase === 'play' && view.turn === view.you;
    }

    // 操作のボタン（data-act）を実行する
    act(name) {
        if (!this.canPlay()) return;
        if (name === 'cancel') {
            this.picked = null;
            this.hint = null;
            this.renderBoard();
            this.renderHand();
            this.renderActions();
        } else if (name === 'end') {
            this.picked = null;
            this.controller?.send({ type: 'end' });
        }
    }

    // 選んだものを置ける（動かせる）列の番号
    destinations() {
        const picked = this.picked;
        if (!picked || !this.view) return [];
        const moves = this.view.moves;
        if (picked.card) return moves.filter(m => m.type === 'place' && m.card === picked.card).map(m => m.slot);
        return moves.filter(m => m.type === 'move' && m.from === picked.pile).map(m => m.to);
    }

    // 動かせる辺の列（動かし先が1つ以上ある列）
    movablePiles() {
        return [...new Set((this.view?.moves ?? []).filter(m => m.type === 'move').map(m => m.from))];
    }

    tapCard(card) {
        if (!this.canPlay()) return;
        if (!this.view.moves.some(m => m.type === 'place' && m.card === card)) {
            music.play('error');
            this.toast(this.illegalCard(card));
            return;
        }
        // 選んだ札をもう一度押したら、置ける列が1つならそこへ置く。いくつもあれば選びなおす
        if (this.picked?.card === card) {
            const dests = this.destinations();
            if (dests.length === 1) return this.send({ type: 'place', card, slot: dests[0] });
            this.picked = null;
        } else {
            music.play('select');
            this.picked = { card };
        }
        this.renderBoard();
        this.renderHand();
        this.renderActions();
    }

    tapPile(slot) {
        if (!this.canPlay()) return;
        const picked = this.picked;
        if (picked && this.destinations().includes(slot)) {
            return this.send(picked.card ? { type: 'place', card: picked.card, slot } : { type: 'move', from: picked.pile, to: slot });
        }
        if (picked?.pile === slot) {
            this.picked = null;
        } else if (this.movablePiles().includes(slot)) {
            music.play('select');
            this.picked = { pile: slot };
        } else {
            music.play('error');
            this.toast(picked?.card ? this.illegalSlot(picked.card, slot) : this.illegalPile(slot));
            return;
        }
        this.renderBoard();
        this.renderHand();
        this.renderActions();
    }

    send(command) {
        this.picked = null;
        this.controller?.send(command);
    }

    // 置けない理由（ルールの言葉で短く）
    illegalCard(card) {
        if (isKing(card)) return 'K は、空いている角にだけ置けます';
        return '続けて置ける列がありません（色が違い、1つ小さい札）';
    }

    illegalSlot(card, slot) {
        const pile = this.view.piles[slot];
        if (pile.length === 0) return isCorner(slot) ? '角には K だけ置けます' : '辺の空きに K は置けません（K は角へ）';
        return isKing(card) ? 'K は、空いている角にだけ置けます' : '色が違い、数字が1つ小さい札だけ続けて置けます';
    }

    illegalPile(slot) {
        const pile = this.view.piles[slot];
        if (pile.length === 0) return '札を選んでから、置く列を押します';
        if (isCorner(slot)) return '角の列（K から始まる列）は動かせません';
        return 'この列を続けられる先がありません';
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

    // イベントの状態に、自分の手札などを足す
    withState(event, change = {}) {
        return { ...structuredClone(event.state), you: this.view.you, hand: event.hand, moves: [], winners: [], ...change };
    }

    // イベントを display に当てて描く。次までの間（ミリ秒）を返す。null なら止める
    step(event) {
        const you = this.view.you;
        this.playSound(event);
        switch (event.type) {
        case 'deal':
            this.display = this.withState(event);
            this.picked = null;
            this.render();
            this.dealIn();
            return STEP_MS.deal;
        case 'draw': {
            const from = rectOf($('#deck-pile'));
            this.display = this.withState(event);
            this.render();
            if (event.seat === you) {
                const target = $(`#hand .card[data-card="${event.card}"]`);
                fly(cardHtml(event.card), from, rectOf(target), { hide: target, size: rectOf(target) });
            } else {
                const to = this.chipEl(event.seat);
                fly(backHtml(), from, rectOf(to), { size: from && { width: from.width * .7, height: from.height * .7 } });
            }
            return STEP_MS.draw;
        }
        case 'place': {
            const from = event.seat === you ? rectOf($(`#hand .card[data-card="${event.card}"]`)) : rectOf(this.chipEl(event.seat));
            this.display = this.withState(event);
            this.render();
            const target = $(`.pile[data-slot="${event.slot}"] .card.top`);
            fly(cardHtml(event.card), from, rectOf(target), { hide: target, size: rectOf(target) });
            return STEP_MS.place;
        }
        case 'move': {
            const from = rectOf($(`.pile[data-slot="${event.from}"] .card.top`));
            this.display = this.withState(event);
            this.render();
            const pile = $(`.pile[data-slot="${event.to}"]`);
            const target = pile?.querySelector('.card.top');
            const base = pile?.querySelector('.card.base');
            if (target && from) fly(cardHtml(target.dataset.card), from, rectOf(target), { hide: target, size: rectOf(target) });
            this.bump(base ?? pile);
            return STEP_MS.move;
        }
        case 'pass':
            this.display = this.withState(event);
            this.render();
            return STEP_MS.pass;
        case 'roundEnd':
            this.display = this.withState(event);
            this.render();
            this.showRoundResult(event);
            this.paused = true;
            return null;
        case 'end':
            this.display = this.withState(event, { winners: event.winners });
            this.render();
            this.showResult(event);
            return null;
        default:
            return 0;
        }
    }

    // 出来事の音。自分の操作は置く音、ほかの人の操作は notify
    playSound(event) {
        const you = this.view.you;
        switch (event.type) {
        case 'deal': return music.play('shuffle');
        case 'draw': return event.seat === you ? music.play('draw') : undefined;
        case 'place': return music.play(event.seat === you ? 'place' : 'notify');
        case 'move': return music.play('capture');
        case 'roundEnd': return music.play(event.winner === you ? 'gain' : event.winner === null ? 'notify' : 'pay');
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
        this.picked = command.type === 'place' ? { card: command.card } : command.type === 'move' ? { pile: command.from } : null;
        this.render();
    }

    // おすすめの札・列・ボタンに .recommended を付ける。盤面が進んだら消す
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
        const { command } = hint;
        const mark = (selector) => $(selector)?.classList.add('recommended');
        if (command.type === 'place') {
            mark(`#hand .card[data-card="${command.card}"]`);
            mark(`.pile[data-slot="${command.slot}"]`);
        } else if (command.type === 'move') {
            mark(`.pile[data-slot="${command.from}"]`);
            mark(`.pile[data-slot="${command.to}"]`);
        } else {
            mark('#actions [data-act="end"]');
        }
    }

    // 席の名前の欄（自分も含む）
    chipEl(seat) {
        return $(`.pchip[data-seat="${seat}"]`);
    }

    nameOf(seat) {
        return seat === this.view.you ? 'あなた' : this.view.players[seat].name;
    }

    // 配った手札を、左から順に置く
    dealIn() {
        if (reducedMotion()) return;
        document.querySelectorAll('#hand .card').forEach((el, i) => {
            el.animate([{ transform: 'translateY(-30px)', opacity: 0 }, { transform: 'none', opacity: 1 }],
                { duration: Motion.ms(260), delay: Motion.ms(i * 40), easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' });
        });
    }

    bump(el) {
        if (!el || reducedMotion()) return;
        el.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.08)', offset: 0.4 }, { transform: 'scale(1)' }], { duration: Motion.ms(360), delay: Motion.ms(300) });
    }

    // 再生が終わったあと：選んでいたものを、今できることに合わせる。終わっていれば結果を出す
    afterIdle() {
        const picked = this.picked;
        const valid = this.canPlay() && picked && (picked.card ? this.view.hand.includes(picked.card) && this.destinations().length > 0
            : this.movablePiles().includes(picked.pile));
        if (!valid) this.picked = null;
        this.renderBoard();
        this.renderHand();
        this.renderActions();
        // 自分が操作できるようになったら知らせる
        const canAct = this.canPlay();
        if (canAct && !this.couldAct) music.play('turn', { delay: 0.15 });
        this.couldAct = canAct;
        if (this.view.phase === 'end' && !$('#result').open) this.showResult({ scores: this.view.scores, winners: this.view.winners });
    }

    // ---- 描く ----

    render() {
        if (!this.display) return;
        this.renderTop();
        this.renderPlayers();
        this.renderBoard();
        this.renderHand();
        this.renderActions();
    }

    renderTop() {
        const d = this.display;
        $('#round-info').innerHTML = d.phase === 'end' ? '結果' : `第${d.round}<span class="dir">/${d.rounds}回</span>`;
    }

    // 席ごとの欄：名前・手札の枚数・得点。いま番の人を光らせる
    renderPlayers() {
        const d = this.display;
        const you = this.view.you;
        const order = d.players.map((_, i) => (you + i) % d.players.length);
        $('#players').dataset.count = d.players.length;
        $('#players').innerHTML = order.map(seat => {
            const p = d.players[seat];
            const active = d.phase === 'play' && d.turn === seat;
            const thinking = active && seat !== you ? '<span class="thinking" aria-label="考えています"><i></i><i></i><i></i></span>' : '';
            return `<div class="pchip ${active ? 'active' : ''} ${seat === you ? 'mine' : ''}" data-seat="${seat}">
                <div class="p-head"><span class="p-name">${escapeHtml(seat === you ? 'あなた' : p.name)}</span>${thinking}</div>
                <div class="p-sub"><span class="p-count">${backHtml('tiny')}<b>${p.count}</b></span><span class="p-score"><b>${d.scores[seat]}</b>点</span></div>
            </div>`;
        }).join('');
    }

    // 盤：8つの列と、真ん中の山札。選んだものを置ける列は光らせる
    renderBoard() {
        const d = this.display;
        if (!d) return;
        const playing = this.canPlay();
        const dests = playing ? this.destinations() : [];
        const movable = playing && !this.picked ? this.movablePiles() : [];
        const pickedPile = playing && this.picked && this.picked.pile !== undefined ? this.picked.pile : null;
        const center = `<div id="deck-pile" class="deck ${d.deckCount === 0 ? 'empty' : ''}" aria-label="山札 ${d.deckCount}枚">${d.deckCount > 0 ? backHtml('deck-card') : ''}<span class="deck-count"><b>${d.deckCount}</b>枚</span><span class="deck-label">山札</span></div>`;
        $('#board').innerHTML = boardHtml(d.piles, {
            center,
            clsOf: (slot) => [dests.includes(slot) ? 'target' : '', movable.includes(slot) ? 'movable' : '', pickedPile === slot ? 'picked' : ''].join(' ')
        });
        $('#board').className = `board ${playing ? 'playable' : ''}`;
        this.markHint();
    }

    renderHand() {
        const d = this.display;
        if (!d) return;
        const playing = this.canPlay();
        const usable = playing ? new Set(this.view.moves.filter(m => m.type === 'place').map(m => m.card)) : null;
        $('#hand').className = `hand ${playing ? 'playable' : ''}`;
        // 重なった札の見える幅が 24px を割るときは、札を小さくして段に分ける
        const width = $('#hand').clientWidth || 340;
        const many = d.hand.length > Math.floor((width - Math.min(60, width / 5.2)) / 24) + 1;
        if (many) $('#hand').className += ' many';
        const per = many ? Math.floor((width - 44) / 24) + 1 : d.hand.length;
        const rows = many ? Math.ceil(d.hand.length / per) : 1;
        const size = Math.ceil(d.hand.length / rows);
        const cardOf = (card) => {
            const cls = [usable && !usable.has(card) ? 'disabled' : '', this.picked?.card === card ? 'picked' : ''].join(' ');
            return cardHtml(card, { cls, attrs: playing ? 'role="button"' : '' });
        };
        $('#hand').innerHTML = Array.from({ length: rows }, (_, r) => `<div class="hand-row" style="--n:${Math.max(size, 2)}">${d.hand.slice(r * size, (r + 1) * size).map(cardOf).join('')}</div>`).join('');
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
        const row = (label, buttons = '') => `<div class="act-label">${label}</div><div class="act-buttons">${buttons}</div>`;
        let html = '';
        if (this.canPlay()) {
            const picked = this.picked;
            const hasMoves = view.moves.length > 0;
            const end = `<button class="btn ${hasMoves ? 'secondary' : 'primary'}" data-act="end">番を終える</button>`;
            if (picked?.card) html = row(`${cardHtml(picked.card, { cls: 'tiny' })}<span>置く列を選びます</span>`, `<button class="btn secondary" data-act="cancel">やめる</button>${end}`);
            else if (picked) html = row(`<span>${SLOT_NAMES[picked.pile]}の列をつなげる先を選びます</span>`, `<button class="btn secondary" data-act="cancel">やめる</button>${end}`);
            else html = row(hasMoves ? '札か、動かす列を選びます' : '出せる札はありません', end);
        } else if (this.idle() && view.phase !== 'end') {
            html = row(`<span class="muted">${escapeHtml(this.nameOf(view.turn))}の番</span>`);
        }
        $('#actions').innerHTML = html;
        this.markHint();
    }

    // ---- ダイアログ ----

    showRoundResult(event) {
        const you = this.view.you;
        const players = this.view.players;
        $('#round-title').textContent = `第${event.round}回の結果`;
        let kind;
        if (event.winner === null) kind = '行き詰まりで、引き分けです（点は動きません）';
        else if (event.reason === 'stuck') kind = `行き詰まり。残りが一番少ない${escapeHtml(this.nameOf(event.winner))}が <b>${event.gains[event.winner]}</b> 点`;
        else kind = `${escapeHtml(this.nameOf(event.winner))}が出し切って <b>${event.gains[event.winner]}</b> 点`;
        $('#round-summary').innerHTML = `<div class="kind ${event.winner === you ? 'good' : event.winner === null ? '' : 'bad'}">${kind}</div>
            <div class="muted">残りの札の点数（A=1・J=11・Q=12・K=13）</div>`;
        const order = players.map((_, seat) => seat).sort((a, b) => event.scores[b] - event.scores[a] || a - b);
        $('#round-list').innerHTML = order.map(seat => `<li class="${seat === you ? 'mine' : ''} ${seat === event.winner ? 'winner' : ''}">
            <span class="r-name">${escapeHtml(this.nameOf(seat))}</span>
            <span class="r-left">残り ${event.points[seat]}点</span>
            <span class="r-plus">${event.gains[seat] > 0 ? `+${event.gains[seat]}` : ''}</span>
            <b class="r-score">${event.scores[seat]}</b></li>`).join('');
        $('#round-goal').textContent = event.round >= this.view.rounds ? '最後の回でした' : `全${this.view.rounds}回の合計で勝負します`;
        $('#next-round').textContent = event.round >= this.view.rounds ? '結果へ' : '次の回へ';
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
        const you = this.view.you;
        const players = this.view.players;
        const rank = (seat) => 1 + scores.filter(v => v > scores[seat]).length;
        $('#result-title').textContent = you === null ? (winners.length === players.length ? '引き分け' : `${winners.map(seat => players[seat].name).join('と')}の勝ち`)
            : !winners.includes(you) ? `あなたは${rank(you)}位`
            : winners.length === 1 ? 'あなたの勝ち' : winners.length === players.length ? '引き分け' : '同点で勝ち';
        const order = players.map((_, seat) => seat).sort((a, b) => scores[b] - scores[a] || a - b);
        $('#result-list').innerHTML = order.map(seat => `<li class="${winners.includes(seat) ? 'winner' : ''} ${seat === you ? 'mine' : ''}">
            <span class="r-rank">${rank(seat)}位</span>
            <span class="r-name">${escapeHtml(this.nameOf(seat))}</span>
            <b class="r-score">${scores[seat]}</b></li>`).join('');
        $('#result').showModal();
    }

    showLog() {
        $('#log').innerHTML = (this.view?.logs ?? []).map(line => `<li>${escapeHtml(line)}</li>`).join('');
        $('#log-dialog').showModal();
        $('#log').scrollTop = $('#log').scrollHeight;
    }

    toast(message) {
        const el = $('#toast');
        el.textContent = message;
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 1800);
    }
}
