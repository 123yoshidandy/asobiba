/**
 * 四川省の画面
 *
 * 牌は盤のマスの数だけ要素を作り置きし、局面から決まる位置へ transform で置く
 * 操作はすべて play() から game.js の applyCommand に通す。途中経過は、操作のたびに端末へ保存する
 * オンライン（同じ盤で競う）：配られたシードの盤を beginOnline で出す。記録・保存・ヒント・元に戻す・やり直しは使わない。操作のたびに race.changed()
 */

import {
    SIZES, createGame, applyCommand, replay, undo, legalPairs, findPath,
    normalizeSize, normalizeShuffles, normalizeSeed, shufflesLeft
} from './game.js';
import { suggest, commandText } from './hint.js';
import { jstDateKey, dateLabel, dailySeed, dailyResultId, dailyStatus, DAILY_SIZE, DAILY_SHUFFLES } from './daily.js';
import { normalizeStats, recordGame, recordDaily, dailyStreak, formatTime } from './stats.js';
import { load, save, saveResume } from './storage.js';
import { symbolsSvg, createTileElement, setTileKind, tileHtml } from './art.js';
import { renderHelpPictures } from './help-pictures.js';
import { music } from './music.js';
import * as Motion from './motion/motion.js';
import { recordResult } from './netplay/user-stats.js';
import { createSeed } from './random.js';

const GAME = 'shisen-sho';
const HINT_LIMIT_MS = 1500; // ヒントを探す時間の上限
const PATH_MS = 420; // 線を見せておく時間
const AUTO_SHUFFLE_MS = 700; // 消せるペアがなくなってから、自動で並べ替えるまでの間
const CONFIRM_GUARD_MS = 450; // 二度押しの確かめで、続けざまの2回目を受け付けない間
const CONFIRM_MS = 4000; // 確かめの表示を戻すまで
const SVG_NS = 'http://www.w3.org/2000/svg';

const $ = (id) => document.getElementById(id);
const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));
const randomSeed = () => createSeed();

// 自由に遊んだ対局の「もう一度」は、始めたときの設定で始める（タイトルの選びは変えない）
function startSame(ui) {
    const used = load('start');
    if (!used) return ui.startFree();
    return ui.startFree({ size: used.size, shuffles: used.shuffles });
}

export default class UI {
    constructor() {
        this.els = {
            title: $('screen-title'), game: $('screen-game'), board: $('board'), pathLayer: $('path-layer'),
            sizeSeg: $('size-seg'), sizeNote: $('size-note'), shuffleSeg: $('shuffle-seg'), start: $('start'), resume: $('resume'),
            daily: $('daily'), dailyNote: $('daily-note'), record: $('record'),
            modeLabel: $('mode-label'), pairs: $('pairs'), time: $('time'),
            undo: $('undo'), hint: $('hint'), shuffle: $('shuffle'), shuffleLabel: $('shuffle-label-game'), menu: $('menu'),
            menuDialog: $('menu-dialog'), log: $('log'), restart: $('restart'), newGame: $('new-game'),
            result: $('result'), resultTitle: $('result-title'), resultSub: $('result-sub'), resultList: $('result-list'), resultBest: $('result-best'), again: $('again'),
            help: $('help'), toast: $('toast')
        };
        const saved = load('settings');
        this.settings = { size: normalizeSize(saved?.size), shuffles: normalizeShuffles(saved?.shuffles) };
        this.stats = normalizeStats(load('stats'));
        this.game = null;
        this.session = null; // { mode: 'free' | 'daily' | 'online', seed, size, maxShuffles, elapsed, hints, done, ... }
        this.race = null; // オンラインの対戦の進め方（solo-race-kit の SoloRaceSession。online.js が渡す）
        this.onlineLeave = null; // オンラインの対戦中の「ホーム」（online.js が決める。確認してから部屋を出る）
        this.metrics = null;
        this.tileEls = [];
        this.dims = null;
        this.selected = null;
        this.locked = false; // ヒントを探す間は、操作を受けない
        this.timerSince = null;
        this.hinted = [];
        this.autoToken = 0;
        this.armed = null; // もう一度押すのを待っているボタン { button, text, guardUntil, timer }

        $('symbols').innerHTML = symbolsSvg();
        $('title-art').innerHTML = [0, 13, 12, 19].map(kind => tileHtml(kind)).join('');
        renderHelpPictures(document);
        this.bind();
        new ResizeObserver(() => {
            if (this.els.game.hidden || !this.game) return;
            this.measure();
            this.render(true);
        }).observe(this.els.board);
        setInterval(() => this.updateInfo(), 500);
    }

