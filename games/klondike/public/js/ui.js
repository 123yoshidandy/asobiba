/**
 * クロンダイクの画面
 *
 * 札の要素を作り置きし（2組ぶんの104枚）、局面から決まる位置へ transform で動かす（動きは CSS の transition）
 * 操作はすべて play() から game.js の applyCommand に通す。途中経過は、操作のたびに端末へ保存する
 * オンライン（同じ配牌で競う）：配られたシードの配牌を beginOnline で出す。記録・保存・ヒント・元に戻す・やり直しは使わない。操作のたびに race.changed()
 */

import {
    createGame, applyCommand, replay, undo, canUndo, vegasScore, cardsAt, moveError, tapCommand, canAutoComplete, autoCompleteCommands,
    suitOf, rankOf, cardOf, normalizeDraw, normalizeDecks, foundationTop, foundationFor, PILES, PILES2, SUITS, RANKS
} from './game.js';
import { solvableCandidates } from './solver.js';
import { suggest, commandText, stuckAfterLap, heuristicCommand } from './hint.js';
import { jstDateKey, dateLabel, dailyBaseSeed, dailyResultId, dailyStatus, withDailyEntry } from './daily.js';
import { normalizeStats, recordGame, recordDaily, dailyStreak, formatTime, freeRow, recordVegas, vegasRow } from './stats.js';
import { load, save, saveResume } from './storage.js';
import { symbolsSvg, suitIcon, createCardElement, cardHtml, rankLabel } from './art.js';
import { renderHelpPictures } from './help-pictures.js';
import { music } from './music.js';
import { createSeed } from './random.js';
import * as Motion from './motion/motion.js';
import { recordResult } from './netplay/user-stats.js';

const GAME = 'klondike';
const DRAG_START = 6; // これより動いたら、タップではなくドラッグ
const AUTO_STEP_MS = 80; // 「自動で上がる」の1枚ごとの間
const RECYCLE_ICON = '<svg class="line-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12a8 8 0 0 1 13.7-5.6L20 8.7"/><path d="M20 4v4.7h-4.7"/><path d="M20 12a8 8 0 0 1-13.7 5.6L4 15.3"/><path d="M4 20v-4.7h4.7"/></svg>';

const CONFIRM_GUARD_MS = 450; // 二度押しの確かめで、続けざまの2回目を受け付けない間
const CONFIRM_MS = 4000; // 確かめの表示を戻すまで

const $ = (id) => document.getElementById(id);
const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));
const SUIT_MARKS = ['♠', '♥', '♦', '♣'];
const shortName = (card) => `${SUIT_MARKS[suitOf(card)]}${rankLabel(card)}`;
const drawName = (draw, open, decks = 1, vegas = false) => `${vegas ? 'ベガス・' : ''}${decks === 2 ? '2組・' : ''}${open ? '全部見せ・' : ''}${draw}枚めくり`;
const points = (value) => `${value > 0 ? '+' : ''}${value}点`;
const CARD_COUNT = SUITS * RANKS * 2; // 札の要素は2組ぶん作る（1組のときは後ろ半分を隠す）

