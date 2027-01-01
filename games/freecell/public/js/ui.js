/**
 * フリーセルの画面
 *
 * 札は52枚の要素を作り置きし、局面から決まる位置へ transform で動かす（動きは CSS の transition）
 * 操作はすべて play() から game.js の applyCommand に通す。途中経過は、操作のたびに端末へ保存する
 * オンライン（同じ配牌で競う）：配られた問題を beginOnline で出す。記録・保存・ヒント・元に戻す・やり直しは使わない。操作のたびに race.changed()
 */

import {
    createGame, applyCommand, replay, undo, cardsAt, moveError, tapCommand, legalCommands, runLength, normalizeNumber,
    suitOf, cardOf, cellsOf, EIGHT_CELLS, variantId, variantLabel, DEFAULT_VARIANT, COLUMNS, CELLS, SUITS, CARDS, MAX_NUMBER
} from './game.js';
import { variantDeals, dealNumber } from './variant-deals.js';
import { solvableCandidates } from './solver.js';
import { suggest, commandText } from './hint.js';
import { jstDateKey, dateLabel, dailyBaseSeed, dailyResultId, dailyStatus } from './daily.js';
import { normalizeStats, recordGame, recordDaily, rowOf, dailyStreak, formatTime } from './stats.js';
import { load, save, saveResume } from './storage.js';
import { symbolsSvg, suitIcon, createCardElement, cardHtml } from './art.js';
import { renderHelpPictures } from './help-pictures.js';
import { music } from './music.js';
import * as Motion from './motion/motion.js';
import { recordResult } from './netplay/user-stats.js';
import { createSeed } from './random.js';

const GAME = 'freecell';
const DRAG_START = 6; // これより動いたら、タップではなくドラッグ
const MOVE_MS = 200; // 札の動きの長さ（style.css の transition と合わせる）
const AUTO_DELAY_MS = 150; // 自動で上がる札が動き出すまでの間
const AUTO_STEP_MS = 80; // 自動で上がる札の、1枚ごとの間
const HINT_LIMIT_MS = 1500; // ヒントを探す時間の上限

const CONFIRM_GUARD_MS = 450; // 二度押しの確かめで、続けざまの2回目を受け付けない間
const CONFIRM_MS = 4000; // 確かめの表示を戻すまで

const $ = (id) => document.getElementById(id);
const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));
const randomNumber = () => 1 + Math.floor(Math.random() * MAX_NUMBER);
// 設定・保存から遊び方を読む（ない項目は、今までの決まり）
const pickVariant = (raw) => (raw?.eightOff === true ? { sameSuit: true, cells: EIGHT_CELLS, eightOff: true } : { sameSuit: raw?.sameSuit === true, cells: cellsOf(raw?.cells) });

