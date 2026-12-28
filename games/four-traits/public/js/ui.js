/**
 * 画面（タイトル・ゲーム・終わり・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 * - 渡す番：下の駒の一覧から1つ選び、「この駒を渡す」を押す（選んだ駒をもう一度押しても渡せる）
 * - 置く番：渡された駒が上に出る。光っているマスを押すと置く
 */

import { CELLS, cellName, pieceName, TRAITS } from './rules.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { normalizeLevel } from './cpu-player.js';
import { symbolsSvg, pieceSvg, miniBoard } from './art.js';
import { pic } from './help-pictures.js';
import Game from './game.js';
import { createGameView } from './game-view.js';
import { createReview, replayViews, paintReviewButtons, reviewStepOf, reviewLabel } from './review-kit.js';
import { music } from './music.js';
import { reachNotice } from './game-view.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { getServerUrl } from './online-config.js';
import { recordResult, currentUser } from './netplay/user-stats.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';
import { withClockUI, clockSetting } from './clock-ui.js';
import { FISCHER_PRESETS } from './clock-kit.js';

mountLevelNote(globalThis.document?.querySelector?.('#cpu-level'));

const GAME = 'four-traits';

const SETTINGS_KEY = 'four-traits.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const RESULT_DELAY_MS = 1100;
const PLACE_MS = 320;
const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const reduceMotion = () => !Motion.enabled(); // 動きを減らす設定のとき

function loadSettings(key = SETTINGS_KEY) {
    const defaults = { mode: 'cpu', level: 'normal', turn: 1, square: 'off' };
    try {
        const saved = loadJson(key, {});
        return {
            mode: ['cpu', 'two'].includes(saved.mode) ? saved.mode : defaults.mode,
            level: normalizeLevel(saved.level ?? defaults.level),
            turn: [1, 2].includes(saved.turn) ? saved.turn : defaults.turn,
            square: ['off', 'on'].includes(saved.square) ? saved.square : defaults.square
        };
    } catch {
        return defaults;
    }
}

function saveSettings(settings) {
    saveJson(SETTINGS_KEY, settings);
}

