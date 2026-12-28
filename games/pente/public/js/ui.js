/**
 * 画面（タイトル・ゲーム・終わり・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 * - 盤は 19×19 の交点（board-svg.js）。置ける交点を押すと石を置く。ヒントは金の輪と★
 * - 盤が小さい画面（スマホ）：押した交点にまず仮置きし、「ここに置く」（かもう一度同じ交点）で決める。拡大のボタンで盤を2.2倍にして、指でなぞって動かせる
 *   拡大して交点の間が広くなれば（または、マウスで押せる広さなら）、押してすぐ置く
 * - 取られた石は、消えていく動きで知らせる。取った組は、名前の帯に数える
 * - 5つ並ぶか、5組取ったら、勝ちを知らせる（5つ並んだ石は金の輪で光らせる）
 */

import { SIZE, CELLS, CENTER, WIN_PAIRS, colorOf, coordName, TOURNAMENT_DIST } from './rules.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import Game from './game.js';
import { createGameView } from './game-view.js';
import { createReview, replayViews, paintReviewButtons, reviewStepOf, reviewLabel } from './review-kit.js';
import { normalizeLevel } from './cpu-player.js';
import { symbolsSvg, stoneSvg, COLOR_NAME } from './art.js';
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

const SETTINGS_KEY = 'pente.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const RESULT_DELAY_MS = 1300;
const ZOOM = 2.2;                 // 拡大したときの盤の大きさ（はみ出した分は、なぞって動かす）
const CONFIRM_CELL_PX = 30;       // 交点の間がこれより狭いと、仮置きしてから置く（指で押すとき）
const CONFIRM_CELL_PX_MOUSE = 18;
const MID = SIZE >> 1;
const FORBID = { rows: [MID - TOURNAMENT_DIST + 1, MID + TOURNAMENT_DIST - 1], cols: [MID - TOURNAMENT_DIST + 1, MID + TOURNAMENT_DIST - 1] };   // 制限ルールの2手目で置けない範囲

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const reduceMotion = () => !Motion.enabled(); // 動きを減らす設定のとき
const coarsePointer = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

function loadSettings(key = SETTINGS_KEY) {
    const defaults = { mode: 'cpu', level: 'normal', color: 1, restrict: 'none', blind: 'off' };
    try {
        const saved = loadJson(key, {});
        return {
            mode: ['cpu', 'two'].includes(saved.mode) ? saved.mode : defaults.mode,
            blind: normalizeBlind(saved.blind),
            level: normalizeLevel(saved.level ?? defaults.level),
            color: [1, 2].includes(saved.color) ? saved.color : defaults.color,
            restrict: ['none', 'tournament'].includes(saved.restrict) ? saved.restrict : defaults.restrict
        };
    } catch {
        return defaults;
    }
}

function saveSettings(settings) {
    saveJson(SETTINGS_KEY, settings);
}

// タイトルの絵：黒が斜めに4つ並び、白の2つが挟まれて取られる直前
const TITLE_BOARD = (() => {
    const board = Array(CELLS).fill(0);
    const put = (color, list) => list.forEach(([r, c]) => { board[r * SIZE + c] = color; });
    put(1, [[6, 6], [7, 7], [8, 8], [9, 9], [8, 12], [11, 8]]);
    put(2, [[6, 7], [7, 8], [8, 9], [8, 10], [10, 10], [9, 8], [7, 6]]);
    return board;
})();

