/**
 * 画面（タイトル・ゲーム・ラウンドの結果・最後の結果・履歴・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 届いたイベントを順に再生して見せる（各イベントには、その時点の全員に見せてよい状態が付いている）
 * 自分の手札は、配る・引く・山を取る・組を出す・捨てるのイベントで追いかける（再生の途中では、ビューの手札より遅れている）
 * 席は、相手を上に、自分を下に置く。手札の札は何枚でも選べて、選んだ札で「組を出す」「山を取る」「捨てる」
 */

import {
    TARGET_CHOICES, MIN_PLAYERS, MAX_PLAYERS, OUT_BONUS, cardText, sortCards, normalizeTarget, isWild, isCanasta, isNaturalCanasta,
    handPoints, autoGroups, evaluateMeld, pileProblem, pileTakeProblem, rankText, isBlack3, isFrozen, meldCounts,
    VARIANTS, normalizeVariant, outProblem, HF_ROUNDS, HF_TAKE
} from './game.js';
import { LEVELS, normalizeLevel, suggest, findTake } from './cpu-player.js';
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

const GAME = 'canasta';
const SETTINGS_KEY = 'canasta.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3', 'CPU4'];
const SORT_MODES = { rank: '数字順', suit: 'マーク順' };
// 再生の間（ミリ秒）
const STEP_MS = { deal: 700, draw: 420, takePile: 700, meld: 640, discard: 400 };
const BANNER_MS = 1000;

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const normalizeSort = (mode) => (Object.hasOwn(SORT_MODES, mode) ? mode : 'rank');
const without = (hand, cards) => hand.filter(c => !cards.includes(c));

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = JSON.parse(localStorage.getItem(key) ?? '{}');
        return { level: normalizeLevel(saved.level), target: normalizeTarget(saved.target), sort: normalizeSort(saved.sort), variant: normalizeVariant(saved.variant) };
    } catch {
        return { level: 'normal', target: normalizeTarget(), sort: 'rank', variant: 'canasta' };
    }
}

function saveSettings(settings) {
    try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch { /* 保存できない環境でも遊べるようにする */ }
}