class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.hint = null;       // ヒントの操作（画面だけ。記録には入れない）
        this.selected = null;   // 渡そうとして選んだ駒
        this.view = null;
        this.lastSeq = 0;
        this.anim = null;       // 直前に置いたマス
        this.resultTimer = null;
        this.resultShown = false;
        // 終局のあとの見返し（盤と欄を描くのに使う、手で変わる項目）
        this.review = createReview({ fields: ['board', 'current', 'phase', 'ply', 'lastMove', 'winner', 'step', 'hand', 'left', 'winCells', 'winTraits'] });
        $('#symbols').innerHTML = symbolsSvg();
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）。2人で、足りない席は CPU
        this.online = new NetplayLobby({
            title: 'クアルト',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 750,
            minPlayers: 2,
            maxPlayers: 2,
            settings: [
                { key: 'square', label: '勝ちの形', options: [{ value: 'off', label: '縦・横・斜め' }, { value: 'on', label: '2×2 も' }] },
                clockSetting(FISCHER_PRESETS),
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
        // 動きの長さに倍率を掛ける（動きを減らす設定のときは動かさない）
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
        if (this.hint) this.hint = this.controller.hint();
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
        this.clearTransient();
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        this.view = null;
        this.anim = null;
        this.resultShown = false;
        this.review.reset();
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.lastSeq = this.controller.getView().events.at(-1)?.seq ?? 0;
        this.render();
    }

    clearTransient() {
        this.hint = null;
        this.selected = null;
        this.resultTimer?.();
        this.resultTimer = null;
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const { mode, level, turn, square } = this.settings;
        const players = mode === 'two'
            ? [{ name: 'プレイヤー1', isCPU: false }, { name: 'プレイヤー2', isCPU: false }]
            : [{ name: currentUser() || 'あなた', isCPU: false }, { name: 'CPU', isCPU: true, cpuLevel: level }];
        // turn 2：後攻（相手が先に駒を渡す）
        this.startGame({ players, options: { startedAt: Date.now(), square: square === 'on', firstSeat: turn === 2 ? 1 : 0 } });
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
        this.clearTransient();
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
    }

    bindStatic() {
        // 終局のあとの見返しの ‹ ›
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
        pick('#turn', 'turn', Number);
        pick('#square', 'square');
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
            const cell = event.target.closest('[data-cell]');
            if (cell) this.onCell(Number(cell.dataset.cell));
        });
        $('#tray').addEventListener('click', (event) => {
            const button = event.target.closest('[data-piece]');
            if (button) this.onPiece(Number(button.dataset.piece));
        });
        $('#hand').addEventListener('click', (event) => {
            if (event.target.closest('#give') && this.selected !== null) this.act({ type: 'give', piece: this.selected });
        });
    }

    // ---- 操作 ----

    myTurn() {
        const v = this.view;
        return !!v && !v.over && v.myTurn;
    }

    // 盤のマスを押したとき：置く番なら、渡された駒を置く
    onCell(cell) {
        if (!this.myTurn()) return undefined;
        const v = this.view;
        if (v.step !== 'place') return this.refuse('下の一覧から、相手に渡す駒を選んでください');
        if (!v.legal.places.includes(cell)) return this.refuse('駒のあるマスには置けません');
        return this.act({ type: 'place', to: cell });
    }

    // 一覧の駒を押したとき：選ぶ。選んだ駒をもう一度押すと渡す
    onPiece(piece) {
        const v = this.view;
        if (!this.myTurn() || !v.left.includes(piece)) return undefined;
        if (v.step !== 'give') return this.refuse('先に、渡された駒を盤に置いてください');
        if (this.selected === piece) return this.act({ type: 'give', piece });
        this.selected = piece;
        music.play('select');
        this.render();
        return undefined;
    }

    act(command) {
        this.hint = null;
        this.selected = null;
        this.controller?.send(command);
    }

    refuse(message) {
        music.play('error');
        this.toast(message);
    }

    undo() {
        if (!this.controller?.undo()) return;
        music.play('cancel');
        this.selected = null;
        this.resultTimer?.();
        this.resultTimer = null;
        $('#result').close();
    }

    // ---- タイトル・遊び方 ----

    renderSetup() {
        const { mode, level, turn, square } = this.settings;
        const mark = (selector, value) => document.querySelectorAll(`${selector} button`).forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === String(value))));
        mark('#mode', mode);
        mark('#cpu-level', level);
        mark('#turn', turn);
        mark('#square', square);
        document.querySelectorAll('.cpu-only').forEach(el => el.classList.toggle('off', mode !== 'cpu'));
    }

    // 斜めに「高い」駒が4つそろった場面
    renderTitleArt() {
        const pieces = { 0: 2, 5: 7, 10: 10, 15: 15, 3: 5, 6: 8, 12: 1 };
        $('#title-art').innerHTML = miniBoard({ pieces, marks: { 0: 'win', 5: 'win', 10: 'win', 15: 'win' }, cls: 'big' });
    }

    renderHelp() {
        $('#help-body').innerHTML = `
            <h3 data-tab="目的">目的</h3>
            <p>4×4 の盤に駒を置いていき、<b>同じ特徴をもつ駒を4つ並べた</b>人の勝ちです。自分の色はありません。16個の駒は、2人の共有です。</p>
            ${pic('traits')}
            <h3 data-tab="進め方">進め方</h3>
            <p>先攻は、相手に渡す駒を1つ選びます。渡された人は、その駒を好きな空きマスに置き、続けて、相手に渡す駒を選びます。これをくり返します。<b>自分が置く駒は、相手が決めます。</b></p>
            ${pic('turn')}
            <h3 data-tab="勝ち">勝ち</h3>
            ${pic('win')}
            ${pic('square')}
            ${pic('draw')}
            <h3 data-tab="勝ち">こつ</h3>
            <p>3つ並んで、共通の特徴がある列には気をつけます。その特徴をもつ駒を渡すと、相手がそろえます。残りの駒がすべてそうなると、どれを渡しても負けです。</p>
            <h3 data-tab="操作">操作</h3>
            <p>渡すときは、下の一覧の駒を押して、「この駒を渡す」を押します。置くときは、光っているマスを押します。電球で、おすすめの手を出せます。矢印で、1手戻せます（CPU 戦では、あなたの番とそのあとの CPU の番を戻します）。</p>
            <p>終局のあとは、対局者の欄の両側の ‹ ›で、手順を1手ずつ見返せます（オンラインで途中からつないだときは、つないだ所から）。</p>
            <h3 data-tab="操作">CPU の強さ</h3>
            <p>やさしいは、ほとんどでたらめに打ちます。ふつうは、そろう場所には必ず置き、すぐそろえられる駒は渡しません。つよいは、先の手まで読み、終盤は読み切ります。</p>`;
    }

    // ---- ゲーム画面 ----

    render() {
        if (!this.controller) return;
        const view = this.controller.getView();
        const prev = this.view;
        this.view = view;
        if (!this.myTurn()) this.selected = null;
        this.review.record(view);
        this.playEvents(view, prev);
        this.renderPlayers(view);
        this.renderGuide(view);
        this.renderHand(view);
        this.renderBoard(view);
        this.renderTray(view);
        $('#undo').disabled = !view.canUndo;
        // ヒントと「一手戻す」はローカル対戦だけ
        $('#undo').hidden = Boolean(this.controller.isOnline);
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
        if (review?.reviewing) $('#guide').innerHTML = `<span class="msg">${reviewLabel(review)}</span>`;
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
        this.render();
    }

    // 席の呼び名（CPU 戦は「あなた」「CPU」、2人で遊ぶときは「白」「黒」）
    nameOf(seat) {
        return this.view.players[seat].name;
    }

    renderPlayers(view) {
        view = this.review.apply(view);   // 見返しの間は、過去の局面
        const two = this.hotseat(view);
        $('#players').innerHTML = [0, 1].map(seat => {
            const active = !view.over && view.current === seat;
            const thinking = active && view.players[seat].isCPU;
            const won = view.over && view.winner === seat;
            const mine = Boolean(this.controller?.isOnline) && view.you === seat;
            const name = `${mine ? 'あなた・' : ''}${escapeHtml(this.nameOf(seat))}`;
            const role = active ? (view.step === 'place' ? '置く番' : '渡す番') : (seat === view.firstSeat ? '先攻' : '後攻');
            return `<div class="player ${active ? 'active' : ''} ${thinking ? 'thinking' : ''} ${won ? 'won' : ''}" data-seat="${seat}">
                <span class="name">${name}</span><span class="stock">${two || !view.players[seat].isCPU ? role : `${role}・CPU`}</span></div>`;
        }).join('');
    }

    // 画面の上の案内文：今することを1行で
    renderGuide(view) {
        const el = $('#guide');
        if (view.over || !view.step) {
            el.innerHTML = view.over && view.winTraits ? `<span class="msg">${view.winTraits.map(i => TRAITS[i].label).join('・')}がそろいました</span>` : '';
            return;
        }
        let text;
        if (this.myTurn()) text = view.step === 'place' ? '渡された駒を、空きマスに置いてください' : '相手に渡す駒を、下から選んでください';
        else {
            const who = view.players[view.current];
            text = who.isCPU ? 'CPU が考えています' : `${escapeHtml(who.name)}の番です`;
        }
        const notice = reachNotice(view);
        const msg = notice ? `<span class="main">${text}</span><span class="warn">${notice}</span>` : text;
        el.innerHTML = view.step === 'place'
            ? `<span class="step-badge s-place">置く</span><span class="msg">${msg}</span>`
            : `<span class="step-badge s-move">渡す</span><span class="msg">${msg}</span>`;
    }

    // 渡された駒（置く番）か、渡そうとして選んだ駒（渡す番）
    renderHand(view) {
        view = this.review.apply(view);   // 見返しの間は、過去の局面
        const giving = view.step === 'give';
        const piece = !view.over && giving ? this.selected : view.hand;
        const art = piece === null ? '<span class="hand-slot"></span>' : `<span class="hand-slot">${pieceSvg(piece)}</span>`;
        const label = view.over ? (view.hand === null ? '対局終了' : '渡した駒') : giving ? (piece === null ? '渡す駒：未選択' : '渡す駒') : '置く駒';
        const detail = piece === null ? '' : pieceName(piece);
        const button = giving && this.myTurn() ? `<button type="button" id="give" class="btn primary${this.hint?.type === 'give' && this.hint.piece === piece ? ' recommended' : ''}" ${piece === null ? 'disabled' : ''}>この駒を渡す</button>` : '';
        $('#hand').innerHTML = `${art}<span class="hand-text"><b>${label}</b><span>${detail}</span></span>${button}`;
    }

    renderBoard(view) {
        view = this.review.apply(view);   // 見返しの間は、過去の局面
        const myTurn = this.myTurn() && view.step === 'place';
        const places = new Set(myTurn ? view.legal.places : []);
        const win = new Set(view.winCells ?? []);
        const hint = this.hint?.type === 'place' ? this.hint.to : null;
        const last = view.lastMove?.to ?? null;
        const anim = this.anim;
        let html = '';
        for (let cell = 0; cell < CELLS; cell++) {
            const p = view.board[cell];
            const classes = ['cell'];
            let inner = '';
            let aria = `${cellName(cell)}（${p >= 0 ? pieceName(p) : '空き'}）`;
            if (p >= 0) {
                inner = pieceSvg(p, anim === cell ? 'drop' : '');
                if (last === cell) classes.push('last');
                if (win.has(cell)) classes.push('win');
            } else if (places.has(cell)) {
                classes.push('target');
                aria += '（置ける）';
            }
            if (hint === cell) {
                classes.push('recommended');
                inner += '<span class="rec" aria-hidden="true">★</span>';
            }
            html += `<button type="button" class="${classes.join(' ')}" data-cell="${cell}" aria-label="${aria}">${inner}</button>`;
        }
        $('#board').innerHTML = html;
        $('#board').classList.toggle('mine', myTurn);
        this.anim = null;
    }

    // 16個の駒の一覧。使った駒の場所は空ける（並びは変えない）
    renderTray(view) {
        view = this.review.apply(view);   // 見返しの間は、過去の局面
        const left = new Set(view.left);
        const choosing = this.myTurn() && view.step === 'give';
        $('#tray').innerHTML = Array.from({ length: 16 }, (_, p) => {
            if (!left.has(p)) return '<span class="slot"></span>';
            const recommended = this.hint?.type === 'give' && this.hint.piece === p;
            const cls = ['slot', this.selected === p ? 'selected' : '', recommended ? 'recommended' : ''].join(' ');
            return `<button type="button" class="${cls}" data-piece="${p}" aria-pressed="${this.selected === p}" aria-label="${pieceName(p)}">${pieceSvg(p)}${recommended ? '<span class="rec" aria-hidden="true">★</span>' : ''}</button>`;
        }).join('');
        $('#tray').classList.toggle('choosing', choosing);
    }

    // ---- 出来事の演出 ----

    playEvents(view, prev) {
        const fresh = view.events.filter(e => e.seq > this.lastSeq);
        // 待ったで最初まで戻すと events が空になるので 0 に戻す（オンラインは待ったがないので、前の番号を残す）
        this.lastSeq = view.events.at(-1)?.seq ?? (this.controller?.isOnline ? this.lastSeq : 0);
        if (!prev || !fresh.length) return;
        const twoPlayers = this.hotseat(view);
        const placed = fresh.findLast(e => e.type === 'place');
        if (placed && !reduceMotion()) {
            this.anim = placed.to;
            Motion.hold(PLACE_MS);
        }
        const last = fresh.at(-1);
        if (view.over && !prev.over) {
            music.play(view.winner === null ? 'notify' : twoPlayers || view.winner === view.you ? 'win' : 'lose');
            this.recordLocalResult(view);
        } else if (!twoPlayers && last.seat !== view.you && this.myTurn()) music.play('turn');
        else music.play(last.type === 'give' ? 'select' : 'place');
    }

    // ---- ダイアログ ----

    showResult() {
        const v = this.view;
        if (!v || !v.over) return;
        this.resultShown = true;
        const twoPlayers = this.hotseat(v);
        const title = v.winner === null ? '引き分け'
            : twoPlayers ? `${this.nameOf(v.winner)}の勝ち`
                : v.winner === v.you ? 'あなたの勝ち' : this.controller?.isOnline ? `${this.nameOf(v.winner)}の勝ち` : 'CPU の勝ち';
        $('#result-title').textContent = title;
        // 時間切れの理由は、clock-ui.js が出し直す
        const reason = v.reason === 'timeout' ? '' : v.winner === null ? '16個を置いても、そろいませんでした' : `${v.winTraits.map(i => TRAITS[i].label).join('・')}がそろいました`;
        $('#result-text').innerHTML = `<small>${reason}</small>`;
        // 観戦している人には「もう一度」を出さない
        $('#again').hidden = Boolean(this.controller?.lobby?.spectator);
        $('#result').showModal();
    }

    // ---- ヒント ----

    // おすすめの手に印を付ける（画面だけ。記録には入れず、自分が打ったら消す）
    showHint() {
        const command = this.myTurn() ? this.controller?.hint() : null;
        if (!command) return this.toast('いまはあなたの番ではありません');
        this.hint = command;
        this.selected = command.type === 'give' ? command.piece : null;
        music.play('select');
        this.render();
        return this.toast(command.type === 'place' ? `おすすめ：${cellName(command.to)}に置く` : `おすすめ：${pieceName(command.piece)}を渡す`);
    }

    toast(message) {
        const el = $('#toast');
        el.textContent = message;
        // 盤（とヒントの印）を隠さないように、盤のすぐ上に出す。盤が見えていない画面では、CSS の場所のまま
        const board = $('#board').getBoundingClientRect();
        el.style.top = board.height ? `${Math.max(8, board.top - el.offsetHeight - 8)}px` : '';
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 1600);
    }
}

// 持ち時間の選択・対局の時計・時間切れの表示・遊び方は clock-ui.js
export default withClockUI(UI, { game: 'four-traits', notify: () => music.play('notify') });
