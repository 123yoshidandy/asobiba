/**
 * 画面（タイトル・ゲーム・結果・履歴・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 届いたイベントを順に再生して見せる（各イベントには、その時点の全員に見せてよい状態と、自分の手札が付いている）
 * ダウトの返事は、出したカードを見せ終わって、何も再生していないときだけ受け付ける
 * ほかの人の席は、自分の次の席から順に、上に左から並べる
 */

import { MIN_PLAYERS, MAX_PLAYERS, MAX_PLAY, JOKERS, normalizeJoker, rankName, rankChoices } from './game.js';
import { LEVELS, normalizeLevel, suggest } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame, onlineCpuDelay } from './game-controller.js';
import { answerTime, isOwnTimeout } from './game-view.js';
import { renderHelpPictures } from './help-pictures.js';
import { symbolsSvg, cardHtml, backHtml } from './art.js';
import { fly, rectOf, reducedMotion } from './animator.js';
import * as Motion from './motion/motion.js';
import { notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'doubt';
const SETTINGS_KEY = 'doubt.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3', 'CPU4'];
// 再生の間（ミリ秒）
const STEP_MS = { deal: 900, play: 800, answer: 0, accept: 650, reveal: 2600 };
// 1列に並べる手札の最大枚数（これより多いときは、重ねて2列・3列にする）
const ROW_MAX = 14;
// 宣言する数字の決め方
const NEARS = { off: '順番どおり', on: '前後も可' };

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const clampCount = (value) => Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, Math.round(Number(value)) || 4));

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = JSON.parse(localStorage.getItem(key) ?? '{}');
        return { level: normalizeLevel(saved.level), count: clampCount(saved.count ?? 4), joker: normalizeJoker(saved.joker), near: saved.near === 'on' ? 'on' : 'off' };
    } catch {
        return { level: 'normal', count: 4, joker: 'on' };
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
        this.sel = new Set();   // 出すために選んだ手札の場所
        this.reveal = null;     // 開いたカードを見せているあいだの、ダウトの結果のイベント
        this.hint = null;
        this.pickRank = null;   // 宣言を選べる遊び方で、選んだ数字
        this.bar = null;        // ダウトを選ぶ時間の、残りを見せる動き
        this.logLines = [];
        this.logSeen = 0;
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'ダウト',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: onlineCpuDelay,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [
                { key: 'joker', label: 'ジョーカー', options: Object.entries(JOKERS).map(([value, label]) => ({ value, label })) },
                { key: 'near', label: '宣言する数字', options: Object.entries(NEARS).map(([value, label]) => ({ value, label })) },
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
        $('#title-art').innerHTML = [backHtml({ cls: 'fan-0' }), cardHtml('7S', { cls: 'fan-1' }), cardHtml('7H', { cls: 'fan-2' }), backHtml({ cls: 'fan-3' }), cardHtml('JK', { cls: 'fan-4' })].join('')
            + '<span class="title-bubble" aria-hidden="true">ダウト！</span>';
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
        this.sel = new Set();
        this.pickRank = null;
        this.reveal = null;
        this.queue = [];
        this.couldAct = false;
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
        this.startGame({ players, options: { joker: this.settings.joker, ...(this.settings.near === 'on' ? { near: true } : {}) }, level: this.settings.level });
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
        this.reveal = null;
        this.stopBar();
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
        choose('#joker', 'joker', normalizeJoker);
        choose('#near', 'near');
        $('#stage-main').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-rank]');
            if (!button || !this.canPlay()) return;
            music.play('select');
            this.pickRank = Number(button.dataset.rank);
            this.hint = null;
            this.renderStage();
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
        $('#open-help-game').addEventListener('click', () => {
            $('#help').showModal();
            this.syncWindow();
        });
        ['#help', '#log-dialog'].forEach(id => $(id).addEventListener('close', () => this.syncWindow()));
        document.addEventListener('visibilitychange', () => {
            if (!document.hidden) this.away = false;
            this.syncWindow();
        });
        // 窓が見えたまま操作がほかへ移ったときも止める（戻ったら数え直す）
        const setAway = (away) => {
            this.away = away;
            this.syncWindow();
        };
        window.addEventListener('blur', () => setAway(true));
        window.addEventListener('focus', () => setAway(false));
        $('#open-log').addEventListener('click', () => {
            $('#log').innerHTML = this.logLines.map(line => `<li>${escapeHtml(line)}</li>`).join('');
            $('#log-dialog').showModal();
            this.syncWindow();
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
            if (card) this.tapOwn(Number(card.dataset.i));
        });
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (!button || button.disabled) return;
            if (button.dataset.act === 'play') this.playSelected();
            if (button.dataset.act === 'clear') this.clearSelection();
            if (button.dataset.act === 'doubt' || button.dataset.act === 'pass') this.answer(button.dataset.act);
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
        segment('#joker', Object.entries(JOKERS), this.settings.joker);
        segment('#near', Object.entries(NEARS), this.settings.near);
        $('.more-note').textContent = this.settings.near === 'on' ? '：宣言は前後も可' : '';
        segment('#level', Object.entries(LEVELS), this.settings.level);
    }

    // ---- 操作 ----

    idle() {
        return this.queue.length === 0 && this.timer === null && !this.stepping;
    }

    canPlay() {
        const view = this.view;
        return !!view && this.idle() && view.phase === 'play' && view.turn === view.you;
    }

    // ダウトの返事：出したカードを見せ終わって、まだ返事をしていないとき
    canAnswer() {
        const view = this.view;
        return !!view && this.idle() && view.phase === 'challenge' && view.you !== null && view.pending.seat !== view.you && view.players[view.you].answered === false;
    }

    tapOwn(index) {
        if (!this.canPlay() || index >= this.view.hand.length) return;
        if (this.sel.has(index)) {
            music.play('cancel');
            this.sel.delete(index);
        } else {
            if (this.sel.size >= MAX_PLAY) return this.toast(`1回に出せるのは${MAX_PLAY}枚までです`);
            music.play('select');
            this.sel.add(index);
        }
        this.renderHand();
        this.renderActions();
    }

    // 宣言する数字：選んでいなければ、前の宣言と同じ
    chosenRank(view) {
        return rankChoices(view).includes(this.pickRank) ? this.pickRank : view.rank;
    }

    clearSelection() {
        if (this.sel.size === 0) return;
        music.play('cancel');
        this.sel = new Set();
        this.renderHand();
        this.renderActions();
    }

    playSelected() {
        if (!this.canPlay() || this.sel.size === 0) return;
        const indices = [...this.sel].sort((a, b) => a - b);
        this.sel = new Set();
        this.hint = null;
        const rank = this.view.near ? this.chosenRank(this.view) : undefined;
        this.pickRank = null;
        this.flyFrom = indices.map(i => rectOf(document.querySelector(`#hand .card[data-i="${i}"]`)));
        music.play('place');
        this.controller?.send({ type: 'play', indices, ...(rank === undefined ? {} : { rank }) });
    }

    answer(type) {
        if (!this.canAnswer()) return;
        this.hint = null;
        music.play(type === 'doubt' ? 'select' : 'cancel');
        // seen は、どの宣言への返事か（オンラインで、遅れて届いた返事が次の宣言に当たらないように）
        this.controller?.send({ type, seen: this.view.plays });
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
        this.reveal = null;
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
            this.display = this.withState(event);
            this.render();
            this.dealIn();
            return STEP_MS.deal;
        case 'play': return this.stepPlay(event);
        case 'answer':
            this.display = this.withState(event);
            this.render();
            if (isOwnTimeout(event, this.view.you)) this.toast('時間切れ：ダウトしませんでした');
            return STEP_MS.answer;
        case 'accept':
            this.display = this.withState(event);
            this.render();
            return STEP_MS.accept;
        case 'reveal': return this.stepReveal(event);
        default:
            return 0;
        }
    }

    // 出す：出した人から場へ、裏向きのカードを飛ばす
    stepPlay(event) {
        const you = this.view.you;
        const from = event.seat === you ? this.flyFrom?.filter(Boolean) ?? [] : [rectOf(this.seatEl(event.seat))];
        this.flyFrom = null;
        this.display = this.withState(event);
        this.render();
        const to = rectOf($('#pile .pile-cards'));
        const size = { width: 38, height: 53 };
        const rects = event.seat === you ? from : Array(event.count).fill(from[0]);
        rects.forEach((rect, i) => fly(backHtml(), rect, to, { delay: i * 70, size }));
        return STEP_MS.play;
    }

    // ダウト：開いたカードを見せ、場を引き取る人へ送る
    stepReveal(event) {
        const you = this.view.you;
        const pile = rectOf($('#pile .pile-cards'));
        this.reveal = event;
        this.display = this.withState(event);
        this.render();
        const taker = event.taker === you ? rectOf($('#me')) : rectOf(this.seatEl(event.taker));
        const count = Math.min(5, event.pileCount);
        setTimeout(() => {
            for (let i = 0; i < count; i++) fly(backHtml(), pile, taker, { delay: i * 60, size: { width: 38, height: 53 } });
        }, Motion.ms(STEP_MS.reveal * 0.7));
        this.bump(this.seatEl(event.taker));
        if (event.winner !== null && event.winner !== undefined) this.bump(this.seatEl(event.winner));
        return STEP_MS.reveal;
    }

    // 出来事の音。ダウトで引き取るのは pay、ダウトが当たったのは capture、ほかの人の手は notify
    playSound(event) {
        const you = this.view.you;
        switch (event.type) {
        case 'deal': return music.play('shuffle');
        case 'play': return event.seat !== you && music.play('notify');
        case 'reveal': {
            if (event.winner !== null && event.winner !== undefined) return music.play(event.winner === you ? 'win' : you === null ? 'notify' : 'lose');
            if (event.taker === you) return music.play('pay');
            if (event.doubter === you || (event.seat !== you && !event.truth)) return music.play('capture');
            return music.play('notify');
        }
        case 'accept':
            if (event.winner !== null && event.winner !== undefined) return music.play(event.winner === you ? 'win' : you === null ? 'notify' : 'lose');
            return undefined;
        default: return undefined;
        }
    }

    // ---- ヒント ----

    showHint() {
        if (this.controller?.isOnline || (!this.canPlay() && !this.canAnswer())) return;
        const command = suggest(this.controller.game, this.view.you);
        if (!command) return;
        music.play('select');
        this.hint = { at: this.controller.game.commands.length, command };
        if (command.type === 'play') {
            this.sel = new Set(command.indices);
            if (command.rank !== undefined) this.pickRank = command.rank;
            this.renderStage();
        }
        this.renderHand();
        this.renderActions();
    }

    // おすすめの札と、押すボタンに .recommended を付ける。操作したら消す
    markHint() {
        const can = this.canPlay() || this.canAnswer();
        $('#hint').hidden = Boolean(this.controller?.isOnline); // ヒントはローカル対戦だけ
        $('#hint').disabled = !can;
        document.querySelectorAll('.recommended').forEach(el => el.classList.remove('recommended'));
        const hint = this.hint;
        if (!hint || this.controller?.isOnline || !can || hint.at !== this.controller.game.commands.length) {
            if (!can || (hint && hint.at !== this.controller?.game.commands.length)) this.hint = null;
            return;
        }
        if (hint.command.type === 'play') {
            hint.command.indices.forEach(i => document.querySelector(`#hand .card[data-i="${i}"]`)?.classList.add('recommended'));
            $('#actions [data-act="play"]')?.classList.add('recommended');
        } else {
            $(`#actions [data-act="${hint.command.type}"]`)?.classList.add('recommended');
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

    bump(el) {
        if (!el || reducedMotion()) return;
        el.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.07)', offset: 0.4 }, { transform: 'scale(1)' }], { duration: Motion.ms(320), delay: Motion.ms(200) });
    }

    // ダウトを選ぶ残り時間を、棒が縮んで見せる（時間切れの判定は、ローカルはコントローラー、オンラインはサーバー）
    startBar({ ms, from }) {
        this.stopBar();
        const bar = $('#window');
        bar.hidden = false;
        this.bar = $('#window i').animate([{ transform: `scaleX(${from})` }, { transform: 'scaleX(0)' }], { duration: ms, easing: 'linear', fill: 'forwards' });
    }

    stopBar() {
        this.bar?.cancel();
        this.bar = null;
        $('#window').hidden = true;
    }

    // 画面が遊び方・履歴に隠れているか、別のアプリに移っている
    covered() {
        return document.hidden || this.away || $('#help').open || $('#log-dialog').open;
    }

    // ダウトを選ぶ時間の棒と時計を、今の画面に合わせる
    // 端末の中の対局は、隠れている間は時計を止め、戻ったら数え直す。オンラインは、サーバーの時刻で進み続ける
    syncWindow() {
        const view = this.view;
        if (!this.controller || !view) return;
        const online = Boolean(this.controller.isOnline);
        if (this.canAnswer() && (online || !this.covered())) {
            // 同じ場面では、棒は1回だけ始める（ほかの人の返事が届いても、数え直さない）
            if (this.barKey !== view.plays) this.startBar(answerTime(view, online ? this.controller.net.serverNow() : null));
            this.barKey = view.plays;
            this.controller.armWindow?.();
        } else {
            this.stopBar();
            this.barKey = null;
            if (!online) this.controller.clearWindow?.();
        }
    }

    // 再生が終わったあと：今できることに合わせる。終わっていれば結果を出す
    afterIdle() {
        const view = this.view;
        if (!this.canPlay()) this.sel = new Set();
        this.renderStage();
        this.renderHand();
        this.renderActions();
        // 自分が出す番・ダウトを選ぶ番になったら知らせる
        const canAnswer = this.canAnswer();
        const can = this.canPlay() || canAnswer;
        if (can && !this.couldAct) music.play('turn', { delay: 0.15 });
        this.couldAct = can;
        this.syncWindow();
        if (view.phase === 'end' && !$('#result').open) this.showResult();
    }

    // ---- 描く ----

    render() {
        if (!this.display) return;
        const d = this.display;
        $('#mode-info').innerHTML = `<span>${d.players.length}人</span><small>ジョーカー${d.jokers > 0 ? 'あり' : 'なし'}${d.near ? '<i class="near">・前後も可</i>' : ''}</small>`;
        this.renderSeats();
        this.renderStage();
        this.renderMe();
        this.renderHand();
        this.renderActions();
    }

    // 席の残りの枚数と、いまの状態（出す・出した・返事ずみ・考え中）
    infoHtml(p) {
        const d = this.display;
        let role = '';
        if (d.phase === 'end') role = d.winner === p.id ? '<span class="place">勝ち</span>' : '';
        else if (d.phase === 'play' && d.turn === p.id) role = '<span class="role">出す番</span>';
        else if (d.phase === 'challenge') {
            if (d.pending.seat === p.id) role = '<span class="role">出した</span>';
            else if (p.answered) role = '<span class="role done">しない</span>';
            else role = '<span class="thinking" aria-label="考えています"><i></i><i></i><i></i></span>';
        }
        return `<span class="mini-back" aria-hidden="true"></span><span class="count"><b>${p.count}</b>枚</span>${role}`;
    }

    seatActive(p) {
        const d = this.display;
        if (d.phase === 'play') return d.turn === p.id;
        if (d.phase === 'challenge') return d.pending.seat === p.id || p.answered === false;
        return false;
    }

    renderSeats() {
        const d = this.display;
        const you = this.view.you ?? 0;
        const count = d.players.length;
        const skip = this.view.you === null ? 0 : 1;
        const others = Array.from({ length: count - skip }, (_, i) => d.players[(you + i + skip) % count]);
        $('#seats').innerHTML = others.map(p => {
            const cls = [d.phase === 'play' && d.turn === p.id ? 'active' : '', d.phase === 'challenge' && d.pending.seat === p.id ? 'claimant' : '', d.winner === p.id ? 'out' : ''].join(' ');
            return `<div class="seat ${cls}" data-seat="${p.id}">
                <div class="s-head"><span class="s-name">${escapeHtml(p.name)}</span></div>
                <div class="s-info">${this.infoHtml(p)}</div>
            </div>`;
        }).join('');
    }

    // 場：言う数字、出されたカード（裏）、ダウトで開いたカード、場のカードの枚数
    renderStage() {
        const d = this.display;
        if (!d) return;
        const you = this.view.you;
        const name = (seat) => (seat === you ? '<b class="you">あなた</b>' : `<b>${escapeHtml(d.players[seat].name)}</b>`);
        const badge = (rank, label) => `<div class="rank-badge"><small>${label}</small><b>${rankName(rank)}</b></div>`;
        let main;
        const reveal = this.reveal;
        if (reveal) {
            const who = reveal.truth ? '本当でした' : 'うそでした';
            const outcome = reveal.winner !== null && reveal.winner !== undefined ? `${name(reveal.winner)}の勝ち` : `${name(reveal.taker)}が${reveal.pileCount}枚を引き取る`;
            main = `<div class="reveal ${reveal.truth ? 'truth' : 'lie'}">
                <div class="reveal-head">${name(reveal.seat)}の「${rankName(reveal.rank)}」</div>
                <div class="reveal-cards">${reveal.cards.map(c => cardHtml(c, { cls: 'flip' })).join('')}</div>
                <div class="reveal-result"><span class="reveal-mark">${reveal.truth ? '本当' : 'うそ'}</span>${who}。${outcome}</div>
            </div>`;
        } else if (d.phase === 'end') {
            main = `<div class="stage-title">${d.winner === you ? '<b class="you">あなた</b>' : name(d.winner)}の勝ち</div>`;
        } else if (d.phase === 'challenge') {
            const p = d.pending;
            const prompt = this.canAnswer() ? '<div class="prompt">ダウトを言いますか？</div>' : '';
            main = `<div class="claim">${badge(p.rank, '言った数字')}
                <div class="claim-body"><div class="stage-title">${name(p.seat)}が「${rankName(p.rank)}」を<b>${p.count}枚</b>出した</div>
                <div class="claim-cards">${Array.from({ length: p.count }, () => backHtml()).join('')}</div>${prompt}</div></div>`;
        } else if (d.near) {
            const mine = d.turn === you;
            const chosen = this.chosenRank(d);
            const choices = rankChoices(d);
            const buttons = mine ? `<div class="rank-choices" role="radiogroup" aria-label="宣言する数字">${choices.map(r =>
                `<button type="button" data-rank="${r}" role="radio" aria-checked="${r === chosen}" class="${r === chosen ? 'on' : ''}"${this.canPlay() ? '' : ' disabled'}>${rankName(r)}</button>`).join('')}</div>` : '';
            main = `<div class="claim">${badge(mine ? chosen : d.rank, mine ? '言う数字' : d.plays === 0 ? '言う数字' : '前の宣言')}
                <div class="claim-body"><div class="stage-title">${mine ? '<b class="you">あなた</b>の番：数字を選んで出す' : `${name(d.turn)}が${choices.map(r => `「${rankName(r)}」`).join('')}${choices.length > 1 ? 'のどれか' : ''}を出す番`}</div>
                ${buttons}</div></div>`;
        } else {
            const mine = d.turn === you;
            main = `<div class="claim">${badge(d.rank, '言う数字')}
                <div class="claim-body"><div class="stage-title">${mine ? `<b class="you">あなた</b>の番：「${rankName(d.rank)}」として出す` : `${name(d.turn)}が「${rankName(d.rank)}」を出す番`}</div>
                ${mine ? '<div class="prompt">手札を選んで「出す」</div>' : ''}</div></div>`;
        }
        $('#stage-main').innerHTML = main;
        const stack = Math.min(5, Math.ceil(d.pileCount / 4));
        $('#pile').innerHTML = `<span class="pile-cards">${Array.from({ length: stack }, () => backHtml()).join('')}</span>
            <span class="pile-label">場 <b>${d.pileCount}</b>枚</span>`;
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
        const active = (d.phase === 'play' && d.turn === you) || (d.phase === 'challenge' && me.answered === false);
        $('#me').className = `me ${active ? 'active' : ''}`;
        $('#me').innerHTML = `<span class="me-name">${escapeHtml(me.name)}</span><span class="s-info">${this.infoHtml(me)}</span>`;
    }

    // 手札：数字の順。多いときは、重ねて何列かに分ける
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
        const selectable = this.canPlay();
        fan.innerHTML = Array.from({ length: rows }, (_, r) => {
            const part = hand.slice(r * per, (r + 1) * per);
            return `<div class="fan hand-row" style="--n:${part.length}">${part.map((card, k) => {
                const i = r * per + k;
                return cardHtml(card, { cls: this.sel.has(i) && selectable ? 'picked' : '', attrs: `data-i="${i}" role="button"` });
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
        else if (this.canPlay()) {
            const n = this.sel.size;
            html = `<button class="btn secondary small" data-act="clear" ${n > 0 ? '' : 'disabled'}>選びなおす</button>
                <button class="btn primary" data-act="play" ${n > 0 ? '' : 'disabled'}>${n > 0 ? `${n}枚を出す` : '出す'}</button>`;
        } else if (this.canAnswer()) {
            html = '<button class="btn danger" data-act="doubt">ダウト！</button><button class="btn secondary" data-act="pass">しない</button>';
        } else if (d.phase === 'play') {
            html = label(d.turn === you ? 'あなたの番' : `${escapeHtml(d.players[d.turn].name)}の番`);
        } else if (d.phase === 'challenge') {
            html = label(d.pending.seat === you ? 'ほかの人の返事を待っています' : view.players[you].answered ? '返事ずみ。ほかの人を待っています' : '');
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
        $('#result-title').textContent = you === null ? '結果' : view.winner === you ? '勝ち！' : `${players[view.winner].name}の勝ち`;
        $('#result-note').textContent = '先に手札をなくした人の勝ちです';
        // 勝った人が先頭、ほかは残りの枚数が少ない順（同じなら席の順）
        const order = [view.winner, ...players.filter(p => p.id !== view.winner).sort((a, b) => a.count - b.count || a.id - b.id).map(p => p.id)];
        $('#result-list').innerHTML = order.map((seat, i) => `<li class="${seat === view.winner ? 'winner' : ''} ${seat === you ? 'mine' : ''}">
                <span class="r-place">${seat === view.winner ? '勝ち' : `${i + 1}位`}</span>
                <span class="r-name">${escapeHtml(players[seat].name)}</span>
                <span class="r-card">残り ${players[seat].count} 枚</span></li>`).join('');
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
