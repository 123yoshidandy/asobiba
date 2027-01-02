/**
 * ドット&ボックスの画面
 * - 盤は向きを変えない（どの席からも同じ見え方）。人の欄は、席の順に並べる
 * - 線は、近くを押すと引く線が光り、指を動かして選び直し、離すと引く（離した場所に近い線がなければやめる）。マウスは、動かすと光り、押すと引く
 * - 取れる四角（3 辺引かれた四角）は、自分の番に金色の枠で示す
 */

import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame, CPU_STEP_DELAY_MS } from './game-controller.js';
import { createReview, replayViews, paintReviewButtons, reviewStepOf, reviewLabel } from './review-kit.js';
import { createGameView, stateFromView, mergeEvents, turnRuns } from './game-view.js';
import * as Motion from './motion/motion.js';
import { completes, capturableBoxes, SIZES, SHAPES } from './rules.js';
import Game, { SIZE_LABELS, DEFAULT_SIZE } from './game.js';
import { normalizeLevel } from './cpu-player.js';
import * as art from './art.js';
import { renderHelpPictures } from './help-pictures.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { getServerUrl } from './online-config.js';
import { currentUser, recordResult, outcomeFromWinners } from './netplay/user-stats.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { withClockUI, clockSetting } from './clock-ui.js';
import { FISCHER_PRESETS } from './clock-kit.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'dots-and-boxes';

const SETTINGS_KEY = 'dots-and-boxes.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const RULES = ['standard', 'misere'];
const SHAPE_NAMES = { square: '四角', triangle: '三角', hex: '六角' };
// 大きさの呼び名。三角と六角の盤は、1辺の長さ（マスの数）を出す
const sizeText = (size, shape) => `${SIZE_LABELS[size]} ${shape === 'triangle' ? `1辺${size + 1}` : shape === 'hex' ? `1辺${size - 1}` : `${size}×${size}`}`;
const $ = (id) => document.getElementById(id);

// 線を引いた所の、二度押しの2回目を受け付けない時間
const TAP_GUARD_MS = 400;
// 押した位置から線を選ぶ許容（点の間隔を 1 とした長さ）：線に垂直な向きと、線に沿った向き
const HIT_ACROSS = 0.36;
const HIT_ALONG = 0.56;
// 六角の盤は線が短く、マスが広いので、辺の長さを 1 とした線分からの距離を、広めに取る
const HIT_HEX = 0.55;

function loadSettings(key = SETTINGS_KEY) {
    try {
        const s = loadJson(key, null);
        return {
            count: [2, 3, 4].includes(s?.count) ? s.count : 2,
            size: SIZES.includes(s?.size) ? s.size : DEFAULT_SIZE,
            level: normalizeLevel(s?.level),
            rule: RULES.includes(s?.rule) ? s.rule : 'standard',
            shape: SHAPES.includes(s?.shape) ? s.shape : 'square'
        };
    } catch {
        return { count: 2, size: DEFAULT_SIZE, level: 'normal', rule: 'standard', shape: 'square' };
    }
}

function saveSettings(settings) {
    saveJson(SETTINGS_KEY, settings);
}

