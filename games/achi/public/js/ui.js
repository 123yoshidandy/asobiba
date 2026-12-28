/**
 * 画面（タイトル・ゲーム・終わり・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 * - 置く段階：空き点が光る。押すと駒を置く
 * - 動かす段階：動かせる駒が光る。駒を押すと、行き先の点（線でつながった隣の空き）が光る。行き先を押すと動く
 * - 手順は、画面の上の案内文で知らせる
 */

import { POSITIONS, CELLS, PIECES, PIECES_THREE, piecesOf, colorOf, ptName } from './rules.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { normalizeLevel } from './cpu-player.js';
import { symbolsSvg, stoneSvg, boardSvg, ptPos, miniBoard, COLOR_NAME } from './art.js';
import { pic } from './help-pictures.js';
import Game from './game.js';
import { createGameView } from './game-view.js';
import { createReview, replayViews, paintReviewButtons, reviewStepOf, reviewLabel } from './review-kit.js';
import { music } from './music.js';
import { drawNotice } from './game-view.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { getServerUrl } from './online-config.js';
import { recordResult, currentUser } from './netplay/user-stats.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#cpu-level'));

const GAME = 'achi';

const SETTINGS_KEY = 'achi.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const RESULT_DELAY_MS = 1100;
const SLIDE_MS = 320;
const REASON_TEXT = {
    line: (winner) => `${winner}の駒が3つ並びました`,
    blocked: (winner, loser) => `${loser}の駒が動かせなくなりました`,
    repeat: () => '同じ局面が3回続きました'
};

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const reduceMotion = () => !Motion.enabled(); // 動きを減らす設定のとき

function loadSettings(key = SETTINGS_KEY) {
    const defaults = { mode: 'cpu', level: 'normal', color: 1, pieces: PIECES };
    try {
        const saved = loadJson(key, {});
        return {
            mode: ['cpu', 'two'].includes(saved.mode) ? saved.mode : defaults.mode,
            level: normalizeLevel(saved.level ?? defaults.level),
            color: [1, 2].includes(saved.color) ? saved.color : defaults.color,
            pieces: [PIECES, PIECES_THREE].includes(saved.pieces) ? saved.pieces : defaults.pieces
        };
    } catch {
        return defaults;
    }
}