class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.hintCmd = null;
        this.view = null;
        this.lastSeq = 0;
        this.review = createReview({ fields: ['board', 'current', 'lastMove', 'ply', 'counts', 'pairs', 'winLine', 'winBy', 'restrict'] });
        this.anim = -1;          // 置いたばかりの石
        this.fading = [];        // いま取られた石（消えていく）
        this.pending = -1;       // 仮置きした交点
        this.zoom = false;       // 拡大しているか
        this.confirmMode = false;
        this.resultTimer = null;
        this.resultShown = false;
        $('#symbols').innerHTML = symbolsSvg();
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）。2人で、足りない席は CPU
        this.online = new NetplayLobby({
            title: 'ペンテ',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 700,
            minPlayers: 2,
            maxPlayers: 2,
            settings: [clockSetting(FISCHER_PRESETS), { key: 'restrict', label: '先手の制限', options: [{ value: 'none', label: 'なし' }, { value: 'tournament', label: 'あり' }] }, cpuLevelSetting()],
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
        // 盤の置き場の大きさが変わったら、盤の大きさを合わせ直す
        if (typeof ResizeObserver === 'function') new ResizeObserver(() => this.sizeBoard()).observe($('#board'));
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
        this.pending = -1;
        this.fading = [];
        this.resultTimer?.();
        this.resultTimer = null;
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        this.view = null;
        this.review.reset();
        this.anim = -1;
        this.resultShown = false;
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.lastSeq = this.controller.getView().events.at(-1)?.seq ?? 0;
        this.render();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const { mode, level, color, restrict } = this.settings;
        const players = mode === 'two'
            ? [{ name: 'プレイヤー1', isCPU: false }, { name: 'プレイヤー2', isCPU: false }]
            : [{ name: currentUser() || 'あなた', isCPU: false }, { name: 'CPU', isCPU: true, cpuLevel: level }];
        if (mode === 'cpu' && color === 2) players.reverse();
        this.startGame({ players, options: { startedAt: Date.now(), restrict } });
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
        this.pending = -1;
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
        pick('#restrict-rule', 'restrict');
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
        $('#zoom').addEventListener('click', () => this.toggleZoom());
        $('#place').addEventListener('click', () => this.confirmPending());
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
        return !!v && !v.over && v.myTurn;
    }

    // 置けない交点を押したときの、わけを知らせる文
    refusal(sq) {
        const v = this.view;
        if (v.board[sq]) return 'そこには石があります';
        if (v.restrict === 'tournament' && v.ply === 0) return '先手の1手目は、中央に置きます';
        if (v.restrict === 'tournament' && v.ply === 2) return `先手の2手目は、中央から${TOURNAMENT_DIST}マス以上離れたところ（斜線の外）に置きます`;
        return 'そこには置けません';
    }

    onCell(sq) {
        if (!this.myTurn()) return;
        if (!this.view.moves.includes(sq)) {
            music.play('error');
            this.toast(this.refusal(sq));
            return;
        }
        this.hintCmd = null;
        if (this.confirmMode && sq !== this.pending) {
            // 仮置き：まず印を付ける。同じ交点をもう一度押すか、「ここに置く」で決める
            this.pending = sq;
            music.play('select');
            this.render();
            return;
        }
        this.place(sq);
    }

    confirmPending() {
        if (this.pending >= 0 && this.myTurn()) this.place(this.pending);
    }

    place(sq) {
        this.pending = -1;
        this.controller?.send({ type: 'place', sq });
    }

    toggleZoom() {
        this.zoom = !this.zoom;
        music.play('select');
        this.sizeBoard({ center: this.pending >= 0 ? this.pending : (this.view?.lastMove?.sq ?? CENTER) });
        this.renderControls();
    }

    undo() {
        if (!this.controller?.undo()) return;
        music.play('cancel');
        this.pending = -1;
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
        const { mode, level, color, restrict } = this.settings;
        const mark = (selector, value) => document.querySelectorAll(`${selector} button`).forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === String(value))));
        mark('#mode', mode);
        // 2人で1台では「相手を隠す」は選べない
        if (mode === 'two' && this.settings.blind === 'rival') this.settings.blind = 'latest';
        mark('#blind', this.settings.blind);
        document.querySelectorAll('#blind button').forEach(b => { b.disabled = !blindChoices(mode === 'two').includes(b.dataset.value); });
        mark('#cpu-level', level);
        mark('#color', color);
        mark('#restrict-rule', restrict);
        document.querySelectorAll('.cpu-only').forEach(el => el.classList.toggle('off', mode !== 'cpu'));
    }

    // 盤の一部の小さな絵（黒が斜めに並び、白の2つが挟まれかけた場面）
    renderTitleArt() {
        $('#title-art').innerHTML = boardSvg({ board: TITLE_BOARD, rows: [4, 13], cols: [4, 13], win: [], goal: [], mark: [], labels: false, label: '黒が斜めに並んだ盤の一部' });
    }

    renderHelp() {
        $('#help-body').innerHTML = `
            <h3 data-tab="目的">目的</h3>
            <p>19×19 の碁盤の交点に、黒と白の石を交互に置きます。<b>自分の石を縦・横・斜めに5つ並べる</b>か、<b>相手の石を5組（10個）取る</b>と勝ちです。黒が先手です。</p>
            ${pic('goal')}
            <h3 data-tab="目的">置き方</h3>
            <p>自分の番に、空いている交点を1つ選んで石を置きます。置いた石は動かせません（相手に取られるまで）。パスはありません。</p>
            <h3 data-tab="並べる">5つ並べる</h3>
            <p>縦・横・斜めのどれかに、自分の石が<b>5つ以上</b>切れ目なく並べば、その瞬間に勝ちです。相手の並びは、先に石を置いて止めます。</p>
            ${pic('five')}
            <h3 data-tab="取る">挟んで取る</h3>
            <p>相手の石が<b>ちょうど2つ</b>並んでいるところを、自分の石で<b>両側から挟む</b>と、その2つを盤から取れます（挟む最後の1つを置いた手で取れます）。取った石は盤からなくなり、そこにはまた置けます。</p>
            ${pic('capture')}
            <h3 data-tab="取る">取られない場合</h3>
            <p>相手の石が3つ以上並んでいるものは取れません。また、<b>自分から2つの石の間（挟まれる位置）に置いても、取られません</b>。取るのは、挟む側が石を置いたときだけです。</p>
            ${pic('safe')}
            ${pic('three')}
            <h3 data-tab="取る">取って勝つ</h3>
            <p>取った石が<b>5組（10個）</b>になったら勝ちです。名前の帯に、取った組の数が出ます。並べるのに夢中になっていると、2つ並びを狙われて、取られた分だけ相手が勝ちに近づきます。</p>
            ${pic('captures')}
            <h3 data-tab="制限">先手の制限</h3>
            <p>先手は有利なので、タイトルで「先手の制限あり」を選ぶと、次のルールで遊べます（既定はなし。オンラインはロビーで選びます）。</p>
            <p>先手の1手目は<b>盤の中央</b>。先手の2手目（全体の3手目）は、<b>中央から縦か横に${TOURNAMENT_DIST}マス以上離れた</b>ところ（斜線の四角の外）に置きます。</p>
            ${pic('restrict')}
            <h3 data-tab="操作">操作</h3>
            <p>盤の小さい画面（スマホなど）では、交点を押すと<b>仮に石が置かれ</b>、「ここに置く」ボタン（か、同じ交点をもう一度）で決めます。押し間違いを直したいときは、ほかの交点を押します。上の拡大の虫めがねで盤が大きくなり、指でなぞって動かせます。拡大すると、押してすぐ置けます。</p>
            <p>最後に置いた石には赤い点が付きます。上の帯の矢印で1手戻せます（待った。CPU 戦では、あなたの手とそのあとの CPU の手を戻します）。電球は、おすすめの手を教えます。</p>
            <p>終局のあとは、対局者の欄の両側の ‹ ›で、手順を1手ずつ見返せます（オンラインで途中からつないだときは、つないだ所から）。</p>
            <h3 data-tab="目隠し">目隠し</h3>
            <p>タイトル画面か、対局中の目のボタンで選びます。<b>直前だけ見える</b>は、直前の手の石だけが見えます。<b>相手を隠す</b>（CPU 戦だけ）は、自分の石は見えたまま、相手は直前の手だけが見えます。取った組の数は見えます。石のある交点を押すと、知らせます。終わると全部見えます。見え方だけの設定で、CPU は盤面を見て打ちます。オンライン対戦では使えません。</p>
            <h3 data-tab="操作">CPU の強さ</h3>
            <p>やさしい・ふつう・つよい の3つ。やさしいは、ほとんど思いつきで置きます。ふつうは、並びと挟みを見て2手先まで読みますが、よく見落とします。つよいは、数手先まで読みます。</p>`;
    }

    // ---- ゲーム画面 ----

    render() {
        if (!this.controller) return;
        const view = this.controller.getView();
        const prev = this.view;
        this.view = view;
        this.review.record(view);
        // 自分の番でなくなったら、仮置きは消す（相手の手で、その交点が置けなくなることもある）
        if (this.pending >= 0 && (!this.myTurn() || !view.moves.includes(this.pending))) this.pending = -1;
        this.playEvents(view, prev);
        this.renderPlayers(view);
        this.renderBoard(view);
        this.renderStatus(view);
        this.renderControls();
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
        const blackSeat = view.blackSeat ?? 0;
        $('#players').innerHTML = [0, 1].map(seat => {
            const active = !view.over && view.current === seat;
            const thinking = active && view.players[seat].isCPU;
            const won = view.over && view.winner === seat;
            // オンラインでは、自分の欄がどれか分かるようにする（観戦は you が null）
            const mine = Boolean(this.controller?.isOnline) && view.you === seat;
            const color = colorOf(seat, blackSeat);
            const n = view.pairs[seat];
            const pips = Array.from({ length: WIN_PAIRS }, (_, i) => `<i class="pip${i < n ? ' on' : ''}"></i>`).join('');
            return `<div class="player ${active ? 'active' : ''} ${thinking ? 'thinking' : ''} ${won ? 'won' : ''}" data-seat="${seat}">
                ${stoneSvg(color)}<span class="who"><span class="name">${mine ? 'あなた・' : ''}${escapeHtml(this.nameOf(seat))}</span><span class="caps" aria-label="取った組 ${n}／${WIN_PAIRS}"><span class="pips" aria-hidden="true">${pips}</span><span class="cap-n">${n}/${WIN_PAIRS}</span></span></span></div>`;
        }).join('');
    }

    renderStatus(view) {
        view = this.review.apply(view);   // 見返しの間は、過去の局面
        let text = '';
        if (!view.over) {
            const mine = view.myTurn;
            const who = this.hotseat(view) ? `${this.nameOf(view.current)}の番です` : 'あなたの番です';
            if (mine && this.pending >= 0) text = `${coordName(this.pending)} に置く？（もう一度押すと決定）`;
            else if (mine && view.restrict === 'tournament' && view.ply === 0) text = `${who}（先手の1手目は中央）`;
            else if (mine && view.restrict === 'tournament' && view.ply === 2) text = `${who}（斜線の外に置く）`;
            else if (mine) text = who;
            else text = view.players[view.current].isCPU ? 'CPU が考えています' : `${this.nameOf(view.current)}の番です`;
        }
        $('#status').textContent = text;
    }

    // 拡大・「ここに置く」・待ったなど、盤の外のボタンの表示
    renderControls() {
        const view = this.view;
        if (!view || !this.controller) return;
        $('#undo').disabled = !view.canUndo;
        // ヒントと「一手戻す」はローカル対戦だけ
        $('#undo').hidden = Boolean(this.controller.isOnline);
        $('#blind-toggle').hidden = Boolean(this.controller.isOnline) || view.over;
        $('#blind-toggle').setAttribute('aria-pressed', String(this.settings.blind !== 'off'));
        $('#hint').hidden = Boolean(this.controller.isOnline) || view.over;
        // 終局のあとは、使えなくなるヒントの代わりに「もう一度」「結果」を出す（結果を閉じて盤を見ても戻れる）
        $('#again-board').hidden = !view.over || Boolean(this.controller.lobby?.spectator);
        $('#result-open').hidden = !view.over;
        $('#zoom').setAttribute('aria-pressed', String(this.zoom));
        $('#zoom').setAttribute('aria-label', this.zoom ? '縮小' : '拡大');
        $('#zoom').title = this.zoom ? '縮小' : '拡大';
        $('#zoom use').setAttribute('href', this.zoom ? '#i-zoomOut' : '#i-zoomIn');
        // 「ここに置く」：押して決めるときだけ見える（場所は常に空けておく。盤の大きさが変わって、仮置きの要・不要が行き来しないように）
        $('#place').classList.toggle('off', !this.confirmMode);
        $('#place').disabled = !this.myTurn() || this.pending < 0;
    }

    // 盤の置き場に合わせて、盤の大きさを決める（正方形で、置き場いっぱいに。拡大中は ZOOM 倍にして、はみ出した分はなぞって動かす）
    // center を渡すと、その交点が見える位置までスクロールする
    sizeBoard({ center = -1 } = {}) {
        const box = $('#board');
        const svg = box.querySelector('svg');
        if (!svg) return;
        const cw = box.clientWidth;
        const ch = box.clientHeight;
        if (!cw || !ch) return;
        const vb = svg.viewBox.baseVal;
        const fit = Math.min(cw, ch);
        const px = fit * (this.zoom ? ZOOM : 1);
        svg.style.width = `${px}px`;
        svg.style.height = `${px * vb.height / vb.width}px`;
        box.classList.toggle('zoomed', this.zoom);
        this.cellPx = px / vb.width;
        const confirm = this.cellPx < (coarsePointer() ? CONFIRM_CELL_PX : CONFIRM_CELL_PX_MOUSE);
        if (confirm !== this.confirmMode) {
            this.confirmMode = confirm;
            if (!confirm) this.pending = -1;
            this.renderControls();
            if (this.view) {
                this.renderStatus(this.view);
                this.drawBoard(this.view);
            }
        }
        if (center >= 0) this.scrollTo(center);
    }

    // その交点が、置き場の真ん中に来るようにスクロールする（拡大中だけ）
    scrollTo(sq) {
        const box = $('#board');
        const svg = box.querySelector('svg');
        if (!svg || !this.zoom) return;
        const vb = svg.viewBox.baseVal;
        const unit = svg.clientWidth / vb.width;
        const x = (sq % SIZE - vb.x + 0) * unit;
        const y = (Math.floor(sq / SIZE) - vb.y) * unit;
        // svg が置き場より小さいときは margin:auto で真ん中に寄る（スクロールしない）
        box.scrollLeft = x - box.clientWidth / 2;
        box.scrollTop = y - box.clientHeight / 2;
    }

    // 最後に置かれた石が見えなければ、そこまでスクロールする（拡大中に、CPU の手を見失わないように）
    revealLast() {
        const last = this.view?.lastMove?.sq;
        if (last === undefined || !this.zoom) return;
        const box = $('#board');
        const svg = box.querySelector('svg');
        if (!svg) return;
        const vb = svg.viewBox.baseVal;
        const unit = svg.clientWidth / vb.width;
        const x = (last % SIZE - vb.x) * unit - box.scrollLeft;
        const y = (Math.floor(last / SIZE) - vb.y) * unit - box.scrollTop;
        const m = unit * 2;
        if (x < m || y < m || x > box.clientWidth - m || y > box.clientHeight - m) this.scrollTo(last);
    }

    renderBoard(view) {
        view = this.review.apply(view);   // 見返しの間は、過去の局面
        this.drawBoard(view);
        if (!this.fitted) {
            this.fitted = true;
            this.sizeBoard();
        }
        this.revealLast();
    }

    drawBoard(view) {
        const box = $('#board');
        const open = new Set(this.myTurn() ? view.moves : []);
        const hint = this.hintCmd?.type === 'place' && this.myTurn() ? this.hintCmd.sq : -1;
        const blackSeat = view.blackSeat ?? 0;
        const left = box.scrollLeft;
        const top = box.scrollTop;
        const blind = this.blindNow(view);
        const own = colorOf(view.you ?? 0, blackSeat);
        const shown = view.board.map((c, sq) => (stoneVisible(blind, { mine: c === own, latest: view.lastMove?.sq === sq }) ? c : 0));
        // 目隠しでは、置ける印の出方で石の場所が分からないように、見えない交点はどこも同じにする
        const hover = blind === 'off' || !this.myTurn() ? open : new Set(shown.flatMap((c, sq) => (c ? [] : [sq])));
        const restricting = view.restrict === 'tournament' && view.ply === 2 && !view.over;
        box.innerHTML = boardSvg({
            board: shown,
            open: hover,
            pending: this.pending,
            pendingColor: colorOf(view.current, blackSeat),
            win: view.winLine ?? [],
            last: view.over && view.winLine ? -1 : (view.lastMove?.sq ?? -1),
            hint,
            fading: this.fading,
            taken: view.lastMove?.captured ?? [],     // 取られた交点の薄い印（次の手まで）
            anim: this.anim,
            forbid: restricting ? FORBID : null,
            goal: view.restrict === 'tournament' && view.ply === 0 && this.myTurn() ? [CENTER] : [],
            className: open.size ? 'mine' : '',
            label: '盤'
        });
        // 石を置く前の影の色（次に打つ色）
        box.dataset.turn = String(colorOf(view.current, blackSeat));
        this.anim = -1;
        this.fading = [];
        // 描き直しても、拡大中の位置は変えない（置き換えた直後は、中身が小さいので 0 に戻っているため、大きさを合わせてから戻す）
        this.sizeSvgOnly();
        box.scrollLeft = left;
        box.scrollTop = top;
    }

    // svg の大きさだけを合わせる（confirmMode の判定はしない。drawBoard の中から呼ぶ用）
    sizeSvgOnly() {
        const box = $('#board');
        const svg = box.querySelector('svg');
        const cw = box.clientWidth;
        const ch = box.clientHeight;
        if (!svg || !cw || !ch) return;
        const vb = svg.viewBox.baseVal;
        const px = Math.min(cw, ch) * (this.zoom ? ZOOM : 1);
        svg.style.width = `${px}px`;
        svg.style.height = `${px * vb.height / vb.width}px`;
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
        // 音：自分の手は「置く」、CPU の手のあとは自分の番（2人で遊ぶときは、どちらの手も自分の手）。取ったら「取る」。終わったら勝ち負け
        const twoPlayers = this.hotseat(view);
        const ending = view.over && !prev.over;
        if (place) {
            const mine = twoPlayers || place.seat === view.you;
            const name = mine ? 'place' : (this.myTurn() ? 'turn' : 'notify');
            music.play(place.captured.length ? 'capture' : (ending ? 'place' : name));
        }
        if (ending) {
            const result = view.winner === null ? 'notify' : (twoPlayers || view.winner === view.you ? 'win' : 'lose');
            const controller = this.controller; // ホームに戻る・次を始める・待ったのあとは、結果の音を鳴らさない
            setTimeout(() => { if (this.controller === controller && this.view?.over) music.play(result); }, 350);
            this.recordLocalResult(view);
        }
        if (place && !reduceMotion()) {
            this.anim = place.sq;
            // 取られた石は、消えていく動きで見せる（取られた色は、置いた色の反対）
            this.fading = place.captured.map(sq => ({ sq, color: 3 - place.color }));
            // 石が出るまで、CPU の手を待たせる
            Motion.hold(300);
        }
        if (place?.captured.length) {
            // 誰が誰の石を取ったか。自分の石が取られたときは「取られました」
            const what = `${place.captured.length / 2}組（${place.captured.map(coordName).join('・')}）`;
            const lost = !twoPlayers && view.you !== null && place.seat !== view.you;
            this.toast(lost ? `${this.nameOf(place.seat)}に${what}取られました` : `${this.nameOf(place.seat)}が${what}取りました`);
        }
    }

    // ---- ダイアログ ----

    showResult() {
        const v = this.view;
        if (!v || !v.over) return;
        this.resultShown = true;
        const twoPlayers = this.hotseat(v);
        if (v.winner === null) {
            $('#result-title').textContent = '引き分け';
            $('#result-text').innerHTML = '<span class="score">置けるところがなくなりました</span>';
            $('#result').showModal();
            return;
        }
        const winnerColor = colorOf(v.winner, v.blackSeat ?? 0);
        const title = twoPlayers ? `${this.nameOf(v.winner)}（${COLOR_NAME[winnerColor]}）の勝ち`
            : v.winner === v.you ? 'あなたの勝ち' : this.controller?.isOnline ? `${this.nameOf(v.winner)}の勝ち` : 'CPU の勝ち';
        $('#result-title').textContent = title;
        const how = v.winBy === 'capture' ? `${v.pairs[v.winner]}組（${v.pairs[v.winner] * 2}個）を取った` : `${v.winLine.length}個が並んだ`;
        $('#result-text').innerHTML = `<span class="score">${stoneSvg(winnerColor)}${how}</span>`;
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
        if (this.zoom) this.scrollTo(command.sq);
        this.toast(`おすすめ：${coordName(command.sq)}（★）`);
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
export default withClockUI(UI, { game: 'pente', notify: () => music.play('notify') });
