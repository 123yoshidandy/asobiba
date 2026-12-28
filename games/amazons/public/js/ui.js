/**
 * 画面（タイトル・ゲーム・終わり・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 * - 1手は3段：(1) 動かす自分の女王を押す (2) 動かす先を押す（まだ盤には反映しない） (3) 矢を撃つ先を押す。押し終えると、1手として送る
 *   段ごとに、上の帯の「① ② ③」と状態の文が変わり、押せるマスには印が出る。「ひとつ戻る」か、選んだ女王・動いた先をもう一度押すと、選び直せる
 * - 打たれた手は、女王が滑って、そのあと矢が弧を描いて飛び、刺さる動きで見せる（動きを減らす設定のときは、すぐ盤を更新する）
 * - 動けない側が決まったら、結果のあとで、盤を見られる
 */

import { RED, WHITE, ARROW, SIZES, DEFAULT_SIZE, colorOf, slideTargets, arrowTargets, movableQueens, initialBoard, coordName, normalizeSize } from './rules.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import Game from './game.js';
import { createGameView } from './game-view.js';
import { createReview, replayViews, paintReviewButtons, reviewStepOf, reviewLabel } from './review-kit.js';
import { createTurningView } from './turning-feed.js';
import { framesOf } from './turning-points.js';
import { normalizeLevel } from './cpu-player.js';
import { symbolsSvg, queenSvg, stuckSvg, COLOR_NAME, FLYING_ARROW } from './art.js';
import { boardSvg, centerOf } from './board-svg.js';
import { pic } from './help-pictures.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { getServerUrl, GAME } from './online-config.js';
import { recordResult, currentUser } from './netplay/user-stats.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { withClockUI, clockSetting } from './clock-ui.js';
import { FISCHER_PRESETS } from './clock-kit.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#cpu-level'));

const SETTINGS_KEY = 'amazons.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const RESULT_DELAY_MS = 1200;
const SLIDE_MS = 380;    // 女王が滑る動き
const FLIGHT_MS = 520;   // 矢が飛ぶ動き
const LAND_MS = 380;     // 矢が刺さる動き

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const reduceMotion = () => !Motion.enabled(); // 動きを減らす設定のとき

function loadSettings(key = SETTINGS_KEY) {
    const defaults = { mode: 'cpu', level: 'normal', color: 1, size: DEFAULT_SIZE };
    try {
        const saved = loadJson(key, {});
        return {
            mode: ['cpu', 'two'].includes(saved.mode) ? saved.mode : defaults.mode,
            level: normalizeLevel(saved.level ?? defaults.level),
            color: [1, 2].includes(saved.color) ? saved.color : defaults.color,
            size: normalizeSize(saved.size ?? defaults.size)
        };
    } catch {
        return defaults;
    }
}

function saveSettings(settings) {
    saveJson(SETTINGS_KEY, settings);
}