// 自由に遊んだ対局の「もう一度」は、始めたときの設定で始める（タイトルの選びは変えない）
function startSame(ui) {
    const used = load('start');
    if (!used) return ui.startFree();
    const chosen = ui.settings;
    ui.settings = { ...chosen, draw: normalizeDraw(used.draw), solvable: used.solvable !== false, open: used.open === true, decks: normalizeDecks(used.decks), vegas: used.vegas === true };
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
            draw: $('draw'), decks: $('decks'), solvable: $('solvable'), open: $('open-cards'), stockOrder: $('stock-order'), start: $('start'), resume: $('resume'), daily: $('daily'), dailyNote: $('daily-note'), record: $('record'),
            vegas: $('vegas'), vegasNote: $('vegas-note'), finishVegas: $('finish-vegas'), score: $('score'),
            modeLabel: $('mode-label'), moves: $('moves'), time: $('time'),
            undo: $('undo'), hint: $('hint'), auto: $('auto'), menu: $('menu'),
            menuDialog: $('menu-dialog'), log: $('log'), restart: $('restart'), newGame: $('new-game'),
            result: $('result'), resultTitle: $('result-title'), resultSub: $('result-sub'), resultList: $('result-list'), resultBest: $('result-best'), again: $('again'),
            help: $('help'), toast: $('toast')
        };
        this.settings = this.loadSettings();
        this.stats = normalizeStats(load('stats'));
        this.game = null;
        this.session = null; // { mode: 'free' | 'daily' | 'online', seed, draw, elapsed, hints, done, ... }
        this.race = null; // オンラインの対戦の進め方（solo-race-kit の SoloRaceSession。online.js が渡す）
        this.onlineLeave = null; // オンラインの対戦中の「ホーム」（online.js が決める。確認してから部屋を出る）
        this.metrics = null;
        this.where = null; // 札ごとの位置と場所（render が作る）
        this.faceDown = new Array(CARD_COUNT).fill(true); // 札ごとの、伏せているか（めくる動きの途中でも、最後の向きに合わせる）
        this.press = null;
        this.locked = false; // 自動で上がる・配置を選ぶ間は、操作を受けない
        this.dealToken = 0;
        this.timerSince = null;
        this.hinted = [];
        this.armed = null; // 2回押しの確かめを待っているボタン
        this.paused = false; // 窓を開いている間、時間を止めている

        $('symbols').innerHTML = symbolsSvg();
        $('title-art').innerHTML = [cardOf(0, 0), cardOf(1, 12), cardOf(3, 11), cardOf(2, 10)].map((card, i) => cardHtml(card, { cls: `fan-${i}` })).join('');
        renderHelpPictures(document);
        this.buildBoard();
        this.bind();
        setInterval(() => this.updateInfo(), 500);
    }

    loadSettings() {
        const raw = load('settings');
        return { draw: normalizeDraw(raw?.draw), solvable: raw?.solvable !== false, open: raw?.open === true, decks: normalizeDecks(raw?.decks), vegas: raw?.vegas === true };
    }

    // ---- 場の部品 ----

    buildBoard() {
        const { board } = this.els;
        this.slots = {};
        const places = ['s', 'w', ...Array.from({ length: SUITS * 2 }, (_, i) => `f${i}`), ...Array.from({ length: PILES2 }, (_, i) => `t${i}`)];
        for (const place of places) {
            const slot = document.createElement('div');
            slot.className = 'slot';
            slot.dataset.place = place;
            if (place[0] === 'f') slot.innerHTML = suitIcon(Number(place[1]) % SUITS);
            board.append(slot);
            this.slots[place] = slot;
        }
        this.slots.w.hidden = true;
        this.cardEls = Array.from({ length: CARD_COUNT }, (_, card) => {
            const el = createCardElement(card);
            el.hidden = true;
            board.append(el);
            return el;
        });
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
        const two = (this.game?.decks ?? this.session?.decks) === 2;
        const piles = two ? PILES2 : PILES;
        const gap = two ? 3 : W < 430 ? 4 : 6;
        let cw = Math.floor((W - gap * (piles - 1)) / piles);
        let ch = Math.round(cw * 1.42);
        // 高さが足りない画面では、札を小さくする
        const maxCh = Math.floor(H * (two ? 0.17 : 0.22)); // 2組は組札が2段
        if (ch > maxCh) {
            ch = maxCh;
            cw = Math.round(ch / 1.42);
        }
        const left = Math.floor((W - (cw * piles + gap * (piles - 1))) / 2);
        const colX = (i) => left + i * (cw + gap);
        // 組札は1段に4つ。2組は2段に重ね、山札とめくった札は右端に置く
        const rows = two ? 2 : 1;
        const rowY = (row) => row * (ch + gap);
        const top = rowY(rows) - gap;
        this.metrics = { W, H, cw, ch, gap, colX, piles, rows, rowY, stockX: colX(piles - 1), wasteX: colX(piles - 2), tableauY: top + Math.max(8, Math.round(ch * 0.16)) };
        board.style.setProperty('--cw', `${cw}px`);
        board.style.setProperty('--ch', `${ch}px`);
        const put = (place, x, y) => { this.slots[place].style.transform = `translate(${x}px, ${y}px)`; };
        put('s', this.metrics.stockX, 0);
        put('w', this.metrics.wasteX, 0);
        for (let i = 0; i < SUITS * 2; i++) {
            this.slots[`f${i}`].hidden = i >= SUITS * rows;
            put(`f${i}`, colX(i % SUITS), rowY(Math.floor(i / SUITS)));
        }
        for (let i = 0; i < PILES2; i++) {
            this.slots[`t${i}`].hidden = i >= piles;
            if (i < piles) put(`t${i}`, colX(i), this.metrics.tableauY);
        }
    }

    // 局面から、札ごとの位置を決める
    positions(game) {
        const { cw, ch, colX, tableauY, H, stockX, wasteX, rowY } = this.metrics;
        const out = new Array(CARD_COUNT);
        game.stock.forEach((card, index) => {
            out[card] = { x: stockX, y: 0, z: index, up: false, place: 's', index };
        });
        // めくった札：3枚めくりは上の3枚を左へずらして見せる（一番上が右）
        const shown = game.draw === 3 ? Math.min(3, game.waste.length) : 1;
        const fan = Math.round(cw * 0.38);
        game.waste.forEach((card, index) => {
            const fromTop = Math.min(game.waste.length - 1 - index, shown - 1);
            out[card] = { x: wasteX - fromTop * fan, y: 0, z: index, up: true, place: 'w', index };
        });
        game.foundations.forEach((count, k) => {
            for (let rank = 0; rank < count; rank++) {
                const card = game.foundationCards ? game.foundationCards[k][rank] : cardOf(k, rank);
                out[card] = { x: colX(k % SUITS), y: rowY(Math.floor(k / SUITS)), z: rank, up: true, place: `f${k}`, index: rank };
            }
        });
        const open = this.session?.open === true;
        game.tableau.forEach((pile, i) => {
            // 長い列は、重なりを詰めて場に収める
            const room = H - tableauY - ch;
            let downStep = Math.max(5, Math.round(ch * 0.12));
            let upStep = Math.round(ch * 0.31);
            const need = () => pile.down.length * downStep + Math.max(0, pile.up.length - 1) * upStep;
            if (need() > room && pile.up.length > 1) upStep = Math.max(ch * 0.17, (room - pile.down.length * downStep) / (pile.up.length - 1));
            if (need() > room && pile.down.length) downStep = Math.max(3, (room - (pile.up.length - 1) * upStep) / pile.down.length);
            // 全部見せる：伏せた札も数字が読めるように、どの札も同じ幅でずらす
            if (open) downStep = upStep = Math.min(Math.round(ch * 0.31), room / Math.max(1, pile.down.length + pile.up.length - 1));
            let y = tableauY;
            pile.down.forEach((card, index) => {
                out[card] = { x: colX(i), y, z: index, up: false, place: `t${i}`, index };
                y += downStep;
            });
            pile.up.forEach((card, n) => {
                const index = pile.down.length + n;
                out[card] = { x: colX(i), y: Math.round(y), z: index, up: true, place: `t${i}`, index };
                y += upStep;
            });
        });
        return out;
    }

    render(instant = false) {
        const game = this.game;
        if (!game || !this.metrics) return;
        const next = this.positions(game);
        const before = this.where;
        this.cardEls.forEach((el, card) => {
            const p = next[card];
            el.hidden = !p;
            if (!p) return;
            el.classList.remove('dragging');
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
            // 全部見せる：場の伏せた札は、表を薄く見せる（動かせないのは同じ）
            const peek = this.session?.open === true && !p.up && p.place[0] === 't';
            el.classList.toggle('peek', peek);
            this.setFace(card, !p.up && !peek, instant);
        });
        if (instant) {
            void this.els.board.offsetWidth;
            this.cardEls.forEach(el => el.classList.remove('no-anim'));
        }
        this.where = next;
        this.slots.s.innerHTML = !game.stock.length && game.waste.length ? RECYCLE_ICON : '';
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
        this.paused = false;
        this.dealToken++;
        this.setBusy(null);
        this.hideToast();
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
        const { draw, solvable, decks } = this.settings;
        const two = decks === 2;
        const vegas = !two && this.settings.vegas === true;
        const open = !vegas && this.settings.open;
        this.els.vegas.querySelectorAll('button').forEach(button => {
            button.setAttribute('aria-checked', String((button.dataset.vegas === 'on') === vegas));
            button.disabled = two && button.dataset.vegas === 'on';
        });
        this.els.decks.querySelector('[data-decks="2"]').disabled = vegas;
        this.els.open.disabled = vegas;
        this.els.vegasNote.hidden = !two && !vegas;
        this.els.vegasNote.textContent = two ? '2組のトランプでは、ベガスは使えません' : 'ベガスでは「解ける配置だけ」「札を全部見せる」「2組」は使えません';
        this.els.decks.querySelectorAll('button').forEach(button => button.setAttribute('aria-checked', String(Number(button.dataset.decks) === decks)));
        this.els.draw.querySelectorAll('button').forEach(button => button.setAttribute('aria-checked', String(Number(button.dataset.draw) === draw)));
        // 全部見せるときは、解ける配置だけを配る
        // 2組は、上がれるかを確かめない
        this.els.solvable.setAttribute('aria-checked', String(!two && !vegas && (solvable || open)));
        this.els.solvable.disabled = open || two || vegas;
        this.els.open.setAttribute('aria-checked', String(open));
        this.els.resume.hidden = !this.freeSave();
        this.els.start.className = this.els.resume.hidden ? 'btn primary' : 'btn secondary'; // 途中の対局があるときは「続きから」が主
        const key = jstDateKey();
        const { status, entry } = dailyStatus(load('daily'), key, draw);
        const note = { new: '', playing: '・途中', done: entry?.done ? `・済 ${formatTime(entry.done.ms)}` : '' }[status];
        this.els.dailyNote.textContent = `${dateLabel(key)}${note}`;
        const row = freeRow(this.stats, draw, open, decks);
        const parts = [drawName(draw, open, decks, vegas)];
        if (vegas) {
            const total = vegasRow(this.stats, draw);
            if (total.played) parts.push(`累計 ${points(total.points)}（${total.played}回）`);
        } else if (row.played) parts.push(`${row.won}勝（${row.played}回）`);
        if (!vegas && row.bestMoves) parts.push(`最少 ${row.bestMoves}手`);
        if (!vegas && row.bestMs) parts.push(`最短 ${formatTime(row.bestMs)}`);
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
    async pickSeed(base, draw, mustSolve) {
        if (!mustSolve) return base;
        const token = ++this.dealToken;
        this.locked = true;
        this.setBusy('配置を選んでいます…');
        await wait(30);
        let seed = null;
        let first = null;
        for (const candidate of solvableCandidates(base, draw)) {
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
        if (raw.vegas === true) {
            let score = vegasScore(createGame({ seed: raw.seed, draw: raw.draw }));
            try {
                score = vegasScore(replay({ seed: raw.seed, draw: raw.draw, vegas: true, commands: raw.commands }));
            } catch {
                // 壊れた保存は、組札なしとして数える
            }
            recordVegas(this.stats, raw.draw, { won: false, score });
        } else recordGame(this.stats, raw.draw, { won: false, open: raw.open === true, decks: normalizeDecks(raw.decks) });
        this.keepStats();
        recordResult({ game: GAME, id: `${GAME}-${raw.seed}-${normalizeDraw(raw.draw)}${raw.open ? '-open' : ''}${raw.decks === 2 ? '-2deck' : ''}${raw.vegas ? '-vegas' : ''}`, outcome: 'loss' });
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
        this.paused = false;
        this.persist();
        this.stopTimer();
        const { draw } = this.settings;
        const decks = normalizeDecks(this.settings.decks);
        const vegas = decks === 1 && this.settings.vegas === true;
        const open = !vegas && this.settings.open === true;
        const solvable = decks === 1 && !vegas && (this.settings.solvable || open);
        this.hideCards();
        this.showGame();
        const seed = await this.pickSeed(createSeed(), draw, solvable);
        if (seed === null) return;
        // 途中の対局は、次の配置が決まって始まる直前に消す（選んでいる間にやめれば残る）
        this.abandonFreeSave();
        this.begin({ mode: 'free', seed, draw, decks, solvable, open, ...(vegas && { vegas: true }), elapsed: 0, hints: 0 }, [], true);
    }

    resumeFree() {
        const raw = this.freeSave();
        if (!raw) return this.refreshTitle();
        this.showGame();
        this.begin({ mode: 'free', seed: raw.seed, draw: normalizeDraw(raw.draw), solvable: raw.solvable !== false, open: raw.open === true, decks: normalizeDecks(raw.decks), ...(raw.vegas === true && { vegas: true }), elapsed: Number(raw.elapsed) || 0, hints: Number(raw.hints) || 0, recorded: raw.recorded === true, moved: raw.moved === true }, raw.commands, false);
    }

    async startDaily() {
        const { draw } = this.settings;
        const key = jstDateKey();
        const { status, entry } = dailyStatus(load('daily'), key, draw);
        if (status === 'done') {
            return this.showResult({ daily: key, draw, moves: entry.done.moves, ms: entry.done.ms, hints: entry.done.hints ?? 0, best: {} });
        }
        this.persist();
        this.stopTimer();
        this.hideCards();
        this.showGame();
        if (status === 'playing') {
            return this.begin({ mode: 'daily', dailyKey: key, seed: entry.seed, draw, solvable: true, elapsed: Number(entry.elapsed) || 0, hints: Number(entry.hints) || 0 }, entry.commands, false);
        }
        const seed = await this.pickSeed(dailyBaseSeed(key, draw), draw, true);
        if (seed === null) return;
        this.begin({ mode: 'daily', dailyKey: key, seed, draw, solvable: true, elapsed: 0, hints: 0 }, [], true);
    }

    begin(session, commands, deal) {
        let game;
        try {
            game = replay({ seed: session.seed, draw: session.draw, decks: session.decks, vegas: session.vegas, commands });
        } catch {
            // 保存が壊れていたら、同じ配置の最初から
            game = createGame({ seed: session.seed, draw: session.draw, decks: session.decks, vegas: session.vegas });
        }
        this.session = { ...session, done: game.won };
        this.game = game;
        this.measure(); // 組の数で、札の大きさと置き場所が変わる
        this.clearHint();
        this.hideToast();
        this.where = null;
        this.els.modeLabel.textContent = session.mode === 'daily' ? `今日の問題 ${dateLabel(session.dailyKey)}・${session.draw}枚めくり` : drawName(session.draw, session.open, session.decks, session.vegas);
        if (deal && Motion.enabled()) {
            // 山札の位置に重ねてから、配る
            const { stockX } = this.metrics;
            this.cardEls.forEach((el, card) => {
                el.hidden = card >= SUITS * RANKS * (game.decks ?? 1);
                el.classList.add('no-anim');
                el.style.transform = `translate(${stockX}px, 0px)`;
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
        this.session = { mode: 'online', online: true, seed: game.seed, draw: game.draw, decks: game.decks ?? 1, vegas: game.vegas === true, elapsed: 0, hints: 0, done: game.won };
        this.game = game;
        this.clearHint();
        this.where = null;
        this.showGame();
        this.els.modeLabel.textContent = `オンライン・${drawName(game.draw, false, game.decks, game.vegas)}`;
        const deal = !game.commands.length && Motion.enabled();
        if (deal) {
            const { stockX } = this.metrics;
            this.cardEls.forEach((el, card) => {
                el.hidden = card >= SUITS * RANKS * (game.decks ?? 1);
                el.classList.add('no-anim');
                el.style.transform = `translate(${stockX}px, 0px)`;
                this.setFace(card, true, true);
            });
            void this.els.board.offsetWidth;
            this.cardEls.forEach(el => el.classList.remove('no-anim'));
            music.play('shuffle');
            requestAnimationFrame(() => this.render());
        } else {
            this.render(true);
        }
        if (game.commands.length && !game.won) this.startTimer();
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

    // 1人用は、窓（メニュー・遊び方・要望など）を開いている間は時間を止め、閉じたら続きから進める（オンラインは止めない）
    syncPause() {
        if (this.isOnline) return;
        if (document.querySelector('dialog[open]')) {
            if (this.timerSince === null) return;
            this.stopTimer();
            this.persist();
            this.paused = true;
        } else if (this.paused) {
            this.paused = false;
            if (!this.els.game.hidden && this.game && !this.game.won) this.startTimer();
        }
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
        if (s.mode === 'daily') save('daily', withDailyEntry(load('daily'), s.dailyKey, s.draw, entry));
        else saveResume('save', { ...entry, draw: s.draw, solvable: s.solvable, ...(s.open && { open: true }), ...(s.decks === 2 && { decks: 2 }), ...(s.vegas && { vegas: true }) });
    }

    updateInfo() {
        this.els.moves.textContent = String(this.game ? this.game.commands.length : 0);
        this.els.time.textContent = formatTime(this.elapsedNow());
        const vegas = this.game?.vegas === true;
        this.els.score.hidden = !vegas;
        if (vegas) this.els.score.textContent = `${points(vegasScore(this.game))}・`;
    }

    updateActions() {
        const game = this.game;
        const playing = Boolean(game) && !game.won && !this.session?.done;
        this.els.undo.disabled = !playing || !canUndo(game) || this.locked;
        // ベガスは、上がれなくても自分で終えて点を確定する
        this.els.finishVegas.hidden = !playing || !game.vegas || this.isOnline;
        this.els.finishVegas.disabled = this.locked;
        this.els.hint.disabled = !playing || this.locked;
        // オンラインでは、元に戻す・ヒントを出さない
        this.els.undo.hidden = this.isOnline;
        this.els.hint.hidden = this.isOnline;
        this.els.auto.hidden = !playing || this.locked || !canAutoComplete(game) || !autoCompleteCommands(game).length;
    }

    // ---- 操作 ----

    play(command, { quiet = false } = {}) {
        const game = this.game;
        if (!game || game.won || this.session?.done) return false;
        if (this.isOnline && !this.race?.canPlay()) return false;
        const result = applyCommand(game, command);
        if (!result.ok) return false;
        this.hideToast();
        this.clearHint();
        this.startTimer();
        const won = result.events.some(event => event.type === 'win');
        if (!quiet && !won) {
            const first = result.events[0];
            if (first.type === 'draw') music.play('draw');
            else if (first.type === 'recycle') music.play('shuffle');
            else music.play(first.to[0] === 'f' ? 'gain' : 'place');
        }
        this.render();
        if (this.isOnline) {
            // 結果は対戦の終わりに順位の窓で出す。上がったら、race が確定を送る
            if (won) {
                this.stopTimer();
                this.session.done = true;
                music.play('win');
                this.toast('上がりました！ ほかの人を待っています');
            }
            this.race?.changed();
            this.updateActions();
        } else if (won) this.finish();
        else {
            this.persist();
            if (!quiet && game.vegas && !heuristicCommand(game)) this.toast('進める手がないようです。「終える」で点が決まります', 4200);
            else if (!quiet && stuckAfterLap(game)) this.toast('山札を1周しても、進める手がありません。元に戻すか、新しいゲームを始めてください', 4200);
        }
        return true;
    }

    undoMove() {
        if (!this.game || this.game.won || this.locked || this.isOnline) return;
        const before = undo(this.game);
        if (!before) return;
        this.game = before;
        this.session.moved = true; // 全部戻してからやめても、手を動かした回に数える
        this.hideToast();
        this.clearHint();
        music.play('cancel');
        this.render();
        this.persist();
    }

    // ヒントの「N手戻す」：まとめて戻す
    undoMany(count) {
        const game = this.game;
        this.hideToast();
        if (!game || game.won || this.locked || this.isOnline || count > game.commands.length) return;
        this.game = replay({ seed: game.seed, draw: game.draw, decks: game.decks, vegas: game.vegas, commands: game.commands.slice(0, -count) });
        this.session.moved = true;
        this.clearHint();
        music.play('cancel');
        this.render();
        this.persist();
    }

    restart() {
        const s = this.session;
        if (!s || this.locked || s.online || (s.vegas && !s.done)) return;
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

    shake(cards) {
        music.play('error');
        const els = cards.map(card => this.cardEls[card]);
        els.forEach(el => el.classList.add('shake'));
        setTimeout(() => els.forEach(el => el.classList.remove('shake')), 300);
    }

    // 札を押した・つまんだときに、どこから何枚を動かすことになるか
    grab(card) {
        const game = this.game;
        const p = this.where?.[card];
        if (!p) return null;
        if (p.place === 's') return { kind: 'draw' };
        if (p.place === 'w') return p.index === game.waste.length - 1 ? { kind: 'cards', from: 'w', count: 1 } : null;
        if (p.place[0] === 'f') return p.index === game.foundations[Number(p.place[1])] - 1 ? { kind: 'cards', from: p.place, count: 1 } : null;
        if (!p.up) return null;
        const pile = game.tableau[Number(p.place[1])];
        return { kind: 'cards', from: p.place, count: pile.down.length + pile.up.length - p.index };
    }

    onPointerDown(event) {
        if (this.press || this.locked || !this.game || this.game.won || this.session?.done || event.button > 0) return;
        const cardEl = event.target.closest('.card');
        const slotEl = event.target.closest('.slot');
        let grabbed = null;
        if (cardEl) grabbed = this.grab(Number(cardEl.dataset.card));
        else if (slotEl?.dataset.place === 's') grabbed = { kind: 'draw' };
        if (!grabbed) return;
        event.preventDefault();
        this.press = { ...grabbed, id: event.pointerId, x: event.clientX, y: event.clientY, dragging: false };
        if (grabbed.kind === 'cards') this.press.cards = cardsAt(this.game, grabbed.from, grabbed.count);
        try {
            this.els.board.setPointerCapture(event.pointerId);
        } catch {
            // つかめなくても、押した・離したは届く
        }
    }

    onPointerMove(event) {
        const press = this.press;
        if (!press || press.id !== event.pointerId || press.kind !== 'cards') return;
        const dx = event.clientX - press.x;
        const dy = event.clientY - press.y;
        if (!press.dragging) {
            if (Math.hypot(dx, dy) < DRAG_START) return;
            press.dragging = true;
            this.clearHint();
            music.play('select');
        }
        press.cards.forEach((card, n) => {
            const el = this.cardEls[card];
            const p = this.where[card];
            el.classList.add('dragging');
            el.style.zIndex = String(2000 + n);
            el.style.transform = `translate(${p.x + dx}px, ${p.y + dy}px)`;
        });
    }

    onPointerUp(event, cancelled = false) {
        const press = this.press;
        if (!press || press.id !== event.pointerId) return;
        this.press = null;
        if (cancelled) return this.render();
        if (press.kind === 'draw') {
            if (!this.play({ type: 'draw' })) music.play('error');
            return;
        }
        if (!press.dragging) {
            const command = tapCommand(this.game, press.from, press.count);
            if (!command || !this.play(command)) this.shake(press.cards);
            return;
        }
        const lead = this.where[press.cards[0]];
        const target = this.dropTarget(press, lead.x + event.clientX - press.x, lead.y + event.clientY - press.y);
        if (target.command && this.play(target.command)) return;
        if (target.missed) music.play('error');
        this.render();
    }

    // つまんだ札（先頭の左上が x, y）を離した場所から、置き先を決める。重なりが大きい順に、置ける場所を選ぶ
    dropTarget(press, x, y) {
        const { cw, ch, colX, tableauY, H, piles, rows, rowY } = this.metrics;
        const overlap = (l, t, r, b) => Math.max(0, Math.min(x + cw, r) - Math.max(x, l)) * Math.max(0, Math.min(y + ch, b) - Math.max(y, t));
        const candidates = [];
        for (let j = 0; j < piles; j++) {
            if (`t${j}` !== press.from) candidates.push({ to: `t${j}`, area: overlap(colX(j), tableauY - 4, colX(j) + cw, H) });
        }
        if (press.count === 1 && press.from[0] !== 'f') {
            let area = 0;
            for (let k = 0; k < SUITS * rows; k++) {
                const x0 = colX(k % SUITS);
                const y0 = rowY(Math.floor(k / SUITS));
                area = Math.max(area, overlap(x0, y0, x0 + cw, y0 + ch));
            }
            candidates.push({ to: 'f', area });
        }
        const hit = candidates.filter(c => c.area > 0).sort((a, b) => b.area - a.area);
        for (const { to } of hit) {
            const command = { type: 'move', from: press.from, to, count: press.count };
            if (!moveError(this.game, command)) return { command, missed: false };
        }
        return { command: null, missed: hit.length > 0 };
    }

    // ---- ヒント ----

    clearHint() {
        this.hinted.forEach(el => el.classList.remove('recommended'));
        this.hinted = [];
    }

    mark(el) {
        el.classList.add('recommended');
        this.hinted.push(el);
    }

    async showHint() {
        const game = this.game;
        if (!game || game.won || this.session?.done || this.locked || this.isOnline) return;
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
            if (!hint.undo) return this.toast('ここからは上がれません。元に戻すか、新しいゲームを始めてください', 4200);
            const count = hint.undo;
            return this.toast(`ここからは上がれません。${count}手 戻すと、上がれる局面に戻ります`, 8000, { label: `${count}手戻す`, run: () => this.undoMany(count) });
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
        cardsAt(game, command.from, command.count).forEach(card => this.mark(this.cardEls[card]));
        if (command.to[0] === 'f') {
            const k = foundationFor(game, cardsAt(game, command.from, 1)[0]);
            const top = foundationTop(game, k);
            this.mark(top !== null ? this.cardEls[top] : this.slots[`f${k}`]);
            return;
        }
        const up = game.tableau[Number(command.to[1])].up;
        this.mark(up.length ? this.cardEls[up[up.length - 1]] : this.slots[command.to]);
    }

    // ---- 自動で上がる ----

    async autoComplete() {
        const game = this.game;
        if (!game || this.locked) return;
        const commands = autoCompleteCommands(game);
        if (!commands.length) return;
        this.locked = true;
        this.updateActions();
        const step = Motion.ms(AUTO_STEP_MS);
        const token = this.dealToken;
        for (let i = 0; i < commands.length; i++) {
            // タイトルへ戻ったり配り直したりしたら止める（配置を選ぶ間は、前の盤が this.game に残る）
            if (this.game !== game || this.dealToken !== token || this.els.game.hidden) break;
            this.play(commands[i], { quiet: !step || i % 3 !== 0 });
            if (step) await wait(step);
        }
        if (this.dealToken !== token) return; // 配り直しの側が、操作を受けるかを決める
        this.locked = false;
        this.updateActions();
    }

    // ---- 上がり ----

    finish() {
        const s = this.session;
        this.stopTimer();
        s.done = true;
        const moves = this.game.commands.length;
        const ms = Math.round(s.elapsed);
        let best = {};
        // 結果が付いたあとのやり直しは、記録に入れない
        const score = s.vegas ? vegasScore(this.game) : null;
        if (!s.recorded) this.freshStats();
        if (s.recorded) {
            if (s.mode !== 'daily') saveResume('save', null);
        } else if (s.mode === 'daily') {
            recordDaily(this.stats, s.dailyKey, s.draw, { moves, ms });
            save('daily', withDailyEntry(load('daily'), s.dailyKey, s.draw, { seed: s.seed, done: { moves, ms, hints: s.hints } }));
            recordResult({ game: GAME, id: dailyResultId(s.dailyKey, s.draw), outcome: 'win' });
        } else {
            const { won } = this.game;
            best = s.vegas
                ? recordVegas(this.stats, s.draw, { won, score, moves, ms, hints: s.hints })
                : recordGame(this.stats, s.draw, { won: true, moves, ms, hints: s.hints, open: s.open, decks: s.decks });
            saveResume('save', null);
            recordResult({ game: GAME, id: `${GAME}-${s.seed}-${s.draw}${s.open ? '-open' : ''}${s.decks === 2 ? '-2deck' : ''}${s.vegas ? '-vegas' : ''}`, outcome: won ? 'win' : 'loss' });
        }
        if (!s.recorded) this.keepStats();
        music.play(this.game.won ? 'win' : 'place');
        this.updateActions();
        const vegas = s.vegas ? { score, total: vegasRow(this.stats, s.draw).points, won: this.game.won } : null;
        this.cancelResult = Motion.afterIdle(() => this.showResult({ daily: s.mode === 'daily' ? s.dailyKey : null, draw: s.draw, moves, ms, hints: s.hints, best, open: s.open, decks: s.decks, vegas }), 600);
    }

    showResult({ daily, draw, moves, ms, hints, best, open = false, decks = 1, vegas = null }) {
        const { resultTitle, resultSub, resultList, resultBest, again, result } = this.els;
        resultTitle.textContent = vegas && !vegas.won ? 'ここまで' : '上がり！';
        const streak = daily ? dailyStreak(this.stats, daily) : 0;
        resultSub.textContent = daily ? `今日の問題 ${dateLabel(daily)}・${draw}枚めくり${streak > 1 ? `・${streak}日連続` : ''}` : drawName(draw, open, decks, Boolean(vegas));
        const rows = [['手数', `${moves}手`], ['タイム', formatTime(ms)], ['ヒント', hints ? `${hints}回` : 'なし']];
        if (vegas) rows.unshift(['点', points(vegas.score)], ['累計', points(vegas.total)]);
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
            const sim = createGame({ seed: s.seed, draw: s.draw, decks: s.decks });
            for (const command of this.game.commands) {
                lines.push(commandText(sim, command));
                applyCommand(sim, command);
            }
        }
        this.els.log.innerHTML = lines.map(line => `<li>${line}</li>`).join('');
        // 全部見せる：山札とめくった札の並びも見せる
        const showStock = Boolean(this.game && s?.open);
        this.els.stockOrder.hidden = !showStock;
        if (showStock) {
            const next = [...this.game.stock].reverse().map(shortName).join(' ') || 'なし';
            const later = this.game.waste.map(shortName).join(' ') || 'なし';
            this.els.stockOrder.textContent = `山札（次にめくる順）：${next}\nめくった札（戻すとこの順）：${later}`;
        }
        this.els.restart.disabled = !this.game || Boolean(s?.vegas && !s.done);
        this.els.restart.textContent = s?.vegas && !s.done ? 'ベガスはやり直せません' : '最初からやり直す';
        // オンラインでは、やり直す・新しいゲームを出さない
        this.els.restart.hidden = this.isOnline;
        this.els.newGame.hidden = this.isOnline;
        this.els.menuDialog.showModal();
        this.els.log.scrollTop = this.els.log.scrollHeight;
    }

    closeDialogs() {
        document.querySelectorAll('dialog[open]').forEach(dialog => dialog.close());
    }

    // action：{ label, run }。知らせを出している間だけ押せるボタンを付ける
    toast(text, ms = 2800, action = null) {
        const { toast } = this.els;
        toast.textContent = text;
        if (action) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'toast-action';
            button.textContent = action.label;
            button.addEventListener('click', action.run);
            toast.append(button);
        }
        toast.classList.toggle('has-action', Boolean(action));
        toast.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => this.hideToast(), ms);
    }

    hideToast() {
        clearTimeout(this.toastTimer);
        this.els.toast.classList.remove('show', 'has-action');
    }

    bind() {
        const { els } = this;
        els.draw.addEventListener('click', event => {
            const button = event.target.closest('button[data-draw]');
            if (!button) return;
            this.settings.draw = normalizeDraw(button.dataset.draw);
            save('settings', this.settings);
            music.play('select');
            this.refreshTitle();
        });
        els.decks.addEventListener('click', event => {
            const button = event.target.closest('button[data-decks]');
            if (!button) return;
            this.settings.decks = normalizeDecks(button.dataset.decks);
            save('settings', this.settings);
            music.play('select');
            this.refreshTitle();
        });
        els.vegas.addEventListener('click', event => {
            const button = event.target.closest('button[data-vegas]');
            if (!button) return;
            this.settings.vegas = button.dataset.vegas === 'on';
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
        els.open.addEventListener('click', () => {
            this.settings.open = !this.settings.open;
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
        // 窓の開け閉めで、時間を止める・進める（要望の窓は後から足されるので、body を見張る）
        new MutationObserver(() => this.syncPause()).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['open'] });

        els.board.addEventListener('pointerdown', event => this.onPointerDown(event));
        els.board.addEventListener('pointermove', event => this.onPointerMove(event));
        els.board.addEventListener('pointerup', event => this.onPointerUp(event));
        els.board.addEventListener('pointercancel', event => this.onPointerUp(event, true));

        els.undo.addEventListener('click', () => this.undoMove());
        els.hint.addEventListener('click', () => this.showHint());
        els.auto.addEventListener('click', () => this.autoComplete());
        els.finishVegas.addEventListener('click', event => this.confirmTwice(els.finishVegas, event, true, '点を決める？', () => this.finish()));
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
            } else if (!els.game.hidden && this.game?.commands.length && !this.game.won && !document.querySelector('dialog[open]')) {
                this.startTimer();
            }
        });
        window.addEventListener('pagehide', () => this.persist());
    }
}
