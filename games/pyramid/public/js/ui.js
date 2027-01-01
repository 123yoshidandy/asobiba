/**
 * ピラミッドの画面
 *
 * 札は52枚の要素を作り置きし、局面から決まる位置へ transform で動かす（動きは CSS の transition）
 * 取った札は、その場で薄くして見えなくする。操作はすべて play() から game.js の applyCommand に通す
 * 途中経過は、操作のたびに端末へ保存する
 * オンライン（同じ配牌で競う）：配られたシードの配牌を beginOnline で出す。記録・保存・ヒント・元に戻す・やり直しは使わない。操作のたびに race.changed()
 */

import {
    createGame, applyCommand, replay, undo, cardAt, isExposed, isStuck, removeError, redealsLeft, normalizeRedeals, valueOf,
    cardOf, canDraw, SUITS, RANKS, ROWS, TARGET, slotRow, slotCol
} from './game.js';
import { solvableCandidates } from './solver.js';
import { suggest, commandText } from './hint.js';
import { jstDateKey, dateLabel, dailyBaseSeed, dailyResultId, dailyStatus, withDailyEntry } from './daily.js';
import { normalizeStats, recordGame, recordDaily, dailyStreak, formatTime } from './stats.js';
import { load, save, saveResume } from './storage.js';
import { symbolsSvg, createCardElement, cardHtml } from './art.js';
import { renderHelpPictures } from './help-pictures.js';
import { music } from './music.js';
import { createSeed } from './random.js';
import * as Motion from './motion/motion.js';
import { recordResult } from './netplay/user-stats.js';

const GAME = 'pyramid';
const RECYCLE_ICON = '<svg class="line-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12a8 8 0 0 1 13.7-5.6L20 8.7"/><path d="M20 4v4.7h-4.7"/><path d="M20 12a8 8 0 0 1-13.7 5.6L4 15.3"/><path d="M4 20v-4.7h4.7"/></svg>';

const CONFIRM_GUARD_MS = 450; // 二度押しの確かめで、続けざまの2回目を受け付けない間
const CONFIRM_MS = 4000; // 確かめの表示を戻すまで

const $ = (id) => document.getElementById(id);
const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));

// めくり直しの回数の表示（0 は制限なし）
export const redealText = (redeals) => (normalizeRedeals(redeals) === 0 ? 'めくり直し 無制限' : `めくり直し ${redeals}回`);

