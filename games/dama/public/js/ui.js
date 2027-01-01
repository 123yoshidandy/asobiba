/**
 * 画面（タイトル・ゲーム・終わり・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 * - 盤は 8×8 のマスの盤（board-svg.js）。動かせる駒（金の点線の輪）を押すと選び、進める先のマス（赤い点は飛び越える先）を押して動かす
 *   連続ジャンプは、着地のマスを1つずつ押してたどる（途中の駒と取った駒を、その場で動かして見せる）。最後の着地まで押すと、1手として送る。ヒントは金の輪と★
 *   途中で今いる駒を押すか「待った」を押すと、選んだ駒を戻して選び直す（手番は戻さない）
 */

import { SIDE_NAME, sideOfSeat, sideOfPiece, startBoard, boardAtStep, boardAfter, legalMoves } from './rules.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { normalizeLevel } from './cpu-player.js';
import { symbolsSvg, pieceSvg } from './art.js';
import { boardSvg } from './board-svg.js';
import { pic } from './help-pictures.js';
import Game from './game.js';
import { createGameView } from './game-view.js';
import { createReview, replayViews, paintReviewButtons, reviewStepOf, reviewLabel } from './review-kit.js';
import { createTurningView } from './turning-feed.js';
import { framesOf } from './turning-points.js';
import { music } from './music.js';
import { bindDrawOffer, paintDrawOffer, drawStatus, announceDrawOffer } from './draw-offer-ui.js';
import { pdnText } from './notation.js';
import { showRecordCopy } from './record-copy.js';
import { drawNotice } from './game-view.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { getServerUrl, GAME } from './online-config.js';
import { recordResult, currentUser } from './netplay/user-stats.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { withClockUI, clockSetting } from './clock-ui.js';
import { FISCHER_PRESETS } from './clock-kit.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#cpu-level'));

const SETTINGS_KEY = 'dama.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const RESULT_DELAY_MS = 1300;

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const reduceMotion = () => !Motion.enabled(); // 動きを減らす設定のとき

function loadSettings(key = SETTINGS_KEY) {
    const defaults = { mode: 'cpu', level: 'normal', color: 1 };
    try {
        const saved = loadJson(key, {});
        return {
            mode: ['cpu', 'two'].includes(saved.mode) ? saved.mode : defaults.mode,
            level: normalizeLevel(saved.level ?? defaults.level),
            color: [1, 2].includes(saved.color) ? saved.color : defaults.color
        };
    } catch {
        return defaults;
    }
}

function saveSettings(settings) {
    saveJson(SETTINGS_KEY, settings);
}

// タイトルの絵：始めの並びから、数手進めた途中の盤（各手で、指せる手の何番目を選ぶか）
const TITLE_PICKS = [3, 5, 1, 2, 6, 0, 4, 2, 1, 3];

