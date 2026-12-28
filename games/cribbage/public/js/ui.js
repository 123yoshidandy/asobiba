/**
 * 画面（タイトル・ゲーム・最後の結果・履歴・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 届いたイベントを順に再生して見せる（各イベントには、その時点の全員に見せてよい状態が付いている）
 * 自分の手札は、配る・クリブに出す・札を出すのイベントで追いかける（再生の途中では、ビューの手札より遅れている）
 * 席は、相手を上に、自分を下に置く。得点盤は上に置き、ペグは、点が入るイベントに合わせて進める
 * 1台で交代して遊ぶときは、手札が見える人が変わる前に、端末の受け渡しの確認（手札を隠す板）を出す
 */

import { TARGET_CHOICES, KIND_TEXT, MIN_PLAYERS, MAX_PLAYERS, COUNT_LIMIT, MAX_COUNT, cardText, cardValue, normalizeTarget, pegPoints, sortCards, sideOf } from './game.js';
import { LEVELS, normalizeLevel, suggest } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame, onlineCpuDelay } from './game-controller.js';
import { renderHelpPictures } from './help-pictures.js';
import { symbolsSvg, cardHtml, backHtml } from './art.js';
import { boardHtml, renderPegs, renderBoardNames } from './board.js';
import { fly, rectOf, reducedMotion } from './animator.js';
import * as Motion from './motion/motion.js';
import { notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'cribbage';
const SETTINGS_KEY = 'cribbage.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3', 'CPU4'];
const OPPONENTS = { cpu: 'CPU', two: '全員人（交代）' };
const PLAYER_COUNTS = { 2: '2人', 3: '3人', 4: '4人（2組）' };
const normalizePlayers = (n) => (Object.hasOwn(PLAYER_COUNTS, String(n)) ? Number(n) : 2);
// 再生の間（ミリ秒）
const STEP_MS = { deal: 700, crib: 480, cut: 800, play: 600, go: 800, point: 850, reset: 350, show: 500, final: 2800, score: 1000 };
const BANNER_MS = 1100;

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const without = (hand, cards) => hand.filter(c => !cards.includes(c));
const normalizeOpponent = (id) => (Object.hasOwn(OPPONENTS, id) ? id : 'cpu');

