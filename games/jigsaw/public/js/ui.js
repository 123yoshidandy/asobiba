/**
 * ジグソーパズルの画面
 *
 * 盤は1つの svg。絵（use）の上に、まだはまっていないピースの形の「ふた」をかぶせ、はまったところだけ絵が見える
 * 盤は、ピンチ・ホイール・ボタンで拡大・縮小し、ドラッグで動かす（viewBox を変える）
 * ピースはトレイ（下の帯）に並ぶ。ドラッグ（かタップで選んで、場所をタップ）で盤に置き、正しい場所の近くならはまる
 * 操作はすべて play() から game.js の applyCommand に通す。途中経過は、操作のたびに端末へ保存する
 */

import {
    createGame, applyCommand, replay, undo, turnPiece, cutOf, nearSlot, slotCenter, rowColOf, trayPieces,
    COUNTS, SIZES, PICTURE_COUNT, normalizeCount, normalizePicture, normalizeSeed, mixSeed
} from './game.js';
import { suggest, commandText } from './hint.js';
import { jstDateKey, dateLabel, dailySeed, dailyResultId, dailyStatus, DAILY_COUNT } from './daily.js';
import { normalizeStats, recordGame, recordDaily, dailyStreak, formatTime } from './stats.js';
import { load, save, saveResume } from './storage.js';
import { symbolsMarkup, pieceSvg, pictureThumb, pictureName, miniPuzzle } from './art.js';
import { hEdgePath, vEdgePath, piecePath, pieceBox, PIC_W, PIC_H } from './shape.js';
import { renderHelpPictures } from './help-pictures.js';
import { music } from './music.js';
import * as Motion from './motion/motion.js';
import { recordResult } from './netplay/user-stats.js';
import { createSeed } from './random.js';

const GAME = 'jigsaw';
const SVG_NS = 'http://www.w3.org/2000/svg';
const MAX_ZOOM = 6; // 全体が見える大きさの何倍まで拡大するか
const MARGIN = 0.05; // 全体を見せるときの、絵のまわりの余白（割合）
const TOUCH_LIFT = 44; // タッチでドラッグするとき、指で隠れないよう、ピースを持ち上げて見せる高さ（px）
const CONFIRM_GUARD_MS = 450; // 二度押しの確かめで、続けざまの2回目を受け付けない間
const CONFIRM_MS = 4000; // 確かめの表示を戻すまで

const $ = (id) => document.getElementById(id);
const randomSeed = () => createSeed();
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// 自由に遊んだ対局の「もう一度」は、始めたときの設定で始める（タイトルの選びは変えない）
function startSame(ui) {
    const used = load('start');
    if (!used) return ui.startFree();
    return ui.startFree({ count: used.count, picture: used.picture, rotate: used.rotate === true });
}

export default class UI {
    constructor() {
        this.els = {
            title: $('screen-title'), game: $('screen-game'), board: $('board'), tray: $('tray'), drag: $('drag'),
            countSeg: $('count-seg'), rotateSeg: $('rotate-seg'), countNote: $('count-note'), picker: $('picture-picker'), start: $('start'), resume: $('resume'),
            daily: $('daily'), dailyNote: $('daily-note'), record: $('record'), titleArt: $('title-art'),
            modeLabel: $('mode-label'), left: $('left'), time: $('time'),
            undo: $('undo'), hint: $('hint'), frame: $('frame'), ghost: $('ghost'), menu: $('menu'),
            zoomIn: $('zoom-in'), zoomOut: $('zoom-out'), zoomFit: $('zoom-fit'),
            menuDialog: $('menu-dialog'), log: $('log'), restart: $('restart'), newGame: $('new-game'),
            result: $('result'), resultTitle: $('result-title'), resultSub: $('result-sub'), resultPic: $('result-pic'),
            resultList: $('result-list'), resultBest: $('result-best'), again: $('again'),
            help: $('help'), toast: $('toast')
        };
        const saved = load('settings');
        this.settings = {
            count: normalizeCount(saved?.count), picture: normalizePicture(saved?.picture),
            frame: saved?.frame !== false, ghost: saved?.ghost === true, rotate: saved?.rotate === true
        };
        this.stats = normalizeStats(load('stats'));
        this.game = null;
        this.cut = null;
        this.session = null; // { mode, seed, count, ..., online（オンラインの対戦中か） }
        this.race = null; // オンラインの対戦の進め方（solo-race-kit の SoloRaceSession。online.js が渡す）
        this.onlineLeave = null; // オンラインの対戦中の「ホーム」（online.js が決める。確認してから部屋を出る）
        this.trayEls = [];
        this.edges = [];
        this.pieceD = [];
        this.view = { k: 1, cx: PIC_W / 2, cy: PIC_H / 2 };
        this.fitK = 1;
        this.atFit = true;
        this.selected = null;
        this.hinted = null;
        this.timerSince = null;
        this.pointers = new Map();
        this.drag = null;
        this.suppressClick = false;
        this.armed = null; // 2回押しの確かめを待っているボタン
        this.covered = false; // 窓（メニュー・遊び方・要望）が盤をおおっている
        this.resumeAfter = false; // 窓を閉じたら、時間を動かし直す

        this.buildPicker();
        this.drawTitleArt();
        renderHelpPictures(document);
        this.bind();
        new ResizeObserver(() => this.onResize()).observe(this.els.board);
        setInterval(() => this.updateInfo(), 500);
    }

    // ---- タイトルの部品 ----

