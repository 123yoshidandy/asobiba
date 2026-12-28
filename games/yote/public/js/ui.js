/**
 * 画面（タイトル・ゲーム・終わり・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 * - 手番：手持ちが残っていれば、空きマスに置ける（空きマスに小さな印）。自分の駒を押すと、歩ける先・跳べる先のマスが光る（跳べる先は強い光）。行き先を押すと動く
 * - 跳んだあと：相手の駒を跳び越して取り、続けてボーナスで取る駒（盤の上の相手の駒）に✕が付く。押して取る（盤の上になければ、手持ちから自動で1つ取る）
 * - 手順は、画面の上の案内文（札付き）で知らせる
 */

import { COORDS, CELLS, PIECES, colorOf, ptName, ptOf } from './rules.js';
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
import { withClockUI, clockSetting } from './clock-ui.js';
import { FISCHER_PRESETS } from './clock-kit.js';

mountLevelNote(globalThis.document?.querySelector?.('#cpu-level'));

const GAME = 'yote';

const SETTINGS_KEY = 'yote.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const RESULT_DELAY_MS = 1100;
const SLIDE_MS = 320;
const STEP_NAMES = { act: '指す', remove: 'ボーナス' };
const REASON_TEXT = {
    pieces: (name) => `${name}の駒がなくなりました`,
    blocked: (name) => `${name}は置くことも動かすこともできなくなりました`,
    repeat: () => '同じ局面が3回続きました',
    limit: () => '駒を取らないまま手が続きました'
};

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