// ペギングで点が入った理由の言葉
const COUNTING = { off: '自動', on: '自分で' };
const pegLabel = (item) => (item.kind === 'run' ? `ラン${item.n}枚` : KIND_TEXT[item.kind]);
const showLabel = (item) => (item.kind === 'run' ? `ラン${item.cards.length}枚` : item.kind === 'flush' ? `フラッシュ${item.cards.length}枚` : KIND_TEXT[item.kind]);

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = JSON.parse(localStorage.getItem(key) ?? '{}');
        return { level: normalizeLevel(saved.level), target: normalizeTarget(saved.target), opponent: normalizeOpponent(saved.opponent), muggins: saved.muggins === 'on' ? 'on' : 'off', players: normalizePlayers(saved.players) };
    } catch {
        return { level: 'normal', target: normalizeTarget(), opponent: 'cpu', muggins: 'off', players: 2 };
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
        this.picked = [];       // 選んだ札（クリブは2枚まで・ペギングは1枚）
        this.declared = 0;      // 自分で数える遊び方で、入力中の点
        this.highlight = null;  // 数え合わせで、内訳を押して光らせている項目の番号
        this.boardTarget = null;
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）。部屋の設定で、目標の点と CPU の強さを選ぶ
        this.online = new NetplayLobby({
            title: 'クリベッジ',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: onlineCpuDelay,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [
                { key: 'leave', label: '途中で抜けたら', options: [{ value: 'lose', label: '出た人の負け' }, { value: 'cpu', label: 'CPU が続ける' }] },
                { key: 'target', label: '目標点', options: TARGET_CHOICES.map(n => ({ value: String(n), label: `${n}点` })) },
                { key: 'muggins', label: '数え方', options: Object.entries(COUNTING).map(([value, label]) => ({ value, label })) },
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
        this.picked = [];
        this.highlight = null;
        this.queue = [];
        this.couldAct = false;
        clearTimeout(this.timer);
        this.timer = null;
        this.display = null;
        this.boardTarget = null;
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
        const { target, level, opponent, muggins } = this.settings;
        const two = opponent === 'two';
        const count = normalizePlayers(this.settings.players);
        const players = Array.from({ length: count }, (_, i) => {
            if (two) return { name: `プレイヤー${i + 1}`, isCPU: false };
            return i === 0 ? { name: currentUser() || 'あなた', isCPU: false } : { name: CPU_NAMES[i - 1], isCPU: true };
        });
        this.startGame({ players, options: { target, ...(muggins === 'on' && { muggins: true }) }, level });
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
        ['#result', '#log-dialog'].forEach(id => { if ($(id).open) $(id).close(); });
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
        choose('#players', 'data-players', (b) => { this.settings.players = normalizePlayers(b.dataset.players); });
        choose('#opponent', 'data-opponent', (b) => { this.settings.opponent = normalizeOpponent(b.dataset.opponent); });
        choose('#level', 'data-level', (b) => { this.settings.level = normalizeLevel(b.dataset.level); });
        choose('#target', 'data-target', (b) => { this.settings.target = normalizeTarget(b.dataset.target); });
        choose('#muggins', 'data-muggins', (b) => { this.settings.muggins = b.dataset.muggins === 'on' ? 'on' : 'off'; });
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
            else if (event.target.closest('[data-act="handoff"]')) this.handoff();
        });
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (!button || button.disabled) return;
            this.act(button.dataset.act);
        });
        // 数え合わせの内訳を押すと、その札を光らせる
        $('#center').addEventListener('click', (event) => {
            const row = event.target.closest('.show-items li[data-idx]');
            if (!row) return;
            const index = Number(row.dataset.idx);
            this.highlight = this.highlight === index ? null : index;
            music.play('select');
            this.renderCenter();
        });

        // 長押しでメニューが出ないようにする
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    renderSetup() {
        const s = this.settings;
        const segment = (attr, value, label, on) => `<button data-${attr}="${value}" role="radio" aria-checked="${on}" class="${on ? 'on' : ''}">${label}</button>`;
        $('#players').innerHTML = Object.entries(PLAYER_COUNTS).map(([key, label]) => segment('players', key, label, Number(key) === s.players)).join('');
        $('#opponent').innerHTML = Object.entries(OPPONENTS).map(([key, label]) => segment('opponent', key, key === 'two' ? `${s.players}人（交代）` : label, key === s.opponent)).join('');
        $('#level').innerHTML = Object.entries(LEVELS).map(([key, label]) => segment('level', key, label, key === s.level)).join('');
        $('#muggins').innerHTML = Object.entries(COUNTING).map(([key, label]) => segment('muggins', key, label, key === s.muggins)).join('');
        $('#target').innerHTML = TARGET_CHOICES.map(n => segment('target', n, `${n}点`, n === s.target)).join('');
        $('#level-row').hidden = s.opponent === 'two';
    }

    // タイトルの絵：最高の29点の手（5 5 5 J とスターターの5）を、扇に開く
    renderTitleArt() {
        $('#title-art').innerHTML = ['5H', '5S', '5D', 'JC', '5C'].map((card, i) => cardHtml(card, { cls: `fan fan-${i}` })).join('');
    }

    // ---- 操作 ----

    idle() {
        return this.queue.length === 0 && this.timer === null;
    }

    handoffPending() {
        return Boolean(this.controller?.needsHandoff?.());
    }

    // いま自分が操作できるか（actors は、ゲームが決めた「いま操作が必要な席」）
    mine() {
        const view = this.view;
        return !!view && this.idle() && view.actors.includes(view.you) && !this.handoffPending();
    }

    // 4人（組）で、seat が「あなた」の味方
    isMate(seat) {
        const view = this.view;
        return Boolean(view?.teams) && seat !== view.you && sideOf(seat, 4) === sideOf(view.you, 4);
    }

    canCrib() {
        return this.mine() && this.view.phase === 'crib' && !this.view.cribDone[this.view.you];
    }

    canPlayCard() {
        return this.mine() && this.view.phase === 'play' && this.view.turn === this.view.you;
    }

    // 数え合わせの「次へ」：数えた本人か、人が相手なら人が押す。1台で交代して遊ぶときは、端末を持っている人が押す
    canNext() {
        const view = this.view;
        return !!view && this.idle() && view.phase === 'show' && view.show.total !== null && view.actors.length > 0 && (view.actors.includes(view.you) || this.isHotseat());
    }

    // 自分で数える遊び方で、点を申告する番
    canCount() {
        const view = this.view;
        return !!view && this.idle() && view.phase === 'show' && view.show.total === null && (view.actors.includes(view.you) || this.isHotseat());
    }

    // 場の合計が31を超えずに出せる札
    legalCards() {
        const view = this.view;
        return view.hand.filter(c => view.count + cardValue(c) <= COUNT_LIMIT);
    }

    pickCard(card) {
        if (this.canCrib()) {
            music.play(this.picked.includes(card) ? 'cancel' : 'select');
            if (this.picked.includes(card)) this.picked = without(this.picked, [card]);
            else this.picked = [...this.picked, card].slice(-this.view.give);
        } else if (this.canPlayCard()) {
            if (!this.legalCards().includes(card)) return this.reject(`合計が${COUNT_LIMIT}を超えるので、その札は出せません`);
            music.play(this.picked.includes(card) ? 'cancel' : 'select');
            this.picked = this.picked.includes(card) ? [] : [card];
        } else return undefined;
        this.renderHand();
        this.renderActions();
        return undefined;
    }

    reject(message) {
        music.play('error');
        this.toast(message);
    }

    act(act) {
        if (act === 'crib') {
            if (!this.canCrib()) return undefined;
            if (this.picked.length !== this.view.give) return this.reject(`クリブに出す札を、${this.view.give}枚選びます`);
            const cards = this.picked;
            this.picked = [];
            return this.controller?.send({ type: 'crib', cards });
        }
        if (act === 'play') {
            if (!this.canPlayCard()) return undefined;
            const card = this.picked[0];
            if (!card) return this.reject('出す札を選びます');
            this.picked = [];
            return this.controller?.send({ type: 'play', card });
        }
        if (act === 'minus' || act === 'plus' || act === 'plus5') {
            if (!this.canCount()) return undefined;
            this.declared = Math.max(0, Math.min(MAX_COUNT, this.declared + (act === 'plus' ? 1 : act === 'plus5' ? 5 : -1)));
            music.play('select');
            return this.renderActions();
        }
        if (act === 'count') {
            if (!this.canCount()) return undefined;
            const points = this.declared;
            this.declared = 0;
            return this.controller?.send({ type: 'count', points });
        }
        if (act === 'next') {
            if (!this.canNext()) return undefined;
            this.highlight = null;
            return this.controller?.send({ type: 'next' });
        }
        return undefined;
    }

    // 交代で遊ぶとき：端末を渡したので、手札を見せる
    handoff() {
        this.controller?.confirmHandoff?.();
        music.play('select');
        this.afterIdle();
    }

    // ---- 再生 ----

    onUpdate() {
        if (!this.controller) return;
        this.view = this.controller.getView();
        // 結果の窓が出る前に戻っても残るように、終局を受け取った時点で記録する
        this.recordLocalResult(this.view);
        // 交代で遊ぶとき、手札を見る人が変わったら、手札を今のビューにそろえる
        if (this.display && this.display.you !== this.view.you) {
            this.display.you = this.view.you;
            this.display.hand = [...this.view.hand];
            this.display.myCrib = [...this.view.myCrib];
            this.picked = [];
        }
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
        this.timer = 'playing'; // 描いているあいだは、操作を受け付けない
        const delay = this.step(event);
        if (delay === null) return;
        const wait = delay;
        if (wait === 0) return this.pump();
        Motion.read(delay);
        this.timer = setTimeout(() => this.pump(), wait);
        return undefined;
    }

    fromView(view) {
        return structuredClone(view);
    }

    // イベントの状態に、画面で追いかける自分の手札を足す
    withState(event, change = {}) {
        return { ...structuredClone(event.state), you: this.view.you, hand: this.display.hand, myCrib: this.display.myCrib ?? [], ...change };
    }

    isHotseat() {
        return Boolean(this.controller && !this.controller.isOnline && this.controller.humans > 1);
    }

    nameOf(seat) {
        if (seat === this.view.you && !this.isHotseat()) return 'あなた';
        return this.view.players[seat].name;
    }

    seatEl(seat) {
        return seat === this.view.you ? $('#me') : $(`.seat[data-seat="${seat}"]`);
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
            this.display = this.withState(event, { hand: event.hand, myCrib: [] });
            this.picked = [];
            this.highlight = null;
            this.render();
            this.dealIn();
            return STEP_MS.deal;
        case 'crib': {
            const mine = event.seat === you;
            const from = this.sourceRect(event.seat, event.cards?.[0]);
            this.display = this.withState(event, mine ? { hand: without(this.display.hand, event.cards), myCrib: [...event.cards] } : {});
            this.render();
            const target = $('#center .crib-stack');
            fly(backHtml(), from, rectOf(target));
            // 自分が選んでいる最中に相手が出したときは、間を置かない（タップが抜けないように）
            return !mine && this.display.phase === 'crib' && !this.display.cribDone[you] ? 0 : STEP_MS.crib;
        }
        case 'cut':
            this.display = this.withState(event);
            this.render();
            if (event.heels) this.banner(`${this.nameOf(event.seat)}：ヒールズ +2`);
            return event.heels ? STEP_MS.score : STEP_MS.cut;
        case 'turn':
            this.display = this.withState(event);
            this.picked = [];
            this.render();
            return 0;
        case 'play': {
            const from = this.sourceRect(event.seat, event.card);
            this.display = this.withState(event, event.seat === you ? { hand: without(this.display.hand, [event.card]) } : {});
            this.render();
            const target = $('#center .sequence .card:last-child');
            fly(cardHtml(event.card), from, rectOf(target), { hide: target, size: rectOf(target) });
            if (event.points > 0) {
                this.banner(`${this.nameOf(event.seat)}：${event.items.map(pegLabel).join('・')} +${event.points}`);
                return STEP_MS.score;
            }
            return STEP_MS.play;
        }
        case 'go':
            this.display = this.withState(event);
            this.render();
            this.banner(`${this.nameOf(event.seat)}：ゴー`);
            return STEP_MS.go;
        case 'point':
            this.display = this.withState(event);
            this.render();
            this.banner(`${this.nameOf(event.seat)}：${event.label} +${event.points}`);
            return STEP_MS.point;
        case 'reset':
            this.display = this.withState(event);
            this.render();
            return STEP_MS.reset;
        case 'show':
            this.display = this.withState(event, { hand: [] });
            this.picked = [];
            this.highlight = null;
            this.declared = 0;
            this.render();
            if (event.total === null) return STEP_MS.show;
            this.banner(event.total > 0 ? `${this.nameOf(event.owner)}：${event.total}点` : `${this.nameOf(event.owner)}：0点`);
            // 上がりを決めた数え上げは、結果の窓が出る前に読めるようにする
            return this.queue[0]?.type === 'end' ? STEP_MS.final : STEP_MS.show;
        case 'counted':
            this.display = this.withState(event, { hand: [] });
            this.highlight = null;
            this.render();
            this.banner(event.bonus > 0 ? `${this.nameOf(event.owner)} +${event.got}・${this.nameOf((event.owner + 1) % this.view.players.length)} +${event.bonus}` : `${this.nameOf(event.owner)}：${event.got}点`);
            return this.queue[0]?.type === 'end' ? STEP_MS.final : STEP_MS.score;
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
        case 'crib': return music.play(event.seat === you ? 'place' : 'notify');
        case 'cut': return music.play(event.heels ? 'gain' : 'draw');
        case 'play': return event.points > 0 ? music.play(event.seat === you ? 'gain' : 'notify') : music.play(event.seat === you ? 'place' : 'notify');
        case 'go': return music.play('cancel');
        case 'point': return music.play(event.seat === you ? 'gain' : 'notify');
        case 'show': return event.total > 0 ? music.play(event.owner === you ? 'gain' : 'notify') : undefined;
        case 'counted': return music.play((event.owner === you ? event.got : event.bonus) > 0 ? 'gain' : 'notify');
        case 'end': return music.play(event.winners.includes(you) ? 'win' : 'lose');
        default: return undefined;
        }
    }

    // ---- ヒント ----

    showHint() {
        if (!this.mine() || this.controller?.isOnline || this.canCount()) return;
        const command = suggest(this.controller.game, this.view.you);
        if (!command) return;
        music.play('select');
        this.hint = { at: this.controller.game.commands.length, command };
        this.picked = command.cards ?? (command.card ? [command.card] : []);
        this.renderHand();
        this.renderActions();
    }

    // おすすめの札・操作のボタンに .recommended を付ける。盤面が進んだら消す
    markHint() {
        const can = this.mine();
        $('#hint').hidden = Boolean(this.controller?.isOnline); // ヒントはローカル対戦だけ
        $('#hint').disabled = !can || this.canCount(); // 点の申告には、おすすめを出さない
        document.querySelectorAll('.recommended').forEach(el => el.classList.remove('recommended'));
        const hint = this.hint;
        if (!hint || this.controller?.isOnline || hint.at !== this.controller?.game.commands.length || !can) {
            this.hint = null;
            return;
        }
        const c = hint.command;
        [...(c.cards ?? []), ...(c.card ? [c.card] : [])].forEach(card => $(`#hand .card[data-card="${card}"]`)?.classList.add('recommended'));
        $(`#actions [data-act="${c.type}"]`)?.classList.add('recommended');
    }

    // 配った手札を、左から順に置く
    dealIn() {
        if (reducedMotion()) return;
        document.querySelectorAll('#hand .card').forEach((el, i) => {
            el.animate([{ transform: 'translateY(-30px)', opacity: 0 }, { transform: 'none', opacity: 1 }],
                { duration: Motion.ms(260), delay: Motion.ms(i * 40), easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' });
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
        const can = this.mine() || this.canNext() || this.canCount();
        if (!can) this.picked = [];
        else if (this.view.phase === 'play') this.picked = this.picked.filter(c => this.legalCards().includes(c)).slice(0, 1);
        else if (this.view.phase === 'crib') this.picked = this.picked.filter(c => this.view.hand.includes(c)).slice(0, this.view.give);
        this.renderHand();
        this.renderCenter();
        this.renderActions();
        // 自分が操作できるようになったら知らせる（交代で遊ぶときは、受け渡しのあと）
        if (can && !this.couldAct) music.play('turn', { delay: 0.15 });
        this.couldAct = can;
        if (this.view.phase === 'end' && !$('#result').open) this.showResult({ scores: this.view.players.map(p => p.score), winners: this.view.winners });
    }

    // ---- 描く ----

    render() {
        if (!this.display) return;
        this.renderTop();
        this.renderBoard();
        this.renderSeats();
        this.renderMe();
        this.renderCenter();
        this.renderHand();
        this.renderActions();
    }

    renderTop() {
        const d = this.display;
        $('#round-info').textContent = d.phase === 'end' ? '結果' : `ハンド${d.round}・目標${d.target}点`;
    }

    renderBoard() {
        const d = this.display;
        // 4人（組）の溝は2本。同じ組の2人は同じ点なので、席0・1で表す
        const tracks = d.teams ? d.players.slice(0, 2) : d.players;
        const key = `${d.target}-${tracks.length}`;
        if (this.boardTarget !== key) {
            $('#board').innerHTML = boardHtml(d.target, tracks.length);
            this.boardTarget = key;
        }
        const svg = $('#board .board-svg');
        const mine = d.teams ? sideOf(d.you, 4) : d.you;
        renderPegs(svg, tracks, d.target, mine);
        renderBoardNames(svg, tracks, mine, (seat, max) => {
            if (d.teams) return this.isHotseat() ? `組${seat + 1}` : seat === mine ? 'あなたの組' : '相手の組';
            const name = this.nameOf(seat);
            return escapeHtml(name.length > max ? `${name.slice(0, max)}…` : name);
        });
    }

    // 席の様子（考え中）
    thinkingHtml(seat) {
        const d = this.display;
        const acting = d.phase !== 'end' && d.actors.includes(seat) && d.players[seat].isCPU;
        return acting ? '<span class="thinking" aria-label="考えています"><i></i><i></i><i></i></span>' : '';
    }

    // ほかの人の席を、左どなりから順に並べる
    renderSeats() {
        const d = this.display;
        const n = d.players.length;
        const seats = Array.from({ length: n - 1 }, (_, k) => d.players[(d.you + k + 1) % n]).map(p => {
            const active = d.phase !== 'end' && d.actors.includes(p.id) && d.phase !== 'show';
            const backs = Array.from({ length: p.count }, () => backHtml()).join('');
            const dealer = d.dealer === p.id ? '<span class="s-tag" title="このハンドの親（クリブを数える）">親</span>' : '';
            const mate = this.isMate(p.id) ? '<span class="s-tag">味方</span>' : '';
            // 3人以上は幅が狭いので、点は得点盤に任せる
            const score = n === 2 ? `<span class="s-score">${p.score}点</span>` : '';
            return `<div class="seat ${active ? 'active' : ''}" data-seat="${p.id}">
            <div class="s-line"><span class="s-name">${escapeHtml(this.nameOf(p.id))}</span>${mate}${dealer}${this.thinkingHtml(p.id)}${score}</div>
            <div class="opp-hand" aria-label="手札 ${p.count}枚">${backs}</div>
        </div>`;
        });
        $('#seats').innerHTML = seats.join('');
    }

    renderMe() {
        const d = this.display;
        const me = d.players[d.you];
        const active = d.phase !== 'end' && d.actors.includes(me.id) && d.phase !== 'show';
        const dealer = d.dealer === me.id ? '<span class="s-tag" title="このハンドの親（クリブを数える）">親</span>' : '';
        $('#me').className = `me ${active ? 'active' : ''}`;
        $('#me').innerHTML = `<span class="me-name">${escapeHtml(this.nameOf(me.id))}</span>${dealer}<span class="s-score">${me.score}点</span>`;
    }

    // 場：スターターとクリブ、ペギングの場の札、数え合わせ
    renderCenter() {
        const d = this.display;
        if (!d) return;
        if (d.show && (d.phase === 'show' || d.phase === 'end')) {
            $('#center').innerHTML = this.showHtml(d);
            return;
        }
        const cribOwner = d.dealer === d.you ? 'あなたの' : this.isMate(d.dealer) ? '味方の' : '相手の';
        const starter = d.starter ? cardHtml(d.starter) : backHtml();
        const cribCards = Array.from({ length: Math.min(4, Math.ceil(d.cribCount / 1)) }, (_, i) => `<span class="crib-card" style="--i:${i}">${backHtml()}</span>`).join('');
        const inPlay = d.phase === 'play';
        const count = inPlay ? `<div class="count-box" aria-label="場の合計"><span>合計</span><b>${d.count}</b><span class="limit">/ ${COUNT_LIMIT}</span></div>` : '';
        const sequence = inPlay ? `<div class="sequence" aria-label="場の札">${d.sequence.map(s => `<span class="seq-card ${s.seat === d.you || this.isMate(s.seat) ? 'mine' : 'theirs'}">${cardHtml(s.card)}</span>`).join('')}</div>` : '';
        const hotseat = this.isHotseat();
        const ownerName = d.dealer === d.you ? (hotseat ? `${this.nameOf(d.you)}` : 'あなた') : this.nameOf(d.dealer);
        let note = '';
        if (d.phase === 'crib') {
            const gets = d.dealer === d.you ? '自分' : this.isMate(d.dealer) ? '味方' : '相手';
            note = d.cribDone[d.you] ? 'ほかの人がクリブに出すのを待っています'
                : `手札から${d.give}枚を、<b>${escapeHtml(ownerName)}のクリブ</b>に出します（${gets}の得点になります）`;
        } else if (inPlay) {
            note = d.turn === d.you ? `札を1枚出します（合計${COUNT_LIMIT}まで）` : `<b>${escapeHtml(this.nameOf(d.turn))}</b>の番`;
        }
        const crib = `<div class="stack crib-stack"><span class="stack-cards">${cribCards || '<span class="crib-empty"></span>'}</span><span class="stack-label">${cribOwner}クリブ ${d.cribCount}枚</span></div>`;
        $('#center').innerHTML = `<div class="deck-row">
            <div class="stack starter-stack"><span class="stack-cards">${starter}</span><span class="stack-label">${d.starter ? 'スターター' : '山札'}</span></div>
            ${crib}${count}
        </div>${sequence}<div class="field-note">${note}</div>`;
    }

    // 数え合わせの盤：手札4枚とスターター、点の内訳
    showHtml(d) {
        const show = d.show;
        const owner = show.owner;
        const who = `${escapeHtml(this.nameOf(owner))}の${show.kind === 'crib' ? 'クリブ' : '手札'}`;
        const hl = this.highlight === null ? new Set() : new Set(show.items[this.highlight]?.cards ?? []);
        const cardsHtml = show.cards.map(c => cardHtml(c, { cls: hl.has(c) ? 'hl' : hl.size > 0 ? 'dim' : '' })).join('');
        const starter = cardHtml(show.starter, { cls: `starter ${hl.has(show.starter) ? 'hl' : hl.size > 0 ? 'dim' : ''}` });
        const rows = (show.total === null ? [] : show.items).map((item, i) => `<li data-idx="${i}" class="${this.highlight === i ? 'on' : ''}" role="button" tabindex="0">
            <span class="it-kind">${showLabel(item)}</span>
            <span class="it-cards">${item.cards.map(c => cardHtml(c, { cls: 'mini' })).join('')}</span>
            <b class="it-pts">+${item.points}</b></li>`).join('');
        const empty = show.total === null ? '<li class="none"><span class="it-kind">点を数えて申告します。内訳は、そのあと出ます</span></li>'
            : show.items.length === 0 ? '<li class="none"><span class="it-kind">点なし</span></li>' : '';
        const note = show.declared === undefined ? '' : `<span class="show-declared">申告 ${show.declared}点${show.bonus > 0 ? `・相手 +${show.bonus}` : ''}</span>`;
        return `<div class="show-panel">
            <div class="show-head"><span class="show-who">${who}</span>${note}<span class="show-total">${show.total === null ? '?' : show.total}点</span></div>
            <div class="show-cards">${cardsHtml}<span class="plus">＋</span>${starter}</div>
            <ul class="show-items">${rows}${empty}</ul>
        </div>`;
    }

    renderHand() {
        const d = this.display;
        if (!d) return;
        const cover = this.handoffPending();
        const view = this.view;
        if (cover) {
            const name = escapeHtml(view.players[view.you].name);
            $('#hand').className = 'hand cover';
            $('#hand').innerHTML = `<div class="handoff"><p><b>${name}</b>の番です。端末を渡してください。</p>
                <button type="button" class="btn primary" data-act="handoff">手札を見る</button></div>`;
            return;
        }
        const crib = this.canCrib();
        const play = this.canPlayCard();
        const legal = play ? this.legalCards() : [];
        const cardOf = (card) => {
            const cls = [this.picked.includes(card) ? 'picked' : '', play && !legal.includes(card) ? 'unplayable' : ''].join(' ');
            return cardHtml(card, { cls, attrs: crib || play ? 'role="button"' : '' });
        };
        $('#hand').className = `hand ${crib || play ? 'playable' : ''}`;
        $('#hand').innerHTML = `<div class="hand-row">${sortCards(d.hand).map(cardOf).join('')}</div>`;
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
        if (this.handoffPending()) {
            $('#actions').innerHTML = '';
            this.markHint();
            return;
        }
        let html = '';
        const label = (text, cls = '') => `<span class="act-label ${cls}">${text}</span>`;
        if (this.canCrib()) {
            const n = this.picked.length;
            const ready = n === view.give;
            html = `${label(ready ? `${this.picked.map(cardText).join(' ')}を、クリブに出します` : `クリブに出す札を、あと${view.give - n}枚選びます`, ready ? '' : 'muted')}<div class="act-buttons">
                <button class="btn primary" data-act="crib" ${ready ? '' : 'disabled'}>クリブに出す</button></div>`;
        } else if (this.canPlayCard()) {
            const card = this.picked[0];
            let text = `出す札を選びます（合計${view.count}）`;
            let cls = 'muted';
            if (card) {
                const result = pegPoints([...view.sequence.map(s => s.card), card]);
                const items = result.items.map(pegLabel).join('・');
                text = `${cardText(card)}を出すと、合計<span class="count">${result.count}</span>${result.total > 0 ? `（${items} +${result.total}）` : ''}`;
                cls = result.total > 0 ? '' : 'muted';
            }
            html = `${label(text, cls)}<div class="act-buttons">
                <button class="btn primary" data-act="play" ${card ? '' : 'disabled'}>出す</button></div>`;
        } else if (this.canCount()) {
            const who = this.isHotseat() ? `${escapeHtml(this.nameOf(view.show.owner))}：` : '';
            html = `${label(`${who}この札の点を申告します`, 'muted')}<div class="act-buttons count-buttons">
                <button class="btn secondary" data-act="minus" aria-label="1点減らす">−</button>
                <b class="count-value">${this.declared}点</b>
                <button class="btn secondary" data-act="plus" aria-label="1点増やす">＋</button>
                <button class="btn secondary" data-act="plus5" aria-label="5点増やす">＋5</button>
                <button class="btn primary" data-act="count">申告</button></div>`;
        } else if (this.canNext()) {
            const show = view.show;
            const n = view.players.length;
            const next = show.kind === 'crib' ? '次のハンドへ進みます' : show.step === n - 1 ? '次は、クリブを数えます' : show.step === n - 2 ? '次は、親の手札を数えます' : '次の人の手札を数えます';
            html = `${label(next, 'muted')}<div class="act-buttons">
                <button class="btn primary" data-act="next">次へ</button></div>`;
        } else if (this.idle() && view.phase === 'crib' && view.cribDone[view.you]) {
            html = label('ほかの人のクリブを待っています', 'muted');
        } else if (this.idle() && view.phase === 'play' && view.turn !== view.you) {
            html = label(`${escapeHtml(this.nameOf(view.turn))}の番`, 'muted');
        } else if (this.idle() && view.phase === 'show') {
            html = label(`${escapeHtml(this.nameOf(view.actors[0]))}が${view.show.total === null ? '数えています' : '「次へ」を押すのを待っています'}`, 'muted');
        }
        $('#actions').innerHTML = html;
        this.markHint();
    }

    // ---- ダイアログ ----

    showLog() {
        const logs = this.view?.logs ?? [];
        $('#log').innerHTML = logs.map(text => `<li class="${/^第\d+ハンド/.test(text) ? 'head' : ''}">${escapeHtml(text)}</li>`).join('');
        $('#log-dialog').showModal();
        $('#log').scrollTop = $('#log').scrollHeight;
    }

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する。1台で交代する対戦は誰の記録か分からないので送らない
    // id はシードから作る（同じ対戦を2回数えない）
    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || controller.humans > 1 || !view || !(view.phase === 'end')) return;
        const id = `${GAME}-${controller.game.options.seed}`;
        if (this.recordedId === id) return;
        this.recordedId = id;
        recordResult({ game: GAME, id, outcome: outcomeFromWinners(view.winners, view.you, view.players.length) });
    }

    showResult({ scores, winners, skunk }) {
        if (this.lookedAt && this.lookedAt === this.controller) return; // 盤を見ている間は、出し直さない
        this.recordLocalResult(this.view);
        if ($('#result').open) return;
        const players = this.view.players;
        const you = this.view.you;
        const hotseat = this.isHotseat();
        const winner = winners[0];
        const mine = winners.length > 1 ? 'あなたの組の勝ち' : 'あなたの勝ち';
        const theirs = winners.length > 1 ? `${winners.map(seat => players[seat].name).join('・')}の組の勝ち` : `${players[winner].name}の勝ち`;
        $('#result-title').textContent = !hotseat && winners.includes(you) ? mine : theirs;
        $('#result-list').innerHTML = [...players.keys()].sort((a, b) => scores[b] - scores[a]).map((seat, i) => `<li class="${winners.includes(seat) ? 'winner' : ''} ${seat === you && !hotseat ? 'mine' : ''}">
            <span class="r-rank">${i + 1}</span><span class="r-name">${escapeHtml(this.nameOf(seat))}</span>
            <b class="r-score">${scores[seat]}</b></li>`).join('');
        const skunkText = skunk === 2 ? `負けた人は目標の半分に届きませんでした（ダブルスキンク）` : skunk === 1 ? '負けた人は目標の4分の3に届きませんでした（スキンク）' : '';
        $('#result-note').textContent = skunkText;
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