// 押した位置（点の間隔を 1 とした単位）から、線分（盤の座標）までの距離（同じ単位）
function segmentDistance(pt, { x1, y1, x2, y2 }) {
    const px = pt.x * art.PITCH + art.MARGIN;
    const py = pt.y * art.PITCH + art.MARGIN;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - x1 - t * dx, py - y1 - t * dy) / art.PITCH;
}

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.review = createReview({ fields: ['edges', 'boxes', 'sides', 'players', 'events', 'current', 'ply'] });
        this.layers = null;
        this.builtSize = 0;
        this.builtShape = 'square';
        this.drag = null;
        this.previewEdge = null;   // 光らせている線
        this.resultShown = false;
        this.resultTimer = null;   // 結果の表示の予約（Motion.afterIdle の取り消し）
        this.lastHoldSeq = 0;      // 線の動きを数えた、最後の出来事の番号
        this.knownLines = new Set();
        this.knownBoxes = new Set();
        this.lastScores = null;
        this.hint = null;          // ヒントで示している線 { seq, command }（その手番の間だけ）
        this.log = [];             // 履歴の行（ビューの出来事から作る）
        this.events = [];          // 受け取った出来事を積んだもの（直前の手番の印と履歴に使う）
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）。2人から4人で、足りない席は CPU
        this.online = new NetplayLobby({
            title: 'ドット&ボックス',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: CPU_STEP_DELAY_MS,
            minPlayers: 2,
            maxPlayers: 4,
            settings: [
                { key: 'size', label: '盤の大きさ', options: SIZES.map(n => ({ value: n, label: SIZE_LABELS[n] })) },
                { key: 'shape', label: '盤の形', options: SHAPES.map(value => ({ value, label: SHAPE_NAMES[value] })) },
                { key: 'rule', label: 'ルール', options: [{ value: 'standard', label: 'ふつう' }, { value: 'misere', label: '逆ルール' }] },
                { key: 'level', label: 'CPU の強さ', options: [{ value: 'easy', label: 'やさしい' }, { value: 'normal', label: 'ふつう' }, { value: 'strong', label: 'つよい' }] },
                { ...clockSetting(FISCHER_PRESETS), label: '持ち時間（2人のとき）' }
            ],
            onStart: (controller) => this.beginGame(controller),
            onUpdate: () => this.onControllerUpdate(),
            onError: (message) => this.onControllerError(message),
            onExit: () => this.showTitle()
        });
        this.bind();
        this.drawStaticArt();
        // 動きの速さ：CSS の動きの長さに倍率を掛け、「なし」なら動かさない
        const applyScale = () => document.documentElement.style.setProperty('--motion-scale', String(Motion.speedScale()));
        applyScale();
        Motion.onSpeedChange(applyScale);
    }

    // ---- 組み立て ----

    buildBoard(n, shape = 'square') {
        const { layers } = art.createBoardSvg(n, $('board'), shape);
        this.layers = layers;
        this.builtSize = n;
        this.builtShape = shape;
    }

    drawStaticArt() {
        // タイトルの絵：3×3 マスの途中の盤（赤が2つ・青が2つ取って、右の列に3辺そろった四角がある）
        $('title-art').appendChild(art.diagram({
            n: 3,
            lines: [0, 1, 3, 4, 6, 7, 12, 13, 14, 16, 17, 18, 5, 19, 9, 10, 22],
            boxes: [{ b: 0, seat: 0 }, { b: 1, seat: 0 }, { b: 3, seat: 1 }, { b: 4, seat: 1 }],
            hints: [5]
        }));
        renderHelpPictures($('help'));
    }

    bind() {
        $('screen-game').addEventListener('click', (event) => {
            const delta = reviewStepOf(event);
            if (delta) this.stepReview(delta);
        });
        // 設定
        $('count').addEventListener('click', e => {
            const b = e.target.closest('button[data-count]');
            if (!b) return;
            this.settings.count = Number(b.dataset.count);
            saveSettings(this.settings);
            this.renderSettings();
        });
        $('size').addEventListener('click', e => {
            const b = e.target.closest('button[data-size]');
            if (!b) return;
            this.settings.size = Number(b.dataset.size);
            saveSettings(this.settings);
            this.renderSettings();
        });
        $('shape').addEventListener('click', e => {
            const b = e.target.closest('button[data-shape]');
            if (!b) return;
            this.settings.shape = b.dataset.shape;
            saveSettings(this.settings);
            this.renderSettings();
        });
        $('rule').addEventListener('click', e => {
            const b = e.target.closest('button[data-rule]');
            if (!b) return;
            this.settings.rule = b.dataset.rule;
            saveSettings(this.settings);
            this.renderSettings();
        });
        $('level').addEventListener('click', e => {
            const b = e.target.closest('button[data-level]');
            if (!b) return;
            this.settings.level = b.dataset.level;
            saveSettings(this.settings);
            this.renderSettings();
        });
        guardStart($('start'), peekSavedGame, () => this.startNew());
        $('resume').addEventListener('click', () => {
            const saved = loadSavedGame();
            if (!saved) {
                notifyBrokenSave();
                this.showTitle();
                return;
            }
            try {
                this.start(saved);
            } catch (error) {
                // 前の版で保存した、いまは再現できない記録：捨てて、タイトルに戻る
                console.error(error);
                clearSavedGame();
                this.showTitle();
            }
        });
        // オンライン対戦は、確かめてから部屋を出る（抜けた席は CPU が引き継ぐ）
        $('home').addEventListener('click', () => (this.controller?.isOnline ? this.online.confirmLeave() : this.showTitle()));
        $('online-button').addEventListener('click', () => this.online.open());
        $('undo').addEventListener('click', () => this.undo());
        $('hint').addEventListener('click', () => this.showHint());
        $('open-log').addEventListener('click', () => {
            this.renderLog();
            $('log-dialog').showModal();
        });
        // 遊び方
        const help = $('help');
        $('open-help-title').addEventListener('click', () => help.showModal());
        $('open-help-game').addEventListener('click', () => {
            this.controller?.pause?.(); // ローカル対戦だけ、読んでいる間 CPU を止める
            help.showModal();
        });
        help.addEventListener('close', () => this.controller?.resume?.());
        document.querySelectorAll('dialog').forEach(d => {
            d.querySelector('.close')?.addEventListener('click', () => d.close());
            // 外側を押したら閉じる（結果は閉じない）
            if (d.id !== 'result') d.addEventListener('click', e => { if (e.target === d) d.close(); });
        });
        // 結果
        $('look').addEventListener('click', () => $('result').close());
        $('end-result').addEventListener('click', () => this.showResult());
        $('end-again').addEventListener('click', () => $('again').click()); // 結果の窓の「もう一度」と同じ
        $('again').addEventListener('click', () => {
            $('result').close();
            if (this.controller?.isOnline) this.online.rematch(); // ロビーを出し、ホストの「もう一度」で再戦する
            else this.playAgain();
        });
        $('result-home').addEventListener('click', () => {
            $('result').close();
            if (this.controller?.isOnline) this.online.leave();
            else this.showTitle();
        });
        // 盤
        const board = $('board');
        board.addEventListener('pointerdown', e => this.onPointerDown(e));
        board.addEventListener('pointermove', e => this.onPointerMove(e));
        board.addEventListener('pointerup', e => this.onPointerUp(e));
        board.addEventListener('pointercancel', () => this.cancelDrag());
        board.addEventListener('pointerleave', () => { if (!this.drag) this.setPreview(null); });
        // 長押しのメニューを出さない
        document.addEventListener('contextmenu', e => e.preventDefault());
    }

    // ---- 画面の切り替え ----

    showTitle() {
        this.review.reset();
        this.controller?.stop();
        this.controller = null;
        this.resultTimer?.();
        this.resultTimer = null;
        this.renderSettings();
        $('resume').hidden = !peekSavedGame();
        $('start').className = $('resume').hidden ? 'btn primary' : 'btn secondary'; // 途中の対局があるときは「続きから」が主
        $('online-button').hidden = !this.online.available;
        $('screen-game').hidden = true;
        $('screen-title').hidden = false;
    }

    renderSettings() {
        document.querySelectorAll('#count button').forEach(b => b.setAttribute('aria-checked', String(Number(b.dataset.count) === this.settings.count)));
        document.querySelectorAll('#size button').forEach(b => b.setAttribute('aria-checked', String(Number(b.dataset.size) === this.settings.size)));
        document.querySelectorAll('#size button').forEach(b => { b.textContent = sizeText(Number(b.dataset.size), this.settings.shape); });
        document.querySelectorAll('#shape button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.shape === this.settings.shape)));
        document.querySelectorAll('#rule button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.rule === this.settings.rule)));
        document.querySelectorAll('#level button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.level === this.settings.level)));
        $('more-settings').hidden = this.settings.count > 2; // 中身は持ち時間だけ（2人のときだけ使える）
        $('clock-note').hidden = this.settings.count === 2;  // 隠した理由を代わりに出す
    }

    startNew() {
        saveStartSettings(START_KEY, this.settings);
        const { count, size, level, rule, shape } = this.settings;
        const players = [{ name: currentUser() || 'あなた' }];
        for (let i = 1; i < count; i++) players.push({ name: count === 2 ? 'CPU' : `CPU${i}`, isCPU: true });
        clearSavedGame();
        // 既定（ふつうのルール）のときは、設定に何も足さない（従来の記録と同じ）
        this.start({ players, options: { size, ...(rule === 'misere' ? { misere: true } : {}), ...(shape !== 'square' ? { shape } : {}) }, level });
    }

    // 結果の「もう一度」：終わった対局を始めたときの設定で始める（タイトルの選びは変えない）
    playAgain() {
        if (!loadStartSettings(START_KEY)) return this.startNew();
        const chosen = this.settings;
        this.settings = { ...chosen, ...loadSettings(START_KEY) };
        try {
            this.startNew();
        } finally {
            this.settings = chosen;
        }
    }

    start(setup) {
        const controller = new LocalGameController(setup, {
            onUpdate: () => this.onControllerUpdate(),
            onError: (message) => this.onControllerError(message)
        });
        this.beginGame(controller);
        controller.scheduleCpu();
    }

    onControllerUpdate() {
        const previous = this.view;
        this.render();
        this.playUpdateSound(previous);
    }

    onControllerError(message) {
        music.play('error');
        this.toast(message);
    }

    // 待った（CPU 戦だけ）：直前の自分の手の前に戻して、画面を描き直す
    undo() {
        if (this.controller?.isOnline || !this.controller?.undo()) return;
        this.beginGame(this.controller);
        music.play('cancel');
    }

    // ローカル対戦とオンライン対戦で同じ：前の対戦の表示を消して、コントローラーのビューを描く
    beginGame(controller) {
        this.review.reset();
        if (this.controller !== controller) this.controller?.stop();
        this.resultTimer?.();
        this.resultTimer = null;
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        const view = controller.getView();
        this.view = null;
        this.resultShown = view.over;
        this.hint = null;
        this.log = [];
        this.events = [];
        this.drag = null;
        this.previewEdge = null;
        this.knownLines = new Set();
        this.knownBoxes = new Set();
        this.lastScores = null;
        this.buildBoard(view.size, view.shape);
        $('screen-title').hidden = true;
        $('screen-game').hidden = false;
        this.render({ still: true });
        this.showEndButtons(view.over);
    }

    // ---- 描画 ----

    get myTurn() {
        const v = this.view;
        return !!v && !v.over && v.seat !== null && v.current === v.seat;
    }

    render({ still = false } = {}) {
        const view = this.controller.getView();
        this.view = view;
        if (!view.over) this.showEndButtons(false);
        // 見返しの間は、描く間だけ過去の局面にする（手番・勝敗などの判定は、今のビューのまま）
        this.review.record(view);
        this.view = this.review.apply(view);
        if (this.builtSize !== view.size || this.builtShape !== (view.shape ?? 'square')) this.buildBoard(view.size, view.shape);
        if (!this.myTurn) this.cancelDrag();
        if (this.hint && this.hint.seq !== view.eventSeq) this.hint = null;
        $('hint').disabled = !this.myTurn;
        $('undo').disabled = !view.canUndo;
        $('undo').hidden = Boolean(this.controller?.isOnline); // 待ったはローカル対戦だけ
        $('hint').hidden = Boolean(this.controller?.isOnline); // ヒントはローカル対戦だけ
        this.events = mergeEvents(this.events, view.events);
        this.collectLog();
        // 見返しの間は、その局面までの出来事で印を付ける
        this.shownSeq = this.view === view ? Infinity : this.view.events.at(-1)?.seq ?? 0;
        this.renderTurn();
        this.renderPlayers(still);
        this.renderBoard(still);
        this.view = view;
        const review = this.review.status(view, !this.controller.isOnline);
        paintReviewButtons($('screen-game'), review);
        if (review?.reviewing) $('turn-info').textContent = reviewLabel(review);
        // 新しい出来事があれば、線の動きが終わるまで CPU の手を待たせる
        if (view.eventSeq !== this.lastHoldSeq) {
            this.lastHoldSeq = view.eventSeq;
            if (view.events.some(e => e.type === 'line')) Motion.hold(220);
        }
        if (view.over && !this.resultShown) {
            this.resultShown = true;
            this.resultTimer = Motion.afterIdle(() => {
                this.resultTimer = null;
                this.showResult();
            }, 700);
        }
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
        this.showEndButtons(true); // 結果の窓を出す前に見返し始めても、結果を開けるように
        this.hint = null;
        this.render({ still: true });
    }

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id はシードから作る（同じ対戦を2回数えない）。1台で人が交代する対戦（人が2人以上）は送らない
    recordLocalResult(v) {
        const controller = this.controller;
        if (!controller || controller.isOnline || controller.game.players.filter(p => !p.isCPU).length !== 1) return;
        recordResult({ game: GAME, id: `${GAME}-${controller.game.options.seed}`, outcome: outcomeFromWinners(v.winners, v.seat, v.players.length) });
    }

    // 1回の更新に1つの音。自分の線の音は send で鳴らす。CPU の手番が終わったら知らせ、自分の番になったらチャイム
    playUpdateSound(previous) {
        const v = this.view;
        if (!previous) return;
        if (v.over) {
            if (!previous.over) {
                const mine = v.winners.includes(v.seat);
                music.play(!mine ? 'lose' : v.winners.length > 1 ? 'notify' : 'win');
                this.recordLocalResult(v);
            }
            return;
        }
        if (this.sending) return;
        const wasMine = !previous.over && previous.current === previous.seat;
        if (this.myTurn && !wasMine) music.play('turn');
        else if (previous.current !== v.current) music.play('notify'); // 続けて取っている間は鳴らさない
    }

    send(command) {
        this.sending = true;
        const gained = completes(stateFromView(this.view), command.e).length;
        const ok = this.controller.send(command);
        this.sending = false;
        if (ok && !this.view.over) music.play(gained ? 'gain' : 'place');
        return ok;
    }

    nameOf(seat) {
        return seat === this.view.seat ? (currentUser() || 'あなた') : this.view.players[seat].name;
    }

    renderTurn() {
        const v = this.view;
        let text;
        if (v.over) text = v.winners.length > 1 ? '同点' : `${this.nameOf(v.winners[0])}の勝ち`;
        else text = v.current === v.seat ? 'あなたの番' : `${this.nameOf(v.current)}の番`;
        $('turn-info').textContent = text;
        $('rule-tag').hidden = !v.misere;
    }

    renderPlayers(still) {
        const v = this.view;
        const prev = this.lastScores;
        $('players').classList.toggle('many', v.players.length > 2);
        $('players').classList.toggle('four', v.players.length === 4);
        $('players').innerHTML = v.players.map(p => {
            const cls = ['panel', v.current === p.id ? 'active' : '', v.over && v.winners.includes(p.id) ? 'won' : '', !still && prev && p.score > prev[p.id] ? 'bump' : ''].join(' ');
            return `<div class="${cls}" data-seat="${p.id}">${art.seatBadge(p.id)}
                <span class="name">${escapeHtml(this.nameOf(p.id))}</span><b class="score" title="取った四角">${p.score}</b></div>`;
        }).join('');
        this.lastScores = v.players.map(p => p.score);
    }

    renderBoard(still) {
        const v = this.view;
        const n = v.size;
        const L = this.layers;
        // 直前の手番の線と四角（続けて取ったぶんは、すべて）
        const run = turnRuns(this.events.filter(e => e.seq <= this.shownSeq)).filter(r => !r.end).at(-1);
        const lastEdges = new Set(run?.edges);
        // 取った四角
        L.boxes.replaceChildren();
        v.boxes.forEach((owner, b) => {
            if (owner < 0) return;
            const g = art.drawBox(L.boxes, n, b, owner, 'box', v.shape);
            if (!still && !this.knownBoxes.has(b)) g.classList.add('pop');
            this.knownBoxes.add(b);
        });
        // 引いた線（直前の手番の線は、引いた人の色で。新しい線は、引かれる動きをつける）
        L.lines.replaceChildren();
        v.edges.forEach((owner, e) => {
            if (owner < 0) return;
            const line = art.drawLine(L.lines, n, e, 'line', v.shape);
            if (lastEdges.has(e)) {
                line.classList.add('last');
                line.style.stroke = art.SEAT_COLORS[owner];
            }
            if (!still && !this.knownLines.has(e)) line.classList.add('in');
            this.knownLines.add(e);
        });
        // 取れる四角と、ヒントの線
        L.hints.replaceChildren();
        for (const b of run?.boxes ?? []) {
            art.boxOutline(L.hints, n, b, v.shape, { class: 'last-take', stroke: art.SEAT_COLORS[run.seat] });
        }
        if (this.myTurn) {
            for (const b of capturableBoxes(stateFromView(v))) art.boxOutline(L.hints, n, b, v.shape, { class: 'can-take' });
            if (this.hint) art.drawLine(L.hints, n, this.hint.command.e, 'line suggested', v.shape);
        }
        this.renderPreview();
    }

    renderPreview() {
        const L = this.layers;
        if (!L) return;
        L.preview.replaceChildren();
        if (this.previewEdge !== null && this.myTurn) art.drawLine(L.preview, this.view.size, this.previewEdge, 'line preview ok', this.view.shape);
    }

    // ---- 操作 ----

    // 押した位置（点の格子の単位。点 (0, 0) が左上）
    boardPoint(e) {
        const svg = $('board');
        const pt = svg.createSVGPoint();
        pt.x = e.clientX;
        pt.y = e.clientY;
        const p = pt.matrixTransform(svg.getScreenCTM().inverse());
        return { x: (p.x - art.MARGIN) / art.PITCH, y: (p.y - art.MARGIN) / art.PITCH };
    }

    // 押した位置にいちばん近い、まだ引かれていない線（なければ null）。線のすぐ近くだけを当たりにする
    edgeAt(pt) {
        const v = this.view;
        let best = null;
        let bestScore = Infinity;
        v.edges.forEach((owner, e) => {
            if (owner >= 0) return;
            if (v.shape === 'hex') {
                // 六角の盤は、辺の長さに直した線分までの距離で選ぶ
                const d = segmentDistance(pt, art.edgeEnds(v.size, e, v.shape)) * art.PITCH / art.HEX_EDGE;
                if (d <= HIT_HEX && d < bestScore) {
                    best = e;
                    bestScore = d;
                }
                return;
            }
            if (v.shape === 'triangle') {
                // 斜めの線もあるので、線分までの距離で選ぶ
                const d = segmentDistance(pt, art.edgeEnds(v.size, e, v.shape));
                if (d <= HIT_ACROSS && d < bestScore) {
                    best = e;
                    bestScore = d;
                }
                return;
            }
            const m = art.edgeMid(v.size, e);
            const along = Math.abs(m.o === 'h' ? pt.x - m.x : pt.y - m.y);
            const across = Math.abs(m.o === 'h' ? pt.y - m.y : pt.x - m.x);
            if (along > HIT_ALONG || across > HIT_ACROSS) return;
            const score = across + along * 0.35;
            if (score < bestScore) {
                best = e;
                bestScore = score;
            }
        });
        return best;
    }

    setPreview(edge) {
        if (edge === this.previewEdge) return;
        this.previewEdge = edge;
        this.renderPreview();
    }

    cancelDrag() {
        this.drag = null;
        this.setPreview(null);
    }

    onPointerDown(e) {
        if (e.button > 0) return;
        if (!this.myTurn) {
            const v = this.view;
            if (v && !v.over && v.seat !== null) this.toast('相手の番です');
            return;
        }
        this.drag = { id: e.pointerId };
        this.setPreview(this.edgeAt(this.boardPoint(e)));
        try {
            $('board').setPointerCapture(e.pointerId);
        } catch { /* 取れなくても動く */ }
    }

    onPointerMove(e) {
        if (!this.myTurn) return;
        if (this.drag) {
            if (this.drag.id === e.pointerId) this.setPreview(this.edgeAt(this.boardPoint(e)));
        } else if (e.pointerType === 'mouse') {
            this.setPreview(this.edgeAt(this.boardPoint(e)));
        }
    }

    onPointerUp(e) {
        if (!this.drag || this.drag.id !== e.pointerId) return;
        // 光っていた線を引く（光っていなければ、やめる）
        const edge = this.previewEdge;
        this.drag = null;
        this.setPreview(null);
        if (edge === null || !this.myTurn) return;
        // 引いた所をすぐもう一度押すと、残った隣の線が選ばれるので、その2回目は捨てる
        const at = this.boardPoint(e);
        const last = this.placed;
        if (last && performance.now() < last.until && Math.hypot(at.x - last.at.x, at.y - last.at.y) < HIT_ACROSS) return;
        this.placed = { at, until: performance.now() + TAP_GUARD_MS };
        this.send({ type: 'line', e: edge });
    }

    // ---- ヒント・履歴 ----

    // おすすめの線を光らせる（取れる四角があれば、その線。ふつうは、安全な線か、渡すなら小さいほう）
    showHint() {
        if (!this.myTurn) return;
        this.controller.requestHint?.((command) => this.applyHint(command));
    }

    // 裏で読んだおすすめの手を出す
    applyHint(command) {
        if (!command) return;
        this.hint = { seq: this.view.eventSeq, command };
        music.play('select');
        this.render();
    }

    // 積んだ出来事から、履歴の行を作り直す（続けて引いた手は1行）
    collectLog() {
        this.log = turnRuns(this.events).map(r => {
            if (r.end) return r.winners.length > 1 ? `同点（${r.winners.map(w => this.nameOf(w)).join('・')}）` : `${this.nameOf(r.winners[0])}の勝ち`;
            const name = this.nameOf(r.seat);
            if (r.edges.length > 1) return `${name}：${r.edges.length}本引いて四角を${r.boxes.length}つ`;
            return r.boxes.length ? `${name}：四角を${r.boxes.length}つ取った` : `${name}：線を引いた`;
        });
    }

    renderLog() {
        $('log').innerHTML = this.log.length
            ? this.log.map(text => `<li>${escapeHtml(text)}</li>`).reverse().join('')
            : '<li class="empty">まだ何も起きていません</li>';
    }

    // ---- 結果・知らせ ----

    // 終局のあと：結果を閉じたあとも開き直せるように、「結果」と「もう一度」を出す
    showEndButtons(show) {
        $('end-result').hidden = !show;
        $('end-again').hidden = !show || Boolean(this.controller?.lobby?.spectator);
    }

    showResult() {
        const v = this.view;
        if (!v?.over || $('screen-game').hidden) return;
        const mine = v.winners.includes(v.seat);
        let title;
        if (v.winners.length === 1) title = mine ? 'あなたの勝ち' : `${this.nameOf(v.winners[0])}の勝ち`;
        else if (v.winners.length === v.players.length) title = '引き分け';
        else title = mine ? '同点で1位' : `${v.winners.map(w => this.nameOf(w)).join('・')}の勝ち`;
        $('result-title').textContent = title;
        // 逆ルールは、四角が少ない順
        const timedOut = v.timedOut ?? null;
        $('result-note').hidden = !v.misere && timedOut === null;
        $('result-note').textContent = timedOut === null ? '四角が少ない人の勝ち' : `${this.nameOf(timedOut)}の時間切れ`;
        const ranked = [...v.players].sort((a, b) => (v.misere ? a.score - b.score : b.score - a.score) || a.id - b.id);
        $('result-scores').innerHTML = ranked.map(p => `<li class="${v.winners.includes(p.id) ? 'won' : ''}">${art.seatBadge(p.id)}<span class="name">${escapeHtml(this.nameOf(p.id))}</span><b class="score">${p.score}</b></li>`).join('');
        $('result').showModal();
        this.showEndButtons(true);
    }

    toast(message) {
        const t = $('toast');
        t.textContent = message;
        t.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
    }
}

// 持ち時間の選択・対局の時計・時間切れの表示・遊び方は clock-ui.js
export default withClockUI(UI, { game: 'dots-and-boxes', notify: () => music.play('notify') });