    // ---- 盤の部品 ----

    // 盤の大きさ（マスの数）に合わせて、牌の要素を作り直す
    prepareBoard(cols, rows) {
        if (this.dims && this.dims.cols === cols && this.dims.rows === rows) return;
        this.tileEls.forEach(el => el.remove());
        this.tileEls = Array.from({ length: cols * rows }, (_, cell) => {
            const el = createTileElement(cell);
            this.els.board.append(el);
            return el;
        });
        this.dims = { cols, rows };
    }

    // 場の大きさから、牌の大きさと置き場所を決める（盤のまわりに、線が通れる半マス分の余白を残す）
    measure() {
        if (!this.dims) return;
        const { board } = this.els;
        const W = board.clientWidth;
        const H = board.clientHeight;
        if (!W || !H) return;
        const { cols, rows } = this.dims;
        const cw0 = W / (cols + 1);
        const ch0 = H / (rows + 1);
        const ch = Math.floor(Math.min(ch0, cw0 * 1.3));
        const cw = Math.floor(Math.min(cw0, ch));
        const left = Math.floor((W - cols * cw) / 2);
        const top = Math.floor((H - rows * ch) / 2);
        this.metrics = { W, H, cw, ch, left, top };
        board.style.setProperty('--cw', `${cw}px`);
        board.style.setProperty('--ch', `${ch}px`);
        this.els.pathLayer.setAttribute('viewBox', `0 0 ${W} ${H}`);
        this.tileEls.forEach((el, cell) => {
            el.style.transform = `translate(${left + (cell % cols) * cw}px, ${top + Math.floor(cell / cols) * ch}px)`;
        });
    }

    // 局面に合わせて、牌の絵柄と消えているかを決める
    render(instant = false) {
        const game = this.game;
        if (!game || !this.metrics) return;
        const animate = !instant && Motion.enabled();
        game.tiles.forEach((kind, cell) => {
            const el = this.tileEls[cell];
            if (kind >= 0) {
                const changed = el.dataset.kind !== String(kind);
                setTileKind(el, kind);
                el.classList.remove('gone');
                el.disabled = false;
                if (changed && animate && el.dataset.shown) this.pop(el);
                el.dataset.shown = '1';
            } else {
                el.classList.toggle('instant', !animate);
                el.classList.add('gone');
                el.disabled = true;
                el.classList.remove('selected');
            }
        });
        this.els.board.classList.toggle('settled', !animate);
        this.updateInfo();
        this.updateActions();
    }

    // 並べ替えで絵柄が変わった牌を、はずませる
    pop(el) {
        el.classList.remove('pop');
        void el.offsetWidth;
        el.classList.add('pop');
        setTimeout(() => el.classList.remove('pop'), 360);
    }

    // 線を見せる（cell の中心を結ぶ。盤の外側のマスは、半マス分の余白の中）
    showPath(path) {
        const { cw, ch, left, top } = this.metrics;
        const layer = this.els.pathLayer;
        const point = ({ r, c }) => `${left + (c + 0.5) * cw},${top + (r + 0.5) * ch}`;
        const line = document.createElementNS(SVG_NS, 'polyline');
        line.setAttribute('points', path.map(point).join(' '));
        line.setAttribute('class', 'path-line');
        const dots = [path[0], path[path.length - 1]].map(p => {
            const [x, y] = point(p).split(',');
            const dot = document.createElementNS(SVG_NS, 'circle');
            dot.setAttribute('cx', x);
            dot.setAttribute('cy', y);
            dot.setAttribute('r', String(Math.max(3, Math.round(cw * 0.1))));
            dot.setAttribute('class', 'path-dot');
            return dot;
        });
        layer.replaceChildren(line, ...dots);
        clearTimeout(this.pathTimer);
        this.pathTimer = setTimeout(() => layer.replaceChildren(), PATH_MS);
    }

