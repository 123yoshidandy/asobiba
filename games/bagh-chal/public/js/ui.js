/**
 * 画面（タイトル・ゲーム・終わり・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 * - 盤は 5×5 の交点25点（board-svg.js）。ヤギの番で手元にヤギがいるあいだは、空き点（黒い点）を押すと置く。
 *   そのあとは、動かせる駒を押すと選び、動き先の候補（点・赤い輪＝取れる）を押すと動かす。ヒントは金の輪と★
 */

import { GOAT_SIDE, TIGER, sideOfSeat, cellOf, CAPTURE_WIN, REPEAT_LIMIT, MAX_PLY, CELLS, POINTS, positionKey, hashKey } from './rules.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { normalizeLevel } from './cpu-player.js';
import { symbolsSvg, sidePieceSvg, SIDE_NAME } from './art.js';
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

const SETTINGS_KEY = 'bagh-chal.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const RESULT_DELAY_MS = 1300;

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

// タイトルの絵：トラが、ヤギの並びに飛びかかる盤（[行, 列]）
const TITLE_GOATS = [[1, 1], [1, 2], [2, 3], [3, 1], [3, 2], [4, 2], [2, 0]];
const TITLE_TIGERS = [[1, 3], [2, 2], [4, 0], [4, 4]];

