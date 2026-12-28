/**
 * 画面（タイトル・ゲーム・結果・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 届いたイベントを順に再生して見せる（各イベントには、その時点の全員に見せてよい状態と、自分の手札が付いている）
 * 盤面は、上に相手の席、真ん中に山札と場札、下に自分の手札
 */

import { MIN_PLAYERS, MAX_PLAYERS, matchesOn, isFace, sortCards, cardName } from './game.js';
import { LEVELS, normalizeLevel, suggest } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { renderHelpPictures as renderScenes } from './help-pictures.js';
import { symbolsSvg, cardHtml, backHtml } from './art.js';
import { fly, rectOf, reducedMotion } from './animator.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#setup'));

const GAME = 'picture-cards';
const SETTINGS_KEY = 'picture-cards.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3'];
// 再生の間（ミリ秒）
const STEP_MS = { deal: 550, place: 480, take: 900, draw: 480, sweep: 700 };
const MAX_ROW = 7; // 手札の1段に並べる最大の枚数（それより多いときは2段にする）

const PICK_GUARD_MS = 450; // 選んだ直後の続けざまの2回目は、出さない
const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = loadJson(key, {});
        const players = Number(saved.players);
        return {
            level: normalizeLevel(saved.level),
            players: players >= MIN_PLAYERS && players <= MAX_PLAYERS ? players : 3
        };
    } catch {
        return { level: 'normal', players: 3 };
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
        this.lastSeq = 0;
        this.picked = null;     // 出すために選んだ手札
        this.logLines = [];
        this.logSeen = 0;
        this.target = null;     // 取る場札（取れる場札が1枚に決まるときは、それ）
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: '絵札とり',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 700,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [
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
        this.target = null;
        this.queue = [];
        this.logLines = [];
        this.logSeen = 0;
        this.view = this.controller.getView();
        this.collectLogs();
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
        const { players: count, level } = this.settings;
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, ...CPU_NAMES.slice(0, count - 1).map(name => ({ name, isCPU: true }))];
        this.startGame({ players, options: {}, level });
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
        this.timer = null;
        ['#result', '#log-dialog', '#captured-dialog'].forEach(id => { if ($(id).open) $(id).close(); });
    }

    // ---- 固定の部品 ----

    bindStatic() {
        $('#setup').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-key]');
            if (!button) return;
            const { key, value } = button.dataset;
            this.settings[key] = key === 'players' ? Number(value) : value;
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
        $('#open-log').addEventListener('click', () => this.showLog());
        ['#opps', '#me'].forEach(id => {
            const open = (event) => {
                const el = event.target.closest('[data-seat]');
                if (el) this.showCaptured(Number(el.dataset.seat));
            };
            $(id).addEventListener('click', open);
            $(id).addEventListener('keydown', (event) => {
                if (event.key !== 'Enter' && event.key !== ' ') return;
                event.preventDefault();
                open(event);
            });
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
            if (card) this.pickCard(card.dataset.card, event);
        });
        $('#field').addEventListener('click', (event) => {
            const card = event.target.closest('.card[data-card]');
            if (card) this.pickTarget(card.dataset.card);
        });
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (!button || button.disabled) return;
            if (button.dataset.act === 'play' && this.canPlay() && this.picked) this.playPicked();
        });

        // 長押しでメニューが出ないようにする
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    renderSetup() {
        const s = this.settings;
        const rows = [
            ['level', 'CPU', Object.entries(LEVELS).map(([value, label]) => [value, label, value === s.level])],
            ['players', '人数', Array.from({ length: MAX_PLAYERS - MIN_PLAYERS + 1 }, (_, i) => MIN_PLAYERS + i).map(n => [String(n), `${n}人`, n === s.players])]
        ];
        $('#setup').innerHTML = rows.map(([key, label, items]) => `<div class="row"><span class="row-label">${label}</span>
            <div class="segment" role="radiogroup" aria-label="${label}">${items.map(([value, text, on]) =>
        `<button type="button" data-key="${key}" data-value="${value}" role="radio" aria-checked="${on}" class="${on ? 'on' : ''}">${text}</button>`).join('')}</div></div>`).join('');
    }

    renderTitleArt() {
        $('#title-art').innerHTML = ['AS', 'KH', 'QD', 'JC', 'TS'].map((card, i) => cardHtml(card, { cls: `fan fan-${i}` })).join('');
    }

    renderHelpPictures() {
        renderScenes($('#help'));
    }

    // ---- 操作 ----

    idle() {
        return this.queue.length === 0 && this.timer === null && !this.stepping;
    }

    canPlay() {
        const view = this.view;
        return !!view && this.idle() && view.phase === 'play' && view.turn === view.you;
    }

    // 選んだ手札で取れる場札
    targetsOf(card) {
        return card ? matchesOn(this.view.field, card) : [];
    }

    pickCard(card, event) {
        if (!this.canPlay() || !this.view.hand.includes(card)) return;
        // 選んだ札をもう一度押したら出す（取る札が決まっているとき）
        if (this.picked === card && this.target !== null || this.picked === card && this.targetsOf(card).length === 0) {
            if (event?.detail > 0 && performance.now() < this.pickGuardUntil) return; // 二度押しで、そのまま出さない
            return this.playPicked();
        }
        music.play('select');
        this.setPicked(card);
        this.pickGuardUntil = performance.now() + PICK_GUARD_MS;
        this.renderAll();
    }

    setPicked(card) {
        this.picked = card;
        const targets = this.targetsOf(card);
        this.target = targets.length === 1 ? targets[0] : null;
    }

    // 取れる場札を押して、取る札を決める。選んだ手札があれば、そのまま出す
    pickTarget(card) {
        if (!this.canPlay() || !this.picked) return;
        if (!this.targetsOf(this.picked).includes(card)) {
            music.play('error');
            this.toast(this.targetsOf(this.picked).length ? '光っている札から取ります' : 'この札で取れる場札はありません');
            return;
        }
        this.target = card;
        this.playPicked();
    }

    playPicked() {
        const card = this.picked;
        const targets = this.targetsOf(card);
        const target = targets.length === 0 ? null : this.target;
        if (targets.length > 0 && target === null) return;
        this.picked = null;
        this.target = null;
        this.controller?.send({ type: 'play', card, target });
    }

    // ---- 再生 ----

    onUpdate() {
        if (!this.controller) return;
        this.view = this.controller.getView();
        this.collectLogs();
        this.recordLocalResult(this.view); // 勝敗は、結果の窓を待たずに記録する（窓が出る前に戻っても残る）
        const fresh = this.view.events.filter(e => e.seq > this.lastSeq);
        this.lastSeq = this.view.events.at(-1)?.seq ?? this.lastSeq;
        this.queue.push(...fresh);
        if (this.timer === null) this.pump();
    }

    // 記録は、届いた分を足していく（オンラインでは、前に届いた分は送られてこない）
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
        if (delay === null) return;
        const wait = delay;
        if (wait === 0) return this.pump();
        Motion.read(delay);
        this.timer = setTimeout(() => this.pump(), wait);
    }

    fromView(view) {
        return { ...structuredClone(view), received: this.display?.received ?? [] };
    }

    // イベントの状態に、画面で追いかける自分の手札などを足す
    withState(event, change = {}) {
        return { ...structuredClone(event.state), you: this.view.you, hand: event.hand ?? this.display.hand, received: this.display.received ?? [], ...change };
    }

    // 山札のあたり
    deckRect() {
        return rectOf($('#stock .card')) ?? rectOf($('#table'));
    }

    // イベントを display に当てて描く。次までの間（ミリ秒）を返す。null なら止める
    step(event) {
        const you = this.view.you;
        this.playSound(event);
        switch (event.type) {
        case 'deal':
            this.display = this.withState(event, { received: [] });
            this.picked = null;
            this.target = null;
            this.render();
            this.dealIn();
            return STEP_MS.deal;
        case 'play': {
            const handCard = event.seat === you ? $(`#hand .card[data-card="${event.card}"]`) : null;
            const from = handCard ? rectOf(handCard) : rectOf(this.seatEl(event.seat));
            const took = event.took[0] ?? null;
            const targetRect = took ? rectOf($(`#field .card[data-card="${took}"]`)) : null;
            this.display = this.withState(event, { received: [] });
            this.render();
            if (took) {
                // 出した札を取る場札へ重ね、続けて2枚を取った人へ集める
                const seatRect = rectOf(this.seatEl(event.seat));
                fly(cardHtml(event.card), from, targetRect, { size: targetRect });
                fly(cardHtml(event.card), targetRect, seatRect, { delay: 440 });
                fly(cardHtml(took), targetRect, seatRect, { delay: 440 });
                this.bump(this.seatEl(event.seat));
                return STEP_MS.take;
            }
            const target = $(`#field .card[data-card="${event.card}"]`);
            fly(cardHtml(event.card), from, rectOf(target), { hide: target, size: rectOf(target) });
            return STEP_MS.place;
        }
        case 'draw': {
            const received = event.seat === you ? [event.card] : [];
            this.display = this.withState(event, { received });
            this.render();
            const from = this.deckRect();
            if (event.seat === you) {
                const target = $(`#hand .card[data-card="${event.card}"]`);
                fly(cardHtml(event.card), from, rectOf(target), { hide: target, size: rectOf(target) });
            } else {
                fly(backHtml(), from, rectOf(this.seatEl(event.seat)));
            }
            return STEP_MS.draw;
        }
        case 'sweep': {
            const rects = [...document.querySelectorAll('#field .card')].map(el => ({ card: el.dataset.card, rect: rectOf(el) }));
            this.display = this.withState(event, { received: [] });
            this.render();
            const to = rectOf(this.seatEl(event.seat));
            rects.forEach(({ card, rect }, i) => fly(cardHtml(card), rect, to, { delay: i * 40 }));
            this.bump(this.seatEl(event.seat));
            return STEP_MS.sweep;
        }
        case 'end':
            this.display = this.withState(event);
            this.render();
            this.showResult(event);
            return null;
        default:
            return 0;
        }
    }

    // 出来事の音。自分の札は置く、ほかの人の札は notify
    playSound(event) {
        const you = this.view.you;
        switch (event.type) {
        case 'deal': return music.play('shuffle');
        case 'play': return event.took.length ? music.play(event.seat === you ? 'capture' : 'notify') : music.play(event.seat === you ? 'place' : 'notify');
        case 'draw': return music.play('draw');
        case 'sweep': return music.play('capture');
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
        this.picked = command.card;
        this.target = command.target;
        this.renderAll();
    }

    // おすすめの手札・取る札・ボタンに .recommended を付ける。盤面が進んだら消す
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
        $(`#hand .card[data-card="${c.card}"]`)?.classList.add('recommended');
        if (c.target) $(`#field .card[data-card="${c.target}"]`)?.classList.add('recommended');
        $('#actions [data-act="play"]')?.classList.add('recommended');
    }

    // 席の要素（自分は自分の欄）
    seatEl(seat) {
        return seat === this.view.you ? $('#me') : $(`.seat[data-seat="${seat}"]`);
    }

    // 配った手札を、左から順に置く
    dealIn() {
        if (reducedMotion()) return;
        document.querySelectorAll('#hand .card, #field .card').forEach((el, i) => {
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
        if (!this.canPlay() || !this.view.hand.includes(this.picked)) {
            this.picked = null;
            this.target = null;
        }
        this.renderAll();
        // 自分が操作できるようになったら知らせる
        const canAct = this.canPlay();
        if (canAct && !this.couldAct) music.play('turn', { delay: 0.15 });
        this.couldAct = canAct;
        if (this.view.phase === 'end' && !$('#result').open) this.showResult({ scores: this.view.players.map(p => p.score), winners: this.view.winners });
    }

    // ---- 描く ----

    render() {
        if (!this.display) return;
        this.renderTop();
        this.renderSeats();
        this.renderBoard();
        this.renderMe();
        this.renderAll();
    }

    // 手札・ボタンの描き直し
    renderAll() {
        if (!this.display) return;
        this.renderField();
        this.renderHand();
        this.renderActions();
    }

    renderTop() {
        const d = this.display;
        $('#round-info').innerHTML = d.phase === 'end' ? '結果' : `山札 ${d.stock}`;
    }

    // 手札の枚数・取り札の枚数
    countHtml(p) {
        return `<span class="cards-n" title="手札の枚数"><i class="mini-card" aria-hidden="true"></i><b>${p.count}</b></span>`
            + `<span class="cap-n" title="取り札の枚数（うち絵札）">取${p.captured.length}<em>絵${p.captured.filter(isFace).length}</em></span>`;
    }

    renderSeats() {
        const d = this.display;
        $('#table').dataset.n = String(d.players.length);
        // 自分の次の席から、時計回りに並べる
        const n = d.players.length;
        const order = Array.from({ length: n - 1 }, (_, i) => (this.view.you + 1 + i) % n);
        $('#opps').innerHTML = order.map(id => {
            const p = d.players[id];
            const active = d.phase === 'play' && d.turn === p.id;
            const status = active ? '<span class="thinking" aria-label="考えています"><i></i><i></i><i></i></span>' : '';
            return `<div class="seat ${active ? 'active' : ''}" data-seat="${p.id}" role="button" tabindex="0" aria-label="${escapeHtml(p.name)}の取り札を見る">
                <div class="s-head"><span class="s-name">${escapeHtml(p.name)}</span>${status}</div>
                <div class="s-score"><span class="total" title="取り札の点">${p.score}</span>${this.countHtml(p)}</div></div>`;
        }).join('');
    }

    // 山札と、場札の入れ物
    renderBoard() {
        const d = this.display;
        $('#stock').innerHTML = d.stock > 0 ? `${backHtml()}<b>${d.stock}</b>` : '<span class="stock-empty">なし</span>';
    }

    renderField() {
        const d = this.display;
        const field = $('#field');
        const picked = this.canPlay() ? this.picked : null;
        const targets = picked ? this.targetsOf(picked) : [];
        // 札が多いときは、1段に並べる枚数を増やして小さくする（最大2段）
        field.style.setProperty('--cols', String(Math.max(5, Math.ceil(d.field.length / 2))));
        field.innerHTML = d.field.map(card => {
            const cls = [targets.includes(card) ? 'target' : '', picked && !targets.includes(card) ? 'dim' : '', card === this.target ? 'picked' : ''].join(' ');
            return cardHtml(card, { cls, attrs: targets.includes(card) ? 'role="button"' : '' });
        }).join('') || '<span class="field-empty">場に札はありません</span>';
    }

    renderMe() {
        const d = this.display;
        const me = d.players[this.view.you];
        const active = d.phase === 'play' && d.turn === me.id;
        $('#me').className = `me ${active ? 'active' : ''}`;
        Object.entries({ 'data-seat': me.id, role: 'button', tabindex: 0, 'aria-label': '自分の取り札を見る' }).forEach(([k, v]) => $('#me').setAttribute(k, v));
        $('#me').innerHTML = `<span class="me-name">${escapeHtml(me.name)}</span>
            <span class="s-score"><span class="total" title="取り札の点">${me.score}</span>${this.countHtml(me)}</span>`;
    }

    renderHand() {
        const d = this.display;
        if (!d) return;
        const playing = this.canPlay();
        const hand = d.hand;
        const rows = hand.length > MAX_ROW ? 2 : 1;
        const cols = Math.max(1, Math.ceil(hand.length / rows));
        const rowHtml = (cards) => `<div class="hand-row">${cards.map(card => {
            const cls = [card === this.picked ? 'picked' : '', (d.received ?? []).includes(card) ? 'received' : ''].join(' ');
            return cardHtml(card, { cls, attrs: playing ? 'role="button"' : '' });
        }).join('')}</div>`;
        $('#hand').className = `hand ${playing ? 'playable' : ''}`;
        $('#hand').style.setProperty('--cols', Math.max(cols, 5));
        $('#hand').innerHTML = Array.from({ length: rows }, (_, i) => rowHtml(hand.slice(i * cols, (i + 1) * cols))).join('');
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
        if (this.canPlay()) {
            if (this.picked) {
                const targets = this.targetsOf(this.picked);
                const needTarget = targets.length > 1 && this.target === null;
                const label = targets.length === 0 ? '場に置く' : needTarget ? '取る札を選ぶ' : '取る';
                html = `${cardHtml(this.picked, { cls: 'tiny' })}<button class="btn primary" data-act="play" ${needTarget ? 'disabled' : ''}>${label}</button>`;
            } else {
                html = '<span class="act-label muted">出す札を選ぶ</span><button class="btn primary" data-act="play" disabled>出す</button>';
            }
        } else if (this.idle() && view.phase === 'play') {
            html = `<span class="act-label muted">${escapeHtml(view.players[view.turn].name)}の番</span>`;
        }
        $('#actions').innerHTML = html;
        this.markHint();
    }

    // ---- ダイアログ ----

    showLog() {
        $('#log').innerHTML = this.logLines.map(line => `<li>${escapeHtml(line)}</li>`).join('');
        $('#log-dialog').showModal();
        $('#log').scrollTop = $('#log').scrollHeight;
    }

    // 取り札は全員に見せてよい（画面に描いている状態のものを使う）
    showCaptured(seat) {
        const p = this.display?.players[seat];
        if (!p) return;
        $('#captured-title').textContent = `${p.name}の取り札（${p.captured.length}枚・${p.score}点）`;
        $('#captured').innerHTML = sortCards(p.captured).map(card => cardHtml(card, { cls: 'tiny', attrs: `aria-label="${cardName(card)}"` })).join('')
            || '<span class="muted">まだありません</span>';
        $('#captured-dialog').showModal();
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
        this.recordLocalResult(this.view);
        if ($('#result').open || this.resultClosed) return;
        const players = this.view.players;
        const you = this.view.you;
        const youWon = winners.includes(you);
        $('#result-title').textContent = youWon ? (winners.length > 1 ? (winners.length === players.length ? '引き分け' : '同点で勝ち') : 'あなたの勝ち') : `${winners.map(id => players[id].name).join('と')}の勝ち`;
        const order = [...players.keys()].sort((a, b) => scores[b] - scores[a] || a - b);
        $('#result-list').innerHTML = order.map(seat => `<li class="${winners.includes(seat) ? 'winner' : ''} ${seat === you ? 'mine' : ''}">
            <span class="r-name">${escapeHtml(players[seat].name)}</span>
            <span class="r-hand">${players[seat].captured.length}枚（絵札${players[seat].captured.filter(isFace).length}枚）</span>
            <b class="r-score">${scores[seat]}</b></li>`).join('');
        // 終わりに場に残っていた札が、だれに渡ったか
        const sweep = this.view.events.findLast(event => event.type === 'sweep');
        $('#result-note').hidden = !sweep;
        $('#result-note').textContent = sweep ? `場の残り${sweep.cards.length}枚は${players[sweep.seat].name}へ` : '';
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
