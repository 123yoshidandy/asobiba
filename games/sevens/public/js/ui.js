/**
 * 画面（タイトル・ゲーム・結果・履歴・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 届いたイベントを順に再生して見せる（各イベントには、その時点の全員に見せてよい状態と、自分の手札が付いている）
 * 場は、スートごとの4段に A〜K の13列。ほかの人の席は上に横に並べ、自分の手札は下に置く
 */

import { SUITS, JOKER, PASS_CHOICES, normalizePasses, cardOf, isJoker, openSlots, cardText } from './game.js';
import { LEVELS, normalizeLevel, suggestFromView } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { isResting } from './game-view.js';
import { renderHelpPictures } from './help-pictures.js';
import { symbolsSvg, cardHtml, slotHtml, backHtml } from './art.js';
import { fly, rectOf, reducedMotion } from './animator.js';
import * as Motion from './motion/motion.js';
import { RoundRecap } from './round-recap.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'sevens';
const SETTINGS_KEY = 'sevens.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3'];
const COUNTS = { 3: '3人', 4: '4人' };
const ON_OFF = { off: 'なし', on: 'あり' };
// 再生の間（ミリ秒）
const STEP_MS = { deal: 650, play: 420, joker: 950, pass: 650, out: 1200, finish: 800 };
// 1段に並べる手札の枚数（これを超えたら2段）
const HAND_ROW = 9;
const RESTING_STEP_MS = 200;   // 人が上がるか脱落したあとの、ほかの人の手を見せる間

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = loadJson(key, {});
        return { count: saved.count === 3 ? 3 : 4, level: normalizeLevel(saved.level), joker: !!saved.joker, tunnel: !!saved.tunnel, passes: normalizePasses(saved.passes) };
    } catch {
        return { count: 4, level: 'normal', joker: false, tunnel: false, passes: normalizePasses() };
    }
}

function saveSettings(settings) {
    saveJson(SETTINGS_KEY, settings);
}

