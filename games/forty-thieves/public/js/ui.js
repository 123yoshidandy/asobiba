/**
 * フォーティーシーブズの画面
 *
 * 札は104枚の要素を作り置きし、局面から決まる位置へ transform で動かす（動きは CSS の transition）
 * 操作はすべて play() から game.js の applyCommand に通す。途中経過は、操作のたびに端末へ保存する
 * オンライン（同じ配牌で競う）：配られたシードの配牌を beginOnline で出す。記録・保存・ヒント・元に戻す・やり直しは使わない。操作のたびに race.changed()
 * 盤：上の段は左から山札・捨て札・8つの組札（10列に合わせて並べる）。下に場の10列
 */

import {
    createGame, applyCommand, replay, undo, topCard, moveError, foundError, foundationFor, drawError, tapCommand, legalCommands,
    cardOf, foundationCount, foundationSuit, normalizeRule, RULE_IDS, PILES, CARDS, FOUNDATIONS
} from './game.js';
import { solvableCandidates, isDeadEnd } from './solver.js';
import { suggest, commandText } from './hint.js';
import { jstDateKey, dateLabel, dailyBaseSeed, dailyResultId, dailyStatus, withDailyEntry } from './daily.js';
import { normalizeStats, recordGame, recordDaily, dailyStreak, formatTime } from './stats.js';
import { load, save, saveResume } from './storage.js';
import { symbolsSvg, suitIcon, createCardElement, cardHtml } from './art.js';
import { renderHelpPictures } from './help-pictures.js';
import { music } from './music.js';
import { createSeed } from './random.js';
import * as Motion from './motion/motion.js';
import { recordResult } from './netplay/user-stats.js';

const GAME = 'forty-thieves';
const DRAG_START = 6; // これより動いたら、タップではなくドラッグ
const DEAL_STAGGER_MS = 32; // 配り始めるとき、列ごとにずらす時間
const STOCK_COL = 0; // 上の段の置き場（左から山札・捨て札・組札8つ）
const WASTE_COL = 1;
const FOUND_COL = 2;

const CONFIRM_GUARD_MS = 450; // 二度押しの確かめで、続けざまの2回目を受け付けない間
const CONFIRM_MS = 4000; // 確かめの表示を戻すまで

const $ = (id) => document.getElementById(id);
const modeName = (rule) => (rule === 'streets' ? 'ストリーツ' : 'フォーティーシーブズ');
// 成績を送るときの id（重ね方が違えば別の対局）
const resultId = (seed, rule) => `${GAME}-${seed}${rule === 'streets' ? '-streets' : ''}`;
const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));

