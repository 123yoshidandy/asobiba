/**
 * 画面（タイトル・ゲーム・終わり・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * ピースの置き方
 * - 下の置き場のピースを押して選ぶ。盤の上に、置ける位置があればそこに、なければ中央に影が出る
 * - 盤の上で指を動かすと、影がその分だけ動く（指でピースが隠れないように、指の下ではなく動いた分だけ動かす）
 *   押しただけなら、押したマスに影の中心を寄せる
 * - 回す・裏返すで向きを変える（影の中心は動かさない）。置ける位置なら「✓」で置く
 * - 三角の盤（view.trigon）は SVG で描く。駒は60度ずつ回り、影は向き（▲▼）が合うマスにだけ動く
 */

import { SIZE, COLORS, COLOR_NAMES, PIECES, PIECE_ORDER, SHARED, DUO_SIZE, DUO_STARTS, canPlaceCells, placeProblem, placedCells, anchors, legalMoves, MIN_PLAYERS, MAX_PLAYERS } from './game.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { normalizeLevel } from './cpu-player.js';
import Game from './game.js';
import { createGameView } from './game-view.js';
import { createReview, replayViews, reviewStepOf, reviewLabel, paintReviewButtons } from './review-kit.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import * as Motion from './motion/motion.js';
import { TRI_ORDER, pieceOf, triGeometry, trianglePoints, triMarks, triPieceSvg, rotateTri, flipTri } from './trigon.js';
import { renderHelpPictures } from './help-pictures.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#cpu-level'));

const GAME = 'blokus';
const SETTINGS_KEY = 'blokus.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3'];
const RESULT_DELAY_MS = 900;
const TAP_PX = 8;     // これより動かなければ「押しただけ」

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = loadJson(key, {});
        return {
            count: [2, 3, 4].includes(saved.count) ? saved.count : 4,
            level: normalizeLevel(saved.level),
            scoring: ['basic', 'advanced'].includes(saved.scoring) ? saved.scoring : 'advanced',
            board: ['duo', 'trigon'].includes(saved.board) ? saved.board : 'standard'
        };
    } catch {
        return { count: 4, level: 'normal', scoring: 'advanced', board: 'standard' };
    }
}

function saveSettings(settings) {
    saveJson(SETTINGS_KEY, settings);
}

// ピースの小さな絵（SVG）
export function pieceSvg(piece, orient = 0, color = 'blue', cell = 7) {
    if (!PIECES[piece]) return triPieceSvg(piece, orient, color);
    const cells = PIECES[piece].orientations[orient];
    const w = Math.max(...cells.map(([x]) => x)) + 1;
    const h = Math.max(...cells.map(([, y]) => y)) + 1;
    return `<svg class="piece-svg c-${color}" width="${w * cell}" height="${h * cell}" viewBox="0 0 ${w} ${h}" aria-hidden="true">${cells.map(([x, y]) => `<rect x="${x + 0.06}" y="${y + 0.06}" width=".88" height=".88" rx=".14"/>`).join('')}</svg>`;
}

