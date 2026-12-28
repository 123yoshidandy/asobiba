/**
 * 画面（タイトル・ゲーム・終わり・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 * - 盤は4枚の小盤（board-svg.js）。1手は2段：(1) 空きマスを押して石を置く場所を決める（まだ盤には反映しない）
 *   (2) 盤の角に出る8つのボタンから、回す小盤と向きを選ぶ。選ぶと、置いて回した1手として送る
 * - 打たれた手は、石が置かれて、そのあと小盤がくるっと回る動きで見せる（動きを減らす設定のときは、すぐ盤を更新する）
 * - 5つ並んだら、並んだ石を金の輪で光らせて知らせる
 */

import { BLACK, WHITE, colorOf, rotated, inverseDir, movedTo, fiveLines, sizeOf, quadCells, quadNames, DIR_NAMES } from './rules.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import Game from './game.js';
import { createGameView } from './game-view.js';
import { createReview, replayViews, paintReviewButtons, reviewStepOf, reviewLabel } from './review-kit.js';
import { normalizeLevel } from './cpu-player.js';
import { symbolsSvg, stoneSvg, COLOR_NAME, STONE_KEYS } from './art.js';
import { boardSvg, centerOf, turnLabel } from './board-svg.js';
import { pic } from './help-pictures.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { getServerUrl, GAME } from './online-config.js';
import { recordResult, currentUser } from './netplay/user-stats.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';
import { withClockUI, clockSetting } from './clock-ui.js';
import { FISCHER_PRESETS } from './clock-kit.js';

mountLevelNote(globalThis.document?.querySelector?.('#cpu-level'));

const SETTINGS_KEY = 'pentago.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const RESULT_DELAY_MS = 1300;
const POP_MS = 300;      // 石が現れる動き
const TURN_MS = 700;     // 小盤が回る動き

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const reduceMotion = () => !Motion.enabled(); // 動きを減らす設定のとき

function loadSettings(key = SETTINGS_KEY) {
    const defaults = { mode: 'cpu', level: 'normal', color: 1, board: 'standard' };
    try {
        const saved = loadJson(key, {});
        return {
            mode: ['cpu', 'two'].includes(saved.mode) ? saved.mode : defaults.mode,
            level: normalizeLevel(saved.level ?? defaults.level),
            color: [1, 2, 3, 4].includes(saved.color) ? saved.color : defaults.color,
            board: saved.board === 'xl' ? 'xl' : defaults.board
        };
    } catch {
        return defaults;
    }
}

function saveSettings(settings) {
    saveJson(SETTINGS_KEY, settings);
}

// タイトルの絵：黒が1行目に5つ並んだ盤（並んだ石を金の輪で囲む）
const TITLE_BLACK = [0, 1, 2, 3, 4, 14, 21, 28];
const TITLE_WHITE = [7, 8, 13, 15, 22, 27, 33];

