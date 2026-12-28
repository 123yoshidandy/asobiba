/**
 * 画面（タイトル・ゲーム・終わり・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 * - 置く段階：置けるマス（中央以外の空き）が光る。押すと置く
 * - 動かす段階：動かせる駒が光る。駒を押すと、行き先のマス（縦横の隣の空き）が光る。行き先を押すと動く。取ったら、同じ駒で続けて動かす（その駒が選ばれたままになる）
 * - 動かせる駒がないときは、取り除ける相手の駒が光る。押すと取り除き、そのあと同じ人が動かす
 * - 取られた駒は、消える動きを見せる
 * - 手順は、画面の上の案内文（置く・動かすの札付き）で知らせる
 */

import { COORDS, CELLS, CENTER, PIECES, NEIGHBORS, colorOf, ptName, ptOf } from './rules.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { normalizeLevel } from './cpu-player.js';
import { MAX_MOVE_TURNS } from './game.js';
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

const GAME = 'seega';

const SETTINGS_KEY = 'seega.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const RESULT_DELAY_MS = 1100;
const SLIDE_MS = 320;
const STEP_NAMES = { place: '置く', move: '動かす', remove: '取り除く' };
const REASON_TEXT = {
    captured: (name) => `${name}の駒を全部取りました`,
    repeat: () => '同じ局面が3回続きました',
    limit: () => '決着がつかないまま手が続きました'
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
        this.selected = null;   // 動かす段階で選んだ駒の点
        this.view = null;
        this.lastSeq = 0;
        this.anim = null;       // 直前の出来事の演出 { place, move: { to, from }, captured: [{ pt, color }] }
        this.resultTimer = null;
        this.resultShown = false;
        // 終局のあとの見返し（盤と欄を描くのに使う、手で変わる項目）
        this.review = createReview({ fields: ['board', 'current', 'phase', 'ply', 'lastMove', 'winner', 'hands', 'on', 'step', 'chain'] });
        $('#symbols').innerHTML = symbolsSvg();
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）。2人で、足りない席は CPU
        this.online = new NetplayLobby({
            title: 'セーガ',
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

    // マスを押したとき：段階（置く・動かす）で意味が変わる
    onPoint(pt) {
        if (!this.myTurn()) return;
        const v = this.view;
        const { place, moves, remove } = v.legal;
        const mine = colorOf(v.current, v.firstSeat);
        if (v.step === 'remove') {
            if (remove.some(m => m.pt === pt)) return this.act({ type: 'remove', pt });
            return this.refuse('動かせる駒がないので、光っている相手の駒を1つ取り除きます');
        }
        if (v.step === 'place') {
            if (place.some(m => m.pt === pt)) return this.act({ type: 'place', pt });
            return this.refuse(pt === CENTER ? '中央は置く間は空けておきます' : 'そこには置けません');
        }
        // 動かす段階：選んだ駒の行き先なら動かす。自分の駒なら選び直す
        if (this.selected !== null && moves.some(m => m.from === this.selected && m.to === pt)) {
            return this.act({ type: 'move', from: this.selected, to: pt });
        }
        if (v.chain !== null && pt !== v.chain && v.board[pt] === mine) return this.refuse('取ったあとは、同じ駒で続けて動かします');
        if (v.board[pt] === mine) {
            if (!moves.some(m => m.from === pt)) return this.refuse('その駒は動かせません');
            this.selected = this.selected === pt ? null : pt;
            this.hint = null;
            music.play('select');
            this.render();
            return undefined;
        }
        if (this.selected !== null) {
            this.selected = null;
            this.render();
        }
        if (v.board[pt]) return this.refuse('動かせるのは自分の駒だけです');
        // 続けて動かすときは、隣の空きでも、取れなければ動かせない
        if (v.chain !== null && NEIGHBORS[v.chain].includes(pt)) return this.refuse('続けて動かせるのは、相手の駒を取れるマスだけです');
        return this.refuse('縦か横の隣のマスへだけ動かせます');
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

    // 実際の盤の上に、あと1手で取れる形を描く（白が c2 を c3 へ動かせば、b3 の黒をはさんで取れる）
    renderTitleArt() {
        const pieces = { [ptOf('a3')]: 1, [ptOf('c2')]: 1, [ptOf('a1')]: 1, [ptOf('e4')]: 1, [ptOf('b3')]: 2, [ptOf('d4')]: 2, [ptOf('e1')]: 2, [ptOf('b5')]: 2 };
        $('#title-art').innerHTML = miniBoard({ pieces, marks: { [ptOf('c2')]: 'from', [ptOf('c3')]: 'target', [ptOf('b3')]: 'cap' }, cls: 'big' });
    }

    renderHelp() {
        $('#help-body').innerHTML = `
            <h3 data-tab="目的">目的</h3>
            <p>5列×5行の盤で、各自${PIECES}個の駒を使います。相手の駒を縦か横の直線ではさんで取り、相手の駒を全部取れば勝ちです。</p>
            ${pic('board')}
            <h3 data-tab="置く">置く</h3>
            <p>盤は最初は空っぽです。交互に1つずつ、空いているマスに駒を置きます。ただし、中央のマスには置けません。${PIECES}個ずつ、24個を置き終えると、中央だけが空きます。白が先手です。置いている間は、駒を動かせません。</p>
            ${pic('place')}
            <h3 data-tab="動かす">動かす</h3>
            <p>置き終えたら、最後に置いた側の相手（先手）から、交互に、自分の駒を1つ、隣のマスへ1つ動かします。縦か横の隣だけで、ななめには動けません。行き先は、空いているマスだけです。</p>
            ${pic('move')}
            <h3 data-tab="動かす">動かせないとき</h3>
            <p>自分の番で、動かせる駒が1つもないときは、相手の駒を1つ取り除きます（自分の駒の隣にある駒から選びます）。そのあと、同じ人が駒を動かします。置き終えた直後に、先手の駒が中央の隣になく動かせないときも、同じです。</p>
            ${pic('stuck')}
            <h3 data-tab="取る">取る</h3>
            <p>駒を動かして、相手の駒を、縦か横の直線で自分の駒2つではさむと、その駒を取れます。取った駒は、盤から取り除きます。</p>
            ${pic('capture')}
            <h3 data-tab="取る">同時に取る</h3>
            <p>いくつかの向きで同時にはさめたら、まとめて取れます。</p>
            ${pic('double')}
            <h3 data-tab="取る">続けて動かす</h3>
            <p>取ったあと、同じ駒でさらに相手の駒を取れるなら、続けて動かします（取れる手の中から選びます）。取れる手がなくなったら、相手の番です。</p>
            ${pic('chain')}
            <h3 data-tab="取る">取られない動き</h3>
            <p>自分から相手の駒2つの間に動いて入っても、取られません。取られるのは、相手が動かして、自分の駒をはさんだときだけです。</p>
            ${pic('safe')}
            <h3 data-tab="勝ち">勝ち</h3>
            <p>相手の駒を全部取ったら勝ちです。駒が多いほうが有利なので、続けて取って、数の差を広げていきましょう。</p>
            ${pic('win')}
            <h3 data-tab="引き分け">引き分け</h3>
            <p>動かす段階で、同じ局面（手番も同じ）が3回出たときは、引き分けです。決着がつかないまま、動かす番が${MAX_MOVE_TURNS}番続いたときも、引き分けです。同じ局面が2回目になったときと、手数の上限が近いときは、案内で知らせます。</p>
            ${pic('draw')}
            <h3 data-tab="操作">操作</h3>
            <p>光っているマスを押すと、置けます。動かす段階では、動かす駒を押してから、行き先のマスを押します。取ったあとは、同じ駒が選ばれたままなので、行き先のマスを押します。</p>
            <p>終局のあとは、対局者の欄の両側の ‹ ›で、手順を1手ずつ見返せます（オンラインで途中からつないだときは、つないだ所から）。</p>
            <p>画面の上の案内が、今することを知らせます。電球で、おすすめの手を出せます。矢印で、1手戻せます（CPU 戦では、あなたの番とそのあとの CPU の番を戻します）。</p>
            <h3 data-tab="操作">CPU の強さ</h3>
            <p>やさしい・ふつう・つよいの3つ。やさしいは、ほぼでたらめに打ちますが、勝てるときは勝ちます。強いほど、先の手まで読みます。ふつうは、ときどき見落とします。</p>`;
    }

    // ---- ゲーム画面 ----

    render() {
        if (!this.controller) return;
        const view = this.controller.getView();
        const prev = this.view;
        this.view = view;
        if (!this.myTurn() || view.step !== 'move') this.selected = null;
        else if (view.chain !== null) this.selected = view.chain; // 取ったあとは、同じ駒で続ける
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
                ${stoneSvg(colorOf(seat, view.firstSeat))}
                <span class="detail"><span class="stock">手持ち ${view.hands[seat]}・盤 ${view.on[seat]}</span>${name}</span></div>`;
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
            if (view.step === 'place') text = `置くマスを選びます（手持ち${view.hands[view.current]}・中央以外）`;
            else if (view.step === 'remove') text = '動けません。光る駒を1つ取り除きます';
            else if (view.chain !== null) text = '続けて取れます。行き先を選んでください';
            else if (this.selected === null) text = '動かす駒を選んでください';
            else text = '行き先のマスを選んでください';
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
        const removeSet = new Set(remove.map(m => m.pt));
        const placeSet = new Set(place.map(m => m.pt));
        const sel = this.selected;
        const movable = new Set(moves.map(m => m.from));
        const dest = new Set(moves.filter(m => m.from === sel).map(m => m.to));
        const hint = this.hint;
        const hintPts = new Set();
        if (hint?.type === 'move') { hintPts.add(hint.from); hintPts.add(hint.to); } else if (hint) hintPts.add(hint.pt); // 置く手と、取り除く手は pt
        const anim = this.anim;
        const last = view.lastMove;
        const lastPt = last && last.type !== 'remove' ? (last.type === 'move' ? last.to : last.pt) : null;

        const ghosts = new Map((anim?.captured ?? []).map(c => [c.pt, c.color]));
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
                if (anim?.place === pt) cls.push('drop');
                else if (anim?.move?.to === pt) {
                    cls.push('slide');
                    const [fx, fy] = COORDS[anim.move.from];
                    const [tx, ty] = COORDS[pt];
                    style = ` style="--dx:${fx - tx};--dy:${fy - ty}"`;
                }
                inner += `<span class="piece ${cls.join(' ')}"${style}>${stoneSvg(s)}${lastPt === pt ? '<span class="last"></span>' : ''}</span>`;
                if (myTurn && view.step === 'move' && s === mine && movable.has(pt)) classes.push('movable');
                if (myTurn && view.step === 'remove' && removeSet.has(pt)) {
                    classes.push('movable');
                    aria += '（取り除ける）';
                }
                if (pt === sel) classes.push('selected');
            } else {
                if (ghosts.has(pt)) inner += `<span class="piece ghost">${stoneSvg(ghosts.get(pt))}</span>`;
                const isPlace = myTurn && view.step === 'place' && placeSet.has(pt);
                const isDest = myTurn && dest.has(pt);
                if (isPlace || isDest) {
                    inner += '<span class="target"></span>';
                    aria += isPlace ? '（置ける）' : '（動かせる）';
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
        let captured = false;
        fresh.forEach(e => {
            if (e.type === 'place') {
                anim.place = e.pt;
                hold = Math.max(hold, 360);
            } else if (e.type === 'remove') {
                anim.captured = [...(anim.captured ?? []), { pt: e.pt, color: colorOf(1 - e.seat, view.firstSeat) }];
                captured = true;
                hold = Math.max(hold, 480);
            } else if (e.type === 'move') {
                anim.move = { from: e.from, to: e.to };
                hold = Math.max(hold, SLIDE_MS + 120);
                if (e.captured?.length) {
                    const color = colorOf(1 - e.seat, view.firstSeat);
                    anim.captured = [...(anim.captured ?? []), ...e.captured.map(pt => ({ pt, color }))];
                    captured = true;
                    hold = Math.max(hold, SLIDE_MS + 480);
                }
            }
        });
        if (!reduceMotion()) {
            this.anim = anim;
            if (hold) Motion.hold(hold);
        }
        // 音：終わったら勝ち負け。そのほかは置く音（CPU の手のあとの自分の番は、番を知らせる音）
        const last = fresh.at(-1);
        if (view.over && !prev.over) {
            music.play(view.winner === null ? 'notify' : twoPlayers || view.winner === view.you ? 'win' : 'lose');
            this.recordLocalResult(view);
        } else if (captured) music.play('capture');
        else if (!twoPlayers && last.seat !== view.you && this.myTurn()) music.play('turn');
        else music.play('place');
        // 置き終えて、動かす段階に入ったとき
        if (prev.phase === 'place' && view.phase === 'move') this.toast('置き終わりました。ここからは駒を動かします');
        else {
            const removed = fresh.find(e => e.type === 'remove');
            // だれが、だれの駒を取り除いたか。2人で1台は色、ほかは「あなた」と相手の名前で呼ぶ
            const who = (seat) => twoPlayers ? COLOR_NAME[colorOf(seat, view.firstSeat)] : seat === view.you ? 'あなた' : this.nameOf(seat);
            if (removed) this.toast(`${who(removed.seat)}は動けないので、${who(1 - removed.seat)}の駒を1つ取り除きました`);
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
        $('#result-text').innerHTML = `<small>${reason}</small>`;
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
        return this.toast(`おすすめ：${command.type === 'remove' ? '取り除く ' : ''}${where}`);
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
export default withClockUI(UI, { game: 'seega', notify: () => music.play('notify') });
