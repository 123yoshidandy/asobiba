/**
 * 画面（タイトル・ゲーム・終わり・履歴・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 * - 自分の穴は下の段（縦向きでは左の列）。選べる穴が金の輪で光る。押すと、その穴の種を蒔く
 * - 種まきは、手に持った種が穴を1つずつたどり、1つ入るごとに数が増える。最後に、ストアに入る・取る・残りを集める動きが続く
 *   CPU の手も同じ動きで見せる。動きを減らす設定のときは、動かさずに盤を切り替える
 * - 盤の座標は CSS（style.css）の変数 --lc・--lr（横向き）と --pc・--pr（縦向き）で決める
 */

import { PITS, SEEDS, PIT_CHOICES, SEED_CHOICES, VARIANTS, VARIANT_LABELS, storeOf, applyMove } from './rules.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import Game from './game.js';
import { createGameView } from './game-view.js';
import { createReview, replayViews, paintReviewButtons, reviewStepOf, reviewLabel } from './review-kit.js';
import { normalizeLevel } from './cpu-player.js';
import { symbolsSvg, seedsHtml } from './art.js';
import { pic } from './help-pictures.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { getServerUrl } from './online-config.js';
import { recordResult, currentUser } from './netplay/user-stats.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';
import { withClockUI, clockSetting } from './clock-ui.js';
import { FISCHER_PRESETS } from './clock-kit.js';

mountLevelNote(globalThis.document?.querySelector?.('#cpu-level'));

const GAME = 'mancala';

const SETTINGS_KEY = 'mancala.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const RESULT_DELAY_MS = 900;

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));
const reduceMotion = () => !Motion.enabled(); // OS の「視差効果を減らす」のとき動かさない

function loadSettings(key = SETTINGS_KEY) {
    const defaults = { mode: 'cpu', level: 'normal', first: 0, pits: PITS, seeds: SEEDS, variant: 'kalah' };
    try {
        const saved = loadJson(key, {});
        return {
            mode: ['cpu', 'two'].includes(saved.mode) ? saved.mode : defaults.mode,
            level: normalizeLevel(saved.level ?? defaults.level),
            first: [0, 1].includes(saved.first) ? saved.first : defaults.first,
            pits: PIT_CHOICES.includes(saved.pits) ? saved.pits : defaults.pits,
            seeds: SEED_CHOICES.includes(saved.seeds) ? saved.seeds : defaults.seeds,
            variant: VARIANTS.includes(saved.variant) ? saved.variant : defaults.variant
        };
    } catch {
        return defaults;
    }
}

function saveSettings(settings) {
    saveJson(SETTINGS_KEY, settings);
}

// 盤の升の座標。自分の側（me）と相手の側（opp）、k は穴の順（0 から）、k = 穴の数 はストア
// 横向き：自分は下の段を左から右へ、ストアは右端。相手は上の段を右から左へ、ストアは左端
// 縦向き：自分は左の列を上から下へ、ストアは下端。相手は右の列を下から上へ、ストアは上端
function placement(rel, k, pits) {
    if (k === pits) {
        return rel === 'me'
            ? { lc: pits + 2, lr: '1 / span 2', pc: '1 / span 2', pr: pits + 2 }
            : { lc: 1, lr: '1 / span 2', pc: '1 / span 2', pr: 1 };
    }
    return rel === 'me'
        ? { lc: 2 + k, lr: 2, pc: 1, pr: 2 + k }
        : { lc: pits + 1 - k, lr: 1, pc: 2, pr: pits + 1 - k };
}
const placeStyle = (p) => `--lc:${p.lc};--lr:${p.lr};--pc:${p.pc};--pr:${p.pr}`;