    // 絵を選ぶボタン（おまかせ＋全部の絵の見本）
    buildPicker() {
        const random = '<button type="button" role="radio" aria-checked="false" data-value="random" class="pick pick-random" aria-label="おまかせ" title="おまかせ"><span>?</span></button>';
        const pics = Array.from({ length: PICTURE_COUNT }, (_, i) =>
            `<button type="button" role="radio" aria-checked="false" data-value="${i}" class="pick" aria-label="${pictureName(i)}" title="${pictureName(i)}">${pictureThumb(i)}</button>`).join('');
        this.els.picker.innerHTML = random + pics;
    }

    drawTitleArt() {
        const picture = Math.floor(Math.random() * PICTURE_COUNT);
        const placed = Array.from({ length: 12 }, (_, i) => i).filter(i => i !== 5 && i !== 6);
        this.els.titleArt.innerHTML = miniPuzzle({
            picture, cols: 4, rows: 3, seed: 5, prefix: 'ta-', placed, width: 240,
            moved: [{ piece: 5, dx: 150, dy: -46, rot: 14 }, { piece: 6, dx: -56, dy: 120, rot: -11 }]
        });
    }

    // ---- 盤の見え方（拡大・縮小・移動） ----

    boardSize() {
        const rect = this.els.board.getBoundingClientRect();
        return { W: rect.width, H: rect.height, left: rect.left, top: rect.top };
    }

    onResize() {
        if (this.els.game.hidden || !this.game) return;
        this.computeFit();
        if (this.atFit) this.fit();
        else this.setView(this.view.k, this.view.cx, this.view.cy);
    }

    computeFit() {
        const { W, H } = this.boardSize();
        if (!W || !H) return;
        this.fitK = Math.min(W / (PIC_W * (1 + MARGIN * 2)), H / (PIC_H * (1 + MARGIN * 2)));
    }

    fit() {
        this.computeFit();
        this.atFit = true;
        this.setView(this.fitK, PIC_W / 2, PIC_H / 2);
    }

    // 拡大率 k（1 ユニットが何 px か）と、中心の位置を決めて、盤に反映する
    setView(k, cx, cy) {
        const { W, H } = this.boardSize();
        if (!W || !H) return;
        k = clamp(k, this.fitK, this.fitK * MAX_ZOOM);
        const halfW = W / (2 * k);
        const halfH = H / (2 * k);
        const m = PIC_W * MARGIN;
        cx = 2 * halfW >= PIC_W + 2 * m ? PIC_W / 2 : clamp(cx, halfW - m, PIC_W + m - halfW);
        cy = 2 * halfH >= PIC_H + 2 * m ? PIC_H / 2 : clamp(cy, halfH - m, PIC_H + m - halfH);
        this.view = { k, cx, cy };
        this.atFit = k <= this.fitK * 1.001;
        this.els.board.setAttribute('viewBox', `${cx - halfW} ${cy - halfH} ${W / k} ${H / k}`);
        this.els.zoomIn.disabled = k >= this.fitK * MAX_ZOOM * 0.999;
        this.els.zoomOut.disabled = this.atFit;
        this.els.zoomFit.disabled = this.atFit;
    }

    // 画面の座標 → 絵の座標
    toWorld(clientX, clientY) {
        const { W, H, left, top } = this.boardSize();
        const { k, cx, cy } = this.view;
        return { x: cx + (clientX - left - W / 2) / k, y: cy + (clientY - top - H / 2) / k };
    }

    // 画面の中心を保って、拡大率を変える（at：固定する画面上の点）
    zoomBy(factor, at = null) {
        const { W, H, left, top } = this.boardSize();
        const px = at ? at.x - left : W / 2;
        const py = at ? at.y - top : H / 2;
        const { k, cx, cy } = this.view;
        const world = { x: cx + (px - W / 2) / k, y: cy + (py - H / 2) / k };
        const next = clamp(k * factor, this.fitK, this.fitK * MAX_ZOOM);
        this.setView(next, world.x - (px - W / 2) / next, world.y - (py - H / 2) / next);
    }

    // 絵の座標 (x, y) が見える範囲に入るよう、盤を動かす
    reveal(x, y) {
        const { W, H } = this.boardSize();
        const { k, cx, cy } = this.view;
        const halfW = W / (2 * k) * 0.8;
        const halfH = H / (2 * k) * 0.8;
        if (Math.abs(x - cx) > halfW || Math.abs(y - cy) > halfH) this.setView(k, x, y);
    }

    // ---- 盤・トレイの組み立て ----

    // 局面から、盤の中身（絵・ふた・線）とトレイのピースを作る
    buildAssets() {
        const { game, cut } = this;
        $('symbols').innerHTML = `<svg width="0" height="0" style="position:absolute" aria-hidden="true">${symbolsMarkup(game.picture, cut)}</svg>`;
        this.pieceD = Array.from({ length: game.count }, (_, i) => piecePath(cut, Math.floor(i / game.cols), i % game.cols));
        this.edges = [];
        for (let r = 1; r < game.rows; r++) for (let c = 0; c < game.cols; c++) this.edges.push({ a: (r - 1) * game.cols + c, b: r * game.cols + c, d: hEdgePath(cut, r, c) });
        for (let r = 0; r < game.rows; r++) for (let c = 1; c < game.cols; c++) this.edges.push({ a: r * game.cols + c - 1, b: r * game.cols + c, d: vEdgePath(cut, r, c) });
        const el = (tag, attrs) => {
            const node = document.createElementNS(SVG_NS, tag);
            for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
            return node;
        };
        const use = el('use', { href: '#picture' });
        this.coverEl = el('path', { class: 'cover' });
        this.linesEl = el('path', { class: 'lines' });
        this.seamsEl = el('path', { class: 'seams' });
        this.fxEl = el('g', { class: 'fx' });
        const border = el('path', { class: 'border', d: `M0 0H${PIC_W}V${PIC_H}H0Z` });
        this.els.board.replaceChildren(use, this.coverEl, this.linesEl, this.seamsEl, border, this.fxEl);
        // トレイ
        this.els.tray.replaceChildren();
        this.trayEls = [];
        const frag = document.createDocumentFragment();
        const box = pieceBox(cut, 0, 0);
        // 回転ありは、横向きでもはみ出さないように、正方形の場所に置く
        const rw = (game.rotate ? Math.max(box.w, box.h) : box.w) / cut.cell;
        const rh = (game.rotate ? Math.max(box.w, box.h) : box.h) / cut.cell;
        this.els.tray.classList.toggle('turning', game.rotate);
        for (const piece of game.order) {
            const item = document.createElement('button');
            item.type = 'button';
            item.className = 'tray-piece';
            item.dataset.piece = String(piece);
            const { r, c } = rowColOf(game, piece);
            item.setAttribute('aria-label', `ピース ${r + 1}行${c + 1}列`);
            item.innerHTML = pieceSvg(cut, piece);
            item.style.setProperty('--rw', String(rw));
            item.style.setProperty('--rh', String(rh));
            item.dataset.turn = String(game.rot[piece]);
            item.style.setProperty('--turn', item.dataset.turn);
            this.trayEls[piece] = item;
            frag.append(item);
        }
        this.els.tray.append(frag);
        this.els.tray.scrollLeft = 0;
    }

