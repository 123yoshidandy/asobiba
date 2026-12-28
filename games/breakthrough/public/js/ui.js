/**
 * 画面（タイトル・ゲーム・終わり・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 * - 盤は市松模様のマス（board-svg.js）。動かせる駒を押すと選び、動き先の候補（点・赤い枠）を押すと動かす。ヒントは金の枠と★
 * - 自分の駒が下に来るように盤を向ける（紫を選んだときや、オンラインで紫の席のときは盤を回す。2人で1台のときは回さない）
 * - 最奥の列に駒が届いたら、その駒を金の枠で光らせて知らせる
 */

import { VIOLET, ORANGE, colorOf, normalizeSize } from './rules.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import Game from './game.js';
import { createGameView } from './game-view.js';
import { createReview, replayViews, paintReviewButtons, reviewStepOf, reviewLabel } from './review-kit.js';
import { createTurningPoints, framesOf } from './turning-points.js';
import { judge, describe, THRESHOLD } from './turning-judge.js';
import { normalizeLevel } from './cpu-player.js';
import { symbolsSvg, pieceSvg, COLOR_NAME } from './art.js';
import { boardSvg } from './board-svg.js';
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

const SETTINGS_KEY = 'breakthrough.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const RESULT_DELAY_MS = 1300;

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const reduceMotion = () => !Motion.enabled(); // 動きを減らす設定のとき

function loadSettings(key = SETTINGS_KEY) {
    const defaults = { mode: 'cpu', level: 'normal', color: 1, size: 8, move: 'pawn', swap: 'off' };
    try {
        const saved = loadJson(key, {});
        return {
            mode: ['cpu', 'two'].includes(saved.mode) ? saved.mode : defaults.mode,
            level: normalizeLevel(saved.level ?? defaults.level),
            color: [1, 2].includes(saved.color) ? saved.color : defaults.color,
            size: normalizeSize(saved.size ?? defaults.size),
            move: saved.move === 'knight' ? 'knight' : defaults.move,
            swap: saved.swap === 'on' ? 'on' : defaults.swap
        };
    } catch {
        return defaults;
    }
}

function saveSettings(settings) {
    saveJson(SETTINGS_KEY, settings);
}

// タイトルの絵：橙の駒が、紫の列を破って最奥の1つ手前まで来た盤（8×8。[行, 列]）
const TITLE_ORANGE = [[1, 4], [3, 2], [3, 5], [4, 3], [5, 6], [6, 0], [6, 2], [6, 4], [6, 7], [7, 1], [7, 3], [7, 5], [7, 6]];
const TITLE_VIOLET = [[0, 0], [0, 2], [0, 5], [0, 7], [1, 1], [1, 6], [2, 3], [2, 7], [3, 0], [4, 5]];

