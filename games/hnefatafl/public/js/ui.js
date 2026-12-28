/**
 * 画面（タイトル・ゲーム・終わり・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 * - 盤は市松模様のマス（board-svg.js）。動かせる駒を押すと選び、動き先の候補（点・赤い枠＝取れる）を押すと動かす。ヒントは金の枠と★
 * - 四隅は角、中央は玉座。王が角に着いたら、その角を金の枠で光らせて知らせる
 */

import { ATK, MAX_PLY, sideOfSeat, normalizeSize, blockedReason } from './rules.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { normalizeLevel } from './cpu-player.js';
import { symbolsSvg, pieceSvg, sidePieceSvg, SIDE_NAME } from './art.js';
import { boardSvg } from './board-svg.js';
import { pic } from './help-pictures.js';
import Game from './game.js';
import { createGameView } from './game-view.js';
import { createReview, replayViews, paintReviewButtons, reviewStepOf, reviewLabel } from './review-kit.js';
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

const SETTINGS_KEY = 'hnefatafl.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const RESULT_DELAY_MS = 1300;
const LIMIT_WARN_PLY = 20; // 引き分けの手数まで、残りがこれ以下なら知らせる

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const reduceMotion = () => !Motion.enabled(); // 動きを減らす設定のとき

function loadSettings(key = SETTINGS_KEY) {
    const defaults = { mode: 'cpu', level: 'normal', color: 1, size: 11, king: 'armed' };
    try {
        const saved = loadJson(key, {});
        return {
            mode: ['cpu', 'two'].includes(saved.mode) ? saved.mode : defaults.mode,
            level: normalizeLevel(saved.level ?? defaults.level),
            color: [1, 2].includes(saved.color) ? saved.color : defaults.color,
            size: normalizeSize(saved.size ?? defaults.size),
            king: saved.king === 'unarmed' ? 'unarmed' : defaults.king
        };
    } catch {
        return defaults;
    }
}

function saveSettings(settings) {
    saveJson(SETTINGS_KEY, settings);
}

// タイトルの絵：王が守り手に守られて角へ向かい、攻め手が囲もうとしている盤（11×11。[行, 列]）
const TITLE_ATTACKERS = [[0, 4], [0, 5], [0, 7], [1, 5], [2, 1], [2, 8], [3, 0], [3, 10], [4, 10], [5, 0], [5, 9], [6, 0], [7, 3], [8, 10], [9, 5], [10, 3], [10, 5], [10, 6], [10, 7], [8, 1], [1, 9], [6, 10]];
const TITLE_DEFENDERS = [[3, 5], [4, 3], [5, 4], [5, 6], [6, 5], [6, 7], [2, 3], [4, 6]];
const TITLE_KING = [2, 5];

