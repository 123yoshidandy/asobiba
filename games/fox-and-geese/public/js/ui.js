/**
 * 画面（タイトル・ゲーム・終わり・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 * - 盤は十字の33点（board-svg.js）。動かせる駒を押すと選び、動き先の候補（点・赤い輪＝取れる）を押すと動かす。ヒントは金の輪と★
 * - きつねの飛び越えの連続：着地点を順に押す。続けて飛べるあいだは、いまの着地点をもう一度押すとそこで止まる
 */

import { FOX_SIDE, GEESE_SIDE, sideOfSeat, normalizeVariant, normalizeGeese, startBoard, cellOf, VARIANT_NAME, MIN_GEESE, STALL_LIMIT } from './rules.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { normalizeLevel } from './cpu-player.js';
import { symbolsSvg, pieceSvg, sidePieceSvg, SIDE_NAME } from './art.js';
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
import { withClockUI, clockSetting } from './clock-ui.js';
import { FISCHER_PRESETS } from './clock-kit.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#cpu-level'));

const SETTINGS_KEY = 'fox-and-geese.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const RESULT_DELAY_MS = 1300;
const REPEAT_GUARD_MS = 450;   // 着地点を選んだ直後は、同じ点の押し直し（そこで止める）を受けない

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const reduceMotion = () => !Motion.enabled(); // 動きを減らす設定のとき

function loadSettings(key = SETTINGS_KEY) {
    const defaults = { mode: 'cpu', level: 'normal', color: 1, variant: 'ortho', geese: 15 };
    try {
        const saved = loadJson(key, {});
        return {
            mode: ['cpu', 'two'].includes(saved.mode) ? saved.mode : defaults.mode,
            level: normalizeLevel(saved.level ?? defaults.level),
            color: [1, 2].includes(saved.color) ? saved.color : defaults.color,
            variant: normalizeVariant(saved.variant ?? defaults.variant),
            geese: normalizeGeese(saved.geese ?? defaults.geese)
        };
    } catch {
        return defaults;
    }
}

function saveSettings(settings) {
    saveJson(SETTINGS_KEY, settings);
}

// タイトルの絵：きつねが、がちょうの列に飛びかかる盤（[行, 列]）
const TITLE_GEESE = [[4, 0], [4, 1], [4, 2], [4, 4], [4, 5], [4, 6], [5, 2], [5, 3], [5, 4], [6, 2], [6, 3], [6, 4], [3, 1], [3, 5], [3, 3]];
const TITLE_FOX = [2, 3];