class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.hintCmd = null;
        this.view = null;
        this.played = null;      // 音と記録を出し終えた局面（動きの最中に届いた局面は、まだ入れない）
        this.lastSeq = 0;
        this.review = createReview({ fields: ['board', 'current', 'lastMove', 'ply', 'counts', 'winLines'] });
        this.pending = null;     // 置くことにしたマス（まだ送っていない）
        this.awaiting = false;   // 回す向きを選んで、手を送ったところか（結果が来るまで、置いた石を見せ続ける）
        this.busy = false;       // 手の動き（石が現れる→小盤が回る）の最中か
        this.busyTimers = [];
        this.resultTimer = null;
        this.resultShown = false;
        $('#symbols').innerHTML = symbolsSvg();
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）。2人で、足りない席は CPU
        this.online = new NetplayLobby({
            title: 'ペンタゴ',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 700,
            minPlayers: 2,
            maxPlayers: 4,
            settings: [
                { key: 'board', label: '盤', options: [{ value: 'standard', label: '2人（6×6）' }, { value: 'xl', label: '4人（9×9）' }] },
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
        // ロビーの人数の表示と「CPU を追加」は、部屋の設定に合わせる（サーバーの maxPlayersFor と同じ）
        Object.defineProperty(this.online, 'maxPlayers', {
            get: () => {
                const settings = this.online.controller?.lobby?.settings ?? {};
                return settings.board === 'xl' ? 4 : 2;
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
            this.render();
        }
    }

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id は始めた時刻から作る（同じ対戦を2回数えない）。2人で1台を使う対戦は送らない
    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || this.hotseat(view) || !controller.game.options.startedAt) return;
        const outcome = view.draw ? 'draw' : this.winnersOf(view).includes(view.you) ? 'win' : 'loss';
        recordResult({ game: GAME, id: `${GAME}-${controller.game.options.startedAt}`, outcome });
    }

    // 勝った席（4人の盤は、複数のこともある）
    winnersOf(view) {
        return view.winners ?? (view.winner === null ? [] : [view.winner]);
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
        this.pickedQuad = null;
        this.awaiting = false;
        this.clearBusy();
        this.resultTimer?.();
        this.resultTimer = null;
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        this.view = null;
        this.played = null;
        this.review.reset();
        this.resultShown = false;
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.lastSeq = this.controller.getView().events.at(-1)?.seq ?? 0;
        this.render();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const { mode, level, color, board } = this.settings;
        const xl = board === 'xl';
        const seats = xl ? [0, 1, 2, 3] : [0, 1];
        const mine = color <= seats.length ? color - 1 : 0;   // あなたの色の席
        const players = seats.map(seat => (mode === 'two'
            ? { name: `プレイヤー${seat + 1}`, isCPU: false }
            : seat === mine
                ? { name: currentUser() || 'あなた', isCPU: false }
                : { name: xl ? `CPU${seat < mine ? seat + 1 : seat}` : 'CPU', isCPU: true, cpuLevel: level }));
        this.startGame({ players, options: { startedAt: Date.now(), ...(xl ? { xl } : {}) } });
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
        this.controller?.stop();
        this.controller = null;
        this.hintCmd = null;
        this.pending = null;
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
        pick('#size', 'board');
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
        const board = $('#board');
        const xlTurn = $('#xl-turn');   // 4人の盤の、回す小盤と向き
        const areas = [board, xlTurn];
        const listen = (type, handler) => areas.forEach(area => area.addEventListener(type, handler));
        listen('click', (event) => {
            const pickQuad = event.target.closest('button[data-pick]');
            if (pickQuad) return this.onPickQuad(Number(pickQuad.dataset.pick));
            const turn = event.target.closest('.turn-btn');
            // 押したまま指を外して離したときは、決めない（キーボードの click は detail が 0）
            if (turn && event.detail > 0 && this.tapCancelled) return;
            if (turn) return this.onTurn(Number(turn.dataset.quad), turn.dataset.dir);
            const cell = event.target.closest('[data-sq]');
            if (cell) this.onCell(Number(cell.dataset.sq));
        });
        // 回すボタンに触れている間は、回す小盤に印を付ける
        const preview = (event, on) => {
            const turn = event.target.closest?.('.turn-btn');
            if (!turn) return;
            board.querySelectorAll('.quad').forEach(q => q.classList.toggle('preview', on ? q.dataset.quad === turn.dataset.quad : Number(q.dataset.quad) === this.pickedQuad));
        };
        listen('pointerover', (event) => preview(event, true));
        listen('pointerout', (event) => preview(event, false));
        listen('focusin', (event) => preview(event, true));
        listen('focusout', (event) => preview(event, false));
        // 押している間だけ、回した先の石の並びを薄く見せる
        let pressed = null;
        listen('pointerdown', (event) => {
            pressed = event.target.closest('.turn-btn');
            this.tapCancelled = false;
            if (pressed) this.showTurnPreview(Number(pressed.dataset.quad), pressed.dataset.dir);
        });
        const release = (event) => {
            if (!pressed) return;
            const at = event.type === 'pointerup' ? document.elementFromPoint(event.clientX, event.clientY)?.closest('.turn-btn') : null;
            this.tapCancelled = at !== pressed;
            pressed = null;
            this.clearTurnPreview();
        };
        document.addEventListener('pointerup', release);
        document.addEventListener('pointercancel', release);
    }

    // ---- 操作 ----

    myTurn() {
        const v = this.view;
        return !!v && !v.over && v.myTurn && !this.busy && !this.awaiting;
    }

    // (1) 石を置く場所を決める（もう一度同じマスを押すと取り消し、別のマスを押すと置き直し）
    onCell(sq) {
        if (!this.myTurn()) return;
        if (this.view.board[sq]) {
            music.play('error');
            this.toast('そのマスには石があります');
            return;
        }
        this.hintCmd = null;
        this.pickedQuad = null;
        this.pending = this.pending === sq ? null : sq;
        music.play('select');
        this.render();
    }

    showTurnPreview(quad, dir) {
        const svg = $('#board .pgboard');
        if (!svg || !this.myTurn() || this.pending === null) return;
        const view = this.view;
        const board = [...view.board];
        board[this.pending] = colorOf(view.current, view.firstSeat ?? 0, view.players.length);
        const after = rotated(board, quad, dir);
        const size = sizeOf(board);
        const stones = quadCells(size)[quad].filter(sq => after[sq]).map(sq => {
            const [x, y] = centerOf(sq, size);
            return `<use href="#d-${STONE_KEYS[after[sq]]}" x="${x - 0.4}" y="${y - 0.4}" width=".8" height=".8"/>`;
        }).join('');
        this.clearTurnPreview();
        svg.querySelector(`.quad[data-quad="${quad}"]`)?.classList.add('previewing');
        svg.insertAdjacentHTML('beforeend', `<g class="turn-preview">${stones}</g>`);
    }

    clearTurnPreview() {
        $('#board .turn-preview')?.remove();
        $('#board .quad.previewing')?.classList.remove('previewing');
    }

    // 4人の盤：回す小盤を選ぶ（向きのボタンで決まる）
    onPickQuad(quad) {
        if (!this.myTurn() || this.pending === null) return;
        this.pickedQuad = quad;
        music.play('select');
        this.render();
    }

    // (2) 回す小盤と向きを決めて、1手として送る
    onTurn(quad, dir) {
        if (!this.myTurn() || this.pending === null) return;
        const sq = this.pending;
        this.hintCmd = null;
        this.pickedQuad = null;
        this.awaiting = true;
        this.sentSq = sq;
        const ok = this.controller?.send({ type: 'move', sq, quad, dir });
        if (ok === false) this.awaiting = false;
        // オンラインで手が届かなかったときに、操作できないまま止まらないようにする
        clearTimeout(this.awaitTimer);
        this.awaitTimer = setTimeout(() => {
            if (!this.awaiting) return;
            this.awaiting = false;
            this.render();
        }, 5000);
    }

    undo() {
        if (!this.controller?.undo()) return;
        music.play('cancel');
        this.clearBusy();
        this.pending = null;
        this.awaiting = false;
        this.hintCmd = null;
        this.resultTimer?.();
        this.resultTimer = null;
        $('#result').close();
        this.render();
    }

    // ---- タイトル・遊び方 ----

    renderSetup() {
        const { mode, level, board } = this.settings;
        const xl = board === 'xl';
        const color = !xl && this.settings.color > 2 ? 1 : this.settings.color;
        const mark = (selector, value) => document.querySelectorAll(`${selector} button`).forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === String(value))));
        mark('#mode', mode);
        mark('#cpu-level', level);
        mark('#color', color);
        mark('#size', board);
        $('#screen-title').classList.toggle('xl', xl);
        $('#mode [data-value="two"]').textContent = xl ? '4人で対戦' : '2人で対戦';
        document.querySelectorAll('.xl-only').forEach(el => { el.hidden = !xl; });
        const note = $('#rule-note');
        note.hidden = !xl;
        document.querySelectorAll('.cpu-only').forEach(el => el.classList.toggle('off', mode !== 'cpu'));
    }

    // 盤全体の小さな絵。黒が1行目に5つ並んだ場面
    renderTitleArt() {
        const board = Array(36).fill(0);
        TITLE_BLACK.forEach(sq => { board[sq] = BLACK; });
        TITLE_WHITE.forEach(sq => { board[sq] = WHITE; });
        $('#title-art').innerHTML = boardSvg({ board, plain: true, winLines: fiveLines(board), label: '黒が5つ並んだ盤' });
    }

    renderHelp() {
        $('#help-body').innerHTML = `
            <h3>目的</h3>
            <p>6×6 の盤に、黒と白の石を交互に置きます。縦・横・斜めのどれかに、自分の石を<b>5つ</b>並べた方が勝ちです。盤は、3×3 の<b>4枚の小盤</b>に分かれていて、小盤は回せます。黒が先手です。</p>
            ${pic('goal')}
            <h3>1手は2段</h3>
            <p>自分の番には、続けて2つのことをします。</p>
            <p><b>(1) 石を置く</b>：空いているマスを押すと、そこに置く石が出ます。別のマスを押すと置き直せます。</p>
            <p><b>(2) 小盤を回す</b>：盤の四方に出る8つのボタンから、回す小盤と向き（時計回りか反時計回り）を選びます。選ぶと、置いて回した1手が決まります。<b>回さずに終えることはできません</b>。</p>
            ${pic('turn')}
            <h3>回すと並びが変わる</h3>
            <p>回すと、その小盤の中の石は、ぜんぶ一緒に90度動きます。自分の並びを作るだけでなく、相手の並びを崩すためにも回します。</p>
            ${pic('rotate')}
            <h3>5つ並ぶ</h3>
            <p>勝ちの判定は、<b>回したあとの盤</b>で行います。置いただけで5つ並んでも、回して崩れたら勝ちではありません。逆に、自分が回した結果、<b>相手の5つ並びができたら、相手の勝ち</b>です。6つ並んでもかまいません。</p>
            ${pic('win')}
            <h3>引き分け</h3>
            <p>回した結果、<b>両方に5つ並びができたら引き分け</b>です。盤が埋まって（36個）、誰も並んでいないときも引き分けです。</p>
            ${pic('both')}
            <p><b>4人の盤（9×9）</b>：「くわしい設定」（オンラインはロビー）で<b>4人（9×9）</b>を選ぶと、小盤<b>9枚</b>の盤を、黒・白・赤・青の順に打ちます。足りない席は CPU です。</p>
            <p>(1) 空いているマスに石を置き、(2) 盤の下で<b>回す小盤</b>（真ん中も選べます）と<b>向き</b>を選びます。回したあとに5つ並んだ人が勝ちで、同時に何人も並んだら、その全員が勝ちです。81個で盤が埋まって誰も並ばなければ引き分けです。持ち時間は使えません。</p>
            <h3>操作</h3>
            <p>最後に置いた石には金の点、最後に回した小盤には金の枠が付きます。上の帯の矢印で1手戻せます（待った。CPU 戦では、あなたの手とそのあとの CPU の手を戻します）。電球は、おすすめの手を教えます。</p>
            <p>終局のあとは、対局者の欄の両側の ‹ ›で、手順を1手ずつ見返せます（オンラインで途中からつないだときは、つないだ所から）。</p>
            <h3>CPU の強さ</h3>
            <p>やさしい・ふつう・つよい の3つ。やさしいはほとんど思いつきで置きます。ふつうは、置いて回したあとの盤が一番よくなる手を選びますが、ときどき見落とします。つよいは、数手先まで読みます。</p>`;
    }

    // ---- ゲーム画面 ----

    render() {
        if (!this.controller) return;
        const view = this.controller.getView();
        this.view = view;
        this.review.record(view);
        // 手の動きの最中は、描くのを動きの終わりまで待つ（終わったら描き直す）
        if (this.busy) return;
        const prev = this.played;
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
        this.renderXlTurn(view);
        $('#undo').disabled = !view.canUndo;
        $('#hint').disabled = false;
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
        const first = view.firstSeat ?? 0;
        $('#players').innerHTML = view.players.map((_, seat) => {
            const active = !view.over && view.current === seat;
            const thinking = active && view.players[seat].isCPU;
            const won = view.over && this.winnersOf(view).includes(seat);
            // オンラインでは、自分の欄がどれか分かるようにする（観戦は you が null）
            const mine = Boolean(this.controller?.isOnline) && view.you === seat;
            const color = colorOf(seat, first, view.players.length);
            const order = view.xl ? `（${color}番手）` : color === BLACK ? '（先手）' : '（後手）';
            return `<div class="player ${active ? 'active' : ''} ${thinking ? 'thinking' : ''} ${won ? 'won' : ''}" data-seat="${seat}">
                ${stoneSvg(color)}<span class="who"><span class="name">${mine ? 'あなた・' : ''}${escapeHtml(this.nameOf(seat))}</span><span class="goal">${COLOR_NAME[color]}${order}</span></span></div>`;
        }).join('');
    }

    renderStatus(view) {
        view = this.review.apply(view);   // 見返しの間は、過去の局面
        let text = '';
        if (!view.over) {
            const mine = view.myTurn;
            const who = this.hotseat(view) ? `${this.nameOf(view.current)}：` : '';
            // 相手の回し方は、動きを見逃しても分かるように添える
            const last = view.lastMove;
            const turned = last ? `（${view.xl ? '直前' : '相手'}は${quadNames(sizeOf(view.board))[last.quad]}を${DIR_NAMES[last.dir]}）` : '';
            if (mine) text = this.pending === null ? `${who}① 置くマスを選んでください${turned}` : `${who}② 回す小盤と向きを選んでください`;
            else text = view.players[view.current].isCPU ? 'CPU が考えています' : `${this.nameOf(view.current)}の番です`;
        }
        $('#status').textContent = text;
    }

    renderBoard(view) {
        view = this.review.apply(view);   // 見返しの間は、過去の局面
        const mine = this.myTurn();
        const showStone = this.awaiting || mine;
        const open = new Set(mine ? view.moves : []);
        const board = this.busyBoard ?? view.board;
        const hint = this.hintCmd && mine ? this.hintCmd : null;
        const pendingColor = colorOf(view.current, view.firstSeat ?? 0, view.players.length);
        const lastMove = view.lastMove;
        const size = sizeOf(board);
        $('#board').innerHTML = boardSvg({
            board,
            open,
            pending: showStone && this.pending !== null ? { sq: this.pending, color: pendingColor } : null,
            arrows: mine && this.pending !== null,
            hintTurn: hint && hint.sq === this.pending ? hint : null,
            hint: hint ? hint.sq : -1,
            lastCell: lastMove ? movedTo(lastMove.sq, lastMove.quad, lastMove.dir, size) : -1,
            lastQuad: lastMove ? lastMove.quad : -1,
            winLines: view.winLines,
            className: open.size ? 'mine' : '',
            label: '盤'
        });
        $('#board').dataset.turn = String(pendingColor);
        if (size > 6 && mine && this.pickedQuad !== null) $(`#board .quad[data-quad="${this.pickedQuad}"]`)?.classList.add('preview');
    }

    // 4人の盤の、回す小盤（3×3）と向きのボタン。置くマスを決めるまでは、場所だけ取って見せない（盤の大きさが変わらないように）
    renderXlTurn(view) {
        const panel = $('#xl-turn');
        panel.hidden = !view.xl || view.over;
        if (panel.hidden) return;
        const mine = this.myTurn();
        const ready = mine && this.pending !== null;
        panel.classList.toggle('waiting', !ready);
        const hint = this.hintCmd && ready && this.hintCmd.sq === this.pending ? this.hintCmd : null;
        const quad = ready ? this.pickedQuad ?? null : null;
        const names = quadNames(9);
        panel.querySelectorAll('[data-pick]').forEach(button => {
            const q = Number(button.dataset.pick);
            button.setAttribute('aria-pressed', String(q === quad));
            button.setAttribute('aria-label', `${names[q]}の小盤を選ぶ`);
            button.classList.toggle('recommended', hint?.quad === q);
            button.disabled = !ready;
        });
        panel.querySelectorAll('.turn-btn').forEach(button => {
            const { dir } = button.dataset;
            button.dataset.quad = String(quad ?? '');
            button.disabled = quad === null;
            button.classList.toggle('recommended', hint?.quad === quad && hint?.dir === dir);
            button.setAttribute('aria-label', quad === null ? `先に小盤を選ぶ（${DIR_NAMES[dir]}）` : turnLabel(quad, dir, 9));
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
        const move = [...fresh].reverse().find(e => e.type === 'move');
        // 音：自分の手は「置く」、CPU の手のあとは自分の番（2人で遊ぶときは、どちらの手も自分の手）。終わったら勝ち負け
        const twoPlayers = this.hotseat(view);
        const ending = view.over && !prev.over;
        if (move) {
            const mine = twoPlayers || move.seat === view.you;
            const name = mine ? 'place' : (view.myTurn ? 'turn' : 'notify');
            music.play(ending ? 'place' : name);
        }
        if (ending) {
            const result = view.draw ? 'draw' : twoPlayers || this.winnersOf(view).includes(view.you) ? 'win' : 'lose';
            const controller = this.controller; // ホームに戻る・次を始める・待ったのあとは、結果の音を鳴らさない
            setTimeout(() => { if (this.controller === controller && this.view?.over) music.play(result === 'draw' ? 'notify' : result); }, 600 + (reduceMotion() ? 0 : TURN_MS));
            this.recordLocalResult(view);
        }
        if (move) {
            // 自分が送った手は、石をもう見せているので、現れる動きを省く
            const skip = this.awaiting && move.sq === this.sentSq;
            this.pending = null;
            this.awaiting = false;
            this.hintCmd = null;
            if (!reduceMotion()) this.animateMove(move, view, skip);
        }
    }

    // 石が現れる → 小盤が回る。終わったら、今の盤を描き直す
    animateMove(move, view, skip) {
        this.clearBusy();
        this.busy = true;
        // 動きが終わるまで、待ったとヒントは押せない
        $('#undo').disabled = true;
        $('#hint').disabled = true;
        // 回す前の盤（石を置いただけの盤）：今の盤の、回した小盤を逆に回して戻す
        const before = rotated(view.board, move.quad, inverseDir(move.dir));
        this.pickedQuad = null;
        $('#xl-turn').classList.add('waiting');
        this.busyBoard = before;
        const skipPop = skip;
        const popMs = skipPop ? 0 : POP_MS;
        Motion.hold(popMs + TURN_MS + 100);
        const draw = () => {
            $('#board').innerHTML = boardSvg({ board: before, pop: skipPop ? -1 : move.sq, lastCell: move.sq, label: '盤' });
        };
        draw();
        this.renderPlayers(view);
        this.renderStatus({ ...view, over: view.over, myTurn: false });
        const turn = () => {
            const group = $('#board').querySelector(`.quad[data-quad="${move.quad}"]`);
            const sign = move.dir === 'cw' ? 1 : -1;
            if (group?.animate) {
                group.classList.add('turning');
                group.parentNode.appendChild(group);   // 回る小盤を、ほかの小盤の上に出す
                group.animate([
                    { transform: 'rotate(0deg) scale(1)' },
                    { transform: `rotate(${sign * 45}deg) scale(1.03)`, offset: 0.5 },
                    { transform: `rotate(${sign * 90}deg) scale(1)` }
                ], { duration: TURN_MS * Motion.speedScale(), easing: 'cubic-bezier(.45,.05,.25,1)', fill: 'forwards' });
            }
        };
        this.busyTimers.push(setTimeout(turn, popMs));
        this.busyTimers.push(setTimeout(() => {
            this.busyTimers = [];
            this.busy = false;
            this.busyBoard = null;
            this.render();
        }, popMs + TURN_MS * Motion.speedScale() + 60));
    }

    // ---- ダイアログ ----

    showResult() {
        const v = this.view;
        if (!v || !v.over) return;
        this.resultShown = true;
        const twoPlayers = this.hotseat(v);
        if (v.xl && !v.draw) {
            const winners = this.winnersOf(v);
            const colors = winners.map(seat => colorOf(seat, v.firstSeat ?? 0, 4));
            const names = winners.map(seat => this.nameOf(seat)).join('・');
            $('#result-title').textContent = !twoPlayers && winners.includes(v.you)
                ? (winners.length > 1 ? 'あなたも勝ち' : 'あなたの勝ち') : `${names}の勝ち`;
            const why = winners.length > 1 ? '同時に5つ並びができた' : v.byRotation ? 'ほかの人の回した小盤で、5つ並びができた' : '5個の石が一列に並んだ';
            $('#result-text').innerHTML = `<span class="score">${colors.map(c => stoneSvg(c)).join('')}${why}</span>`;
        } else if (v.draw) {
            $('#result-title').textContent = '引き分け';
            const both = v.winLines.some(l => l.color === BLACK) && v.winLines.some(l => l.color === WHITE);
            $('#result-text').innerHTML = `<span class="score">${stoneSvg(BLACK)}${stoneSvg(WHITE)}${both ? '両方に5つ並びができた' : '盤が埋まった'}</span>`;
        } else {
            const winnerColor = colorOf(v.winner, v.firstSeat ?? 0);
            const title = twoPlayers ? `${this.nameOf(v.winner)}（${COLOR_NAME[winnerColor]}）の勝ち`
                : v.winner === v.you ? 'あなたの勝ち' : this.controller?.isOnline ? `${this.nameOf(v.winner)}の勝ち` : 'CPU の勝ち';
            $('#result-title').textContent = title;
            const line = v.winLines.find(l => l.color === winnerColor);
            let why = `${line ? line.cells.length : 5}個の石が一列に並んだ`;
            if (v.byRotation) {
                const mover = v.lastMove.seat;
                why = !twoPlayers && mover === v.you ? '自分の回した小盤で、相手の5つ並びができた' : `${escapeHtml(this.nameOf(mover))}の回した小盤で、5つ並びができた`;
            }
            $('#result-text').innerHTML = `<span class="score">${stoneSvg(winnerColor)}${why}</span>`;
        }
        $('#result').showModal();
    }

    // ---- ヒント ----

    // おすすめの手に印を付ける（画面だけ。記録には入れず、自分が打ったら消す）。置くマスに★を付け、そのマスを置き予定にして、回すボタンを光らせる
    showHint() {
        if (!this.myTurn()) return this.toast('いまはあなたの番ではありません');
        this.controller?.requestHint?.((command) => this.applyHint(command));
    }

    // 裏で読んだおすすめの手を出す
    applyHint(command) {
        if (!command) return this.toast('いまはあなたの番ではありません');
        this.hintCmd = command;
        this.pending = command.sq;
        music.play('select');
        this.render();
        this.pickedQuad = this.view.xl ? command.quad : null;
        this.render();
        this.toast(`おすすめ：${quadNames(sizeOf(this.view.board))[command.quad]}の小盤を${DIR_NAMES[command.dir]}に回す（光るボタン）`);
    }

    toast(message) {
        const el = $('#toast');
        el.textContent = message;
        // 盤（とヒントの印）を隠さないように、盤のすぐ上に出す。盤が見えていない画面では、CSS の場所のまま
        const board = $('#board').getBoundingClientRect();
        el.style.top = board.height ? `${Math.max(8, board.top - el.offsetHeight - 8)}px` : '';
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
    }
}


// 持ち時間の選択・対局の時計・時間切れの表示・遊び方は clock-ui.js
export default withClockUI(UI, { game: 'pentago', notify: () => music.play('notify') });