class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.hintCmd = null;
        this.view = null;
        this.lastSeq = 0;
        this.anim = -1;          // 動かしたばかりの駒
        this.path = [];          // 選んだ駒がここまでたどった点（先頭が選んだ駒）
        this.resultTimer = null;
        this.resultShown = false;
        // 終局のあとの見返し（盤と欄を描くのに使う、手で変わる項目）
        this.review = createReview({ fields: ['board', 'current', 'ply', 'lastMove', 'winner', 'captured', 'pieces'] });
        // 分かれ目（終局のあとの見返し）
        this.turning = createTurningView({
            review: this.review,
            root: () => $('#screen-game'),
            fill: () => this.reviewFill(),
            step: (delta) => this.stepReview(delta),
            render: () => this.render()
        });
        $('#symbols').innerHTML = symbolsSvg();
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）。2人で、足りない席は CPU
        this.online = new NetplayLobby({
            settings: [clockSetting(FISCHER_PRESETS), cpuLevelSetting()],
            title: 'ダーマ',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 700,
            minPlayers: 2,
            maxPlayers: 2,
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
        this.path = [];
        this.resultTimer?.();
        this.resultTimer = null;
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        this.view = null;
        this.anim = -1;
        this.resultShown = false;
        this.review.reset();
        this.turning.reset();
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.lastSeq = this.controller.getView().events.at(-1)?.seq ?? 0;
        this.render();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const { mode, level, color } = this.settings;
        const players = mode === 'two'
            ? [{ name: 'プレイヤー1', isCPU: false }, { name: 'プレイヤー2', isCPU: false }]
            : [{ name: currentUser() || 'あなた', isCPU: false }, { name: 'CPU', isCPU: true, cpuLevel: level }];
        if (mode === 'cpu' && color === 2) players.reverse();
        this.startGame({ players, options: { startedAt: Date.now() } });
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
        this.turning.reset();
        this.controller?.stop();
        this.controller = null;
        this.hintCmd = null;
        this.path = [];
        this.resultTimer?.();
        this.resultTimer = null;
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
        pick('#color', 'color', Number);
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
        bindDrawOffer(this);
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());
        $('#hint').addEventListener('click', () => this.showHint());
        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => dialog.close()));
            // 窓の中の余白では閉じない。外側（背景）を押したときだけ閉じる
            // 引き分けの提案は、外を押しても閉じない（答えるまで待つ）
            if (dialog.id !== 'draw-offer') dialog.addEventListener('click', event => {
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
        return !!v && !v.over && v.myTurn;
    }

    // 今の手番の陣営
    turnSide(view = this.view) {
        return sideOfSeat(view.current, view.firstSeat ?? 0);
    }

    // 選んだ駒の、いまの経路（path）から続く手
    candidates(path = this.path) {
        if (!path.length) return [];
        return this.view.moves.filter(m => path.every((sq, i) => m.path[i] === sq) && m.path.length > path.length);
    }

    // 経路のつぎの点（Map：点 → 飛び越える手か）。先頭の駒を選んだだけなら、その駒の最初の着地の点
    nextPoints(path = this.path) {
        const next = new Map();
        for (const m of this.candidates(path)) next.set(m.path[path.length], m.capture > 0);
        return next;
    }

    // 経路と同じ手（最後まで着地した手）。なければ null
    finishedMove() {
        return this.view.moves.find(m => m.path.length === this.path.length && m.path.every((sq, i) => sq === this.path[i])) ?? null;
    }

    onCell(sq) {
        if (!this.myTurn()) return;
        const view = this.view;
        if (this.path.length) {
            const next = this.nextPoints();
            if (next.has(sq)) {
                this.path = [...this.path, sq];
                const done = this.finishedMove();
                if (done) {
                    const path = [...done.path];
                    this.path = [];
                    this.hintCmd = null;
                    this.controller?.send({ type: 'move', path });
                    return;
                }
                music.play('capture');
                this.renderSelection(view);
                return;
            }
            // 選んだ駒をもう一度押す（途中なら、今いる駒か、始めのマス）と、選びなおし。次の着地と重なるマスは、上で着地として扱う
            if (sq === this.path.at(-1) || sq === this.path[0]) {
                this.path = [];
                this.renderSelection(view);
                return;
            }
            if (this.path.length > 1) {
                music.play('error');
                this.toast('連続ジャンプの途中です（今の駒を押すと選び直し）');
                return;
            }
        }
        if (sideOfPiece(view.board[sq]) === this.turnSide(view)) {
            if (view.moves.some(m => m.from === sq)) {
                this.path = [sq];
                music.play('select');
            } else {
                music.play('error');
                this.toast(view.moves.some(m => m.capture > 0) ? '取れるときは、いちばん多く取れる手を指します' : 'その駒は、いまは動けません');
                return;
            }
            this.renderSelection(view);
            return;
        }
        if (this.path.length) {
            music.play('error');
            this.toast('そこへは動けません');
            this.path = [];
            this.renderSelection(view);
        }
    }

    // 連続ジャンプの途中か（1つ以上飛んで、まだ手が決まっていない）
    midJump() {
        return this.myTurn() && this.path.length > 1;
    }

    // 連続ジャンプの途中なら、選んだ駒を戻すだけ。そうでなければ1手戻す
    undo() {
        if (this.midJump()) {
            this.path = [];
            music.play('cancel');
            this.renderSelection(this.view);
            return;
        }
        this.path = [];
        if (!this.controller?.undo()) return;
        music.play('cancel');
        this.resultTimer?.();
        this.resultTimer = null;
        $('#result').close();
    }

    // ---- タイトル・遊び方 ----

    renderSetup() {
        const { mode, level, color } = this.settings;
        const mark = (selector, value) => document.querySelectorAll(`${selector} button`).forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === String(value))));
        mark('#mode', mode);
        mark('#cpu-level', level);
        mark('#color', color);
        document.querySelectorAll('.cpu-only').forEach(el => el.classList.toggle('off', mode !== 'cpu'));
    }

    // 盤全体の小さな絵。始めの並びから、数手進めた形
    renderTitleArt() {
        let board = startBoard();
        TITLE_PICKS.forEach((pick, i) => {
            const moves = legalMoves(board, i % 2 ? 2 : 1);
            if (moves.length) board = boardAfter(board, moves[pick % moves.length]).board;
        });
        $('#title-art').innerHTML = boardSvg({ board, label: 'ダーマの盤' });
    }

    renderHelp() {
        $('#help-body').innerHTML = `
            <h3>目的</h3>
            <p>トルコに伝わる「ダーマ」（トルコ式ドラフツ）です。8×8 の盤で、相手の駒を<b>飛び越えて取り</b>、<b>相手の駒を全部取る</b>か、<b>動けなくする</b>と勝ちです。黒が先に動かします。</p>
            ${pic('start')}
            <h3>駒の動き</h3>
            <p>駒は、<b>前と左右の隣の空きマスへ1つ</b>動きます。<b>後ろには動けません</b>（黒の前は上、白の前は下）。斜めにも動けません。</p>
            ${pic('step')}
            <h3>取り</h3>
            <p>前か左右にある<b>隣の相手の駒を飛び越えて</b>、すぐ向こうの空きマスに止まります。飛び越えた駒は取ります。後ろへは飛べません。</p>
            ${pic('jump')}
            <h3>続けて取る</h3>
            <p>飛んだあと、同じ駒でさらに飛び越せるなら、<b>続けて飛びます</b>（前と左右の中で、向きを変えてもかまいません）。飛べる間は止まれません。取った駒は、<b>飛び越えた直後に盤から取り除きます</b>。空いたマスは、同じ手の中で通れます。</p>
            ${pic('multi')}
            <h3>取る義務</h3>
            <p>取れる手が1つでもあるときは、<b>必ず取る手を指します</b>。そのうえ、<b>いちばん多く取れる手</b>を指さなければなりません（駒も王も、1つは1個です）。同じ数で取れる手が何通りかあるときは、どれを選んでもかまいません。</p>
            ${pic('must')}
            <h3>王（スルタン）</h3>
            <p>駒が<b>相手側のいちばん奥の段</b>に着くと、その手が終わったときに<b>王（金の冠）</b>に成ります（取っている途中で着いたときは、その手の間は駒のまま動きます）。王は、<b>縦横に何マスでも</b>動け、後ろにも戻れます。取るときは、離れた相手の駒を、間が空いていれば飛び越えて、その向こうの<b>空きマスの好きな所</b>に止まれます。王はとても強いので、早く成ることを目指しましょう。</p>
            ${pic('king')}
            <p>王が続けて取るときは、取った駒のあとの空いたマスを通って、別の駒を取ることもできます。ただし、飛んだ直後に<b>真後ろへ折り返して</b>取ることはできません。横に曲がるか、同じ向きに飛びます。</p>
            ${pic('sweep')}
            <h3>終わり</h3>
            <p>相手の駒を全部取るか、相手の番に相手が動けなければ勝ちです。次の場合は<b>引き分け</b>です：同じ局面（駒の並びと手番）が3回現れたとき／取りも駒の前進（前へ進む手）もないまま、両者あわせて40手続いたとき。同じ局面が2回目になったときと、手数の上限が近いときは、案内で知らせます。</p>
            <p>上の帯の旗で<b>投了</b>できます。自分の番には、丸に二本線のボタンで<b>引き分けを提案</b>できます。相手が「受ける」と引き分け、「断る」と対局が続きます（答えるまで手は指せません）。断られたら、自分が10手指すまで次の提案はできません。CPU は、序盤でなく、形勢が互角か CPU が不利なら受けます。</p>
            ${pic('stuck')}
            <h3>操作</h3>
            <p>動かせる駒には金の点線の輪が付きます。駒を押すと選ばれ、進めるマスに印が出ます（赤い点は飛び越えて取る先）。そのマスを押すと動かします。<b>連続ジャンプは、着地のマスを1つずつ押してたどります</b>（取った駒はその場で消えます）。最後の着地のマスを押すと、1手が決まります。選んだ駒をもう一度押すと選びなおせます（連続ジャンプの途中なら、今いる駒を押します）。直前の手は金の線で示し、取られた駒のマスには×が出ます。上の帯の矢印で1手戻せます（待った。CPU 戦では、あなたの手とそのあとの CPU の手を戻します）。連続ジャンプの途中では、矢印は選んだ駒を元に戻すだけです。電球は、おすすめの手を教えます。CPU 戦では、黒と白のどちらを持つかを選べます。</p>
            <p>終局のあとは、対局者の欄の両側の ‹ ›で、手順を1手ずつ見返せます（オンラインで途中からつないだときは、つないだ所から）。また、見返している間は、形勢が大きく動いた手（分かれ目）を ◆ で示し、その局面ではよさそうな手を盤に出します（浅い読みなので目安です）。オンラインで途中からつないだときは、分かれ目を調べません。</p>
            <p>終局の窓の「棋譜をコピー」で、PDN の形の棋譜を写せます（黒は PDN の White と書きます）。</p>
            <h3>CPU の強さ</h3>
            <p>やさしい・ふつう・つよい の3つ。やさしいはほとんど思いつきで動かします。ふつうは、少し先を見て指します。つよいは、深く先を読んで、わなを仕掛けたり、見抜いたりします。ふつうは、ときどき見落とします。</p>`;
    }

    // ---- ゲーム画面 ----

    render() {
        if (!this.controller) return;
        const view = this.controller.getView();
        const prev = this.view;
        this.view = view;
        // 選んだ駒が動かせなくなった（手番が替わった・待ったなど）ら、選びなおす
        if (this.path.length && (!this.myTurn() || !this.candidates().length)) this.path = [];
        this.review.record(view);
        this.playEvents(view, prev);
        this.renderPlayers(view);
        this.renderStatus(view);
        this.renderBoard(view);
        this.renderUndo(view);
        // ヒントと「一手戻す」はローカル対戦だけ
        $('#undo').hidden = Boolean(this.controller.isOnline);
        paintDrawOffer(this, view);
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
        this.render();
    }

    // 「待った」が押せるか（連続ジャンプの途中は、選んだ駒を戻すのに使える）
    renderUndo(view) {
        $('#undo').disabled = !view.canUndo && !this.midJump();
    }

    // 駒の選択が変わったときの描き直し
    renderSelection(view) {
        this.renderBoard(view);
        this.renderStatus(view);
        this.renderUndo(view);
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
            const taken = `駒 ${view.pieces[seat]}個・取った ${view.captured[seat]}`;
            return `<div class="player ${active ? 'active' : ''} ${thinking ? 'thinking' : ''} ${won ? 'won' : ''}" data-seat="${seat}">
                ${pieceSvg(side)}<span class="who"><span class="name">${mine ? 'あなた・' : ''}${escapeHtml(this.nameOf(seat))}</span><span class="goal">${SIDE_NAME[side]}・${taken}</span></span></div>`;
        }).join('');
    }

    renderStatus(view) {
        let text = '';
        if (!view.over) {
            const mine = view.myTurn;
            if (mine) text = this.hotseat(view) ? `${this.nameOf(view.current)}の番です` : 'あなたの番です';
            else text = view.players[view.current].isCPU ? 'CPU が考えています' : `${this.nameOf(view.current)}の番です`;
            if (mine && view.moves.some(m => m.capture > 0)) text += `（${view.moves[0].capture}個取る手を指します）`;
            if (mine && this.path.length > 1) text = '続けて飛ぶマスを選びます';
            else if (mine && this.path.length) text += '（進むマスを選びます）';
            // 引き分けが近いときは、下の行で知らせる
            const notice = drawNotice(view);
            if (notice) text += `\n${notice}`;
            text = drawStatus(this, view) || text;
        }
        $('#status').textContent = text;
    }

    renderBoard(view) {
        view = this.review.apply(view);   // 見返しの間は、過去の局面
        const mine = this.myTurn();
        const movable = mine && !this.path.length ? new Set(view.moves.map(m => m.from)) : null;
        const targets = mine && this.path.length ? this.nextPoints() : null;
        // 分かれ目の手の前の局面では、よさそうな手を盤に示す
        const turn = this.view?.over ? this.turning.markAt(view.ply) : null;
        const hint = turn ? { path: [turn.from, turn.to] }
            : mine && this.hintCmd?.type === 'move' ? { path: this.hintCmd.path } : null;
        const lm = view.lastMove;
        const last = lm ? { path: lm.path, captured: lm.captured } : null;
        // 連続ジャンプの途中は、選んだ駒を着地の点まで動かし、飛び越えた駒を取った形で見せる
        const board = mine && this.path.length > 1 ? boardAtStep(view.board, this.path, this.path.length) : view.board;
        $('#board').innerHTML = boardSvg({
            board,
            selected: this.path.length ? this.path.at(-1) : -1,
            targets,
            movable,
            trail: this.path.length > 1 ? this.path : [],
            last: this.path.length > 1 ? null : last,
            hint,
            anim: this.anim,
            className: mine ? 'mine' : '',
            label: '盤'
        });
        this.anim = -1;
    }

    // ---- 出来事の演出 ----

    playEvents(view, prev) {
        // 待ったで記録が縮むと、出来事の番号も戻る。戻った分は、新しい出来事として数えない
        const top = view.events.at(-1)?.seq ?? 0;
        if (top < this.lastSeq) this.lastSeq = top;
        const fresh = view.events.filter(e => e.seq > this.lastSeq);
        this.lastSeq = top || this.lastSeq;
        if (!prev || !fresh.length) return;
        if (announceDrawOffer(this, view, fresh)) music.play('notify');
        const move = [...fresh].reverse().find(e => e.type === 'move');
        // 音：取りは「取る」、取らない動きは、自分の手なら「置く」、CPU の手のあとは自分の番（2人で遊ぶときは、どちらの手も自分の手）。終わったら勝ち負け
        const twoPlayers = this.hotseat(view);
        const ending = view.over && !prev.over;
        if (move) {
            const mine = twoPlayers || move.seat === view.you;
            const name = move.captured.length ? 'capture' : mine ? 'place' : (this.myTurn() ? 'turn' : 'notify');
            music.play(ending ? 'place' : name);
        }
        if (ending) {
            const result = view.draw ? 'notify' : twoPlayers || view.winner === view.you ? 'win' : 'lose';
            const controller = this.controller; // ホームに戻る・次を始める・待ったのあとは、結果の音を鳴らさない
            setTimeout(() => { if (this.controller === controller && this.view?.over) music.play(result); }, 350);
            this.recordLocalResult(view);
        }
        if (move && !reduceMotion()) {
            this.anim = move.to;
            // 駒が出るまで、CPU の手を待たせる
            Motion.hold(300);
        }
    }

    // ---- ダイアログ ----

    showResult() {
        const v = this.view;
        if (!v || !v.over) return;
        this.resultShown = true;
        const twoPlayers = this.hotseat(v);
        let title;
        let why;
        if (v.draw) {
            title = '引き分け';
            why = { repeat: '同じ局面が3回', agreement: '合意で引き分け' }[v.winReason] ?? '取りも駒の前進もないまま40手';
            $('#result-text').innerHTML = `<span class="score">${pieceSvg(1)}${pieceSvg(2)}${why}</span>`;
        } else {
            const side = sideOfSeat(v.winner, v.firstSeat ?? 0);
            if (twoPlayers) title = `${this.nameOf(v.winner)}（${SIDE_NAME[side]}）の勝ち`;
            else if (v.winner === v.you) title = 'あなたの勝ち';
            else title = this.controller?.isOnline ? `${this.nameOf(v.winner)}の勝ち` : 'CPU の勝ち';
            why = v.winReason === 'resign' ? `${escapeHtml(this.nameOf(1 - v.winner))}の投了`
                : v.pieces[1 - v.winner] === 0 ? '相手の駒を全部取った' : '相手が動けなくなった';
            $('#result-text').innerHTML = `<span class="score">${pieceSvg(side)}${why}</span>`;
        }
        $('#result-title').textContent = title;
        showRecordCopy($('#record-copy'), pdnText(v, { level: this.controller?.game?.players.find(p => p.isCPU)?.cpuLevel }));
        $('#result').showModal();
    }

    // ---- ヒント ----

    // おすすめの手に印を付ける（画面だけ。記録には入れず、自分が打ったら消す）
    showHint() {
        const command = this.myTurn() ? this.controller?.hint() : null;
        if (!command) return this.toast('いまはあなたの番ではありません');
        this.path = [];
        this.hintCmd = command;
        music.play('select');
        this.render();
        this.toast('おすすめの手に★を付けました');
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
export default withClockUI(UI, { game: 'dama', notify: () => music.play('notify') });
