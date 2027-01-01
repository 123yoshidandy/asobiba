/**
 * モンテカルロの画面
 *
 * 札は52枚の要素を作り置きし、局面から決まる位置へ transform で動かす（動きは CSS の transition）
 * 取った札は、その場で薄くして見えなくする。操作はすべて play() から game.js の applyCommand に通す
 * 途中経過は、操作のたびに端末へ保存する
 * オンライン（同じ配牌で競う）：配られたシードの配牌を beginOnline で出す。記録・保存・ヒント・元に戻す・やり直しは使わない。操作のたびに race.changed()
 */

import {
    createGame, applyCommand, replay, undo, cardAt, isStuck, removeError, remaining,
    cardOf, DECK, COLS, ROWS, slotRow, slotCol, pairedSlots, partnerSlots
} from './game.js';
import { solvableCandidates } from './solver.js';
import { suggest, commandText } from './hint.js';
import { jstDateKey, dateLabel, dailyBaseSeed, dailyResultId, dailyStatus } from './daily.js';
import { normalizeStats, recordGame, recordDaily, dailyStreak, formatTime } from './stats.js';
import { load, save, saveResume } from './storage.js';
import { symbolsSvg, createCardElement, cardHtml, cardName } from './art.js';
import { renderHelpPictures } from './help-pictures.js';
import { music } from './music.js';
import { createSeed } from './random.js';
import * as Motion from './motion/motion.js';
import { recordResult } from './netplay/user-stats.js';

const GAME = 'monte-carlo';

const CONFIRM_GUARD_MS = 450; // 二度押しの確かめで、続けざまの2回目を受け付けない間
const CONFIRM_MS = 4000; // 確かめの表示を戻すまで

const $ = (id) => document.getElementById(id);
const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));

// 保存から読んだ操作の列を、局面に再現する（正しくなければ null）
function tryReplay(seed, commands) {
    try {
        if (!Number.isInteger(seed) || !Array.isArray(commands)) return null;
        return replay({ seed, commands });
    } catch {
        return null;
    }
}

// 自由に遊んだ対局の「もう一度」は、始めたときの設定で始める（タイトルの選びは変えない）
function startSame(ui) {
    const used = load('start');
    if (!used) return ui.startFree();
    const chosen = ui.settings;
    ui.settings = { ...chosen, solvable: used.solvable !== false };
    try {
        return ui.startFree();
    } finally {
        ui.settings = chosen;
    }
}

export default class UI {
    constructor() {
        this.els = {
            title: $('screen-title'), game: $('screen-game'), board: $('board'), busy: $('busy'), busyText: $('busy-text'),
            solvable: $('solvable'), marks: $('marks'), marksMenu: $('marks-menu'), srNote: $('sr-note'), start: $('start'), resume: $('resume'), daily: $('daily'), dailyNote: $('daily-note'), record: $('record'),
            modeLabel: $('mode-label'), left: $('left'), time: $('time'),
            undo: $('undo'), hint: $('hint'), menu: $('menu'),
            menuDialog: $('menu-dialog'), log: $('log'), restart: $('restart'), newGame: $('new-game'),
            result: $('result'), resultTitle: $('result-title'), resultSub: $('result-sub'), resultList: $('result-list'), resultBest: $('result-best'), again: $('again'),
            help: $('help'), toast: $('toast'),
            stuckBar: $('stuck-bar'), stuckText: $('stuck-text'), stuckUndo: $('stuck-undo'), stuckNew: $('stuck-new')
        };
        this.settings = this.loadSettings();
        this.stats = normalizeStats(load('stats'));
        this.game = null;
        this.session = null; // { mode: 'free' | 'daily' | 'online', seed, elapsed, hints, done, ... }
        this.race = null; // オンラインの対戦の進め方（solo-race-kit の SoloRaceSession。online.js が渡す）
        this.onlineLeave = null; // オンラインの対戦中の「ホーム」（online.js が決める。確認してから部屋を出る）
        this.metrics = null;
        this.where = null; // 札ごとの位置と場所（render が作る）
        this.faceDown = new Array(DECK).fill(true); // 札ごとの、伏せているか（めくる動きの途中でも、最後の向きに合わせる）
        this.selected = null; // 選んでいる札の場所（場の番号）
        this.locked = false; // 配置を選ぶ間は、操作を受けない
        this.dealToken = 0;
        this.timerSince = null;
        this.hinted = [];
        this.armed = null; // 2回押しの確かめを待っているボタン

        $('symbols').innerHTML = symbolsSvg();
        $('title-art').innerHTML = [cardOf(0, 6), cardOf(1, 6), cardOf(3, 12), cardOf(2, 5)].map((card, i) => cardHtml(card, { cls: `fan-${i}` })).join('');
        renderHelpPictures(document);
        this.buildBoard();
        this.bind();
        setInterval(() => this.updateInfo(), 500);
    }