    // 局面に合わせて、盤の「ふた」と線、トレイを更新する
    render() {
        const { game } = this;
        if (!game || !this.coverEl) return;
        let cover = '';
        let lines = '';
        let seams = '';
        for (let i = 0; i < game.count; i++) if (!game.placed[i]) cover += this.pieceD[i];
        for (const { a, b, d } of this.edges) {
            const pa = game.placed[a];
            const pb = game.placed[b];
            if (pa && pb) continue;
            if (pa !== pb) seams += d;
            else lines += d;
        }
        this.coverEl.setAttribute('d', cover);
        this.linesEl.setAttribute('d', lines);
        this.seamsEl.setAttribute('d', seams);
        this.trayEls.forEach((item, piece) => {
            item.hidden = game.placed[piece];
            item.classList.toggle('selected', piece === this.selected);
            // 向きは、いつも時計回りに動いて見えるように、回した回数を足していく
            const turn = Number(item.dataset.turn);
            const next = turn + (((game.rot[piece] - turn) % 4) + 4) % 4;
            if (next === turn) return;
            item.dataset.turn = String(next);
            item.style.setProperty('--turn', String(next));
        });
        this.applyToggles();
        this.updateInfo();
        this.updateActions();
    }

    applyToggles() {
        const { board, frame, ghost } = this.els;
        board.classList.toggle('frame-off', !this.settings.frame);
        board.classList.toggle('ghost', this.settings.ghost);
        frame.setAttribute('aria-pressed', String(this.settings.frame));
        ghost.setAttribute('aria-pressed', String(this.settings.ghost));
    }

    // ---- 画面の切り替え ----

    showTitle() {
        this.cancelDrag();
        this.persist();
        this.stopTimer();
        this.cancelResult?.();
        this.els.game.hidden = true;
        this.els.title.hidden = false;
        this.refreshTitle();
    }

    showGame() {
        this.disarm();
        this.els.title.hidden = true;
        this.els.game.hidden = false;
    }

    freeSave() {
        const raw = load('save');
        if (!raw || normalizeSeed(raw.seed) === null || !COUNTS.includes(raw.count) || !Array.isArray(raw.commands)) return null;
        return raw;
    }

