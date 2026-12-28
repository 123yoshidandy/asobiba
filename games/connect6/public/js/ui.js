/**
 * 画面（タイトル・ゲーム・終わり・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 * - 盤は木目の色の盤（board-svg.js）。1回の手番は石2個（最初の1回だけ1個）。空きの交点を押すと石が半透明で置かれ、
 *   最後の石と同じ交点をもう一度押すと確定する（controller.send の place）。別の交点を押すと最後の石を移し、「取り消す」で置き直せる
 * - 直前の手の石に金の輪、6個並んだら勝ちの並びに金の太い輪。ヒントは金の枠と★
 */

import { SIDE_NAME, SIZES, SIZE_NAME, sideOfSeat, normalizeSize, cellOf } from './rules.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import Game from './game.js';
import { createGameView } from './game-view.js';
import { createReview, replayViews, paintReviewButtons, reviewStepOf, reviewLabel } from './review-kit.js';
import { normalizeLevel } from './cpu-player.js';
import { symbolsSvg, pieceSvg } from './art.js';
import { boardSvg } from './board-svg.js';
import { pic } from './help-pictures.js';
import { music } from './music.js';
import { BLIND_LABELS, normalizeBlind, blindChoices, nextBlind, activeBlind, stoneVisible } from './blind.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { getServerUrl, GAME } from './online-config.js';
import { recordResult, currentUser } from './netplay/user-stats.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';
import { withClockUI, clockSetting } from './clock-ui.js';
import { FISCHER_PRESETS } from './clock-kit.js';

mountLevelNote(globalThis.document?.querySelector?.('#cpu-level'));

const SETTINGS_KEY = 'connect6.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const RESULT_DELAY_MS = 1300;
const CONFIRM_GUARD_MS = 450; // 置いた・構えた押下の二度押しで、そのまま確定しないように待つ
const SWAP_LABEL = '色を入れ替える';

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const reduceMotion = () => !Motion.enabled(); // 動きを減らす設定のとき

function loadSettings(key = SETTINGS_KEY) {
    const defaults = { mode: 'cpu', level: 'normal', color: 1, size: 15, swap: false, blind: 'off' };
    try {
        const saved = loadJson(key, {});
        return {
            mode: ['cpu', 'two'].includes(saved.mode) ? saved.mode : defaults.mode,
            blind: normalizeBlind(saved.blind),
            level: normalizeLevel(saved.level ?? defaults.level),
            color: [1, 2].includes(saved.color) ? saved.color : defaults.color,
            size: normalizeSize(saved.size ?? defaults.size),
            swap: typeof saved.swap === 'boolean' ? saved.swap : defaults.swap
        };
    } catch {
        return defaults;
    }
}

function saveSettings(settings) {
    saveJson(SETTINGS_KEY, settings);
}

// タイトルの絵：15×15 の盤の真ん中あたりの、途中の局面（石の [行, 列]）
const TITLE_BLACK = [[8, 6], [7, 7], [6, 8], [5, 9], [9, 9]];
const TITLE_WHITE = [[4, 10], [7, 8], [7, 6], [8, 7], [6, 7], [9, 5]];