class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.hintCmd = null;
        this.view = null;
        this.lastSeq = 0;
        this.anim = -1;          // 置いた・動かしたばかりの駒
        this.selected = -1;      // 選んでいる駒
        this.resultTimer = null;
        this.resultShown = false;
        // 終局のあとの見返し（盤と欄を描くのに使う、手で変わる項目）
        this.review = createReview({ fields: ['board', 'current', 'phase', 'ply', 'lastMove', 'winner', 'inHand', 'onBoard', 'captured', 'winReason', 'winSq'] });
        $('#symbols').innerHTML = symbolsSvg();
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）。2人で、足りない席は CPU
        this.online = new NetplayLobby({
            title: 'バグ・チャル',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 700,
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
        const { mode, level, color } = this.settings;
        const players = mode === 'two'
            ? [{ name: 'プレイヤー1', isCPU: false }, { name: 'プレイヤー2', isCPU: false }]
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
        return sideOfSeat(view.current, view.goatSeat ?? 0);
    }

    // 手番の陣営の駒か（陣営の番号は駒の番号と同じ）
    isTurnPiece(piece, view = this.view) {
        return piece === this.turnSide(view);
    }

    // いまヤギを置く番か（手元にヤギがいるあいだ）
    placing(view = this.view) {
        return this.turnSide(view) === GOAT_SIDE && view.inHand > 0;
    }

    // 選んだ駒から動ける先 Map（点 → 飛び越えて取るなら 1）
    targetsOf(from) {
        const map = new Map();
        for (const m of this.view.moves) if (m.kind === 'move' && m.from === from) map.set(m.to, m.capture);
        return map;
    }

    // 駒 sq から動ける先があるか
    hasMovesFrom(sq) {
        return this.view.moves.some(m => m.kind === 'move' && m.from === sq);
    }

    send(command) {
        this.selected = -1;
        this.hintCmd = null;
        this.controller?.send(command);
    }

    onCell(sq) {
        if (!this.myTurn()) return;
        const view = this.view;
        if (this.placing(view)) {
            if (view.moves.some(m => m.to === sq)) return this.send({ type: 'place', to: sq });
            music.play('error');
            this.toast(view.board[sq] ? 'そこにはもう駒があります。空いている点に置きます' : 'そこには置けません');
            return;
        }
        if (this.selected >= 0 && this.targetsOf(this.selected).has(sq)) return this.send({ type: 'move', from: this.selected, to: sq });
        if (this.isTurnPiece(view.board[sq])) {
            if (this.selected === sq) this.selected = -1;
            else if (this.hasMovesFrom(sq)) {
                this.selected = sq;
                music.play('select');
            } else {
                music.play('error');
                this.toast('その駒は、いまは動かせません');
                return;
            }
            this.renderBoard(view);
            this.renderStatus(view);
            return;
        }
        if (this.selected >= 0) {
            music.play('error');
            this.toast('そこへは動かせません');
            this.selected = -1;
            this.render();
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
        const { mode, level, color } = this.settings;
        const mark = (selector, value) => document.querySelectorAll(`${selector} button`).forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === String(value))));
        mark('#mode', mode);
        mark('#cpu-level', level);
        mark('#color', color);
        document.querySelectorAll('.cpu-only').forEach(el => el.classList.toggle('off', mode !== 'cpu'));
    }

    // 盤全体の小さな絵。トラが、ヤギの並びに飛びかかる場面
    renderTitleArt() {
        const board = Array(CELLS).fill(0);
        TITLE_GOATS.forEach(([r, c]) => { board[cellOf(r, c)] = 1; });
        TITLE_TIGERS.forEach(([r, c]) => { board[cellOf(r, c)] = 2; });
        $('#title-art').innerHTML = boardSvg({ board, label: 'バグ・チャルの盤' });
    }

    renderHelp() {
        $('#help-body').innerHTML = `
            <h3 data-tab="目的">目的</h3>
            <p>ネパールに古くから伝わる、<b>4頭のトラ</b>と<b>20頭のヤギ</b>が戦う2人用の盤ゲームです。トラは、ヤギを<b>${CAPTURE_WIN}頭取れば勝ち</b>。ヤギは、<b>トラ4頭をすべて動けなくすれば勝ち</b>です。</p>
            <p>5×5の線の交点（25点）が盤で、駒は点の上に置きます。<b>ヤギが先手</b>です。</p>
            ${pic('start')}
            <h3 data-tab="動き">ヤギの番：置く、そして動かす</h3>
            <p>ヤギは、手元の20頭を<b>1手に1頭ずつ、空いている点のどこかに置きます</b>。置いているあいだは、盤の上のヤギを動かすことはできません。20頭を置き終えたら、そのあとは<b>線でつながった隣の空き点へ1つ</b>ずつ動かします（後ろへも、横へも）。</p>
            ${pic('place')}
            ${pic('goat')}
            <h3 data-tab="動き">トラの動き</h3>
            <p>トラは、最初から盤の四隅にいて、毎回<b>線でつながった隣の空き点へ1つ</b>動かします。ヤギと同じく、駒のいる点には入れません。</p>
            ${pic('step')}
            <h3 data-tab="動き">飛び越えて取る</h3>
            <p>隣にヤギがいて、その<b>同じ線の向こう側の点が空いていれば、飛び越えてヤギを取れます</b>。取ったヤギは盤から消えます。取れるのは<b>1手に1頭まで</b>で、取るのは義務ではありません。ヤギは、向こう側の点を自分たちの駒で埋めておけば飛び越えられません（盤の端のヤギも、向こうに点がないので取られません）。</p>
            ${pic('jump')}
            <h3 data-tab="動き">斜めの線</h3>
            <p>縦横の線は全部の点にありますが、<b>斜めの線は、四隅・中央・各辺の真ん中など13の点だけ</b>に引かれています（盤の絵で、斜めの線が通る点です）。斜めに動く・飛び越えるときも、この線に沿います。</p>
            ${pic('lines')}
            <h3 data-tab="終わり">勝ち負け</h3>
            <p>トラが<b>ヤギを${CAPTURE_WIN}頭取れば、トラの勝ち</b>。トラの番に、<b>4頭とも動けなければ、ヤギの勝ち</b>です（歩ける点も、飛び越せるヤギもない）。20頭を置き終えたあとにヤギが動かせなくなったときは、トラの勝ちです。</p>
            ${pic('trap')}
            <p><b>同じ局面（盤・手番・手元のヤギの数）が3回</b>になったときと、${MAX_PLY}手に達したときは、引き分けです。同じ局面が2回目になると、盤の上の案内に出ます。</p>
            <h3 data-tab="操作">操作</h3>
            <p>ヤギを置く番は、空いている点（黒い点）を押すと置けます。動かす番は、動かせる駒を押すと選ばれ、動かせる点に黒い点（取れる点は赤い輪）が出ます。その点を押すと動かします。上の帯の矢印で1手戻せます（待った。CPU 戦では、あなたの手とそのあとの CPU の手を戻します）。電球は、おすすめの手を教えます。CPU 戦では、ヤギとトラのどちらを持つかを選べます。</p>
            <p>終局のあとは、対局者の欄の両側の ‹ ›で、手順を1手ずつ見返せます（オンラインで途中からつないだときは、つないだ所から）。</p>
            <h3 data-tab="操作">CPU の強さ</h3>
            <p>やさしい・ふつう・つよい の3つ。やさしいはほとんど思いつきで動かします。ふつうは、少し先を見て動かしますが、ときどき見落とします。つよいは、トラの動ける先・ヤギの囲み・飛び越されそうな羽を見ながら、数手先まで読みます。</p>`;
    }

    // ---- ゲーム画面 ----

    render() {
        if (!this.controller) return;
        const view = this.controller.getView();
        const prev = this.view;
        this.view = view;
        // 選んだ駒が動かせなくなった（手番が替わった・待ったなど）ら、選びなおす
        if (this.selected >= 0 && (!this.myTurn() || !this.hasMovesFrom(this.selected))) this.selected = -1;
        this.review.record(view);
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
        this.render();
    }

    // 席の呼び名（CPU 戦は「あなた」「CPU」、2人で遊ぶときは「プレイヤー1」「プレイヤー2」）
    nameOf(seat) {
        return this.view.players[seat].name;
    }

    renderPlayers(view) {
        view = this.review.apply(view);   // 見返しの間は、過去の局面
        const goatSeat = view.goatSeat ?? 0;
        // 席の順に並べる
        $('#players').innerHTML = [0, 1].map(seat => {
            const active = !view.over && view.current === seat;
            const thinking = active && view.players[seat].isCPU;
            const won = view.over && view.winner === seat;
            // オンラインでは、自分の欄がどれか分かるようにする（観戦は you が null）
            const mine = Boolean(this.controller?.isOnline) && view.you === seat;
            const side = sideOfSeat(seat, goatSeat);
            const info = side === GOAT_SIDE ? `手元${view.inHand} 取られ${view.captured}` : `取った${view.captured}／${CAPTURE_WIN}頭`;
            return `<div class="player ${active ? 'active' : ''} ${thinking ? 'thinking' : ''} ${won ? 'won' : ''}" data-seat="${seat}">
                ${sidePieceSvg(side)}<span class="who"><span class="name">${mine ? 'あなた・' : ''}${escapeHtml(this.nameOf(seat))}</span><span class="goal">${SIDE_NAME[side]}・${info}</span></span></div>`;
        }).join('');
    }

    renderStatus(view) {
        let text = '';
        if (!view.over) {
            const mine = view.myTurn;
            if (mine) text = this.hotseat(view) ? `${this.nameOf(view.current)}の番です` : 'あなたの番です';
            else text = view.players[view.current].isCPU ? 'CPU が考えています' : `${this.nameOf(view.current)}の番です`;
            if (mine && this.placing(view)) text += '（空いている点にヤギを置きます）';
            else if (mine && this.selected >= 0) text += '（動かす先を選びます）';
            else if (mine) text += '（動かす駒を選びます）';
            // 同じ局面があと1回で引き分けになることは、下の行に出す
            const seen = view.repeats?.[hashKey(positionKey(view.board, this.turnSide(view), view.inHand))] ?? 0;
            if (seen >= REPEAT_LIMIT - 1) text += `\n同じ局面が${seen}回目（もう1回で引き分け）`;
        }
        $('#status').textContent = text;
    }

    // 動けないトラの点（終わりの画面で、囲まれたトラに印を付ける）
    trappedTigers(view) {
        if (!view.over || view.winReason !== 'trapped') return [];
        return POINTS.filter(sq => view.board[sq] === TIGER);
    }

    renderBoard(view) {
        view = this.review.apply(view);   // 見返しの間は、過去の局面
        const mine = this.myTurn();
        const placing = mine && this.placing(view);
        // 置く番は、置ける点すべてに黒い点。動かす番は、選んだ駒の動き先
        const targets = placing ? new Map(view.moves.map(m => [m.to, 0])) : mine && this.selected >= 0 ? this.targetsOf(this.selected) : null;
        const movable = mine && !placing ? new Set(view.moves.map(m => m.from)) : null;
        const hint = this.hintCmd && mine ? { from: this.hintCmd.type === 'move' ? this.hintCmd.from : -1, to: this.hintCmd.to } : null;
        $('#board').innerHTML = boardSvg({
            board: view.board,
            selected: this.selected,
            targets,
            movable,
            last: view.lastMove ? { from: view.lastMove.from, to: view.lastMove.to, captured: view.lastMove.captured } : null,
            hint,
            win: view.over ? (view.winSq ?? -1) : -1,
            trapped: this.trappedTigers(view),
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
        // 音：自分の手は「置く・取る」、CPU の手のあとは自分の番（2人で遊ぶときは、どちらの手も自分の手）。終わったら勝ち負け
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
        const side = v.winner === null ? null : sideOfSeat(v.winner, v.goatSeat ?? 0);
        let title;
        if (v.winner === null) title = '引き分け';
        else if (twoPlayers) title = `${this.nameOf(v.winner)}（${SIDE_NAME[side]}）の勝ち`;
        else if (v.winner === v.you) title = 'あなたの勝ち';
        else title = this.controller?.isOnline ? `${this.nameOf(v.winner)}の勝ち` : 'CPU の勝ち';
        const why = {
            captured: `ヤギを${CAPTURE_WIN}頭取った`,
            trapped: 'トラをすべて動けなくした',
            stuck: 'ヤギが動かせなくなった',
            repeat: `同じ局面が${REPEAT_LIMIT}回になった`,
            limit: '手数の上限に達した'
        }[v.winReason] ?? '';
        $('#result-title').textContent = title;
        $('#result-text').innerHTML = `<span class="score">${side ? sidePieceSvg(side) : ''}${why}</span>`;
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
        this.toast(command.type === 'place' ? 'おすすめの点に★を付けました' : 'おすすめの手に★を付けました');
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
export default withClockUI(UI, { game: 'bagh-chal', notify: () => music.play('notify') });