class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.hintCmd = null;
        this.view = null;
        this.lastSeq = 0;
        this.review = createReview({ fields: ['board', 'current', 'lastMove', 'ply', 'counts', 'winSq', 'orangeSeat', 'swapped', 'canSwap'] });
        this.anim = -1;          // 動かしたばかりの駒
        this.selected = -1;      // 選んでいる駒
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
            title: 'ブレイクスルー',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 700,
            minPlayers: 2,
            maxPlayers: 2,
            settings: [clockSetting(FISCHER_PRESETS), { key: 'size', label: '盤の大きさ', options: [{ value: '8', label: '8×8' }, { value: '6', label: '6×6' }] }, { key: 'move', label: '駒の動き', options: [{ value: 'pawn', label: 'ふつう' }, { value: 'knight', label: '桂馬跳び' }] }, { key: 'swap', label: '先後の入れ替え', options: [{ value: 'off', label: 'なし' }, { value: 'on', label: 'あり' }] }, cpuLevelSetting()],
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
        this.selected = -1;
        this.resultTimer?.();
        this.resultTimer = null;
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        this.view = null;
        this.review.reset();
        this.turning.reset();
        this.turnFrames = null;
        this.anim = -1;
        this.resultShown = false;
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.lastSeq = this.controller.getView().events.at(-1)?.seq ?? 0;
        this.render();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const { mode, level, color, size, move, swap } = this.settings;
        const players = mode === 'two'
            ? [{ name: 'プレイヤー1', isCPU: false }, { name: 'プレイヤー2', isCPU: false }]
            : [{ name: currentUser() || 'あなた', isCPU: false }, { name: 'CPU', isCPU: true, cpuLevel: level }];
        if (mode === 'cpu' && color === 2) players.reverse();
        this.startGame({ players, options: { startedAt: Date.now(), size, ...(move === 'knight' ? { knight: true } : {}), ...(swap === 'on' ? { swap: true } : {}) } });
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
        this.hintCmd = null;
        this.selected = -1;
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
        pick('#size', 'size', Number);
        pick('#move', 'move');
        pick('#swap-rule', 'swap');
        $('#swap').addEventListener('click', () => this.onSwap());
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
            const cell = event.target.closest('[data-sq]');
            if (cell) this.onCell(Number(cell.dataset.sq));
        });
    }

    // ---- 操作 ----

    myTurn() {
        const v = this.view;
        return !!v && !v.over && v.myTurn;
    }

    // 今の手番の駒の色
    turnColor(view = this.view) {
        return colorOf(view.current, view.orangeSeat ?? 0);
    }

    // 駒 sq の動き先（Map：マス → 取るか）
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
        if (view.board[sq] === this.turnColor()) {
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
        if (this.selected >= 0) {
            music.play('error');
            this.toast('そのマスへは動かせません');
            this.selected = -1;
            this.renderBoard(view);
        }
    }

    // 先後の入れ替え（後手の1手目のときだけ）
    onSwap() {
        if (!this.myTurn() || !this.view.canSwap) return;
        this.selected = -1;
        this.hintCmd = null;
        this.controller?.send({ type: 'swap' });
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
        const { mode, level, color, size, move, swap } = this.settings;
        const mark = (selector, value) => document.querySelectorAll(`${selector} button`).forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === String(value))));
        mark('#mode', mode);
        mark('#cpu-level', level);
        mark('#color', color);
        mark('#size', size);
        mark('#move', move);
        mark('#swap-rule', swap);
        document.querySelectorAll('.cpu-only').forEach(el => el.classList.toggle('off', mode !== 'cpu'));
    }

    // 盤全体の小さな絵。橙の駒が、紫の列の隙間から最奥の1つ手前まで進んだ場面
    renderTitleArt() {
        const n = 8;
        const board = Array(n * n).fill(0);
        TITLE_ORANGE.forEach(([r, c]) => { board[r * n + c] = ORANGE; });
        TITLE_VIOLET.forEach(([r, c]) => { board[r * n + c] = VIOLET; });
        $('#title-art').innerHTML = boardSvg({ n, board, label: '橙の駒が紫の陣地へ攻め込む盤' });
    }

    renderHelp() {
        $('#help-body').innerHTML = `
            <h3>目的</h3>
            <p>橙と紫が、盤の手前の2列に並んだ駒を進めて競います。<b>相手の端の列に、先に駒を1つ届けた方が勝ち</b>です（CPU 戦とオンラインでは自分の駒が下に出るので、目指すのは画面の上の端。2人で1台のときは、橙は上の端、紫は下の端）。相手の駒を全部取っても勝ちです。引き分けはありません。橙が先手です。</p>
            ${pic('goal')}
            <h3>駒の動き</h3>
            <p>自分の番に、駒を1つ選んで1マス動かします。動けるのは<b>前</b>と<b>斜め前</b>の3マスだけで、後ろや横には動けません。</p>
            ${pic('move')}
            <h3>取り方</h3>
            <p><b>斜め前</b>に相手の駒があれば、取って、そのマスに入れます。<b>真正面</b>の相手は取れず、前に進むこともできません（前は、空いているときだけ進めます）。取るかどうかは自由です。</p>
            ${pic('block')}
            ${pic('capture')}
            ${pic('back')}
            <p><b>桂馬跳び</b>（くわしい設定の「駒の動き」。ナイトスルー）では、駒は前へ「2つ進んで横へ1つ」か「1つ進んで横へ2つ」に跳びます。間の駒は跳び越えます。行き先に相手の駒があれば取れます（後ろへは跳べません）。上の図の動き方と取り方は使いません。勝ち方は同じです。</p>
            <h3>終わり</h3>
            <p>相手の端の列に届いた瞬間に勝ちが決まり、その駒が金色に光ります。取られそうな駒を守るには、斜め後ろに味方を置いて、取り返せるようにします。</p>
            ${pic('win')}
            <h3>盤の大きさ</h3>
            <p>タイトルで、6×6（駒は12個ずつ。短い勝負）か8×8（駒は16個ずつ。じっくり）を選べます。</p>
            ${pic('size')}
            <h3>先後の入れ替え</h3>
            <p>くわしい設定（オンラインは部屋の設定）の「入れ替え」を「あり」にすると、<b>先手の1手目のあと、後手は「先後を入れ替える」</b>を選べます。入れ替えると、盤はそのままで<b>2人の色が入れ替わり</b>、次は元の先手（紫になる）が打ちます。先手は、入れ替えられても困らない、ほどほどの1手目を選びます。6×6 の桂馬跳びは先手が有利なので、この決まりがおすすめです。</p>
            ${pic('swap')}
            <h3>操作</h3>
            <p>動かせる駒を押すと選ばれ、動かせるマスに点（取れるマスは赤い枠）が出ます。そのマスを押すと動かします。もう一度同じ駒を押すと、選びなおせます。最後の手は、動かす前と後のマスが色づいて見えます。上の帯の矢印で1手戻せます（待った。CPU 戦では、あなたの手とそのあとの CPU の手を戻します）。電球は、おすすめの手を教えます。盤は、自分の駒が下になる向きで表示します。</p>
            <p>終局のあとは、対局者の欄の両側の ‹ ›で、手順を1手ずつ見返せます（オンラインで途中からつないだときは、つないだ所から）。見返している間は、下の欄の ◆ が、形勢が大きく動いた「分かれ目」です。「次の分かれ目へ」で飛ぶと、ほかによさそうだった手を盤に示します（読みは CPU と同じで、正しいとはかぎりません）。</p>
            <h3>CPU の強さ</h3>
            <p>やさしい・ふつう・つよい の3つ。やさしいはほとんど思いつきで動かします。ふつうは、少し先を見て駒を取り合いますが、ときどき見落とします。つよいは、駒の進み具合と守りを見ながら、数手先まで読みます。</p>`;
    }

    // ---- ゲーム画面 ----

    render() {
        if (!this.controller) return;
        const view = this.controller.getView();
        const prev = this.view;
        this.view = view;
        this.review.record(view);
        // 選んだ駒が動かせなくなった（手番が替わった・待ったなど）ら、選びなおす
        if (this.selected >= 0 && (!this.myTurn() || !this.targetsOf(this.selected).size)) this.selected = -1;
        this.playEvents(view, prev);
        this.renderPlayers(view);
        $('#rule-note').textContent = view.knight ? '桂馬跳び' : '';
        this.renderSwap(view);
        this.renderStatus(view);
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
        if (review?.reviewing) $('#status').textContent = reviewLabel(review);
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
        this.hintCmd = null;
        this.render();
    }

    // 席の呼び名（CPU 戦は「あなた」「CPU」、2人で遊ぶときは「プレイヤー1」「プレイヤー2」）
    nameOf(seat) {
        return this.view.players[seat].name;
    }

    // 盤を回して描くか：自分の駒を下にする（2人で1台のときは回さない）
    flipped(view = this.view) {
        if (!view || this.hotseat(view) || view.you === null || view.you === undefined) return false;
        return colorOf(view.you, view.orangeSeat ?? 0) === VIOLET;
    }

    // その色の駒が、画面でどちらへ進むか
    goalText(color, view) {
        const up = (color === ORANGE) !== this.flipped(view);
        return up ? '上へ進む' : '下へ進む';
    }

    renderPlayers(view) {
        view = this.review.apply(view);   // 見返しの間は、過去の局面
        const orangeSeat = view.orangeSeat ?? 0;
        // 自分（盤の下側の駒）を先に出さず、席の順に並べる
        $('#players').innerHTML = [0, 1].map(seat => {
            const active = !view.over && view.current === seat;
            const thinking = active && view.players[seat].isCPU;
            const won = view.over && view.winner === seat;
            const color = colorOf(seat, orangeSeat);
            const left = color === ORANGE ? view.counts.orange : view.counts.violet;
            return `<div class="player ${active ? 'active' : ''} ${thinking ? 'thinking' : ''} ${won ? 'won' : ''}" data-seat="${seat}">
                ${pieceSvg(color)}<span class="who"><span class="name">${escapeHtml(this.nameOf(seat))}</span><span class="goal">${COLOR_NAME[color]}：${this.goalText(color, view)}・残り${left}</span></span></div>`;
        }).join('');
    }

    // 入れ替えのある対局だけ、ボタンの置き場を空ける（見えて押せるのは、後手の1手目のときだけ）
    renderSwap(view) {
        const show = Boolean(view.canSwap) && this.myTurn();
        $('#swap').hidden = !view.swapEnabled;
        $('#swap').classList.toggle('off', !show);
        $('#swap').classList.toggle('recommended', show && this.hintCmd?.type === 'swap');
    }

    renderStatus(view) {
        view = this.review.apply(view);   // 見返しの間は、過去の局面
        let text = '';
        if (!view.over) {
            const mine = view.myTurn;
            if (mine) text = this.hotseat(view) ? `${this.nameOf(view.current)}の番です` : 'あなたの番です';
            else text = view.players[view.current].isCPU ? 'CPU が考えています' : `${this.nameOf(view.current)}の番です`;
            if (mine && view.canSwap) text = '先後を入れ替えるか、駒を動かすか選びます';
            else if (!mine && view.canSwap && view.players[view.current].isCPU) text = 'CPU が入れ替えるか考えています';
            else if (mine && view.swapped && view.ply === 1) text = `色が入れ替わり、${this.hotseat(view) ? this.nameOf(view.current) : 'あなた'}は紫です`;
            if (mine && this.selected >= 0) text += '（動かす先を選びます）';
        }
        $('#status').textContent = text;
    }

    renderBoard(view) {
        view = this.review.apply(view);   // 見返しの間は、過去の局面
        const mine = this.myTurn();
        const movable = mine ? new Set(view.moves.map(m => m.from)) : null;
        const targets = mine && this.selected >= 0 ? this.targetsOf(this.selected) : null;
        // 分かれ目の手の前の局面では、一番の手を盤に示す
        const turn = view.over ? this.turning.markAt(view.ply) : null;
        const hint = turn ? turn.best : this.hintCmd?.type === 'move' && mine ? { from: this.hintCmd.from, to: this.hintCmd.to } : null;
        $('#board').innerHTML = boardSvg({
            n: view.size,
            board: view.board,
            flip: this.flipped(view),
            selected: this.selected,
            targets,
            movable,
            last: view.lastMove ? { from: view.lastMove.from, to: view.lastMove.to } : null,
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
        const swapEvent = fresh.find(e => e.type === 'swap');
        if (swapEvent) {
            music.play('notify');
            this.toast(`${view.players[swapEvent.seat].name}が先後を入れ替えました`);
        }
        const move = [...fresh].reverse().find(e => e.type === 'move');
        // 音：自分の手は「動かす・取る」、CPU の手のあとは自分の番（2人で遊ぶときは、どちらの手も自分の手）。終わったら勝ち負け
        const twoPlayers = this.hotseat(view);
        const ending = view.over && !prev.over;
        if (move) {
            const mine = twoPlayers || move.seat === view.you;
            const name = move.capture ? 'capture' : mine ? 'place' : (this.myTurn() ? 'turn' : 'notify');
            music.play(ending ? 'place' : name);
        }
        if (ending) {
            const result = twoPlayers || view.winner === view.you ? 'win' : 'lose';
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
        const winnerColor = colorOf(v.winner, v.orangeSeat ?? 0);
        const title = twoPlayers ? `${this.nameOf(v.winner)}（${COLOR_NAME[winnerColor]}）の勝ち`
            : v.winner === v.you ? 'あなたの勝ち' : this.controller?.isOnline ? `${this.nameOf(v.winner)}の勝ち` : 'CPU の勝ち';
        const why = v.winReason === 'goal' ? '相手の端の列に届いた' : '相手の駒を全部取った';
        $('#result-title').textContent = title;
        $('#result-text').innerHTML = `<span class="score">${pieceSvg(winnerColor)}${why}</span>`;
        $('#result').showModal();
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
        this.toast(command.type === 'swap' ? 'おすすめ：先後を入れ替える' : 'おすすめの手に★を付けました');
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
export default withClockUI(UI, { game: 'breakthrough', notify: () => music.play('notify') });
