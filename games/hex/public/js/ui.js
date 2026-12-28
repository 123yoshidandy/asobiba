/**
 * 画面（タイトル・ゲーム・終わり・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 * - 盤は六角形のマスの菱形（board-svg.js）。置けるマスを押すと石を置く（オンラインと持ち時間なしでは、薄い石を置いてから、もう一度押して決める）。ヒントは金の輪と★
 * - 縦長の画面では、盤を回した向き（rotated）で大きく描く。赤の辺（上下）は左右に、青の辺（左右）は上下に見える
 * - スワップのルールがあるとき、後手は1手目のあとに「スワップ」のボタンが押せる
 * - 目隠し（CPU 戦とオンライン）：相手の石は描かない。相手の石にぶつかったら知らせて、そのマスの石を見せる
 * - 2つの辺がつながったら、つないだ石の道を金で光らせて知らせる
 */

import { SIZE, SIZES, RED, BLUE, colorOf, geometryOf, normalizeSize, normalizeShape } from './rules.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import Game from './game.js';
import { createGameView } from './game-view.js';
import { createReview, replayViews, paintReviewButtons, reviewStepOf, reviewLabel } from './review-kit.js';
import { createTurningView } from './turning-feed.js';
import { normalizeLevel } from './cpu-player.js';
import { symbolsSvg, stoneSvg, COLOR_NAME } from './art.js';
import { boardSvg } from './board-svg.js';
import { pic } from './help-pictures.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { getServerUrl, GAME } from './online-config.js';
import { recordResult, currentUser } from './netplay/user-stats.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart } from './safe-storage.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';
import { withClockUI, clockSetting } from './clock-ui.js';
import { FISCHER_PRESETS } from './clock-kit.js';

mountLevelNote(globalThis.document?.querySelector?.('#cpu-level'));

const SETTINGS_KEY = 'hex.settings';
const RESULT_DELAY_MS = 1300;
// ひし形の盤の外形（回す前）の幅と高さ（board-svg.js の座標。辺の線の余白を含む）。縦長か横長かの判断に使う
const boardExtent = (size) => [Math.sqrt(3) * (size + (size - 1) / 2) + 1, 1.5 * (size - 1) + 2 + 1];

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const reduceMotion = () => !Motion.enabled(); // 動きを減らす設定のとき

function loadSettings() {
    const defaults = { mode: 'cpu', level: 'normal', color: 1, swap: 'off', blind: 'off', size: SIZE, shape: 'rhombus', rex: 'off' };
    try {
        const saved = loadJson(SETTINGS_KEY, {});
        return {
            mode: ['cpu', 'two'].includes(saved.mode) ? saved.mode : defaults.mode,
            level: normalizeLevel(saved.level ?? defaults.level),
            color: [1, 2].includes(saved.color) ? saved.color : defaults.color,
            swap: ['on', 'off'].includes(saved.swap) ? saved.swap : defaults.swap,
            blind: ['on', 'off'].includes(saved.blind) ? saved.blind : defaults.blind,
            size: normalizeSize(saved.size),
            shape: normalizeShape(saved.shape),
            rex: ['on', 'off'].includes(saved.rex) ? saved.rex : defaults.rex
        };
    } catch {
        return defaults;
    }
}

function saveSettings(settings) {
    saveJson(SETTINGS_KEY, settings);
}

// タイトルの絵：赤が上から下までつながった盤（赤の道と、それに押さえられた青の石）
const TITLE_RED = [[0, 5], [1, 4], [2, 4], [3, 3], [4, 3], [5, 2], [6, 2], [7, 1], [8, 1], [9, 0], [10, 0]];
const TITLE_BLUE = [[1, 5], [2, 5], [3, 4], [4, 4], [5, 3], [6, 3], [7, 2], [3, 8], [4, 7], [6, 6], [5, 5], [8, 4]];

