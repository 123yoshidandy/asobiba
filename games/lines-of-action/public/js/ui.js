/**
 * 画面（タイトル・ゲーム・終わり・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 * - 盤は木の盤（board-svg.js）。動かせる駒を押すと選び、動き先の候補（点・赤い枠＝取れる）を押すと動かす。ヒントは金の枠と★
 * - 目標は駒の連結。隣り合う同じ色の駒は線でつなぎ、席ごとに「いちばん大きい塊／駒の数」を出す
 */

import { SIDE_NAME, sideOfSeat, MAX_PLY, otherSide, boardAfter, isConnected } from './rules.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import Game from './game.js';
import { createGameView } from './game-view.js';
import { createReview, replayViews, paintReviewButtons, reviewStepOf, reviewLabel } from './review-kit.js';
import { normalizeLevel } from './cpu-player.js';
import { symbolsSvg, pieceSvg } from './art.js';
import { boardSvg } from './board-svg.js';
import { pic } from './help-pictures.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { getServerUrl, GAME } from './online-config.js';
import { recordResult, currentUser } from './netplay/user-stats.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { withClockUI, clockSetting } from './clock-ui.js';
import { FISCHER_PRESETS } from './clock-kit.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#cpu-level'));

const SETTINGS_KEY = 'lines-of-action.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const RESULT_DELAY_MS = 1300;
const LIMIT_WARN_PLY = 20;   // 手数の上限まで残りこれだけになったら、案内に出す

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const reduceMotion = () => !Motion.enabled(); // 動きを減らす設定のとき

function loadSettings(key = SETTINGS_KEY) {
    const defaults = { mode: 'cpu', level: 'normal', color: 1, setup: 'normal' };
    try {
        const saved = loadJson(key, {});
        return {
            mode: ['cpu', 'two'].includes(saved.mode) ? saved.mode : defaults.mode,
            level: normalizeLevel(saved.level ?? defaults.level),
            color: [1, 2].includes(saved.color) ? saved.color : defaults.color,
            setup: saved.setup === 'scrambled' ? 'scrambled' : defaults.setup
        };
    } catch {
        return defaults;
    }
}

function saveSettings(settings) {
    saveJson(SETTINGS_KEY, settings);
}

// タイトルの絵：駒が真ん中へ寄り集まってきた途中の盤（[行, 列]）
const TITLE_FIRST = [[2, 2], [2, 3], [3, 3], [3, 4], [4, 4], [4, 5], [5, 5], [1, 5], [6, 1], [0, 6]];
const TITLE_SECOND = [[3, 2], [4, 2], [5, 3], [5, 4], [6, 4], [6, 5], [2, 6], [3, 6], [4, 6], [7, 2]];

