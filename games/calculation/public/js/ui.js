/**
 * カルキュレーションの画面
 *
 * 札は52枚の要素を作り置きし、局面から決まる位置へ transform で動かす（動きは CSS の transition）
 * 上の段は、左から山札・今の札・組札4つ。下の段が控え4つ（札は下へ重ねて見せる）
 * 操作はすべて play() から game.js の applyCommand に通す。途中経過は、操作のたびに端末へ保存する
 * オンライン（同じ配牌で競う）：配られたシードの配牌を beginOnline で出す。記録・保存・ヒント・元に戻す・やり直しは使わない。操作のたびに race.changed()
 */

import {
    createGame, applyCommand, replay, undo, legalCommands, topCard, currentCard, moveError, tapCommand, canAutoComplete, autoCompleteCommands,
    foundationsFor, needRank, baseCard, SUITS, RANKS, FOUNDATIONS, WASTES
} from './game.js';
import { solvableCandidates } from './solver.js';
import { suggest, commandText } from './hint.js';
import { jstDateKey, dateLabel, dailyBaseSeed, dailyResultId, dailyStatus, withDailyEntry } from './daily.js';
import { normalizeStats, recordGame, recordDaily, dailyStreak, formatTime } from './stats.js';
import { load, save, saveResume } from './storage.js';
import { symbolsSvg, createCardElement, cardHtml, RANK_LABELS } from './art.js';
import { renderHelpPictures } from './help-pictures.js';
import { music } from './music.js';
import { createSeed } from './random.js';
import * as Motion from './motion/motion.js';
import { recordResult } from './netplay/user-stats.js';