class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.hintCmd = null;
        this.view = null;
        this.lastSeq = 0;
        this.anim = -1;          // 動かしたばかりの駒
        this.selected = -1;      // 選んでいる駒
        this.path = [];          // きつねの飛び越えの途中（始めの点から、着いた点まで）
        this.resultTimer = null;
        this.resultShown = false;
        // 終局のあとの見返し（盤と欄を描くのに使う、手で変わる項目）
        this.review = createReview({ fields: ['board', 'current', 'phase', 'ply', 'lastMove', 'winner', 'left', 'captured', 'winReason', 'winSq'] });
        $('#symbols').innerHTML = symbolsSvg();
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）。2人で、足りない席は CPU
        this.online = new NetplayLobby({
            title: 'きつねとがちょう',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 700,
            minPlayers: 2,
            maxPlayers: 2,
            settings: [clockSetting(FISCHER_PRESETS),
                { key: 'variant', label: '盤', options: [{ value: 'ortho', label: '十字の盤' }, { value: 'diag', label: '斜めの線あり' }] },
                { key: 'geese', label: 'がちょうの数', options: [{ value: '13', label: '13羽' }, { value: '15', label: '15羽' }, { value: '17', label: '17羽' }] },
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
        this.path = [];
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
        const { mode, level, color, variant, geese } = this.settings;
        const players = mode === 'two'
            ? [{ name: 'プレイヤー1', isCPU: false }, { name: 'プレイヤー2', isCPU: false }]
            : [{ name: currentUser() || 'あなた', isCPU: false }, { name: 'CPU', isCPU: true, cpuLevel: level }];
        if (mode === 'cpu' && color === 2) players.reverse();
        this.startGame({ players, options: { startedAt: Date.now(), variant, geese } });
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
        this.path = [];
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
        pick('#variant', 'variant');
        pick('#geese', 'geese', Number);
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
            if (!cell) return;
            const sq = Number(cell.dataset.sq);
            // 二度押しで番が終わらないようにする（キーボードは通す）
            if (event.detail > 0 && this.picked?.sq === sq && performance.now() < this.picked.until) return;
            this.onCell(sq);
        });
    }

    // ---- 操作 ----

    myTurn() {
        const v = this.view;
        return !!v && !v.over && v.myTurn;
    }

    // 今の手番の陣営
    turnSide(view = this.view) {
        return sideOfSeat(view.current, view.foxSeat ?? 0);
    }

    // 手番の陣営の駒か（きつねは 2、がちょうは 1）
    isTurnPiece(piece, view = this.view) {
        return this.turnSide(view) === FOX_SIDE ? piece === 2 : piece === 1;
    }

    // いまの手の途中（選んだ駒から、path の点まで）の、次に押せる点 Map（点 → 飛び越えなら 1）
    nextTargets() {
        const cur = this.path.length ? this.path : [this.selected];
        const map = new Map();
        for (const m of this.view.moves) {
            if (m.path.length <= cur.length || !cur.every((v, i) => m.path[i] === v)) continue;
            const to = m.path[cur.length];
            const from = cur[cur.length - 1];
            const jump = Math.abs(Math.floor(to / 7) - Math.floor(from / 7)) > 1 || Math.abs((to % 7) - (from % 7)) > 1;
            map.set(to, jump ? 1 : 0);
        }
        return map;
    }

    // 駒 sq から動ける先があるか
    hasMovesFrom(sq) {
        return this.view.moves.some(m => m.from === sq);
    }

    send(path) {
        this.selected = -1;
        this.path = [];
        this.hintCmd = null;
        this.controller?.send({ type: 'move', path });
    }

    onCell(sq) {
        if (!this.myTurn()) return;
        const view = this.view;
        if (this.selected >= 0) {
            const cur = this.path.length ? this.path : [this.selected];
            const next = this.nextTargets();
            if (next.has(sq)) {
                const path = [...cur, sq];
                const extendable = view.moves.some(m => m.path.length > path.length && path.every((v, i) => m.path[i] === v));
                if (!extendable) return this.send(path);
                this.path = path;
                this.picked = { sq, until: performance.now() + REPEAT_GUARD_MS };
                music.play('select');
                this.render();
                return;
            }
            // いまの着地点をもう一度押すと、そこで止まる
            if (this.path.length > 1 && sq === this.path.at(-1)) return this.send(this.path);
            // 始めの点（選んだ駒）を押したら、選びかけの道を解く
            if (this.path.length > 1 && sq === this.path[0]) return this.cancelPath();
        }
        if (this.isTurnPiece(view.board[sq]) && !(this.path.length > 1)) {
            if (this.selected === sq) this.selected = -1;
            else if (this.hasMovesFrom(sq)) {
                this.selected = sq;
                this.path = [];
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
            if (this.path.length <= 1) { this.selected = -1; this.path = []; }
            this.render();
        }
    }

    // 選びかけの道と、駒の選択を解いて描き直す
    cancelPath() {
        this.selected = -1;
        this.path = [];
        this.picked = null;
        music.play('cancel');
        this.render();
    }

    undo() {
        // 飛び越えの途中なら、前の手は戻さず、まず選びかけを解く
        if (this.path.length > 1) return this.cancelPath();
        this.selected = -1;
        this.path = [];
        if (!this.controller?.undo()) return;
        music.play('cancel');
        this.resultTimer?.();
        this.resultTimer = null;
        $('#result').close();
    }

    // ---- タイトル・遊び方 ----

    renderSetup() {
        const { mode, level, color, variant, geese } = this.settings;
        const mark = (selector, value) => document.querySelectorAll(`${selector} button`).forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === String(value))));
        mark('#mode', mode);
        mark('#cpu-level', level);
        mark('#color', color);
        mark('#variant', variant);
        mark('#geese', geese);
        document.querySelectorAll('.cpu-only').forEach(el => el.classList.toggle('off', mode !== 'cpu'));
    }

    // 盤全体の小さな絵。きつねが、がちょうの列に飛びかかる場面
    renderTitleArt() {
        const board = Array(49).fill(0);
        TITLE_GEESE.forEach(([r, c]) => { board[cellOf(r, c)] = 1; });
        board[cellOf(TITLE_FOX[0], TITLE_FOX[1])] = 2;
        $('#title-art').innerHTML = boardSvg({ variant: 'diag', board, label: 'きつねとがちょうの盤' });
    }

    renderHelp() {
        $('#help-body').innerHTML = `
            <h3>目的</h3>
            <p>十字の形をした盤で、<b>1匹のきつね</b>と<b>13〜17羽のがちょう</b>が戦います。がちょうは、力を合わせて<b>きつねを追いつめ、動けなくすれば勝ち</b>。きつねは、<b>がちょうを飛び越えて取り、${MIN_GEESE}羽より少なくすれば勝ち</b>（もう囲めなくなります）。きつねが先手です。</p>
            ${pic('start')}
            <h3>がちょうの動き</h3>
            <p>がちょうは、線でつながった隣の空いている点へ、<b>前（上）か横に1つ</b>だけ動けます。<b>後ろへは戻れません</b>。斜めの線がある盤では、斜め前にも動けます。</p>
            ${pic('goose')}
            <h3>きつねの動き</h3>
            <p>きつねは、どの向きの隣の空いている点へも1つ動けます（後ろへも）。</p>
            ${pic('step')}
            <h3>飛び越えて取る</h3>
            <p>隣にがちょうがいて、その<b>すぐ向こうの点が空いていれば、飛び越えて取れます</b>。取ったあと、また飛び越せるなら、同じ番のうちに<b>続けて何羽でも</b>取れます（途中で止まってもよく、取るのは義務ではありません）。</p>
            ${pic('jump')}
            ${pic('chain')}
            <p>がちょうは、列を組んで、すぐ後ろの点も埋めておけば飛び越えられません。</p>
            <h3>勝ち負け</h3>
            <p>がちょうは、きつねが<b>1歩も飛び越しも動けなくなれば</b>勝ち。きつねは、がちょうが<b>${MIN_GEESE}羽より少なくなる</b>か、がちょうが動かせなくなれば勝ちです。がちょうが<b>前へ進まず横にだけ${STALL_LIMIT}回続けて動かす</b>と、待つだけになるのでがちょうの負けです（取られたときと、前へ進んだときに数え直します）。ほとんど起きませんが、800手に達すると引き分けです。</p>
            ${pic('trap')}
            <h3>盤とがちょうの数</h3>
            <p>タイトルで、<b>十字の盤</b>（縦横の線だけ）と<b>斜めの線あり</b>の盤を選べます。がちょうは13・15・17羽（多いほどがちょうが有利）。</p>
            ${pic('diag')}
            <h3>操作</h3>
            <p>動かせる駒を押すと選ばれ、動かせる点に黒い点（取れる点は赤い輪）が出ます。その点を押すと動かします。きつねが飛び越えたあと続けて飛べるときは、次の着地点を押します。<b>そこで止めるときは、いまの着地点をもう一度押します</b>。飛ぶのをやめて選び直すときは、始めの点（選んだきつね）を押します。上の帯の矢印で1手戻せます（待った。CPU 戦では、あなたの手とそのあとの CPU の手を戻します）。電球は、おすすめの手を教えます。CPU 戦では、きつねとがちょうのどちらを持つかを選べます。</p>
            <p>終局のあとは、対局者の欄の両側の ‹ ›で、手順を1手ずつ見返せます（オンラインで途中からつないだときは、つないだ所から）。</p>
            <h3>CPU の強さ</h3>
            <p>やさしい・ふつう・つよい の3つ。やさしいはほとんど思いつきで動かします。ふつうは、少し先を見て動かします。つよいは、きつねの逃げ道・がちょうの列を見ながら、数手先まで読みます。</p>`;
    }


    // ---- ゲーム画面 ----

    render() {
        if (!this.controller) return;
        const view = this.controller.getView();
        const prev = this.view;
        this.view = view;
        // 選んだ駒が動かせなくなった（手番が替わった・待ったなど）ら、選びなおす
        if (this.selected >= 0 && (!this.myTurn() || !this.hasMovesFrom(this.selected))) { this.selected = -1; this.path = []; }
        this.review.record(view);
        this.playEvents(view, prev);
        this.renderPlayers(view);
        this.renderStatus(view);
        this.renderBoard(view);
        $('#undo').disabled = !view.canUndo && this.path.length <= 1;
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
        const foxSeat = view.foxSeat ?? 0;
        // 席の順に並べる
        $('#players').innerHTML = [0, 1].map(seat => {
            const active = !view.over && view.current === seat;
            const thinking = active && view.players[seat].isCPU;
            const won = view.over && view.winner === seat;
            // オンラインでは、自分の欄がどれか分かるようにする（観戦は you が null）
            const mine = Boolean(this.controller?.isOnline) && view.you === seat;
            const side = sideOfSeat(seat, foxSeat);
            const left = side === GEESE_SIDE ? `残り${view.left}羽` : `取った${view.captured}羽`;
            return `<div class="player ${active ? 'active' : ''} ${thinking ? 'thinking' : ''} ${won ? 'won' : ''}" data-seat="${seat}">
                ${sidePieceSvg(side)}<span class="who"><span class="name">${mine ? 'あなた・' : ''}${escapeHtml(this.nameOf(seat))}</span><span class="goal">${SIDE_NAME[side]}・${left}</span></span></div>`;
        }).join('');
    }

    renderStatus(view) {
        let text = '';
        if (!view.over) {
            const mine = view.myTurn;
            if (mine) text = this.hotseat(view) ? `${this.nameOf(view.current)}の番です` : 'あなたの番です';
            else text = view.players[view.current].isCPU ? 'CPU が考えています' : `${this.nameOf(view.current)}の番です`;
            if (mine && this.path.length > 1) text += '（続けて飛ぶか、いまの点をもう一度押して止めます）';
            else if (mine && this.selected >= 0) text += '（動かす先を選びます）';
            // がちょうの番：前へ進まない手の残り。駒を選んだあとも出し続ける（1行に収まるよう、番の文と入れ替える）
            if (mine && view.stall >= STALL_LIMIT - 4 && this.turnSide(view) === GEESE_SIDE) {
                const left = STALL_LIMIT - view.stall;
                const warn = left === 1 ? '次に前へ進まないと負け' : `あと${left}回、前へ進まないと負け`;
                text = this.selected >= 0 ? `動かす先を選びます（${warn}）` : `${text}（${warn}）`;
            }
        }
        $('#status').textContent = text;
    }

    renderBoard(view) {
        view = this.review.apply(view);   // 見返しの間は、過去の局面
        const mine = this.myTurn();
        const movable = mine ? new Set(view.moves.map(m => m.from)) : null;
        const targets = mine && this.selected >= 0 ? this.nextTargets() : null;
        const hint = this.hintCmd?.type === 'move' && mine ? { from: this.hintCmd.path[0], to: this.hintCmd.path.at(-1) } : null;
        $('#board').innerHTML = boardSvg({
            variant: view.variant,
            board: view.board,
            selected: this.selected,
            targets,
            movable,
            path: this.path.slice(1),
            put: this.path.length > 1 ? [this.path.at(-1)] : [],
            last: view.lastMove ? { from: view.lastMove.from, to: view.lastMove.to, captured: view.lastMove.captured } : null,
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
        const side = v.winner === null ? null : sideOfSeat(v.winner, v.foxSeat ?? 0);
        let title;
        if (v.winner === null) title = '引き分け';
        else if (twoPlayers) title = `${this.nameOf(v.winner)}（${SIDE_NAME[side]}）の勝ち`;
        else if (v.winner === v.you) title = 'あなたの勝ち';
        else title = this.controller?.isOnline ? `${this.nameOf(v.winner)}の勝ち` : 'CPU の勝ち';
        const why = {
            trapped: 'きつねを動けなくした',
            thin: `がちょうが${MIN_GEESE}羽より少なくなった`,
            blocked: 'がちょうが動かせなくなった',
            stall: 'がちょうが前へ進まなかった',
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
export default withClockUI(UI, { game: 'fox-and-geese', notify: () => music.play('notify') });
