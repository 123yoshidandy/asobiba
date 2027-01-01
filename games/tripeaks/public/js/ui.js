/**
 * トライピークスの画面
 *
 * 札は52枚の要素を作り置きし、局面から決まる位置へ transform で動かす（動きは CSS の transition）
 * 場札を取った札は、台札の位置へ飛んで重なる。操作はすべて play() から game.js の applyCommand に通す
 * 途中経過は、操作のたびに端末へ保存する
 * オンライン（同じ配牌で競う）：配られたシードの配牌を beginOnline で出す。記録・保存・ヒント・元に戻す・やり直しは使わない。操作のたびに race.changed()
 */

import {
    createGame, applyCommand, replay, undo, isExposed, isStuck, takeError, slotPlace,
    cardOf, SUITS, RANKS, STOCK_BONUS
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

const GAME = 'tripeaks';
const BIG = 1.3;

const CONFIRM_GUARD_MS = 450; // 二度押しの確かめで、続けざまの2回目を受け付けない間
const CONFIRM_MS = 4000; // 確かめの表示を戻すまで

const $ = (id) => document.getElementById(id);
const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));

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
            solvable: $('solvable'), start: $('start'), resume: $('resume'), daily: $('daily'), dailyNote: $('daily-note'), record: $('record'),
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
        this.session = null; // { mode: 'free' | 'daily' | 'online', seed, elapsed, hints, done, ... }
        this.race = null; // オンラインの対戦の進め方（solo-race-kit の SoloRaceSession。online.js が渡す）
        this.onlineLeave = null; // オンラインの対戦中の「ホーム」（online.js が決める。確認してから部屋を出る）
        this.metrics = null;
        this.where = null; // 札ごとの位置と場所（render が作る）
        this.faceDown = new Array(SUITS * RANKS).fill(true); // 札ごとの、伏せているか（めくる動きの途中でも、最後の向きに合わせる）
        this.locked = false; // 配置を選ぶ間は、操作を受けない
        this.dealToken = 0;
        this.timerSince = null;
        this.hinted = [];
        this.armed = null; // 2回押しの確かめを待っているボタン

        $('symbols').innerHTML = symbolsSvg();
        $('title-art').innerHTML = [cardOf(0, 0), cardOf(1, 12), cardOf(3, 6), cardOf(2, 5)].map((card, i) => cardHtml(card, { cls: `fan-${i}` })).join('');
        renderHelpPictures(document);
        this.buildBoard();
        this.bind();
        setInterval(() => this.updateInfo(), 500);
    }

    loadSettings() {
        const raw = load('settings');
        return { solvable: raw?.solvable !== false };
    }

    // ---- 場の部品 ----

    buildBoard() {
        const { board } = this.els;
        this.slots = {};
        for (const place of ['s', 'f']) {
            const slot = document.createElement('div');
            slot.className = 'slot';
            slot.dataset.place = place;
            board.append(slot);
            this.slots[place] = slot;
        }
        this.cardEls = Array.from({ length: SUITS * RANKS }, (_, card) => {
            const el = createCardElement(card);
            el.hidden = true;
            board.append(el);
            return el;
        });
        this.hud = document.createElement('div');
        this.hud.className = 'hud';
        this.hud.innerHTML = '<span>得点<b data-hud="score">0</b></span><span>連続<b data-hud="streak">0</b></span><span>頂点<b data-hud="peaks">0/3</b></span><span>山札<b data-hud="stock">0</b></span>';
        board.append(this.hud);
        this.hudEls = Object.fromEntries([...this.hud.querySelectorAll('[data-hud]')].map(el => [el.dataset.hud, el]));
        new ResizeObserver(() => {
            if (this.els.game.hidden) return;
            this.measure();
            this.render(true);
        }).observe(board);
    }

    // 場の大きさから、札の大きさと置き場所を決める（横は10枚が収まる幅）
    measure() {
        const { board } = this.els;
        const W = board.clientWidth;
        const H = board.clientHeight;
        if (!W || !H) return;
        const gap = W < 430 ? 3 : 5;
        const hudH = 30;
        const gapMin = 14;
        const big = BIG; // 山札と台札は、場札より大きく描く
        let cw = Math.floor((W - gap * 9) / 10);
        let ch = Math.round(cw * 1.5);
        // 高さが足りない画面では、札を小さくする（段は、札の高さの 0.5 倍ずつ重ねるまで詰める）
        const maxCh = Math.floor((H - hudH - gapMin - 4) / (1 + 3 * 0.5 + big));
        if (ch > maxCh) {
            ch = maxCh;
            cw = Math.round(ch / 1.5);
        }
        const pitch = cw + gap;
        const left = Math.floor((W - (9 * pitch + cw)) / 2);
        const step = Math.min(ch * 0.9, (H - hudH - gapMin - ch - ch * big - 4) / 3);
        // 余った高さは、上と、場札と山札の間に分ける
        const rest = Math.max(0, H - (hudH + 3 * step + ch + gapMin + ch * big));
        const top = Math.min(50, Math.round(rest * 0.25));
        const gapY = gapMin + Math.min(40, Math.round(rest * 0.3));
        const bigW = Math.round(cw * big);
        const stockX = Math.round((W - (2 * bigW + 12)) / 2);
        this.metrics = { W, H, cw, ch, gap, pitch, left, step, hudH, top, big, bigW, stockX, foundationX: stockX + bigW + 12, lowY: Math.round(top + hudH + 3 * step + ch + gapY) };
        board.style.setProperty('--cw', `${cw}px`);
        board.style.setProperty('--ch', `${ch}px`);
        const put = (el, x, y, scale = 1) => { el.style.transform = `translate(${x}px, ${y}px) scale(${scale})`; };
        put(this.slots.s, this.stockX(), this.metrics.lowY, big);
        put(this.slots.f, this.foundationX(), this.metrics.lowY, big);
        put(this.hud, 0, top);
        this.hud.style.width = `${W}px`;
        this.hud.style.height = `${hudH}px`;
    }

    stockX() { return this.metrics.stockX; }
    foundationX() { return this.metrics.foundationX; }

    // 場札の位置
    slotPos(index) {
        const { left, pitch, step, top, hudH } = this.metrics;
        const { row, x } = slotPlace(index);
        return { x: Math.round(left + x * pitch), y: Math.round(top + hudH + row * step) };
    }

    // 局面から、札ごとの位置を決める
    positions(game) {
        const { lowY } = this.metrics;
        const out = new Array(SUITS * RANKS);
        game.tableau.forEach((card, index) => {
            if (card >= 0) out[card] = { ...this.slotPos(index), z: 10 + slotPlace(index).row, up: true, place: 't', index, blocked: !isExposed(game, index) };
        });
        game.stock.forEach((card, index) => {
            out[card] = { x: this.stockX(), y: lowY, z: index, up: false, place: 's', index, scale: this.metrics.big };
        });
        game.foundation.forEach((card, index) => {
            out[card] = { x: this.foundationX(), y: lowY, z: 40 + index, up: true, place: 'f', index, scale: this.metrics.big };
        });
        return out;
    }

    render(instant = false) {
        const game = this.game;
        if (!game || !this.metrics) return;
        const before = this.where;
        const next = this.positions(game);
        this.cardEls.forEach((el, card) => {
            const p = next[card];
            el.hidden = false;
            if (instant) el.classList.add('no-anim');
            const moved = !before || !before[card] || before[card].x !== p.x || before[card].y !== p.y;
            el.style.transform = `translate(${p.x}px, ${p.y}px) scale(${p.scale ?? 1})`;
            if (moved && !instant && Motion.enabled()) {
                // 動いている間は、ほかの札の上を通す
                el.style.zIndex = String(1000 + p.z);
                setTimeout(() => {
                    if (this.where?.[card] === p) el.style.zIndex = String(p.z);
                }, 230);
            } else {
                el.style.zIndex = String(p.z);
            }
            el.classList.toggle('blocked', Boolean(p.blocked));
            // 台札の下の札は見えないので、描かない（重なった札の数を減らす）
            el.classList.toggle('buried', p.place === 'f' && p.index < game.foundation.length - 3);
            this.setFace(card, !p.up, instant);
        });
        if (instant) {
            void this.els.board.offsetWidth;
            this.cardEls.forEach(el => el.classList.remove('no-anim'));
        }
        this.where = next;
        this.slots.s.classList.toggle('spent', !game.stock.length);
        this.hudEls.score.textContent = String(game.score);
        this.hudEls.streak.textContent = String(game.streak);
        this.hudEls.peaks.textContent = `${game.peaks}/3`;
        this.hudEls.stock.textContent = String(game.stock.length);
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

    // 点が入った知らせ（台札のあたりに浮かべる）
    pop(text, kind = '') {
        if (!this.metrics || !Motion.enabled()) return;
        const el = document.createElement('div');
        el.className = `pop ${kind}`;
        el.textContent = text;
        el.style.left = `${this.foundationX() + this.metrics.bigW / 2}px`;
        el.style.top = `${this.metrics.lowY - 6}px`;
        this.els.board.append(el);
        setTimeout(() => el.remove(), 900);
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
        this.els.resume.hidden = !this.freeSave();
        this.els.start.className = this.els.resume.hidden ? 'btn primary' : 'btn secondary'; // 途中の対局があるときは「続きから」が主
        const key = jstDateKey();
        const { status, entry } = dailyStatus(load('daily'), key);
        const note = { new: '', playing: '・途中', done: entry?.done ? `・済 ${entry.done.score}点` : '' }[status];
        this.els.dailyNote.textContent = `${dateLabel(key)}${note}`;
        const row = this.stats.free;
        const parts = [];
        if (row.played) parts.push(`${row.won}勝（${row.played}回）`);
        if (row.bestScore) parts.push(`最高 ${row.bestScore}点`);
        if (row.bestMs) parts.push(`最短 ${formatTime(row.bestMs)}`);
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
        this.freshStats();
        recordGame(this.stats, { won: false });
        this.keepStats();
        recordResult({ game: GAME, id: `${GAME}-${raw.seed}`, outcome: 'loss' });
    }

    hideCards() {
        this.game = null;
        this.session = null;
        this.where = null;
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

    resumeFree() {
        const raw = this.freeSave();
        if (!raw) return this.refreshTitle();
        this.showGame();
        this.begin({ mode: 'free', seed: raw.seed, solvable: raw.solvable !== false, elapsed: Number(raw.elapsed) || 0, hints: Number(raw.hints) || 0, recorded: raw.recorded === true, moved: raw.moved === true }, raw.commands, false);
    }

    async startDaily() {
        const key = jstDateKey();
        const { status, entry } = dailyStatus(load('daily'), key);
        if (status === 'done') {
            const { score, ms, hints = 0, streak = 0, stock = 0 } = entry.done;
            return this.showResult({ daily: key, score, streak, stock, ms, hints, best: {} });
        }
        this.persist();
        this.stopTimer();
        this.hideCards();
        this.showGame();
        if (status === 'playing') {
            return this.begin({ mode: 'daily', dailyKey: key, seed: entry.seed, solvable: true, elapsed: Number(entry.elapsed) || 0, hints: Number(entry.hints) || 0 }, entry.commands, false);
        }
        const seed = await this.pickSeed(dailyBaseSeed(key), true);
        if (seed === null) return;
        this.begin({ mode: 'daily', dailyKey: key, seed, solvable: true, elapsed: 0, hints: 0 }, [], true);
    }

    begin(session, commands, deal) {
        let game;
        try {
            game = replay({ seed: session.seed, commands });
        } catch {
            // 保存が壊れていたら、同じ配置の最初から
            game = createGame({ seed: session.seed });
        }
        this.session = { ...session, done: game.won };
        this.game = game;
        this.clearHint();
        this.where = null;
        this.els.modeLabel.textContent = session.mode === 'daily' ? `今日の問題 ${dateLabel(session.dailyKey)}` : session.solvable ? '解ける配置' : 'シードのままの配置';
        if (deal && Motion.enabled()) {
            // 山札の位置に重ねてから、配る
            this.cardEls.forEach((el, card) => {
                el.hidden = false;
                el.classList.add('no-anim');
                el.style.transform = `translate(${this.stockX()}px, ${this.metrics.lowY}px) scale(${this.metrics.big})`;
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
        this.clearHint();
        this.where = null;
        this.showGame();
        this.els.modeLabel.textContent = 'オンライン';
        if (!game.commands.length && Motion.enabled()) {
            // 山札の位置に重ねてから、配る
            this.cardEls.forEach((el, card) => {
                el.hidden = false;
                el.classList.add('no-anim');
                el.style.transform = `translate(${this.stockX()}px, ${this.metrics.lowY}px) scale(${this.metrics.big})`;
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
        if (s.mode === 'daily') save('daily', withDailyEntry(s.dailyKey, entry));
        else saveResume('save', { ...entry, solvable: s.solvable });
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
        stuckText.textContent = `動かせる手がありません（得点 ${game.score}点）`;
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
        this.startTimer();
        const won = result.events.some(event => event.type === 'win');
        if (!quiet) {
            const first = result.events[0];
            if (first.type === 'draw') music.play('draw');
            else if (!won) music.play('gain');
            if (first.type === 'take') this.pop(`+${first.points}`);
            const peak = result.events.find(event => event.type === 'peak');
            if (peak) this.pop(`頂点 +${peak.bonus}`, 'bonus');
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

    shake(el) {
        music.play('error');
        if (!el) return;
        el.classList.add('shake');
        setTimeout(() => el.classList.remove('shake'), 300);
    }

    // 場札を押した：台札と続く数なら取る
    tapTableau(index) {
        const error = takeError(this.game, index);
        if (error) return this.shake(this.cardEls[this.game.tableau[index]]);
        if (!this.play({ type: 'take', index })) this.shake(this.cardEls[this.game.tableau[index]]);
    }

    onBoardClick(event) {
        if (this.locked || !this.game || this.game.won) return;
        const cardEl = event.target.closest('.card');
        const slotEl = event.target.closest('.slot');
        if (!cardEl && slotEl?.dataset.place === 's') {
            if (!this.play({ type: 'draw' })) music.play('error');
            return;
        }
        if (!cardEl) return;
        const p = this.where?.[Number(cardEl.dataset.card)];
        if (!p) return;
        if (p.place === 's') {
            if (!this.play({ type: 'draw' })) music.play('error');
            return;
        }
        if (p.place === 't') this.tapTableau(p.index);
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
        this.mark(this.cardEls[game.tableau[command.index]]);
    }

    // ---- 上がり ----

    finish() {
        const s = this.session;
        this.stopTimer();
        s.done = true;
        const { score, bestStreak } = this.game;
        const stock = this.game.stock.length; // 上がったときに残った山札（1枚ごとに点が入る）
        const ms = Math.round(s.elapsed);
        let best = {};
        if (!s.recorded) this.freshStats();
        // 結果が付いたあとのやり直しは、記録に入れない
        if (s.recorded) {
            if (s.mode !== 'daily') saveResume('save', null);
        } else if (s.mode === 'daily') {
            recordDaily(this.stats, s.dailyKey, { score, ms });
            save('daily', withDailyEntry(s.dailyKey, { seed: s.seed, done: { score, ms, hints: s.hints, streak: bestStreak, stock } }));
            recordResult({ game: GAME, id: dailyResultId(s.dailyKey), outcome: 'win' });
        } else {
            best = recordGame(this.stats, { won: true, score, ms, hints: s.hints });
            saveResume('save', null);
            recordResult({ game: GAME, id: `${GAME}-${s.seed}`, outcome: 'win' });
        }
        if (!s.recorded) this.keepStats();
        music.play('win');
        this.updateActions();
        this.cancelResult = Motion.afterIdle(() => this.showResult({ daily: s.mode === 'daily' ? s.dailyKey : null, score, streak: bestStreak, stock, ms, hints: s.hints, best }), 600);
    }

    showResult({ daily, score, streak, stock = 0, ms, hints, best }) {
        const { resultTitle, resultSub, resultList, resultBest, again, result } = this.els;
        resultTitle.textContent = '3つの山を取りきった！';
        const days = daily ? dailyStreak(this.stats, daily) : 0;
        resultSub.textContent = daily ? `今日の問題 ${dateLabel(daily)}${days > 1 ? `・${days}日連続` : ''}` : '';
        const rows = [['得点', `${score}点`], ['最大の連続', `${streak}枚`], ['タイム', formatTime(ms)], ['ヒント', hints ? `${hints}回` : 'なし']];
        if (stock) rows.splice(1, 0, [`残り山札 ${stock}枚`, `+${stock * STOCK_BONUS}点`]);
        resultList.innerHTML = rows.map(([name, value]) => `<dt>${name}</dt><dd>${value}</dd>`).join('');
        const updated = [best.bestScore && '最高の得点', best.bestMs && '最短のタイム'].filter(Boolean);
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