    // ---- 画面の切り替え ----

    showTitle() {
        this.autoToken++;
        this.setLocked(false);
        this.persist();
        this.stopTimer();
        this.cancelResult?.();
        this.els.game.hidden = true;
        this.els.title.hidden = false;
        this.refreshTitle();
    }

    showGame() {
        this.els.title.hidden = true;
        this.els.game.hidden = false;
        this.measure();
    }

    freeSave() {
        const raw = load('save');
        if (!raw || normalizeSeed(raw.seed) === null || !SIZES[raw.size] || !Array.isArray(raw.commands)) return null;
        return raw;
    }

    refreshTitle() {
        this.disarm();
        const { size, shuffles } = this.settings;
        this.els.sizeSeg.querySelectorAll('button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === size)));
        this.els.shuffleSeg.querySelectorAll('button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === String(shuffles))));
        const { cols, rows, kinds } = SIZES[size];
        this.els.sizeNote.textContent = `${cols}×${rows}・${cols * rows}枚・絵柄 ${kinds}種類`;
        this.els.resume.hidden = !this.freeSave();
        this.els.start.className = this.els.resume.hidden ? 'btn primary' : 'btn secondary'; // 途中の対局があるときは「続きから」が主
        const key = jstDateKey();
        const { status, entry } = dailyStatus(load('daily'), key);
        const note = { new: '', playing: '・途中', done: entry?.done ? `・済 ${formatTime(entry.done.ms)}` : '' }[status];
        this.els.dailyNote.textContent = `${dateLabel(key)}${note}`;
        const row = this.stats.free[size];
        const parts = [];
        if (row.played) parts.push(`${SIZES[size].label}：${row.won}勝（${row.played}回）`);
        if (row.bestMs !== null) parts.push(`最短 ${formatTime(row.bestMs)}`);
        if (row.bestShuffles !== null) parts.push(`並べ替え最少 ${row.bestShuffles}回`);
        const streak = dailyStreak(this.stats, key);
        if (streak > 1) parts.push(`今日の問題 ${streak}日連続`);
        this.els.record.textContent = parts.join('・');
    }

    setLocked(locked) {
        this.locked = locked;
        this.updateActions();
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
            this.armed = { button, text: button.textContent, guardUntil: performance.now() + CONFIRM_GUARD_MS, timer: setTimeout(() => this.disarm(), CONFIRM_MS) };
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
        armed.button.textContent = armed.text;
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
        recordGame(this.stats, { size: raw.size, won: false });
        this.keepStats();
        recordResult({ game: GAME, id: `${GAME}-${raw.seed}-${raw.size}-${raw.started ?? 0}`, outcome: 'loss' });
    }

    hideTiles() {
        this.game = null;
        this.session = null;
        this.tileEls.forEach(el => { el.classList.add('gone', 'instant'); el.disabled = true; delete el.dataset.shown; });
        this.els.pathLayer.replaceChildren();
        this.selected = null;
        this.updateInfo();
        this.updateActions();
    }

    // 新しいゲーム。options：{ seed, size, shuffles }（省くと、設定とおまかせのシード）
    startFree({ seed = randomSeed(), size = this.settings.size, shuffles = this.settings.shuffles } = {}) {
        save('start', { size, shuffles });
        this.closeDialogs();
        this.cancelResult?.();
        this.stopTimer();
        this.abandonFreeSave();
        this.hideTiles();
        this.showGame();
        this.begin({ mode: 'free', seed, size: normalizeSize(size), maxShuffles: normalizeShuffles(shuffles), started: Date.now(), elapsed: 0, hints: 0 }, [], true);
    }

    resumeFree() {
        const raw = this.freeSave();
        if (!raw) return this.refreshTitle();
        this.showGame();
        this.begin({ mode: 'free', seed: raw.seed, size: raw.size, maxShuffles: normalizeShuffles(raw.maxShuffles), started: raw.started ?? 0, elapsed: Number(raw.elapsed) || 0, hints: Number(raw.hints) || 0, recorded: raw.recorded === true, moved: raw.moved === true }, raw.commands, false);
    }

    startDaily() {
        const key = jstDateKey();
        const { status, entry } = dailyStatus(load('daily'), key);
        if (status === 'done') {
            return this.showResult({ daily: key, size: DAILY_SIZE, ms: entry.done.ms, shuffles: entry.done.shuffles, hints: entry.done.hints ?? 0, best: {} });
        }
        this.persist();
        this.stopTimer();
        this.hideTiles();
        this.showGame();
        const base = { mode: 'daily', dailyKey: key, size: DAILY_SIZE, maxShuffles: DAILY_SHUFFLES };
        if (status === 'playing') {
            return this.begin({ ...base, seed: entry.seed, elapsed: Number(entry.elapsed) || 0, hints: Number(entry.hints) || 0 }, entry.commands, false);
        }
        this.begin({ ...base, seed: dailySeed(key), elapsed: 0, hints: 0 }, [], true);
    }

    begin(session, commands, fresh) {
        const setup = { seed: session.seed, size: session.size, maxShuffles: session.maxShuffles };
        let game;
        try {
            game = replay({ ...setup, commands });
        } catch {
            // 保存が壊れていたら、同じ問題の最初から
            game = createGame(setup);
        }
        this.autoToken++;
        this.session = { ...session, done: game.won };
        this.game = game;
        this.selected = null;
        this.clearHint();
        this.prepareBoard(game.cols, game.rows);
        this.measure();
        this.els.modeLabel.textContent = session.mode === 'daily' ? `今日の問題 ${dateLabel(session.dailyKey)}` : `${SIZES[session.size].label}・#${session.seed}`;
        this.tileEls.forEach(el => { delete el.dataset.shown; });
        this.render(true);
        if (fresh && Motion.enabled()) {
            music.play('shuffle');
            this.tileEls.forEach((el, cell) => {
                el.style.transitionDelay = `${(cell % game.cols + Math.floor(cell / game.cols)) * 18}ms`;
                this.pop(el);
            });
            setTimeout(() => this.tileEls.forEach(el => { el.style.transitionDelay = ''; }), 700);
        }
        this.persist();
        if (commands.length && !game.won) this.startTimer();
        // 組がないまま保存された局面（自動の並べ替えの前に離れたなど）は、ここで判定する
        this.checkStuck();
    }

    // オンライン：配られたシードの盤を出す（成績・保存には数えない。記録は race が送る）。再読み込みで続くときは、手が進んだ局面で来る
    beginOnline(game, race) {
        this.closeDialogs();
        this.cancelResult?.();
        this.stopTimer();
        this.autoToken++;
        this.setLocked(false);
        this.race = race;
        this.session = { mode: 'online', online: true, seed: game.seed, size: game.size, maxShuffles: game.maxShuffles, elapsed: 0, hints: 0, done: game.won || this.isDead(game) };
        this.game = game;
        this.selected = null;
        this.clearHint();
        this.els.pathLayer.replaceChildren();
        this.showGame();
        this.prepareBoard(game.cols, game.rows);
        this.measure();
        this.els.modeLabel.textContent = `オンライン・${SIZES[game.size].label}`;
        this.tileEls.forEach(el => { delete el.dataset.shown; });
        this.render(true);
        if (!game.commands.length && Motion.enabled()) {
            music.play('shuffle');
            this.tileEls.forEach((el, cell) => {
                el.style.transitionDelay = `${(cell % game.cols + Math.floor(cell / game.cols)) * 18}ms`;
                this.pop(el);
            });
            setTimeout(() => this.tileEls.forEach(el => { el.style.transitionDelay = ''; }), 700);
        }
        if (game.commands.length && !this.session.done) this.startTimer();
        this.updateActions();
        if (!this.session.done) this.checkStuck();
    }

    // オンラインの部屋を出た
    endOnline() {
        this.race = null;
        this.autoToken++;
        this.stopTimer();
        this.hideTiles();
        this.showTitle();
    }

    get isOnline() {
        return this.session?.online === true;
    }

    // つなげるペアも、並べ替えの回数もなく、もう進められない
    isDead(game) {
        return !game.won && shufflesLeft(game) <= 0 && !legalPairs(game).length;
    }

    // ---- 時間と保存 ----

    elapsedNow() {
        if (!this.session) return 0;
        return this.session.elapsed + (this.timerSince === null ? 0 : performance.now() - this.timerSince);
    }

    // 遊び方・メニューを開いている間は、時間を進めない（オンラインは除く）
    dialogPaused() {
        return !this.isOnline && Boolean(this.els.help.open || this.els.menuDialog.open);
    }

    openDialog(dialog) {
        if (!this.isOnline) {
            this.stopTimer();
            this.persist();
        }
        dialog.showModal();
    }

    resumeTimer() {
        if (!this.els.game.hidden && this.game?.commands.length && !this.game.won) this.startTimer();
    }

    startTimer() {
        if (this.dialogPaused()) return;
        if (this.timerSince === null && this.session && !this.session.done && !document.hidden) this.timerSince = performance.now();
    }

    stopTimer() {
        if (this.timerSince === null) return;
        if (this.session) this.session.elapsed = this.elapsedNow();
        this.timerSince = null;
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
        const entry = { seed: s.seed, commands: this.game.commands, elapsed: Math.round(s.elapsed), hints: s.hints, ...(s.recorded && { recorded: true }), ...(s.moved && { moved: true }) };
        if (s.mode === 'daily') save('daily', { key: s.dailyKey, ...entry });
        else saveResume('save', { ...entry, size: s.size, maxShuffles: s.maxShuffles, started: s.started });
    }

    updateInfo() {
        this.els.pairs.textContent = String(this.game ? this.game.remaining / 2 : 0);
        this.els.time.textContent = formatTime(this.elapsedNow());
    }

    updateActions() {
        const game = this.game;
        const playing = Boolean(game) && !game.won;
        this.els.undo.disabled = !playing || !game.commands.length || this.locked;
        this.els.hint.disabled = !playing || this.locked;
        const left = game ? shufflesLeft(game) : 0;
        this.els.shuffle.disabled = !playing || this.locked || left <= 0;
        this.els.shuffleLabel.textContent = game ? `並べ替え ${left}` : '並べ替え';
        // オンラインでは、元に戻す・ヒントを出さない
        this.els.undo.hidden = this.isOnline;
        this.els.hint.hidden = this.isOnline;
    }

    // ---- 操作 ----

    play(command, { quiet = false } = {}) {
        const game = this.game;
        if (!game || game.won) return false;
        if (this.isOnline && !this.race?.canPlay()) return false;
        const result = applyCommand(game, command);
        if (!result.ok) return false;
        this.clearHint();
        this.setSelected(null);
        this.startTimer();
        const removed = result.events.find(event => event.type === 'remove');
        const won = result.events.some(event => event.type === 'win');
        if (removed) {
            if (!quiet) this.showPath(removed.path);
            if (!quiet && !won) music.play('gain');
        } else if (!quiet) {
            music.play('shuffle');
        }
        this.render(false);
        if (this.isOnline) {
            // 結果は対戦の終わりに順位の窓で出す。上がるか行き詰まったら、race が確定を送る
            const stuck = this.isDead(game);
            if (won || stuck) {
                this.stopTimer();
                this.session.done = true;
                if (won) music.play('win');
                this.toast(won ? '全部消えました！ ほかの人を待っています' : 'つなげるペアも、並べ替えの回数もありません。ほかの人を待っています', 4200);
            } else if (removed) {
                this.checkStuck();
            }
            this.race?.changed();
            this.updateActions();
        } else if (won) this.finish();
        else {
            this.persist();
            if (!quiet && removed) this.checkStuck();
        }
        return true;
    }

    // つなげられるペアがなくなっていたら、並べ替える（回数が残っていれば自動で）
    checkStuck() {
        const game = this.game;
        if (!game || game.won || legalPairs(game).length) return;
        if (shufflesLeft(game) > 0) {
            const token = ++this.autoToken;
            const left = shufflesLeft(game) - 1;
            this.toast(`つなげるペアがないので、並べ替えます（残り${left}回）`, 2400);
            setTimeout(() => {
                if (token === this.autoToken && this.game === game && !game.won) this.play({ type: 'shuffle' });
            }, AUTO_SHUFFLE_MS);
        } else if (!this.isOnline) {
            music.play('error');
            this.toast('つなげるペアも、並べ替えの回数もありません。元に戻してください', 4800);
        }
    }

    shuffleBoard() {
        const game = this.game;
        if (!game || game.won || this.locked || shufflesLeft(game) <= 0) return;
        if (this.isOnline && !this.race?.canPlay()) return;
        this.autoToken++;
        this.play({ type: 'shuffle' });
        this.toast(`並べ替えました（残り${shufflesLeft(game)}回）`, 2000);
    }

    undoMove() {
        if (!this.game || this.game.won || this.locked || this.isOnline) return;
        let undone = this.game.commands.at(-1);
        let before = undo(this.game);
        if (!before) return;
        // 並べ替えを戻した先に組がなければ、その前の手まで戻す（そのままでは進めないため）
        while (undone.type === 'shuffle' && before.commands.length && !legalPairs(before).length) {
            undone = before.commands.at(-1);
            before = undo(before);
        }
        this.autoToken++;
        this.game = before;
        this.session.moved = true; // 全部戻してからやめても、手を動かした回に数える
        this.clearHint();
        this.setSelected(null);
        this.els.pathLayer.replaceChildren();
        music.play('cancel');
        this.render();
        this.persist();
    }

    restart() {
        const s = this.session;
        if (!s || this.locked || s.online) return;
        this.cancelResult?.();
        this.closeDialogs();
        this.stopTimer();
        if (s.done) {
            // 上がったあとのやり直しは、記録に入れない新しい回として始める
            this.begin({ ...s, started: Date.now(), elapsed: 0, hints: 0, recorded: true, moved: false }, [], true);
            return;
        }
        // 結果が付く前のやり直しは、同じ1回の続き（手を動かしていれば、やめたときに負けに数える）
        if (this.game.commands.length) s.moved = true;
        this.begin({ ...s }, [], true); // 時間もそのまま引き継ぐ
    }

    setSelected(cell) {
        if (this.selected !== null) this.tileEls[this.selected]?.classList.remove('selected');
        this.selected = cell;
        if (cell !== null) this.tileEls[cell].classList.add('selected');
    }

    shake(cells) {
        music.play('error');
        const els = cells.map(cell => this.tileEls[cell]);
        els.forEach(el => el.classList.add('shake'));
        setTimeout(() => els.forEach(el => el.classList.remove('shake')), 300);
    }

    onTileClick(cell) {
        const game = this.game;
        if (!game || game.won || this.locked || !(game.tiles[cell] >= 0)) return;
        if (this.isOnline && !this.race?.canPlay()) return;
        this.clearHint();
        const first = this.selected;
        if (first === null) {
            this.setSelected(cell);
            music.play('select');
            return;
        }
        if (first === cell) {
            this.setSelected(null);
            music.play('cancel');
            return;
        }
        if (game.tiles[first] !== game.tiles[cell]) {
            // ちがう絵柄なら、選びなおす
            this.setSelected(cell);
            music.play('select');
            return;
        }
        if (findPath(game, first, cell)) {
            this.play({ type: 'remove', a: first, b: cell });
            return;
        }
        this.shake([first, cell]);
        this.setSelected(null);
        this.toast('つなげません（まっすぐか、2回までの折れ線で）');
    }

    // ---- ヒント ----

    clearHint() {
        this.hinted.forEach(el => el.classList.remove('recommended'));
        this.hinted = [];
    }

    async showHint() {
        const game = this.game;
        if (!game || game.won || this.locked || this.isOnline) return;
        this.clearHint();
        this.setLocked(true);
        await wait(20);
        const hint = suggest(game, { deadline: Date.now() + HINT_LIMIT_MS });
        this.setLocked(false);
        if (this.game !== game) return;
        this.session.hints++;
        this.persist();
        music.play('select');
        const left = shufflesLeft(game);
        const back = hint.undo ? `${hint.undo}手 戻すと、消し切れる局面に戻ります` : '元に戻してください';
        if (hint.kind === 'dead') {
            return this.toast(`つなげるペアがありません。${left > 0 ? '「並べ替え」を使いましょう' : back}`, 4200);
        }
        if (hint.kind === 'lost') {
            return this.toast(`ここからは、並べ替えなしでは消し切れません。${left > 0 ? '並べ替えるか、' : ''}${back}`, 4600);
        }
        this.setSelected(null);
        [hint.command.a, hint.command.b].forEach(cell => {
            this.tileEls[cell].classList.add('recommended');
            this.hinted.push(this.tileEls[cell]);
        });
        this.toast(`${commandText(game, hint.command).replace('を消した', 'をつなげます')}${hint.kind === 'guess' ? '（消し切れるかは分かりません）' : ''}`);
    }

    // ---- 上がり ----

    finish() {
        const s = this.session;
        this.stopTimer();
        s.done = true;
        const ms = Math.round(s.elapsed);
        const shuffles = this.game.shuffles;
        let best = {};
        if (!s.recorded) this.freshStats();
        // 結果が付いたあとのやり直しは、記録に入れない
        if (s.recorded) {
            if (s.mode !== 'daily') saveResume('save', null);
        } else if (s.mode === 'daily') {
            recordDaily(this.stats, s.dailyKey, { ms, shuffles });
            save('daily', { key: s.dailyKey, seed: s.seed, done: { ms, shuffles, hints: s.hints } });
            recordResult({ game: GAME, id: dailyResultId(s.dailyKey), outcome: 'win' });
        } else {
            best = recordGame(this.stats, { size: s.size, won: true, ms, shuffles, hints: s.hints });
            saveResume('save', null);
            recordResult({ game: GAME, id: `${GAME}-${s.seed}-${s.size}-${s.started ?? 0}`, outcome: 'win' });
        }
        if (!s.recorded) this.keepStats();
        music.play('win');
        this.updateActions();
        this.cancelResult = Motion.afterIdle(() => this.showResult({ daily: s.mode === 'daily' ? s.dailyKey : null, seed: s.seed, size: s.size, ms, shuffles, hints: s.hints, best }), 600);
    }

    showResult({ daily, seed, size, ms, shuffles, hints, best }) {
        const { resultTitle, resultSub, resultList, resultBest, again, result } = this.els;
        resultTitle.textContent = '全部消えました！';
        const streak = daily ? dailyStreak(this.stats, daily) : 0;
        resultSub.textContent = daily ? `今日の問題 ${dateLabel(daily)}${streak > 1 ? `・${streak}日連続` : ''}` : `盤 ${SIZES[size].label}・#${seed}`;
        const rows = [['時間', formatTime(ms)], ['並べ替え', `${shuffles}回`], ['ヒント', hints ? `${hints}回` : 'なし']];
        resultList.innerHTML = rows.map(([name, value]) => `<dt>${name}</dt><dd>${value}</dd>`).join('');
        const updated = [best.bestMs && '最短の時間', best.bestShuffles && '最少の並べ替え'].filter(Boolean);
        resultBest.hidden = !updated.length;
        resultBest.textContent = updated.length ? `${updated.join('・')}を更新しました` : '';
        this.resultDaily = Boolean(daily);
        again.textContent = !daily ? 'もう一度' : this.hasUnfinished() ? '続きから' : '新しいゲーム';
        if (!result.open) result.showModal();
    }

    // ---- メニュー・知らせ ----

    // 結果の窓の主ボタン。今日の問題のあとで途中の対局があれば、捨てずに続きへ戻る
    playAgain() {
        if (!this.resultDaily) return startSame(this);
        if (!this.hasUnfinished()) return this.startFree();
        this.closeDialogs();
        this.cancelResult?.();
        this.stopTimer();
        this.hideTiles();
        this.resumeFree();
    }

    openMenu() {
        this.disarm();
        const s = this.session;
        const lines = [];
        if (this.game && s) {
            const sim = createGame({ seed: s.seed, size: s.size, maxShuffles: s.maxShuffles });
            for (const command of this.game.commands) {
                lines.push(commandText(sim, command));
                applyCommand(sim, command);
            }
        }
        this.els.log.innerHTML = lines.map(line => `<li>${line}</li>`).join('');
        this.els.restart.disabled = !this.game;
        // オンラインでは、やり直す・新しいゲームを出さない
        this.els.restart.hidden = this.isOnline;
        this.els.newGame.hidden = this.isOnline;
        this.openDialog(this.els.menuDialog);
        this.els.log.scrollTop = this.els.log.scrollHeight;
    }

    closeDialogs() {
        document.querySelectorAll('dialog[open]').forEach(dialog => dialog.close());
    }

    toast(text, ms = 2800) {
        const { toast } = this.els;
        toast.textContent = text;
        toast.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => toast.classList.remove('show'), ms);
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
        choose(els.sizeSeg, value => { this.settings.size = normalizeSize(value); });
        choose(els.shuffleSeg, value => { this.settings.shuffles = normalizeShuffles(Number(value)); });
        els.start.addEventListener('click', event => this.confirmTwice(els.start, event, this.hasUnfinished(), 'やめて新しく？', () => this.startFree()));
        els.resume.addEventListener('click', () => this.resumeFree());
        els.daily.addEventListener('click', () => this.startDaily());
        $('home').addEventListener('click', () => (this.isOnline && this.onlineLeave ? this.onlineLeave() : this.showTitle()));
        $('open-help-title').addEventListener('click', () => els.help.showModal());
        $('open-help-game').addEventListener('click', () => this.openDialog(els.help));
        [els.help, els.menuDialog].forEach(dialog => dialog.addEventListener('close', () => {
            this.disarm();
            this.resumeTimer();
        }));
        document.querySelectorAll('dialog .close').forEach(button => button.addEventListener('click', () => button.closest('dialog').close()));
        // 外側（背景）を押したら閉じる
        document.querySelectorAll('dialog').forEach(dialog => dialog.addEventListener('click', event => {
            if (event.target === dialog && dialog !== els.result) dialog.close();
        }));

        els.board.addEventListener('click', event => {
            const tile = event.target.closest('.tile');
            if (tile) this.onTileClick(Number(tile.dataset.cell));
        });

        els.undo.addEventListener('click', () => this.undoMove());
        els.hint.addEventListener('click', () => this.showHint());
        els.shuffle.addEventListener('click', () => this.shuffleBoard());
        els.menu.addEventListener('click', () => this.openMenu());
        els.restart.addEventListener('click', event => {
            const losing = Boolean(this.session && !this.session.done && this.game?.commands.length);
            this.confirmTwice(els.restart, event, losing, '最初からやり直す？', () => this.restart());
        });
        els.newGame.addEventListener('click', event => this.confirmTwice(els.newGame, event, this.hasUnfinished(), 'やめて新しく？', () => {
            if (this.session?.mode === 'daily') this.persist();
            this.startFree();
        }));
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
            } else {
                this.resumeTimer();
            }
        });
        window.addEventListener('pagehide', () => this.persist());
    }
}