// 自由に遊んだ対局の「もう一度」は、始めたときの設定で始める（タイトルの選びは変えない）
function startSame(ui) {
    const used = load('start');
    if (!used) return ui.startFree();
    const chosen = ui.settings;
    ui.settings = { ...chosen, redeals: normalizeRedeals(used.redeals), solvable: used.solvable !== false };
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
            redeals: $('redeals'), solvable: $('solvable'), start: $('start'), resume: $('resume'), daily: $('daily'), dailyNote: $('daily-note'), record: $('record'),
            modeLabel: $('mode-label'), moves: $('moves'), time: $('time'),
            undo: $('undo'), hint: $('hint'), menu: $('menu'),
            menuDialog: $('menu-dialog'), log: $('log'), restart: $('restart'), newGame: $('new-game'),
            result: $('result'), resultTitle: $('result-title'), resultSub: $('result-sub'), resultList: $('result-list'), resultBest: $('result-best'), again: $('again'),
            help: $('help'), toast: $('toast'),
            stuckBar: $('stuck-bar'), stuckText: $('stuck-text'), stuckUndo: $('stuck-undo'), stuckNew: $('stuck-new')
        };
        this.settings = this.loadSettings();
        this.stats = normalizeStats(load('stats'));
        this.game = null;
        this.session = null; // { mode: 'free' | 'daily' | 'online', seed, redeals, elapsed, hints, done, ... }
        this.race = null; // オンラインの対戦の進め方（solo-race-kit の SoloRaceSession。online.js が渡す）
        this.onlineLeave = null; // オンラインの対戦中の「ホーム」（online.js が決める。確認してから部屋を出る）
        this.metrics = null;
        this.where = null; // 札ごとの位置と場所（render が作る）
        this.slotOf = new Array(SUITS * RANKS).fill(-1); // 札ごとの、配ったときのピラミッドの番号（なければ -1）
        this.faceDown = new Array(SUITS * RANKS).fill(true); // 札ごとの、伏せているか（めくる動きの途中でも、最後の向きに合わせる）
        this.selected = null; // 選んでいる札の場所（'p12'・'w'）
        this.locked = false; // 配置を選ぶ間は、操作を受けない
        this.dealToken = 0;
        this.timerSince = null;
        this.hinted = [];
        this.armed = null; // 2回押しの確かめを待っているボタン

        $('symbols').innerHTML = symbolsSvg();
        $('title-art').innerHTML = [cardOf(0, 0), cardOf(1, 11), cardOf(3, 12), cardOf(2, 5)].map((card, i) => cardHtml(card, { cls: `fan-${i}` })).join('');
        renderHelpPictures(document);
        this.buildBoard();
        this.bind();
        setInterval(() => this.updateInfo(), 500);
    }

    loadSettings() {
        const raw = load('settings');
        return { redeals: normalizeRedeals(raw?.redeals), solvable: raw?.solvable !== false };
    }

    // ---- 場の部品 ----

    buildBoard() {
        const { board } = this.els;
        this.slots = {};
        for (const place of ['s', 'w']) {
            const slot = document.createElement('div');
            slot.className = 'slot';
            slot.dataset.place = place;
            board.append(slot);
            this.slots[place] = slot;
        }
        this.slots.w.hidden = false;
        this.cardEls = Array.from({ length: SUITS * RANKS }, (_, card) => {
            const el = createCardElement(card);
            el.hidden = true;
            board.append(el);
            return el;
        });
        this.note = document.createElement('div');
        this.note.className = 'redeal-note';
        board.append(this.note);
        new ResizeObserver(() => {
            if (this.els.game.hidden) return;
            this.measure();
            this.render(true);
        }).observe(board);
    }

    // 場の大きさから、札の大きさと置き場所を決める
    measure() {
        const { board } = this.els;
        const W = board.clientWidth;
        const H = board.clientHeight;
        if (!W || !H) return;
        const gap = W < 430 ? 4 : 6;
        const lowRoom = Math.max(8, Math.round(H * 0.025));
        let cw = Math.floor((W - gap * (ROWS - 1)) / ROWS);
        let ch = Math.round(cw * 1.42);
        // 高さが足りない画面では、札を小さくする（ピラミッドの段は、札の高さの 0.45 倍ずつ重ねるまで詰める）
        const maxCh = Math.floor((H - lowRoom) / (2 + (ROWS - 1) * 0.45));
        if (ch > maxCh) {
            ch = maxCh;
            cw = Math.round(ch / 1.42);
        }
        const pitch = cw + gap;
        const left = Math.floor((W - (cw * ROWS + gap * (ROWS - 1))) / 2);
        const step = Math.min(ch * 0.75, (H - lowRoom - 2 * ch) / (ROWS - 1));
        this.metrics = { W, H, cw, ch, gap, pitch, left, step, lowY: Math.round(ch + (ROWS - 1) * step + lowRoom) };
        board.style.setProperty('--cw', `${cw}px`);
        board.style.setProperty('--ch', `${ch}px`);
        const put = (el, x, y) => { el.style.transform = `translate(${x}px, ${y}px)`; };
        put(this.slots.s, this.stockX(), this.metrics.lowY);
        put(this.slots.w, this.wasteX(), this.metrics.lowY);
        const noteLeft = this.wasteX() + pitch;
        this.note.style.transform = `translate(${noteLeft}px, ${this.metrics.lowY}px)`;
        this.note.style.width = `${Math.max(0, W - noteLeft - 2)}px`;
        this.note.style.height = `${ch}px`;
    }

    stockX() { return this.metrics.left + 1 * this.metrics.pitch; }
    wasteX() { return this.metrics.left + 2 * this.metrics.pitch; }

    // ピラミッドの札の位置
    slotPos(index) {
        const { left, pitch, step } = this.metrics;
        const row = slotRow(index);
        return { x: Math.round(left + (ROWS - 1 - row) * pitch / 2 + slotCol(index) * pitch), y: Math.round(row * step) };
    }

    // 局面から、札ごとの位置を決める
    positions(game, before) {
        const { lowY } = this.metrics;
        const out = new Array(SUITS * RANKS);
        game.pyramid.forEach((card, index) => {
            if (card >= 0) out[card] = { ...this.slotPos(index), z: slotRow(index), up: true, place: `p${index}`, index, blocked: !isExposed(game, index) };
        });
        game.stock.forEach((card, index) => {
            out[card] = { x: this.stockX(), y: lowY, z: index, up: false, place: 's', index };
        });
        game.waste.forEach((card, index) => {
            out[card] = { x: this.wasteX(), y: lowY, z: index, up: true, place: 'w', index };
        });
        // 取った札：その場で薄くして見えなくする
        for (let card = 0; card < SUITS * RANKS; card++) {
            if (out[card]) continue;
            const slot = this.slotOf[card];
            const base = slot >= 0 ? this.slotPos(slot) : (before?.[card] ?? { x: this.wasteX(), y: lowY });
            out[card] = { x: base.x, y: base.y, z: slot >= 0 ? slotRow(slot) : 0, up: true, place: 'gone', gone: true };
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
            el.classList.toggle('blocked', Boolean(p.blocked));
            this.setFace(card, !p.up, instant);
        });
        if (instant) {
            void this.els.board.offsetWidth;
            this.cardEls.forEach(el => el.classList.remove('no-anim'));
        }
        this.where = next;
        this.slots.s.innerHTML = !game.stock.length && game.waste.length ? RECYCLE_ICON : '';
        this.slots.s.classList.toggle('spent', !game.stock.length && (!game.waste.length || redealsLeft(game) <= 0));
        const left = redealsLeft(game);
        this.note.innerHTML = `<span>めくり直し</span><span>${left === Infinity ? '<b>無制限</b>' : `残り<b>${left}</b>回`}</span>`;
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
        const { redeals, solvable } = this.settings;
        this.els.redeals.querySelectorAll('button').forEach(button => button.setAttribute('aria-checked', String(Number(button.dataset.redeals) === redeals)));
        this.els.solvable.setAttribute('aria-checked', String(solvable));
        this.els.resume.hidden = !this.freeSave();
        this.els.start.className = this.els.resume.hidden ? 'btn primary' : 'btn secondary'; // 途中の対局があるときは「続きから」が主
        const key = jstDateKey();
        const { status, entry } = dailyStatus(load('daily'), key, redeals);
        const note = { new: '', playing: '・途中', done: entry?.done ? `・済 ${formatTime(entry.done.ms)}` : '' }[status];
        this.els.dailyNote.textContent = `${dateLabel(key)}${note}`;
        const row = this.stats.free[redeals];
        const parts = [redealText(redeals)];
        if (row.played) parts.push(`${row.won}勝（${row.played}回）`);
        if (row.bestMoves) parts.push(`最少 ${row.bestMoves}手`);
        if (row.bestMs) parts.push(`最短 ${formatTime(row.bestMs)}`);
        const streak = dailyStreak(this.stats, key);
        if (streak > 1) parts.push(`今日の問題 ${streak}日連続`);
        this.els.record.textContent = parts.length > 1 ? parts.join('・') : '';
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
    async pickSeed(base, redeals, mustSolve) {
        if (!mustSolve) return base;
        const token = ++this.dealToken;
        this.locked = true;
        this.setBusy('配置を選んでいます…');
        await wait(30);
        let seed = null;
        let first = null;
        for (const candidate of solvableCandidates(base, redeals)) {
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
        this.freshStats();
        recordGame(this.stats, raw.redeals, { won: false });
        this.keepStats();
        recordResult({ game: GAME, id: `${GAME}-${raw.seed}-${normalizeRedeals(raw.redeals)}`, outcome: 'loss' });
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
        const { redeals, solvable } = this.settings;
        this.hideCards();
        this.showGame();
        const seed = await this.pickSeed(createSeed(), redeals, solvable);
        if (seed === null) return;
        // 途中の対局は、次の配置が決まって始まる直前に消す（選んでいる間にやめれば残る）
        this.abandonFreeSave();
        this.begin({ mode: 'free', seed, redeals, solvable, elapsed: 0, hints: 0 }, [], true);
    }

    resumeFree() {
        const raw = this.freeSave();
        if (!raw) return this.refreshTitle();
        this.showGame();
        this.begin({ mode: 'free', seed: raw.seed, redeals: normalizeRedeals(raw.redeals), solvable: raw.solvable !== false, elapsed: Number(raw.elapsed) || 0, hints: Number(raw.hints) || 0, recorded: raw.recorded === true, moved: raw.moved === true }, raw.commands, false);
    }

    async startDaily() {
        const { redeals } = this.settings;
        const key = jstDateKey();
        const { status, entry } = dailyStatus(load('daily'), key, redeals);
        if (status === 'done') {
            return this.showResult({ daily: key, redeals, moves: entry.done.moves, ms: entry.done.ms, hints: entry.done.hints ?? 0, best: {} });
        }
        this.persist();
        this.stopTimer();
        this.hideCards();
        this.showGame();
        if (status === 'playing') {
            return this.begin({ mode: 'daily', dailyKey: key, seed: entry.seed, redeals, solvable: true, elapsed: Number(entry.elapsed) || 0, hints: Number(entry.hints) || 0 }, entry.commands, false);
        }
        const seed = await this.pickSeed(dailyBaseSeed(key, redeals), redeals, true);
        if (seed === null) return;
        this.begin({ mode: 'daily', dailyKey: key, seed, redeals, solvable: true, elapsed: 0, hints: 0 }, [], true);
    }

    begin(session, commands, deal) {
        let game;
        try {
            game = replay({ seed: session.seed, redeals: session.redeals, commands });
        } catch {
            // 保存が壊れていたら、同じ配置の最初から
            game = createGame({ seed: session.seed, redeals: session.redeals });
        }
        this.session = { ...session, done: game.won };
        this.game = game;
        this.selected = null;
        this.slotOf.fill(-1);
        createGame({ seed: session.seed, redeals: session.redeals }).pyramid.forEach((card, index) => { this.slotOf[card] = index; });
        this.clearHint();
        this.where = null;
        this.els.modeLabel.textContent = session.mode === 'daily' ? `今日の問題 ${dateLabel(session.dailyKey)}・${redealText(session.redeals)}` : redealText(session.redeals);
        if (deal && Motion.enabled()) {
            // 山札の位置に重ねてから、配る
            this.cardEls.forEach((el, card) => {
                el.hidden = false;
                el.classList.add('no-anim');
                el.classList.remove('gone');
                el.style.transform = `translate(${this.stockX()}px, ${this.metrics.lowY}px)`;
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
        this.session = { mode: 'online', online: true, seed: game.seed, redeals: game.redeals, elapsed: 0, hints: 0, done: game.won || isStuck(game) };
        this.game = game;
        this.selected = null;
        this.slotOf.fill(-1);
        createGame({ seed: game.seed, redeals: game.redeals }).pyramid.forEach((card, index) => { this.slotOf[card] = index; });
        this.clearHint();
        this.where = null;
        this.showGame();
        this.els.modeLabel.textContent = `オンライン・${redealText(game.redeals)}`;
        if (!game.commands.length && Motion.enabled()) {
            // 山札の位置に重ねてから、配る
            this.cardEls.forEach((el, card) => {
                el.hidden = false;
                el.classList.add('no-anim');
                el.classList.remove('gone');
                el.style.transform = `translate(${this.stockX()}px, ${this.metrics.lowY}px)`;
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
        const entry = { seed: s.seed, commands: this.game.commands, elapsed: Math.round(s.elapsed), hints: s.hints, ...(s.recorded && { recorded: true }), ...(s.moved && { moved: true }) };
        if (s.mode === 'daily') save('daily', withDailyEntry(load('daily'), s.dailyKey, s.redeals, entry));
        else saveResume('save', { ...entry, redeals: s.redeals, solvable: s.solvable });
    }

    updateInfo() {
        this.els.moves.textContent = String(this.game ? this.game.commands.length : 0);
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

    // 動かせる手がない間は、場の下に知らせと「元に戻す・新しいゲーム」を出し続ける
    syncStuck() {
        const { stuckBar, stuckText, stuckUndo, stuckNew } = this.els;
        const game = this.game;
        clearTimeout(this.stuckTimer);
        if (!game || game.won || this.isOnline || !isStuck(game)) {
            if (this.armed?.button === stuckNew) this.disarm();
            stuckBar.hidden = true;
            return;
        }
        stuckText.textContent = '動かせる手がありません';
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
        if (!quiet && !won) {
            const first = result.events[0];
            if (first.type === 'draw') music.play('draw');
            else if (first.type === 'recycle') music.play('shuffle');
            else music.play('gain');
        }
        this.render();
        if (this.isOnline) {
            // 結果は対戦の終わりに順位の窓で出す。上がるか行き詰まったら、race が確定を送る
            if (won || isStuck(game)) {
                this.stopTimer();
                this.session.done = true;
                if (won) music.play('win');
                this.toast(won ? '上がりました！ ほかの人を待っています' : '動かせる手がありません。ほかの人を待っています', 4200);
            }
            this.race?.changed();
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
        if (this.game.commands.length) s.moved = true;
        this.begin(s, [], true);
    }

    shake(places) {
        music.play('error');
        const els = places.map(place => this.elOf(place)).filter(Boolean);
        els.forEach(el => el.classList.add('shake'));
        setTimeout(() => els.forEach(el => el.classList.remove('shake')), 300);
    }

    // 場所にある札の要素（その場所の札を探す）
    elOf(place) {
        if (!this.game) return null;
        if (place === 'w') return this.game.waste.length ? this.cardEls[this.game.waste[this.game.waste.length - 1]] : null;
        const card = this.game.pyramid[Number(place.slice(1))];
        return card >= 0 ? this.cardEls[card] : null;
    }

    syncSelection() {
        this.cardEls.forEach(el => el.classList.remove('selected'));
        if (this.selected) this.elOf(this.selected)?.classList.add('selected');
    }

    // 札を押した：選ぶ。選んだ札と合わせて13になれば取る。K は押すだけで取る
    tapCard(place) {
        const game = this.game;
        const card = cardAt(game, place);
        if (card === null) return this.shake([place]);
        if (valueOf(card) === TARGET) {
            if (!this.play({ type: 'remove', a: place })) this.shake([place]);
            return;
        }
        if (this.selected === place) {
            this.selected = null;
            music.play('cancel');
            return this.syncSelection();
        }
        if (this.selected && !removeError(game, { a: this.selected, b: place })) {
            if (!this.play({ type: 'remove', a: this.selected, b: place })) this.shake([place]);
            return;
        }
        // 合わないときは、押した札を選び直す
        if (this.selected) this.shake([this.selected, place]);
        else music.play('select');
        this.selected = place;
        this.clearHint();
        this.syncSelection();
    }

    onBoardClick(event) {
        if (this.locked || !this.game || this.game.won) return;
        const cardEl = event.target.closest('.card');
        const slotEl = event.target.closest('.slot');
        if (!cardEl && slotEl?.dataset.place === 's') {
            if (!this.play({ type: 'draw' })) {
                music.play('error');
                if (!canDraw(this.game)) this.toast(this.game.waste.length ? 'めくり直しはもうできません' : 'めくる札がありません');
            }
            return;
        }
        if (!cardEl) return;
        const p = this.where?.[Number(cardEl.dataset.card)];
        if (!p || p.gone) return;
        if (p.place === 's') {
            if (!this.play({ type: 'draw' })) music.play('error');
            return;
        }
        if (p.place === 'w') {
            if (p.index !== this.game.waste.length - 1) return;
            return this.tapCard('w');
        }
        this.tapCard(p.place);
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
        if (!hint.command) return this.toast('動かせる手がありません。元に戻すか、新しいゲームを始めてください', 4200);
        this.markCommand(hint.command);
        this.toast(`${commandText(game, hint.command)}${hint.kind === 'guess' ? '（上がれるかは分かりません）' : ''}`);
    }

    markCommand(command) {
        const game = this.game;
        if (command.type === 'draw') {
            if (game.stock.length) this.mark(this.cardEls[game.stock[game.stock.length - 1]]);
            else this.mark(this.slots.s);
            return;
        }
        this.mark(this.elOf(command.a));
        if (command.b) this.mark(this.elOf(command.b));
    }

    // ---- 上がり ----

    finish() {
        const s = this.session;
        this.stopTimer();
        s.done = true;
        const moves = this.game.commands.length;
        const ms = Math.round(s.elapsed);
        let best = {};
        if (!s.recorded) this.freshStats();
        // 結果が付いたあとのやり直しは、記録に入れない
        if (s.recorded) {
            if (s.mode !== 'daily') saveResume('save', null);
        } else if (s.mode === 'daily') {
            recordDaily(this.stats, s.dailyKey, s.redeals, { moves, ms });
            save('daily', withDailyEntry(load('daily'), s.dailyKey, s.redeals, { seed: s.seed, done: { moves, ms, hints: s.hints } }));
            recordResult({ game: GAME, id: dailyResultId(s.dailyKey, s.redeals), outcome: 'win' });
        } else {
            best = recordGame(this.stats, s.redeals, { won: true, moves, ms, hints: s.hints });
            saveResume('save', null);
            recordResult({ game: GAME, id: `${GAME}-${s.seed}-${s.redeals}`, outcome: 'win' });
        }
        if (!s.recorded) this.keepStats();
        music.play('win');
        this.updateActions();
        this.cancelResult = Motion.afterIdle(() => this.showResult({ daily: s.mode === 'daily' ? s.dailyKey : null, redeals: s.redeals, moves, ms, hints: s.hints, best }), 600);
    }

    showResult({ daily, redeals, moves, ms, hints, best }) {
        const { resultTitle, resultSub, resultList, resultBest, again, result } = this.els;
        resultTitle.textContent = 'ピラミッド完成！';
        const streak = daily ? dailyStreak(this.stats, daily) : 0;
        resultSub.textContent = daily ? `今日の問題 ${dateLabel(daily)}・${redealText(redeals)}${streak > 1 ? `・${streak}日連続` : ''}` : redealText(redeals);
        const rows = [['手数', `${moves}手`], ['タイム', formatTime(ms)], ['ヒント', hints ? `${hints}回` : 'なし']];
        resultList.innerHTML = rows.map(([name, value]) => `<dt>${name}</dt><dd>${value}</dd>`).join('');
        const updated = [best.bestMoves && '最少の手数', best.bestMs && '最短のタイム'].filter(Boolean);
        resultBest.hidden = !updated.length;
        resultBest.textContent = updated.length ? `${updated.join('と')}を更新しました` : '';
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
            const sim = createGame({ seed: s.seed, redeals: s.redeals });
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
        els.redeals.addEventListener('click', event => {
            const button = event.target.closest('button[data-redeals]');
            if (!button) return;
            this.settings.redeals = normalizeRedeals(button.dataset.redeals);
            save('settings', this.settings);
            music.play('select');
            this.refreshTitle();
        });
        els.solvable.addEventListener('click', () => {
            this.settings.solvable = !this.settings.solvable;
            save('settings', this.settings);
            music.play('select');
            this.refreshTitle();
        });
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