    loadSettings() {
        const raw = load('settings');
        // marks：消せる札に印を付ける（指定がなければ入）
        return { solvable: raw?.solvable !== false, marks: raw?.marks !== false };
    }

    // ---- 場の部品 ----

    buildBoard() {
        const { board } = this.els;
        this.stockSlot = document.createElement('div');
        this.stockSlot.className = 'slot';
        this.stockSlot.dataset.place = 's';
        board.append(this.stockSlot);
        this.cardEls = Array.from({ length: DECK }, (_, card) => {
            const el = createCardElement(card);
            el.hidden = true;
            board.append(el);
            return el;
        });
        this.note = document.createElement('div');
        this.note.className = 'stock-note';
        board.append(this.note);
        new ResizeObserver(() => {
            if (this.els.game.hidden) return;
            this.measure();
            this.render(true);
        }).observe(board);
    }

    // 場の大きさから、札の大きさと置き場所を決める
    // 山札を場の下に置く並びと、場の右に置く並びを比べて、札が大きくなるほうにする
    measure() {
        const { board } = this.els;
        const W = board.clientWidth;
        const H = board.clientHeight;
        if (!W || !H) return;
        const gap = W < 430 ? 4 : 6;
        const RATIO = 1.42;
        const fit = (cols, rows) => Math.min(Math.floor((W - gap * (cols - 1)) / cols), Math.floor((H - gap * (rows - 1)) / rows / RATIO));
        const below = fit(COLS, ROWS + 1);
        const side = fit(COLS + 1, ROWS);
        const layout = side > below ? 'side' : 'below';
        const cw = Math.max(20, layout === 'side' ? side : below);
        const ch = Math.round(cw * RATIO);
        const cols = layout === 'side' ? COLS + 1 : COLS;
        const rows = layout === 'side' ? ROWS : ROWS + 1;
        const usedW = cw * cols + gap * (cols - 1);
        const usedH = ch * rows + gap * (rows - 1);
        const left = Math.floor((W - usedW) / 2);
        const top = Math.floor(Math.max(0, H - usedH) / 3);
        this.metrics = { W, H, cw, ch, gap, left, top, layout };
        board.style.setProperty('--cw', `${cw}px`);
        board.style.setProperty('--ch', `${ch}px`);
        const stock = this.stockPos();
        this.stockSlot.style.transform = `translate(${stock.x}px, ${stock.y}px)`;
        // 山札の枚数の表示：山札の隣（下に置くとき）か、山札の下（右に置くとき）
        const note = layout === 'side'
            ? { x: stock.x, y: stock.y + ch + gap, w: cw, h: ch }
            : { x: stock.x + cw + gap, y: stock.y, w: Math.max(0, W - (stock.x + cw + gap) - 2), h: ch };
        this.note.classList.toggle('below', layout === 'below');
        this.note.style.transform = `translate(${note.x}px, ${note.y}px)`;
        this.note.style.width = `${note.w}px`;
        this.note.style.height = `${note.h}px`;
    }