class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.hintCmd = null;
        this.view = null;
        this.lastSeq = 0;
        this.anim = -1;          // 動かしたばかりの駒
        this.selected = -1;      // 選んでいる駒
        this.resultTimer = null;
        this.resultShown = false;
        // 終局のあとの見返し（盤と欄を描くのに使う、手で変わる項目）
        this.review = createReview({ fields: ['board', 'current', 'phase', 'ply', 'lastMove', 'winner', 'counts', 'winReason', 'winSq'] });
        $('#symbols').innerHTML = symbolsSvg();
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）。2人で、足りない席は CPU
        this.online = new NetplayLobby({
            title: 'ネフタフル',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 700,
            minPlayers: 2,
            maxPlayers: 2,
            settings: [clockSetting(FISCHER_PRESETS), { key: 'size', label: '盤の大きさ', options: [{ value: '11', label: '11×11' }, { value: '9', label: '9×9' }, { value: '7', label: '7×7' }] }, { key: 'king', label: '王の武器', options: [{ value: 'armed', label: '王も取る' }, { value: 'unarmed', label: '王は取らない' }] }, cpuLevelSetting()],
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
        this.selected = -1;
        this.resultTimer?.();
        this.resultTimer = null;
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        this.view = null;
        this.anim = -1;
        this.resultShown = false;
        this.review.reset();
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.lastSeq = this.controller.getView().events.at(-1)?.seq ?? 0;
        this.render();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const { mode, level, color, size, king } = this.settings;
        const players = mode === 'two'
            ? [{ name: 'プレイヤー1', isCPU: false }, { name: 'プレイヤー2', isCPU: false }]
            : [{ name: currentUser() || 'あなた', isCPU: false }, { name: 'CPU', isCPU: true, cpuLevel: level }];
        if (mode === 'cpu' && color === 2) players.reverse();
        this.startGame({ players, options: { startedAt: Date.now(), size, ...(king === 'unarmed' ? { unarmed: true } : {}) } });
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
        this.hintCmd = null;
        this.selected = -1;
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
        pick('#size', 'size', Number);
        pick('#king', 'king');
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
        $('#log-open').addEventListener('click', () => {
            this.renderLog();
            $('#log-dialog').showModal();
        });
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
        return !!v && !v.over && v.myTurn;
    }

    // 今の手番の陣営
    turnSide(view = this.view) {
        return sideOfSeat(view.current, view.attackerSeat ?? 0);
    }

    // 手番の陣営の駒か（攻め手は 1、守り手は 2 と王 3）
    isTurnPiece(piece, view = this.view) {
        return this.turnSide(view) === ATK ? piece === 1 : piece === 2 || piece === 3;
    }

    // 駒 sq の動き先（Map：マス → 取れる駒の数）
    targetsOf(sq) {
        return new Map(this.view.moves.filter(m => m.from === sq).map(m => [m.to, m.capture]));
    }

    onCell(sq) {
        if (!this.myTurn()) return;
        const view = this.view;
        if (this.selected >= 0) {
            const targets = this.targetsOf(this.selected);
            if (targets.has(sq)) {
                const from = this.selected;
                this.selected = -1;
                this.hintCmd = null;
                this.controller?.send({ type: 'move', from, to: sq });
                return;
            }
        }
        if (this.isTurnPiece(view.board[sq])) {
            if (this.selected === sq) this.selected = -1;
            else if (this.targetsOf(sq).size) {
                this.selected = sq;
                music.play('select');
            } else {
                music.play('error');
                this.toast('その駒は、いまは動かせません');
                return;
            }
            this.renderBoard(view);
            return;
        }
        // 動かせないときは理由を出し、選んだ駒はそのままにする
        const piece = view.board[sq];
        if (!piece && this.selected < 0) return;
        music.play('error');
        this.toast(piece ? '相手の駒です' : blockedReason(view.board, view.size, this.selected, sq));
    }

    undo() {
        this.selected = -1;
        if (!this.controller?.undo()) return;
        music.play('cancel');
        this.resultTimer?.();
        this.resultTimer = null;
        $('#result').close();
    }

    // ---- タイトル・遊び方 ----

    renderSetup() {
        const { mode, level, color, size, king } = this.settings;
        const mark = (selector, value) => document.querySelectorAll(`${selector} button`).forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === String(value))));
        mark('#mode', mode);
        mark('#cpu-level', level);
        mark('#color', color);
        mark('#size', size);
        mark('#king', king);
        document.querySelectorAll('.cpu-only').forEach(el => el.classList.toggle('off', mode !== 'cpu'));
    }

    // 盤全体の小さな絵。王が角へ向かい、攻め手が囲もうとしている場面
    renderTitleArt() {
        const n = 11;
        const board = Array(n * n).fill(0);
        TITLE_ATTACKERS.forEach(([r, c]) => { board[r * n + c] = 1; });
        TITLE_DEFENDERS.forEach(([r, c]) => { board[r * n + c] = 2; });
        board[TITLE_KING[0] * n + TITLE_KING[1]] = 3;
        $('#title-art').innerHTML = boardSvg({ n, board, label: '王が角を目指す盤' });
    }

    renderHelp() {
        $('#help-body').innerHTML = `
            <h3>目的</h3>
            <p>真ん中の<b>王</b>と12人の<b>守り手</b>（象牙色の駒。盤が9×9なら8人）が、周りを囲む24人の<b>攻め手</b>（赤い駒。9×9なら16人）と戦う、北欧の盤ゲームです。守り手は<b>王を盤の4つの角のどれかに着けれ</b>ば勝ち。攻め手は<b>王を囲んで取れ</b>ば勝ちです。攻め手が先手です。小さい7×7（ブランドゥブ）は、守り手4人と攻め手8人です。</p>
            ${pic('start')}
            <h3>駒の動き</h3>
            <p>どの駒も、<b>縦か横に、空いているマスをいくらでも</b>進めます（車のように。ほかの駒は飛び越せません）。<b>角</b>（四隅の金の星）と<b>玉座</b>（真ん中の十字）に止まれるのは、王だけです。玉座が空いているときは、王以外の駒もそこを通り抜けられます。</p>
            ${pic('move')}
            <h3>取り方</h3>
            <p>相手の駒を、自分の2つの駒で<b>縦か横から挟む</b>と取れます（挟んだ駒を動かした手で取ります）。<b>自分から挟まれる場所に入っても取られません</b>。王は守り手の味方として、挟む役もできます（ただし、王自身は2つの駒では取られません。7×7 の玉座の外は別です）。</p>
            ${pic('capture')}
            <p><b>空の玉座</b>と<b>角</b>は、どちらの陣営にとっても敵のマスです。駒をそれと自分の駒で挟めば、取れます。</p>
            ${pic('hostile')}
            <h3>王を取る</h3>
            <p>王は、<b>上下左右の4か所すべて</b>が、攻め手の駒・空の玉座・角・盤の外（端）のどれかになったときに取られます（攻め手がその最後の1か所を埋めた手で決まります）。盤の端は壁として数えるので、端の王は3か所で、角のすぐ隣の王は残りの2か所で取れます。王自身が囲まれた場所に入っても取られません。<b>7×7では</b>、玉座の外の王は、ほかの駒と同じく2つで挟むと取れます（玉座の王は4か所すべて）。</p>
            ${pic('king')}
            <p>盾の壁や端の砦の決まりはありません。</p>
            <p><b>丸腰の王</b>（くわしい設定・部屋の設定の「王は取らない」）では、王は取りに加わりません。王が動いても相手の駒は取れず、守り手が挟むときの相手側にもなれません。王の取られ方と勝ち方は同じです。攻め手に有利になるので、7×7 や、慣れていない人が攻め手を持つときに使います。</p>
            ${pic('unarmed')}
            <h3>終わり</h3>
            <p>王が角に着けば守り手の勝ち、王を取れば攻め手の勝ちです。動かせる駒が1つもない側は負けです。同じ局面が3回出るか、300手に達したときは引き分けです。王が角へ向かう道が1本空いたら、攻め手はすぐにふさぎます。2本同時に空くと（二股）ふさぎきれません。</p>
            ${pic('win')}
            <h3>盤の大きさ</h3>
            <p>タイトルで、11×11（攻め手24・守り手12＋王。標準）、9×9（攻め手16・守り手8＋王。短め）、7×7（ブランドゥブ。攻め手8・守り手4＋王。すぐ終わる。守り手がかなり有利）を選べます。</p>
            ${pic('size')}
            <h3>操作</h3>
            <p>動かせる駒を押すと選ばれ、動かせるマスに点（取れるマスは赤い枠）が出ます。そのマスを押すと動かします。もう一度同じ駒を押すと選びなおせます。直前の手は動かす前と後のマスが色づき、取られた駒のマスには×が出ます。上の帯の矢印で1手戻せます（待った。CPU 戦では、あなたの手とそのあとの CPU の手を戻します）。電球は、おすすめの手を教えます。盤の上の「記録」で、指した手を新しい順に見られます。CPU 戦では、攻め手と守り手のどちらを持つかを選べます。</p>
            <p>終局のあとは、対局者の欄の両側の ‹ ›で、手順を1手ずつ見返せます（オンラインで途中からつないだときは、つないだ所から）。</p>
            <h3>CPU の強さ</h3>
            <p>やさしい・ふつう・つよい の3つ。やさしいはほとんど思いつきで動かします。ふつうは、少し先を見て駒を取り合いますが、ときどき見落とします。つよいは、王の道・包囲・角の守りを見ながら、数手先まで読みます。</p>`;
    }

    // ---- ゲーム画面 ----

    render() {
        if (!this.controller) return;
        const view = this.controller.getView();
        const prev = this.view;
        this.view = view;
        // 選んだ駒が動かせなくなった（手番が替わった・待ったなど）ら、選びなおす
        if (this.selected >= 0 && (!this.myTurn() || !this.targetsOf(this.selected).size)) this.selected = -1;
        this.review.record(view);
        this.playEvents(view, prev);
        this.renderPlayers(view);
        $('#rule-note').textContent = view.unarmed ? '丸腰の王' : '';
        this.renderStatus(view);
        this.renderBoard(view);
        if ($('#log-dialog').open) this.renderLog();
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
        this.render();
    }

    // 席の呼び名（CPU 戦は「あなた」「CPU」、2人で遊ぶときは「プレイヤー1」「プレイヤー2」）
    nameOf(seat) {
        return this.view.players[seat].name;
    }

    renderPlayers(view) {
        view = this.review.apply(view);   // 見返しの間は、過去の局面
        const attackerSeat = view.attackerSeat ?? 0;
        // 席の順に並べる
        $('#players').innerHTML = [0, 1].map(seat => {
            const active = !view.over && view.current === seat;
            const thinking = active && view.players[seat].isCPU;
            const won = view.over && view.winner === seat;
            // オンラインでは、自分の欄がどれか分かるようにする（観戦は you が null）
            const mine = Boolean(this.controller?.isOnline) && view.you === seat;
            const side = sideOfSeat(seat, attackerSeat);
            const left = side === ATK ? `残り${view.counts.attackers}` : `残り${view.counts.defenders}＋王`;
            return `<div class="player ${active ? 'active' : ''} ${thinking ? 'thinking' : ''} ${won ? 'won' : ''}" data-seat="${seat}">
                ${sidePieceSvg(side)}<span class="who"><span class="name">${mine ? 'あなた・' : ''}${escapeHtml(this.nameOf(seat))}</span><span class="goal">${SIDE_NAME[side]}・${left}</span></span></div>`;
        }).join('');
    }

    renderStatus(view) {
        let text = '';
        if (!view.over) {
            const mine = view.myTurn;
            if (mine) text = this.hotseat(view) ? `${this.nameOf(view.current)}の番です` : 'あなたの番です';
            else text = view.players[view.current].isCPU ? 'CPU が考えています' : `${this.nameOf(view.current)}の番です`;
            if (mine && this.selected >= 0) text += '（動かす先を選びます）';
            // 引き分けが近いときは、下の行で知らせる（repeat のないビューでは出さない）
            if (view.repeat >= 2) text += '\n同じ局面が2回目（もう1回で引き分け）';
            const left = MAX_PLY - view.ply;
            if (left <= LIMIT_WARN_PLY) text += `\nあと${left}手で引き分け`;
        }
        $('#status').textContent = text;
    }

    renderBoard(view) {
        view = this.review.apply(view);   // 見返しの間は、過去の局面
        const mine = this.myTurn();
        const movable = mine ? new Set(view.moves.map(m => m.from)) : null;
        const targets = mine && this.selected >= 0 ? this.targetsOf(this.selected) : null;
        const hint = this.hintCmd?.type === 'move' && mine ? { from: this.hintCmd.from, to: this.hintCmd.to } : null;
        $('#board').innerHTML = boardSvg({
            n: view.size,
            board: view.board,
            selected: this.selected,
            targets,
            movable,
            last: view.lastMove ? { from: view.lastMove.from, to: view.lastMove.to, captured: view.lastMove.captured } : null,
            hint,
            win: view.over ? (view.winSq ?? -1) : -1,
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
        const move = [...fresh].reverse().find(e => e.type === 'move');
        // 音：自分の手は「動かす・取る」、CPU の手のあとは自分の番（2人で遊ぶときは、どちらの手も自分の手）。終わったら勝ち負け
        const twoPlayers = this.hotseat(view);
        const ending = view.over && !prev.over;
        if (move) {
            const mine = twoPlayers || move.seat === view.you;
            const name = move.captured?.length ? 'capture' : mine ? 'place' : (this.myTurn() ? 'turn' : 'notify');
            music.play(ending ? 'place' : name);
        }
        if (ending) {
            const result = twoPlayers || view.winner === view.you ? 'win' : view.winner === null ? 'place' : 'lose';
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
        const side = v.winner === null ? null : sideOfSeat(v.winner, v.attackerSeat ?? 0);
        let title;
        if (v.winner === null) title = '引き分け';
        else if (twoPlayers) title = `${this.nameOf(v.winner)}（${SIDE_NAME[side]}）の勝ち`;
        else if (v.winner === v.you) title = 'あなたの勝ち';
        else title = this.controller?.isOnline ? `${this.nameOf(v.winner)}の勝ち` : 'CPU の勝ち';
        const why = {
            corner: '王が角に着いた',
            capture: '王を囲んで取った',
            stuck: '相手に動かせる駒がなくなった',
            repeat: '同じ局面が3回出た',
            limit: '300手に達した'
        }[v.winReason] ?? '';
        $('#result-title').textContent = title;
        $('#result-text').innerHTML = `<span class="score">${side ? sidePieceSvg(side) : ''}${why}</span>`;
        $('#result').showModal();
    }

    // ---- 記録 ----

    // 指した手の記録（新しい順）
    renderLog() {
        const logs = this.view?.logs ?? [];
        $('#log').innerHTML = logs.length ? [...logs].reverse().map(line => `<li>${escapeHtml(line)}</li>`).join('') : '<li>まだ指していません</li>';
    }

    // ---- ヒント ----

    // おすすめの手に印を付ける（画面だけ。記録には入れず、自分が打ったら消す）
    showHint() {
        if (!this.myTurn()) return this.toast('いまはあなたの番ではありません');
        this.controller?.requestHint?.((command) => this.applyHint(command));
    }

    // 裏で読んだおすすめの手を出す
    applyHint(command) {
        if (!command) return this.toast('いまはあなたの番ではありません');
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
export default withClockUI(UI, { game: 'hnefatafl', notify: () => music.play('notify') });