class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.hintCmd = null;
        this.view = null;
        this.lastSeq = 0;
        this.review = createReview({ fields: ['board', 'current', 'lastMove', 'ply', 'winLine', 'need', 'pieces', 'swapped', 'canSwap', 'firstSeat'] });
        this.pending = -1;       // 置きかけの1個目（まだ確定していない）
        this.second = -1;        // 置きかけの2個目
        this.swapArmed = false;  // 「色を入れ替える」を1回押した
        this.guardUntil = 0;     // これより前の、指やマウスの確定は受け付けない（performance.now の時刻）
        this.resultTimer = null;
        this.resultShown = false;
        $('#symbols').innerHTML = symbolsSvg();
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）。2人で、足りない席は CPU
        this.online = new NetplayLobby({
            title: 'コネクト6',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 700,
            minPlayers: 2,
            maxPlayers: 2,
            settings: [
                clockSetting(FISCHER_PRESETS),
                { key: 'size', label: '盤の広さ', options: SIZES.map(v => ({ value: String(v), label: SIZE_NAME[v] })) },
                { key: 'swap', label: 'スワップ', options: [{ value: 'off', label: 'なし' }, { value: 'on', label: 'あり' }] },
                cpuLevelSetting()
            ],
            onStart: (controller) => this.beginGame(controller),
            onUpdate: () => this.onControllerUpdate(),
            onError: (message) => this.onControllerError(message),
            onExit: () => {
                this.stopGame();
                this.showTitle();
            }
        });
        this.bindStatic();
        // 動きを減らす設定：CSS の動きの長さに倍率（1 か 0）を掛ける
        const applyScale = () => document.documentElement.style.setProperty('--motion-scale', String(Motion.speedScale()));
        applyScale();
        Motion.onSpeedChange(applyScale);
        this.renderTitleArt();
        this.renderHelp();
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
                onUpdate: () => this.onControllerUpdate(),
                onError: (message) => this.onControllerError(message)
            });
        } catch (error) {
            console.error(error);
            clearSavedGame();
            this.showTitle();
            return;
        }
        this.beginGame(controller);
        controller.scheduleCpu();
    }

    onControllerUpdate() {
        // ヒントを出している間は、今の場面のおすすめに出し直す
        if (this.hintCmd) this.hintCmd = this.controller.hint();
        this.render();
    }

    onControllerError(message) {
        music.play('error');
        this.toast(message);
    }

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id は始めた時刻から作る（同じ対戦を2回数えない）。2人で1台を使う対戦は送らない
    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || this.hotseat(view) || !controller.game.options.startedAt) return;
        const outcome = view.winner === null ? 'draw' : view.winner === view.you ? 'win' : 'loss';
        recordResult({ game: GAME, id: `${GAME}-${controller.game.options.startedAt}`, outcome });
    }

    // 同じ端末で2人が交代で打つ遊び方か（オンラインは、それぞれの端末で自分の席だけを打つ）
    hotseat(view) {
        return !this.controller?.isOnline && view.players.every(p => !p.isCPU);
    }

    // ローカル対戦とオンライン対戦で同じ：前の対戦の表示を消して、コントローラーのビューを描く
    beginGame(controller) {
        if (this.controller !== controller) this.controller?.stop();
        this.hintCmd = null;
        this.clearPending();
        this.resultTimer?.();
        this.resultTimer = null;
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        this.view = null;
        this.review.reset();
        this.resultShown = false;
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.lastSeq = this.controller.getView().events.at(-1)?.seq ?? 0;
        this.render();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const { mode, level, color, size, swap } = this.settings;
        const players = mode === 'two'
            ? [{ name: 'プレイヤー1', isCPU: false }, { name: 'プレイヤー2', isCPU: false }]
            : [{ name: currentUser() || 'あなた', isCPU: false }, { name: 'CPU', isCPU: true, cpuLevel: level }];
        if (mode === 'cpu' && color === 2) players.reverse();
        this.startGame({ players, options: { startedAt: Date.now(), size, ...(swap ? { swap: true } : {}) } });
    }

    // 結果の「もう一度」：終わった対局を始めたときの設定で始める（タイトルの選びは変えない）
    playAgain() {
        if (!loadStartSettings(START_KEY)) return this.newGame();
        const chosen = this.settings;
        this.settings = { ...chosen, ...loadSettings(START_KEY), blind: chosen.blind };
        try {
            this.newGame();
        } finally {
            this.settings = chosen;
        }
    }

    stopGame() {
        this.review.reset();
        this.controller?.stop();
        this.controller = null;
        this.hintCmd = null;
        this.clearPending();
        this.resultTimer?.();
        this.resultTimer = null;
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
    }

    bindStatic() {
        $('#screen-game').addEventListener('click', (event) => {
            const delta = reviewStepOf(event);
            if (delta) this.stepReview(delta);
        });
        const pick = (selector, key, parse = (v) => v) => $(selector).addEventListener('click', (event) => {
            const button = event.target.closest('button[data-value]');
            if (!button) return;
            this.settings[key] = parse(button.dataset.value);
            saveSettings(this.settings);
            this.renderSetup();
        });
        pick('#mode', 'mode');
        pick('#blind', 'blind');
        $('#blind-toggle').addEventListener('click', () => this.cycleBlind());
        pick('#cpu-level', 'level');
        pick('#color', 'color', Number);
        pick('#size', 'size', Number);
        $('#swap').addEventListener('click', (event) => {
            if (!event.target.closest('button')) return;
            this.settings.swap = !this.settings.swap;
            saveSettings(this.settings);
            music.play('select');
            this.renderSetup();
        });
        $('#swap-now').addEventListener('click', (event) => this.swapNow(event.detail));
        guardStart($('#start'), peekSavedGame, () => this.newGame());
        $('#resume').addEventListener('click', () => {
            const saved = loadSavedGame();
            if (saved) this.startGame(saved);
            else {
                notifyBrokenSave();
                this.showTitle();
            }
        });
        $('#again').addEventListener('click', () => {
            if (this.controller?.isOnline) {
                $('#result').close();
                this.online.rematch(); // ロビーを出し、ホストの「もう一度」で再戦する
                return;
            }
            this.playAgain();
        });
        $('#online-button').addEventListener('click', () => this.online.open());
        $('#result-board').addEventListener('click', () => $('#result').close());
        // 盤の画面の「もう一度」は、結果の窓のボタンと同じ処理
        $('#again-board').addEventListener('click', () => $('#again').click());
        $('#result-open').addEventListener('click', () => this.showResult());
        // オンライン対戦は、確かめてから部屋を出る（自分で出たら負け）
        $('#home').addEventListener('click', () => (this.controller?.isOnline ? this.online.confirmLeave() : this.showTitle()));
        $('#undo').addEventListener('click', () => this.undo());
        $('#cancel-pending').addEventListener('click', () => this.cancelPending());
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => {
            this.controller?.pause?.(); // ローカル対戦だけ、読んでいる間は CPU と時計を止める
            $('#help').showModal();
        });
        $('#help').addEventListener('close', () => this.controller?.resume?.());
        $('#hint').addEventListener('click', () => this.showHint());
        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => dialog.close()));
            // 窓の中の余白では閉じない。外側（背景）を押したときだけ閉じる
            dialog.addEventListener('click', event => {
                if (event.target !== dialog) return;
                const box = dialog.getBoundingClientRect();
                if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) dialog.close();
            });
        });
        $('#board').addEventListener('click', (event) => {
            const cell = event.target.closest('[data-sq]');
            if (cell) this.onCell(Number(cell.dataset.sq), event.detail);
        });
    }

    // ---- 操作 ----

    myTurn() {
        const v = this.view;
        return !!v && !v.over && v.myTurn;
    }

    // 今の手番の陣営
    turnSide(view = this.view) {
        return sideOfSeat(view.current, view.firstSeat ?? 0);
    }

    clearPending() {
        this.pending = -1;
        this.second = -1;
        this.swapArmed = false;
    }

    // 1回押しで置きかけ、最後の石と同じ交点をもう一度押すと確定する。detail：click の回数（キーボードは 0）
    onCell(sq, detail = 0) {
        if (!this.myTurn()) return;
        const view = this.view;
        if (view.board[sq] !== 0) {
            music.play('error');
            this.toast('そこには石があります');
            return;
        }
        const last = view.need === 1 ? this.pending : this.second;
        if (sq === last) {
            if (detail > 0 && performance.now() < this.guardUntil) return;
            const sqs = view.need === 1 ? [this.pending] : [this.pending, this.second];
            this.clearPending();
            this.hintCmd = null;
            this.controller?.send({ type: 'place', sqs });
            return;
        }
        // 1個目をもう一度押すと取り消す（2個目があれば、それが1個目になる）
        if (view.need === 2 && sq === this.pending) {
            if (this.second < 0) return this.cancelPending();
            this.pending = this.second;
            this.second = -1;
            music.play('cancel');
        } else {
            if (view.need === 1 || this.pending < 0) this.pending = sq;
            else this.second = sq;
            this.guardUntil = performance.now() + CONFIRM_GUARD_MS;
            music.play('select');
        }
        this.swapArmed = false;
        this.renderBoard(view);
        this.renderStatus(view);
    }

    // 色を入れ替える（スワップ）。取り消せないので、2回押しで確定する
    swapNow(detail = 0) {
        const v = this.view;
        if (!this.myTurn() || !v.canSwap) return;
        if (!this.swapArmed) {
            this.clearPending();
            this.swapArmed = true;
            this.guardUntil = performance.now() + CONFIRM_GUARD_MS;
            music.play('select');
            this.toast('もう一度押すと入れ替えます');
            this.renderBoard(v);
            this.renderStatus(v);
            return;
        }
        if (detail > 0 && performance.now() < this.guardUntil) return;
        this.clearPending();
        this.hintCmd = null;
        this.controller?.send({ type: 'swap' });
    }

    cancelPending() {
        if (this.pending < 0) return;
        this.clearPending();
        music.play('cancel');
        if (this.view) {
            this.renderBoard(this.view);
            this.renderStatus(this.view);
        }
    }

    undo() {
        this.clearPending();
        if (!this.controller?.undo()) return;
        music.play('cancel');
        this.resultTimer?.();
        this.resultTimer = null;
        $('#result').close();
    }

    // ---- 目隠し ----

    // いまの場面で使う目隠し（終わったら全部見せる。オンラインでは使わない）
    blindNow(view) {
        return activeBlind(this.settings.blind, { over: view.over, online: Boolean(this.controller?.isOnline), twoPlayers: this.hotseat(view) });
    }

    cycleBlind() {
        if (!this.view || this.controller?.isOnline) return;
        const two = this.hotseat(this.view);
        this.settings.blind = nextBlind(activeBlind(this.settings.blind, { twoPlayers: two }), two);
        saveSettings(this.settings);
        music.play('select');
        this.render();
        this.toast(BLIND_LABELS[this.settings.blind]);
    }

    // ---- タイトル・遊び方 ----

    renderSetup() {
        const { mode, level, color, size, swap } = this.settings;
        const mark = (selector, value) => document.querySelectorAll(`${selector} button`).forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === String(value))));
        mark('#mode', mode);
        // 2人で1台では「相手を隠す」は選べない
        if (mode === 'two' && this.settings.blind === 'rival') this.settings.blind = 'latest';
        mark('#blind', this.settings.blind);
        document.querySelectorAll('#blind button').forEach(b => { b.disabled = !blindChoices(mode === 'two').includes(b.dataset.value); });
        mark('#cpu-level', level);
        mark('#color', color);
        mark('#size', size);
        $('#swap button').setAttribute('aria-checked', String(swap));
        document.querySelectorAll('.cpu-only').forEach(el => el.classList.toggle('off', mode !== 'cpu'));
    }

    // 盤の一部の小さな絵。途中の局面
    renderTitleArt() {
        const n = 15;
        const board = Array(n * n).fill(0);
        TITLE_BLACK.forEach(([r, c]) => { board[cellOf(r, c, n)] = 1; });
        TITLE_WHITE.forEach(([r, c]) => { board[cellOf(r, c, n)] = 2; });
        $('#title-art').innerHTML = boardSvg({ n, board, rows: [3, 11], cols: [3, 11], label: 'コネクト6の盤' });
    }

    renderHelp() {
        $('#help-body').innerHTML = `
            <h3>目的</h3>
            <p>台湾で生まれた、五目並べの仲間のゲームです。縦・横・斜めのどれかに、自分の石を<b>6個</b>切れ目なく並べた方の勝ちです（7個以上でもかまいません）。盤は15×15（選べば19×19）。黒が先に置きます。</p>
            ${pic('start')}
            <h3>2個ずつ置く</h3>
            <p>黒は最初だけ、石を<b>1個</b>置きます。そのあとは、白・黒…と交互に、<b>1回に2個ずつ</b>置きます。2個は、空いている別々の交点に置きます。置いた石は動かせず、取られることもありません。</p>
            ${pic('two')}
            <h3>勝ち・引き分け</h3>
            <p>6個並んだ時点で、その人の勝ちです。盤がすべて埋まったら引き分けです。</p>
            ${pic('six')}
            <h3>守り方</h3>
            <p>1回に2個置けるので、石が4個並んで両端が空いていると、次の手番で6個になってしまいます。相手の「あと2個で6個」の並びは、2個を使って<b>ふさぎ</b>ましょう。3つ以上の並びを同時に作られると、守りきれません。</p>
            ${pic('five')}
            ${pic('four')}
            <h3>操作</h3>
            <p>空いている交点を押すと、1個目が半透明で置かれます。別の交点を押して2個目を置き、2個目と同じ交点をもう一度押すと、2個がまとめて確定します（確定の前に別の交点を押すと、2個目が移ります）。最初の黒の1個も、同じ交点をもう一度押して確定します。置き直すときは「1個目を取り消す」（2個置いたあとは「2個とも取り消す」）のボタンか、1個目の交点を押します。直前の手の石には金の輪が、勝ちの並びには太い金の輪が付きます。上の帯の矢印で1手戻せます（待った。CPU 戦では、あなたの手とそのあとの CPU の手を戻します）。電球は、おすすめの2個を教えます。CPU 戦では、黒と白のどちらを持つかを選べます。</p>
            <p>終局のあとは、対局者の欄の両側の ‹ ›で、手順を1手ずつ見返せます（オンラインで途中からつないだときは、つないだ所から）。</p>
            <h3 data-tab="目隠し">目隠し</h3>
            <p>タイトル画面か、対局中の目のボタンで選びます。<b>直前だけ見える</b>は、直前の手の石だけが見えます。<b>相手を隠す</b>（CPU 戦だけ）は、自分の石は見えたまま、相手は直前の手だけが見えます。直前の手は2個とも見えます。終わると全部見えます。見え方だけの設定で、CPU は盤面を見て打ちます。オンライン対戦では使えません。</p>
            <h3 data-tab="スワップ">スワップ</h3>
            <p>タイトル画面（オンラインはロビー）で「スワップ」を入れると、黒（先手）の最初の1個のあとに、白は<strong>そのまま2個置くか、「色を入れ替える」</strong>かを選べます（ボタンを2回押すと入れ替わります）。</p>
            <p>入れ替えると、盤の石はそのままで、2人の色だけが入れ替わります。最初の黒の石を持つ人が黒になり、最初に打った人が白になって、次に2個置きます。先手が中央に置くと有利すぎるので、先手は強すぎない最初の1個を置くことになります。入れ替えられるのは、最初の1個のあと1回だけです。</p>
            <p>CPU は、後手のとき最初の黒の石が中央に近ければ入れ替えます。先手のときは、中央を避けて置きます。</p>
            <h3>CPU の強さ</h3>
            <p>やさしい・ふつう・つよい の3つ。やさしいはほとんど思いつきで置きます。ふつうは、自分の石の伸びと相手の並びのふさぎを見て置きますが、よく見落とします。つよいは、相手の返しまで先を読みます。</p>`;
    }

    // ---- ゲーム画面 ----

    render() {
        if (!this.controller) return;
        const view = this.controller.getView();
        const prev = this.view;
        this.view = view;
        this.review.record(view);
        // 置きかけの石は、自分の番で、まだ2個目が要るあいだだけ（手番が替わった・待ったなどで消す）
        if (!this.myTurn() || [this.pending, this.second].some(sq => sq >= 0 && view.board[sq] !== 0)) this.clearPending();
        if (!view.canSwap) this.swapArmed = false;
        this.playEvents(view, prev);
        this.renderPlayers(view);
        this.renderStatus(view);
        this.renderBoard(view);
        $('#undo').disabled = !view.canUndo;
        // ヒントと「一手戻す」はローカル対戦だけ
        $('#undo').hidden = Boolean(this.controller.isOnline);
        $('#blind-toggle').hidden = Boolean(this.controller.isOnline) || view.over;
        $('#blind-toggle').setAttribute('aria-pressed', String(this.settings.blind !== 'off'));
        $('#hint').hidden = Boolean(this.controller.isOnline) || view.over;
        // 終局のあとは、使えなくなるヒントの代わりに「もう一度」「結果」を出す（結果を閉じて盤を見ても戻れる）
        $('#again-board').hidden = !view.over || Boolean(this.controller.lobby?.spectator);
        $('#result-open').hidden = !view.over;
        if (!view.over) this.resultShown = false;
        if (view.over && !$('#result').open && !this.resultTimer && !this.resultShown) {
            this.resultTimer = Motion.afterIdle(() => {
                this.resultTimer = null;
                this.showResult();
            }, RESULT_DELAY_MS);
        }
        // 終局のあとの見返し
        const review = this.review.status(view, !this.controller.isOnline);
        paintReviewButtons($('#screen-game'), review);
        if (review?.reviewing) $('#status').textContent = reviewLabel(review);
    }

    // delta 手進む（負なら戻る）。盤などの表示だけを変え、音や演出は出し直さない
    stepReview(delta) {
        const controller = this.controller;
        if (!controller || !this.view?.over) return;
        this.review.step(delta, controller.isOnline ? null : () => replayViews(Game, controller.game.persist(), game => createGameView(game, null)));
        // 見返し始めたら、結果の窓はあとから出さない
        this.resultTimer?.();
        this.resultTimer = null;
        this.resultShown = true;
        this.hintCmd = null;
        this.render();
    }

    // 席の呼び名（CPU 戦は「あなた」「CPU」、2人で遊ぶときは「プレイヤー1」「プレイヤー2」）
    nameOf(seat) {
        return this.view.players[seat].name;
    }

    renderPlayers(view) {
        view = this.review.apply(view);   // 見返しの間は、過去の局面
        const firstSeat = view.firstSeat ?? 0;
        // 席の順に並べる
        $('#players').innerHTML = [0, 1].map(seat => {
            const active = !view.over && view.current === seat;
            const thinking = active && view.players[seat].isCPU;
            const won = view.over && view.winner === seat;
            // オンラインでは、自分の欄がどれか分かるようにする（観戦は you が null）
            const mine = Boolean(this.controller?.isOnline) && view.you === seat;
            const side = sideOfSeat(seat, firstSeat);
            return `<div class="player ${active ? 'active' : ''} ${thinking ? 'thinking' : ''} ${won ? 'won' : ''}" data-seat="${seat}">
                ${pieceSvg(side)}<span class="who"><span class="name">${mine ? 'あなた・' : ''}${escapeHtml(this.nameOf(seat))}</span><span class="goal">${SIDE_NAME[side]}・石 ${view.pieces[seat]}個</span></span></div>`;
        }).join('');
    }

    renderStatus(view) {
        view = this.review.apply(view);   // 見返しの間は、過去の局面
        let text = '';
        if (view.over) text = '';
        else if (view.myTurn) {
            const who = this.hotseat(view) ? `${this.nameOf(view.current)}：` : '';
            if (this.second >= 0 || (view.need === 1 && this.pending >= 0)) text = `${who}もう一度押して決定`;
            else if (view.canSwap && this.pending < 0) text = `${who}2個置くか色を交換`;
            else if (view.need === 1) text = `${who}最初の1個を置きます`;
            else if (this.pending >= 0) text = `${who}2個目を置きます`;
            else text = `${who}石を2個置きます（1個目）`;
        } else text = view.players[view.current].isCPU ? 'CPU が考えています' : `${this.nameOf(view.current)}の番です`;
        $('#status').textContent = text;
        // 取り消すボタンは、置きかけのときだけ出す
        $('#cancel-pending').hidden = !(view.myTurn && this.pending >= 0);
        $('#cancel-pending').textContent = this.second >= 0 ? '2個とも取り消す' : '1個目を取り消す';
        // 色を入れ替えるボタンは、スワップで、黒の最初の1個の直後の白の番だけ出す
        $('#swap-now').hidden = !(view.myTurn && view.canSwap);
        $('#swap-now').textContent = this.swapArmed ? 'もう一度押す' : SWAP_LABEL;
    }

    renderBoard(view) {
        view = this.review.apply(view);   // 見返しの間は、過去の局面
        const mine = this.myTurn();
        const side = this.turnSide(view);
        const blind = this.blindNow(view);
        const own = sideOfSeat(view.you ?? 0, view.firstSeat ?? 0);
        const latest = new Set(view.lastMove?.sqs ?? []);
        const pending = mine ? [this.pending, this.second].filter(sq => sq >= 0).map(sq => ({ sq, side })) : [];
        const hint = mine && this.hintCmd?.type === 'place' ? this.hintCmd.sqs : [];
        $('#board').innerHTML = boardSvg({
            n: view.size,
            board: view.board.map((c, sq) => (stoneVisible(blind, { mine: c === own, latest: latest.has(sq) }) ? c : 0)),
            hits: mine,
            pending,
            last: view.lastMove?.sqs ?? [],
            win: view.winLine ?? [],
            hint,
            className: mine ? 'mine' : '',
            label: '盤'
        });
    }

    // ---- 出来事の演出 ----

    playEvents(view, prev) {
        // 待ったで記録が縮むと、出来事の番号も戻る。戻った分は、新しい出来事として数えない
        const top = view.events.at(-1)?.seq ?? 0;
        if (top < this.lastSeq) this.lastSeq = top;
        const fresh = view.events.filter(e => e.seq > this.lastSeq);
        this.lastSeq = top || this.lastSeq;
        if (!prev || !fresh.length) return;
        const move = [...fresh].reverse().find(e => e.type === 'place');
        if (!move && fresh.some(e => e.type === 'swap')) {
            this.toast('色を入れ替えました');
            music.play('select');
        }
        // 音：自分の手は「置く」、CPU の手のあとは自分の番（2人で遊ぶときは、どちらの手も自分の手）。終わったら勝ち負け
        const twoPlayers = this.hotseat(view);
        const ending = view.over && !prev.over;
        if (move) {
            const mine = twoPlayers || move.seat === view.you;
            const name = mine ? 'place' : (this.myTurn() ? 'turn' : 'notify');
            music.play(ending ? 'place' : name);
        }
        if (ending) {
            const result = view.winner === null ? 'draw' : twoPlayers || view.winner === view.you ? 'win' : 'lose';
            const controller = this.controller; // ホームに戻る・次を始める・待ったのあとは、結果の音を鳴らさない
            setTimeout(() => { if (this.controller === controller && this.view?.over) music.play(result === 'draw' ? 'notify' : result); }, 350);
            this.recordLocalResult(view);
        }
        // 置いた直後は、CPU の手を少し待たせる
        if (move && !reduceMotion()) Motion.hold(300);
    }

    // ---- ダイアログ ----

    showResult() {
        const v = this.view;
        if (!v || !v.over) return;
        this.resultShown = true;
        const twoPlayers = this.hotseat(v);
        let title;
        let body;
        if (v.winner === null) {
            title = '引き分け';
            body = '<span class="score">盤が埋まりました</span>';
        } else {
            const side = sideOfSeat(v.winner, v.firstSeat ?? 0);
            if (twoPlayers) title = `${this.nameOf(v.winner)}（${SIDE_NAME[side]}）の勝ち`;
            else if (v.winner === v.you) title = 'あなたの勝ち';
            else title = this.controller?.isOnline ? `${this.nameOf(v.winner)}の勝ち` : 'CPU の勝ち';
            body = `<span class="score">${pieceSvg(side)}${v.winLine?.length ?? 6}個並んだ</span>`;
        }
        $('#result-title').textContent = title;
        $('#result-text').innerHTML = body;
        $('#result').showModal();
    }

    // ---- ヒント ----

    // おすすめの2個に印を付ける（画面だけ。記録には入れず、自分が打ったら消す）
    showHint() {
        const command = this.myTurn() ? this.controller?.hint() : null;
        if (!command) return this.toast('いまはあなたの番ではありません');
        if (command.type === 'swap') {
            music.play('select');
            return this.toast('色を入れ替えるのがおすすめです');
        }
        this.hintCmd = command;
        music.play('select');
        this.render();
        this.toast('おすすめの場所に★を付けました');
    }

    toast(message) {
        const el = $('#toast');
        el.textContent = message;
        // 盤（とヒントの印）を隠さないように、盤のすぐ上に出す。盤が見えていない画面では、CSS の場所のまま
        const board = $('#board').getBoundingClientRect();
        el.style.top = board.height ? `${Math.max(8, board.top - el.offsetHeight - 8)}px` : '';
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 1800);
    }
}

// 持ち時間の選択・対局の時計・時間切れの表示・遊び方は clock-ui.js
export default withClockUI(UI, { game: 'connect6', notify: () => music.play('notify') });
