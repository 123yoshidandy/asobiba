/**
 * 画面（タイトル・ゲーム・終わり・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 * - 置く段階：置ける点が光る。ミルができる点は、塗りつぶした強い光。押すと置く
 * - 動かす段階：動かせる駒が光る。駒を押すと、行き先の点が光る（ミルができる先は強い光）。行き先を押すと動く
 * - 取る段階：ミルができたら、取れる駒に✕が付く。ミルの中の駒は盾の印で、取れない
 * - 手順は、画面の上の案内文（置く・動かす・取るの札付き）で知らせる
 */

import { COORDS, colorOf, other, ptName, ptOf, morrisOf, normalizeMen } from './rules.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import Game from './game.js';
import { createGameView, drawNotice } from './game-view.js';
import { createReview, replayViews, paintReviewButtons, reviewStepOf, reviewLabel } from './review-kit.js';
import { createTurningPoints, framesOf } from './turning-points.js';
import { judge, describe, THRESHOLD } from './turning-judge.js';
import { normalizeLevel } from './cpu-player.js';
import { symbolsSvg, stoneSvg, shieldSvg, boardSvg, ptPos, miniBoard, COLOR_NAME } from './art.js';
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

const GAME = 'nine-mens-morris';

const SETTINGS_KEY = 'nine-mens-morris.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const RESULT_DELAY_MS = 1100;
const SLIDE_MS = 320;
const STEP_NAMES = { place: '置く', move: '動かす', remove: '取る' };
const REASON_TEXT = {
    pieces: (name) => `${name}の駒が2つになりました`,
    blocked: (name) => `${name}の駒が動かせなくなりました`,
    repeat: () => '同じ局面が3回続きました',
    limit: () => '駒を取らないまま手が続きました',
    full: () => '盤が全部埋まりました'
};

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const reduceMotion = () => !Motion.enabled(); // 動きを減らす設定のとき