class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.hintPit = null;
        this.view = null;
        this.lastSeq = 0;
        this.review = createReview({ fields: ['board', 'current', 'lastMove', 'ply', 'scores'] });
        this.shown = null;        // 種まきの動きの途中の盤（動いていなければ null）
        this.queue = [];          // これから見せる手の出来事
        this.running = false;
        this.token = 0;           // 動きを止める（待った・ホーム・新しい対局）ための印
        this.resultTimer = null;
        this.resultShown = false;
        $('#symbols').innerHTML = symbolsSvg();
        this.hand = document.createElement('div');
        this.hand.className = 'hand';
        this.hand.hidden = true;
        $('.play-area').append(this.hand);
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）。2人で、足りない席は CPU
        this.online = new NetplayLobby({
            title: 'マンカラ',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 700,
            minPlayers: 2,
            maxPlayers: 2,
            settings: [
                { key: 'variant', label: 'ルール', options: VARIANTS.map(value => ({ value, label: VARIANT_LABELS[value] })) },
                { key: 'pits', label: '穴の数（片側）', options: PIT_CHOICES.map(n => ({ value: String(n), label: `${n}穴` })) },
                { key: 'seeds', label: '石の数（1つの穴）', options: SEED_CHOICES.map(n => ({ value: String(n), label: `${n}個` })) },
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
        // 動きの長さ：CSS の動きに倍率（1 か 0）を掛ける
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
        if (this.hintPit !== null) this.hintPit = this.controller.hint()?.pit ?? null;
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

    // 下の段（縦向きでは左の列）に置く席。人が1人なら自分、2人で1台のときは席0で動かさない
    bottomSeat(view) {
        if (this.hotseat(view)) return 0;
        return view.you ?? 0;
    }

    // ローカル対戦とオンライン対戦で同じ：前の対戦の表示を消して、コントローラーのビューを描く
    beginGame(controller) {
        if (this.controller !== controller) this.controller?.stop();
        this.cancelSow();
        this.hideToast();
        this.hintPit = null;
        this.resultTimer?.();
        this.resultTimer = null;
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        this.view = null;
        this.review.reset();
        this.resultShown = false;
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.lastSeq = this.controller.getView().events.at(-1)?.seq ?? 0;
        this.render();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const { mode, level, first, pits, seeds, variant } = this.settings;
        const players = mode === 'two'
            ? [{ name: '下', isCPU: false }, { name: '上', isCPU: false }]
            : [{ name: currentUser() || 'あなた', isCPU: false }, { name: 'CPU', isCPU: true, cpuLevel: level }];
        if (mode === 'cpu' && first === 1) players.reverse();
        this.startGame({ players, options: { startedAt: Date.now(), ...(pits !== PITS ? { pits } : {}), ...(seeds !== SEEDS ? { seeds } : {}), ...(variant !== 'kalah' ? { variant } : {}) } });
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
        this.cancelSow();
        this.hideToast();
        this.hintPit = null;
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
        pick('#first', 'first', Number);
        pick('#variant', 'variant');
        pick('#pits', 'pits', Number);
        pick('#seeds', 'seeds', Number);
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
        $('#open-log').addEventListener('click', () => this.showLog());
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
            // 種まきの最中に盤を押すと、残りを早送りする
            if (this.running) this.fast = true;
            const pit = event.target.closest('[data-i]');
            if (pit) this.onPit(Number(pit.dataset.i));
        });
    }

    // ---- 操作 ----

    myTurn() {
        const v = this.view;
        return !!v && !v.over && v.myTurn && !this.shown;
    }

    onPit(index) {
        if (!this.myTurn()) return;
        if (!this.view.moves.includes(index)) {
            const pits = this.view.pits ?? PITS;
            if (index === storeOf(0, pits) || index === storeOf(1, pits)) return;
            music.play('error');
            const own = Math.floor(index / (pits + 1)) === this.view.current;
            this.toast(!own ? '自分の側の穴を選びます' : this.view.board[index] ? '相手の側に種が渡る手を選びます' : '空の穴です');
            return;
        }
        this.hintPit = null;
        this.controller?.send({ type: 'move', pit: index });
    }

    undo() {
        if (!this.controller?.undo()) return;
        this.cancelSow();
        music.play('cancel');
        this.resultTimer?.();
        this.resultTimer = null;
        $('#result').close();
        this.render();
    }

    // ---- タイトル・遊び方 ----

    renderSetup() {
        const { mode, level, first, pits, seeds, variant } = this.settings;
        const mark = (selector, value) => document.querySelectorAll(`${selector} button`).forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === String(value))));
        mark('#mode', mode);
        mark('#cpu-level', level);
        mark('#first', first);
        mark('#variant', variant);
        mark('#pits', pits);
        mark('#seeds', seeds);
        document.querySelectorAll('.cpu-only').forEach(el => el.classList.toggle('off', mode !== 'cpu'));
    }

    // 盤の一部（ストア2つと、3つずつの穴）を切り取った絵。実際の盤と同じ穴・ストア・種
    renderTitleArt() {
        const at = (col, row) => `style="grid-column:${col};grid-row:${row}"`;
        const pit = (n, col, row, salt) => `<div class="slot" ${at(col, row)}><div class="pit">${seedsHtml(n, 'pit', salt)}</div></div>`;
        const store = (n, col) => `<div class="store" style="grid-column:${col};grid-row:1 / span 2">${seedsHtml(n, 'store')}</div>`;
        $('#title-art').innerHTML = store(9, 1) + store(6, 5)
            + pit(4, 2, 1, 0) + pit(5, 3, 1, 1) + pit(0, 4, 1, 2)
            + pit(4, 2, 2, 3) + pit(1, 3, 2, 4) + pit(6, 4, 2, 0);
    }

    renderHelp() {
        $('#help-body').innerHTML = `
            <h3>目的</h3>
            <p>種をたくさんストアに集めた方が勝ちです。盤は向かい合う2段の6つの穴と、両端のストアで、はじめは各穴に4個ずつ入っています。タイトル画面の「くわしい設定」（オンラインはロビー）で、片側の穴の数（4・6・7・8）と、最初の石の数（3・4・5・7）を選べます。ほかの決まりは同じです。自分の穴は手前の段、ストアは右端（縦向きでは自分は左の列、ストアは下）です。</p>
            ${pic('setup')}
            <h3>種をまく</h3>
            <p>自分の穴を1つ選び、種を全部取って、反時計回りに隣の穴から1つずつ入れていきます。自分のストアにも入れますが、相手のストアは飛ばします。</p>
            ${pic('sow')}
            ${pic('skip')}
            <p>種が多くて盤を1周するとき（6穴なら13個以上）は、元の穴にも入れます。</p>
            <h3>もう一度</h3>
            <p>最後の1個が自分のストアに入ったら、続けてもう一度まけます。</p>
            ${pic('extra')}
            <h3>取る</h3>
            <p>最後の1個が、自分の側の空の穴に入り、向かいの穴に種があれば、向かいの種と最後の1個をまとめて自分のストアに取ります。</p>
            ${pic('capture')}
            <p>向かいの穴が空なら取れません。相手の側の空の穴で終わっても取れません。</p>
            ${pic('nocapture')}
            <h3>終わり</h3>
            <p>どちらかの側の穴がすべて空になったら終わりです。残った種は、その側の持ち主のストアに入ります。ストアの種が多い方の勝ち。同じなら引き分けです。</p>
            ${pic('end')}
            <h3>コンカク</h3>
            <p>東南アジアの遊び方で、「ルール」で選べます（伝統の形は7穴・7個）。まき方と取り方はカラハと同じですが、最後の1個が<strong>種のある穴</strong>に入ったら（どちら側でも）、その穴の種を全部拾って、<strong>続けてまきます</strong>。空の穴か自分のストアで終わるまで続きます。同じ形が繰り返すときは、そこで手を終えます。長い種まきは、<strong>盤を押すと早送り</strong>します。</p>
            <h3>オワリ</h3>
            <p>「くわしい設定」（オンラインはロビー）の「ルール」で選べます。蒔くのは穴だけで、<strong>ストアには入れません</strong>（ストアは、取った種の置き場です）。盤を1周するほど多いとき（6穴なら12個以上）は、元の穴を飛ばします。続けてもう一度はありません。</p>
            <p>最後の1個で<strong>相手の穴が2個か3個</strong>になったら取り、そのすぐ手前の相手の穴も2個か3個なら、続けて取ります。相手の種を全部取ってしまう手では、何も取れません。</p>
            <p>相手の穴がすべて空のときは、相手に種が渡る手を選びます。取った種が半分を超えたら勝ちです。指せる手がなくなったとき、同じ局面が3回目のとき、300手のときは、残りの種をそれぞれの側の持ち主が取って終わります。</p>
            <h3>操作</h3>
            <p>選べる穴が金の輪で光ります。押すと種をまきます。赤い輪は直前に打った人が選んだ穴です（続けて打ったときは、順の番号も付きます）。右上の電球で、おすすめの穴を示します。矢印の待ったで、1手戻せます（CPU 戦では、あなたの手とそのあとの CPU の手を戻します）。</p>
            <p>終局のあとは、盤の脇の ‹ ›で、手順を1手ずつ見返せます（オンラインで途中からつないだときは、つないだ所から）。</p>
            <p>CPU は やさしい・ふつう・つよい の3つ。強いほど先の手まで読み、続けて打てる手や取れる手を見つけます。ふつうは、ときどき見落とします。</p>`;
    }

    // ---- ゲーム画面 ----

    render() {
        if (!this.controller) return;
        const view = this.controller.getView();
        const prev = this.view;
        this.view = view;
        this.review.record(view);
        this.playEvents(view, prev);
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
        if (review?.reviewing) $('#screen-game .spacer').textContent = reviewLabel(review);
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
        this.cancelSow();
        this.hintPit = null;
        this.render();
    }

    // 席の呼び名（CPU 戦は「あなた」「CPU」、2人で遊ぶときは「下」「上」）
    nameOf(seat) {
        return this.view.players[seat].name;
    }

    // 盤を描く。opts.drop は種が入った穴（弾ませる）、opts.cap は取るときに光らせる穴
    renderBoard(view, opts = {}) {
        view = this.review.apply(view);   // 見返しの間は、過去の局面
        const board = this.shown ?? view.board;
        const bottom = this.bottomSeat(view);
        const mine = this.myTurn();
        const can = new Set(mine ? view.moves : []);
        const last = this.shown ? null : view.lastMove?.pit ?? null;
        const cap = new Set(opts.cap ?? []);
        const pits = view.pits ?? PITS;
        // 直前に打った人が続けて打った穴に、すべて印を残す（2手以上なら順の番号）。見返しの間は、その局面の1手
        const run = this.shown || view.board !== this.view.board ? [] : lastRun(view.events);
        const orderOf = (i) => (run.length < 2 ? '' : run.flatMap((pit, n) => (pit === i ? [n + 1] : [])).join(','));
        let html = '';
        [0, 1].forEach(seat => {
            const rel = seat === bottom ? 'me' : 'opp';
            for (let k = 0; k < pits; k++) {
                const i = seat * (pits + 1) + k;
                const n = board[i];
                const classes = ['pit', can.has(i) ? 'can' : '', can.has(i) && this.hintPit === i ? 'recommended' : '',
                    last === i || run.includes(i) ? 'last' : '', opts.drop === i ? 'drop' : '', cap.has(i) ? 'cap' : ''].filter(Boolean).join(' ');
                const label = `${k + 1}番の穴、${n}個`;
                html += `<div class="slot" style="${placeStyle(placement(rel, k, pits))}"><button type="button" class="${classes}" data-i="${i}" aria-label="${label}"${can.has(i) ? '' : ' tabindex="-1"'}>${seedsHtml(n, 'pit', i)}${n ? `<span class="num">${n}</span>` : ''}${orderOf(i) ? `<span class="order">${orderOf(i)}</span>` : ''}</button></div>`;
            }
            const s = storeOf(seat, pits);
            const active = !view.over && view.current === seat && !this.shown;
            const thinking = active && view.players[seat].isCPU;
            const won = view.over && view.winner === seat && !this.shown;
            const sc = ['store', active ? 'active' : '', thinking ? 'thinking' : '', won ? 'won' : '', cap.has(s) ? 'cap' : ''].filter(Boolean).join(' ');
            html += `<div class="${sc}" data-i="${s}" style="${placeStyle(placement(rel, pits, pits))}">${seedsHtml(board[s], 'store', s)}<div class="label" data-seat="${seat}"><span class="name">${escapeHtml(this.nameOf(seat))}</span><span class="total">${board[s]}</span></div></div>`;
        });
        const el = $('#board');
        el.style.setProperty('--pits', pits);
        el.innerHTML = html;
        el.classList.toggle('mine', can.size > 0);
        $('#screen-game .spacer').textContent = this.turnLabel(view);
    }

    // 上の帯に出す、だれの番か（種まきの間は、まいている人）
    turnLabel(view) {
        if (view.over) return '';
        const seat = this.shown ? this.sowSeat : view.current;
        if (!this.hotseat(view) && seat === view.you) return 'あなたの番';
        return `${this.nameOf(seat)}の番`;
    }

    // ---- 出来事の演出 ----

    playEvents(view, prev) {
        const fresh = view.events.filter(e => e.seq > this.lastSeq);
        // 待ったで最初まで戻すと events が空になるので 0 に戻す（オンラインは待ったがないので、前の番号を残す）
        this.lastSeq = view.events.at(-1)?.seq ?? (this.controller?.isOnline ? this.lastSeq : 0);
        if (!prev || !fresh.length) return;
        if (view.over && !prev.over) this.recordLocalResult(view);
        const moves = fresh.filter(e => e.type === 'move');
        if (!moves.length) return;
        if (reduceMotion()) {
            // 動かさない：盤は切り替えるだけ。音と知らせは、手ごとに1つ
            moves.forEach(move => this.afterSow(move, view, true));
            return;
        }
        this.queue.push(...moves);
        if (!this.running) this.runQueue(view);
        // 動いている間は、CPU の手と結果の画面を待たせる
        Motion.hold(moves.reduce((sum, m) => sum + this.sowTime(m), 0));
    }

    // 1手の動きの長さ（ms）の見積もり。Motion.hold で CPU を待たせるのに使う
    sowTime(move) {
        return 300 + move.path.length * this.stepMs(move) + (move.picks?.length ?? 0) * 160 + (move.captured ? 700 : 0) + (move.swept ? 800 : 0) + 200;
    }

    // 1つ入れる間隔。長い種まきでも 3 秒ほどに収める（Motion は最長 4 秒で待つのをやめる）
    stepMs(move) {
        // 拾い直しが続く手（コンカク）は長くなるので、もっと速くする
        const floor = move.picks?.length ? 40 : 110;
        return Math.round(Math.min(240, Math.max(floor, 2600 / Math.max(1, move.path.length))));
    }

    cancelSow() {
        this.token++;
        this.queue = [];
        this.running = false;
        this.shown = null;
        this.hand.hidden = true;
    }

    async runQueue() {
        const token = this.token;
        this.running = true;
        while (this.queue.length && token === this.token) {
            const move = this.queue.shift();
            await this.sowOne(move, token);
        }
        if (token !== this.token) return;
        this.running = false;
        this.shown = null;
        this.hand.hidden = true;
        if (this.view) this.renderBoard(this.view);
        this.afterAllSow();
    }

    // 手の位置（升の中心）へ手の種を動かす
    moveHand(index, count, instant = false) {
        const target = $(`#board [data-i="${index}"]`);
        const area = $('.play-area').getBoundingClientRect();
        if (!target) return;
        const rect = target.getBoundingClientRect();
        this.hand.hidden = false;
        this.hand.textContent = String(count);
        if (instant) this.hand.style.transition = 'none';
        this.hand.style.transform = `translate(${rect.left + rect.width / 2 - area.left}px, ${rect.top + rect.height / 2 - area.top}px)`;
        if (instant) {
            this.hand.getBoundingClientRect();
            this.hand.style.transition = '';
        }
    }

    // 1手の種まき：手に種を持ち、穴を1つずつたどって入れる。そのあと、取る・集める動き
    async sowOne(move, token) {
        const alive = () => token === this.token;
        const base = this.stepMs(move);
        this.fast = false;
        const mine = move.seat === this.bottomSeat(this.view);
        const picks = new Map((move.picks ?? []).map(p => [p.after, p]));
        let count = 0;
        this.shown = [...move.before];
        this.sowSeat = move.seat;
        let hand = this.shown[move.pit];
        this.shown[move.pit] = 0;
        this.renderBoard(this.view);
        this.moveHand(move.pit, hand, true);
        await sleep(300);
        for (const index of move.path) {
            if (!alive()) return;
            const step = this.fast ? 16 : base;
            this.moveHand(index, hand);
            await sleep(step * 0.6);
            if (!alive()) return;
            hand--;
            this.shown[index]++;
            this.renderBoard(this.view, { drop: index });
            this.hand.textContent = String(hand);
            // 速いときは、音を間引く
            if (step >= 80 || count % 4 === 0) music.play('place');
            count++;
            await sleep(step * 0.4);
            const pick = picks.get(count);
            if (pick) {
                if (!alive()) return;
                hand = pick.count;
                this.shown[pick.pit] = 0;
                this.renderBoard(this.view, { drop: pick.pit });
                this.moveHand(pick.pit, hand);
                await sleep(this.fast ? 16 : 160);
            }
        }
        this.hand.hidden = true;
        if (!alive()) return;
        if (move.captured) {
            const mineStore = storeOf(move.seat, this.view.pits);
            const taken = move.captured.holes ?? [move.captured.pit, move.captured.from];
            this.renderBoard(this.view, { cap: taken });
            music.play('capture');
            await sleep(400);
            if (!alive()) return;
            this.shown[mineStore] += move.captured.count;
            taken.forEach(i => { this.shown[i] = 0; });
            this.renderBoard(this.view, { cap: [mineStore] });
            await sleep(300);
        }
        if (move.swept) {
            if (!alive()) return;
            this.toast(this.sweptText(move.swept), 2600);
            await sleep(500);
            if (!alive()) return;
            this.shown = move.after ?? applyMove(move.before, move.seat, move.pit).board;
            this.renderBoard(this.view, { cap: [move.swept, move.swept.more].filter(Boolean).map(s => storeOf(s.seat, this.view.pits)) });
            await sleep(300);
        }
        this.afterSow(move, this.view, false, mine);
        await sleep(200);
    }

    // 1手が終わったときの音と知らせ。skip は動きなしで切り替えたとき（動いたときは、種ごとの音を鳴らし済み）
    afterSow(move, view, skip, mine = move.seat === this.bottomSeat(view)) {
        if (skip) music.play(move.captured ? 'capture' : 'place');
        const who = this.hotseat(view) || mine ? '' : `${this.nameOf(move.seat)}：`;
        const parts = [];
        if (move.captured) parts.push(`${who}${move.captured.count}個を取る`);
        else if (move.extra && !view.over) {
            music.play('gain');
            parts.push(`${who}もう一度`);
        }
        if (move.swept) parts.push(this.sweptText(move.swept));
        if (parts.length) this.toast(parts.join('・'), move.swept ? 2600 : 1500);
    }

    // 終わりに残った種が、だれのストアに何個入ったか
    sweptText(swept) {
        return [swept, swept.more].filter(Boolean).map(s => `残りの${s.count}個は${this.nameOf(s.seat)}のストアへ`).join('・');
    }

    // すべての動きが終わったとき：自分の番になったら知らせる
    afterAllSow() {
        const v = this.view;
        if (!v || v.over) return;
        if (!this.hotseat(v) && this.myTurn() && v.lastMove && v.lastMove.seat !== v.you) music.play('turn');
    }

    // ---- ダイアログ ----

    showResult() {
        const v = this.view;
        if (!v || !v.over) return;
        const first = !this.resultShown; // 開き直したときは、音を鳴らし直さない
        this.resultShown = true;
        const twoPlayers = this.hotseat(v);
        const title = v.winner === null ? '引き分け'
            : twoPlayers ? `${v.winner === 0 ? '下' : '上'}の勝ち`
                : v.winner === v.you ? 'あなたの勝ち' : this.controller?.isOnline ? `${this.nameOf(v.winner)}の勝ち` : 'CPU の勝ち';
        if (first) music.play(v.winner === null ? 'notify' : twoPlayers || v.winner === v.you ? 'win' : 'lose');
        $('#result-title').textContent = title;
        const bottom = this.bottomSeat(v);
        const score = (seat) => `<span class="score"><small>${escapeHtml(this.nameOf(seat))}</small>${v.scores[seat]}</span>`;
        $('#result-text').innerHTML = `${score(bottom)}<span class="vs">対</span>${score(1 - bottom)}`;
        const swept = [...v.events].reverse().find(e => e.type === 'move')?.swept;
        $('#result-note').hidden = !swept;
        $('#result-note').innerHTML = swept ? [swept, swept.more].filter(Boolean)
            .map(s => `残りの${s.count}個は<span class="who">${escapeHtml(this.nameOf(s.seat))}</span>のストアへ`).join('<br>') : '';
        $('#result').showModal();
    }

    showLog() {
        const logs = this.view?.logs ?? [];
        $('#log-list').innerHTML = logs.length ? logs.map(text => `<li>${escapeHtml(text)}</li>`).join('') : '<li>まだ手がありません</li>';
        $('#log').showModal();
        const list = $('#log-list');
        list.scrollTop = list.scrollHeight;
    }

    // ---- ヒント ----

    // おすすめの穴に印を付ける（画面だけ。記録には入れず、自分が打ったら消す）
    showHint() {
        const command = this.myTurn() ? this.controller?.hint() : null;
        if (!command) return this.toast('いまはあなたの番ではありません');
        this.hintPit = command.pit;
        music.play('select');
        this.render();
        this.toast(`おすすめ：${command.pit % ((this.view.pits ?? PITS) + 1) + 1}番の穴`);
    }

    hideToast() {
        clearTimeout(this.toastTimer);
        $('#toast').classList.remove('show');
    }

    toast(message, ms = 1500) {
        const el = $('#toast');
        el.textContent = message;
        // 盤（とヒントの印）を隠さないように、盤のすぐ上に出す。盤が見えていない画面では、CSS の場所のまま
        const board = $('#board').getBoundingClientRect();
        el.style.top = board.height ? `${Math.max(8, board.top - el.offsetHeight - 8)}px` : '';
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), ms);
    }
}


// 直前に打った人が、続けて打った穴の番号（打った順）
function lastRun(events) {
    const moves = events.filter(e => e.type === 'move');
    const seat = moves.at(-1)?.seat;
    let start = moves.length;
    while (start > 0 && moves[start - 1].seat === seat) start--;
    return moves.slice(start).map(e => e.pit);
}

// 持ち時間の選択・対局の時計・時間切れの表示・遊び方は clock-ui.js
export default withClockUI(UI, { game: 'mancala', seats: '#board .label[data-seat]', notify: () => music.play('notify') });