// 組の札を、本物を先に・ワイルドを後ろにして並べる
const meldCards = (meld) => [...meld.cards.filter(c => !isWild(c)), ...meld.cards.filter(isWild)];

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.display = null;    // 画面に描いている状態（再生の途中ではビューより遅れている）
        this.queue = [];        // まだ再生していないイベント
        this.timer = null;
        this.paused = false;    // ラウンドの結果を見ている間は、再生を止める
        this.lastSeq = 0;
        this.selected = new Set();   // 選んだ札（何枚でも）
        this.fresh = [];        // 山から取って、まだ手札にある札（印を付ける）
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）。部屋の設定で、目標の点と CPU の強さを選ぶ
        this.online = new NetplayLobby({
            title: 'カナスタ',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 600,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [
                { key: 'variant', label: 'ルール', options: Object.entries(VARIANTS).map(([value, label]) => ({ value, label })) },
                { key: 'target', label: '目標点（カナスタ）', options: TARGET_CHOICES.map(n => ({ value: String(n), label: `${n}点` })) },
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
        this.selected = new Set();
        this.fresh = [];
        this.queue = [];
        this.paused = false;
        this.couldAct = false;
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
        const { target, level, variant } = this.settings;
        const cpuName = CPU_NAMES[0];
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, { name: cpuName, isCPU: true }];
        this.startGame({ players, options: { target, ...(variant === 'handfoot' && { variant }) }, level });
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
        choose('#variant', 'data-variant', (b) => { this.settings.variant = normalizeVariant(b.dataset.variant); });
        choose('#level', 'data-level', (b) => { this.settings.level = normalizeLevel(b.dataset.level); });
        choose('#target', 'data-target', (b) => { this.settings.target = normalizeTarget(b.dataset.target); });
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
            if (card) this.toggleCard(card.dataset.card);
        });
        $('#stock-btn').addEventListener('click', () => this.act('draw'));
        $('#discard-btn').addEventListener('click', () => this.act('take'));
        $('#my-melds').addEventListener('click', (event) => {
            const meld = event.target.closest('.meld[data-meld]');
            if (meld) this.tapMeld(meld.dataset.meld);
        });
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (!button || button.disabled) return;
            this.act(button.dataset.act);
        });
        $('#me').addEventListener('click', (event) => {
            if (event.target.closest('.sort-btn')) {
                const modes = Object.keys(SORT_MODES);
                this.settings.sort = modes[(modes.indexOf(this.settings.sort) + 1) % modes.length];
                saveSettings(this.settings);
                this.renderMe();
                this.renderHand();
            } else if (event.target.closest('.clear-btn')) this.clearSelection();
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
        $('#variant').innerHTML = Object.entries(VARIANTS).map(([key, label]) => segment('variant', key, label, key === s.variant)).join('');
        $('#target-row').hidden = s.variant === 'handfoot'; // ハンド&フットは4ラウンドで決まる
    }

    renderTitleArt() {
        $('#title-art').innerHTML = ['AS0', 'KH0', 'XJ0', '2D0', 'QC0'].map((card, i) => cardHtml(card, { cls: `fan fan-${i}` })).join('');
    }

    // ---- 操作 ----

    idle() {
        return this.queue.length === 0 && this.timer === null && !this.stepping && !this.paused;
    }

    mine() {
        const view = this.view;
        return !!view && this.idle() && view.turn === view.you && view.phase !== 'end';
    }

    canDraw() {
        return this.mine() && this.view.phase === 'draw';
    }

    canMeld() {
        return this.mine() && this.view.phase === 'meld';
    }

    canAct() {
        return this.canDraw() || this.canMeld();
    }

    me() {
        return this.view.players[this.view.you];
    }

    // ハンド&フットの対局か
    isHf() {
        return this.view?.variant === 'handfoot';
    }

    // 手札が0・1枚になる出し方ができないときの理由（できれば null）
    outError(melds, restCount) {
        return outProblem({ melds, restCount, hf: this.isHf(), inFoot: this.me().inFoot });
    }

    // 選んでいる札（今の手札にあるものだけ）
    selection() {
        return [...this.selected].filter(c => this.view.hand.includes(c));
    }

    clearSelection() {
        this.selected = new Set();
        this.hint = null;
        this.renderHand();
        this.renderActions();
        this.renderMelds();
        this.renderMe();
    }

    toggleCard(card) {
        if (!this.canAct()) return;
        music.play(this.selected.has(card) ? 'cancel' : 'select');
        if (this.selected.has(card)) this.selected.delete(card);
        else this.selected.add(card);
        this.renderHand();
        this.renderMelds();
        this.renderActions();
        this.renderMe();
    }

    reject(message) {
        music.play('error');
        this.toast(message);
    }

    // 選んだ札を、組にして出せるか。target はワイルドを足す組の数字。返す値：{ groups, result } か { error }
    planMeld(target = null) {
        const me = this.me();
        const cards = this.selection();
        if (cards.length === 0) return { error: '出す札を選びます' };
        const grouped = autoGroups(cards, me.melds, { target });
        if (grouped.error) return { error: grouped.error };
        const result = evaluateMeld({ hand: this.view.hand, melds: me.melds, minMeld: me.minMeld }, grouped.groups);
        if (!result.ok) return { error: result.error };
        const out = this.outError(result.melds, this.view.hand.length - result.used.length);
        if (out) return { error: out };
        return { groups: grouped.groups, result };
    }

    // 山を取る手。ビューと選んだ札が同じあいだは1回だけ作り、文・手札の印・送る手で同じものを使う
    planTake() {
        const key = this.selection().join();
        if (this.takePlan?.view !== this.view || this.takePlan.key !== key) {
            this.takePlan = { view: this.view, key, plan: this.buildTake() };
        }
        return this.takePlan.plan;
    }

    // 札を選んでいないときに取れない理由
    noTakeReason() {
        const view = this.view;
        const me = this.me();
        const top = view.discard.at(-1);
        const rank = rankText(top[0]);
        const hf = this.isHf();
        const frozen = !hf && isFrozen(view.discard, me.melds);
        const existing = me.melds.some(m => m.rank === top[0]);
        const same = view.hand.filter(c => !isWild(c) && c[0] === top[0]).length;
        const wild = view.hand.some(isWild);
        if (hf && same < 2) return `手札に${rank}が2枚必要です`;
        if (frozen && existing) return '凍結中は、すでに組のある数字の札では山を取れません';
        if (frozen && same < 2) return `凍結中：手札に${rank}が2枚必要です`;
        if (!existing && same === 0) return `手札に${rank}がないので、山は取れません`;
        if (!existing && same === 1 && !wild) return `${rank}がもう1枚か、ワイルドが必要です`;
        if (me.melds.length === 0) return `はじめの組の${me.minMeld}点に届く出し方が見つかりません`;
        if (!hf && !me.melds.some(isCanasta) && view.hand.length + view.discard.length <= 4) return 'カナスタがないと、手札を0枚・1枚にはできません';
        return '今の手札では取れません';
    }

    // 取るときに手札から出るものを、文にする（plan の groups と result だけから作る）
    takeText(plan) {
        const top = this.view.discard.at(-1);
        const count = plan.result.used.length;
        const wilds = plan.result.used.filter(isWild).length;
        const taken = this.isHf() ? Math.min(HF_TAKE, this.view.discard.length) : this.view.discard.length;
        const head = `山（${taken}枚）を取って`;
        if (plan.groups.length > 3) return `${head}、${plan.auto ? '印の' : '選んだ'}${count}枚を出します（${wilds > 0 ? `ワイルド${wilds}・` : ''}${plan.result.points}点）`;
        const parts = plan.groups.map(g => {
            const w = g.cards.filter(isWild).length;
            return `${rankText(g.rank)}×${g.cards.length + (g.rank === top[0] ? 1 : 0)}${w > 0 ? `（W${w}）` : ''}`;
        });
        return `${head}、${parts.join('・')}を出します（${plan.result.points}点）`;
    }

    // 山を取れるか。札を選んでいなければ、取れる組を自動で探す。返す値：{ groups, result, auto } か { error }
    buildTake() {
        const view = this.view;
        const me = this.me();
        const pile = view.discard;
        const top = pile.at(-1);
        const first = pileProblem({ pile, melds: me.melds });
        if (first) return { error: first };
        const cards = this.selection();
        let groups;
        let auto = false;
        if (cards.length === 0) {
            groups = findTake(view);
            auto = true;
            if (!groups) return { error: this.noTakeReason() };
        } else {
            const grouped = autoGroups(cards, me.melds, { top });
            if (grouped.error) return { error: grouped.error };
            groups = grouped.groups;
        }
        const hf = this.isHf();
        const problem = pileTakeProblem({ pile, melds: me.melds, hf }, groups);
        if (problem) return { error: problem };
        const result = evaluateMeld({ hand: view.hand, melds: me.melds, minMeld: me.minMeld, top, hf }, groups);
        if (!result.ok) return { error: result.error };
        const taken = hf ? Math.min(HF_TAKE, pile.length) : pile.length;
        const out = this.outError(result.melds, view.hand.length - result.used.length + taken - 1);
        if (out) return { error: out };
        return { groups, result, auto };
    }

    act(act) {
        if (act === 'draw') {
            if (!this.canDraw()) return undefined;
            if (this.view.stockCount === 0) return this.reject('山札がありません');
            this.selected = new Set();
            return this.controller?.send({ type: 'draw' });
        }
        if (act === 'take') {
            if (!this.canDraw()) return undefined;
            const plan = this.planTake();
            if (plan.error) return this.reject(plan.error);
            this.selected = new Set();
            return this.controller?.send({ type: 'takePile', groups: plan.groups });
        }
        if (act === 'meld') {
            if (!this.canMeld()) return undefined;
            const plan = this.planMeld();
            if (plan.error) return this.reject(plan.error);
            this.selected = new Set();
            return this.controller?.send({ type: 'meld', groups: plan.groups });
        }
        if (act === 'discard') {
            if (!this.canMeld()) return undefined;
            const cards = this.selection();
            if (cards.length !== 1) return this.reject('捨てる札を1枚選びます');
            const out = this.view.hand.length === 1 ? this.outError(this.me().melds, 0) : null;
            if (out) return this.reject(this.isHf() ? out : 'カナスタがないと、上がれません');
            this.selected = new Set();
            return this.controller?.send({ type: 'discard', card: cards[0] });
        }
        return undefined;
    }

    // 選んだ札を、自分の組に足す
    tapMeld(rank) {
        if (!this.canMeld()) return;
        if (this.selection().length === 0) return this.reject('足す札を選んでから、足したい組を押します');
        const plan = this.planMeld(rank);
        if (plan.error) return this.reject(plan.error);
        this.selected = new Set();
        this.controller?.send({ type: 'meld', groups: plan.groups });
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

    // 山から取って、まだ手札にある札に印を付ける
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

    // この出来事で、新しくカナスタになった組があるか（描き直す前の display と比べる）
    becameCanasta(event) {
        const before = this.display.players[event.seat].melds;
        return event.state.players[event.seat].melds.some(m => isCanasta(m) && !before.some(b => b.rank === m.rank && isCanasta(b)));
    }

    // イベントを display に当てて描く。次までの間（ミリ秒）を返す。null なら止める
    step(event) {
        const you = this.view.you;
        this.playSound(event);
        switch (event.type) {
        case 'deal':
            this.display = this.withState(event, { hand: event.hand });
            this.selected = new Set();
            this.fresh = [];
            this.render();
            this.dealIn();
            return STEP_MS.deal;
        case 'turn':
            this.display = this.withState(event);
            this.selected = new Set();
            this.render();
            return 0;
        case 'draw': {
            const mine = event.seat === you;
            const from = rectOf($('#stock-btn .card')) ?? rectOf($('#stock-btn'));
            // ハンド&フットは2枚引く（cards）
            const drawn = mine ? (event.cards ?? (event.card ? [event.card] : [])) : [];
            const hand = drawn.length > 0 ? [...this.display.hand, ...drawn] : this.display.hand;
            this.display = this.withState(event, { hand });
            this.fresh = this.fresh.filter(c => hand.includes(c));
            this.render();
            if (drawn.length > 0) {
                drawn.forEach(card => {
                    const target = $(`#hand .card[data-card="${card}"]`);
                    fly(cardHtml(card), from, rectOf(target), { hide: target, size: rectOf(target) });
                });
            } else {
                fly(backHtml(), from, rectOf(this.seatEl(event.seat)));
            }
            if (event.reds.length > 0) this.banner('赤の3！');
            return STEP_MS.draw;
        }
        case 'takePile': {
            const mine = event.seat === you;
            const from = rectOf($('#discard-btn .card')) ?? rectOf($('#discard-btn'));
            const became = this.becameCanasta(event);
            // 山の残り（上の札以外）が手札に入り、出した札が手札から消える
            const next = mine ? without(sortCards([...this.display.hand, ...event.pile.filter(c => c !== event.top)]), event.melded) : this.display.hand;
            this.display = this.withState(event, { hand: next });
            this.fresh = mine ? event.pile.filter(c => c !== event.top && next.includes(c)) : this.fresh;
            this.render();
            fly(backHtml(), from, rectOf(this.seatEl(event.seat)));
            this.banner(became ? 'カナスタ！' : `${this.nameOf(event.seat)}：山を取った`);
            return STEP_MS.takePile;
        }
        case 'meld': {
            const from = this.sourceRect(event.seat, event.melded[0]);
            const became = this.becameCanasta(event);
            this.display = this.withState(event, { hand: event.seat === you ? without(this.display.hand, event.melded) : this.display.hand });
            this.fresh = this.fresh.filter(c => this.display.hand.includes(c));
            this.render();
            const target = this.meldsEl(event.seat);
            fly(cardHtml(event.melded[0]), from, rectOf(target?.lastElementChild ?? target));
            if (became) this.banner('カナスタ！');
            return STEP_MS.meld;
        }
        case 'foot': {
            const mine = event.seat === you;
            this.display = this.withState(event, { hand: mine ? [...event.cards] : this.display.hand });
            if (mine) {
                this.selected = new Set();
                this.fresh = [];
            }
            this.render();
            if (mine) this.dealIn();
            this.banner(`${this.nameOf(event.seat)}：フット！`);
            return STEP_MS.takePile;
        }
        case 'discard': {
            const from = this.sourceRect(event.seat, event.card);
            this.display = this.withState(event, { hand: event.seat === you ? without(this.display.hand, [event.card]) : this.display.hand });
            this.fresh = this.fresh.filter(c => this.display.hand.includes(c));
            this.render();
            const target = $('#discard-btn .card');
            fly(cardHtml(event.card), from, rectOf(target), { hide: target, size: rectOf(target) });
            return STEP_MS.discard;
        }
        case 'roundEnd':
            this.display = this.withState(event, { hand: [] });
            this.selected = new Set();
            this.fresh = [];
            this.render();
            this.showRoundResult(event, this.queue[0]?.type === 'end');
            this.paused = true;
            return null;
        case 'end':
            this.display = this.withState(event, { hand: [] });
            this.render();
            this.showResult(event);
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
        case 'takePile': return music.play('capture');
        case 'meld': return music.play(event.seat === you ? 'place' : 'notify');
        case 'foot': return music.play('shuffle');
        case 'discard': return event.seat === you ? music.play('place') : music.play('notify');
        case 'roundEnd': return event.out === null ? music.play('notify') : music.play(event.out === you ? 'gain' : 'notify');
        case 'end': return music.play(event.winners.includes(you) ? 'win' : 'lose');
        }
    }

    // ---- ヒント ----

    showHint() {
        if (!this.canAct() || this.controller?.isOnline) return;
        const command = suggest(this.controller.game, this.view.you);
        if (!command) return;
        music.play('select');
        this.hint = { at: this.controller.game.commands.length, command };
        this.selected = new Set(command.groups ? command.groups.flatMap(g => g.cards) : command.card ? [command.card] : []);
        this.renderHand();
        this.renderMelds();
        this.renderActions();
        this.renderPiles();
        this.renderMe();
    }

    // おすすめの札・山札・山・操作のボタンに .recommended を付ける。盤面が進んだら消す
    markHint() {
        const can = this.canAct();
        $('#hint').hidden = Boolean(this.controller?.isOnline); // ヒントはローカル対戦だけ
        $('#hint').disabled = !can;
        document.querySelectorAll('.recommended').forEach(el => el.classList.remove('recommended'));
        const hint = this.hint;
        if (!hint || this.controller?.isOnline || hint.at !== this.controller?.game.commands.length || !can) {
            this.hint = null;
            return;
        }
        const c = hint.command;
        const act = { draw: 'draw', takePile: 'take', meld: 'meld', discard: 'discard' }[c.type];
        if (c.type === 'draw') $('#stock-btn')?.classList.add('recommended');
        if (c.type === 'takePile') $('#discard-btn')?.classList.add('recommended');
        const cards = c.groups ? c.groups.flatMap(g => g.cards) : c.card ? [c.card] : [];
        cards.forEach(card => $(`#hand .card[data-card="${card}"]`)?.classList.add('recommended'));
        $(`#actions [data-act="${act}"]`)?.classList.add('recommended');
    }

    // 席の要素（自分は自分の欄）
    seatEl(seat) {
        return seat === this.view.you ? $('#me') : $(`.seat[data-seat="${seat}"]`);
    }

    meldsEl(seat) {
        return seat === this.view.you ? $('#my-melds') : $('#opp-melds');
    }

    // 配った手札を、左から順に置く
    dealIn() {
        if (reducedMotion()) return;
        document.querySelectorAll('#hand .card').forEach((el, i) => {
            el.animate([{ transform: 'translateY(-30px)', opacity: 0 }, { transform: 'none', opacity: 1 }],
                { duration: Motion.ms(260), delay: Motion.ms(i * 24), easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' });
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
        const canAct = this.canAct();
        const mineHand = this.view.hand;
        this.selected = canAct ? new Set([...this.selected].filter(c => mineHand.includes(c))) : new Set();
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
        const goal = d.variant === 'handfoot' ? `R${d.round}/${HF_ROUNDS}` : `R${d.round}・目標${d.target}点`;
        $('#round-info').textContent = d.phase === 'end' ? '結果' : goal;
    }

    // 席の様子（考え中）
    thinkingHtml(p) {
        const d = this.display;
        const acting = d.phase !== 'end' && d.turn === p.id;
        return acting && p.id !== this.view.you ? '<span class="thinking" aria-label="考えています"><i></i><i></i><i></i></span>' : '';
    }

    // ハンド&フットの、伏せたフットの印
    footHtml(p) {
        if (this.display.variant !== 'handfoot') return '';
        return `<span class="s-tag" title="フット（伏せた札）">${p.inFoot ? 'フット中' : `足${p.footCount}`}</span>`;
    }

    renderSeats() {
        const d = this.display;
        const you = this.view.you;
        const p = d.players[1 - you];
        const active = d.phase !== 'end' && d.turn === p.id;
        const backs = Array.from({ length: Math.min(p.count, 14) }, () => backHtml()).join('');
        const dealer = d.dealer === p.id ? '<span class="s-tag" title="このラウンドの配る人">親</span>' : '';
        const red = p.red3.length > 0 ? `<span class="s-red" title="赤の3">赤3×${p.red3.length}</span>` : '';
        $('#seats').innerHTML = `<div class="seat ${active ? 'active' : ''}" data-seat="${p.id}">
            <div class="s-line"><span class="s-name">${escapeHtml(p.name)}</span>${dealer}${this.footHtml(p)}${red}${this.thinkingHtml(p)}<span class="s-score">${p.score}点</span></div>
            <div class="opp-hand" aria-label="手札 ${p.count}枚">${backs}<span class="opp-count">${p.count}枚</span></div>
        </div>`;
    }

    // 山札と捨て札の山。取れるときは光る
    renderPiles() {
        const d = this.display;
        if (!d) return;
        const draw = this.canDraw();
        const top = d.pileTop;
        const stock = $('#stock-btn');
        const discard = $('#discard-btn');
        const me = d.players[this.view.you];
        const problem = top ? pileProblem({ pile: [top], melds: me.melds }) : 'なし';
        stock.className = `pile ${draw && d.stockCount > 0 ? 'tap' : draw ? 'no' : ''}`;
        stock.innerHTML = d.stockCount > 0 ? `${backHtml()}<span class="pile-count">${d.stockCount}</span>` : '';
        discard.className = `pile ${draw && !problem ? 'tap' : draw ? 'no' : ''}`;
        const mark = top && problem && d.phase !== 'end' ? '<span class="pile-tag">止め</span>' : top && d.phase !== 'end' && d.variant !== 'handfoot' && (d.pileWild || me.melds.length === 0) ? '<span class="pile-tag frozen">凍結</span>' : '';
        discard.innerHTML = top ? `${cardHtml(top)}<span class="pile-count">${d.pileCount}</span>${mark}` : '';
        let note = '';
        const turnName = d.turn === null ? '' : this.nameOf(d.turn);
        if (d.phase === 'end') note = 'ゲーム終了';
        else if (d.turn === this.view.you) {
            if (d.phase === 'draw') note = problem ? '山札から引きます（山は取れません）' : '山札から引くか、手札を選んで山を取ります';
            else note = '組を出すか、1枚捨てて番を終えます';
        } else note = `<b>${escapeHtml(turnName)}</b>の番`;
        const need = me.melds.length === 0 && d.phase !== 'end' ? `<br>はじめの組：<b>${me.minMeld}点</b>以上` : '';
        const out = d.phase === 'end' || d.hand.length > 5 ? ''
            : d.variant !== 'handfoot' ? (me.melds.some(isCanasta) ? '' : '<br>上がるにはカナスタが必要')
                : me.inFoot && outProblem({ melds: me.melds, restCount: 0, hf: true, inFoot: true }) ? '<br>上がるには2種のカナスタが必要' : '';
        $('#field-note').innerHTML = note + need + out;
    }

    // 組の表示。自分の組は、足す札を選んでいるとき押せる
    meldHtml(meld, { target, mine, picked }) {
        const canasta = isCanasta(meld);
        const cls = ['meld', canasta ? (isNaturalCanasta(meld) ? 'canasta natural' : 'canasta mixed') : '', target ? 'target' : '', mine && picked ? 'can' : ''].join(' ');
        const { wilds } = meldCounts(meld);
        const label = `${rankText(meld.rank)}・${meld.cards.length}枚${canasta ? (isNaturalCanasta(meld) ? '・ナチュラル' : '・カナスタ') : ''}${wilds > 0 ? `（W${wilds}）` : ''}`;
        const cards = meldCards(meld).map(c => cardHtml(c)).join('');
        const attrs = mine ? `type="button" data-meld="${meld.rank}"` : '';
        const tag = mine ? 'button' : 'div';
        return `<${tag} class="${cls}" ${attrs}><span class="m-owner">${label}</span><span class="m-cards">${cards}</span></${tag}>`;
    }

    renderMelds() {
        const d = this.display;
        if (!d) return;
        const you = this.view.you;
        const acting = this.canMeld();
        const picked = acting && this.selection().length > 0;
        const opp = d.players[1 - you];
        const me = d.players[you];
        $('#opp-melds').innerHTML = opp.melds.map(m => this.meldHtml(m, { mine: false })).join('');
        $('#my-melds').innerHTML = me.melds.map(m => this.meldHtml(m, { mine: true, target: acting, picked })).join('');
    }

    renderMe() {
        const d = this.display;
        const me = d.players[this.view.you];
        const active = d.phase !== 'end' && d.turn === me.id;
        const sel = this.canAct() ? this.selection() : [];
        const picked = sel.length > 0 ? `<span class="s-dead ok" title="選んだ札">選択 <b>${sel.length}</b>枚・<b>${handPoints(sel)}</b>点</span><button type="button" class="clear-btn" aria-label="選択をやめる">解除</button>` : '';
        const dealer = d.dealer === me.id ? '<span class="s-tag" title="このラウンドの配る人">親</span>' : '';
        const red = me.red3.length > 0 ? `<span class="s-red" title="赤の3">赤3×${me.red3.length}</span>` : '';
        $('#me').className = `me ${active ? 'active' : ''}`;
        $('#me').innerHTML = `<span class="me-name">${escapeHtml(me.name)}</span>${dealer}${this.footHtml(me)}${red}${picked}
            <button type="button" class="sort-btn" aria-label="手札の並び">${SORT_MODES[this.settings.sort]}</button>
            <span class="s-score">${me.score}点</span>`;
    }

    // 手札を並べる（数字順・マーク順の境目に、間をあける）。{ rows: [[札...]...], gaps: 間をあけて始める札, rowCount }
    layoutHand(hand) {
        const mode = this.settings.sort;
        const cards = sortCards(hand, mode);
        const key = (c) => (isWild(c) ? 'wild' : mode === 'suit' ? c[1] : c[0]);
        const gaps = new Set(cards.filter((c, i) => i > 0 && key(c) !== key(cards[i - 1])));
        const n = cards.length;
        const rowCount = n <= 10 ? 1 : n <= 24 ? 2 : n <= 36 ? 3 : 4;
        const per = Math.ceil(n / rowCount);
        const rows = Array.from({ length: rowCount }, (_, i) => cards.slice(i * per, (i + 1) * per)).filter(r => r.length > 0);
        return { rows, gaps, rowCount };
    }

    renderHand() {
        const d = this.display;
        if (!d) return;
        const acting = this.canAct();
        const { rows, gaps, rowCount } = this.layoutHand(d.hand);
        // 札を選ばずに山を取るときに出る札には、印を付ける
        const take = this.canDraw() && this.selection().length === 0 ? this.planTake() : null;
        const going = new Set(take && !take.error ? take.result.used : []);
        const width = $('#hand').clientWidth || 340;
        const cw = rowCount >= 3 ? 34 : 40;
        const cardOf = (card) => {
            const cls = [this.selected.has(card) && acting ? 'picked' : '', this.fresh.includes(card) ? 'fresh' : '', gaps.has(card) ? 'gap' : '', going.has(card) ? 'going' : ''].join(' ');
            return cardHtml(card, { cls, attrs: acting ? 'role="button"' : '' });
        };
        $('#hand').className = `hand ${acting ? 'playable' : ''}`;
        $('#hand').dataset.rows = String(rowCount);
        $('#hand').innerHTML = rows.map(row => {
            const extra = row.filter(c => gaps.has(c)).length * 6;
            const step = row.length <= 1 ? cw + 3 : Math.min(cw + 3, (width - 8 - cw - extra) / (row.length - 1));
            return `<div class="hand-row" style="--step:${step.toFixed(1)}px;--hw:${cw}px">${row.map(cardOf).join('')}</div>`;
        }).join('');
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
            const sel = this.selection();
            const plan = this.planTake();
            let text;
            let cls = 'muted';
            if (plan.error) text = plan.error;
            else {
                text = this.takeText(plan);
                cls = '';
            }
            if (plan.error && sel.length > 0) cls = 'warn';
            html = `${label(text, cls)}<div class="act-buttons">
                <button class="btn secondary" data-act="draw" ${view.stockCount > 0 ? '' : 'disabled'}>${this.isHf() ? '2枚引く' : '山札から引く'}</button>
                <button class="btn primary" data-act="take" ${plan.error ? 'disabled' : ''}>山を取る</button></div>`;
        } else if (this.canMeld()) {
            const sel = this.selection();
            let text = '出す札・捨てる札を選びます';
            let cls = 'muted';
            let canMeld = false;
            if (sel.length > 0) {
                const plan = this.planMeld();
                if (plan.error) {
                    const effect = isWild(sel[0]) ? '山が凍結します。' : isBlack3(sel[0]) ? '次の相手は山を取れません' : '';
                    text = sel.length === 1
                        ? `${cardText(sel[0])}を捨てます（${isBlack3(sel[0]) ? effect : `${effect}組に足すなら、自分の組を押します`}）`
                        : plan.error;
                    cls = sel.length === 1 ? 'muted' : 'warn';
                } else {
                    canMeld = true;
                    text = `出せます：${plan.groups.map(g => `${rankText(g.rank)}×${g.cards.length}`).join('・')}（${plan.result.points}点）`;
                    cls = '';
                }
            }
            html = `${label(text, cls)}<div class="act-buttons">
                <button class="btn secondary" data-act="discard" ${sel.length === 1 ? '' : 'disabled'}>捨てる</button>
                <button class="btn primary" data-act="meld" ${canMeld ? '' : 'disabled'}>組を出す</button></div>`;
        } else if (this.idle() && view.phase !== 'end' && view.turn !== null && view.turn !== view.you) {
            html = label(`${escapeHtml(view.players[view.turn].name)}の番`, 'muted');
        }
        $('#actions').innerHTML = html;
        this.markHint();
    }

    // ---- ダイアログ ----

    showLog() {
        const logs = this.view?.logs ?? [];
        $('#log').innerHTML = logs.map(text => `<li class="${/^第\d+ラウンド$/.test(text) ? 'head' : ''}">${escapeHtml(text)}</li>`).join('');
        $('#log-dialog').showModal();
        $('#log').scrollTop = $('#log').scrollHeight;
    }

    showRoundResult(event, last) {
        const players = this.view.players;
        const you = this.view.you;
        $('#round-title').textContent = event.out === null ? 'ラウンドが終わりました（山札切れ）' : `${event.out === you ? 'あなた' : players[event.out].name}が上がりました`;
        const line = (name, value) => (value === 0 ? '' : `<span class="r-line"><span>${name}</span><b class="${value < 0 ? 'neg' : ''}">${value > 0 ? '+' : ''}${value}</b></span>`);
        $('#round-list').innerHTML = players.map((p, seat) => {
            const d = event.detail[seat];
            const won = seat === event.out;
            // カナスタの内訳と残った札は、終わったあとの出来事に入っているものから出す
            const canastas = (event.state?.players[seat].melds ?? []).filter(isCanasta);
            const natural = canastas.filter(isNaturalCanasta).length;
            const kinds = [natural > 0 ? `ナチュラル${natural}` : '', canastas.length > natural ? `ワイルド入り${canastas.length - natural}` : ''].filter(Boolean).join('・');
            const left = event.hands?.[seat] ?? [];
            return `<li class="wrap ${seat === you ? 'mine' : ''} ${won ? 'winner' : ''}">
                <span class="r-name">${escapeHtml(seat === you ? 'あなた' : p.name)}</span>${won ? '<span class="r-tag">上がり</span>' : ''}
                <span class="${d.total >= 0 ? 'r-plus' : 'r-minus'}">${d.total >= 0 ? '+' : ''}${d.total}</span>
                <b class="r-score">${d.score}</b>
                <span class="r-lines">${line('組の点', d.meld)}${line(kinds ? `カナスタ（${kinds}）` : 'カナスタ', d.canasta)}${line('赤の3', d.red3)}${line('上がり', d.out)}${line('手札', -d.hand)}</span>
                ${left.length > 0 ? `<span class="mini-hand left" aria-label="残った札 ${left.length}枚"><span class="mini-group">${sortCards(left).map(c => cardHtml(c)).join('')}</span></span>` : ''}</li>`;
        }).join('');
        $('#round-note').textContent = event.out === null ? '山札がなくなったので、上がりのボーナスはありません' : `上がった人には、上がりのボーナス${OUT_BONUS}点がつきます`;
        $('#next-round').textContent = last ? '結果へ' : '次のラウンドへ';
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
        const order = [...players.keys()].sort((a, b) => scores[b] - scores[a]);
        $('#result-list').innerHTML = order.map((seat, i) => `<li class="${winners.includes(seat) ? 'winner' : ''} ${seat === you ? 'mine' : ''}">
            <span class="r-rank">${i + 1}</span><span class="r-name">${escapeHtml(players[seat].name)}</span>
            <b class="r-score">${scores[seat]}</b></li>`).join('');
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