// 自由に遊んだ対局の「もう一度」は、始めたときの設定で始める（タイトルの選びは変えない）
function startSame(ui) {
    const used = load('start');
    if (!used) return ui.startFree();
    const chosen = ui.settings;
    ui.settings = { ...chosen, ...pickVariant(used), eightOff: used.eightOff === true, solvable: used.solvable !== false };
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
            number: $('number'), numberNote: $('number-note'), solvable: $('solvable'), start: $('start'), resume: $('resume'),
            daily: $('daily'), dailyNote: $('daily-note'), record: $('record'),
            modeLabel: $('mode-label'), moves: $('moves'), time: $('time'),
            undo: $('undo'), hint: $('hint'), menu: $('menu'),
            menuDialog: $('menu-dialog'), log: $('log'), restart: $('restart'), newGame: $('new-game'),
            result: $('result'), resultTitle: $('result-title'), resultSub: $('result-sub'), resultList: $('result-list'), resultBest: $('result-best'), again: $('again'),
            help: $('help'), toast: $('toast')
        };
        const saved = load('settings');
        // エイト・オフを選んでも、ほかの重ね方で使うフリーセルの数は残す
        this.settings = { solvable: saved?.solvable !== false, sameSuit: saved?.sameSuit === true, cells: cellsOf(saved?.cells), eightOff: saved?.eightOff === true };
        this.stats = normalizeStats(load('stats'));
        this.game = null;
        this.session = null; // { mode: 'free' | 'daily' | 'online', number, elapsed, hints, done, ... }
        this.race = null; // オンラインの対戦の進め方（solo-race-kit の SoloRaceSession。online.js が渡す）
        this.onlineLeave = null; // オンラインの対戦中の「ホーム」（online.js が決める。確認してから部屋を出る）
        this.metrics = null;
        this.where = null; // 札ごとの位置と場所（render が作る）
        this.press = null;
        this.locked = false; // 問題を選ぶ間・ヒントを探す間は、操作を受けない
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

    // ---- 場の部品 ----

    buildBoard() {
        const { board } = this.els;
        this.slots = {};
        const places = [
            ...Array.from({ length: EIGHT_CELLS }, (_, i) => `c${i}`),
            ...Array.from({ length: SUITS }, (_, i) => `f${i}`),
            ...Array.from({ length: COLUMNS }, (_, i) => `t${i}`)
        ];
        for (const place of places) {
            const slot = document.createElement('div');
            slot.className = 'slot';
            slot.dataset.place = place;
            if (place[0] === 'f') slot.innerHTML = suitIcon(Number(place[1]));
            board.append(slot);
            this.slots[place] = slot;
        }
        this.cardEls = Array.from({ length: CARDS }, (_, card) => {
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

    // 場の大きさから、札の大きさと置き場所を決める（上の段は、左の4つがフリーセル、右の4つが組札）
    // エイト・オフは置き場が8つなので、上の段を置き場、その下の段の右を組札にする
    measure() {
        const { board } = this.els;
        const W = board.clientWidth;
        const H = board.clientHeight;
        if (!W || !H) return;
        const gap = W < 430 ? 3 : 6;
        const eight = this.game?.eightOff === true;
        let cw = Math.floor((W - gap * (COLUMNS - 1)) / COLUMNS);
        let ch = Math.round(cw * 1.42);
        // 高さが足りない画面では、札を小さくする
        const maxCh = Math.floor(H * (eight ? 0.17 : 0.2));
        if (ch > maxCh) {
            ch = maxCh;
            cw = Math.round(ch / 1.42);
        }
        const left = Math.floor((W - (cw * COLUMNS + gap * (COLUMNS - 1))) / 2);
        const colX = (i) => left + i * (cw + gap);
        const foundY = eight ? ch + gap : 0;
        this.metrics = { W, H, cw, ch, gap, colX, foundY, tableauY: foundY + ch + Math.max(8, Math.round(ch * 0.16)) };
        board.style.setProperty('--cw', `${cw}px`);
        board.style.setProperty('--ch', `${ch}px`);
        const put = (place, x, y) => { this.slots[place].style.transform = `translate(${x}px, ${y}px)`; };
        for (let i = 0; i < EIGHT_CELLS; i++) put(`c${i}`, colX(i), 0);
        for (let i = 0; i < SUITS; i++) put(`f${i}`, colX(CELLS + i), foundY);
        for (let i = 0; i < COLUMNS; i++) put(`t${i}`, colX(i), this.metrics.tableauY);
    }

    // 局面から、札ごとの位置を決める
    positions(game) {
        const { ch, colX, foundY, tableauY, H } = this.metrics;
        const out = new Array(CARDS);
        game.cells.forEach((card, i) => {
            if (card >= 0) out[card] = { x: colX(i), y: 0, z: 0, place: `c${i}`, index: 0 };
        });
        game.found.forEach((count, suit) => {
            for (let rank = 0; rank < count; rank++) out[cardOf(suit, rank)] = { x: colX(CELLS + suit), y: foundY, z: rank, place: `f${suit}`, index: rank };
        });
        const room = H - tableauY - ch;
        game.cols.forEach((col, i) => {
            // 長い列は、重なりを詰めて場に収める（ランクとスートが読める幅は残す）
            let step = Math.round(ch * 0.38);
            if (col.length > 1 && (col.length - 1) * step > room) step = Math.max(ch * 0.2, room / (col.length - 1));
            col.forEach((card, index) => {
                out[card] = { x: colX(i), y: Math.round(tableauY + index * step), z: index, place: `t${i}`, index };
            });
        });
        return out;
    }

    // delays：札ごとの、動き出すまでの間（ミリ秒。自動で上がる札・配るとき）
    render(instant = false, delays = null) {
        const game = this.game;
        if (!game || !this.metrics) return;
        const next = this.positions(game);
        const before = this.where;
        const animate = !instant && Motion.enabled();
        this.cardEls.forEach((el, card) => {
            const p = next[card];
            el.hidden = false;
            el.classList.remove('dragging');
            if (instant) el.classList.add('no-anim');
            const moved = !before || !before[card] || before[card].x !== p.x || before[card].y !== p.y;
            const delay = animate ? delays?.[card] ?? 0 : 0;
            el.style.transitionDelay = delay ? `${delay}ms` : '';
            el.style.transform = `translate(${p.x}px, ${p.y}px)`;
            if (moved && animate) {
                // 動いている間は、ほかの札の上を通す
                el.style.zIndex = String(1000 + p.z);
                setTimeout(() => {
                    if (this.where?.[card] === p) el.style.zIndex = String(p.z);
                }, MOVE_MS + 30 + delay);
            } else {
                el.style.zIndex = String(p.z);
            }
        });
        if (instant) {
            void this.els.board.offsetWidth;
            this.cardEls.forEach(el => el.classList.remove('no-anim'));
        }
        this.where = next;
        this.updateInfo();
        this.updateActions();
    }

    // ---- 画面の切り替え ----

    showTitle() {
        this.paused = false;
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
        if (!raw || normalizeNumber(raw.number) === null || !Array.isArray(raw.commands)) return null;
        return raw;
    }

    refreshTitle() {
        this.disarm();
        this.els.solvable.setAttribute('aria-checked', String(this.settings.solvable));
        const { eightOff } = this.settings;
        for (const [group, value] of [['suit-rule', eightOff ? 'eight' : this.settings.sameSuit ? 'suit' : 'color'], ['cell-count', eightOff ? '' : String(this.settings.cells)]]) {
            $(group).querySelectorAll('button').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.value === value)));
        }
        $('cell-count').querySelectorAll('button').forEach(button => { button.disabled = eightOff; });
        const variant = variantId(this.settings);
        $('number-note').textContent = variant === DEFAULT_VARIANT ? '1〜1000000。空なら、おまかせで選びます'
            : eightOff ? '置き場は8つ。番号は確かめずに配ります' : '番号を入れると、解けるか確かめずに配ります';
        this.els.resume.hidden = !this.freeSave();
        this.els.start.className = this.els.resume.hidden ? 'btn primary' : 'btn secondary'; // 途中の対局があるときは「続きから」が主
        const key = jstDateKey();
        const { status, entry } = dailyStatus(load('daily'), key);
        const note = { new: '', playing: '・途中', done: entry?.done ? `・済 ${formatTime(entry.done.ms)}` : '' }[status];
        this.els.dailyNote.textContent = `${dateLabel(key)}${note}`;
        const row = rowOf(this.stats, variant);
        const parts = variant !== DEFAULT_VARIANT && row.played ? [variantLabel(this.settings)] : [];
        if (row.played) parts.push(`${row.won}勝（${row.played}回）`);
        if (row.bestMoves) parts.push(`最少 ${row.bestMoves}手`);
        if (row.bestMs) parts.push(`最短 ${formatTime(row.bestMs)}`);
        const streak = dailyStreak(this.stats, key);
        if (streak > 1) parts.push(`今日の問題 ${streak}日連続`);
        this.els.record.textContent = parts.join('・');
    }

    setBusy(text) {
        this.els.busy.hidden = !text;
        if (text) this.els.busyText.textContent = text;
    }

    setNumberError(invalid) {
        this.els.number.classList.toggle('invalid', invalid);
        this.els.numberNote.classList.toggle('invalid', invalid);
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

    // 解ける問題を探す（1つ調べるたびに描画へ戻る）。途中でやめたら null
    async pickSolvable(base) {
        const token = ++this.dealToken;
        this.locked = true;
        this.setBusy('問題を選んでいます…');
        await wait(30);
        let number = null;
        let first = null;
        for (const candidate of solvableCandidates(base)) {
            first ??= candidate.number;
            if (candidate.solved) number = candidate.number;
            else await wait(0);
            if (token !== this.dealToken) return null;
        }
        this.setBusy(null);
        this.locked = false;
        return number ?? first;
    }

    // その途中の対戦をやめると、負けに数えるか
    forfeits(raw = this.freeSave()) {
        return Boolean(raw && !raw.recorded && (raw.commands.length || raw.moved));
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
        if (!this.forfeits(raw)) return;
        this.freshStats();
        recordGame(this.stats, { won: false, variant: variantId(pickVariant(raw)) });
        this.keepStats();
        recordResult({ game: GAME, id: `${GAME}-${raw.number}-${raw.started ?? 0}`, outcome: 'loss' });
    }

    hideCards() {
        this.game = null;
        this.session = null;
        this.where = null;
        this.cardEls.forEach(el => { el.hidden = true; });
        this.updateInfo();
        this.updateActions();
    }

    // 新しいゲーム。chosen：番号を選んだとき（null なら、おまかせ）
    async startFree(chosen = null) {
        save('start', this.settings);
        this.closeDialogs();
        this.cancelResult?.();
        this.paused = false;
        this.persist();
        this.stopTimer();
        this.hideCards();
        this.showGame();
        const variant = pickVariant(this.settings);
        const id = variantId(variant);
        let number = chosen;
        // 遊び方を変えたときは、上がれると確かめた番号の一覧から配る（待たせない）
        if (number === null && !this.settings.solvable) number = randomNumber();
        if (number === null) number = id === DEFAULT_VARIANT || !variantDeals(id).length ? await this.pickSolvable(createSeed()) : dealNumber(id, createSeed());
        if (number === null) return;
        // 途中の対局は、次の問題が決まって始まる直前に消す（選んでいる間にやめれば残る）
        this.abandonFreeSave();
        this.begin({ mode: 'free', number, ...variant, started: Date.now(), elapsed: 0, hints: 0 }, [], true);
    }

    // タイトルの「ゲーム開始」：番号が入っていれば、その番号で始める
    // 番号の誤りは先に知らせる。途中の対局があれば2回押しで、番号の欄は始めるときに空にする
    startFromTitle(event) {
        const text = this.els.number.value.trim();
        const number = text ? normalizeNumber(text) : null;
        if (text && number === null) {
            this.disarm();
            this.setNumberError(true);
            music.play('error');
            return this.toast(`番号は 1〜${MAX_NUMBER} で入れてください`);
        }
        this.confirmTwice(this.els.start, event, this.hasUnfinished(), 'やめて新しく？', () => {
            this.els.number.value = '';
            this.startFree(number);
        });
    }

    resumeFree() {
        const raw = this.freeSave();
        if (!raw) return this.refreshTitle();
        this.showGame();
        this.begin({ mode: 'free', number: raw.number, ...pickVariant(raw), started: raw.started ?? 0, elapsed: Number(raw.elapsed) || 0, hints: Number(raw.hints) || 0, recorded: raw.recorded === true, moved: raw.moved === true }, raw.commands, false);
    }

    async startDaily() {
        const key = jstDateKey();
        const { status, entry } = dailyStatus(load('daily'), key);
        if (status === 'done') {
            return this.showResult({ daily: key, number: entry.number, moves: entry.done.moves, ms: entry.done.ms, hints: entry.done.hints ?? 0, best: {} });
        }
        this.persist();
        this.stopTimer();
        this.hideCards();
        this.showGame();
        if (status === 'playing') {
            return this.begin({ mode: 'daily', dailyKey: key, number: entry.number, elapsed: Number(entry.elapsed) || 0, hints: Number(entry.hints) || 0 }, entry.commands, false);
        }
        const number = await this.pickSolvable(dailyBaseSeed(key));
        if (number === null) return;
        this.begin({ mode: 'daily', dailyKey: key, number, elapsed: 0, hints: 0 }, [], true);
    }

    begin(session, commands, deal) {
        let game;
        try {
            game = replay({ number: session.number, ...pickVariant(session), commands });
        } catch {
            // 保存が壊れていたら、同じ問題の最初から
            game = createGame({ number: session.number, ...pickVariant(session) });
        }
        this.session = { ...session, done: game.won };
        this.game = game;
        this.clearHint();
        this.where = null;
        const label = variantLabel(pickVariant(session));
        this.els.modeLabel.textContent = session.mode === 'daily' ? `今日の問題 ${dateLabel(session.dailyKey)}` : label ? `#${session.number}・${label}` : `問題 #${session.number}`;
        this.showCells(game);
        this.showDeal(game, deal);
        this.persist();
        if (commands.length && !game.won) this.startTimer();
    }

    // 使わないフリーセルの枠は出さない。段の数が変わるので、置き場所も決め直す
    showCells(game) {
        for (let i = 0; i < EIGHT_CELLS; i++) this.slots[`c${i}`].hidden = i >= game.cells.length;
        $('cells-label').textContent = game.eightOff ? '置き場（上の段）' : 'フリーセル';
        $('found-label').textContent = game.eightOff ? '組札（下の段）' : '組札';
        this.measure();
    }

    // 局面を出す。deal なら、上の段のまん中に重ねてから、左の列から順に配る
    showDeal(game, deal) {
        if (deal && Motion.enabled()) {
            const { colX, cw, gap } = this.metrics;
            const x = Math.round(colX(CELLS) - (cw + gap) / 2);
            const delays = new Array(CARDS).fill(0);
            this.cardEls.forEach((el, card) => {
                el.hidden = false;
                el.classList.add('no-anim');
                el.style.transitionDelay = '';
                el.style.transform = `translate(${x}px, 0px)`;
            });
            game.cols.forEach((col, i) => col.forEach((card, row) => { delays[card] = (row * COLUMNS + i) * 7; }));
            void this.els.board.offsetWidth;
            this.cardEls.forEach(el => el.classList.remove('no-anim'));
            music.play('shuffle');
            requestAnimationFrame(() => this.render(false, delays));
        } else {
            this.render(true);
        }
    }

    // オンライン：配られた問題の配牌を出す（成績・保存には数えない。記録は race が送る）。再読み込みで続くときは、手が進んだ局面で来る
    beginOnline(game, race) {
        this.closeDialogs();
        this.cancelResult?.();
        this.dealToken++;
        this.setBusy(null);
        this.locked = false;
        this.stopTimer();
        this.race = race;
        this.session = { mode: 'online', online: true, number: game.number, sameSuit: game.sameSuit, cells: game.cells.length, eightOff: game.eightOff === true, elapsed: 0, hints: 0, done: game.won };
        this.game = game;
        this.clearHint();
        this.where = null;
        this.showGame();
        const label = variantLabel({ sameSuit: game.sameSuit, cells: game.cells.length, eightOff: game.eightOff });
        this.els.modeLabel.textContent = label ? `オンライン・${label}` : `オンライン・問題 #${game.number}`;
        this.showCells(game);
        this.showDeal(game, !game.commands.length);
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
        const variant = variantId(pickVariant(s)) === DEFAULT_VARIANT ? null : pickVariant(s);
        const entry = { number: s.number, ...variant, commands: this.game.commands, elapsed: Math.round(s.elapsed), hints: s.hints, ...(s.recorded && { recorded: true }), ...(s.moved && { moved: true }) };
        if (s.mode === 'daily') save('daily', { key: s.dailyKey, ...entry });
        else saveResume('save', { ...entry, started: s.started });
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
        const autos = result.events.filter(event => event.type === 'auto');
        if (!quiet && !won) music.play(autos.length || result.events[0].to[0] === 'f' ? 'gain' : 'place');
        // 自動で上がる札は、動かした札のあとから、1枚ずつ順に動かす
        const delays = {};
        autos.forEach((auto, i) => { delays[auto.card] = AUTO_DELAY_MS + i * AUTO_STEP_MS; });
        this.render(false, delays);
        if (this.isOnline) {
            // 結果は対戦の終わりに順位の窓で出す。上がったら（動かせる手がなくなったら）、race が確定を送る
            const stuck = !won && !legalCommands(game).length;
            if (won || stuck) {
                this.stopTimer();
                this.session.done = true;
                if (won) music.play('win');
                this.toast(won ? '上がりました！ ほかの人を待っています' : '動かせる手がありません。ほかの人を待っています', 4200);
            }
            this.race?.changed();
            this.updateActions();
        } else if (won) this.finish(autos.length ? AUTO_DELAY_MS + autos.length * AUTO_STEP_MS : 0);
        else {
            this.persist();
            if (!quiet && !legalCommands(game).length) this.toast('動かせる手がありません。元に戻してください', 4200);
        }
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
        this.stopTimer();
        if (s.done) {
            // 上がったあとのやり直しは、記録に入れない新しい回として始める
            this.begin({ ...s, started: Date.now(), elapsed: 0, hints: 0, recorded: true, moved: false }, [], true);
            return;
        }
        // 結果が付く前のやり直しは、同じ1回の続き（手を動かしていれば、やめたときに負けに数える）
        if (this.game.commands.length) s.moved = true;
        this.begin({ ...s, elapsed: 0 }, [], true);
    }

    shake(cards) {
        music.play('error');
        const els = cards.map(card => this.cardEls[card]);
        els.forEach(el => el.classList.add('shake'));
        setTimeout(() => els.forEach(el => el.classList.remove('shake')), 300);
    }

    // 札を押した・つまんだときに、どこから何枚を動かすことになるか（動かせない札は { blocked: true }）
    grab(card) {
        const p = this.where?.[card];
        if (!p || p.place[0] === 'f') return null;
        if (p.place[0] === 'c') return { from: p.place, count: 1 };
        const col = this.game.cols[Number(p.place.slice(1))];
        const count = col.length - p.index;
        return runLength(col, this.game.sameSuit) < count ? { blocked: true } : { from: p.place, count };
    }

    onPointerDown(event) {
        if (this.press || this.locked || !this.game || this.game.won || event.button > 0) return;
        const cardEl = event.target.closest('.card');
        if (!cardEl) return;
        const card = Number(cardEl.dataset.card);
        const grabbed = this.grab(card);
        if (!grabbed) return;
        event.preventDefault();
        if (grabbed.blocked) {
            this.toast(`まとめて動かせるのは、${this.game.sameSuit ? '同じマークで' : '色が違って'}数字が1つ小さい順に重なった札だけです`);
            return this.shake([card]);
        }
        this.press = { ...grabbed, id: event.pointerId, x: event.clientX, y: event.clientY, dragging: false, cards: cardsAt(this.game, grabbed.from, grabbed.count) };
        try {
            this.els.board.setPointerCapture(event.pointerId);
        } catch {
            // つかめなくても、押した・離したは届く
        }
    }

    onPointerMove(event) {
        const press = this.press;
        if (!press || press.id !== event.pointerId) return;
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
        if (!press.dragging) {
            const command = tapCommand(this.game, press.from, press.count);
            if (command && this.play(command)) return;
            this.shake(press.cards);
            const limit = this.limitError(press);
            if (limit) this.toast(limit);
            return;
        }
        const lead = this.where[press.cards[0]];
        const target = this.dropTarget(press, lead.x + event.clientX - press.x, lead.y + event.clientY - press.y);
        if (target.command && this.play(target.command)) return;
        if (target.error) {
            music.play('error');
            this.toast(target.error);
        }
        this.render();
    }

    // 枚数が多すぎて動かせないだけなら、その理由（そうでなければ null）
    limitError(press) {
        if (press.count < 2) return null;
        for (let j = 0; j < COLUMNS; j++) {
            const error = moveError(this.game, { from: press.from, to: `t${j}`, count: press.count });
            if (error?.startsWith('まとめて')) return error;
        }
        return null;
    }

    // つまんだ札（先頭の左上が x, y）を離した場所から、置き先を決める。重なりが大きい順に、置ける場所を選ぶ
    dropTarget(press, x, y) {
        const { cw, ch, colX, foundY, tableauY, H } = this.metrics;
        const overlap = (l, t, r, b) => Math.max(0, Math.min(x + cw, r) - Math.max(x, l)) * Math.max(0, Math.min(y + ch, b) - Math.max(y, t));
        const candidates = [];
        for (let j = 0; j < COLUMNS; j++) {
            if (`t${j}` !== press.from) candidates.push({ to: `t${j}`, area: overlap(colX(j), tableauY - 4, colX(j) + cw, H) });
        }
        if (press.count === 1) {
            for (let i = 0; i < this.game.cells.length; i++) {
                // 埋まっているフリーセルの上で離したら、空いているフリーセルへ
                if (press.from[0] !== 'c') candidates.push({ to: this.game.cells[i] < 0 ? `c${i}` : 'c', area: overlap(colX(i), 0, colX(i) + cw, ch) });
            }
            let area = 0;
            for (let suit = 0; suit < SUITS; suit++) area = Math.max(area, overlap(colX(CELLS + suit), foundY, colX(CELLS + suit) + cw, foundY + ch));
            candidates.push({ to: 'f', area });
        }
        const hit = candidates.filter(c => c.area > 0).sort((a, b) => b.area - a.area);
        let firstError = null;
        for (const { to } of hit) {
            const command = { type: 'move', from: press.from, to, count: press.count };
            const error = moveError(this.game, command);
            if (!error) return { command, error: null };
            firstError ??= error;
        }
        return { command: null, error: firstError };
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
        if (!game || game.won || this.locked || this.isOnline) return;
        this.clearHint();
        this.locked = true;
        this.updateActions();
        await wait(20);
        const hint = suggest(game, { deadline: Date.now() + HINT_LIMIT_MS });
        this.locked = false;
        this.updateActions();
        if (this.game !== game) return;
        this.session.hints++;
        this.persist();
        music.play('select');
        if (hint.kind === 'dead') {
            const back = hint.undo ? `${hint.undo}手 戻すと、上がれる局面に戻ります` : '最初からやり直すか、新しいゲームを始めてください';
            return this.toast(`ここからは上がれません。${back}`, 4200);
        }
        if (!hint.command) return this.toast('動かせる手がありません。元に戻してください', 4200);
        this.markCommand(hint.command);
        this.toast(`${commandText(game, hint.command)}${hint.kind === 'guess' ? '（上がれるかは分かりません）' : ''}`);
    }

    markCommand(command) {
        const game = this.game;
        const cards = cardsAt(game, command.from, command.count);
        cards.forEach(card => this.mark(this.cardEls[card]));
        if (command.to[0] === 'f') {
            const suit = suitOf(cards[0]);
            const count = game.found[suit];
            this.mark(count ? this.cardEls[cardOf(suit, count - 1)] : this.slots[`f${suit}`]);
            return;
        }
        if (command.to[0] === 'c') return this.mark(this.slots[command.to]);
        const col = game.cols[Number(command.to.slice(1))];
        this.mark(col.length ? this.cardEls[col[col.length - 1]] : this.slots[command.to]);
    }

    // ---- 上がり ----

    finish(delay = 0) {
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
            recordDaily(this.stats, s.dailyKey, { moves, ms });
            save('daily', { key: s.dailyKey, number: s.number, done: { moves, ms, hints: s.hints } });
            recordResult({ game: GAME, id: dailyResultId(s.dailyKey), outcome: 'win' });
        } else {
            best = recordGame(this.stats, { won: true, moves, ms, hints: s.hints, variant: variantId(pickVariant(s)) });
            saveResume('save', null);
            recordResult({ game: GAME, id: `${GAME}-${s.number}-${s.started ?? 0}`, outcome: 'win' });
        }
        if (!s.recorded) this.keepStats();
        music.play('win');
        this.updateActions();
        this.cancelResult = Motion.afterIdle(() => this.showResult({ daily: s.mode === 'daily' ? s.dailyKey : null, number: s.number, variant: variantLabel(pickVariant(s)), moves, ms, hints: s.hints, best }), 600 + Motion.ms(delay));
    }

    showResult({ daily, number, variant = '', moves, ms, hints, best }) {
        const { resultTitle, resultSub, resultList, resultBest, again, result } = this.els;
        resultTitle.textContent = '上がり！';
        const streak = daily ? dailyStreak(this.stats, daily) : 0;
        resultSub.textContent = daily ? `今日の問題 ${dateLabel(daily)}${streak > 1 ? `・${streak}日連続` : ''}` : `問題 #${number}${variant && `・${variant}`}`;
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
            const sim = createGame({ number: s.number, ...pickVariant(s) });
            for (const command of this.game.commands) {
                const text = commandText(sim, command);
                const autos = applyCommand(sim, command).events?.filter(event => event.type === 'auto').length ?? 0;
                lines.push(autos ? `${text}（${autos}枚が自動で組札へ）` : text);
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
        els.number.addEventListener('input', () => {
            this.disarm();
            this.setNumberError(false);
        });
        els.number.addEventListener('keydown', event => {
            if (event.key === 'Enter' && !event.repeat) this.startFromTitle(event);
        });
        els.solvable.addEventListener('click', () => {
            this.settings.solvable = !this.settings.solvable;
            save('settings', this.settings);
            music.play('select');
            this.refreshTitle();
        });
        const choose = {
            'suit-rule': (value) => Object.assign(this.settings, { eightOff: value === 'eight', sameSuit: value === 'suit' }),
            'cell-count': (value) => { this.settings.cells = Number(value); }
        };
        for (const [group, apply] of Object.entries(choose)) {
            $(group).addEventListener('click', event => {
                const button = event.target.closest('button');
                if (!button) return;
                apply(button.dataset.value);
                save('settings', this.settings);
                music.play('select');
                this.refreshTitle();
            });
        }
        els.start.addEventListener('click', event => this.startFromTitle(event));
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