    refreshTitle() {
        this.disarm();
        const { count, picture, rotate } = this.settings;
        this.els.rotateSeg.querySelectorAll('button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === (rotate ? '1' : '0'))));
        this.els.countSeg.querySelectorAll('button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === String(count))));
        this.els.picker.querySelectorAll('button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === (picture === null ? 'random' : String(picture)))));
        const { cols, rows } = SIZES[count];
        this.els.countNote.textContent = `${cols}×${rows}・${picture === null ? '絵はおまかせ' : pictureName(picture)}${rotate ? '・回転あり' : ''}`;
        this.els.resume.hidden = !this.freeSave();
        this.els.start.className = this.els.resume.hidden ? 'btn primary' : 'btn secondary'; // 途中の対局があるときは「続きから」が主
        const key = jstDateKey();
        const { status, entry } = dailyStatus(load('daily'), key);
        const note = { new: '', playing: '・途中', done: entry?.done ? `・済 ${formatTime(entry.done.ms)}` : '' }[status];
        this.els.dailyNote.textContent = `${dateLabel(key)}${note}`;
        const row = this.stats[rotate ? 'turn' : 'free'][count];
        const parts = [];
        if (row.played) parts.push(`${count}ピース${rotate ? '（回転）' : ''}：${row.won}回完成（${row.played}回）`);
        if (row.bestMs !== null) parts.push(`最短 ${formatTime(row.bestMs)}`);
        const streak = dailyStreak(this.stats, key);
        if (streak > 1) parts.push(`今日の問題 ${streak}日連続`);
        this.els.record.textContent = parts.join('・');
    }

    // ---- 始める ----

    // 消すと失われる、途中の対局があるか（手を動かしていない対局は数えない）
    hasUnfinished() {
        const raw = this.freeSave();
        return Boolean(raw && (raw.commands.length || raw.moved));
    }

    // needed のときは、2回押して run する（二度押しの勢いの2回目は無視する。キーボードは detail が 0 なので待たせない）
    confirmTwice(button, event, needed, label, run) {
        if (needed && this.armed?.button !== button) {
            this.disarm();
            this.armed = { button, html: button.innerHTML, guardUntil: performance.now() + CONFIRM_GUARD_MS, timer: setTimeout(() => this.disarm(), CONFIRM_MS) };
            button.textContent = label;
            return;
        }
        if (needed && event.detail > 0 && performance.now() < this.armed.guardUntil) return;
        this.disarm();
        run();
    }

    disarm() {
        const armed = this.armed;
        if (!armed) return;
        clearTimeout(armed.timer);
        armed.button.innerHTML = armed.html;
        this.armed = null;
    }

    // 成績はほかのタブも同じ鍵に書くので、足す直前に読み直して、この1局の分だけを足す
    freshStats() {
        if (!this.unsaved) this.stats = normalizeStats(load('stats'));
        return this.stats;
    }

    // 書けなかった端末では、次からは読み直さずに、画面に持っている値へ足していく
    keepStats() {
        save('stats', this.stats);
        this.unsaved = JSON.stringify(load('stats')) !== JSON.stringify(this.stats);
    }

    // 上がらずにやめた（1手でも動かしていれば、負けとして数える）
    abandonFreeSave() {
        const raw = this.freeSave();
        if (!raw) return;
        saveResume('save', null);
        if (raw.recorded || (!raw.commands.length && !raw.moved)) return;
        this.freshStats();
        recordGame(this.stats, { count: raw.count, won: false, rotate: raw.rotate === true });
        this.keepStats();
        recordResult({ game: GAME, id: `${GAME}-${raw.seed}-${raw.count}-${raw.started ?? 0}`, outcome: 'loss' });
    }

    // 新しいゲーム。options：{ seed, count, picture, rotate }（省くと、設定とおまかせのシード）
    startFree({ seed = randomSeed(), count = this.settings.count, picture = this.settings.picture, rotate = this.settings.rotate } = {}) {
        save('start', { count, picture, rotate });
        this.closeDialogs();
        this.cancelResult?.();
        this.persist(); // 今日の問題を遊んでいれば、そこまでを残す
        this.stopTimer();
        // 途中の対局は、次のゲームが始まる直前に消す（負けに数える）
        this.abandonFreeSave();
        this.showGame();
        this.begin({ mode: 'free', seed, count: normalizeCount(count), picture: normalizePicture(picture), rotate, started: Date.now(), elapsed: 0, hints: 0 }, [], true);
    }

    resumeFree() {
        const raw = this.freeSave();
        if (!raw) return this.refreshTitle();
        this.showGame();
        this.begin({ mode: 'free', seed: raw.seed, count: raw.count, picture: normalizePicture(raw.picture), started: raw.started ?? 0, elapsed: Number(raw.elapsed) || 0, hints: Number(raw.hints) || 0, recorded: raw.recorded === true, moved: raw.moved === true, rotate: raw.rotate === true, rot: raw.rot }, raw.commands, false);
    }

    // オンライン：配られたシードの絵と切り口を出す（記録・続きからの保存には数えない。記録は race が送る）
    beginOnline(game, race) {
        this.closeDialogs();
        this.cancelResult?.();
        this.stopTimer();
        this.race = race;
        this.showGame();
        this.begin({ mode: 'online', online: true, seed: game.seed, count: game.count, picture: game.picture, rotate: game.rotate, started: 0, elapsed: 0, hints: 0 }, game.commands, false, game);
    }

    // オンラインの部屋を出た
    endOnline() {
        this.cancelDrag();
        this.race = null;
        this.session = null;
        this.game = null;
        this.showTitle();
    }

    get isOnline() {
        return this.session?.online === true;
    }

    // オンライン：まだ始まっていない（カウントダウン中）・確定した・時間切れのあいだは、操作しない
    get raceLocked() {
        return this.race !== null && !this.race.canPlay();
    }

    startDaily() {
        const key = jstDateKey();
        const { status, entry } = dailyStatus(load('daily'), key);
        if (status === 'done') {
            const game = createGame({ seed: entry.seed, count: DAILY_COUNT });
            return this.showResult({ daily: key, seed: entry.seed, count: DAILY_COUNT, picture: game.picture, ms: entry.done.ms, hints: entry.done.hints ?? 0, best: {} });
        }
        this.persist();
        this.stopTimer();
        this.showGame();
        const base = { mode: 'daily', dailyKey: key, count: DAILY_COUNT, picture: null };
        if (status === 'playing') {
            return this.begin({ ...base, seed: entry.seed, elapsed: Number(entry.elapsed) || 0, hints: Number(entry.hints) || 0 }, entry.commands, false);
        }
        this.begin({ ...base, seed: dailySeed(key), elapsed: 0, hints: 0 }, [], true);
    }

    // preset：オンラインで、race が持つゲーム（同じものを遊ぶ。記録の送り元になる）
    begin({ rot, ...session }, commands, fresh, preset = null) {
        const setup = { seed: session.seed, count: session.count, picture: session.picture, rotate: session.rotate };
        let game = preset;
        if (!game) {
            try {
                game = replay({ ...setup, rot, commands });
            } catch {
                // 保存が壊れていたら、同じ問題の最初から
                game = createGame(setup);
            }
        }
        this.cancelDrag();
        // 始める前に窓は閉じてある（閉じた知らせが届く前でも、時間を動かせるようにする）
        this.covered = false;
        this.resumeAfter = false;
        this.session = { ...session, picture: game.picture, done: game.won };
        this.game = game;
        this.cut = cutOf(game);
        this.selected = null;
        this.hinted = null;
        this.buildAssets();
        this.els.modeLabel.textContent = session.online ? `オンライン・${session.count}ピース` : session.mode === 'daily' ? `今日の問題 ${dateLabel(session.dailyKey)}` : `${session.count}ピース・${pictureName(game.picture)}`;
        this.render();
        this.fit();
        if (fresh) music.play('shuffle');
        this.persist();
        if ((commands.length || session.moved) && !game.won) this.startTimer();
    }

    // ---- 時間と保存 ----

    elapsedNow() {
        if (!this.session) return 0;
        return this.session.elapsed + (this.timerSince === null ? 0 : performance.now() - this.timerSince);
    }

    startTimer() {
        if (this.timerSince === null && this.session && !this.session.done && !this.covered && !document.hidden) this.timerSince = performance.now();
    }

    stopTimer() {
        if (this.timerSince === null) return;
        if (this.session) this.session.elapsed = this.elapsedNow();
        this.timerSince = null;
    }

    // 窓を開いている間は時間を止め、閉じたら続きから（ひとりで遊ぶときだけ。オンラインは止めない）
    setCovered(open) {
        const covered = open && !this.isOnline;
        if (covered === this.covered) return;
        this.covered = covered;
        if (covered) {
            this.resumeAfter = this.timerSince !== null;
            this.stopTimer();
            return;
        }
        const resume = this.resumeAfter;
        this.resumeAfter = false;
        if (resume && !this.els.game.hidden && this.game && !this.game.won) this.startTimer();
    }

    persist() {
        const s = this.session;
        if (!s || !this.game || s.done || s.online) return;
        if (this.timerSince !== null) {
            s.elapsed = this.elapsedNow();
            this.timerSince = performance.now();
        }
        // 終えた今日の問題のやり直しは、ふつうのゲームの保存と終えた記録を残すため保存しない
        if (s.recorded && s.mode === 'daily') return;
        const entry = { seed: s.seed, commands: this.game.commands, elapsed: Math.round(s.elapsed), hints: s.hints, ...(s.recorded && { recorded: true }), ...(s.moved && { moved: true }), ...(s.rotate && { rotate: true, rot: this.game.rot }) };
        if (s.mode === 'daily') save('daily', { key: s.dailyKey, ...entry });
        else saveResume('save', { ...entry, count: s.count, picture: s.picture, started: s.started });
    }

    updateInfo() {
        this.els.left.textContent = String(this.game ? this.game.remaining : 0);
        this.els.time.textContent = formatTime(this.elapsedNow());
    }

    updateActions() {
        const game = this.game;
        const playing = Boolean(game) && !game.won;
        this.els.undo.disabled = !playing || !game.commands.length;
        this.els.hint.disabled = !playing;
        // オンラインでは、元に戻す・ヒント・メニュー（やり直し・新しいゲーム）を出さない
        for (const id of ['undo', 'hint', 'menu']) this.els[id].hidden = this.isOnline;
    }

    // ---- 操作 ----

    play(command, { quiet = false } = {}) {
        const game = this.game;
        if (!game || game.won || this.raceLocked) return false;
        const result = applyCommand(game, command);
        if (!result.ok) return false;
        this.race?.changed(); // オンライン：記録を送る（完成していれば確定する）
        this.clearHint();
        this.setSelected(null);
        this.startTimer();
        const placed = result.events.find(event => event.type === 'place');
        const won = result.events.some(event => event.type === 'win');
        if (placed && !quiet) {
            this.flash(placed.piece);
            if (!won) music.play(placed.joined.length ? 'gain' : 'place');
        }
        this.render();
        if (won) this.finish();
        else this.persist();
        return true;
    }

    // はまったピースを光らせる
    flash(piece) {
        if (!Motion.enabled()) return;
        const path = document.createElementNS(SVG_NS, 'path');
        path.setAttribute('d', this.pieceD[piece]);
        path.setAttribute('class', 'flash');
        this.fxEl.append(path);
        setTimeout(() => path.remove(), 520);
    }

    undoMove() {
        if (!this.game || this.game.won || this.isOnline) return;
        const before = undo(this.game);
        if (!before) return;
        this.game = before;
        this.session.moved = true; // 全部戻してからやめても、手を動かした回に数える
        this.clearHint();
        this.setSelected(null);
        music.play('cancel');
        this.render();
        this.persist();
    }

    restart() {
        const s = this.session;
        if (!s || s.online) return;
        this.cancelResult?.();
        this.closeDialogs();
        this.stopTimer();
        if (s.done) {
            // 上がったあとのやり直しは、記録に入れない新しい回として始める
            this.begin({ ...s, started: Date.now(), elapsed: 0, hints: 0, recorded: true, moved: false }, [], true);
            return;
        }
        // 結果が付く前のやり直しは、同じ1回の続き（手を動かしていれば、やめたときに負けに数える）
        // 時間もそのまま（0 に戻すと、覚えた場所を並べ直すだけの短い時間が最短記録に付く）
        if (this.game.commands.length) s.moved = true;
        this.begin({ ...s }, [], true);
    }

    setSelected(piece) {
        if (this.selected !== null) this.trayEls[this.selected]?.classList.remove('selected');
        this.selected = piece;
        if (piece !== null) this.trayEls[piece]?.classList.add('selected');
    }

    // ピースの中心を絵の座標 (x, y) に置いた。近ければはめる
    tryPlace(piece, x, y) {
        const game = this.game;
        if (!game || game.won || game.placed[piece] || this.raceLocked) return false;
        if (nearSlot(game, piece, x, y) && game.rot[piece] === 0) return this.play({ type: 'place', piece });
        this.reject(piece);
        return false;
    }

    reject(piece) {
        music.play('error');
        const item = this.trayEls[piece];
        if (item) {
            item.classList.add('shake');
            setTimeout(() => item.classList.remove('shake'), 300);
        }
        // 回転ありは、場所と向きのどちらが違うかは言わない（場所の当てずっぽうに使えないように）
        this.toast(this.game.rotate ? '場所か向きが違うようです' : 'そこではないようです');
    }

    // ---- ヒント ----

    clearHint() {
        if (this.hinted === null) return;
        this.trayEls[this.hinted]?.classList.remove('recommended');
        this.hinted = null;
        this.fxEl?.querySelectorAll('.hint-glow').forEach(node => node.remove());
    }

    showHint() {
        const game = this.game;
        if (!game || game.won || this.isOnline) return;
        const chosen = this.selected !== null && !game.placed[this.selected] ? this.selected : null;
        this.clearHint();
        const piece = chosen ?? suggest(game).piece;
        const path = document.createElementNS(SVG_NS, 'path');
        path.setAttribute('d', this.pieceD[piece]);
        path.setAttribute('class', 'hint-glow');
        this.fxEl.append(path);
        this.hinted = piece;
        // 回転ありは、向きも直す
        const turned = game.rot[piece] !== 0;
        if (turned) {
            game.rot[piece] = 0;
            this.render();
        }
        const item = this.trayEls[piece];
        item.classList.add('recommended');
        const { x, y } = slotCenter(game, piece);
        this.reveal(x, y);
        const tray = this.els.tray;
        tray.scrollTo({ left: item.offsetLeft - (tray.clientWidth - item.clientWidth) / 2, behavior: Motion.enabled() ? 'smooth' : 'auto' });
        this.session.hints++;
        this.persist();
        music.play('select');
        const { r, c } = rowColOf(game, piece);
        this.toast(`${chosen === null ? 'このピースの' : '選んだピースの'}場所を光らせました（${r + 1}行${c + 1}列）${turned ? '。向きも直しました' : ''}`);
    }

    // ---- 上がり ----

    finish() {
        const s = this.session;
        this.stopTimer();
        s.done = true;
        // オンライン：結果は対戦の終わりに順位の窓で出す（記録・成績には数えない）
        if (s.online) {
            music.play('win');
            this.updateActions();
            this.fit();
            this.toast('完成！ ほかの人を待っています');
            return;
        }
        const ms = Math.round(s.elapsed);
        let best = {};
        if (!s.recorded) this.freshStats();
        // 結果が付いたあとのやり直しは、記録に入れない
        if (s.recorded) {
            if (s.mode !== 'daily') saveResume('save', null);
        } else if (s.mode === 'daily') {
            recordDaily(this.stats, s.dailyKey, { ms });
            save('daily', { key: s.dailyKey, seed: s.seed, done: { ms, hints: s.hints } });
            recordResult({ game: GAME, id: dailyResultId(s.dailyKey), outcome: 'win' });
        } else {
            best = recordGame(this.stats, { count: s.count, won: true, ms, hints: s.hints, rotate: s.rotate });
            saveResume('save', null);
            recordResult({ game: GAME, id: `${GAME}-${s.seed}-${s.count}-${s.started ?? 0}`, outcome: 'win' });
        }
        if (!s.recorded) this.keepStats();
        music.play('win');
        this.updateActions();
        this.fit();
        this.cancelResult = Motion.afterIdle(() => this.showResult({ daily: s.mode === 'daily' ? s.dailyKey : null, seed: s.seed, count: s.count, picture: s.picture, rotate: s.rotate, ms, hints: s.hints, best }), 900);
    }

    showResult({ daily, seed, count, picture, rotate, ms, hints, best }) {
        const { resultTitle, resultSub, resultPic, resultList, resultBest, again, result } = this.els;
        resultTitle.textContent = '完成！';
        const streak = daily ? dailyStreak(this.stats, daily) : 0;
        resultSub.textContent = daily ? `今日の問題 ${dateLabel(daily)}${streak > 1 ? `・${streak}日連続` : ''}` : `${pictureName(picture)}・#${seed}`;
        resultPic.innerHTML = pictureThumb(picture, { prefix: 'rs-' });
        const kind = rotate ? '（回転）' : '';
        const rows = [['ピース', `${count}ピース${kind}`], ['時間', formatTime(ms)], ['ヒント', hints ? `${hints}回` : 'なし']];
        resultList.innerHTML = rows.map(([name, value]) => `<dt>${name}</dt><dd>${value}</dd>`).join('');
        resultBest.hidden = !best.bestMs;
        resultBest.textContent = best.bestMs ? `${count}ピース${kind}の最短の時間を更新しました` : '';
        this.resultDaily = Boolean(daily);
        again.textContent = !daily ? 'もう一度' : this.hasUnfinished() ? '続きから' : '新しいゲーム';
        if (!result.open) result.showModal();
    }

    // 結果の窓の主ボタン。今日の問題のあとで途中の対局があれば、捨てずに続きへ戻る
    playAgain() {
        if (!this.resultDaily) return startSame(this);
        if (!this.hasUnfinished()) return this.startFree();
        this.closeDialogs();
        this.cancelResult?.();
        this.stopTimer();
        this.resumeFree();
    }

    // ---- メニュー・知らせ ----

    openMenu() {
        this.disarm();
        const s = this.session;
        const lines = [];
        if (this.game && s) {
            const sim = createGame({ seed: s.seed, count: s.count, picture: s.picture });
            for (const command of this.game.commands) {
                lines.push(commandText(sim, command));
                applyCommand(sim, command);
            }
        }
        this.els.log.innerHTML = lines.map(line => `<li>${line}</li>`).join('');
        this.els.restart.disabled = !this.game;
        this.els.menuDialog.showModal();
        this.els.log.scrollTop = this.els.log.scrollHeight;
    }

    closeDialogs() {
        document.querySelectorAll('dialog[open]').forEach(dialog => dialog.close());
    }

    toast(text, ms = 2600) {
        const { toast } = this.els;
        toast.textContent = text;
        toast.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => toast.classList.remove('show'), ms);
    }

    // ---- トレイからのドラッグ・盤の移動 ----

    onTrayDown(event) {
        const item = event.target.closest('.tray-piece');
        if (!item || this.drag || !this.game || this.game.won || this.raceLocked) return;
        if (event.pointerType === 'mouse' && event.button !== 0) return;
        this.pressed = { x: event.clientX, y: event.clientY };
        this.drag = { piece: Number(item.dataset.piece), id: event.pointerId, sx: event.clientX, sy: event.clientY, started: false, type: event.pointerType, item };
    }

    onDragMove(event) {
        const d = this.drag;
        if (!d || event.pointerId !== d.id) return;
        if (!d.started) {
            const dx = event.clientX - d.sx;
            const dy = event.clientY - d.sy;
            const go = d.type === 'mouse'
                ? Math.hypot(dx, dy) > 5
                : (dy < -10 && Math.abs(dy) > Math.abs(dx) * 0.6) || (Math.abs(dy) > 16 && Math.abs(dy) > Math.abs(dx));
            if (!go) return;
            this.startDrag();
        }
        event.preventDefault();
        this.moveFloating(event.clientX, event.clientY);
    }

    startDrag() {
        const d = this.drag;
        d.started = true;
        this.suppressClick = true;
        this.clearHint();
        this.setSelected(null);
        // 盤の大きさ（拡大率）で見せる。ただし、小さすぎないように
        const { cut } = this;
        const k = Math.max(this.view.k, 34 / cut.cell);
        const box = pieceBox(cut, 0, 0);
        const floating = this.els.drag;
        floating.innerHTML = d.item.innerHTML;
        d.w = (this.game.rotate ? Math.max(box.w, box.h) : box.w) * k;
        d.h = (this.game.rotate ? Math.max(box.w, box.h) : box.h) * k;
        floating.style.width = `${d.w}px`;
        floating.style.height = `${d.h}px`;
        floating.style.setProperty('--turn', String(this.game.rot[d.piece]));
        floating.hidden = false;
        d.item.classList.add('lifted');
        music.play('select');
    }

    moveFloating(x, y) {
        const d = this.drag;
        const lift = d.type === 'mouse' ? 0 : TOUCH_LIFT;
        d.cx = x;
        d.cy = y - lift;
        this.els.drag.style.transform = `translate(${d.cx - d.w / 2}px, ${d.cy - d.h / 2}px)`;
        const rect = this.els.board.getBoundingClientRect();
        this.els.drag.classList.toggle('over', d.cx >= rect.left && d.cx <= rect.right && d.cy >= rect.top && d.cy <= rect.bottom);
    }

    onDragEnd(event, cancelled = false) {
        const d = this.drag;
        if (!d || event.pointerId !== d.id) return;
        this.drag = null;
        if (!d.started) return;
        this.els.drag.hidden = true;
        this.els.drag.innerHTML = '';
        d.item.classList.remove('lifted');
        setTimeout(() => { this.suppressClick = false; }, 60);
        if (cancelled) return;
        const rect = this.els.board.getBoundingClientRect();
        if (d.cx < rect.left || d.cx > rect.right || d.cy < rect.top || d.cy > rect.bottom) {
            music.play('cancel');
            return;
        }
        const world = this.toWorld(d.cx, d.cy);
        this.tryPlace(d.piece, world.x, world.y);
    }

    cancelDrag() {
        if (!this.drag) return;
        this.els.drag.hidden = true;
        this.els.drag.innerHTML = '';
        this.drag.item?.classList.remove('lifted');
        this.drag = null;
    }

    onTrayClick(event) {
        const item = event.target.closest('.tray-piece');
        if (!item || this.suppressClick || !this.game || this.game.won || this.raceLocked) return;
        const piece = Number(item.dataset.piece);
        if (this.game.rotate) return this.turnTap(event, piece);
        this.clearHint();
        if (this.selected === piece) {
            this.setSelected(null);
            music.play('cancel');
        } else {
            this.setSelected(piece);
            music.play('select');
        }
    }

    // 回転ありの「押す」：選んで 90 度回す。指が動いたときは、引きずりや横送りのつもりなので回さない
    turnTap(event, piece) {
        const from = this.pressed;
        if (event.detail > 0 && from && Math.hypot(event.clientX - from.x, event.clientY - from.y) > 8) return;
        this.clearHint();
        if (!turnPiece(this.game, piece)) return;
        this.setSelected(piece);
        this.session.moved = true; // 回しただけでも、手を動かした回に数える
        this.startTimer();
        this.render();
        this.persist();
        music.play('select');
    }

    // 盤の上の操作：1本の指（マウス）で動かす、2本の指でつまんで拡大・縮小する、動かさずに離したらタップ
    onBoardDown(event) {
        if (event.pointerType === 'mouse' && event.button !== 0) return;
        try {
            this.els.board.setPointerCapture(event.pointerId);
        } catch {
            // 取れなくても、盤の上の操作は続けられる
        }
        this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        this.gesture = this.pointers.size >= 2 ? this.pinchStart() : { kind: 'pan', sx: event.clientX, sy: event.clientY, cx: this.view.cx, cy: this.view.cy, moved: false };
    }

    pinchStart() {
        const [a, b] = [...this.pointers.values()];
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        return { kind: 'pinch', dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, k: this.view.k, world: this.toWorld(mid.x, mid.y), moved: true };
    }

    onBoardMove(event) {
        if (!this.pointers.has(event.pointerId)) return;
        this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        const g = this.gesture;
        if (!g) return;
        const { W, H, left, top } = this.boardSize();
        if (g.kind === 'pinch' && this.pointers.size >= 2) {
            const [a, b] = [...this.pointers.values()];
            const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
            const k = clamp(g.k * (Math.hypot(a.x - b.x, a.y - b.y) / g.dist), this.fitK, this.fitK * MAX_ZOOM);
            this.setView(k, g.world.x - (mid.x - left - W / 2) / k, g.world.y - (mid.y - top - H / 2) / k);
            return;
        }
        if (g.kind !== 'pan') return;
        const dx = event.clientX - g.sx;
        const dy = event.clientY - g.sy;
        if (!g.moved && Math.hypot(dx, dy) < 6) return;
        g.moved = true;
        const k = this.view.k;
        this.setView(k, g.cx - dx / k, g.cy - dy / k);
    }

    onBoardUp(event) {
        if (!this.pointers.has(event.pointerId)) return;
        const g = this.gesture;
        this.pointers.delete(event.pointerId);
        if (this.pointers.size === 0) {
            this.gesture = null;
            if (g?.kind === 'pan' && !g.moved && event.type === 'pointerup') this.onBoardTap(event.clientX, event.clientY);
        } else {
            // 指が減ったら、残った指で動かし直す
            const [rest] = [...this.pointers.values()];
            this.gesture = { kind: 'pan', sx: rest.x, sy: rest.y, cx: this.view.cx, cy: this.view.cy, moved: true };
        }
    }

    // 盤のタップ：トレイで選んだピースがあれば、そこへ置く
    onBoardTap(clientX, clientY) {
        if (this.selected === null) return;
        const world = this.toWorld(clientX, clientY);
        this.tryPlace(this.selected, world.x, world.y);
    }

    onWheel(event) {
        event.preventDefault();
        this.zoomBy(Math.exp(-event.deltaY * 0.0015), { x: event.clientX, y: event.clientY });
    }

    bind() {
        const { els } = this;
        const choose = (seg, apply) => seg.addEventListener('click', event => {
            const button = event.target.closest('button[data-value]');
            if (!button) return;
            apply(button.dataset.value);
            save('settings', this.settings);
            music.play('select');
            this.refreshTitle();
        });
        choose(els.countSeg, value => { this.settings.count = normalizeCount(value); });
        choose(els.rotateSeg, value => { this.settings.rotate = value === '1'; });
        choose(els.picker, value => { this.settings.picture = normalizePicture(value); });
        els.start.addEventListener('click', event => this.confirmTwice(els.start, event, this.hasUnfinished(), 'やめて新しく？', () => this.startFree()));
        els.resume.addEventListener('click', () => this.resumeFree());
        els.daily.addEventListener('click', () => this.startDaily());
        $('home').addEventListener('click', () => (this.isOnline && this.onlineLeave ? this.onlineLeave() : this.showTitle()));
        $('open-help-title').addEventListener('click', () => els.help.showModal());
        $('open-help-game').addEventListener('click', () => els.help.showModal());
        document.querySelectorAll('dialog .close').forEach(button => button.addEventListener('click', () => button.closest('dialog').close()));
        // 外側（背景）を押したら閉じる
        document.querySelectorAll('dialog').forEach(dialog => dialog.addEventListener('click', event => {
            if (event.target === dialog && dialog !== els.result) dialog.close();
        }));

        // 窓を閉じたら、2回押しの確かめを解く
        document.querySelectorAll('dialog').forEach(dialog => dialog.addEventListener('close', () => this.disarm()));
        // 結果のほかの窓（要望の窓は、押したときに足される）を開いている間は、時間を止める
        new MutationObserver(() => this.setCovered(Boolean(document.querySelector('dialog[open]:not(#result)'))))
            .observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['open'] });

        // トレイからのドラッグ
        els.tray.addEventListener('pointerdown', event => this.onTrayDown(event));
        els.tray.addEventListener('click', event => this.onTrayClick(event));
        document.addEventListener('pointermove', event => this.onDragMove(event), { passive: false });
        document.addEventListener('pointerup', event => this.onDragEnd(event));
        document.addEventListener('pointercancel', event => this.onDragEnd(event, true));

        // 盤の拡大・縮小・移動
        els.board.addEventListener('pointerdown', event => this.onBoardDown(event));
        els.board.addEventListener('pointermove', event => this.onBoardMove(event));
        els.board.addEventListener('pointerup', event => this.onBoardUp(event));
        els.board.addEventListener('pointercancel', event => this.onBoardUp(event));
        els.board.addEventListener('wheel', event => this.onWheel(event), { passive: false });
        els.zoomIn.addEventListener('click', () => this.zoomBy(1.6));
        els.zoomOut.addEventListener('click', () => this.zoomBy(1 / 1.6));
        els.zoomFit.addEventListener('click', () => this.fit());

        els.undo.addEventListener('click', () => this.undoMove());
        els.hint.addEventListener('click', () => this.showHint());
        const toggle = (button, key) => button.addEventListener('click', () => {
            this.settings[key] = !this.settings[key];
            save('settings', this.settings);
            music.play('select');
            this.applyToggles();
        });
        toggle(els.frame, 'frame');
        toggle(els.ghost, 'ghost');
        els.menu.addEventListener('click', () => this.openMenu());
        els.restart.addEventListener('click', event => {
            const losing = Boolean(this.session && !this.session.done && this.game?.commands.length);
            this.confirmTwice(els.restart, event, losing, '最初からやり直す？', () => this.restart());
        });
        els.newGame.addEventListener('click', event => this.confirmTwice(els.newGame, event, this.hasUnfinished(), 'やめて新しく？', () => this.startFree()));
        els.again.addEventListener('click', () => this.playAgain());
        $('result-home').addEventListener('click', () => {
            this.closeDialogs();
            this.showTitle();
        });

        // 別のタブを見ている間は、時間を止める
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) {
                this.persist();
                this.stopTimer();
            } else if (!els.game.hidden && (this.game?.commands.length || this.session?.moved) && !this.game?.won) {
                this.startTimer();
            }
        });
        window.addEventListener('pagehide', () => this.persist());
    }
}