class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.hint = null;       // ヒントの操作（画面だけ。記録には入れない）
        this.selected = null;   // 動かすために選んだ駒の点
        this.view = null;
        this.lastSeq = 0;
        this.anim = null;       // 直前の出来事の演出 { place, move: { to, from }, removed: [{ pt, color }] }
        this.resultTimer = null;
        this.resultShown = false;
        // 終局のあとの見返し（盤と欄を描くのに使う、手で変わる項目）
        this.review = createReview({ fields: ['board', 'current', 'phase', 'ply', 'lastMove', 'winner', 'hands', 'on', 'totals', 'step'] });
        $('#symbols').innerHTML = symbolsSvg();
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）。2人で、足りない席は CPU
        this.online = new NetplayLobby({
            title: 'ヨテ',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 750,
            minPlayers: 2,
            maxPlayers: 2,
            settings: [clockSetting(FISCHER_PRESETS), cpuLevelSetting()],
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
        const { mode, level, color } = this.settings;
        const players = mode === 'two'
            ? [{ name: '白', isCPU: false }, { name: '黒', isCPU: false }]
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

    // マスを押したとき：自分の駒なら選ぶ。選んだ駒の行き先なら動かす。空きマスなら置く
    onPoint(pt) {
        if (!this.myTurn()) return;
        const v = this.view;
        const { place, moves, remove } = v.legal;
        const mine = colorOf(v.current, v.firstSeat);
        if (v.step === 'remove') {
            if (remove.includes(pt)) return this.act({ type: 'remove', pt });
            return this.refuse('取る駒を、相手の駒から選んでください');
        }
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
        if (!v.board[pt] && this.selected === null && place.includes(pt)) return this.act({ type: 'place', pt });
        if (this.selected !== null) {
            // 選んだ駒の行き先でないマスを押したら、選びを外す（うっかり置かないように）
            this.selected = null;
            this.render();
            return undefined;
        }
        if (!v.board[pt]) return this.refuse('手持ちがないので置けません。駒を動かしてください');
        return this.refuse('動かせるのは自分の駒だけです');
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
        const { mode, level, color } = this.settings;
        const mark = (selector, value) => document.querySelectorAll(`${selector} button`).forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === String(value))));
        mark('#mode', mode);
        mark('#cpu-level', level);
        mark('#color', color);
        document.querySelectorAll('.cpu-only').forEach(el => el.classList.toggle('off', mode !== 'cpu'));
    }

    // 実際の盤の上に、跳ぶ一歩手前を描く（白が c3 から d3 の黒を跳び越して e3 へ着く）
    renderTitleArt() {
        const pieces = { [ptOf('c3')]: 1, [ptOf('d3')]: 2, [ptOf('b2')]: 1, [ptOf('b4')]: 2, [ptOf('e5')]: 2, [ptOf('f2')]: 1, [ptOf('a5')]: 1, [ptOf('d1')]: 2 };
        $('#title-art').innerHTML = miniBoard({ pieces, marks: { [ptOf('c3')]: 'from', [ptOf('e3')]: 'capture' }, cls: 'big' });
    }

    renderHelp() {
        $('#help-body').innerHTML = `
            <h3 data-tab="目的">目的</h3>
            <p>6列×5行の盤で、各自${PIECES}個の駒を使い、相手の駒（盤の上と手持ちの全部）を取りつくせば勝ちです。最初の盤は空っぽで、駒は全部、手元（手持ち）にあります。</p>
            ${pic('board')}
            <h3 data-tab="指し方">手番にできること</h3>
            <p>自分の番には、次のどれか1つをします。白が先手です。</p>
            <p>(1) 手持ちの駒を1つ、盤の空きマスに置く。(2) 自分の駒を、縦か横に隣の空きマスへ1つ歩かせる。(3) 隣の相手の駒を跳び越して、そのすぐ先の空きマスに着く（跳び越された駒を取る）。</p>
            ${pic('place')}
            <h3 data-tab="指し方">歩く</h3>
            <p>駒は、縦か横に1マス、空いているマスへ歩けます。ななめには動けません。置く前でも、置いたあとでも、いつでも歩けます。</p>
            ${pic('step')}
            <h3 data-tab="取る">跳ぶ</h3>
            <p>縦か横に隣り合う相手の駒の、すぐ先のマスが空いているときは、その駒を跳び越して先のマスに着けます。跳び越された駒は取り除かれます。跳ぶのは1回だけで、続けて跳ぶことはできません。</p>
            ${pic('jump')}
            <h3 data-tab="取る">ボーナス</h3>
            <p>跳んだら、さらに相手の駒をもう1つ取り除きます。盤の上にまだ相手の駒があれば、そのどれかを選んで取ります（✕の付いた駒を押します）。選ぶ駒は、どこにあってもかまいません。</p>
            ${pic('bonus')}
            <h3 data-tab="取る">盤の上に駒がないとき</h3>
            <p>跳んだあと、盤の上に相手の駒がもう残っていなければ、相手の手持ちから1つ取り除きます（自動で取ります）。</p>
            ${pic('hand')}
            <h3 data-tab="終わり">終わり</h3>
            <p>相手の駒（盤の上と手持ちの合計）がなくなったら勝ちです。相手の番で、置くことも動かすこともできなくなったときも勝ちです。同じ局面が3回出たとき、または駒を取らず、置きもしないまま200手（両者の合計）続いたときは、引き分けです。同じ局面が2回目になったときと、手数の上限が近いときは、案内で知らせます。</p>
            ${pic('blocked')}
            <h3 data-tab="操作">操作</h3>
            <p>置くときは、空きマスを押します。動かすときは、動かす駒を押してから、行き先のマスを押します。跳べる先は強く光ります。跳んだあとは、✕の付いた駒を押して取ります。</p>
            <p>終局のあとは、対局者の欄の両側の ‹ ›で、手順を1手ずつ見返せます（オンラインで途中からつないだときは、つないだ所から）。</p>
            <p>画面の上の案内が、今することを知らせます。電球で、おすすめの手を出せます。矢印で、1手戻せます（CPU 戦では、あなたの番とそのあとの CPU の番を戻します）。</p>
            <h3 data-tab="操作">CPU の強さ</h3>
            <p>やさしい・ふつう・つよいの3つ。やさしいは、ほぼでたらめに打ちますが、跳べるときは跳びます。強いほど、先の手まで読みます。ふつうは、ときどき見落とします。</p>`;
    }

    // ---- ゲーム画面 ----

    render() {
        if (!this.controller) return;
        const view = this.controller.getView();
        const prev = this.view;
        this.view = view;
        if (!this.myTurn() || view.step !== 'act') this.selected = null;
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
            const name = named ? `<span class="name">${mine ? 'あなた・' : ''}${escapeHtml(this.nameOf(seat))}</span>` : '';
            return `<div class="player ${active ? 'active' : ''} ${thinking ? 'thinking' : ''} ${won ? 'won' : ''}" data-seat="${seat}">
                ${stoneSvg(colorOf(seat, view.firstSeat))}<span class="count">${view.totals[seat]}</span>
                <span class="detail"><span class="stock">盤 ${view.on[seat]}・手持ち ${view.hands[seat]}</span>${name}</span></div>`;
        }).join('');
    }

    // 画面の上の案内文：今の段階の札と、することを1行で
    renderGuide(view) {
        const el = $('#guide');
        if (view.over || !view.step) {
            el.innerHTML = '';
            return;
        }
        let text;
        if (this.myTurn()) {
            if (view.step === 'remove') text = '跳びました！ボーナスで取る駒を選んでください';
            else if (this.selected !== null) text = '行き先のマスを選んでください';
            else if (view.hands[view.current] > 0) text = `置くか、駒を動かしてください（手持ち ${view.hands[view.current]}）`;
            else text = '動かす駒を選んでください';
        } else {
            const who = view.players[view.current];
            text = who.isCPU ? 'CPU が考えています' : `${escapeHtml(who.name)}の番です`;
        }
        // 引き分けが近いときは、下の行で知らせる
        const notice = drawNotice(view);
        const msg = notice ? `<span class="main">${text}</span><span class="warn">${notice}</span>` : text;
        el.innerHTML = `<span class="step-badge s-${view.step}">${STEP_NAMES[view.step]}</span><span class="msg">${msg}</span>`;
    }

    renderBoard(view) {
        view = this.review.apply(view);   // 見返しの間は、過去の局面
        const myTurn = this.myTurn();
        const mine = colorOf(view.current, view.firstSeat);
        const { place, moves, remove } = view.legal;
        const placeSet = new Set(place);
        const removeSet = new Set(remove);
        const sel = this.selected;
        const fromJump = new Map();
        moves.forEach(m => fromJump.set(m.from, fromJump.get(m.from) || m.over !== null));
        const dest = new Map(moves.filter(m => m.from === sel).map(m => [m.to, m.over !== null]));
        const hint = this.hint;
        const hintPts = new Set();
        if (hint?.type === 'move') { hintPts.add(hint.from); hintPts.add(hint.to); } else if (hint) hintPts.add(hint.pt);
        const anim = this.anim;
        const last = view.lastMove;
        const lastPt = last ? (last.type === 'move' ? last.to : last.pt) : null;

        const buttons = [];
        for (let pt = 0; pt < CELLS; pt++) {
            const s = view.board[pt];
            const { x, y } = ptPos(pt);
            const classes = ['pt'];
            let inner = '';
            let aria = `${ptName(pt)}（${s ? `${COLOR_NAME[s]}の駒` : '空き'}）`;
            const ghost = anim?.removed?.find(r => r.pt === pt);
            if (s) {
                const cls = [];
                let style = '';
                if (anim?.place === pt) cls.push('drop');
                else if (anim?.move?.to === pt) {
                    cls.push('slide');
                    const [fx, fy] = COORDS[anim.move.from];
                    const [tx, ty] = COORDS[pt];
                    style = ` style="--dx:${fx - tx};--dy:${fy - ty}"`;
                }
                inner += `<span class="piece ${cls.join(' ')}"${style}>${stoneSvg(s)}${lastPt === pt ? '<span class="last"></span>' : ''}</span>`;
                if (myTurn && view.step === 'act' && s === mine && fromJump.has(pt)) classes.push(fromJump.get(pt) ? 'movable capturable' : 'movable');
                if (pt === sel) classes.push('selected');
                if (myTurn && view.step === 'remove' && removeSet.has(pt)) {
                    classes.push('removable');
                    inner += '<span class="pic-x" aria-hidden="true">✕</span>';
                    aria += '（取れる）';
                }
            } else {
                if (ghost) inner += `<span class="piece ghost">${stoneSvg(ghost.color)}</span>`;
                const isPlace = myTurn && view.step === 'act' && sel === null && placeSet.has(pt);
                const isDest = myTurn && dest.has(pt);
                if (isPlace || isDest) {
                    const jump = isDest && dest.get(pt);
                    inner += `<span class="target${jump ? ' cap' : isDest ? '' : ' soft'}"></span>`;
                    aria += jump ? '（跳んで着ける）' : isDest ? '（歩ける）' : '（置ける）';
                }
            }
            if (hintPts.has(pt)) {
                classes.push('recommended');
                inner += '<span class="rec" aria-hidden="true">★</span>';
            }
            buttons.push(`<button type="button" class="${classes.join(' ')}" data-pt="${pt}" style="left:${x}%;top:${y}%" aria-label="${aria}">${inner}</button>`);
        }
        $('#board').innerHTML = `${boardSvg()}${buttons.join('')}`;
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
                anim.place = e.pt;
                hold = Math.max(hold, 360);
            } else if (e.type === 'move') {
                anim.move = { from: e.from, to: e.to };
                hold = Math.max(hold, SLIDE_MS + 120);
                // 跳び越された駒は、消える
                if (e.over !== null) (anim.removed ??= []).push({ pt: e.over, color: e.color });
            } else if (e.type === 'remove') {
                (anim.removed ??= []).push({ pt: e.pt, color: e.color });
                hold = Math.max(hold, 480);
            }
        });
        if (!reduceMotion()) {
            this.anim = anim;
            if (hold) Motion.hold(hold);
        }
        // 音：終わったら勝ち負け。ボーナスで取る音、跳んだ音、そのほかは置く音（CPU の手のあとの自分の番は、番を知らせる音）
        const last = fresh.at(-1);
        const jumped = fresh.some(e => e.type === 'move' && e.over !== null);
        if (view.over && !prev.over) {
            music.play(view.winner === null ? 'notify' : twoPlayers || view.winner === view.you ? 'win' : 'lose');
            this.recordLocalResult(view);
        } else if (last.type === 'remove' || last.type === 'removeHand') music.play('capture');
        else if (jumped) music.play('gain');
        else if (!twoPlayers && last.seat !== view.you && this.myTurn()) music.play('turn');
        else music.play('place');
        // 手持ちからのボーナスは盤に何も出ないので、だれの手持ちから取ったかを知らせる
        const taken = fresh.find(e => e.type === 'removeHand');
        if (taken) {
            const who = (seat) => twoPlayers ? COLOR_NAME[colorOf(seat, view.firstSeat)] : seat === view.you ? 'あなた' : this.nameOf(seat);
            this.toast(`${who(taken.seat)}が、${who(taken.victim)}の手持ちからも1つ取りました`);
        }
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
        const reason = (REASON_TEXT[v.reason] ?? (() => ''))(escapeHtml(loser ?? ''));
        const score = (seat) => `<span class="score">${stoneSvg(colorOf(seat, v.firstSeat))}${v.totals[seat]}</span>`;
        $('#result-text').innerHTML = `${score(0)}${score(1)}<small>${reason}</small>`;
        $('#result').showModal();
    }

    // ---- ヒント ----

    // おすすめの手に印を付ける（画面だけ。記録には入れず、自分が打ったら消す）。動かす手なら、動かす駒を選んで行き先を見せる
    showHint() {
        const command = this.myTurn() ? this.controller?.hint() : null;
        if (!command) return this.toast('いまはあなたの番ではありません');
        this.hint = command;
        this.selected = command.type === 'move' ? command.from : null;
        music.play('select');
        this.render();
        const where = command.type === 'move' ? `${ptName(command.from)}→${ptName(command.to)}` : ptName(command.pt);
        return this.toast(`おすすめ：${where}${command.type === 'remove' ? '（ボーナスで取る）' : ''}`);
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
export default withClockUI(UI, { game: 'yote', notify: () => music.play('notify') });