const GAME = 'calculation';
const DRAG_START = 6; // これより動いたら、タップではなくドラッグ
const AUTO_STEP_MS = 90; // 「自動で上がる」の1枚ごとの間
const COLUMNS = 6; // 上の段の列数（山札・今の札・組札4つ）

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
            modeLabel: $('mode-label'), moves: $('moves'), time: $('time'), left: $('left'),
            undo: $('undo'), hint: $('hint'), auto: $('auto'), menu: $('menu'),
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
        this.faceDown = new Array(SUITS * RANKS).fill(true); // 札ごとの、伏せているか（動きの途中でも、最後の向きに合わせる）
        this.press = null;
        this.selected = false; // 選んでいる札の元（'s' か 'w0'〜'w3'。組札か控えを押して置く）
        this.locked = false; // 自動で上がる・配置を選ぶ間は、操作を受けない
        this.dealToken = 0;
        this.timerSince = null;
        this.hinted = [];
        this.armed = null; // 2回押しの確かめを待っているボタン

        $('symbols').innerHTML = symbolsSvg();
        $('title-art').innerHTML = Array.from({ length: FOUNDATIONS }, (_, i) => cardHtml(baseCard(i), { cls: `fan-${i}` })).join('');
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
        const places = ['s', 'c', ...Array.from({ length: FOUNDATIONS }, (_, i) => `f${i}`), ...Array.from({ length: WASTES }, (_, i) => `w${i}`)];
        for (const place of places) {
            const slot = document.createElement('div');
            slot.className = 'slot';
            slot.dataset.place = place;
            board.append(slot);
            this.slots[place] = slot;
        }
        // 組札の下の小さな案内（「+2 → 6」：2ずつ増やして、次は 6）
        this.labels = Array.from({ length: FOUNDATIONS }, () => {
            const label = document.createElement('div');
            label.className = 'flabel';
            board.append(label);
            return label;
        });
        this.cardEls = Array.from({ length: SUITS * RANKS }, (_, card) => {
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
        const gap = W < 430 ? 4 : 6;
        let cw = Math.floor((W - gap * (COLUMNS - 1)) / COLUMNS);
        let ch = Math.round(cw * 1.42);
        // 高さが足りない画面では、札を小さくする
        const maxCh = Math.floor(H * 0.2);
        if (ch > maxCh) {
            ch = maxCh;
            cw = Math.round(ch / 1.42);
        }
        const span = cw * COLUMNS + gap * (COLUMNS - 1);
        const left = Math.floor((W - span) / 2);
        const colX = (i) => left + i * (cw + gap);
        // 控えは、上の段と同じ幅に等間隔に並べる
        const wasteX = (j) => left + Math.round(j * (span - cw) / (WASTES - 1));
        const labelH = 14;
        this.metrics = { W, H, cw, ch, gap, colX, wasteX, labelH, wasteY: ch + labelH + 6 };
        board.style.setProperty('--cw', `${cw}px`);
        board.style.setProperty('--ch', `${ch}px`);
        const put = (el, x, y) => { el.style.transform = `translate(${x}px, ${y}px)`; };
        put(this.slots.s, colX(0), 0);
        put(this.slots.c, colX(1), 0);
        for (let i = 0; i < FOUNDATIONS; i++) {
            put(this.slots[`f${i}`], colX(2 + i), 0);
            put(this.labels[i], colX(2 + i), ch + 1);
            this.labels[i].style.width = `${cw}px`;
        }
        for (let j = 0; j < WASTES; j++) {
            const slot = this.slots[`w${j}`];
            put(slot, wasteX(j), this.metrics.wasteY);
        }
    }

    // 局面から、札ごとの位置を決める
    positions(game) {
        const { ch, colX, wasteX, wasteY, H } = this.metrics;
        const out = new Array(SUITS * RANKS);
        game.stock.forEach((card, index) => {
            const top = index === game.stock.length - 1;
            out[card] = { x: colX(top ? 1 : 0), y: 0, z: index, up: top, place: 's', index, top };
        });
        game.foundations.forEach((pile, i) => {
            pile.forEach((card, index) => {
                out[card] = { x: colX(2 + i), y: 0, z: index, up: true, place: `f${i}`, index, top: index === pile.length - 1 };
            });
        });
        const room = H - wasteY - ch;
        game.waste.forEach((pile, j) => {
            // 長い控えは、重なりを詰めて場に収める
            let step = Math.round(ch * 0.3);
            if ((pile.length - 1) * step > room && pile.length > 1) step = Math.max(Math.round(ch * 0.1), room / (pile.length - 1));
            pile.forEach((card, index) => {
                out[card] = { x: wasteX(j), y: Math.round(wasteY + index * step), z: index, up: true, place: `w${j}`, index, top: index === pile.length - 1 };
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
            this.setFace(card, !p.up, instant);
        });
        if (instant) {
            void this.els.board.offsetWidth;
            this.cardEls.forEach(el => el.classList.remove('no-anim'));
        }
        this.where = next;
        this.renderLabels();
        this.renderSelection();
        this.updateInfo();
        this.updateActions();
    }

    // 組札の下の案内：何ずつ増やして、次は何か
    renderLabels() {
        const game = this.game;
        this.labels.forEach((label, i) => {
            const need = needRank(i, game.foundations[i].length);
            label.textContent = need === null ? '完成' : `+${i + 1} → ${RANK_LABELS[need]}`;
            label.classList.toggle('done', need === null);
        });
    }

    renderSelection() {
        const game = this.game;
        if (this.selected && (!game || topCard(game, this.selected) === undefined)) this.selected = false;
        const card = this.selected ? topCard(game, this.selected) : undefined;
        // 選んだ札を置ける組札は、一番上の札を光らせる
        const lit = new Set(card === undefined ? [] : foundationsFor(game, card).map(i => game.foundations[i].at(-1)));
        this.cardEls.forEach((el, c) => {
            el.classList.toggle('selected', c === card);
            el.classList.toggle('target', lit.has(c));
        });
        for (let j = 0; j < WASTES; j++) this.slots[`w${j}`].classList.toggle('target', this.selected === 's');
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
        this.els.resume.hidden = !this.freeSave();
        this.els.start.className = this.els.resume.hidden ? 'btn primary' : 'btn secondary'; // 途中の対局があるときは「続きから」が主
        const key = jstDateKey();
        const { status, entry } = dailyStatus(load('daily'), key);
        const note = { new: '', playing: '・途中', done: entry?.done ? `・済 ${formatTime(entry.done.ms)}` : '' }[status];
        this.els.dailyNote.textContent = `${dateLabel(key)}${note}`;
        const row = this.stats.free;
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
        this.selected = false;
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
            return this.showResult({ daily: key, moves: entry.done.moves, ms: entry.done.ms, hints: entry.done.hints ?? 0, best: {} });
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
        this.selected = false;
        this.clearHint();
        this.where = null;
        this.els.modeLabel.textContent = session.mode === 'daily' ? `今日の問題 ${dateLabel(session.dailyKey)}` : (session.solvable ? '解ける配置' : '配置はおまかせ');
        if (deal && Motion.enabled()) {
            // 山札の位置に重ねてから、配る
            const { colX } = this.metrics;
            this.cardEls.forEach((el, card) => {
                el.hidden = false;
                el.classList.add('no-anim');
                el.style.transform = `translate(${colX(0)}px, 0px)`;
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
        this.session = { mode: 'online', online: true, seed: game.seed, elapsed: 0, hints: 0, done: game.won || legalCommands(game).length === 0 };
        this.game = game;
        this.selected = false;
        this.clearHint();
        this.where = null;
        this.showGame();
        this.els.modeLabel.textContent = 'オンライン';
        if (!game.commands.length && Motion.enabled()) {
            // 山札の位置に重ねてから、配る
            const { colX } = this.metrics;
            this.cardEls.forEach((el, card) => {
                el.hidden = false;
                el.classList.add('no-anim');
                el.style.transform = `translate(${colX(0)}px, 0px)`;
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
        this.els.left.textContent = String(this.game ? this.game.stock.length : 0);
    }

    updateActions() {
        const game = this.game;
        const playing = Boolean(game) && !game.won;
        this.els.undo.disabled = !playing || !game.commands.length || this.locked;
        this.els.hint.disabled = !playing || this.locked;
        // オンラインでは、元に戻す・ヒントを出さない
        this.els.undo.hidden = this.isOnline;
        this.els.hint.hidden = this.isOnline;
        this.els.auto.hidden = !playing || this.locked || !canAutoComplete(game);
        this.syncStuck();
    }

    // 手詰まりの間は、場の下に知らせと「元に戻す・新しいゲーム」を出し続ける
    syncStuck() {
        const { stuckBar, stuckText, stuckUndo, stuckNew } = this.els;
        const game = this.game;
        clearTimeout(this.stuckTimer);
        if (!game || game.won || this.isOnline || game.stock.length || legalCommands(game).length) {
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
        this.selected = false;
        this.startTimer();
        const won = result.events.some(event => event.type === 'win');
        if (!quiet && !won) music.play(result.events[0].to[0] === 'f' ? 'gain' : 'place');
        this.render();
        if (this.isOnline) {
            // 結果は対戦の終わりに順位の窓で出す。上がるか行き詰まったら、race が確定を送る
            if (won || legalCommands(game).length === 0) {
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
        this.selected = false;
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

    shake(cards) {
        music.play('error');
        const els = cards.map(card => this.cardEls[card]);
        els.forEach(el => el.classList.add('shake'));
        setTimeout(() => els.forEach(el => el.classList.remove('shake')), 300);
    }

    // 押した・つまんだ場所が何か：動かせる札（今の札・控えの一番上）か、控えの列か
    grab(target) {
        const game = this.game;
        const cardEl = target.closest('.card');
        if (cardEl) {
            const card = Number(cardEl.dataset.card);
            const p = this.where?.[card];
            if (!p) return null;
            if (p.place === 's') return p.top ? { kind: 'card', from: 's', card } : null;
            if (p.place[0] === 'f') return { kind: 'foundation', place: p.place };
            if (p.place[0] === 'w') return p.top ? { kind: 'card', from: p.place, card } : { kind: 'column', place: p.place };
            return null;
        }
        const place = target.closest('.slot')?.dataset.place;
        if (place?.[0] === 'w' && game) return { kind: 'column', place };
        if (place?.[0] === 'f' && game) return { kind: 'foundation', place };
        return null;
    }

    onPointerDown(event) {
        if (this.press || this.locked || !this.game || this.game.won || event.button > 0) return;
        const grabbed = this.grab(event.target);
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
        el.style.zIndex = String(2000);
        el.style.transform = `translate(${p.x + dx}px, ${p.y + dy}px)`;
    }

    onPointerUp(event, cancelled = false) {
        const press = this.press;
        if (!press || press.id !== event.pointerId) return;
        this.press = null;
        if (cancelled) return this.render();
        if (press.kind === 'column') return this.tapColumn(press.place);
        if (press.kind === 'foundation') return this.tapFoundation(press.place);
        if (!press.dragging) return this.tapCard(press);
        const lead = this.where[press.card];
        const target = this.dropTarget(press, lead.x + event.clientX - press.x, lead.y + event.clientY - press.y);
        if (target.command && this.play(target.command)) return;
        if (target.missed) music.play('error');
        this.render();
    }

    // 札を押した：置ける組札が1つならそこへ置く。2つ以上なら選んで、組札を押してもらう。置けない今の札は、選んで控えへ
    tapCard({ from, card }) {
        // 今の札を選んでいる間は、控えの札を押しても、その控えへ置く
        if (this.selected === 's' && from !== 's') return this.placeCurrent(from);
        if (this.selected === from) return this.select(false);
        const targets = foundationsFor(this.game, card).length;
        if (targets === 1) return void this.play(tapCommand(this.game, from));
        if (targets === 0 && from !== 's') return this.shake([card]);
        this.select(from);
        if (!targets) this.toast('置きたい控えを押してください', 1800);
        else this.toast(from === 's' ? '光っている組札か、控えを押してください' : '光っている組札を押してください', 2400);
    }

    select(from) {
        this.selected = from;
        music.play(from ? 'select' : 'cancel');
        this.clearHint();
        this.renderSelection();
    }

    placeCurrent(place) {
        if (!this.play({ type: 'move', from: 's', to: place })) music.play('error');
    }

    // 控えの列を押した：今の札を選んでいれば、ここへ置く。そうでなければ、一番上の札を押したのと同じ
    tapColumn(place) {
        if (this.selected === 's') return this.placeCurrent(place);
        const top = topCard(this.game, place);
        if (top === undefined) return void music.play('error');
        this.tapCard({ from: place, card: top });
    }

    // 組札を押した：選んでいる札を置く
    tapFoundation(place) {
        if (!this.selected) return;
        if (!this.play({ type: 'move', from: this.selected, to: place })) {
            music.play('error');
            this.toast('その組札には置けません', 1800);
        }
    }

    // つまんだ札（左上が x, y）を離した場所から、置き先を決める。重なりが大きい順に、置ける場所を選ぶ
    dropTarget(press, x, y) {
        const { cw, ch, colX, wasteX, wasteY, H } = this.metrics;
        const overlap = (l, t, r, b) => Math.max(0, Math.min(x + cw, r) - Math.max(x, l)) * Math.max(0, Math.min(y + ch, b) - Math.max(y, t));
        const candidates = [];
        for (let i = 0; i < FOUNDATIONS; i++) candidates.push({ to: `f${i}`, area: overlap(colX(2 + i), 0, colX(2 + i) + cw, ch) });
        if (press.from === 's') {
            for (let j = 0; j < WASTES; j++) candidates.push({ to: `w${j}`, area: overlap(wasteX(j), wasteY - 4, wasteX(j) + cw, H) });
        }
        const hit = candidates.filter(c => c.area > 0).sort((a, b) => b.area - a.area);
        for (const { to } of hit) {
            const command = { type: 'move', from: press.from, to };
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
        this.mark(this.cardEls[topCard(game, command.from)]);
        if (command.to[0] === 'f') {
            const pile = game.foundations[Number(command.to[1])];
            this.mark(this.cardEls[pile[pile.length - 1]]);
            return;
        }
        const pile = game.waste[Number(command.to[1])];
        this.mark(pile.length ? this.cardEls[pile[pile.length - 1]] : this.slots[command.to]);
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
        if (!s.recorded) this.freshStats();
        // 結果が付いたあとのやり直しは、記録に入れない
        if (s.recorded) {
            if (s.mode !== 'daily') saveResume('save', null);
        } else if (s.mode === 'daily') {
            recordDaily(this.stats, s.dailyKey, { moves, ms });
            save('daily', withDailyEntry(s.dailyKey, { seed: s.seed, done: { moves, ms, hints: s.hints } }));
            recordResult({ game: GAME, id: dailyResultId(s.dailyKey), outcome: 'win' });
        } else {
            best = recordGame(this.stats, { won: true, moves, ms, hints: s.hints });
            saveResume('save', null);
            recordResult({ game: GAME, id: `${GAME}-${s.seed}`, outcome: 'win' });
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
        resultSub.textContent = daily ? `今日の問題 ${dateLabel(daily)}${streak > 1 ? `・${streak}日連続` : ''}` : '52枚すべてを組札に積みました';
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

        els.board.addEventListener('pointerdown', event => this.onPointerDown(event));
        els.board.addEventListener('pointermove', event => this.onPointerMove(event));
        els.board.addEventListener('pointerup', event => this.onPointerUp(event));
        els.board.addEventListener('pointercancel', event => this.onPointerUp(event, true));

        els.undo.addEventListener('click', () => this.undoMove());
        els.hint.addEventListener('click', () => this.showHint());
        els.auto.addEventListener('click', () => this.autoComplete());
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