function saveSettings(settings) {
    saveJson(SETTINGS_KEY, settings);
}

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.hint = null;       // ヒントの操作（画面だけ。記録には入れない）
        this.selected = null;   // 選んだ駒の点
        this.view = null;
        this.lastSeq = 0;
        this.anim = null;       // 直前の出来事の演出 { move: { to, from } }
        this.resultTimer = null;
        this.resultShown = false;
        // 終局のあとの見返し（盤と欄を描くのに使う、手で変わる項目）
        this.review = createReview({ fields: ['board', 'current', 'phase', 'ply', 'lastMove', 'winner', 'step', 'winLine'] });
        $('#symbols').innerHTML = symbolsSvg();
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）。2人で、足りない席は CPU
        this.online = new NetplayLobby({
            title: 'アチ',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 750,
            minPlayers: 2,
            maxPlayers: 2,
            settings: [{ key: 'pieces', label: '駒の数', options: [{ value: String(PIECES), label: '4個（アチ）' }, { value: String(PIECES_THREE), label: '3個（タパタン）' }] }, cpuLevelSetting()],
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
        const { mode, level, color, pieces } = this.settings;
        const players = mode === 'two'
            ? [{ name: '白', isCPU: false }, { name: '黒', isCPU: false }]
            : [{ name: currentUser() || 'あなた', isCPU: false }, { name: 'CPU', isCPU: true, cpuLevel: level }];
        if (mode === 'cpu' && color === 2) players.reverse();
        this.startGame({ players, options: { startedAt: Date.now(), ...(pieces === PIECES_THREE ? { three: true } : {}) } });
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
        pick('#color', 'color', Number);
        pick('#pieces', 'pieces', Number);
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
            const point = event.target.closest('[data-pt]');
            if (point) this.onPoint(Number(point.dataset.pt));
        });
    }

    // ---- 操作 ----

    myTurn() {
        const v = this.view;
        return !!v && !v.over && v.myTurn;
    }

    // 点を押したとき：置く段階なら、空き点に置く。動かす段階なら、選んだ駒の行き先へ動かす（自分の駒なら選び直す）
    onPoint(pt) {
        if (!this.myTurn()) return;
        const v = this.view;
        if (v.step === 'place') {
            if (v.legal.places.includes(pt)) return this.act({ type: 'place', to: pt });
            return this.refuse('駒のある点には置けません');
        }
        const { moves } = v.legal;
        const mine = colorOf(v.current, v.firstSeat);
        if (this.selected !== null && moves.some(m => m.from === this.selected && m.to === pt)) {
            return this.act({ type: 'move', from: this.selected, to: pt });
        }
        if (v.board[pt] === mine) {
            if (!moves.some(m => m.from === pt)) return this.refuse('その駒は動かせません');
            this.selected = this.selected === pt ? null : pt;
            this.hint = null;
            music.play('select');
            this.render();
            return undefined;
        }
        const hadSelected = this.selected !== null;
        if (hadSelected) {
            this.selected = null;
            this.render();
        }
        return this.refuse(v.board[pt] ? '動かせるのは自分の駒だけです' : !hadSelected ? '先に、動かす駒を選んでください' : '線でつながった隣の空いている点へだけ動かせます');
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
        const { mode, level, color, pieces } = this.settings;
        const mark = (selector, value) => document.querySelectorAll(`${selector} button`).forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === String(value))));
        mark('#mode', mode);
        mark('#cpu-level', level);
        mark('#color', color);
        mark('#pieces', pieces);
        // くわしい設定をたたんだままでも、いつもと違う選びが分かるようにする
        $('#more-note').textContent = pieces === PIECES_THREE ? '：駒3個' : '';
        document.querySelectorAll('.cpu-only').forEach(el => el.classList.toggle('off', mode !== 'cpu'));
    }

    // 実際の盤の上に、白が斜めに3つ並んだ場面を描く（1・5・9。黒は 2・3・4・6）
    renderTitleArt() {
        const lit = [0, 4, 8];
        const pieces = { 0: 1, 4: 1, 8: 1, 1: 2, 2: 2, 3: 2, 5: 2 };
        $('#title-art').innerHTML = miniBoard({ pieces, marks: Object.fromEntries(lit.map(pt => [pt, 'win'])), lit, cls: 'big' });
    }

    renderHelp() {
        $('#help-body').innerHTML = `
            <h3 data-tab="目的">目的</h3>
            <p>西アフリカ・ガーナに伝わる、3×3 の盤のゲームで、<b>自分の駒を3つ、一直線に並べた</b>ほうが勝ちです。盤には、縦3本・横3本の線の交点が9つあります。各自${PIECES}個の駒を持ちます。</p>
            ${pic('board')}
            <h3 data-tab="置く">置く</h3>
            <p>白が先手です。はじめは、盤が空っぽです。交互に1つずつ、<b>空いている点に駒を置きます</b>。2人とも${PIECES}個、合わせて8個を置きます。置き終えるまで、置いた駒は動かせません。</p>
            ${pic('place')}
            <h3 data-tab="置く">並べて勝つ</h3>
            <p>縦・横・斜めのどれでも、自分の駒を3つ並べたら、その場で勝ちです。置いている途中でも、動かしている途中でも同じです。斜めの線は、<b>四隅どうしを中央で結ぶ2本</b>だけです。</p>
            ${pic('win')}
            <h3 data-tab="動かす">動かす</h3>
            <p>8個を置き終えても決まらなかったら、駒を動かします。白の番から、交互に、自分の駒を<b>線でつながった隣の空いている点</b>へ1つ動かします。跳び越えることはできません。盤に空きは1つだけなので、動かせる駒はわずかです。</p>
            ${pic('step')}
            <h3 data-tab="動かす">線のつながり</h3>
            <p>隣へ動けるのは、縦と横の線でつながった点と、斜めの線でつながった四隅と中央の間です。辺の真ん中の点（2・4・6・8）には、斜めの線がありません。</p>
            ${pic('link')}
            <h3 data-tab="勝ち">負けと引き分け</h3>
            <p>動かす番になって、動かせる駒が1つもなければ負けです。同じ局面（手番も同じ）が3回出たときは、引き分けです。同じ局面が2回目になると、案内で知らせます。</p>
            ${pic('blocked')}
            ${pic('draw')}
            <h3 data-tab="操作">操作</h3>
            <p>駒を置くときは、光っている空き点を押します。動かすときは、光っている駒を押すと、行き先の点が光ります。行き先を押すと動きます。</p>
            <p>終局のあとは、対局者の欄の両側の ‹ ›で、手順を1手ずつ見返せます（オンラインで途中からつないだときは、つないだ所から）。</p>
            <p>画面の上の案内が、今することを知らせます。電球で、おすすめの手を出せます。矢印で、1手戻せます（CPU 戦では、あなたの番とそのあとの CPU の番を戻します）。</p>
            <h3 data-tab="操作">CPU の強さ</h3>
            <p>やさしい・ふつう・つよいの3つ。やさしいは、ほぼでたらめに打ちますが、1手で3つ並べて勝てるときは勝ちます。ふつうは、2手先まで読んで、すぐの負けは防ぎますが、二重の狙いは見えません。つよいは、盤の形をすべて読み切ります。</p>
            <p>この盤は、完全に読むと<b>先手が必ず勝てる</b>ゲームです。つよいは、先手なら負けません。後手のときは、先手がまちがえるのを待って、できるだけ長く粘ります。</p>
            <h3 data-tab="勝ち">先手と後手</h3>
            <p>先手が勝てるのは、<b>はじめの1手を中央（5）に置いたとき</b>だけです。中央以外に置くと、後手が正しく打てば、先手が負けます。中央は、斜めを含む4本の並びに入る、いちばん強い点です。</p>
            <p>先手で中央に置いたのに負けたときは、そのあとの手がまちがっています。中央に置いただけでは勝ちが決まらず、勝つには、あと10手ほど正しく打ち続ける必要があります。</p>
            <p>先手の有利をなくしたいときは、くわしい設定（オンラインは部屋の設定）の「駒の数」で<b>3個（タパタン）</b>を選びます。各自${PIECES_THREE}個で、<b>先手の最初の1手は中央に置けません</b>。ほかの決まりは同じで、おたがいが正しく打てば引き分けになります。</p>
            ${pic('three')}`;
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
        this.renderBoard(view);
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
        // 名前は CPU 戦（あなた／CPU）とオンライン対戦のときに出す。同じ端末で2人で遊ぶときは駒の色で分かる
        const named = view.players.some(p => p.isCPU) || Boolean(this.controller?.isOnline);
        $('#players').innerHTML = [0, 1].map(seat => {
            const active = !view.over && view.current === seat;
            const thinking = active && view.players[seat].isCPU;
            const won = view.over && view.winner === seat;
            // オンラインでは、自分の欄がどれか分かるようにする（観戦は you が null）
            const mine = Boolean(this.controller?.isOnline) && view.you === seat;
            const color = colorOf(seat, view.firstSeat);
            const name = named ? `<span class="name">${mine ? 'あなた・' : ''}${escapeHtml(this.nameOf(seat))}</span>` : '';
            const on = view.board.filter(s => s === color).length;
            const hand = view.step === 'place' ? `手持ち ${piecesOf(view.three) - on}` : `盤の上 ${on}`;
            return `<div class="player ${active ? 'active' : ''} ${thinking ? 'thinking' : ''} ${won ? 'won' : ''}" data-seat="${seat}">
                ${stoneSvg(color)}
                <span class="detail"><span class="stock">${COLOR_NAME[color]}${seat === view.firstSeat ? '（先手）' : '（後手）'}</span><span class="stock hand">${hand}</span>${name}</span></div>`;
        }).join('');
    }

    // 画面の上の案内文：今することを1行で
    renderGuide(view) {
        const el = $('#guide');
        if (view.over || !view.step) {
            el.innerHTML = '';
            return;
        }
        let text;
        if (this.myTurn()) text = view.step === 'place' ? '駒を置く点を選んでください' : this.selected === null ? '動かす駒を選んでください' : '行き先の点を選んでください';
        else {
            const who = view.players[view.current];
            text = who.isCPU ? 'CPU が考えています' : `${escapeHtml(who.name)}の番です`;
        }
        // 引き分けが近いときは、下の行で知らせる
        const notice = drawNotice(view);
        const msg = notice ? `<span class="main">${text}</span><span class="warn">${notice}</span>` : text;
        el.innerHTML = view.step === 'place'
            ? `<span class="step-badge s-place">置く</span><span class="msg">${msg}</span>`
            : `<span class="step-badge s-move">動かす</span><span class="msg">${msg}</span>`;
    }

    renderBoard(view) {
        view = this.review.apply(view);   // 見返しの間は、過去の局面
        const myTurn = this.myTurn();
        const mine = colorOf(view.current, view.firstSeat);
        const { moves } = view.legal;
        const sel = this.selected;
        const movable = new Set(moves.map(m => m.from));
        const dest = new Set(moves.filter(m => m.from === sel).map(m => m.to));
        const hint = this.hint;
        const hintPts = new Set();
        if (hint) { if (hint.type === 'move') hintPts.add(hint.from); hintPts.add(hint.to); }
        const places = new Set(view.step === 'place' ? view.legal.places : []);
        const winPts = new Set(view.winLine ?? []);
        const anim = this.anim;
        const lastPt = view.lastMove ? view.lastMove.to : null;

        const buttons = [];
        for (let pt = 0; pt < CELLS; pt++) {
            const s = view.board[pt];
            const { x, y } = ptPos(pt);
            const classes = ['pt'];
            let inner = '';
            let aria = `${ptName(pt)}（${s ? `${COLOR_NAME[s]}の駒` : '空き'}）`;
            if (s) {
                const cls = [];
                let style = '';
                if (anim?.place?.to === pt) cls.push('drop');
                if (anim?.move?.to === pt) {
                    cls.push('slide');
                    const from = POSITIONS[anim.move.from];
                    // 1マス（盤の幅の 1/5）を 1 とした、もとの点との差
                    style = ` style="--dx:${((from.x - x) / 20).toFixed(3)};--dy:${((from.y - y) / 20).toFixed(3)}"`;
                }
                inner += `<span class="piece ${cls.join(' ')}"${style}>${stoneSvg(s)}${lastPt === pt ? '<span class="last"></span>' : ''}</span>`;
                if (myTurn && s === mine && movable.has(pt)) classes.push('movable');
                if (pt === sel) classes.push('selected');
                if (winPts.has(pt)) classes.push('win');
            } else if (myTurn && (dest.has(pt) || places.has(pt))) {
                inner += '<span class="target"></span>';
                aria += places.has(pt) ? '（置ける）' : '（動かせる）';
            }
            if (hintPts.has(pt)) {
                classes.push('recommended');
                inner += '<span class="rec" aria-hidden="true">★</span>';
            }
            buttons.push(`<button type="button" class="${classes.join(' ')}" data-pt="${pt}" style="left:${x}%;top:${y}%" aria-label="${aria}">${inner}</button>`);
        }
        $('#board').innerHTML = `${boardSvg({ lit: view.winLine })}${buttons.join('')}`;
        $('#board').classList.toggle('mine', myTurn);
        this.anim = null;
    }

    // ---- 出来事の演出 ----

    playEvents(view, prev) {
        const fresh = view.events.filter(e => e.seq > this.lastSeq);
        // 待ったで最初まで戻すと events が空になるので 0 に戻す（オンラインは待ったがないので、前の番号を残す）
        this.lastSeq = view.events.at(-1)?.seq ?? (this.controller?.isOnline ? this.lastSeq : 0);
        if (!prev || !fresh.length) return;
        const twoPlayers = this.hotseat(view);
        const anim = {};
        let hold = 0;
        fresh.forEach(e => {
            if (e.type === 'place') {
                anim.place = { to: e.to };
                hold = Math.max(hold, SLIDE_MS);
            }
            if (e.type === 'move') {
                anim.move = { from: e.from, to: e.to };
                hold = Math.max(hold, SLIDE_MS + 120);
            }
        });
        if (!reduceMotion()) {
            this.anim = anim;
            if (hold) Motion.hold(hold);
        }
        // 音：終わったら勝ち負け。そのほかは動かす音（CPU の手のあとの自分の番は、番を知らせる音）
        const last = fresh.at(-1);
        if (view.over && !prev.over) {
            music.play(view.winner === null ? 'notify' : twoPlayers || view.winner === view.you ? 'win' : 'lose');
            this.recordLocalResult(view);
        } else if (!twoPlayers && last.seat !== view.you && this.myTurn()) music.play('turn');
        else music.play('place');
    }

    // ---- ダイアログ ----

    showResult() {
        const v = this.view;
        if (!v || !v.over) return;
        this.resultShown = true;
        const twoPlayers = this.hotseat(v);
        const title = v.winner === null ? '引き分け'
            : twoPlayers ? `${COLOR_NAME[colorOf(v.winner, v.firstSeat)]}の勝ち`
                : v.winner === v.you ? 'あなたの勝ち' : this.controller?.isOnline ? `${this.nameOf(v.winner)}の勝ち` : 'CPU の勝ち';
        $('#result-title').textContent = title;
        const loser = v.winner === null ? null : this.nameOf(1 - v.winner);
        const winner = v.winner === null ? null : this.nameOf(v.winner);
        const reason = (REASON_TEXT[v.reason] ?? (() => ''))(escapeHtml(winner ?? ''), escapeHtml(loser ?? ''));
        $('#result-text').innerHTML = `<small>${reason}</small>`;
        $('#result').showModal();
    }

    // ---- ヒント ----

    // おすすめの手に印を付ける（画面だけ。記録には入れず、自分が打ったら消す）。置く手なら置く点に、動かす手なら、動かす駒を選んで行き先に印を付ける
    showHint() {
        const command = this.myTurn() ? this.controller?.hint() : null;
        if (!command) return this.toast('いまはあなたの番ではありません');
        this.hint = command;
        this.selected = command.type === 'move' ? command.from : null;
        music.play('select');
        this.render();
        const where = command.type === 'place' ? `${ptName(command.to)}に置く` : `${ptName(command.from)}→${ptName(command.to)}`;
        return this.toast(`おすすめ：${where}`);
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