// タイトルの絵：8×8 の盤に、矢の落ちたマスがいくつか
const TITLE_ARROWS = [11, 18, 21, 27, 36, 42, 44, 51, 52];
class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.hintCmd = null;
        this.view = null;
        this.lastSeq = 0;
        this.review = createReview({ fields: ['board', 'current', 'lastMove', 'ply', 'arrows'] });
        // 分かれ目（終局のあとの見返し）
        this.turning = createTurningView({
            review: this.review,
            root: () => $('#screen-game'),
            fill: () => this.reviewFill(),
            step: (delta) => this.stepReview(delta),
            render: () => this.render()
        });
        this.pending = null;     // 手の途中：{ from }（女王を選んだ）か { from, to }（動かす先を選んだ）。まだ送っていない
        this.awaiting = false;   // 矢の先を選んで、手を送ったところか（結果が来るまで、選んだ盤を見せ続ける）
        this.sent = null;
        this.played = null;      // 音と記録を出し終えた局面（動きの最中に届いた局面は、まだ入れない）
        this.busy = false;       // 手の動き（女王が滑る→矢が飛ぶ→刺さる）の最中か
        this.busyTimers = [];
        this.busyBoard = null;
        this.burst = -1;         // 矢が刺さったばかりのマス
        this.resultTimer = null;
        this.resultShown = false;
        $('#symbols').innerHTML = symbolsSvg();
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）。2人で、足りない席は CPU
        this.online = new NetplayLobby({
            title: 'アマゾン',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 900,
            minPlayers: 2,
            maxPlayers: 2,
            settings: [clockSetting(FISCHER_PRESETS),
                { key: 'size', label: '盤の大きさ', options: [{ value: '10', label: '10×10' }, { value: '8', label: '8×8（入門）' }] },
                { key: 'level', label: 'CPU の強さ', options: [{ value: 'easy', label: 'やさしい' }, { value: 'normal', label: 'ふつう' }, { value: 'strong', label: 'つよい' }] }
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
        if (this.hintCmd) {
            this.hintCmd = null;
            let now = true;
            this.controller.requestHint?.((command) => {
                this.hintCmd = command;
                if (!now) this.render();
            });
            now = false;
        }
        this.render();
    }

    onControllerError(message) {
        music.play('error');
        this.toast(message);
        if (this.awaiting) {
            this.awaiting = false;
            this.pending = null;
            this.render();
        }
    }

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id は始めた時刻から作る（同じ対戦を2回数えない）。2人で1台を使う対戦は送らない
    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || this.hotseat(view) || !controller.game.options.startedAt) return;
        const outcome = view.winner === view.you ? 'win' : 'loss';
        recordResult({ game: GAME, id: `${GAME}-${controller.game.options.startedAt}`, outcome });
    }

    // 同じ端末で2人が交代で打つ遊び方か（オンラインは、それぞれの端末で自分の席だけを打つ）
    hotseat(view) {
        return !this.controller?.isOnline && view.players.every(p => !p.isCPU);
    }

    // 手の動きの待ち時間を止める
    clearBusy() {
        this.busyTimers.forEach(clearTimeout);
        this.busyTimers = [];
        this.busy = false;
        this.busyBoard = null;
    }

    // ローカル対戦とオンライン対戦で同じ：前の対戦の表示を消して、コントローラーのビューを描く
    beginGame(controller) {
        if (this.controller !== controller) this.controller?.stop();
        this.hintCmd = null;
        this.pending = null;
        this.awaiting = false;
        this.burst = -1;
        this.clearBusy();
        this.resultTimer?.();
        this.resultTimer = null;
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        this.view = null;
        this.played = null;
        this.review.reset();
        this.turning.reset();
        this.resultShown = false;
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.lastSeq = this.controller.getView().events.at(-1)?.seq ?? 0;
        this.render();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const { mode, level, color, size } = this.settings;
        const players = mode === 'two'
            ? [{ name: 'プレイヤー1', isCPU: false }, { name: 'プレイヤー2', isCPU: false }]
            : [{ name: currentUser() || 'あなた', isCPU: false }, { name: 'CPU', isCPU: true, cpuLevel: level }];
        if (mode === 'cpu' && color === 2) players.reverse();
        this.startGame({ players, options: { size, startedAt: Date.now() } });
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
        this.review.reset();
        this.turning.reset();
        this.controller?.stop();
        this.controller = null;
        this.hintCmd = null;
        this.pending = null;
        this.burst = -1;
        this.clearBusy();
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
        pick('#cpu-level', 'level');
        pick('#color', 'color', Number);
        pick('#size', 'size', Number);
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
        $('#step-back').addEventListener('click', () => this.stepBack());
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());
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
            if (cell) this.onCell(Number(cell.dataset.sq));
        });
    }

    // ---- 操作 ----

    myTurn() {
        const v = this.view;
        return !!v && !v.over && v.myTurn && !this.busy && !this.awaiting;
    }

    // 今の段：1 女王を選ぶ・2 動かす先を選ぶ・3 矢の先を選ぶ
    step() {
        if (!this.pending) return 1;
        return this.pending.to === undefined ? 2 : 3;
    }

    myColor(view = this.view) {
        return colorOf(view.current, view.firstSeat ?? 0);
    }

    // 盤のマスを押した
    onCell(sq) {
        if (!this.myTurn()) return;
        const { board, size: n } = this.view;
        const color = this.myColor();
        const step = this.step();
        if (step === 1 || (step === 2 && board[sq] === color && sq !== this.pending.from)) {
            if (board[sq] !== color) return this.reject('動かす、自分の女王を押してください');
            if (!slideTargets(board, n, sq).length) return this.reject('その女王は、まわりがふさがっていて動けません');
            this.pending = { from: sq };
            this.dropHintUnless('from', sq);
            music.play('select');
        } else if (step === 2) {
            if (sq === this.pending.from) {
                this.pending = null;
                music.play('cancel');
            } else if (slideTargets(board, n, this.pending.from).includes(sq)) {
                this.pending = { from: this.pending.from, to: sq };
                this.dropHintUnless('to', sq);
                music.play('place');
            } else {
                return this.reject('そこへは動かせません。女王は、縦・横・斜めに、飛び越さずに動きます');
            }
        } else {
            const { from, to } = this.pending;
            if (sq === to) {
                this.pending = { from };
                music.play('cancel');
            } else if (arrowTargets(board, n, from, to).includes(sq)) {
                this.shoot(sq);
                return;
            } else {
                return this.reject('そこへは矢が届きません。矢は、動いた先から、縦・横・斜めに飛びます');
            }
        }
        this.render();
    }

    // おすすめ（★）は手を送るまで残す。違う女王・動き先を選んだら消す
    dropHintUnless(key, sq) {
        if (this.hintCmd && this.hintCmd[key] !== sq) this.hintCmd = null;
    }

    reject(message) {
        music.play('error');
        this.toast(message);
    }

    // 矢の先を決めて、1手として送る
    shoot(arrow) {
        const { from, to } = this.pending;
        this.awaiting = true;
        this.hintCmd = null;
        this.sent = { from, to, arrow };
        const ok = this.controller?.send({ type: 'move', from, to, arrow });
        if (ok === false) this.awaiting = false;
        // オンラインで手が届かなかったときに、操作できないまま止まらないようにする
        clearTimeout(this.awaitTimer);
        this.awaitTimer = setTimeout(() => {
            if (!this.awaiting) return;
            this.awaiting = false;
            this.pending = null;
            this.render();
        }, 5000);
    }

    // ひとつ前の段に戻る（矢の先を選ぶ → 動かす先を選ぶ → 女王を選ぶ）
    stepBack() {
        if (!this.myTurn() || !this.pending) return;
        this.pending = this.step() === 3 ? { from: this.pending.from } : null;
        music.play('cancel');
        this.render();
    }

    undo() {
        if (!this.controller?.undo()) return;
        music.play('cancel');
        this.clearBusy();
        this.pending = null;
        this.awaiting = false;
        this.burst = -1;
        this.hintCmd = null;
        this.resultTimer?.();
        this.resultTimer = null;
        $('#result').close();
        this.render();
    }

    // ---- タイトル・遊び方 ----

    renderSetup() {
        const { mode, level, color, size } = this.settings;
        const mark = (selector, value) => document.querySelectorAll(`${selector} button`).forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === String(value))));
        mark('#mode', mode);
        mark('#cpu-level', level);
        mark('#color', color);
        mark('#size', size);
        document.querySelectorAll('.cpu-only').forEach(el => el.classList.toggle('off', mode !== 'cpu'));
    }

    // 盤全体の小さな絵。8×8 の最初の並びに、矢の落ちたマスがいくつか
    renderTitleArt() {
        const board = initialBoard(8);
        TITLE_ARROWS.forEach(sq => { if (!board[sq]) board[sq] = ARROW; });
        $('#title-art').innerHTML = boardSvg({ board, n: 8, plain: true, label: '矢の落ちたマスがある盤' });
    }

    renderHelp() {
        $('#help-body').innerHTML = `
            <h3>目的</h3>
            <p>盤には、朱と白の<b>女王</b>が4つずつ。自分の番に<b>動かす女王がなくなった側が負け</b>です（駒の取り合いはありません）。盤の大きさは、10×10 と 8×8（入門）から選べます。朱が先手です。</p>
            ${pic('goal')}
            <h3>1手は2段</h3>
            <p>自分の番には、続けて2つのことをします。</p>
            <p><b>(1) 女王を動かす</b>：自分の女王を1つ選び、チェスのクイーンのように、縦・横・斜めへ好きなだけ動かします。ほかの駒や矢は<b>飛び越せません</b>。動かさずに終えることはできません。</p>
            <p><b>(2) 矢を撃つ</b>：動いた先から、同じように縦・横・斜めへ、矢を1本撃ちます。矢も、ほかの駒や矢を飛び越せません。</p>
            ${pic('move')}
            ${pic('shoot')}
            <h3>矢は消えない</h3>
            <p>矢が落ちたマスは、その後ずっと、女王も矢も<b>通れず、止まれません</b>。手が進むほど盤が狭くなり、自分の女王の動ける場所と、相手の動ける場所の取り合いになります。</p>
            ${pic('burn')}
            <h3>勝ち負け</h3>
            <p>自分の番に、4つの女王がすべて、まわりを駒や矢や盤の端でふさがれていて動かせなければ負けです。引き分けはありません。</p>
            ${pic('end')}
            <h3>操作</h3>
            <p>画面の帯が「① 女王を選ぶ → ② 動かす先 → ③ 矢を撃つ」と案内します。(1) 自分の女王を押す（動かせる女王は輪で光ります）→ (2) 動かせるマス（金の点）を押す → (3) 矢の届くマス（赤い照準）を押すと、1手が決まります。選び直したいときは、「ひとつ戻る」を押すか、選んだ女王や動いた先をもう一度押します。</p>
            ${pic('tap')}
            <p>最後の手には、動かす前のマスに点線の枠、動いた先に金の輪、矢の落ちたマスに金の点が付きます。上の帯の矢印で1手戻せます（待った。CPU 戦では、あなたの手とそのあとの CPU の手を戻します）。電球は、おすすめの手を★で教えます（★は手を送るまで残り、違う女王や動かす先を選ぶと消えます）。</p>
            <p>終局のあとは、対局者の欄の両側の ‹ ›で、手順を1手ずつ見返せます（オンラインで途中からつないだときは、つないだ所から）。また、見返している間は、形勢が大きく動いた手（分かれ目）を ◆ で示し、その局面ではよさそうな手を盤に出します（浅い読みなので目安です）。オンラインで途中からつないだときは、分かれ目を調べません。</p>
            <h3>CPU の強さ</h3>
            <p>やさしい・ふつう・つよい の3つ。やさしいはほとんど思いつきで動かします。ふつうは、1手先の盤で、自分が先に着けるマスが一番多くなる手を選びますが、ときどき見落とします。つよいは、領域（女王や王の動きで先に着けるマスの数）を見ながら、数手先まで読みます。</p>`;
    }

    // ---- ゲーム画面 ----

    render() {
        if (!this.controller) return;
        const view = this.controller.getView();
        const prev = this.played;
        this.view = view;
        this.review.record(view);
        // 手の動きの最中は、描くのを動きの終わりまで待つ（終わったら描き直す）
        if (this.busy) return;
        this.played = view;
        this.playEvents(view, prev);
        if (this.busy) return;
        if (!view.myTurn || view.over) {
            this.pending = null;
            this.awaiting = false;
        }
        this.renderPlayers(view);
        this.renderStatus(view);
        this.renderBoard(view);
        $('#undo').disabled = !view.canUndo || this.busy;
        // ヒントと「一手戻す」はローカル対戦だけ
        $('#undo').hidden = Boolean(this.controller.isOnline);
        $('#hint').hidden = Boolean(this.controller.isOnline) || view.over;
        // 終局のあとは、使えなくなるヒントの代わりに「もう一度」「結果」を出す（結果を閉じて盤を見ても戻れる）
        $('#again-board').hidden = !view.over || Boolean(this.controller.lobby?.spectator);
        $('#result-open').hidden = !view.over;
        if (!view.over) this.resultShown = false;
        if (view.over && !this.busy && !$('#result').open && !this.resultTimer && !this.resultShown) {
            this.resultTimer = Motion.afterIdle(() => {
                this.resultTimer = null;
                this.showResult();
            }, RESULT_DELAY_MS);
        }
        // 終局のあとの見返し
        const review = this.review.status(view, !this.controller.isOnline);
        paintReviewButtons($('#screen-game'), review);
        if (review?.reviewing) $('#status').textContent = reviewLabel(review);
        this.updateTurning(view, review);
    }

    // 見返しで、はじめの方の局面を作り直す関数（オンラインはなし）
    reviewFill() {
        const controller = this.controller;
        return !controller || controller.isOnline ? null : () => replayViews(Game, controller.game.persist(), game => createGameView(game, null));
    }

    // 分かれ目の欄。オンラインで手順がそろっていないときは、出さない
    updateTurning(view, review) {
        const partial = view.over && review?.reviewing && this.controller.isOnline
            && framesOf(this.review, view, null).length !== view.ply + 1;
        this.turning.update(view, partial ? null : review);
    }

    // delta 手進む（負なら戻る）。盤などの表示だけを変え、音や演出は出し直さない
    stepReview(delta) {
        const controller = this.controller;
        if (!controller || !this.view?.over) return;
        this.review.step(delta, this.reviewFill());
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
        const first = view.firstSeat ?? 0;
        $('#players').innerHTML = [0, 1].map(seat => {
            const active = !view.over && view.current === seat;
            const thinking = active && view.players[seat].isCPU;
            const won = view.over && view.winner === seat;
            const color = colorOf(seat, first);
            return `<div class="player ${active ? 'active' : ''} ${thinking ? 'thinking' : ''} ${won ? 'won' : ''}" data-seat="${seat}">
                ${queenSvg(color)}<span class="who"><span class="name">${escapeHtml(this.nameOf(seat))}</span><span class="goal">${COLOR_NAME[color]}${color === RED ? '（先手）' : '（後手）'}</span></span></div>`;
        }).join('');
    }

    renderStatus(view) {
        view = this.review.apply(view);   // 見返しの間は、過去の局面
        let text = '';
        const mine = !view.over && view.myTurn;
        if (!view.over) {
            const who = this.hotseat(view) ? `${this.nameOf(view.current)}：` : '';
            if (mine) {
                text = [
                    `${who}① 動かす女王を選んでください`,
                    `${who}② 女王を動かすマスを選んでください`,
                    `${who}③ 矢を撃つマスを選んでください`
                ][this.step() - 1];
            } else {
                text = view.players[view.current].isCPU ? 'CPU が考えています' : `${this.nameOf(view.current)}の番です`;
            }
        }
        // 終局のあとは、勝った側と理由を1行で残す（矢が刺さるまでは出さない）
        if (view.over && !this.busy) text = this.resultLine(view);
        $('#status').textContent = text;
        const step = this.step();
        document.querySelectorAll('#steps li').forEach(li => {
            const k = Number(li.dataset.step);
            li.classList.toggle('now', mine && k === step);
            li.classList.toggle('done', mine && k < step);
        });
        $('#steps').classList.toggle('idle', !mine);
        $('#step-back').disabled = !mine || step === 1;
    }

    // 結果の見出し（勝った側）
    winnerText(v) {
        if (this.hotseat(v)) return `${this.nameOf(v.winner)}（${COLOR_NAME[colorOf(v.winner, v.firstSeat ?? 0)]}）の勝ち`;
        if (v.winner === v.you) return 'あなたの勝ち';
        return this.controller?.isOnline ? `${this.nameOf(v.winner)}の勝ち` : 'CPU の勝ち';
    }

    resultLine(v) {
        const loser = 1 - v.winner;
        const name = !this.hotseat(v) && loser === v.you ? 'あなた' : this.nameOf(loser);
        const timedOut = v.timedOut !== null && v.timedOut !== undefined;
        return `${this.winnerText(v)}：${name}${timedOut ? 'が時間切れ' : 'の女王は動けない'}`;
    }

    renderBoard(view) {
        view = this.review.apply(view);   // 見返しの間は、過去の局面
        const mine = this.myTurn();
        const n = view.size;
        const color = this.myColor(view);
        const board = this.busyBoard ?? view.board;
        const step = mine ? this.step() : 0;
        const own = mine ? new Set(movableQueens(board, n, color)) : new Set();
        let selected = -1;
        let targets = new Set();
        let shots = new Set();
        let pending = null;
        let movable = own;
        if (mine && step >= 2) {
            movable = new Set([...own].filter(sq => sq !== this.pending.from));
            selected = step === 2 ? this.pending.from : -1;
            if (step === 2) targets = new Set(slideTargets(board, n, this.pending.from));
        }
        if (mine && step === 3) {
            pending = { from: this.pending.from, to: this.pending.to, color };
            shots = new Set(arrowTargets(board, n, pending.from, pending.to));
            movable = new Set();
        }
        // 分かれ目の手の前の局面では、よさそうな手を盤に示す
        const turn = this.view?.over ? this.turning.markAt(view.ply) : null;
        const hint = turn ?? (this.hintCmd && mine ? this.hintCmd : null);
        $('#board').innerHTML = boardSvg({
            board, n, selected, pending, movable, targets, shots, hint,
            last: view.lastMove,
            burst: this.burst,
            label: '盤'
        });
        this.burst = -1;
    }

    // ---- 出来事の演出 ----

    playEvents(view, prev) {
        // 待ったで記録が縮むと、出来事の番号も戻る。戻った分は、新しい出来事として数えない
        const top = view.events.at(-1)?.seq ?? 0;
        if (top < this.lastSeq) this.lastSeq = top;
        const fresh = view.events.filter(e => e.seq > this.lastSeq);
        this.lastSeq = top || this.lastSeq;
        if (!prev || !fresh.length) return;
        const move = [...fresh].reverse().find(e => e.type === 'move');
        // 音：動きの音と矢の音は animateMove が鳴らす。ここでは、動きを見せない（動きを減らす）ときの音と、勝ち負け
        const twoPlayers = this.hotseat(view);
        const ending = view.over && !prev.over;
        if (move && reduceMotion()) {
            const mine = twoPlayers || move.seat === view.you;
            music.play(mine ? 'place' : (view.myTurn ? 'turn' : 'notify'));
        }
        if (ending) {
            const result = twoPlayers || view.winner === view.you ? 'win' : 'lose';
            const controller = this.controller; // ホームに戻る・次を始める・待ったのあとは、結果の音を鳴らさない
            setTimeout(() => { if (this.controller === controller && this.view?.over) music.play(result); }, 300 + (reduceMotion() ? 0 : SLIDE_MS + FLIGHT_MS + LAND_MS));
            this.recordLocalResult(view);
        }
        if (move) {
            // 自分が送った手は、女王をもう動かして見せているので、滑る動きを省く
            const skip = this.awaiting && this.sent && move.from === this.sent.from && move.to === this.sent.to;
            this.pending = null;
            this.awaiting = false;
            this.hintCmd = null;
            if (!reduceMotion()) this.animateMove(move, view, skip);
            else this.burst = move.arrow;
        }
    }

    // 女王が滑る → 矢が飛ぶ → 矢が刺さる。終わったら、今の盤を描き直す
    animateMove(move, view, skip) {
        this.clearBusy();
        this.busy = true;
        const n = view.size;
        const scale = Motion.speedScale();
        // 動かす前の盤：今の盤の、矢を消して、女王を元のマスへ戻す
        const before = [...view.board];
        before[move.arrow] = 0;
        before[move.to] = 0;
        before[move.from] = move.color;
        const slideMs = skip ? 0 : SLIDE_MS;
        const total = slideMs + FLIGHT_MS + LAND_MS;
        Motion.hold(total + 100);
        this.busyBoard = before;
        const redraw = (pendingMove) => {
            $('#board').innerHTML = boardSvg({ board: before, n, pending: pendingMove, label: '盤' });
        };
        // 自分が動かした女王は、動いた先にもう見せているので、そこから始める
        redraw(skip ? { from: move.from, to: move.to, color: move.color } : null);
        this.renderPlayers(view);
        this.renderStatus({ ...view, over: view.over, myTurn: false });
        const svg = () => $('#board').querySelector('svg');
        const slide = () => {
            const [fx, fy] = centerOf(move.from, n);
            const [tx, ty] = centerOf(move.to, n);
            const queen = svg()?.querySelector(`.queen[data-sq="${move.from}"]`);
            if (queen?.animate) {
                queen.parentNode.appendChild(queen);
                queen.animate([
                    { transform: 'translate(0px, 0px) scale(1)' },
                    { transform: `translate(${(tx - fx) / 2}px, ${(ty - fy) / 2}px) scale(1.12)`, offset: 0.5 },
                    { transform: `translate(${tx - fx}px, ${ty - fy}px) scale(1)` }
                ], { duration: SLIDE_MS * scale, easing: 'cubic-bezier(.4,.05,.2,1)', fill: 'forwards' });
            }
        };
        const fire = () => {
            music.play('shoot');
            const [fx, fy] = centerOf(move.to, n);
            const [tx, ty] = centerOf(move.arrow, n);
            const root = svg();
            const layer = root?.querySelector('.fly-layer');
            if (!layer) return;
            layer.innerHTML = FLYING_ARROW;
            const arrow = layer.firstElementChild;
            const angle = Math.atan2(ty - fy, tx - fx) * 180 / Math.PI;
            const mx = (fx + tx) / 2;
            const my = (fy + ty) / 2;
            const lift = Math.min(1.1, 0.25 + Math.hypot(tx - fx, ty - fy) * 0.1);
            // 矢は、弧を描いて飛ぶ（真ん中でいちばん高く、大きく見える）
            const queen = root.querySelector(`.queen[data-sq="${move.from}"], .queen[data-sq="${move.to}"]`);
            queen?.animate?.([{ transform: queen.style.transform }, { transform: 'scale(.9)' }, { transform: 'scale(1)' }], { duration: 220 * scale });
            arrow.style.opacity = '0';
            arrow.animate?.([
                { transform: `translate(${fx}px, ${fy}px) rotate(${angle}deg) scale(.7)`, opacity: 1 },
                { transform: `translate(${mx}px, ${my - lift}px) rotate(${angle - 8}deg) scale(1.25)`, opacity: 1, offset: 0.5 },
                { transform: `translate(${tx}px, ${ty}px) rotate(${angle}deg) scale(.9)`, opacity: 1 }
            ], { duration: FLIGHT_MS * scale, easing: 'cubic-bezier(.3,.1,.7,.9)', fill: 'forwards' });
            // 通った道に、すっと消える筋を引く
            const trail = document.createElementNS('http://www.w3.org/2000/svg', 'line');
            trail.setAttribute('class', 'trail');
            ['x1', 'y1', 'x2', 'y2'].forEach((k, i) => trail.setAttribute(k, String([fx, fy, tx, ty][i])));
            layer.prepend(trail);
            trail.animate?.([{ opacity: 0.0 }, { opacity: 0.55, offset: 0.4 }, { opacity: 0 }], { duration: (FLIGHT_MS + 160) * scale });
        };
        const land = () => music.play('stick');
        this.busyTimers.push(setTimeout(slide, 0));
        this.busyTimers.push(setTimeout(() => { music.play('place'); }, slideMs * scale));
        this.busyTimers.push(setTimeout(fire, slideMs * scale + 120 * scale));
        this.busyTimers.push(setTimeout(land, (slideMs + FLIGHT_MS + 120) * scale));
        this.busyTimers.push(setTimeout(() => {
            this.busyTimers = [];
            this.busy = false;
            this.busyBoard = null;
            this.burst = move.arrow;
            this.render();
            // 自分の番になったことを、そっと知らせる（結果が出るときは、結果の音）
            if (!view.over && view.myTurn && !this.hotseat(view)) music.play('turn');
        }, (total + 120) * scale + 60));
    }

    // ---- ダイアログ ----

    showResult() {
        const v = this.view;
        if (!v || !v.over) return;
        this.resultShown = true;
        const winnerColor = colorOf(v.winner, v.firstSeat ?? 0);
        $('#result-title').textContent = this.winnerText(v);
        const loser = this.nameOf(1 - v.winner);
        $('#result-text').innerHTML = `<span class="score">${queenSvg(winnerColor)}${escapeHtml(loser)}の女王は、すべて動けなくなった</span>`;
        $('#result').showModal();
    }

    // ---- ヒント ----

    // おすすめの手に印を付ける（画面だけ。記録には入れず、自分が打ったら消す）。動かす女王・動かす先・矢の先に★を付ける
    showHint() {
        if (!this.myTurn()) return this.toast('いまはあなたの番ではありません');
        this.controller?.requestHint?.((command) => this.applyHint(command));
    }

    // 裏で読んだおすすめの手を出す
    applyHint(command) {
        if (!command) return this.toast('いまはあなたの番ではありません');
        this.hintCmd = command;
        this.pending = null;
        music.play('select');
        this.render();
        const n = this.view.size;
        this.toast(`おすすめ：${coordName(command.from, n)} の女王を ${coordName(command.to, n)} へ動かし、矢を ${coordName(command.arrow, n)} へ（★）`);
    }

    toast(message) {
        const el = $('#toast');
        el.textContent = message;
        // 盤（とヒントの印）を隠さないように、盤のすぐ上に出す。盤が見えていない画面では、CSS の場所のまま
        const board = $('#board').getBoundingClientRect();
        el.style.top = board.height ? `${Math.max(8, board.top - el.offsetHeight - 8)}px` : '';
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
    }
}

// 持ち時間の選択・対局の時計・時間切れの表示・遊び方は clock-ui.js
export default withClockUI(UI, { game: 'amazons', notify: () => music.play('notify') });