// 自由に遊んだ対局の「もう一度」は、始めたときの設定で始める（タイトルの選びは変えない）
function startSame(ui) {
    const used = load('start');
    if (!used) return ui.startFree();
    const chosen = ui.settings;
    ui.settings = { ...chosen, solvable: used.solvable !== false, rule: normalizeRule(used.rule) };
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
            solvable: $('solvable'),
            start: $('start'), resume: $('resume'), daily: $('daily'), dailyNote: $('daily-note'), record: $('record'),
            modeLabel: $('mode-label'), moves: $('moves'), time: $('time'), found: $('found'),
            undo: $('undo'), hint: $('hint'), draw: $('draw'), drawLabel: $('draw-label'), menu: $('menu'),
            menuDialog: $('menu-dialog'), log: $('log'), restart: $('restart'), newGame: $('new-game'),
            result: $('result'), resultTitle: $('result-title'), resultSub: $('result-sub'), resultList: $('result-list'), resultBest: $('result-best'), again: $('again'),
            help: $('help'), toast: $('toast'),
            stuckBar: $('stuck-bar'), stuckText: $('stuck-text'), stuckUndo: $('stuck-undo'), stuckNew: $('stuck-new')
        };
        this.settings = this.loadSettings();
        this.stats = normalizeStats(load('stats'));
        this.game = null;
        this.session = null; // { mode: 'free' | 'daily' | 'online', seed, elapsed, hints, undos, done, ... }
        this.race = null; // オンラインの対戦の進め方（solo-race-kit の SoloRaceSession。online.js が渡す）
        this.onlineLeave = null; // オンラインの対戦中の「ホーム」（online.js が決める。確認してから部屋を出る）
        this.metrics = null;
        this.where = null; // 札ごとの位置と場所（render が作る）
        this.cardEls = [];
        this.faceDown = new Array(CARDS).fill(true); // 札ごとの、伏せているか（めくる動きの途中でも、最後の向きに合わせる）
        this.press = null;
        this.locked = false; // 配置を選ぶ間は、操作を受けない
        this.pickToken = 0;
        this.timerSince = null;
        this.hinted = [];
        this.armed = null; // 2回押しの確かめを待っているボタン

        $('symbols').innerHTML = symbolsSvg();
        $('title-art').innerHTML = [cardOf(0, 0), cardOf(1, 12), cardOf(3, 11), cardOf(2, 10)].map((card, i) => cardHtml(card, { cls: `fan-${i}` })).join('');
        renderHelpPictures(document);
        this.buildBoard();
        this.bind();
        setInterval(() => this.updateInfo(), 500);
    }

    loadSettings() {
        const raw = load('settings');
        return { solvable: raw?.solvable !== false, rule: normalizeRule(raw?.rule) };
    }

    // ---- 場の部品 ----

    buildBoard() {
        const { board } = this.els;
        this.slots = {};
        const places = ['s', 'w', ...Array.from({ length: FOUNDATIONS }, (_, f) => `f${f}`), ...Array.from({ length: PILES }, (_, i) => `t${i}`)];
        for (const place of places) {
            const slot = document.createElement('div');
            slot.className = 'slot';
            slot.dataset.place = place;
            // 組札は、積むマークを薄く描いておく
            if (place[0] === 'f') slot.innerHTML = suitIcon(foundationSuit(Number(place.slice(1))));
            board.append(slot);
            this.slots[place] = slot;
        }
        this.stockNote = document.createElement('div');
        this.stockNote.className = 'stock-note';
        board.append(this.stockNote);
        new ResizeObserver(() => {
            if (this.els.game.hidden) return;
            this.measure();
            this.render(true);
        }).observe(board);
    }

    // 札の要素を作る（一度だけ）
    ensureCards() {
        if (this.cardEls.length) return;
        this.cardEls = Array.from({ length: CARDS }, (_, card) => {
            const el = createCardElement(card);
            el.hidden = true;
            this.els.board.append(el);
            return el;
        });
        this.faceDown.fill(true);
        this.where = null;
    }

    // 場の大きさから、札の大きさと置き場所を決める
    measure() {
        const { board } = this.els;
        const W = board.clientWidth;
        const H = board.clientHeight;
        if (!W || !H) return;
        const gap = W < 430 ? 4 : 6;
        let cw = Math.floor((W - gap * (PILES - 1)) / PILES);
        let ch = Math.round(cw * 1.42);
        // 高さが足りない画面では、札を小さくする
        const maxCh = Math.floor(H * 0.2);
        if (ch > maxCh) {
            ch = maxCh;
            cw = Math.round(ch / 1.42);
        }
        const left = Math.floor((W - (cw * PILES + gap * (PILES - 1))) / 2);
        const colX = (i) => left + i * (cw + gap);
        this.metrics = { W, H, cw, ch, gap, colX, tableauY: ch + Math.max(6, Math.round(ch * 0.1)) };
        board.style.setProperty('--cw', `${cw}px`);
        board.style.setProperty('--ch', `${ch}px`);
        const put = (place, x, y) => { this.slots[place].style.transform = `translate(${x}px, ${y}px)`; };
        put('s', colX(STOCK_COL), 0);
        put('w', colX(WASTE_COL), 0);
        for (let f = 0; f < FOUNDATIONS; f++) put(`f${f}`, colX(FOUND_COL + f), 0);
        for (let i = 0; i < PILES; i++) put(`t${i}`, colX(i), this.metrics.tableauY);
        Object.assign(this.stockNote.style, { left: `${colX(STOCK_COL)}px`, top: `${ch - 16}px`, width: `${cw}px` });
    }

    // 局面から、札ごとの位置を決める
    positions(game) {
        const { cw, ch, colX, tableauY, H } = this.metrics;
        const out = new Array(CARDS);
        // 山札：伏せて重ねる（一番上が次にめくる札）
        game.stock.forEach((card, index) => {
            out[card] = { x: colX(STOCK_COL), y: 0, z: index, up: false, place: 's', index };
        });
        // 捨て札：重ねる（一番上だけが見える）
        game.waste.forEach((card, index) => {
            out[card] = { x: colX(WASTE_COL), y: 0, z: index, up: true, place: 'w', index };
        });
        // 組札：積んだ順に重ねる
        game.found.forEach((pile, f) => {
            pile.forEach((card, index) => {
                out[card] = { x: colX(FOUND_COL + f), y: 0, z: index, up: true, place: `f${f}`, index };
            });
        });
        // 重なりの間隔は、全列でそろえる。余裕があれば広げ、いちばん長い列に合わせて詰める（数字とマークは札の上の端に描くので、詰めても読める）
        const room = H - tableauY - ch;
        const minUp = Math.round(ch * 0.27);
        let upStep = Math.round(ch * 0.5);
        for (const pile of game.tableau) {
            if (pile.length > 1) upStep = Math.min(upStep, room / (pile.length - 1));
        }
        upStep = Math.max(minUp, upStep);
        game.tableau.forEach((pile, i) => {
            // それでも収まらない列だけ、さらに詰める
            let up = upStep;
            if (pile.length > 1 && (pile.length - 1) * up > room) up = Math.max(ch * 0.16, room / (pile.length - 1));
            pile.forEach((card, index) => {
                out[card] = { x: colX(i), y: Math.round(tableauY + index * up), z: index, up: true, place: `t${i}`, index };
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
            el.hidden = false;
            el.classList.remove('dragging');
            if (instant) el.classList.add('no-anim');
            const was = before?.[card];
            const moved = !was || was.x !== p.x || was.y !== p.y;
            // 山札から配られる札は、列の順に少しずつずらして動かす
            const delay = !instant && was && was.place === 's' && p.place[0] === 't' && Motion.enabled() ? Number(p.place.slice(1)) * DEAL_STAGGER_MS : 0;
            el.style.transitionDelay = delay ? `${delay}ms` : '';
            el.style.transform = `translate(${p.x}px, ${p.y}px)`;
            if (moved && !instant && Motion.enabled()) {
                // 動いている間は、ほかの札の上を通す
                el.style.zIndex = String(1000 + p.z);
                setTimeout(() => {
                    if (this.where?.[card] === p) el.style.zIndex = String(p.z);
                }, 230 + delay);
            } else {
                el.style.zIndex = String(p.z);
            }
            this.setFace(card, !p.up, instant, delay);
        });
        if (instant) {
            void this.els.board.offsetWidth;
            this.cardEls.forEach(el => el.classList.remove('no-anim'));
        }
        this.where = next;
        this.stockNote.textContent = game.stock.length ? String(game.stock.length) : '';
        this.updateInfo();
        this.updateActions();
    }

    // 札の向きを変える（動きがあれば、半分回したところで表と裏を入れ替える）
    setFace(card, down, instant, delay = 0) {
        const el = this.cardEls[card];
        const was = this.faceDown[card];
        this.faceDown[card] = down;
        const apply = () => el.classList.toggle('down', this.faceDown[card]);
        if (was === down || instant || !Motion.enabled()) apply();
        else if (delay) setTimeout(() => Motion.flipCard(el.firstElementChild, { duration: 220, onHalf: apply }), delay);
        else Motion.flipCard(el.firstElementChild, { duration: 220, onHalf: apply });
    }

    // ---- 画面の切り替え ----

    showTitle() {
        this.pickToken++;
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
        const { solvable, rule } = this.settings;
        this.els.solvable.setAttribute('aria-checked', String(solvable));
        document.querySelectorAll('#rule button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.rule === rule)));
        this.els.resume.hidden = !this.freeSave();
        this.els.start.className = this.els.resume.hidden ? 'btn primary' : 'btn secondary'; // 途中の対局があるときは「続きから」が主
        const key = jstDateKey();
        const { status, entry } = dailyStatus(load('daily'), key);
        const note = { new: '', playing: '・途中', done: entry?.done ? `・済 ${formatTime(entry.done.ms)}` : '' }[status];
        this.els.dailyNote.textContent = `${dateLabel(key)}${note}`;
        const row = (rule === 'streets' ? this.stats.streets : this.stats.free) ?? { played: 0 };
        const parts = [];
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
    // 見つからなければ、確かめていない最初の候補を使い、知らせる
    async pickSeed(base, mustSolve, rule) {
        if (!mustSolve) return base;
        const token = ++this.pickToken;
        this.locked = true;
        this.setBusy('解ける配置を選んでいます…');
        await wait(30);
        let seed = null;
        let first = null;
        let tried = 0;
        for (const candidate of solvableCandidates(base, { rule })) {
            first ??= candidate.seed;
            tried++;
            if (candidate.solved) seed = candidate.seed;
            else {
                if (tried % 4 === 0) this.setBusy(`解ける配置を選んでいます…（${tried}）`);
                await wait(0);
            }
            if (token !== this.pickToken) return null;
        }
        this.setBusy(null);
        this.locked = false;
        if (seed === null) this.toast('解けると確かめられた配置が見つからなかったので、確かめていない配置で始めます', 4200);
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
        const rule = normalizeRule(raw.rule);
        this.freshStats();
        recordGame(this.stats, { won: false, rule });
        this.keepStats();
        recordResult({ game: GAME, id: resultId(raw.seed, rule), outcome: 'loss' });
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
        const { solvable, rule } = this.settings;
        this.hideCards();
        this.showGame();
        const seed = await this.pickSeed(createSeed(), solvable, rule);
        if (seed === null) return;
        // 途中の対局は、次の配置が決まって始まる直前に消す（選んでいる間にやめれば残る）
        this.abandonFreeSave();
        this.begin({ mode: 'free', seed, rule, solvable, elapsed: 0, hints: 0, undos: 0 }, [], true);
    }

    resumeFree() {
        const raw = this.freeSave();
        if (!raw) return this.refreshTitle();
        this.showGame();
        this.begin({ mode: 'free', seed: raw.seed, rule: normalizeRule(raw.rule), solvable: raw.solvable !== false, elapsed: Number(raw.elapsed) || 0, hints: Number(raw.hints) || 0, undos: Number(raw.undos) || 0, recorded: raw.recorded === true, moved: raw.moved === true }, raw.commands, false);
    }

    async startDaily() {
        const key = jstDateKey();
        const { status, entry } = dailyStatus(load('daily'), key);
        if (status === 'done') {
            const { moves, ms, hints = 0 } = entry.done;
            return this.showResult({ daily: key, moves, ms, hints, best: {} });
        }
        this.persist();
        this.stopTimer();
        this.hideCards();
        this.showGame();
        if (status === 'playing') {
            return this.begin({ mode: 'daily', dailyKey: key, seed: entry.seed, solvable: true, elapsed: Number(entry.elapsed) || 0, hints: Number(entry.hints) || 0, undos: Number(entry.undos) || 0 }, entry.commands, false);
        }
        const seed = await this.pickSeed(dailyBaseSeed(key), true);
        if (seed === null) return;
        this.begin({ mode: 'daily', dailyKey: key, seed, solvable: true, elapsed: 0, hints: 0, undos: 0 }, [], true);
    }

    begin(session, commands, deal) {
        let game;
        try {
            game = replay({ seed: session.seed, rule: session.rule, commands });
        } catch {
            // 保存が壊れていたら、同じ配置の最初から
            game = createGame({ seed: session.seed, rule: session.rule });
        }
        this.session = { ...session, done: game.won };
        this.game = game;
        this.ensureCards();
        this.clearHint();
        this.where = null;
        this.els.modeLabel.textContent = session.mode === 'daily' ? `今日の問題 ${dateLabel(session.dailyKey)}` : modeName(game.rule);
        this.showDeal(deal);
        this.persist();
        if (commands.length && !game.won) this.startTimer();
    }

    // 局面を出す。deal なら、山札の位置に重ねてから配る
    showDeal(deal) {
        if (deal && Motion.enabled()) {
            const { colX } = this.metrics;
            this.cardEls.forEach((el, card) => {
                el.hidden = false;
                el.classList.add('no-anim');
                el.style.transitionDelay = '';
                el.style.transform = `translate(${colX(STOCK_COL)}px, 0px)`;
                this.setFace(card, true, true);
            });
            void this.els.board.offsetWidth;
            this.cardEls.forEach(el => el.classList.remove('no-anim'));
            music.play('shuffle');
            requestAnimationFrame(() => this.render());
        } else {
            this.render(true);
        }
    }

    // オンライン：配られたシードの配牌を出す（成績・保存には数えない。記録は race が送る）。再読み込みで続くときは、手が進んだ局面で来る
    beginOnline(game, race) {
        this.closeDialogs();
        this.cancelResult?.();
        this.pickToken++;
        this.setBusy(null);
        this.locked = false;
        this.stopTimer();
        this.race = race;
        this.session = { mode: 'online', online: true, seed: game.seed, elapsed: 0, hints: 0, undos: 0, done: game.won };
        this.game = game;
        this.showGame();
        this.ensureCards();
        this.clearHint();
        this.where = null;
        this.els.modeLabel.textContent = game.rule === 'streets' ? 'オンライン・色違い' : 'オンライン';
        this.showDeal(!game.commands.length);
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

    persist() {
        const s = this.session;
        if (!s || !this.game || s.done || s.online) return;
        if (this.timerSince !== null) {
            s.elapsed = this.elapsedNow();
            this.timerSince = performance.now();
        }
        // 終えた今日の問題のやり直しは、ふつうのゲームの保存と終えた記録を残すため保存しない
        if (s.recorded && s.mode === 'daily') return;
        const entry = { seed: s.seed, commands: this.game.commands, elapsed: Math.round(s.elapsed), hints: s.hints, undos: s.undos, ...(s.recorded && { recorded: true }), ...(s.moved && { moved: true }) };
        if (s.mode === 'daily') save('daily', withDailyEntry(s.dailyKey, entry));
        else saveResume('save', { ...entry, solvable: s.solvable, ...(s.rule === 'streets' && { rule: s.rule }) });
    }

    updateInfo() {
        this.els.moves.textContent = String(this.game ? this.game.commands.length : 0);
        this.els.time.textContent = formatTime(this.elapsedNow());
        this.els.found.textContent = String(this.game ? foundationCount(this.game) : 0);
    }

    updateActions() {
        const game = this.game;
        const playing = Boolean(game) && !game.won;
        this.els.undo.disabled = !playing || !game.commands.length || this.locked;
        this.els.hint.disabled = !playing || this.locked;
        // オンラインでは、元に戻す・ヒントを出さない
        this.els.undo.hidden = this.isOnline;
        this.els.hint.hidden = this.isOnline;
        const left = game ? game.stock.length : 0;
        this.els.draw.disabled = !playing || !left || this.locked;
        this.els.drawLabel.textContent = left ? `めくる ${left}` : 'めくる';
        this.syncStuck();
    }

    // 手詰まりの間は、場の下に知らせと「元に戻す・新しいゲーム」を出し続ける
    syncStuck() {
        const { stuckBar, stuckText, stuckUndo, stuckNew } = this.els;
        const game = this.game;
        clearTimeout(this.stuckTimer);
        if (!game || game.won || this.isOnline || !isDeadEnd(game)) {
            if (this.armed?.button === stuckNew) this.disarm();
            stuckBar.hidden = true;
            return;
        }
        // 組札にも捨て札にも手がつかなくても、列の間の移動は残ることがある
        stuckText.textContent = legalCommands(game).length ? 'もう上がれません（列を並べ替えても、先へ進めません）' : '動かせる手がありません';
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
        if (!quiet && !won) {
            if (command.type === 'found') music.play('gain');
            else music.play(command.type === 'draw' ? 'draw' : 'place');
        }
        this.render();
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
        } else if (won) this.finish();
        else this.persist();
        return true;
    }

    // 山札を1枚めくる。めくれないときは、理由を伝える
    draw() {
        const game = this.game;
        if (!game || game.won || this.locked) return;
        const error = drawError(game);
        if (error) {
            music.play('error');
            this.toast(error);
            return;
        }
        this.play({ type: 'draw' });
    }

    undoMove() {
        if (!this.game || this.game.won || this.locked || this.isOnline) return;
        const before = undo(this.game);
        if (!before) return;
        this.game = before;
        this.session.moved = true; // 全部戻してからやめても、手を動かした回に数える
        this.session.undos++;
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
            this.begin({ ...s, elapsed: 0, hints: 0, undos: 0, recorded: true, moved: false }, [], true);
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

    // 札を押した・つまんだときに、何を動かすことになるか（動かせるのは、列の一番下の札と捨て札の一番上だけ）
    grab(card) {
        const p = this.where?.[card];
        if (!p) return null;
        if (p.place === 's') return { kind: 'draw' };
        if (p.place === 'w') return p.index === this.game.waste.length - 1 ? { kind: 'card', from: 'w', card } : { kind: 'locked', card };
        if (p.place[0] !== 't') return null;
        const from = Number(p.place.slice(1));
        return p.index === this.game.tableau[from].length - 1 ? { kind: 'card', from, card } : { kind: 'locked', card };
    }

    onPointerDown(event) {
        if (this.press || this.locked || !this.game || this.game.won || event.button > 0) return;
        const cardEl = event.target.closest('.card');
        const slotEl = event.target.closest('.slot');
        let grabbed = null;
        if (cardEl) grabbed = this.grab(Number(cardEl.dataset.card));
        else if (slotEl?.dataset.place === 's') grabbed = { kind: 'draw' };
        if (!grabbed) return;
        event.preventDefault();
        this.press = { ...grabbed, id: event.pointerId, x: event.clientX, y: event.clientY, dragging: false };
        try {
            this.els.board.setPointerCapture(event.pointerId);
        } catch {
            // つかめなくても、押した・離したは届く
        }
    }

    onPointerMove(event) {
        const press = this.press;
        if (!press || press.id !== event.pointerId || press.kind !== 'card') return;
        const dx = event.clientX - press.x;
        const dy = event.clientY - press.y;
        if (!press.dragging) {
            if (Math.hypot(dx, dy) < DRAG_START) return;
            press.dragging = true;
            this.clearHint();
            music.play('select');
        }
        const el = this.cardEls[press.card];
        const p = this.where[press.card];
        el.classList.add('dragging');
        el.style.zIndex = '2000';
        el.style.transform = `translate(${p.x + dx}px, ${p.y + dy}px)`;
    }

    onPointerUp(event, cancelled = false) {
        const press = this.press;
        if (!press || press.id !== event.pointerId) return;
        this.press = null;
        if (cancelled) return this.render();
        if (press.kind === 'draw') return this.draw();
        if (press.kind === 'locked') {
            // 動かせない札：なぜかを伝える
            this.shake([press.card]);
            this.toast('動かせるのは、列の一番下の1枚と、捨て札の一番上だけです');
            return;
        }
        if (!press.dragging) {
            const command = tapCommand(this.game, press.from);
            if (!command || !this.play(command)) this.shake([press.card]);
            return;
        }
        const lead = this.where[press.card];
        const target = this.dropTarget(press, lead.x + event.clientX - press.x, lead.y + event.clientY - press.y);
        if (target.command && this.play(target.command)) return;
        if (target.missed) music.play('error');
        this.render();
    }

    // つまんだ札（左上が x, y）を離した場所から、置き先を決める。重なりが大きい順に、置ける場所を選ぶ
    dropTarget(press, x, y) {
        const { cw, ch, colX, tableauY, H } = this.metrics;
        const overlap = (l, t, r, b) => Math.max(0, Math.min(x + cw, r) - Math.max(x, l)) * Math.max(0, Math.min(y + ch, b) - Math.max(y, t));
        const hit = [];
        for (let to = 0; to < PILES; to++) {
            if (to === press.from) continue;
            const area = overlap(colX(to), tableauY - 4, colX(to) + cw, H);
            if (area > 0) hit.push({ command: { type: 'move', from: press.from, to }, area });
        }
        // 組札は、どれに重なっても、その札が積める組札へ積む
        const found = overlap(colX(FOUND_COL), 0, colX(FOUND_COL + FOUNDATIONS - 1) + cw, ch + 4);
        if (found > 0) hit.push({ command: { type: 'found', from: press.from }, area: found });
        hit.sort((a, b) => b.area - a.area);
        for (const { command } of hit) {
            const error = command.type === 'found' ? foundError(this.game, command) : moveError(this.game, command);
            if (!error) return { command, missed: false };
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
        if (!hint.command) return this.toast('進める手がありません。元に戻すか、新しいゲームを始めてください', 4200);
        this.markCommand(hint.command);
        this.toast(`${commandText(game, hint.command)}${hint.kind === 'guess' ? '（上がれるかは分かりません）' : ''}`);
    }

    markCommand(command) {
        const game = this.game;
        if (command.type === 'draw') {
            if (game.stock.length) this.mark(this.cardEls[game.stock[game.stock.length - 1]]);
            this.mark(this.slots.s);
            return;
        }
        const card = topCard(game, command.from);
        this.mark(this.cardEls[card]);
        if (command.type === 'found') {
            this.mark(this.slots[`f${foundationFor(game, card)}`]);
            return;
        }
        const pile = game.tableau[command.to];
        this.mark(pile.length ? this.cardEls[pile[pile.length - 1]] : this.slots[`t${command.to}`]);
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
            recordDaily(this.stats, s.dailyKey, { moves, ms });
            save('daily', withDailyEntry(s.dailyKey, { seed: s.seed, done: { moves, ms, hints: s.hints, undos: s.undos } }));
            recordResult({ game: GAME, id: dailyResultId(s.dailyKey), outcome: 'win' });
        } else {
            best = recordGame(this.stats, { won: true, moves, ms, hints: s.hints, rule: this.game.rule });
            saveResume('save', null);
            recordResult({ game: GAME, id: resultId(s.seed, this.game.rule), outcome: 'win' });
        }
        if (!s.recorded) this.keepStats();
        music.play('win');
        this.updateActions();
        this.cancelResult = Motion.afterIdle(() => this.showResult({ daily: s.mode === 'daily' ? s.dailyKey : null, moves, ms, hints: s.hints, best }), 600);
    }

    showResult({ daily, moves, ms, hints, best }) {
        const { resultTitle, resultSub, resultList, resultBest, again, result } = this.els;
        resultTitle.textContent = '上がり！';
        const streak = daily ? dailyStreak(this.stats, daily) : 0;
        resultSub.textContent = daily ? `今日の問題 ${dateLabel(daily)}${streak > 1 ? `・${streak}日連続` : ''}` : modeName(this.game?.rule);
        const rows = [['手数', `${moves}手`], ['タイム', formatTime(ms)], ['ヒント', hints ? `${hints}回` : 'なし']];
        resultList.innerHTML = rows.map(([name, value]) => `<dt>${name}</dt><dd>${value}</dd>`).join('');
        const updated = [best.bestMoves && '最少の手数', best.bestMs && '最短のタイム'].filter(Boolean);
        resultBest.hidden = !updated.length;
        resultBest.textContent = updated.length ? `${updated.join('・')}を更新しました` : '';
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
            const sim = createGame({ seed: s.seed, rule: this.game.rule });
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
        $('rule').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-rule]');
            if (!button) return;
            this.settings.rule = button.dataset.rule;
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

        els.board.addEventListener('pointerdown', event => this.onPointerDown(event));
        els.board.addEventListener('pointermove', event => this.onPointerMove(event));
        els.board.addEventListener('pointerup', event => this.onPointerUp(event));
        els.board.addEventListener('pointercancel', event => this.onPointerUp(event, true));

        els.undo.addEventListener('click', () => this.undoMove());
        els.hint.addEventListener('click', () => this.showHint());
        els.draw.addEventListener('click', () => this.draw());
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