class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.hintCmd = null;
        this.view = null;
        this.lastSeq = 0;
        this.review = createReview({ fields: ['board', 'current', 'lastMove', 'ply', 'captured', 'pieces', 'largest', 'recent'] });
        this.anim = -1;          // 動かしたばかりの駒
        this.selected = -1;      // 選んでいる駒
        this.resultTimer = null;
        this.resultShown = false;
        $('#symbols').innerHTML = symbolsSvg();
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）。2人で、足りない席は CPU
        this.online = new NetplayLobby({
            settings: [clockSetting(FISCHER_PRESETS), { key: 'setup', label: '始めの並び', options: [{ value: 'normal', label: 'ふつう' }, { value: 'scrambled', label: '交互の並び' }] }, cpuLevelSetting()],
            title: 'ラインズ・オブ・アクション',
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
        this.selected = -1;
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
        const { mode, level, color, setup } = this.settings;
        const players = mode === 'two'
            ? [{ name: 'プレイヤー1', isCPU: false }, { name: 'プレイヤー2', isCPU: false }]
            : [{ name: currentUser() || 'あなた', isCPU: false }, { name: 'CPU', isCPU: true, cpuLevel: level }];
        if (mode === 'cpu' && color === 2) players.reverse();
        this.startGame({ players, options: { startedAt: Date.now(), ...(setup === 'scrambled' ? { scrambled: true } : {}) } });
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
        pick('#setup', 'setup');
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

    // 今の手番の陣営
    turnSide(view = this.view) {
        return sideOfSeat(view.current, view.firstSeat ?? 0);
    }

    // 手番の陣営の駒か
    isTurnPiece(piece, view = this.view) {
        return piece === this.turnSide(view);
    }

    // 駒 sq の動き先（Map：マス → 取れる駒の数）
    targetsOf(sq) {
        return new Map(this.view.moves.filter(m => m.from === sq).map(m => [m.to, m.capture]));
    }

    // 駒 from を動かすと相手の勝ちになる動き先（取ったことで、相手の駒だけがつながる）。取らない手では相手のつながりは変わらない
    losingTargets(from, targets) {
        const side = this.turnSide();
        return new Set([...targets].filter(([to, capture]) => {
            if (!capture) return false;
            const { board } = boardAfter(this.view.board, from, to);
            return !isConnected(board, side) && isConnected(board, otherSide(side));
        }).map(([to]) => to));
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
                if (this.losingTargets(sq, this.targetsOf(sq)).size) this.toast('×のマスは、取ると相手の駒がつながって負けます');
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
        const { mode, level, color, setup } = this.settings;
        const mark = (selector, value) => document.querySelectorAll(`${selector} button`).forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === String(value))));
        mark('#mode', mode);
        mark('#cpu-level', level);
        mark('#color', color);
        mark('#setup', setup);
        document.querySelectorAll('.cpu-only').forEach(el => el.classList.toggle('off', mode !== 'cpu'));
    }

    // 盤全体の小さな絵。駒を取り合っている途中の場面
    renderTitleArt() {
        const board = Array(64).fill(0);
        TITLE_FIRST.forEach(([r, c]) => { board[r * 8 + c] = 1; });
        TITLE_SECOND.forEach(([r, c]) => { board[r * 8 + c] = 2; });
        $('#title-art').innerHTML = boardSvg({ board, label: 'ラインズ・オブ・アクションの盤' });
    }

    renderHelp() {
        $('#help-body').innerHTML = `
            <h3>目的</h3>
            <p>8×8の盤で、12個ずつの駒を動かして、<b>自分の駒をすべて1つにつなげる</b>2人用のゲームです。縦・横・斜めに隣り合う駒はつながっていることになります。先に全部の駒がつながった側の勝ちです。黒（先手）が先に動かします。</p>
            ${pic('start')}
            <p>くわしい設定の「始めの並び」を<b>交互の並び</b>（スクランブルドエッグ）にすると、同じ24マスに、黒と白が外周に沿って1個ずつ交互に並びます。最初から相手の駒と絡み合うので、序盤が短くなります。動きと勝ち方は同じです。</p>
            <h3>駒の動き</h3>
            <p>駒は縦・横・斜めの8方向に動きます。進むマス数は、<b>その駒を通る一直線の上にある駒の数</b>（自分の駒も相手の駒も、動かす駒自身も数えます）にぴったり等しくなります。</p>
            ${pic('count')}
            <p>自分の駒は<b>飛び越せます</b>が、<b>相手の駒は飛び越せません</b>。止まるマスに自分の駒があってもいけません。</p>
            ${pic('jump')}
            <h3>取り方</h3>
            <p>止まるマスに相手の駒があれば、それを<b>取って</b>その場所に止まります。取った駒は盤から外れます。盤の上の駒の数が減ると、その線の駒の数も変わり、次に進める距離も変わります。</p>
            ${pic('capture')}
            <h3>勝ち</h3>
            <p>自分の駒がすべて1つにつながった側の勝ちです。駒が1つだけになれば、それもつながっていることになります。<b>1手で両方が同時につながったときは、動かした側の勝ち</b>。相手の駒を取った結果、相手だけがつながったときは、相手の勝ちです。</p>
            ${pic('connect')}
            <p>動かせる駒がない側は負けです。同じ局面が3回出たときは引き分け、240手に達したときも引き分けです。</p>
            <h3>操作</h3>
            <p>動かせる駒を押すと選ばれ、動かせるマスに点（取れるマスは赤い枠）が出ます。<b>×</b>が付いたマスは、そこで取ると相手の駒がつながって負けになります。そのマスを押すと動かします。もう一度同じ駒を押すと選びなおせます。直前の手は、動かす前と後のマスが色づきます。同じ色の隣り合う駒は線で結ばれ、名前の帯に「つながり（いちばん大きい塊の駒の数／全部の駒の数）」が出ます。上の帯の矢印で1手戻せます（待った。CPU 戦では、あなたの手とそのあとの CPU の手を戻します）。電球は、おすすめの手を教えます。CPU 戦では、先手（黒）と後手（白）のどちらを持つかを選べます。</p>
            <p>終局のあとは、対局者の欄の両側の ‹ ›で、手順を1手ずつ見返せます（オンラインで途中からつないだときは、つないだ所から）。</p>
            <h3>CPU の強さ</h3>
            <p>やさしい・ふつう・つよい の3つ。やさしいはほとんど思いつきで動かします。ふつうは、少し先を見て駒を寄せ集めますが、ときどき見落とします。つよいは、数手先まで読んで、相手のつなげる手をふさぎながら進めます。</p>`;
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
        const firstSeat = view.firstSeat ?? 0;
        // 席の順に並べる
        $('#players').innerHTML = [0, 1].map(seat => {
            const active = !view.over && view.current === seat;
            const thinking = active && view.players[seat].isCPU;
            const won = view.over && view.winner === seat;
            // オンラインでは、自分の欄がどれか分かるようにする（観戦は you が null）
            const mine = Boolean(this.controller?.isOnline) && view.you === seat;
            const side = sideOfSeat(seat, firstSeat);
            const taken = `つながり ${view.largest[seat]}/${view.pieces[seat]}`;
            return `<div class="player ${active ? 'active' : ''} ${thinking ? 'thinking' : ''} ${won ? 'won' : ''}" data-seat="${seat}">
                ${pieceSvg(side)}<span class="who"><span class="name">${mine ? 'あなた・' : ''}${escapeHtml(this.nameOf(seat))}</span><span class="goal" title="${SIDE_NAME[side]}">${taken}</span></span></div>`;
        }).join('');
    }

    renderStatus(view) {
        view = this.review.apply(view);   // 見返しの間は、過去の局面
        let text = '';
        if (!view.over) {
            const mine = view.myTurn;
            if (mine) text = this.hotseat(view) ? `${this.nameOf(view.current)}の番です` : 'あなたの番です';
            else text = view.players[view.current].isCPU ? 'CPU が考えています' : `${this.nameOf(view.current)}の番です`;
            if (mine && this.selected >= 0) text += '（動かす先を選びます）';
            // 終わりが近いときは、下の行で知らせる（repeat のないビューでは出さない）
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
            board: view.board,
            selected: this.selected,
            targets,
            lose: targets ? this.losingTargets(this.selected, targets) : null,
            movable,
            last: view.lastMove ? { from: view.lastMove.from, to: view.lastMove.to, captured: view.lastMove.captured } : null,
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
        const side = v.winner === null ? null : sideOfSeat(v.winner, v.firstSeat ?? 0);
        let title;
        if (v.winner === null) title = '引き分け';
        else if (twoPlayers) title = `${this.nameOf(v.winner)}（${SIDE_NAME[side]}）の勝ち`;
        else if (v.winner === v.you) title = 'あなたの勝ち';
        else title = this.controller?.isOnline ? `${this.nameOf(v.winner)}の勝ち` : 'CPU の勝ち';
        const why = {
            connect: '駒がすべて1つにつながった',
            stuck: '相手に動かせる駒がなくなった',
            repeat: '同じ局面が3回出た',
            limit: '240手に達した'
        }[v.winReason] ?? '';
        // つながって終わったとき、取りが関わった場合は理由を分けて出す
        const last = v.lastMove;
        let detail = why;
        if (v.winReason === 'connect' && last?.captured.length) {
            const loser = 1 - v.winner;
            if (last.seat !== v.winner) detail = `${this.nameOf(last.seat)}が駒を取ったことで、${this.nameOf(v.winner)}の駒がすべてつながった`;
            else if (v.largest[loser] === v.pieces[loser]) detail = '両方の駒が同時につながったので、動かした側の勝ち';
        }
        $('#result-title').textContent = title;
        $('#result-text').innerHTML = `<span class="score">${side ? pieceSvg(side) : ''}${escapeHtml(detail)}</span>`;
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
export default withClockUI(UI, { game: 'lines-of-action', notify: () => music.play('notify') });