    // 場の札の位置
    slotPos(index) {
        const { left, top, cw, ch, gap } = this.metrics;
        return { x: left + slotCol(index) * (cw + gap), y: top + slotRow(index) * (ch + gap) };
    }

    // 山札の位置
    stockPos() {
        const { left, top, cw, ch, gap, layout } = this.metrics;
        return layout === 'side' ? { x: left + COLS * (cw + gap), y: top } : { x: left, y: top + ROWS * (ch + gap) };
    }

    // 局面から、札ごとの位置を決める
    positions(game, before) {
        const out = new Array(DECK);
        const stock = this.stockPos();
        game.grid.forEach((card, index) => {
            if (card >= 0) out[card] = { ...this.slotPos(index), z: 100 + index, up: true, place: 'g', index };
        });
        game.stock.forEach((card, index) => {
            out[card] = { x: stock.x, y: stock.y, z: index, up: false, place: 's', index };
        });
        // 取った札：その場で薄くして見えなくする
        for (let card = 0; card < DECK; card++) {
            if (out[card]) continue;
            const base = before?.[card] ?? stock;
            out[card] = { x: base.x, y: base.y, z: 100, up: true, place: 'gone', gone: true };
        }
        return out;
    }

    render(instant = false) {
        const game = this.game;
        if (!game || !this.metrics) return;
        const before = this.where;
        const next = this.positions(game, before);
        this.cardEls.forEach((el, card) => {
            const p = next[card];
            el.hidden = false;
            if (instant) el.classList.add('no-anim');
            const moved = !before || !before[card] || before[card].x !== p.x || before[card].y !== p.y;
            el.style.transform = `translate(${p.x}px, ${p.y}px)`;
            if (moved && !instant && Motion.enabled()) {
                // 動いている間は、ほかの札の上を通す
                el.style.zIndex = String(1000 + p.z);
                setTimeout(() => {
                    if (this.where?.[card] === p) el.style.zIndex = String(p.z);
                }, 230);
            } else {
                el.style.zIndex = String(p.z);
            }
            el.classList.toggle('gone', Boolean(p.gone));
            this.setFace(card, !p.up, instant);
        });
        if (instant) {
            void this.els.board.offsetWidth;
            this.cardEls.forEach(el => el.classList.remove('no-anim'));
        }
        this.where = next;
        this.stockSlot.classList.toggle('spent', !game.stock.length);
        this.note.innerHTML = `<span>山札</span><span><b>${game.stock.length}</b>枚</span>`;
        this.syncSelection();
        this.updateInfo();
        this.updateActions();
    }

    // 札の向きを変える（動きがあれば、半分回したところで表と裏を入れ替える）
    setFace(card, down, instant) {
        const el = this.cardEls[card];
        const was = this.faceDown[card];
        this.faceDown[card] = down;
        const apply = () => el.classList.toggle('down', this.faceDown[card]);
        if (was === down || instant || !Motion.enabled()) apply();
        else Motion.flipCard(el.firstElementChild, { duration: 220, onHalf: apply });
    }

    // ---- 画面の切り替え ----

    showTitle() {
        this.dealToken++;
        this.setBusy(null);
        this.locked = false;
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
        this.measure();
    }

    freeSave() {
        const raw = load('save');
        if (!raw || !Number.isInteger(raw.seed) || !Array.isArray(raw.commands)) return null;
        return raw;
    }