const rotateOrient = (t) => (t < 4 ? (t + 1) % 4 : 4 + ((t + 1) % 4));
const flipOrient = (t) => (t < 4 ? t + 4 : t - 4);

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.selected = null;     // { piece, orient, x, y }
        this.orients = {};        // ピースごとに、最後に使った向き
        this.lastSeq = 0;
        this.resultTimer = () => {}; // 結果を出す予約を取り消す関数
        // 終局のあとの見返し（盤と欄を描くのに使う、手で変わる項目）。手数は、置いたピースの数
        this.review = createReview({
            fields: ['board', 'colors', 'players', 'current', 'turn', 'lastMove', 'sharedNext'],
            plyOf: (view) => view.colors.reduce((n, c) => n + c.placed, 0)
        });
        this.drag = null;
        this.buildBoard(SIZE);
        this.bindStatic();
        // 動きの速さ：CSS の動きの長さに倍率を掛け、「なし」なら動かさない
        const applyScale = () => document.documentElement.style.setProperty('--motion-scale', String(Motion.speedScale()));
        applyScale();
        Motion.onSpeedChange(applyScale);
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'ブロックス',
            game: 'blokus',
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 650,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [
                { key: 'board', label: '盤', options: [{ value: 'standard', label: '20×20' }, { value: 'duo', label: '14×14（2人）' }, { value: 'trigon', label: '三角' }] },
                cpuLevelSetting()
            ],
            onStart: (controller) => this.begin(controller),
            onUpdate: () => this.render(),
            onError: (message) => {
                music.play('error');
                this.toast(message);
            },
            onExit: () => this.showTitle()
        });
        // ロビーの人数の表示と「CPU を追加」は、部屋の設定に合わせる（サーバーの maxPlayersFor と同じ）
        Object.defineProperty(this.online, 'maxPlayers', {
            get: () => {
                const settings = this.online.controller?.lobby?.settings ?? {};
                return settings.board === 'duo' ? 2 : MAX_PLAYERS;
            }
        });
        this.renderTitleArt();
        renderHelpPictures(document.getElementById('help'));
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
                onUpdate: () => this.render(),
                onError: (message) => {
                    music.play('error');
                    this.toast(message);
                }
            });
        } catch (error) {
            console.error(error);
            clearSavedGame();
            this.showTitle();
            return;
        }
        this.begin(controller);
    }

    // 待った（CPU 戦だけ）：直前の自分の手の前に戻して、画面を描き直す
    undo() {
        if (this.controller?.isOnline || !this.controller?.undo()) return;
        this.resultTimer();
        this.shownResult = null;
        this.selected = null;
        this.begin(this.controller);
        music.play('cancel');
    }

    // ローカル対戦とオンライン対戦で同じ：前の対戦の表示を消して、コントローラーのビューを描く
    begin(controller) {
        if (this.controller !== controller) this.stopGame();
        // オンラインの再戦は同じコントローラーで始まるので、前の結果の窓をここで閉じる
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        this.view = null;
        this.selected = null;
        this.review.reset();
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.lastSeq = this.controller.getView().events.at(-1)?.seq ?? 0;
        this.render();
        if (!controller.isOnline) controller.scheduleCpu();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const { level, scoring, board } = this.settings;
        const count = board === 'duo' ? 2 : this.settings.count;
        const players = [{ name: currentUser() || 'あなた', isCPU: false },
            ...CPU_NAMES.slice(0, count - 1).map(name => ({ name, isCPU: true, cpuLevel: level }))];
        this.startGame({ players, options: { scoring, ...(board !== 'standard' ? { board } : {}) } });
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
        this.recordFinished();
        this.controller?.stop();
        this.controller = null;
        this.resultTimer();
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
    }

    bindStatic() {
        // 終局のあとの見返しの ‹ ›
        $('#screen-game').addEventListener('click', (event) => {
            const delta = reviewStepOf(event);
            if (delta) this.stepReview(delta);
        });
        window.addEventListener('pagehide', () => this.recordFinished());
        const segment = (id, key, parse) => $(id).addEventListener('click', (event) => {
            const button = event.target.closest('button[role=radio]');
            if (!button) return;
            this.settings[key] = parse(button.dataset[key]);
            saveSettings(this.settings);
            this.renderSetup();
        });
        segment('#player-count', 'count', Number);
        segment('#board-kind', 'board', String);
        segment('#cpu-level', 'level', String);
        segment('#scoring', 'scoring', String);
        guardStart($('#start'), peekSavedGame, () => this.newGame());
        $('#online-button').addEventListener('click', () => this.online.open());
        $('#resume').addEventListener('click', () => {
            const saved = loadSavedGame();
            if (saved) this.startGame(saved);
            else {
                notifyBrokenSave();
                this.showTitle();
            }
        });
        $('#home').addEventListener('click', () => (this.controller?.isOnline ? this.online.confirmLeave() : this.showTitle())); // オンラインは確かめてから部屋を出る
        $('#result-home').addEventListener('click', () => (this.controller?.isOnline ? this.online.leave() : this.showTitle()));
        $('#again').addEventListener('click', () => {
            if (!this.controller?.isOnline) return this.playAgain();
            document.querySelectorAll('dialog[open]').forEach(d => d.close());
            this.online.rematch(); // ロビーを出し、ホストの「もう一度」で再戦する
        });
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());
        $('#status').addEventListener('click', () => this.openLog());
        // 盤の画面の「もう一度」は、結果の窓のボタンと同じ処理
        $('#again-board').addEventListener('click', () => $('#again').click());
        $('#result-open').addEventListener('click', () => this.showResult());
        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.addEventListener('click', (event) => {
                // 窓の中の余白では閉じない。外側（背景）か閉じるボタンを押したときだけ閉じる
                const box = dialog.getBoundingClientRect();
                const outside = event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom;
                if ((event.target === dialog && outside) || event.target.closest('[data-close]')) dialog.close();
            });
        });
        $('#tray').addEventListener('click', (event) => {
            if (event.target.closest('#skip')) return this.controller?.fastForward?.();
            const button = event.target.closest('[data-piece]');
            if (button) this.select(button.dataset.piece);
        });
        $('#rotate').addEventListener('click', () => {
            music.play('select');
            this.turnPiece(this.tri ? rotateTri : rotateOrient);
        });
        $('#flip').addEventListener('click', () => {
            music.play('select');
            this.turnPiece(this.tri ? flipTri : flipOrient);
        });
        $('#undo').addEventListener('click', () => this.undo());
        $('#hint').addEventListener('click', () => this.showHint());
        $('#cancel').addEventListener('click', () => {
            this.selected = null;
            this.renderBoard();
            this.renderTray();
            this.renderControls();
        });
        $('#place').addEventListener('click', () => this.placeSelected());
        this.bindBoardPointer();
        window.addEventListener('resize', () => this.layoutBoard());
    }

    renderSetup() {
        const mark = (id, key) => document.querySelectorAll(`${id} button`).forEach(b => b.setAttribute('aria-checked', String(String(this.settings[key]) === b.dataset[key])));
        mark('#player-count', 'count');
        mark('#board-kind', 'board');
        // 小さな盤は2人だけ。人数の選びは残し、表示だけ2人にする
        const duo = this.settings.board === 'duo';
        document.querySelectorAll('#player-count button').forEach(b => {
            b.disabled = duo;
            if (duo) b.setAttribute('aria-checked', String(b.dataset.count === '2'));
        });
        mark('#cpu-level', 'level');
        mark('#scoring', 'scoring');
    }

    renderTitleArt() {
        // 4色が角から伸びた小さな盤（実際のルールどおり、同じ色は角だけで接する）
        const rows = [
            'BBB..YY',
            'B..B.Y.',
            '...BYY.',
            '..R.G..',
            '.RR.GG.',
            'R.....G',
            'RR...GG'
        ];
        const color = { B: 'blue', Y: 'yellow', R: 'red', G: 'green' };
        $('#title-art').innerHTML = `<svg viewBox="0 0 7 7" aria-hidden="true">${rows.flatMap((row, y) => [...row].map((ch, x) => (ch === '.' ? `<rect class="empty" x="${x + 0.05}" y="${y + 0.05}" width=".9" height=".9" rx=".1"/>` : `<rect class="c-${color[ch]}" x="${x + 0.05}" y="${y + 0.05}" width=".9" height=".9" rx=".14"/>`))).join('')}</svg>`;
    }

    // ---- 盤 ----

    // side：三角の盤の1辺の長さ（ほかの盤は undefined）
    buildBoard(size, side) {
        this.size = size;
        this.tri = side ? triGeometry(side) : null;
        const board = $('#board');
        board.classList.toggle('tri', !!this.tri);
        if (this.tri) {
            const g = this.tri;
            const r = Math.sqrt(3);
            board.innerHTML = `<svg viewBox="0 0 ${g.width + 1} ${+(g.height * r).toFixed(3)}">${Array.from({ length: g.length }, (_, i) => {
                const x = i % g.width, y = Math.floor(i / g.width), up = g.isUp(x, y);
                return `<g class="cell off"><polygon points="${trianglePoints(x, y, up)}"/><circle cx="${x + 1}" cy="${+((y + (up ? 0.67 : 0.33)) * r).toFixed(3)}" r=".32"/>${triMarks(x, y, up)}</g>`;
            }).join('')}</svg>`;
            this.cells = [...board.firstElementChild.children];
            return;
        }
        board.style.setProperty('--n', String(size));
        board.innerHTML = Array.from({ length: size * size }, (_, i) => `<div class="cell" data-i="${i}"></div>`).join('');
        this.cells = [...board.children];
    }

    layoutBoard() {
        const wrap = $('#board-wrap');
        if (this.tri) {
            // 六角形の横と縦（辺の半分を1とする）。外にはみ出す影が切れないように少し余らせる
            const w = this.tri.width + 1;
            const h = this.tri.height * Math.sqrt(3);
            const half = Math.min((wrap.clientWidth - 4) / w, (wrap.clientHeight - 4) / h);
            $('#board').style.width = `${w * half}px`;
            $('#board').style.height = `${h * half}px`;
            return;
        }
        const size = Math.floor(Math.min(wrap.clientWidth, wrap.clientHeight) / this.size) * this.size;
        $('#board').style.width = `${size}px`;
        $('#board').style.height = `${size}px`;
    }

    // 指の位置から、盤のマス
    cellAt(clientX, clientY) {
        const r = $('#board').getBoundingClientRect();
        if (this.tri) {
            const ux = (clientX - r.left) / r.width * (this.tri.width + 1);
            const y = Math.floor((clientY - r.top) / r.height * this.tri.height);
            return [Math.floor(ux - 0.5), y];
        }
        const unit = r.width / this.size;
        return [Math.floor((clientX - r.left) / unit), Math.floor((clientY - r.top) / unit)];
    }

    bindBoardPointer() {
        const board = $('#board');
        board.addEventListener('pointerdown', (event) => {
            if (!this.selected || !this.isMyTurn()) return;
            board.setPointerCapture(event.pointerId);
            this.drag = { id: event.pointerId, sx: event.clientX, sy: event.clientY, x: this.selected.x, y: this.selected.y, moved: false };
        });
        board.addEventListener('pointermove', (event) => {
            const d = this.drag;
            if (!d || d.id !== event.pointerId || !this.selected) return;
            const rect = board.getBoundingClientRect();
            const unit = rect.width / (this.tri ? this.tri.width + 1 : this.size);
            const unitY = this.tri ? rect.height / this.tri.height : unit;
            const dx = event.clientX - d.sx;
            const dy = event.clientY - d.sy;
            if (Math.hypot(dx, dy) > TAP_PX) d.moved = true;
            if (!d.moved) return;
            this.moveGhost(d.x + Math.round(dx / unit), d.y + Math.round(dy / unitY));
        });
        const end = (event) => {
            const d = this.drag;
            if (!d || d.id !== event.pointerId) return;
            this.drag = null;
            if (!d.moved && this.selected) {
                // 押しただけ：影の中心をそのマスへ
                const [cx, cy] = this.cellAt(event.clientX, event.clientY);
                const { w, h } = this.shapeSize();
                this.moveGhost(cx - Math.floor((w - 1) / 2), cy - Math.floor((h - 1) / 2));
            }
        };
        board.addEventListener('pointerup', end);
        board.addEventListener('pointercancel', (event) => {
            if (this.drag?.id === event.pointerId) this.drag = null;
        });
    }

    shapeSize(sel = this.selected) {
        const cells = pieceOf(sel.piece).orientations[sel.orient];
        return { w: Math.max(...cells.map(([x]) => x)) + 1, h: Math.max(...cells.map(([, y]) => y)) + 1 };
    }

    // 影を盤の内側に収めて動かす
    moveGhost(x, y) {
        const { w, h } = this.shapeSize();
        const rows = this.tri ? this.tri.height : this.size;
        this.selected.x = Math.max(0, Math.min(this.size - w, x));
        this.selected.y = Math.max(0, Math.min(rows - h, y));
        // 三角の盤：向き（▲▼）が合うマスへ、横に1つずらす
        if (this.tri && ((this.selected.x + this.selected.y + this.tri.side) & 1) !== 1) {
            this.selected.x += this.selected.x + 1 <= this.size - w ? 1 : -1;
        }
        this.renderBoard();
        this.renderControls();
    }

    // ---- 選ぶ・回す・置く ----

    isMyTurn() {
        const v = this.view;
        return !!v && v.phase !== 'end' && v.actors.includes(v.you);
    }

    select(piece) {
        const v = this.view;
        if (!this.isMyTurn() || !v.colors[v.current].pieces.includes(piece)) return;
        music.play('select');
        const orient = this.orients[piece] ?? 0;
        const color = v.current;
        // 置ける位置があれば、そこに影を出す（同じ向きを優先し、なければ置ける向きに変える）
        const moves = legalMoves(v.board, color, [piece], v.colors[color].placed === 0, { only: [piece], starts: v.starts?.[color] });
        const { orientations } = pieceOf(piece);
        const move = moves.find(m => orientations[m.orient].join() === orientations[orient].join()) ?? moves[0];
        if (move) {
            if (orientations[move.orient].join() !== orientations[orient].join()) this.orients[piece] = move.orient;
            this.selected = { piece, orient: this.orients[piece] ?? orient, x: move.x, y: move.y };
        } else {
            this.selected = { piece, orient, x: 0, y: 0 };
            const { w, h } = this.shapeSize();
            this.moveGhost(Math.floor((this.size - w) / 2), Math.floor(((this.tri?.height ?? this.size) - h) / 2));
        }
        this.renderBoard();
        this.renderTray();
        this.renderControls();
    }

    turnPiece(change) {
        if (!this.selected) return;
        const before = this.shapeSize();
        const cx = this.selected.x + (before.w - 1) / 2;
        const cy = this.selected.y + (before.h - 1) / 2;
        this.selected.orient = change(this.selected.orient);
        this.orients[this.selected.piece] = this.selected.orient;
        const after = this.shapeSize();
        this.moveGhost(Math.round(cx - (after.w - 1) / 2), Math.round(cy - (after.h - 1) / 2));
        this.renderTray();
    }

    ghostCells() {
        const s = this.selected;
        return s ? placedCells(s.piece, s.orient, s.x, s.y) : [];
    }

    ghostValid() {
        const v = this.view;
        if (!this.selected || !this.isMyTurn()) return false;
        return canPlaceCells(v.board, v.current, this.ghostCells(), v.colors[v.current].placed === 0, v.starts?.[v.current]);
    }

    // 影の位置に置けない理由（置けるなら null）
    problem() {
        const v = this.view;
        return placeProblem(v.board, v.current, this.ghostCells(), v.colors[v.current].placed === 0, v.starts?.[v.current]);
    }

    // ヒント：CPU（ふつう）が選ぶピースを、その向きと位置で選んだ状態にする
    showHint() {
        const command = this.isMyTurn() ? this.controller?.hint() : null;
        if (!command) return this.toast('自分の番になったら、おすすめを出せます');
        const { piece, orient, x, y } = command;
        this.orients[piece] = orient;
        this.selected = { piece, orient, x, y };
        this.render();
        $('#place').classList.add('recommended');
        this.toast('おすすめ：この位置で「✓」を押して置く');
    }

    placeSelected() {
        if (!this.ghostValid()) return;
        const { piece, orient, x, y } = this.selected;
        this.selected = null;
        this.controller.send({ type: 'place', piece, orient, x, y });
    }

    // ---- 描く ----

    render() {
        if (!this.controller) return;
        this.view = this.controller.getView();
        this.review.record(this.reviewable(this.view));
        $('#undo').disabled = !this.view.canUndo;
        $('#undo').hidden = Boolean(this.controller?.isOnline); // 待ったはローカル対戦だけ
        $('#hint').hidden = Boolean(this.controller.isOnline) || this.view.phase === 'end'; // ヒントはローカル対戦だけ
        $('#place').classList.remove('recommended');
        const v = this.view;
        if ((v.size ?? SIZE) !== this.size) this.buildBoard(v.size ?? SIZE, v.trigon);
        // 自分の番でなくなったら、選んでいたピースを外す
        if (this.selected && (!this.isMyTurn() || !v.colors[v.current].pieces.includes(this.selected.piece))) this.selected = null;
        this.layoutBoard();
        this.renderPlayers();
        this.renderBoard();
        this.renderTray();
        this.renderControls();
        this.noticeOut(v);
        this.playSounds(v);
        // 待ったで最初まで戻すと events が空になるので 0 に戻す（オンラインは待ったがないので、前の番号を残す）
        this.lastSeq = v.events.at(-1)?.seq ?? (this.controller?.isOnline ? this.lastSeq : 0);
        this.maybeResult();
    }

    // 見返しの部品は over で終局を見分ける
    reviewable(view) {
        return { ...view, over: view.phase === 'end' };
    }

    // 盤などを描くビュー（見返しの間は、過去の局面）
    shownView() {
        return this.view && this.review.apply(this.reviewable(this.view));
    }

    // delta 手進む（負なら戻る）。盤などの表示だけを変え、音や演出は出し直さない
    stepReview(delta) {
        const controller = this.controller;
        if (!controller || this.view?.phase !== 'end') return;
        this.review.step(delta, controller.isOnline ? null
            : () => replayViews(Game, controller.game.persist(), game => this.reviewable(createGameView(game, null))));
        // 見返し始めたら、結果の窓はあとから出さない
        this.resultTimer();
        this.shownResult = this.view.logCount;
        this.render();
    }

    // 自分の色が置けなくなったら、1行で知らせる
    noticeOut(v) {
        if (v.phase === 'end') return;
        const lines = v.events.filter(e => e.seq > this.lastSeq && e.type === 'out' && v.owners[e.color] === v.you)
            .map(e => `${COLOR_NAMES[COLORS[e.color]]}は${v.colors[e.color].pieces.length ? 'もう置けません' : '全部置きました'}`);
        if (lines.length) this.toast(lines.join('、'));
    }

    // 効果音：前の描画からのできごとを見て、1回の更新に1つだけ鳴らす
    // 自分が置いたら置いた音、ほかの人の手のあとは自分の番か知らせ、終局は勝ち（同点は知らせ）・負け
    playSounds(v) {
        const fresh = v.events.filter(e => e.seq > this.lastSeq);
        if (!fresh.length) return;
        const end = fresh.find(e => e.type === 'end');
        if (end) {
            if (!end.winners.includes(v.you)) return music.play('lose');
            return music.play(end.winners.length > 1 ? 'notify' : 'win');
        }
        const places = fresh.filter(e => e.type === 'place');
        if (places.length && places.every(e => e.seat === v.you)) return music.play('place');
        music.play(this.isMyTurn() ? 'turn' : 'notify');
    }

    colorOwnerName(color) {
        const v = this.view;
        const owner = v.owners[color];
        return owner === SHARED ? '交代' : v.players[owner].name;
    }

    renderPlayers() {
        const v = this.shownView();
        $('#players').style.setProperty('--colors', String(v.colors.length));
        $('#players').innerHTML = v.colors.map((c, color) => {
            const name = COLORS[color];
            const active = v.phase !== 'end' && v.current === color;
            const mine = v.owners[color] === v.you;
            return `<div class="pchip c-${name} ${active ? 'active' : ''} ${c.out ? 'out' : ''} ${mine ? 'mine' : ''}">
                <span class="dot"></span><span class="pname">${escapeHtml(this.colorOwnerName(color))}</span><b>${c.remaining}</b></div>`;
        }).join('');
    }

    renderBoard() {
        const v = this.shownView();
        if (!v) return;
        const fresh = new Set();
        v.events.filter(e => e.seq > this.lastSeq && e.type === 'place').forEach(e => e.cells.forEach(([x, y]) => fresh.add(y * this.size + x)));
        if (fresh.size) Motion.hold(330); // 置いたピースの現れる動き（CSS）が終わるまで CPU を待たせる
        const last = new Set((v.lastMove?.cells ?? []).map(([x, y]) => y * this.size + x));
        const hints = new Set();
        if (this.isMyTurn()) anchors(v.board, v.current, v.colors[v.current].placed === 0, v.starts?.[v.current]).forEach(([x, y]) => hints.add(y * this.size + x));
        // 三角の盤は、盤の外にはみ出した影も出す（横にはみ出た番号が次の段に回らないように、範囲を見る）
        const ghost = new Set(this.ghostCells().filter(([x, y]) => x >= 0 && y >= 0 && x < this.size).map(([x, y]) => y * this.size + x));
        const valid = this.ghostValid();
        const ghostColor = COLORS[v.current];
        const corners = new Map(this.tri ? this.tri.starts.map(([x, y]) => [y * this.size + x, 'any'])
            : this.size === DUO_SIZE ? DUO_STARTS.map(([x, y]) => [y * DUO_SIZE + x, 'any'])
            : [[0, 'blue'], [SIZE - 1, 'yellow'], [SIZE * SIZE - 1, 'red'], [SIZE * (SIZE - 1), 'green']]);
        v.board.forEach((color, i) => {
            const cls = ['cell'];
            if (color === -2) cls.push('off');
            else if (color >= 0) {
                cls.push(`c-${COLORS[color]}`, 'filled');
                if (last.has(i)) cls.push('last');
                if (fresh.has(i)) cls.push('drop');
            } else {
                if (corners.has(i)) cls.push('corner', `k-${corners.get(i)}`);
                if (hints.has(i)) cls.push('hint', `h-${ghostColor}`);
            }
            if (ghost.has(i)) cls.push('ghost', `g-${ghostColor}`, valid ? 'ok' : 'ng');
            const className = cls.join(' ');
            if (this.cells[i].getAttribute('class') !== className) this.cells[i].setAttribute('class', className);
        });
    }

    // 置き場：自分の番なら今の色、そうでなければ自分の次の色
    trayColor() {
        const v = this.view;
        if (this.isMyTurn()) return v.current;
        const mine = v.colors.map((_, i) => i).filter(i => v.owners[i] === v.you && !v.colors[i].out);
        for (let k = 1; k <= v.colors.length; k++) {
            const c = (v.current + k) % v.colors.length;
            if (mine.includes(c)) return c;
        }
        return mine[0] ?? null;
    }

    renderTray() {
        const v = this.shownView();
        if (!v) return;
        const color = this.trayColor();
        const tray = $('#tray');
        if (color === null) {
            const done = v.colors.some((col, c) => v.owners[c] === v.you && col.pieces.length === 0);
            // 自分の手がもうないときは、残りの CPU の手をまとめて進められる（端末内の対局だけ）
            const skip = !this.controller.isOnline && this.controller.canFastForward()
                ? '<button id="skip" type="button" class="btn secondary end-btn">結果まで進む</button>' : '';
            this.setTray(`<p class="note">${done ? '全部置きました' : '置けるピースはありません'}</p>${skip}`);
            return;
        }
        const name = COLORS[color];
        const active = this.isMyTurn();
        const pieces = v.colors[color].pieces;
        tray.classList.toggle('waiting', !active);
        const first = v.colors[color].placed === 0;
        this.setTray((v.trigon ? TRI_ORDER : PIECE_ORDER).map(p => {
            if (!pieces.includes(p)) return `<span class="tray-piece used">${pieceSvg(p, 0, name)}</span>`;
            const sel = this.selected?.piece === p;
            // 自分の番に、どこにも置けないピースは薄くする
            const stuck = active && !legalMoves(v.board, color, [p], first, { limit: 1, starts: v.starts?.[color] }).length;
            return `<button class="tray-piece ${sel ? 'selected' : ''} ${stuck ? 'stuck' : ''}" data-piece="${p}" aria-label="${pieceOf(p).size}マスのピース${stuck ? '（置けません）' : ''}" ${active ? '' : 'disabled'}>${pieceSvg(p, sel ? this.selected.orient : (this.orients[p] ?? 0), name)}</button>`;
        }).join(''));
    }

    // 中身が同じなら作り直さない（CPU の手のたびに描き直すと、押している途中のボタンが入れ替わる）
    setTray(html) {
        if (html === this.trayHtml) return;
        this.trayHtml = html;
        $('#tray').innerHTML = html;
    }

    renderControls() {
        const v = this.view;
        const has = !!this.selected;
        $('#rotate').disabled = !has;
        $('#flip').disabled = !has;
        $('#cancel').disabled = !has;
        $('#place').disabled = !this.ghostValid();
        // 終局のあとは、ピースの操作の代わりに「もう一度」「結果」を出す（結果を閉じて盤を見ても戻れる）
        const over = v.phase === 'end';
        for (const id of ['#rotate', '#flip', '#cancel', '#place']) $(id).hidden = over;
        $('#again-board').hidden = !over || Boolean(this.controller.lobby?.spectator);
        $('#result-open').hidden = !over;
        const actor = v.actors[0];
        let text;
        if (v.phase === 'end') text = '終わり';
        else if (actor === v.you) text = has ? (this.problem() ?? '置けます') : `あなたの番（${COLOR_NAMES[COLORS[v.current]]}）`;
        else text = `${v.players[actor].name}の番（${COLOR_NAMES[COLORS[v.current]]}）`;
        $('#status').className = `status ${actor === v.you && v.phase !== 'end' ? 'mine' : ''}`;
        $('#status').innerHTML = `<span class="dot c-${COLORS[v.current]}"></span>${escapeHtml(text)}`;
        // 終局のあとの見返し
        const review = this.review.status(this.reviewable(v), !this.controller.isOnline);
        paintReviewButtons($('#screen-game'), review);
        if (review?.reviewing) $('#status').textContent = reviewLabel(review);
    }

    openLog() {
        const v = this.controller?.getView();
        if (!v) return;
        $('#log-list').innerHTML = v.logs.map(l => `<li>${escapeHtml(l)}</li>`).join('');
        $('#log').showModal();
        const list = $('#log-list');
        list.scrollTop = list.scrollHeight;
    }

    // ---- 終わり ----

    maybeResult() {
        const v = this.view;
        this.resultTimer();
        // 対局の途中なら控えを消す（前の対局と記録の行数が同じでも、次の結果を出せるように）
        if (v.phase !== 'end') this.shownResult = null;
        if (v.phase !== 'end' || this.shownResult === v.logCount) return;
        this.resultTimer = Motion.afterIdle(() => {
            this.shownResult = v.logCount;
            this.showResult();
        }, RESULT_DELAY_MS);
    }

    // 勝敗は結果の窓で記録する（終局の直後は待ったで取り消せる）。窓が出る前に離れるときは、ここで記録する
    recordFinished() {
        if (this.view?.phase === 'end') this.recordLocalResult(this.view);
    }

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id はシードから作る（同じ対戦を2回数えない）
    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || !view || !(view.phase === 'end')) return;
        const id = `${GAME}-${controller.game.options.seed}`;
        if (this.recordedId === id) return;
        this.recordedId = id;
        recordResult({ game: GAME, id, outcome: outcomeFromWinners(view.winners, view.you, view.players.length) });
    }

    showResult() {
        this.recordLocalResult(this.view);
        const v = this.view;
        const me = v.you;
        const winners = v.winners;
        $('#result-title').textContent = winners.length > 1
            ? (winners.length === v.players.length ? '引き分け' : winners.includes(me) ? '同点で1位' : `${winners.map(i => v.players[i].name).join('と')}の勝ち`)
            : winners[0] === me ? 'あなたの勝ち' : `${v.players[winners[0]].name}の勝ち`;
        $('#result-sub').textContent = v.scoring === 'advanced' ? '上級の得点法（残り1マスで−1点、全部置けたら+15点、最後が1マスなら+5点）' : '基本の得点法（残りのマスが少ない人の勝ち）';
        const order = v.players.map((_, i) => i).sort((a, b) => v.players[b].score - v.players[a].score);
        const colorsOf = (seat) => v.colors.map((_, c) => c).filter(c => v.owners[c] === seat);
        $('#result-table').innerHTML = `<tr><th></th><th>色</th><th>残り</th><th>点</th></tr>` + order.map(seat => `<tr class="${winners.includes(seat) ? 'win' : ''}">
            <td>${escapeHtml(v.players[seat].name)}</td>
            <td>${colorsOf(seat).map(c => `<span class="dot c-${COLORS[c]}"></span>`).join('')}</td>
            <td>${colorsOf(seat).reduce((n, c) => n + v.colors[c].remaining, 0)}</td>
            <td>${v.scoring === 'advanced' ? v.players[seat].score : '−'}</td></tr>`).join('');
        $('#result').showModal();
    }

    toast(message) {
        const el = $('#toast');
        el.textContent = message;
        // 盤とおすすめの印を隠さないように、盤のすぐ上に出す。盤が見えていない画面では、CSS の場所のまま
        const board = $('#board').getBoundingClientRect();
        el.style.top = board.height ? `${Math.max(8, board.top - el.offsetHeight - 8)}px` : '';
        el.style.bottom = board.height ? 'auto' : '';
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
    }
}