const PASSES = Object.fromEntries(PASS_CHOICES.map(n => [n, `${n}回`]));
const onOff = (options) => Object.entries(options).map(([value, label]) => ({ value, label }));

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.display = null;    // 画面に描いている状態（再生の途中ではビューより遅れている）
        this.queue = [];        // まだ再生していないイベント
        this.timer = null;
        this.lastSeq = 0;
        this.picked = null;     // 出すために選んだ札
        this.hint = null;
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: '七並べ',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 900,
            minPlayers: 3,
            maxPlayers: 4,
            settings: [
                { key: 'level', label: 'CPU の強さ', options: onOff(LEVELS) },
                { key: 'joker', label: 'ジョーカー', options: onOff(ON_OFF) },
                { key: 'tunnel', label: 'トンネル', options: onOff(ON_OFF) },
                { key: 'passes', label: 'パスの回数', options: onOff(PASSES) }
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
        this.recap = new RoundRecap({ key: `${GAME}.recap`, anchor: () => $('#seats'), dialog: $('#log-dialog'), open: () => this.showLog() });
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
        this.recap.reset();
        this.hint = null;
        this.picked = null;
        this.queue = [];
        this.couldAct = false;
        this.resultShown = false;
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
        const { count, level, joker, tunnel, passes } = this.settings;
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, ...CPU_NAMES.slice(0, count - 1).map(name => ({ name, isCPU: true }))];
        this.startGame({ players, options: { joker, tunnel, passes }, level });
    }

    stopGame() {
        this.controller?.stop();
        this.controller = null;
        this.recap.reset();
        clearTimeout(this.timer);
        this.timer = null;
        ['#result', '#log-dialog'].forEach(id => { if ($(id).open) $(id).close(); });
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
        choose('#count', 'count', Number);
        choose('#level', 'level', normalizeLevel);
        choose('#joker', 'joker', value => value === 'on');
        choose('#tunnel', 'tunnel', value => value === 'on');
        choose('#passes', 'passes', normalizePasses);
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
        $('#again').addEventListener('click', () => this.playAgain());
        $('#result-board').addEventListener('click', () => $('#result').close());
        $('#result-home').addEventListener('click', () => (this.controller?.isOnline ? this.online.leave() : this.showTitle()));
        $('#home').addEventListener('click', () => this.goHome());
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());
        $('#open-log').addEventListener('click', () => this.showLog());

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
            if (card) this.pickCard(card.dataset.card);
        });
        $('#board').addEventListener('click', (event) => {
            const slot = event.target.closest('.slot[data-slot]');
            if (slot) this.pickSlot(slot.dataset.slot);
        });
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (!button || button.disabled) return;
            // 終局のあと（盤を見ているとき）のボタン
            if (button.dataset.act === 'result') return this.showResult();
            if (button.dataset.act === 'again') return this.playAgain();
            if (!this.canAct()) return;
            if (button.dataset.act === 'pass') this.sendPass();
            if (button.dataset.act === 'play' && this.picked && !isJoker(this.picked)) this.playPicked();
        });

        // 長押しでメニューが出ないようにする
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    renderSetup() {
        const segment = (id, options, current) => {
            $(id).innerHTML = Object.entries(options).map(([value, label]) =>
                `<button data-value="${value}" ${id === '#level' ? `data-level="${value}"` : ''} role="radio" aria-checked="${value === String(current)}" class="${value === String(current) ? 'on' : ''}">${label}</button>`).join('');
        };
        segment('#count', COUNTS, this.settings.count);
        segment('#level', LEVELS, this.settings.level);
        segment('#joker', ON_OFF, this.settings.joker ? 'on' : 'off');
        segment('#tunnel', ON_OFF, this.settings.tunnel ? 'on' : 'off');
        segment('#passes', PASSES, this.settings.passes);
    }

    renderTitleArt() {
        $('#title-art').innerHTML = ['5S', '6S', '7S', '8S', '9S'].map((card, i) => cardHtml(card, { cls: `fan fan-${i}` })).join('');
    }

    // ---- 操作 ----

    playAgain() {
        if (!this.controller?.isOnline) return this.startSameGame();
        $('#result').close();
        this.online.rematch(); // ロビーを出し、ホストの「もう一度」で再戦する
    }

    // 端末内の「もう一度」：終わった対局を始めたときの設定で始める（タイトルの選びは変えない）
    startSameGame() {
        if (!loadStartSettings(START_KEY)) return this.newGame();
        const chosen = this.settings;
        this.settings = { ...chosen, ...loadSettings(START_KEY) };
        try {
            this.newGame();
        } finally {
            this.settings = chosen;
        }
    }

    idle() {
        return this.queue.length === 0 && this.timer === null && !this.stepping;
    }

    // 自分の番で、操作できるか
    canAct() {
        const view = this.view;
        return !!view && this.idle() && view.phase === 'play' && view.you !== null && view.turn === view.you;
    }

    pickCard(card) {
        if (!this.canAct()) return;
        const { legal } = this.view;
        if (isJoker(card)) {
            if (legal.joker.length === 0) {
                music.play('error');
                this.toast(this.view.hand.length === 1 ? 'ジョーカーでは上がれません' : 'ジョーカーを出せる場所がありません');
                return;
            }
            music.play(this.picked === JOKER ? 'cancel' : 'select');
            this.picked = this.picked === JOKER ? null : JOKER;
            if (this.picked) this.toast('光っている場所を押して、ジョーカーを出します');
            return this.renderPick();
        }
        if (!legal.cards.includes(card)) {
            music.play('error');
            this.toast('場の札とつながっていません');
            return;
        }
        // 選んだ札をもう一度押したら出す
        if (this.picked === card) return this.playPicked();
        music.play('select');
        this.picked = card;
        this.renderPick();
    }

    // 場の空いている場所を押す：ジョーカーを選んでいればそこに出す。その場所の札を持っていれば、選ぶ（もう一度で出す）
    pickSlot(slot) {
        if (!this.canAct()) return;
        const { legal } = this.view;
        if (this.picked === JOKER) {
            if (!legal.joker.includes(slot)) {
                music.play('error');
                this.toast(this.view.hand.includes(slot) ? '自分が持っている札の代わりには出せません' : 'そこには出せません');
                return;
            }
            this.picked = null;
            this.controller?.send({ type: 'joker', as: slot });
            return;
        }
        if (legal.cards.includes(slot)) this.pickCard(slot);
    }

    playPicked() {
        const card = this.picked;
        this.picked = null;
        this.controller?.send({ type: 'play', card });
    }

    sendPass() {
        this.picked = null;
        this.controller?.send({ type: 'pass' });
    }

    renderPick() {
        this.renderBoard();
        this.renderHand();
        this.renderActions();
    }

    // ---- 再生 ----

    onUpdate() {
        if (!this.controller) return;
        this.view = this.controller.getView();
        this.recordLocalResult(this.view); // 勝敗は、結果の窓を待たずに記録する（窓が出る前に戻っても残る）
        const fresh = this.view.events.filter(e => e.seq > this.lastSeq);
        this.lastSeq = this.view.events.at(-1)?.seq ?? this.lastSeq;
        this.queue.push(...fresh);
        if (this.timer === null) this.pump();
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
        // 端末の中の対局で、自分が上がるか脱落したあとは、ほかの人の手を早く送る
        const you = this.view.you;
        if (!this.controller.isOnline && event.seat !== you && isResting(this.display, you)) delay = Math.min(delay, RESTING_STEP_MS);
        const wait = delay;
        if (wait === 0) return this.pump();
        Motion.read(delay);
        this.timer = setTimeout(() => this.pump(), wait);
    }

    fromView(view) {
        return { ...structuredClone(view), says: null, fresh: [] };
    }

    // イベントの状態に、自分の手札と、席の吹き出し（says）・置かれたばかりの札（fresh）を足す
    withState(event, change = {}) {
        return { ...structuredClone(event.state), you: this.view.you, hand: event.hand ?? [], says: null, fresh: [], ...change };
    }

    // イベントを display に当てて描く。次までの間（ミリ秒）を返す。null なら止める
    step(event) {
        const you = this.view.you;
        const name = (seat) => (seat === you ? 'あなた' : this.view.players[seat].name);
        this.playSound(event);
        switch (event.type) {
        case 'deal':
            this.display = this.withState(event, { fresh: event.sevens.map(s => s.card) });
            this.render();
            this.dealIn();
            this.toast(`${name(event.first)}から始めます`);
            return STEP_MS.deal;
        case 'play': {
            const from = event.seat === you ? rectOf($(`#hand .card[data-card="${event.card}"]`)) : rectOf(this.seatEl(event.seat));
            this.display = this.withState(event, { fresh: [event.card] });
            this.render();
            this.flyToBoard(event.card, event.card, from);
            return STEP_MS.play;
        }
        case 'joker': {
            // ジョーカーが場所へ飛び、持っていた人の札が出て、ジョーカーはその人へ移る
            const from = event.seat === you ? rectOf($(`#hand .card[data-card="${JOKER}"]`)) : rectOf(this.seatEl(event.seat));
            const holderRect = event.holder === you ? rectOf($(`#hand .card[data-card="${event.card}"]`)) : rectOf(this.seatEl(event.holder));
            this.display = this.withState(event, { fresh: [event.card], says: { seat: event.holder, text: 'ジョーカーを引き取る' } });
            this.render();
            const target = $(`#board [data-card="${event.card}"]`);
            fly(cardHtml(JOKER), from, rectOf(target), { hide: target, size: rectOf(target) });
            fly(cardHtml(event.card), holderRect, rectOf(target), { delay: 380, size: rectOf(target) });
            fly(cardHtml(JOKER), rectOf(target), rectOf(event.holder === you ? $('#hand') : this.seatEl(event.holder)), { delay: 420, size: rectOf(target) });
            this.toast(`${name(event.seat)}がジョーカー → ${name(event.holder)}が ${cardText(event.card)} を出して引き取る`);
            return STEP_MS.joker;
        }
        case 'pass':
            this.display = this.withState(event, { says: { seat: event.seat, text: `パス（残り${event.left}）` } });
            this.render();
            return STEP_MS.pass;
        case 'out': {
            const from = rectOf(this.seatEl(event.seat));
            this.display = this.withState(event, { fresh: event.cards, says: { seat: event.seat, text: '脱落' } });
            this.render();
            event.cards.forEach((card, i) => this.flyToBoard(card, card, from, i * 45));
            this.toast(`${name(event.seat)}は脱落（パス切れで出せる札なし）。手札を場に並べます`);
            return STEP_MS.out;
        }
        case 'finish':
            this.display = this.withState(event, { says: { seat: event.seat, text: `${event.rank}位で上がり` } });
            this.render();
            this.bump(this.seatEl(event.seat));
            return STEP_MS.finish;
        case 'end':
            this.display = this.withState(event);
            this.stepping = false; // このあと描き直さないので、終局の「結果」「もう一度」はここで出す
            this.render();
            this.showResult();
            return null;
        default:
            return 0;
        }
    }

    flyToBoard(card, at, from, delay = 0) {
        const target = $(`#board [data-card="${at}"]`);
        fly(cardHtml(card), from, rectOf(target), { delay, hide: target, size: rectOf(target) });
    }

    // 出来事の音。自分の札は置く、ほかの人の手は notify
    playSound(event) {
        const you = this.view.you;
        const mine = event.seat === you;
        switch (event.type) {
        case 'deal': return music.play('shuffle');
        case 'play': return music.play(mine ? 'place' : 'notify');
        case 'joker': return music.play(mine ? 'place' : event.holder === you ? 'draw' : 'notify');
        case 'pass': return music.play(mine ? 'cancel' : 'notify');
        case 'out': return music.play(mine ? 'pay' : 'notify');
        case 'finish': return music.play(mine ? 'gain' : 'notify');
        case 'end': {
            const rank = event.ranking.find(r => r.seat === you)?.rank;
            if (rank === undefined) return music.play('notify');
            return music.play(rank === 1 ? 'win' : rank === event.ranking.length ? 'lose' : 'notify');
        }
        }
    }

    // ---- ヒント ----

    showHint() {
        if (!this.canAct()) return;
        const command = suggestFromView(this.view);
        if (!command) return;
        music.play('select');
        this.hint = { at: this.view.moves, command };
        this.picked = command.type === 'play' ? command.card : command.type === 'joker' ? JOKER : null;
        this.renderPick();
    }

    // おすすめの札・場所・ボタンに .recommended を付ける。盤面が進んだら消す
    markHint() {
        const can = this.canAct();
        $('#hint').disabled = !can;
        document.querySelectorAll('.recommended').forEach(el => el.classList.remove('recommended'));
        const hint = this.hint;
        if (!hint || hint.at !== this.view?.moves || !can) {
            this.hint = null;
            return;
        }
        const c = hint.command;
        if (c.type === 'play') {
            $(`#hand .card[data-card="${c.card}"]`)?.classList.add('recommended');
            $('#actions [data-act="play"]')?.classList.add('recommended');
        } else if (c.type === 'joker') {
            $(`#hand .card[data-card="${JOKER}"]`)?.classList.add('recommended');
            $(`#board .slot[data-slot="${c.as}"]`)?.classList.add('recommended');
        } else {
            $('#actions [data-act="pass"]')?.classList.add('recommended');
        }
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
                { duration: Motion.ms(260), delay: Motion.ms(i * 25), easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' });
        });
    }

    bump(el) {
        if (!el || reducedMotion()) return;
        el.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.06)', offset: 0.4 }, { transform: 'scale(1)' }], { duration: Motion.ms(320) });
    }

    // 再生が終わったあと：選んでいた札を、今できることに合わせる。終わっていれば結果を出す
    afterIdle() {
        const can = this.canAct();
        const { legal } = this.view;
        const stillOk = this.picked === JOKER ? legal.joker.length > 0 : legal.cards.includes(this.picked);
        if (!can || !stillOk) this.picked = null;
        // 出せる札が1枚だけで、ジョーカーも出せないなら、選んだ状態にしておく
        if (can && legal.cards.length === 1 && legal.joker.length === 0) this.picked = legal.cards[0];
        this.renderPick();
        // 自分が操作できるようになったら知らせる
        if (can && !this.couldAct) music.play('turn', { delay: 0.15 });
        this.couldAct = can;
        // 結果の窓は1回だけ自動で出す（「盤を見る」で閉じたあとは、下の「結果」で開く）
        if (this.view.phase !== 'end') this.resultShown = false;
        else if (!this.resultShown) this.showResult();
    }

    // ---- 描く ----

    render() {
        if (!this.display) return;
        this.renderTop();
        this.renderSeats();
        this.renderBoard();
        this.renderMe();
        this.renderHand();
        this.renderActions();
    }

    renderTop() {
        const d = this.display;
        const you = this.view.you;
        $('#turn-info').textContent = d.phase === 'end' ? '結果' : d.turn === you ? 'あなたの番' : `${d.players[d.turn].name}の番`;
    }

    // パスの残り（上限の数の丸。使った分は薄くする）
    passHtml(p) {
        const { maxPasses } = this.display.rules;
        const left = maxPasses - p.passes;
        return `<span class="passes" role="img" aria-label="パス 残り${left}回" title="パス 残り${left}回">パス${Array.from({ length: maxPasses }, (_, i) => `<i class="${i < left ? 'on' : ''}"></i>`).join('')}</span>`;
    }

    statusHtml(p) {
        if (p.status === 'done' || p.status === 'last') return `<span class="badge done">${p.rank}位</span>`;
        if (p.status === 'out') return `<span class="badge out">脱落 ${p.rank}位</span>`;
        return '';
    }

    saysHtml(seat) {
        const says = this.display.says;
        return says && says.seat === seat ? `<span class="says">${escapeHtml(says.text)}</span>` : '';
    }

    renderSeats() {
        const d = this.display;
        const you = this.view.you ?? 0;
        const count = d.players.length;
        const others = Array.from({ length: count - (this.view.you === null ? 0 : 1) }, (_, i) => d.players[(you + (this.view.you === null ? 0 : 1) + i) % count]);
        $('#seats').innerHTML = others.map(p => {
            const active = d.phase === 'play' && d.turn === p.id;
            const playing = p.status === 'play';
            return `<div class="seat ${active ? 'active' : ''} ${playing ? '' : 'rested'}" data-seat="${p.id}">
                <div class="s-head"><span class="s-name">${escapeHtml(p.name)}</span>${active ? '<span class="thinking" aria-label="考えています"><i></i><i></i><i></i></span>' : ''}</div>
                <div class="s-info">${playing ? `<span class="s-count">${backHtml('tiny')}<b>${p.count}</b></span>${this.passHtml(p)}` : this.statusHtml(p)}</div>
                ${this.saysHtml(p.id)}
            </div>`;
        }).join('');
    }

    renderBoard() {
        const d = this.display;
        if (!d) return;
        const placed = new Set(d.table);
        const can = this.canAct();
        const legal = can ? this.view.legal : { cards: [], joker: [] };
        const open = d.phase === 'play' ? openSlots(d.table, d.rules) : [];
        $('#board').innerHTML = SUITS.map(suit => `<div class="board-row">${Array.from({ length: 13 }, (_, i) => {
            const card = cardOf(i + 1, suit);
            if (placed.has(card)) return cardHtml(card, { cls: d.fresh.includes(card) ? 'fresh' : '' });
            const target = this.picked === JOKER ? legal.joker.includes(card) : this.picked === card;
            const cls = [open.includes(card) ? 'open' : '', legal.cards.includes(card) ? 'mine' : '', target ? 'target' : ''].join(' ');
            return slotHtml(card, { cls, attrs: target || legal.cards.includes(card) ? 'role="button"' : '' });
        }).join('')}</div>`).join('');
    }

    renderMe() {
        const d = this.display;
        const you = this.view.you;
        if (you === null) {
            $('#me').className = 'me';
            $('#me').innerHTML = '<span class="me-name">観戦中</span>';
            return;
        }
        const me = d.players[you];
        const active = d.phase === 'play' && d.turn === you;
        $('#me').className = `me ${active ? 'active' : ''}`;
        $('#me').innerHTML = `<span class="me-name">${escapeHtml(me.name)}</span>${this.saysHtml(you)}
            <span class="me-info">${me.status === 'play' ? `<span class="s-count">${backHtml('tiny')}<b>${me.count}</b></span>${this.passHtml(me)}` : this.statusHtml(me)}</span>`;
    }

    renderHand() {
        const d = this.display;
        if (!d) return;
        const can = this.canAct();
        const legal = can ? this.view.legal : null;
        const playable = (card) => (isJoker(card) ? legal.joker.length > 0 : legal.cards.includes(card));
        const hand = d.hand;
        const half = hand.length > HAND_ROW ? Math.ceil(hand.length / 2) : hand.length;
        const rowHtml = (cards) => `<div class="hand-row">${cards.map(card => {
            const cls = [legal && !playable(card) ? 'disabled' : '', card === this.picked ? 'picked' : ''].join(' ');
            return cardHtml(card, { cls, attrs: can ? 'role="button"' : '' });
        }).join('')}</div>`;
        $('#hand').className = `hand ${can ? 'playable' : ''}`;
        $('#hand').style.setProperty('--cols', Math.max(7, half));
        $('#hand').innerHTML = rowHtml(hand.slice(0, half)) + (hand.length > half ? rowHtml(hand.slice(half)) : '');
    }

    renderActions() {
        const view = this.view;
        const d = this.display;
        if (!view || !d) return;
        let html = '';
        if (this.canAct()) {
            const { legal } = view;
            const left = view.rules.maxPasses - view.players[view.you].passes;
            const stuck = legal.cards.length === 0 && legal.joker.length === 0;
            const passButton = `<button class="btn secondary" data-act="pass" ${legal.pass ? '' : 'disabled'}>パス<small>残り${left}</small></button>`;
            if (stuck) html = `<span class="act-label muted">出せる札がありません</span>${passButton}`;
            else if (this.picked === JOKER) html = `${passButton}<span class="act-label">出す場所を押す</span>`;
            else html = `${passButton}<button class="btn primary" data-act="play" ${this.picked ? '' : 'disabled'}>出す</button>`;
        } else if (this.idle() && view.phase === 'end') {
            html = '<button class="btn secondary" data-act="result">結果</button><button class="btn primary" data-act="again">もう一度</button>';
        } else if (this.idle() && view.phase === 'play') {
            const me = view.you === null ? null : view.players[view.you];
            html = `<span class="act-label muted">${me && me.status !== 'play' ? `${me.status === 'out' ? '脱落しました' : `${me.rank}位で上がりました`}。終わるまで見ています` : `${escapeHtml(view.players[view.turn].name)}の番`}</span>`;
        }
        $('#actions').innerHTML = html;
        this.markHint();
        this.recap.update({ lines: view.logs, total: view.logCount, names: view.players.map(p => p.name), you: view.you, myTurn: this.canAct() });
    }

    // ---- ダイアログ ----

    showLog() {
        $('#log').innerHTML = (this.view?.logs ?? []).map(line => `<li>${escapeHtml(line)}</li>`).join('');
        $('#log-dialog').showModal();
        $('#log').scrollTop = $('#log').scrollHeight;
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

    showResult() {
        const view = this.view;
        if (view.phase !== 'end') return;
        this.recordLocalResult(view);
        this.resultShown = true;
        if ($('#result').open) return;
        const you = view.you;
        const mine = view.ranking.find(r => r.seat === you);
        $('#result-title').textContent = !mine ? '結果' : mine.rank === 1 ? 'あなたの勝ち' : `あなたは${mine.rank}位`;
        const how = { done: '上がり', out: '脱落', last: '最後まで残った' };
        $('#result-list').innerHTML = view.ranking.map(({ seat, rank }) => `<li class="${rank === 1 ? 'winner' : ''} ${seat === you ? 'mine' : ''}">
            <b class="r-rank">${rank}位</b>
            <span class="r-name">${escapeHtml(view.players[seat].name)}</span>
            <span class="r-how ${view.players[seat].status}">${how[view.players[seat].status] ?? ''}</span></li>`).join('');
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