    refreshTitle() {
        this.disarm();
        const { solvable } = this.settings;
        this.els.solvable.setAttribute('aria-checked', String(solvable));
        this.els.marks.setAttribute('aria-checked', String(this.settings.marks));
        this.els.resume.hidden = !this.freeSave();
        this.els.start.className = this.els.resume.hidden ? 'btn primary' : 'btn secondary'; // 途中の対局があるときは「続きから」が主
        const key = jstDateKey();
        const { status, entry } = dailyStatus(load('daily'), key);
        const note = { new: '', playing: '・途中', done: entry?.done ? `・済 ${formatTime(entry.done.ms)}` : '' }[status];
        this.els.dailyNote.textContent = `${dateLabel(key)}${note}`;
        const row = this.stats.free;
        const parts = [];
        if (row.played) parts.push(`${row.won}勝（${row.played}回）`);
        if (row.bestMs) parts.push(`最短 ${formatTime(row.bestMs)}`);
        if (row.bestLeft !== null && row.played) parts.push(`残り最少 ${row.bestLeft}枚`);
        const streak = dailyStreak(this.stats, key);
        if (streak > 1) parts.push(`今日の問題 ${streak}日連続`);
        this.els.record.textContent = parts.join('・');
    }

    setBusy(text) {
        this.els.busy.hidden = !text;
        if (text) this.els.busyText.textContent = text;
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

    // 解ける配置を探す（1つ調べるたびに描画へ戻る）。途中でやめたら null
    async pickSeed(base, mustSolve) {
        if (!mustSolve) return base;
        const token = ++this.dealToken;
        this.locked = true;
        this.setBusy('配置を選んでいます…');
        await wait(30);
        let seed = null;
        let first = null;
        for (const candidate of solvableCandidates(base)) {
            first ??= candidate.seed;
            if (candidate.solved) seed = candidate.seed;
            else await wait(0);
            if (token !== this.dealToken) return null;
        }
        this.setBusy(null);
        this.locked = false;
        return seed ?? first;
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
        const game = tryReplay(raw.seed, raw.commands);
        if (!game) return;
        this.freshStats();
        recordGame(this.stats, { won: false, left: Math.min(remaining(game), raw.left ?? Infinity), hints: Number(raw.hints) || 0 });
        this.keepStats();
        recordResult({ game: GAME, id: `${GAME}-${raw.seed}`, outcome: 'loss' });
    }

    hideCards() {
        this.game = null;
        this.session = null;
        this.where = null;
        this.selected = null;
        this.cardEls.forEach(el => { el.hidden = true; });
        this.updateInfo();
        this.updateActions();
    }

    async startFree() {
        save('start', this.settings);
        this.cancelResult?.(); // 上がった直後に始めても、前の結果の窓を出さない
        this.closeDialogs();
        this.persist();
        this.stopTimer();
        const { solvable } = this.settings;
        this.hideCards();
        this.showGame();
        const seed = await this.pickSeed(createSeed(), solvable);
        if (seed === null) return;
        // 途中の対局は、次の配置が決まって始まる直前に消す（選んでいる間にやめれば残る）
        this.abandonFreeSave();
        this.begin({ mode: 'free', seed, solvable, elapsed: 0, hints: 0 }, [], true);
    }

    // 続きから：保存が読めなければ、保存を消してタイトルに戻る
    resumeFree() {
        const raw = this.freeSave();
        const game = raw ? tryReplay(raw.seed, raw.commands) : null;
        if (!raw || !game) {
            saveResume('save', null);
            return this.refreshTitle();
        }
        this.showGame();
        this.begin({ mode: 'free', seed: raw.seed, solvable: raw.solvable !== false, elapsed: Number(raw.elapsed) || 0, hints: Number(raw.hints) || 0, recorded: raw.recorded === true, moved: raw.moved === true, left: raw.left }, raw.commands, false, game);
    }

    async startDaily() {
        const key = jstDateKey();
        const { status, entry } = dailyStatus(load('daily'), key);
        if (status === 'done') {
            return this.showResult({ daily: key, ms: entry.done.ms, hints: entry.done.hints ?? 0, best: {} });
        }
        let resumed = null;
        if (status === 'playing') {
            resumed = tryReplay(entry.seed, entry.commands);
            if (!resumed) {
                // 保存が壊れていたら消して、タイトルに戻る
                save('daily', null);
                return this.refreshTitle();
            }
        }
        this.persist();
        this.stopTimer();
        this.hideCards();
        this.showGame();
        if (resumed) {
            return this.begin({ mode: 'daily', dailyKey: key, seed: entry.seed, solvable: true, elapsed: Number(entry.elapsed) || 0, hints: Number(entry.hints) || 0 }, entry.commands, false, resumed);
        }
        const seed = await this.pickSeed(dailyBaseSeed(key), true);
        if (seed === null) return;
        this.begin({ mode: 'daily', dailyKey: key, seed, solvable: true, elapsed: 0, hints: 0 }, [], true);
    }

    begin(session, commands, deal, replayed = null) {
        const game = replayed ?? tryReplay(session.seed, commands) ?? createGame({ seed: session.seed });
        this.session = { ...session, done: game.won };
        this.game = game;
        this.selected = null;
        this.clearHint();
        this.where = null;
        this.els.modeLabel.textContent = session.mode === 'daily' ? `今日の問題 ${dateLabel(session.dailyKey)}` : 'ふつうのゲーム';
        if (deal && Motion.enabled()) {
            // 山札の位置に重ねてから、配る
            const stock = this.stockPos();
            this.cardEls.forEach((el, card) => {
                el.hidden = false;
                el.classList.add('no-anim');
                el.classList.remove('gone');
                el.style.transform = `translate(${stock.x}px, ${stock.y}px)`;
                this.setFace(card, true, true);
            });
            void this.els.board.offsetWidth;
            this.cardEls.forEach(el => el.classList.remove('no-anim'));
            music.play('shuffle');
            requestAnimationFrame(() => this.render());
        } else {
            this.render(true);
        }
        this.persist();
        if (commands.length && !game.won) this.startTimer();
    }

    // オンライン：配られたシードの配牌を出す（成績・保存には数えない。記録は race が送る）。再読み込みで続くときは、手が進んだ局面で来る
    beginOnline(game, race) {
        this.closeDialogs();
        this.cancelResult?.();
        this.dealToken++;
        this.setBusy(null);
        this.locked = false;
        this.stopTimer();
        this.race = race;
        this.session = { mode: 'online', online: true, seed: game.seed, elapsed: 0, hints: 0, done: game.won || isStuck(game) };
        this.game = game;
        this.selected = null;
        this.clearHint();
        this.where = null;
        this.showGame();
        this.els.modeLabel.textContent = 'オンライン';
        if (!game.commands.length && Motion.enabled()) {
            // 山札の位置に重ねてから、配る
            const stock = this.stockPos();
            this.cardEls.forEach((el, card) => {
                el.hidden = false;
                el.classList.add('no-anim');
                el.classList.remove('gone');
                el.style.transform = `translate(${stock.x}px, ${stock.y}px)`;
                this.setFace(card, true, true);
            });
            void this.els.board.offsetWidth;
            this.cardEls.forEach(el => el.classList.remove('no-anim'));
            music.play('shuffle');
            requestAnimationFrame(() => this.render());
        } else {
            this.render(true);
        }
        if (game.commands.length && !this.session.done) this.startTimer();
        if (this.session.done && !game.won) race.finish(); // 行き詰まりのまま再読み込みしたときも、確定を送る
        this.updateActions();
    }

    // オンラインの部屋を出た
    endOnline() {
        this.race = null;
        this.stopTimer();
        this.hideCards();
        this.showTitle();
    }

    get isOnline() {
        return this.session?.online === true;
    }

    // ---- 時間と保存 ----

    elapsedNow() {
        if (!this.session) return 0;
        return this.session.elapsed + (this.timerSince === null ? 0 : performance.now() - this.timerSince);
    }

    startTimer() {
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
        const entry = { seed: s.seed, commands: this.game.commands, elapsed: Math.round(s.elapsed), hints: s.hints, ...(s.left !== undefined && { left: s.left }), ...(s.recorded && { recorded: true }), ...(s.moved && { moved: true }) };
        if (s.mode === 'daily') save('daily', { key: s.dailyKey, ...entry });
        else saveResume('save', { ...entry, solvable: s.solvable });
    }

    updateInfo() {
        this.els.left.textContent = String(this.game ? remaining(this.game) : DECK);
        this.els.time.textContent = formatTime(this.elapsedNow());
    }

    updateActions() {
        const game = this.game;
        const playing = Boolean(game) && !game.won;
        this.els.undo.disabled = !playing || !game.commands.length || this.locked;
        this.els.hint.disabled = !playing || this.locked;
        // オンラインでは、元に戻す・ヒントを出さない
        this.els.undo.hidden = this.isOnline;
        this.els.hint.hidden = this.isOnline;
        this.syncStuck();
    }

    // 手詰まりの間は、場の下に知らせと「元に戻す・新しいゲーム」を出し続ける
    syncStuck() {
        const { stuckBar, stuckText, stuckUndo, stuckNew, undo: undoButton } = this.els;
        const game = this.game;
        clearTimeout(this.stuckTimer);
        if (!game || game.won || this.isOnline || !isStuck(game)) {
            if (this.armed?.button === stuckNew) this.disarm();
            stuckBar.hidden = true;
            undoButton?.classList.remove('accent');
            return;
        }
        // 次に押すボタンを目立たせる（札は自動で詰まるので、手詰まりで押すのは「元に戻す」か「新しいゲーム」）
        undoButton?.classList.toggle('accent', Boolean(game.commands.length));
        stuckText.textContent = `取れる組がありません（残り ${remaining(game)} 枚）`;
        stuckUndo.disabled = !game.commands.length;
        // 場の高さが変わるので、最後の札が動き終わってから出す
        if (stuckBar.hidden) this.stuckTimer = setTimeout(() => { stuckBar.hidden = false; }, 320);
    }

    // ---- 操作 ----

    play(command, { quiet = false } = {}) {
        const game = this.game;
        if (!game || game.won) return false;
        if (this.isOnline && !this.race?.canPlay()) return false;
        const result = applyCommand(game, command);
        if (!result.ok) return false;
        this.clearHint();
        this.selected = null;
        this.startTimer();
        const won = result.events.some(event => event.type === 'win');
        if (!quiet && !won) music.play('gain');
        this.render();
        if (this.isOnline) {
            // 結果は対戦の終わりに順位の窓で出す。上がるか行き詰まったら、race が確定を送る
            if (won || isStuck(game)) {
                this.stopTimer();
                this.session.done = true;
                if (won) music.play('win');
                this.toast(won ? '上がりました！ ほかの人を待っています' : '取れる組がありません。ほかの人を待っています', 4200);
            }
            this.race?.changed();
            // 行き詰まりは measure.done にしない（adapter）ので、ここで確定を送る
            if (!won && isStuck(game)) this.race?.finish();
            this.updateActions();
        } else if (won) this.finish();
        else this.persist();
        return true;
    }

    undoMove() {
        if (!this.game || this.game.won || this.locked || this.isOnline) return;
        const before = undo(this.game);
        if (!before) return;
        this.game = before;
        this.session.moved = true; // 全部戻してからやめても、手を動かした回に数える
        this.selected = null;
        this.clearHint();
        music.play('cancel');
        this.render();
        this.persist();
    }

    restart() {
        const s = this.session;
        if (!s || this.locked || s.online) return;
        this.cancelResult?.();
        this.closeDialogs();
        if (s.done) {
            // 上がったあとのやり直しは、記録に入れない新しい回として始める
            this.begin({ ...s, elapsed: 0, hints: 0, recorded: true, moved: false }, [], true);
            return;
        }
        // 結果が付く前のやり直しは、同じ1回の続き（手を動かしていれば、やめたときに負けに数える）
        if (this.game.commands.length) {
            s.moved = true;
            s.left = Math.min(s.left ?? Infinity, remaining(this.game)); // 残した札の最少は持ち越す
        }
        this.begin(s, [], true);
    }

    shake(places) {
        music.play('error');
        const els = places.map(place => this.elOf(place)).filter(Boolean);
        els.forEach(el => el.classList.add('shake'));
        setTimeout(() => els.forEach(el => el.classList.remove('shake')), 300);
    }

    // 場の番号の札の要素
    elOf(index) {
        if (!this.game) return null;
        const card = this.game.grid[index];
        return card >= 0 ? this.cardEls[card] : null;
    }

    // 選んだ札・その相手・消せる札の印と、読み上げの名前を合わせる
    syncSelection() {
        this.cardEls.forEach((el, card) => {
            el.classList.remove('selected', 'pairable', 'partner');
            el.setAttribute('aria-label', cardName(card));
        });
        const game = this.game;
        if (!game) return;
        const paired = this.settings.marks && !game.won ? pairedSlots(game) : new Set();
        const partners = this.selected !== null ? partnerSlots(game, this.selected) : new Set();
        game.grid.forEach((card, index) => {
            if (card < 0) return;
            const el = this.cardEls[card];
            const state = index === this.selected ? ['selected', '選んでいます']
                : partners.has(index) ? ['partner', '選んだ札と組になります']
                    : paired.has(index) ? ['pairable', '消せます'] : null;
            if (!state) return;
            el.classList.add(state[0]);
            el.setAttribute('aria-label', `${cardName(card)}、${state[1]}`);
        });
    }

    // 札を選んだことと、組になる札を読み上げに伝える
    announceSelection() {
        if (this.selected === null) return;
        const names = [...partnerSlots(this.game, this.selected)].map(index => cardName(this.game.grid[index]));
        this.els.srNote.textContent = `${cardName(this.game.grid[this.selected])}を選びました。${names.length ? `組になる札：${names.join('、')}` : '組になる札はありません'}`;
    }

    toggleMarks() {
        this.settings.marks = !this.settings.marks;
        save('settings', this.settings);
        music.play('select');
        this.els.marks.setAttribute('aria-checked', String(this.settings.marks));
        this.els.marksMenu.setAttribute('aria-checked', String(this.settings.marks));
        this.syncSelection();
    }

    // 札を押した：選ぶ。選んだ札と隣り合う同じ数字なら取る
    tapCard(index) {
        const game = this.game;
        if (cardAt(game, index) === null) return this.shake([index]);
        if (this.selected === index) {
            this.selected = null;
            music.play('cancel');
            return this.syncSelection();
        }
        if (this.selected !== null && !removeError(game, { a: this.selected, b: index })) {
            if (!this.play({ type: 'remove', a: this.selected, b: index })) this.shake([index]);
            return;
        }
        // 合わないときは、押した札を選び直す
        if (this.selected !== null) this.shake([this.selected, index]);
        else music.play('select');
        this.selected = index;
        this.clearHint();
        this.syncSelection();
        this.announceSelection();
    }

    onBoardClick(event) {
        if (this.locked || !this.game || this.game.won) return;
        const cardEl = event.target.closest('.card');
        const slotEl = event.target.closest('.slot');
        if (!cardEl && slotEl) return this.toast('山札は、取った分だけ自動で補充されます');
        if (!cardEl) return;
        const p = this.where?.[Number(cardEl.dataset.card)];
        if (!p || p.gone) return;
        if (p.place === 's') return this.toast('山札は、取った分だけ自動で補充されます');
        this.tapCard(p.index);
    }

    // ---- ヒント ----

    clearHint() {
        this.hinted.forEach(el => el.classList.remove('recommended'));
        this.hinted = [];
    }

    mark(el) {
        if (!el) return;
        el.classList.add('recommended');
        this.hinted.push(el);
    }

    async showHint() {
        const game = this.game;
        if (!game || game.won || this.locked || this.isOnline) return;
        this.clearHint();
        this.locked = true;
        this.updateActions();
        await wait(20);
        const hint = suggest(game);
        this.locked = false;
        this.updateActions();
        if (this.game !== game) return;
        this.session.hints++;
        this.persist();
        music.play('select');
        if (hint.kind === 'dead') {
            const back = hint.undo ? `${hint.undo}手 戻すと、上がれる局面に戻ります` : '元に戻すか、新しいゲームを始めてください';
            return this.toast(`ここからは上がれません。${back}`, 4200);
        }
        if (!hint.command) return this.toast('取れる組がありません。元に戻すか、新しいゲームを始めてください', 4200);
        this.mark(this.elOf(hint.command.a));
        this.mark(this.elOf(hint.command.b));
        this.toast(`${commandText(game, hint.command)}${hint.kind === 'guess' ? '（上がれるかは分かりません）' : ''}`);
    }

    // ---- 上がり ----

    finish() {
        const s = this.session;
        this.stopTimer();
        s.done = true;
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
            best = recordGame(this.stats, { won: true, ms, hints: s.hints });
            saveResume('save', null);
            recordResult({ game: GAME, id: `${GAME}-${s.seed}`, outcome: 'win' });
        }
        if (!s.recorded) this.keepStats();
        music.play('win');
        this.updateActions();
        this.cancelResult = Motion.afterIdle(() => this.showResult({ daily: s.mode === 'daily' ? s.dailyKey : null, ms, hints: s.hints, best }), 600);
    }