function loadSettings(key = SETTINGS_KEY) {
    const defaults = { mode: 'cpu', level: 'normal', color: 1, men: 9 };
    try {
        const saved = loadJson(key, {});
        return {
            mode: ['cpu', 'two'].includes(saved.mode) ? saved.mode : defaults.mode,
            level: normalizeLevel(saved.level ?? defaults.level),
            color: [1, 2].includes(saved.color) ? saved.color : defaults.color,
            men: normalizeMen(saved.men)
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
        this.review = createReview({ fields: ['board', 'current', 'lastMove', 'ply', 'hands', 'on', 'totals', 'step', 'flying', 'legal', 'mills', 'inMill'] });
        this.anim = null;       // 直前の出来事の演出 { place, move: { to, from }, removed: { pt, color }, freshMills }
        this.resultTimer = null;
        this.resultShown = false;
        // 分かれ目（終局のあとの見返し）
        this.turning = createTurningPoints({
            root: () => $('#screen-game'),
            judge,
            threshold: THRESHOLD,
            describe,
            jump: (index) => this.jumpReview(index),
            onDone: () => this.render()
        });
        $('#symbols').innerHTML = symbolsSvg();
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）。2人で、足りない席は CPU
        this.online = new NetplayLobby({
            title: 'ナインメンズモリス',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 750,
            minPlayers: 2,
            maxPlayers: 2,
            settings: [clockSetting(FISCHER_PRESETS), { key: 'men', label: '駒の数', options: [{ value: '9', label: '9' }, { value: '6', label: '6' }, { value: '10', label: '10' }, { value: '12', label: '12' }] }, cpuLevelSetting()],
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
        this.review.reset();
        this.turning.reset();
        this.turnFrames = null;
        this.anim = null;
        this.resultShown = false;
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
        const { mode, level, color, men } = this.settings;
        const players = mode === 'two'
            ? [{ name: '白', isCPU: false }, { name: '黒', isCPU: false }]
            : [{ name: currentUser() || 'あなた', isCPU: false }, { name: 'CPU', isCPU: true, cpuLevel: level }];
        if (mode === 'cpu' && color === 2) players.reverse();
        this.startGame({ players, options: { startedAt: Date.now(), ...(men !== 9 ? { men } : {}) } });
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
        this.turnFrames = null;
        this.review.reset();
        this.controller?.stop();
        this.controller = null;
        this.clearTransient();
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
        pick('#men', 'men', Number);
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

    // 点を押したとき：段階（置く・動かす・取る）で意味が変わる
    onPoint(pt) {
        if (!this.myTurn()) return;
        const v = this.view;
        const { place, moves, remove } = v.legal;
        const mine = colorOf(v.current, v.firstSeat);
        if (v.step === 'remove') {
            if (remove.includes(pt)) return this.act({ type: 'remove', pt });
            return this.refuse(v.board[pt] === other(mine) && v.inMill[pt] ? 'ミルの中の駒は取れません' : '取る駒を選んでください');
        }
        // 10 の駒は、置く番でも盤の駒を動かせる。駒を選んでいるときは行き先が先で、行き先でない空き点には置く
        if (v.step === 'place' && !(moves.length && (v.board[pt] === mine || (this.selected !== null && moves.some(m => m.from === this.selected && m.to === pt))))) {
            if (place.some(m => m.pt === pt)) return this.act({ type: 'place', pt });
            return this.refuse(v.board[pt] && moves.length ? '動かせるのは自分の駒だけです' : 'そこには置けません');
        }
        // 動かす段階：選んだ駒の行き先なら動かす。自分の駒なら選び直す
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
        if (this.selected !== null) {
            this.selected = null;
            this.render();
        }
        return this.refuse(v.board[pt] ? '動かせるのは自分の駒だけです' : 'そこへは動かせません');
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
        const { mode, level, color, men } = this.settings;
        const mark = (selector, value) => document.querySelectorAll(`${selector} button`).forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === String(value))));
        mark('#mode', mode);
        mark('#cpu-level', level);
        mark('#color', color);
        mark('#men', men);
        document.querySelectorAll('.cpu-only').forEach(el => el.classList.toggle('off', mode !== 'cpu'));
    }

    // 実際の盤の上に、ミルの一歩手前を描く（白が d7 に置けば、上の辺がミル）
    renderTitleArt() {
        const pieces = { [ptOf('a7')]: 1, [ptOf('g7')]: 1, [ptOf('d6')]: 2, [ptOf('b4')]: 2, [ptOf('f4')]: 1, [ptOf('d2')]: 2, [ptOf('c3')]: 1 };
        $('#title-art').innerHTML = miniBoard({ pieces, marks: { [ptOf('d7')]: 'mill' }, cls: 'big' });
    }

    renderHelp() {
        $('#help-body').innerHTML = `
            <h3 data-tab="目的">目的</h3>
            <p>各自9個の駒を使い、自分の駒を3つ一列に並べる「ミル」を作って、相手の駒を取り合います。相手の駒を2つ以下にするか、動かせなくすれば勝ちです。</p>
            ${pic('board')}
            <h3 data-tab="置く">置く</h3>
            <p>最初は、交互に1つずつ、空いている点に駒を置きます。手持ちの9個を置き終えるまで続きます。白が先手です。</p>
            ${pic('place')}
            <h3 data-tab="動かす">動かす</h3>
            <p>全部置いたら、交互に自分の駒を1つ、線でつながった隣の空き点へ動かします。</p>
            ${pic('move')}
            <h3 data-tab="動かす">飛ぶ</h3>
            <p>盤の上の駒が3つになったら、線に関係なく、どの空き点へも飛べます。</p>
            ${pic('fly')}
            <h3 data-tab="ミル">ミル</h3>
            <p>自分の駒が線の上で3つ一列に並ぶとミルです。正方形の辺と、辺の真ん中を結ぶ線が使えます。ミルができたら、相手の駒を1つ取ります。</p>
            ${pic('mill')}
            <h3 data-tab="ミル">取る駒</h3>
            <p>ミルの中の駒は取れません。相手の駒がすべてミルの中のときだけ、どれでも取れます。ミルを崩して作り直せば、何度でも取れます。</p>
            ${pic('take')}
            <h3 data-tab="終わり">終わり</h3>
            <p>相手の駒（盤の上と手持ちの合計）が2つになったら勝ちです。相手の番で、動かせる駒が1つもないときも勝ちです。同じ局面が3回出たとき、駒を取らないまま手が続いたときは、引き分けです。同じ局面が2回目になったときと、手数の上限が近いときは、案内で知らせます。</p>
            ${pic('blocked')}
            <h3 data-tab="駒の数">6の駒</h3>
            <p>タイトル画面（オンラインはロビー）の「駒の数」で選びます（はじめは9）。6の駒は、外と内の2つの正方形の盤です。ミルは正方形の辺の8本だけで、真ん中を結ぶ線は動くのに使います。駒が3つになっても<b>飛べません</b>。</p>
            <h3 data-tab="駒の数">10の駒（ラスカー・モリス）</h3>
            <p>盤は9の駒と同じで、各自10個です。手持ちがある番でも、<b>新しい駒を置く</b>か、<b>盤の自分の駒を隣の空き点へ動かす</b>かを選べます。動かすときは、駒を押してから行き先を押します。行き先でない空き点を押せば、そこに置きます（行き先の点に置きたいときは、選んだ駒をもう一度押して戻します）。飛べるのは、全部置いて盤の駒が3つになってからです。</p>
            <h3 data-tab="駒の数">12の駒</h3>
            <p>24点の盤に、角どうしを結ぶ<b>斜めの線</b>が4本加わります。斜めに3つ並んでもミルです。置き終えて盤が全部埋まったら、引き分けです。</p>
            <h3 data-tab="操作">操作</h3>
            <p>光っている点を押すと、置けます。動かす段階では、動かす駒を押してから、行き先の点を押します。ミルができる点は、強く光ります。ミルができたら、✕の付いた駒を押して取ります。盾の駒は取れません。</p>
            <p>画面の上の案内が、今することを知らせます。電球で、おすすめの手を出せます。矢印で、1手戻せます（CPU 戦では、あなたの番とそのあとの CPU の番を戻します）。</p>
            <p>終局のあとは、対局者の欄の両側の ‹ ›で、手順を1手ずつ見返せます（オンラインで途中からつないだときは、つないだ所から）。見返している間は、下の欄の ◆ が、形勢が大きく動いた「分かれ目」です。「次の分かれ目へ」で飛ぶと、ほかによさそうだった手を盤に示します（読みは CPU と同じで、正しいとはかぎりません）。</p>
            <h3 data-tab="操作">CPU の強さ</h3>
            <p>やさしい・ふつう・つよいの3つ。やさしいは、ほぼでたらめに打ちますが、ミルは作ります。強いほど、先の手まで読みます。ふつうは、よく見落とします。</p>`;
    }

    // ---- ゲーム画面 ----

    render() {
        if (!this.controller) return;
        const view = this.controller.getView();
        const prev = this.view;
        this.view = view;
        this.review.record(view);
        if (!this.myTurn() || !view.legal.moves.length) this.selected = null;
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
        this.updateTurning(view, review);
        if (review?.reviewing) $('#guide').textContent = reviewLabel(review);
    }

    // 「続きから」の対局の、はじめの方の局面を作り直す（端末の中の対局だけ）
    reviewFill() {
        const controller = this.controller;
        return controller.isOnline ? null : () => replayViews(Game, controller.game.persist(), game => createGameView(game, null));
    }

    // 見返している間だけ、分かれ目の欄を出して調べる
    updateTurning(view, review) {
        if (!view.over) {
            this.turnFrames = null;
            return this.turning.reset();
        }
        if (!review?.reviewing) return this.turning.hide();
        this.turnFrames ??= framesOf(this.review, view, this.reviewFill());
        const at = Math.max(0, this.turnFrames.findIndex(frame => frame.ply === review.ply));
        return this.turning.show({ load: () => this.turnFrames, at });
    }

    // 分かれ目の局面（index 番目）へ移る
    jumpReview(index) {
        const frame = this.turnFrames?.[index];
        if (!frame || !this.view?.over) return;
        const fill = this.reviewFill();
        this.review.step(-1e9, fill);
        for (let i = 0; i < index; i++) this.review.step(1);
        this.stepReview(0);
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
        this.hint = null;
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
            // 終局のあとは、見返しの ‹ › が並んで欄が狭い。左の数は盤と手持ちの合計なので、片方だけを出す
            const stock = !this.view.over ? `盤 ${view.on[seat]}・手持ち ${view.hands[seat]}` : view.hands[seat] ? `手持ち ${view.hands[seat]}` : `盤 ${view.on[seat]}`;
            const fly = view.flying[seat] ? '<span class="fly-badge">飛べる</span>' : '';
            return `<div class="player ${active ? 'active' : ''} ${thinking ? 'thinking' : ''} ${won ? 'won' : ''}" data-seat="${seat}">
                ${stoneSvg(colorOf(seat, view.firstSeat))}<span class="count">${view.totals[seat]}</span>
                <span class="detail"><span class="stock">${stock}</span>${name}${fly}</span></div>`;
        }).join('');
    }

    // 画面の上の案内文：今の段階の札と、することを1行で
    renderGuide(view) {
        view = this.review.apply(view);   // 見返しの間は、過去の局面
        const el = $('#guide');
        if (view.over || !view.step) {
            el.innerHTML = '';
            return;
        }
        let text;
        if (this.myTurn()) {
            const fly = view.flying[view.current];
            if (view.step === 'place' && view.legal.moves.length) text = this.selected === null ? `置くか、駒を動かします（手持ち ${view.hands[view.current]}）` : '行き先を選んでください';
            else if (view.step === 'place') text = `駒を置いてください（手持ち ${view.hands[view.current]}）`;
            else if (view.step === 'remove') text = 'ミル！取る駒を選んでください';
            else if (this.selected === null) text = fly ? '動かす駒を選んでください（どこへでも飛べます）' : '動かす駒を選んでください';
            else text = fly ? '行き先の点を選んでください（飛べます）' : '行き先の点を選んでください';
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
        const placeMill = new Map(place.map(m => [m.pt, m.mill]));
        const removeSet = new Set(remove);
        const sel = this.selected;
        const fromMill = new Map();
        moves.forEach(m => fromMill.set(m.from, fromMill.get(m.from) || m.mill));
        const dest = new Map(moves.filter(m => m.from === sel).map(m => [m.to, m.mill]));
        const hint = this.hint;
        const hintPts = new Set();
        if (hint?.type === 'move') { hintPts.add(hint.from); hintPts.add(hint.to); } else if (hint) hintPts.add(hint.pt);
        // 分かれ目の手の前の局面では、一番の手を盤に示す
        const turn = view.over ? this.turning.markAt(view.ply) : null;
        if (turn) {
            const { from, to, rem } = turn.best;
            (to === 24 ? [rem] : [from, to]).filter(pt => pt !== 24).forEach(pt => hintPts.add(pt));
        }
        const anim = this.anim;
        const last = view.lastMove;
        const lastPt = last ? (last.type === 'move' ? last.to : last.pt) : null;

        const mills = view.mills.map(m => m.pts);
        const fresh = anim?.freshMills ?? [];
        const buttons = [];
        const men = view.men ?? 9;
        for (const pt of morrisOf(men).points) {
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
                    if (anim.move.fly) cls.push('fly');
                    const [fx, fy] = COORDS[anim.move.from];
                    const [tx, ty] = COORDS[pt];
                    style = ` style="--dx:${fx - tx};--dy:${fy - ty}"`;
                }
                inner += `<span class="piece ${cls.join(' ')}"${style}>${stoneSvg(s)}${lastPt === pt ? '<span class="last"></span>' : ''}</span>`;
                if (myTurn && view.step !== 'remove' && s === mine && fromMill.has(pt)) classes.push(fromMill.get(pt) ? 'movable millable' : 'movable');
                if (pt === sel) classes.push('selected');
                if (myTurn && view.step === 'remove') {
                    if (removeSet.has(pt)) {
                        classes.push('removable');
                        inner += '<span class="pic-x" aria-hidden="true">✕</span>';
                        aria += '（取れる）';
                    } else if (s === other(mine) && view.inMill[pt]) {
                        classes.push('guarded');
                        inner += shieldSvg();
                        aria += '（ミルの中。取れない）';
                    }
                }
            } else {
                // 直前に取られた駒の跡は、次の手まで残す
                if (last?.removed === pt) {
                    inner += '<span class="taken" aria-hidden="true">✕</span>';
                    aria += '（直前に駒が取られた）';
                }
                if (anim?.removed?.pt === pt) inner += `<span class="piece ghost">${stoneSvg(anim.removed.color)}</span>`;
                const isPlace = myTurn && view.step === 'place' && placeMill.has(pt);
                const isDest = myTurn && dest.has(pt);
                if (isPlace || isDest) {
                    const mill = isDest ? dest.get(pt) : placeMill.get(pt);
                    inner += `<span class="target${mill ? ' mill' : ''}"></span>`;
                    aria += mill ? '（置くとミル）' : '（動かせる）';
                    if (!isDest) aria = aria.replace('（動かせる）', '（置ける）');
                }
            }
            if (hintPts.has(pt)) {
                classes.push('recommended');
                if (turn) aria += '（こちらがよかったかもしれない手）';
                inner += '<span class="rec" aria-hidden="true">★</span>';
            }
            buttons.push(`<button type="button" class="${classes.join(' ')}" data-pt="${pt}" style="left:${x}%;top:${y}%" aria-label="${aria}">${inner}</button>`);
        }
        $('#board').innerHTML = `${boardSvg({ mills, fresh, men })}${buttons.join('')}`;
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
                anim.move = { from: e.from, to: e.to, fly: e.fly };
                hold = Math.max(hold, SLIDE_MS + 120);
            } else if (e.type === 'remove') {
                anim.removed = { pt: e.pt, color: prev.board[e.pt] };
                hold = Math.max(hold, 480);
            }
            // 今できたミル（置いた・動かした点を含むもの）の線を光らせる
            if ((e.type === 'place' || e.type === 'move') && e.mill) {
                const at = e.type === 'place' ? e.pt : e.to;
                anim.freshMills = view.mills.map((m, i) => (m.pts.includes(at) ? i : -1)).filter(i => i >= 0);
            }
        });
        if (!reduceMotion()) {
            this.anim = anim;
            if (hold) Motion.hold(hold);
        }
        // 音：終わったら勝ち負け。ミルができたら専用の音、駒を取る音、そのほかは置く音（CPU の手のあとの自分の番は、番を知らせる音）
        const last = fresh.at(-1);
        const wasMill = fresh.some(e => (e.type === 'place' || e.type === 'move') && e.mill);
        if (view.over && !prev.over) {
            music.play(view.winner === null ? 'notify' : twoPlayers || view.winner === view.you ? 'win' : 'lose');
            this.recordLocalResult(view);
        } else if (last.type === 'remove') music.play('capture');
        else if (wasMill) music.play('gain');
        else if (!twoPlayers && last.seat !== view.you && this.myTurn()) music.play('turn');
        else music.play('place');
        // 置き終えて、動かす段階に入ったとき
        if (prev.phase === 'place' && view.phase === 'move') this.toast('置き終わりました。ここからは駒を動かします');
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
        return this.toast(`おすすめ：${where}${command.type === 'remove' ? '（取る）' : ''}`);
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
export default withClockUI(UI, { game: 'nine-mens-morris', notify: () => music.play('notify') });