class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.hintCmd = null;
        this.draft = null;       // 1回目に押して、薄く置いている石 { sq, ply }
        this.view = null;
        this.lastSeq = 0;
        this.review = createReview({ fields: ['board', 'current', 'lastMove', 'ply', 'counts', 'winLine', 'redSeat', 'swapped', 'canSwap'] });
        // 分かれ目（終局のあとの見返し）
        this.turning = createTurningView({
            review: this.review,
            root: () => $('#screen-game'),
            fill: () => this.reviewFill(),
            step: (delta) => this.stepReview(delta),
            render: () => this.render()
        });
        this.anim = -1;          // 置いたばかりの石
        this.rotated = false;    // 盤を回した向きで描いているか
        this.resultTimer = null;
        this.resultShown = false;
        $('#symbols').innerHTML = symbolsSvg();
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）。2人で、足りない席は CPU
        this.online = new NetplayLobby({
            title: 'ヘックス',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 700,
            minPlayers: 2,
            maxPlayers: 2,
            settings: [clockSetting(FISCHER_PRESETS), { key: 'rex', label: '勝ち方', options: [{ value: 'off', label: 'つないだら勝ち' }, { value: 'on', label: '逆（つないだら負け）' }] }, { key: 'shape', label: '盤の形', options: [{ value: 'rhombus', label: 'ひし形' }, { value: 'triangle', label: '三角（3辺をつなぐ）' }] }, { key: 'size', label: '辺の長さ', options: [SIZE, ...SIZES.filter(n => n !== SIZE)].map(n => ({ value: String(n), label: `${n}` })) }, { key: 'swap', label: 'スワップ', options: [{ value: 'off', label: 'なし' }, { value: 'on', label: 'あり' }] }, { key: 'blind', label: '目隠し', options: [{ value: 'off', label: 'なし' }, { value: 'on', label: 'あり（スワップなし）' }] }, cpuLevelSetting()],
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
        // 盤の置き場の大きさが変わったら、縦向き・横向きのどちらが大きく描けるかを選び直す
        if (typeof ResizeObserver === 'function') new ResizeObserver(() => this.fitBoard()).observe($('#board'));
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
        const outcome = view.winner === view.you ? 'win' : 'loss';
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
        this.draft = null;
        this.resultTimer?.();
        this.resultTimer = null;
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        this.view = null;
        this.review.reset();
        this.turning.reset();
        this.anim = -1;
        this.resultShown = false;
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.lastSeq = this.controller.getView().events.at(-1)?.seq ?? 0;
        this.render();
    }

    newGame() {
        const { mode, level, color, swap, size, shape } = this.settings;
        const blind = mode === 'cpu' && this.settings.blind === 'on';   // 2人で1台では、相手の石を隠せない
        const players = mode === 'two'
            ? [{ name: 'プレイヤー1', isCPU: false }, { name: 'プレイヤー2', isCPU: false }]
            : [{ name: currentUser() || 'あなた', isCPU: false }, { name: 'CPU', isCPU: true, cpuLevel: level }];
        if (mode === 'cpu' && color === 2) players.reverse();
        const board = { ...(size !== SIZE ? { size } : {}), ...(shape === 'triangle' ? { shape } : {}), ...(this.settings.rex === 'on' ? { rex: true } : {}) };
        this.startGame({ players, options: { startedAt: Date.now(), swap: swap === 'on' && !blind, ...(blind ? { blind: true } : {}), ...board } });
    }

    stopGame() {
        this.review.reset();
        this.turning.reset();
        this.controller?.stop();
        this.controller = null;
        this.hintCmd = null;
        this.draft = null;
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
        pick('#swap-rule', 'swap');
        pick('#blind-rule', 'blind');
        pick('#shape', 'shape');
        pick('#rex-rule', 'rex');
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
            // 今のタイトルの設定ではなく、終わった対局と同じ相手・色・スワップ・持ち時間で始める
            // （commands を渡すと、タイトルの持ち時間は足されない）
            const { players, options } = this.controller.game.persist();
            this.startGame({ players, options: { ...options, startedAt: Date.now() }, commands: [] });
        });
        $('#online-button').addEventListener('click', () => this.online.open());
        $('#result-board').addEventListener('click', () => $('#result').close());
        // 盤の画面の「もう一度」は、結果の窓のボタンと同じ処理
        $('#again-board').addEventListener('click', () => $('#again').click());
        $('#result-open').addEventListener('click', () => this.showResult());
        // オンライン対戦は、確かめてから部屋を出る（自分で出たら負け）
        $('#home').addEventListener('click', () => (this.controller?.isOnline ? this.online.confirmLeave() : this.showTitle()));
        $('#undo').addEventListener('click', () => this.undo());
        $('#swap').addEventListener('click', () => this.onSwap());
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => {
            this.controller?.pauseForHelp?.(); // 端末の中の対局は、読んでいる間は時計と CPU を止める
            $('#help').showModal();
        });
        $('#help').addEventListener('close', () => this.controller?.resumeFromHelp?.());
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
        return !!v && !v.over && v.myTurn;
    }

    onCell(sq) {
        if (!this.myTurn()) return;
        if (this.view.board[sq]) {
            music.play('error');
            this.toast('そのマスには石があります');
            return;
        }
        // 押し間違いを直せるように、1回目は薄く置くだけ（持ち時間がある端末の中の対局は、急ぐので1回）
        const twoTaps = this.controller.isOnline || !this.view.clock;
        if (twoTaps && this.draft?.sq !== sq) {
            this.draft = { sq, ply: this.view.ply };
            music.play('select');
            this.render();
            return;
        }
        this.draft = null;
        this.hintCmd = null;
        this.controller?.send({ type: 'place', sq });
    }

    onSwap() {
        if (!this.myTurn() || !this.view.canSwap) return;
        this.hintCmd = null;
        this.draft = null;
        this.controller?.send({ type: 'swap' });
    }

    undo() {
        if (!this.controller?.undo()) return;
        music.play('cancel');
        this.resultTimer?.();
        this.resultTimer = null;
        $('#result').close();
    }

    // ---- タイトル・遊び方 ----

    renderSetup() {
        const { mode, level, color, swap, blind, size, shape, rex } = this.settings;
        const mark = (selector, value) => document.querySelectorAll(`${selector} button`).forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === String(value))));
        mark('#mode', mode);
        mark('#cpu-level', level);
        mark('#color', color);
        mark('#swap-rule', swap);
        mark('#blind-rule', blind);
        mark('#shape', shape);
        mark('#rex-rule', rex);
        mark('#size', size);
        document.querySelectorAll('.cpu-only').forEach(el => el.classList.toggle('off', mode !== 'cpu'));
        $('#swap-rule').classList.toggle('off', mode === 'cpu' && blind === 'on');   // 目隠しではスワップしない
        $('#swap-note').hidden = !(mode === 'cpu' && blind === 'on');
    }

    // 盤全体の小さな絵。赤が上から下までつながった場面（つないだ道を金で囲む）
    renderTitleArt() {
        const board = Array(SIZE * SIZE).fill(0);
        TITLE_RED.forEach(([r, c]) => { board[r * SIZE + c] = RED; });
        TITLE_BLUE.forEach(([r, c]) => { board[r * SIZE + c] = 2; });
        $('#title-art').innerHTML = boardSvg({ board, win: TITLE_RED.map(([r, c]) => r * SIZE + c), label: '赤が上から下までつながった盤' });
    }

    renderHelp() {
        $('#help-body').innerHTML = `
            <h3>目的</h3>
            <p>菱形の盤に、赤と青の石を交互に置きます。赤は<b>上の辺と下の辺</b>を、青は<b>左の辺と右の辺</b>を、自分の石の連なりでつなげた方が勝ちです。引き分けはありません。赤が先手です。</p>
            <p><b>逆ヘックス</b>（くわしい設定の「逆」）は勝ち負けが反対で、自分の2つの辺を<b>先につないでしまった方が負け</b>です。相手につながせるように置きます。三角の盤では、3つの辺をつないだ方が負けです。盤の大きさ・スワップ・目隠し・持ち時間はそのまま使えます（見返しの分かれ目は出ません）。</p>
            ${pic('goal')}
            <h3>置き方</h3>
            <p>自分の番に、空いているマスを1つ選んで石を置きます。置いた石は動かせません。六角形のマスは、<b>6つの隣</b>と接しています。石がこの隣どうしでつながって、2つの辺に届けば勝ちです。</p>
            ${pic('neighbors')}
            <h3>つなげる</h3>
            <p>自分の石の連なりの先は、相手に塞がれます。相手の道の前に石を置いて、行く手を止めます。</p>
            ${pic('block')}
            <h3>ブリッジ</h3>
            <p>1つ飛ばしで、共通の隣が2つとも空いている石どうしは、<b>ブリッジ</b>です。相手が片方を塞いでも、もう片方に置けばつながるので、実質つながっています。ブリッジで進むと、少ない石で遠くまで届きます。</p>
            ${pic('bridge')}
            ${pic('edge')}
            <h3>終わり</h3>
            <p>2つの辺をつないだ瞬間に勝ちが決まり、つないだ石が金色に光ります。盤が埋まれば必ずどちらかがつながるので、引き分けはありません。</p>
            ${pic('win')}
            ${pic('reverse')}
            <h3>盤の大きさと形</h3>
            <p>辺の長さは 7・9・11・13 から選べます（はじめは 11）。形を「三角」にすると、赤も青も<b>左・右・下の3つの辺すべて</b>を、ひとつながりの石でつないだら勝ちです。角のマスは、2つの辺に数えます。引き分けはありません。スワップと目隠しも使えます。</p>
            <h3>スワップ</h3>
            <p>ヘックスは先手が有利です。そこで、タイトルで「スワップあり」を選ぶと、先手の1手目のあとに、後手が「スワップ」を選べます。スワップすると、<b>2人の色が入れ替わり</b>、1手目の石は盤に残ったまま、後手がその色（赤）を引き継ぎます。次は元の先手（青になる）が打ちます。先手は、スワップされてもされなくても損をしないように、ほどほどの1手目を選ぶことになります。</p>
            ${pic('swap')}
            <h3>目隠し</h3>
            <p>相手の石が見えない遊び方です（CPU 戦とオンライン）。相手の石があるマスに置こうとすると、<b>そこに石があると分かり</b>、番はそのままで選び直せます。分かった石は、そのあとも見えます。スワップと待ったはありません。終わると全部の石が見えます。CPU も、知っている石だけで考えます。</p>
            <h3>操作</h3>
            <p>置けるマスを押すと薄く置かれ、<b>同じマスをもう一度押す</b>と決まります（持ち時間がある CPU 戦・2人対戦は、1回で決まります）。最後に置いた石には白い点が付きます。上の帯の矢印で1手戻せます（待った。CPU 戦では、あなたの手とそのあとの CPU の手を戻します）。電球は、おすすめの手を教えます。盤は、画面が縦長のときは回して大きく表示します（そのとき、赤の辺は左右に、青の辺は上下に見えます。色のついた辺で確かめてください）。</p>
            <p>終局のあとは、対局者の欄の両側の ‹ ›で、手順を1手ずつ見返せます（オンラインで途中からつないだときは、つないだ所から）。見返している間は、勝ち負けを分けた手（分かれ目）も示します（変わった遊び方の一部を除く）。</p>
            <h3>CPU の強さ</h3>
            <p>やさしい・ふつう・つよい の3つ。やさしいはほとんど思いつきで置きます。ふつうは、自分のつながりが進む手を選ぶこともありますが、たいていは道の近くに何となく置きます。つよいは、数手先まで読みます。</p>`;
    }

    // ---- ゲーム画面 ----

    render() {
        if (!this.controller) return;
        const view = this.controller.getView();
        const prev = this.view;
        this.view = view;
        // 相手の手が来た・手が戻ったら、薄い石は消す
        if (this.draft && (!this.myTurn() || view.ply !== this.draft.ply || view.board[this.draft.sq])) this.draft = null;
        // 目隠しの端末の中の対局は、途中の局面を積まない（終局のあとに、記録から全部見える形で作り直す）
        if (this.controller.isOnline || !view.blind || view.over) this.review.record(view);
        this.playEvents(view, prev);
        this.renderPlayers(view);
        this.renderStatus(view);
        this.renderBoard(view);
        $('#undo').disabled = !view.canUndo;
        // ヒントと「一手戻す」はローカル対戦だけ
        $('#undo').hidden = Boolean(this.controller.isOnline);
        $('#hint').hidden = Boolean(this.controller.isOnline) || view.over;
        // 終局のあとは、使えなくなるヒントの代わりに「もう一度」「結果」を出す（結果を閉じて盤を見ても戻れる）
        $('#again-board').hidden = !view.over || Boolean(this.controller.lobby?.spectator);
        $('#result-open').hidden = !view.over;
        // スワップのルールがある対戦だけ、ボタンの置き場を空ける（見えて押せるのは、後手の1手目のときだけ）
        const showSwap = this.myTurn() && view.canSwap;
        $('#swap').hidden = !view.swapEnabled;
        $('#swap').classList.toggle('off', !showSwap);
        $('#swap').classList.toggle('recommended', showSwap && this.hintCmd?.type === 'swap');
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
        this.turning.update(view, review);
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

    // 「続きから」の対局の、はじめの方の局面を作り直す（端末の中の対局だけ）
    reviewFill() {
        const controller = this.controller;
        return !controller || controller.isOnline ? null : () => replayViews(Game, controller.game.persist(), game => createGameView(game, null, { reveal: true }));
    }

    // 席の呼び名（CPU 戦は「あなた」「CPU」、2人で遊ぶときは「プレイヤー1」「プレイヤー2」）
    nameOf(seat) {
        return this.view.players[seat].name;
    }

    // その色が、画面でどの辺をつなぐように見えるか（盤を回しているときは、上下と左右が入れ替わる）
    goalText(color) {
        const rex = this.view?.rex;
        if (this.view && geometryOf(this.view.board).shape === 'triangle') return rex ? '3辺つなぐと負け' : '3つの辺をつなぐ';
        const vertical = (color === RED) !== this.rotated;
        if (rex) return vertical ? '上下つなぐと負け' : '左右つなぐと負け';
        return vertical ? '上と下をつなぐ' : '左と右をつなぐ';
    }

    renderPlayers(view) {
        view = this.review.apply(view);   // 見返しの間は、過去の局面
        const redSeat = view.redSeat ?? 0;
        $('#players').innerHTML = [0, 1].map(seat => {
            const active = !view.over && view.current === seat;
            const thinking = active && view.players[seat].isCPU;
            const won = view.over && view.winner === seat;
            // オンラインでは、自分の欄がどれか分かるようにする（観戦は you が null）
            const mine = Boolean(this.controller?.isOnline) && view.you === seat;
            const color = colorOf(seat, redSeat);
            return `<div class="player ${active ? 'active' : ''} ${thinking ? 'thinking' : ''} ${won ? 'won' : ''}" data-seat="${seat}">
                ${stoneSvg(color)}<span class="who"><span class="name">${mine ? 'あなた・' : ''}${escapeHtml(this.nameOf(seat))}</span><span class="goal">${COLOR_NAME[color]}：${this.goalText(color)}</span></span></div>`;
        }).join('');
    }

    renderStatus(view) {
        view = this.review.apply(view);   // 見返しの間は、過去の局面
        let text = '';
        if (!view.over) {
            const mine = view.myTurn;
            // スワップされた直後の手番は、色とつなぐ辺が入れ替わったことを知らせる
            const swappedNow = mine && view.swapped && view.ply === 1;
            if (this.draft && mine) text = 'もう一度押すと置きます';
            else if (swappedNow) text = `スワップされて、${this.hotseat(view) ? this.nameOf(view.current) : 'あなた'}は青：${this.goalText(BLUE)}`;
            else if (view.canSwap && mine) text = 'スワップするか、このまま石を置くか選びます';
            else if (view.canSwap && !mine && view.players[view.current].isCPU) text = 'CPU がスワップするか考えています';
            else if (mine) text = this.hotseat(view) ? `${this.nameOf(view.current)}の番です` : 'あなたの番です';
            else text = view.players[view.current].isCPU ? 'CPU が考えています' : `${this.nameOf(view.current)}の番です`;
        }
        $('#status').textContent = text;
    }

    // 盤の置き場に合わせて、縦向き・横向きのどちらが大きく描けるかを選ぶ（変わったら描き直す）
    fitBoard() {
        const box = $('#board');
        const w = box.clientWidth;
        const h = box.clientHeight;
        if (!w || !h) return;
        // 三角の盤は、ほぼ正方形なので回さない
        const geo = geometryOf(this.view?.board);
        const [boardW, boardH] = boardExtent(geo.size);
        const rotated = geo.shape !== 'triangle' && Math.min(w / boardH, h / boardW) > Math.min(w / boardW, h / boardH) * 1.02;
        if (rotated !== this.rotated) {
            this.rotated = rotated;
            if (this.view) {
                this.renderPlayers(this.view);
                this.renderBoard(this.view);
            }
        }
    }

    renderBoard(view) {
        view = this.review.apply(view);   // 見返しの間は、過去の局面
        const open = new Set(this.myTurn() ? view.moves : []);
        // 分かれ目の手の前の局面では、よさそうな手を盤に示す
        const turn = this.view?.over ? this.turning.markAt(view.ply) : null;
        const hint = turn ? turn.to : this.hintCmd?.type === 'place' && this.myTurn() ? this.hintCmd.sq : -1;
        $('#board').innerHTML = boardSvg({
            board: view.board,
            rotated: this.rotated,
            open,
            win: view.winLine ?? [],
            last: view.lastMove?.sq ?? -1, // 終局後も出す（見返しで、その手に置いた石が分かる）
            hint,
            draft: this.draft && this.myTurn() ? this.draft.sq : -1,
            draftColor: colorOf(view.current, view.redSeat ?? 0),
            anim: this.anim,
            className: open.size ? 'mine' : '',
            label: '盤'
        });
        // 石を置く前の影の色（次に打つ色）
        $('#board').dataset.turn = String(colorOf(view.current, view.redSeat ?? 0));
        this.anim = -1;
        // 盤の形が変わったら、向きを選び直す
        if (this.fitted !== view.board.length) {
            this.fitted = view.board.length;
            this.fitBoard();
        }
    }

    // ---- 出来事の演出 ----

    playEvents(view, prev) {
        // 待ったで記録が縮むと、出来事の番号も戻る。戻った分は、新しい出来事として数えない
        const top = view.events.at(-1)?.seq ?? 0;
        if (top < this.lastSeq) this.lastSeq = top;
        const fresh = view.events.filter(e => e.seq > this.lastSeq);
        this.lastSeq = top || this.lastSeq;
        if (!prev || !fresh.length) return;
        const place = [...fresh].reverse().find(e => e.type === 'place');
        const swap = fresh.find(e => e.type === 'swap');
        if (!view.over && fresh.some(e => e.type === 'bump' && e.seat === view.you)) {
            music.play('error');
            this.toast('そこには相手の石がありました。選び直してください');
        }
        // 音：自分の手は「置く」、CPU の手のあとは自分の番（2人で遊ぶときは、どちらの手も自分の手）。終わったら勝ち負け
        const twoPlayers = this.hotseat(view);
        const ending = view.over && !prev.over;
        if (place) {
            const mine = twoPlayers || place.seat === view.you;
            const name = mine ? 'place' : (this.myTurn() ? 'turn' : 'notify');
            music.play(ending ? 'place' : name);
        }
        if (swap) {
            music.play('select');
            this.toast(twoPlayers || swap.seat === view.you ? 'スワップしました（色が入れ替わりました）' : `${this.nameOf(swap.seat)}がスワップしました（色が入れ替わりました）`);
        }
        if (ending) {
            const result = twoPlayers || view.winner === view.you ? 'win' : 'lose';
            const controller = this.controller; // ホームに戻る・次を始める・待ったのあとは、結果の音を鳴らさない
            setTimeout(() => { if (this.controller === controller && this.view?.over) music.play(result); }, 350);
            this.recordLocalResult(view);
        }
        if (place && !reduceMotion()) {
            this.anim = place.sq ?? -1;
            // 石が出るまで、CPU の手を待たせる
            Motion.hold(300);
        }
    }

    // ---- ダイアログ ----

    showResult() {
        const v = this.view;
        if (!v || !v.over) return;
        this.resultShown = true;
        const twoPlayers = this.hotseat(v);
        const winnerColor = colorOf(v.winner, v.redSeat ?? 0);
        const title = twoPlayers ? `${this.nameOf(v.winner)}（${COLOR_NAME[winnerColor]}）の勝ち`
            : v.winner === v.you ? 'あなたの勝ち' : this.controller?.isOnline ? `${this.nameOf(v.winner)}の勝ち` : 'CPU の勝ち';
        $('#result-title').textContent = title;
        const reason = v.rex && v.winLine.length
            ? `${stoneSvg(3 - winnerColor)}${v.winLine.length}個の石でつないで負け`
            : `${stoneSvg(winnerColor)}${v.winLine.length}個の石でつながった`;
        $('#result-text').innerHTML = `<span class="score">${reason}</span>`;
        $('#result').showModal();
    }

    // ---- ヒント ----

    // おすすめの手に印を付ける（画面だけ。記録には入れず、自分が打ったら消す）
    showHint() {
        const command = this.myTurn() ? this.controller?.hint() : null;
        if (!command) return this.toast('いまはあなたの番ではありません');
        this.hintCmd = command;
        music.play('select');
        this.render();
        this.toast(command.type === 'swap' ? 'おすすめ：スワップ' : 'おすすめの手に★を付けました');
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
export default withClockUI(UI, { game: 'hex', notify: () => music.play('notify') });