    showResult({ daily, ms, hints, best }) {
        const { resultTitle, resultSub, resultList, resultBest, again, result } = this.els;
        resultTitle.textContent = '全部取れた！';
        const streak = daily ? dailyStreak(this.stats, daily) : 0;
        resultSub.textContent = daily ? `今日の問題 ${dateLabel(daily)}${streak > 1 ? `・${streak}日連続` : ''}` : 'ふつうのゲーム';
        const rows = [['タイム', formatTime(ms)], ['ヒント', hints ? `${hints}回` : 'なし']];
        resultList.innerHTML = rows.map(([name, value]) => `<dt>${name}</dt><dd>${value}</dd>`).join('');
        resultBest.hidden = !best.bestMs;
        resultBest.textContent = best.bestMs ? '最短のタイムを更新しました' : '';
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
        this.hideCards();
        this.resumeFree();
    }

    // ---- メニュー・知らせ ----

    openMenu() {
        this.disarm();
        const s = this.session;
        const lines = [];
        if (this.game && s) {
            const sim = createGame({ seed: s.seed });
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
        this.els.marksMenu.setAttribute('aria-checked', String(this.settings.marks));
        this.els.menuDialog.showModal();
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
        els.solvable.addEventListener('click', () => {
            this.settings.solvable = !this.settings.solvable;
            save('settings', this.settings);
            music.play('select');
            this.refreshTitle();
        });
        [els.marks, els.marksMenu].forEach(button => button.addEventListener('click', () => this.toggleMarks()));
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

        els.board.addEventListener('click', event => this.onBoardClick(event));

        els.undo.addEventListener('click', () => this.undoMove());
        els.hint.addEventListener('click', () => this.showHint());
        els.menu.addEventListener('click', () => this.openMenu());
        els.restart.addEventListener('click', event => {
            const losing = Boolean(this.session && !this.session.done && this.game?.commands.length);
            this.confirmTwice(els.restart, event, losing, '最初からやり直す？', () => this.restart());
        });
        [els.newGame, els.stuckNew].forEach(button => button.addEventListener('click', event => this.confirmTwice(button, event, this.hasUnfinished(), 'やめて新しく？', () => this.startFree())));
        els.stuckUndo.addEventListener('click', () => this.undoMove());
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
            } else if (!els.game.hidden && this.game?.commands.length && !this.game.won) {
                this.startTimer();
            }
        });
        window.addEventListener('pagehide', () => this.persist());
    }
}
