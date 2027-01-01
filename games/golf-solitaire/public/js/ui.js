/**
 * ゴルフ・ソリティアの画面
 *
 * 札は52枚の要素を作り置きし、局面から決まる位置へ transform で動かす（動きは CSS の transition）
 * 場札を取った札は、捨て札の位置へ飛んで重なる。操作はすべて play() から game.js の applyCommand に通す
 * 遊び方は3つ：練習（1ホール）・ラウンド（9ホール。合計の少なさを競う）・今日の問題（日替わりの1ホール）
 * 途中経過は、操作のたびに端末へ保存する。ホールの終わりは commitHole() で記録に入れる（行き詰まりの確認の間は、まだ入れない）
 * オンライン（同じ配牌で競う）：配られたシードの配牌を beginOnline で出す。記録・保存・ヒント・元に戻す・やり直しは使わない。操作のたびに race.changed()
 */

import {
    createGame, applyCommand, replay, undo, isStuck, takeError, remainingCount, mixSeed,
    cardOf, SUITS, RANKS, COLUMNS, COLUMN_SIZE, HOLES, ROUND_PAR
} from './game.js';
import { solvableCandidates } from './solver.js';
import { suggest, commandText } from './hint.js';
import { jstDateKey, dateLabel, dailyBaseSeed, dailyResultId, dailyStatus, withDailyEntry } from './daily.js';
import { normalizeStats, modeOf, recordFree, recordRound, recordDaily, dailyStreak, formatTime } from './stats.js';
import { load, save, saveResume } from './storage.js';
import { symbolsSvg, createCardElement, cardHtml } from './art.js';
import { renderHelpPictures } from './help-pictures.js';
import { music } from './music.js';
import { createSeed } from './random.js';
import * as Motion from './motion/motion.js';
import { recordResult } from './netplay/user-stats.js';

const GAME = 'golf-solitaire';
const BIG = 1.25;

const CONFIRM_GUARD_MS = 450; // 二度押しの確かめで、続けざまの2回目を受け付けない間
const CONFIRM_MS = 4000; // 確かめの表示を戻すまで

const $ = (id) => document.getElementById(id);
const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));

// 自由に遊んだ対局の「もう一度」は、始めたときの設定で始める（タイトルの選びは変えない）
function startSame(ui, start = 'startFreeGame') {
    const used = load('start');
    if (!used) return ui[start]();
    const chosen = ui.settings;
    ui.settings = { ...chosen, solvable: used.solvable !== false, wrap: used.wrap === true };
    try {
        return ui[start]();
    } finally {
        ui.settings = chosen;
    }
}

export default class UI {
    constructor() {
        this.els = {
            title: $('screen-title'), game: $('screen-game'), board: $('board'), busy: $('busy'), busyText: $('busy-text'),
            solvable: $('solvable'), wrap: $('wrap'), startRound: $('start-round'), startFree: $('start-free'), resume: $('resume'),
            daily: $('daily'), dailyNote: $('daily-note'), record: $('record'),
            modeLabel: $('mode-label'), moves: $('moves'), time: $('time'),
            undo: $('undo'), hint: $('hint'), menu: $('menu'),
            menuDialog: $('menu-dialog'), log: $('log'), restart: $('restart'), endHole: $('end-hole'), newGame: $('new-game'),
            stuck: $('stuck'), stuckTitle: $('stuck-title'), stuckSub: $('stuck-sub'), stuckEnd: $('stuck-end'), stuckBack: $('stuck-back'),
            result: $('result'), resultTitle: $('result-title'), resultSub: $('result-sub'), resultList: $('result-list'), resultBest: $('result-best'), again: $('again'),
            help: $('help'), toast: $('toast')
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
        this.resultAction = null; // 結果の「もう一度」「次のホール」を押したときの動き

        $('symbols').innerHTML = symbolsSvg();
        $('title-art').innerHTML = [cardOf(0, 0), cardOf(1, 12), cardOf(3, 6), cardOf(2, 5)].map((card, i) => cardHtml(card, { cls: `fan-${i}` })).join('');
        renderHelpPictures(document);
        this.buildBoard();
        this.bind();
        setInterval(() => this.updateInfo(), 500);
    }

    loadSettings() {
        const raw = load('settings');
        return { solvable: raw?.solvable !== false, wrap: raw?.wrap === true };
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
        this.hud.innerHTML = '<span>残り<b data-hud="left">0</b></span><span>山札<b data-hud="stock">0</b></span><span data-hud-round>合計<b data-hud="total">0</b></span>';
        board.append(this.hud);
        this.hudEls = Object.fromEntries([...this.hud.querySelectorAll('[data-hud]')].map(el => [el.dataset.hud, el]));
        this.hudRound = this.hud.querySelector('[data-hud-round]');
        new ResizeObserver(() => {
            if (this.els.game.hidden) return;
            this.measure();
            this.render(true);
        }).observe(board);
    }

    // 場の大きさから、札の大きさと置き場所を決める（横は7列が収まる幅）
    measure() {
        const { board } = this.els;
        const W = board.clientWidth;
        const H = board.clientHeight;
        if (!W || !H) return;
        const gap = W < 430 ? 4 : 7;
        const hudH = 28;
        const gapMin = 12;
        const big = BIG; // 山札と捨て札は、場札より大きく描く
        const rowMin = 0.34; // 列の札を重ねる間隔の下限（札の高さに対して。左上の数字が読める）
        let cw = Math.floor((W - gap * (COLUMNS - 1)) / COLUMNS);
        let ch = Math.round(cw * 1.45);
        // 高さが足りない画面では、札を小さくする
        const maxCh = Math.floor((H - hudH - gapMin - 4) / (1 + (COLUMN_SIZE - 1) * rowMin + big));
        if (ch > maxCh) {
            ch = maxCh;
            cw = Math.round(ch / 1.45);
        }
        const pitch = cw + gap;
        const left = Math.floor((W - ((COLUMNS - 1) * pitch + cw)) / 2);
        const step = Math.min(ch * 0.7, (H - hudH - gapMin - ch - ch * big - 4) / (COLUMN_SIZE - 1));
        // 余った高さは、上と、場札と山札の間に分ける
        const rest = Math.max(0, H - (hudH + (COLUMN_SIZE - 1) * step + ch + gapMin + ch * big));
        const top = Math.min(40, Math.round(rest * 0.2));
        const gapY = gapMin + Math.min(40, Math.round(rest * 0.4));
        const bigW = Math.round(cw * big);
        const stockX = Math.round((W - (2 * bigW + 14)) / 2);
        this.metrics = { W, H, cw, ch, gap, pitch, left, step, hudH, top, big, bigW, stockX, wasteX: stockX + bigW + 14, lowY: Math.round(top + hudH + (COLUMN_SIZE - 1) * step + ch + gapY) };
        board.style.setProperty('--cw', `${cw}px`);
        board.style.setProperty('--ch', `${ch}px`);
        const put = (el, x, y, scale = 1) => { el.style.transform = `translate(${x}px, ${y}px) scale(${scale})`; };
        put(this.slots.s, stockX, this.metrics.lowY, big);
        put(this.slots.f, this.metrics.wasteX, this.metrics.lowY, big);
        put(this.hud, 0, top);
        this.hud.style.width = `${W}px`;
        this.hud.style.height = `${hudH}px`;
    }

    // 場札の位置（col 列の、奥から row 番目）
    cellPos(col, row) {
        const { left, pitch, step, top, hudH } = this.metrics;
        return { x: Math.round(left + col * pitch), y: Math.round(top + hudH + row * step) };
    }

    // 局面から、札ごとの位置を決める
    positions(game) {
        const { lowY, stockX, wasteX, big } = this.metrics;
        const out = new Array(SUITS * RANKS);
        game.columns.forEach((column, col) => {
            column.forEach((card, row) => {
                out[card] = { ...this.cellPos(col, row), z: 10 + row, up: true, place: 't', col, blocked: row < column.length - 1 };
            });
        });
        game.stock.forEach((card, index) => {
            out[card] = { x: stockX, y: lowY, z: index, up: false, place: 's', index, scale: big };
        });
        game.waste.forEach((card, index) => {
            out[card] = { x: wasteX, y: lowY, z: 40 + index, up: true, place: 'f', index, scale: big };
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
            // 捨て札の下の札は見えないので、描かない（重なった札の数を減らす）
            el.classList.toggle('buried', p.place === 'f' && p.index < game.waste.length - 3);
            this.setFace(card, !p.up, instant);
        });
        if (instant) {
            void this.els.board.offsetWidth;
            this.cardEls.forEach(el => el.classList.remove('no-anim'));
        }
        this.where = next;
        this.slots.s.classList.toggle('spent', !game.stock.length);
        const s = this.session;
        const round = s?.mode === 'round';
        this.hudRound.hidden = !round;
        this.hudEls.left.textContent = String(remainingCount(game));
        this.hudEls.stock.textContent = String(game.stock.length);
        this.hudEls.total.textContent = round ? String(this.roundTotal() + (s.done ? 0 : remainingCount(game))) : '0';
        this.updateInfo();
        this.updateActions();
    }

    // ここまでに終えたホールの残り枚数の合計
    roundTotal() {
        return (this.session?.scores ?? []).reduce((sum, n) => sum + n, 0);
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

    // 残りが減った知らせ（捨て札のあたりに浮かべる）
    pop(text, kind = '') {
        if (!this.metrics || !Motion.enabled()) return;
        const el = document.createElement('div');
        el.className = `pop ${kind}`;
        el.textContent = text;
        el.style.left = `${this.metrics.wasteX + this.metrics.bigW / 2}px`;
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
        this.cancelPrompt?.();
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
        if (!raw || !['free', 'round'].includes(raw.mode) || !Array.isArray(raw.commands)) return null;
        if (!Number.isInteger(raw.seed) && !(raw.mode === 'round' && raw.seed === null)) return null;
        return raw;
    }

    refreshTitle() {
        this.disarm();
        const { solvable, wrap } = this.settings;
        this.els.solvable.setAttribute('aria-checked', String(solvable));
        this.els.wrap.setAttribute('aria-checked', String(wrap));
        const saved = this.freeSave();
        this.els.resume.hidden = !saved;
        document.getElementById('start-round').className = saved ? 'btn secondary' : 'btn primary'; // 途中の対局があるときは「続きから」が主
        if (saved) this.els.resume.textContent = saved.mode === 'round' ? `続きから（ラウンド ${Math.min(HOLES, (saved.hole ?? 0) + 1)}/${HOLES}）` : '続きから（練習）';
        const key = jstDateKey();
        const { status, entry } = dailyStatus(load('daily'), key, wrap);
        const note = { new: '', playing: '・途中', done: entry?.done ? `・済 残り${entry.done.left}枚` : '' }[status];
        this.els.dailyNote.textContent = `${dateLabel(key)}${note}`;
        const mode = modeOf(this.stats, wrap);
        const lines = [];
        const free = [];
        if (mode.free.played) free.push(`${mode.free.won}回全部取り（${mode.free.played}回）`);
        if (mode.free.bestLeft !== null) free.push(`最少 ${mode.free.bestLeft}枚`);
        if (mode.free.bestMs) free.push(`最短 ${formatTime(mode.free.bestMs)}`);
        if (free.length) lines.push(`練習 ${free.join('・')}`);
        if (mode.round.played) lines.push(`ラウンド ${mode.round.played}回${mode.round.bestTotal !== null ? `・合計の最少 ${mode.round.bestTotal}枚` : ''}`);
        const streak = dailyStreak(this.stats, key);
        if (streak > 1) lines.push(`今日の問題 ${streak}日連続`);
        this.els.record.innerHTML = lines.map(line => `<span>${line}</span>`).join('');
    }

    setBusy(text) {
        this.els.busy.hidden = !text;
        if (text) this.els.busyText.textContent = text;
    }

    // ---- 始める ----

    // 消すと失われる、途中の対局があるか（手を動かしていない対局は数えない）
    hasUnfinished() {
        const raw = this.freeSave();
        return Boolean(raw && (raw.commands.length || raw.moved || (raw.mode === 'round' && raw.scores?.length)));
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
    async pickSeed(base, mustSolve, wrap) {
        if (!mustSolve) return base;
        const token = ++this.dealToken;
        this.locked = true;
        this.setBusy('配置を選んでいます…');
        await wait(30);
        let seed = null;
        let first = null;
        for (const candidate of solvableCandidates(base, { wrap })) {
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
        if (raw.recorded) return;
        const wrap = raw.wrap === true;
        this.freshStats();
        if (raw.mode === 'round') {
            if (!raw.commands.length && !(raw.scores ?? []).length && !raw.moved) return;
            recordRound(this.stats, wrap, {});
            recordResult({ game: GAME, id: `${GAME}-round-${raw.roundSeed}`, outcome: 'loss' });
        } else {
            if (!raw.commands.length && !raw.moved) return;
            recordFree(this.stats, wrap, {});
            recordResult({ game: GAME, id: `${GAME}-${raw.seed}`, outcome: 'loss' });
        }
        this.keepStats();
    }

    hideCards() {
        this.game = null;
        this.session = null;
        this.where = null;
        this.cardEls.forEach(el => { el.hidden = true; });
        this.updateInfo();
        this.updateActions();
    }

    async startFreeGame() {
        save('start', this.settings);
        this.cancelResult?.(); // 上がった直後に始めても、前の結果の窓を出さない
        this.closeDialogs();
        this.persist();
        this.stopTimer();
        const { solvable, wrap } = this.settings;
        this.hideCards();
        this.showGame();
        const seed = await this.pickSeed(createSeed(), solvable, wrap);
        if (seed === null) return;
        // 途中の対局は、次の配置が決まって始まる直前に消す（選んでいる間にやめれば残る）
        this.abandonFreeSave();
        this.begin({ mode: 'free', seed, wrap, solvable, elapsed: 0, hints: 0 }, [], true);
    }

    async startRound() {
        save('start', this.settings);
        this.cancelResult?.(); // 上がった直後に始めても、前の結果の窓を出さない
        this.closeDialogs();
        this.persist();
        this.stopTimer();
        const { solvable, wrap } = this.settings;
        this.hideCards();
        this.showGame();
        await this.enterHole({ mode: 'round', seed: null, wrap, solvable, elapsed: 0, hints: 0, roundSeed: createSeed(), hole: 0, scores: [] }, true);
    }

    // ラウンドのホールに入る（seed が null なら、配置を選ぶ）。replacing は、新しいラウンドで途中の対局と置き換えるとき
    async enterHole(session, replacing = false) {
        const base = mixSeed(session.roundSeed, session.hole);
        const seed = session.seed ?? await this.pickSeed(base, session.solvable, session.wrap);
        if (seed === null) return;
        if (replacing) this.abandonFreeSave();
        this.begin({ ...session, seed, done: false }, [], true);
    }

    async resumeFree() {
        const raw = this.freeSave();
        if (!raw) return this.refreshTitle();
        this.hideCards();
        this.showGame();
        const session = {
            mode: raw.mode, seed: raw.seed, wrap: raw.wrap === true, solvable: raw.solvable !== false,
            elapsed: Number(raw.elapsed) || 0, hints: Number(raw.hints) || 0, recorded: raw.recorded === true, moved: raw.moved === true
        };
        if (raw.mode === 'round') {
            Object.assign(session, { roundSeed: raw.roundSeed >>> 0, hole: Math.min(HOLES - 1, Number(raw.hole) || 0), scores: (raw.scores ?? []).map(Number).filter(Number.isInteger) });
            if (raw.seed === null) return this.enterHole(session);
        }
        this.begin(session, raw.commands, false);
    }

    async startDaily() {
        const key = jstDateKey();
        const { wrap } = this.settings;
        const { status, entry } = dailyStatus(load('daily'), key, wrap);
        if (status === 'done') {
            const { left, ms, hints = 0 } = entry.done;
            return this.showHoleResult({ mode: 'daily', daily: key, left, ms, hints, best: {}, cleared: left === 0 });
        }
        this.persist();
        this.stopTimer();
        this.hideCards();
        this.showGame();
        if (status === 'playing') {
            return this.begin({ mode: 'daily', dailyKey: key, seed: entry.seed, wrap, solvable: true, elapsed: Number(entry.elapsed) || 0, hints: Number(entry.hints) || 0 }, entry.commands, false);
        }
        const seed = await this.pickSeed(dailyBaseSeed(key, wrap), true, wrap);
        if (seed === null) return;
        this.begin({ mode: 'daily', dailyKey: key, seed, wrap, solvable: true, elapsed: 0, hints: 0 }, [], true);
    }

    begin(session, commands, deal) {
        let game;
        try {
            game = replay({ seed: session.seed, wrap: session.wrap, commands });
        } catch {
            // 保存が壊れていたら、同じ配置の最初から
            game = createGame({ seed: session.seed, wrap: session.wrap });
        }
        this.session = { ...session, done: false };
        this.game = game;
        this.clearHint();
        this.where = null;
        this.els.modeLabel.textContent = this.modeLabel(session);
        if (deal && Motion.enabled()) {
            // 山札の位置に重ねてから、配る
            this.cardEls.forEach((el, card) => {
                el.hidden = false;
                el.classList.add('no-anim');
                el.style.transform = `translate(${this.metrics.stockX}px, ${this.metrics.lowY}px) scale(${this.metrics.big})`;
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
        // 行き詰まりのまま閉じていたら、確認を出す
        if (game.commands.length && !game.won && isStuck(game)) this.promptEnd();
    }

    modeLabel(s) {
        const kind = s.mode === 'daily' ? `今日の問題 ${dateLabel(s.dailyKey)}` : s.mode === 'round' ? `ラウンド ${s.hole + 1}/${HOLES}` : '練習';
        const detail = s.mode === 'daily' ? '' : s.solvable ? '・解ける配置' : '・シードのまま';
        return `${kind}${detail}${s.wrap ? '・A K つなぐ' : ''}`;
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
        this.session = { mode: 'online', online: true, seed: game.seed, wrap: game.wrap, elapsed: 0, hints: 0, done: game.won || isStuck(game) };
        this.game = game;
        this.clearHint();
        this.where = null;
        this.showGame();
        this.els.modeLabel.textContent = `オンライン${game.wrap ? '・A K つなぐ' : ''}`;
        if (!game.commands.length && Motion.enabled()) {
            // 山札の位置に重ねてから、配る
            this.cardEls.forEach((el, card) => {
                el.hidden = false;
                el.classList.add('no-anim');
                el.style.transform = `translate(${this.metrics.stockX}px, ${this.metrics.lowY}px) scale(${this.metrics.big})`;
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
        if (s.mode === 'daily') save('daily', withDailyEntry(load('daily'), s.dailyKey, s.wrap, entry));
        else saveResume('save', { ...entry, mode: s.mode, wrap: s.wrap, solvable: s.solvable, ...(s.mode === 'round' ? { roundSeed: s.roundSeed, hole: s.hole, scores: s.scores } : {}) });
    }

    updateInfo() {
        this.els.moves.textContent = String(this.game ? this.game.commands.length : 0);
        this.els.time.textContent = formatTime(this.elapsedNow());
    }

    updateActions() {
        const game = this.game;
        const playing = Boolean(game) && !game.won && !this.session?.done;
        this.els.undo.disabled = !playing || !game.commands.length || this.locked;
        this.els.hint.disabled = !playing || this.locked;
        // オンラインでは、元に戻す・ヒントを出さない
        this.els.undo.hidden = this.isOnline;
        this.els.hint.hidden = this.isOnline;
    }

    // ---- 操作 ----

    play(command, { quiet = false } = {}) {
        const game = this.game;
        if (!game || game.won || this.locked || this.session?.done) return false;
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
            if (first.type === 'take') this.pop(first.left ? `残り ${first.left}` : '全部取った！', first.left ? '' : 'bonus');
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
        } else if (won) this.finishWon();
        else {
            this.persist();
            if (!quiet && isStuck(game)) this.cancelPrompt = Motion.afterIdle(() => { if (this.game && isStuck(this.game)) this.promptEnd(); }, 350);
        }
        return true;
    }

    undoMove() {
        if (!this.game || this.game.won || this.locked || this.isOnline || this.session?.done) return;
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
            if (s.mode === 'round') return;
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

    // 場札を押した：一番下の札で、捨て札と続く数なら取る
    tapColumn(col, cardEl) {
        const error = takeError(this.game, col);
        if (error || !this.play({ type: 'take', col })) this.shake(cardEl);
    }

    onBoardClick(event) {
        if (this.locked || !this.game || this.game.won || this.session?.done) return;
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
        if (p.place === 't') this.tapColumn(p.col, cardEl);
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
        if (!game || game.won || this.locked || this.isOnline || this.session?.done) return;
        this.clearHint();
        this.locked = true;
        this.updateActions();
        this.setBusy('手順を探しています…');
        await wait(30);
        const hint = suggest(game);
        this.setBusy(null);
        this.locked = false;
        this.updateActions();
        if (this.game !== game) return;
        this.session.hints++;
        this.persist();
        music.play('select');
        if (hint.kind === 'dead') {
            const back = hint.undo ? `${hint.undo}手 戻すと、全部取れる局面に戻ります` : 'これ以上は、残りを減らせません';
            return this.toast(`ここからは全部取れません。${back}`, 4200);
        }
        if (!hint.command) return this.toast('動かせる手がありません。元に戻すか、ホールを終えてください', 4200);
        this.markCommand(hint.command);
        const note = hint.kind === 'guess' ? '（全部取れるかは分かりません）' : hint.kind === 'best' ? `（全部は取れません。最少 ${hint.left}枚まで減らせます）` : '';
        this.toast(`${commandText(game, hint.command)}${note}`, hint.kind === 'best' ? 4200 : 2800);
    }

    markCommand(command) {
        const game = this.game;
        if (command.type === 'draw') {
            if (game.stock.length) this.mark(this.cardEls[game.stock[game.stock.length - 1]]);
            else this.mark(this.slots.s);
            return;
        }
        this.mark(this.cardEls[game.columns[command.col].at(-1)]);
    }

    // ---- ホールの終わり ----

    // 全部取った：すぐ記録に入れて、結果を出す
    finishWon() {
        const info = this.commitHole();
        music.play('win');
        this.updateActions();
        this.cancelResult = Motion.afterIdle(() => this.showHoleResult(info), 600);
    }

    // 動かせる手がなくなった・メニューから終えたい：確認を出す（まだ記録に入れない）
    promptEnd() {
        const game = this.game;
        const s = this.session;
        if (!game || !s || s.done || s.online || game.won || this.els.stuck.open) return;
        const stuck = isStuck(game);
        const { stuckTitle, stuckSub, stuckEnd, stuckBack, stuck: dialog } = this.els;
        stuckTitle.textContent = stuck ? '動かせる手がありません' : 'このホールを終えますか？';
        stuckSub.textContent = `残り ${remainingCount(game)}枚`;
        stuckEnd.textContent = 'このホールを終える';
        stuckBack.textContent = stuck ? '元に戻す' : '続ける';
        this.stuckUndo = stuck;
        this.closeDialogs();
        dialog.showModal();
    }

    // ホールを記録に入れて、結果に出す値を返す（1つのホールで1回だけ）
    commitHole() {
        const s = this.session;
        this.stopTimer();
        s.done = true;
        const left = remainingCount(this.game);
        const cleared = left === 0;
        const ms = Math.round(s.elapsed);
        const info = { mode: s.mode, left, ms, hints: s.hints, best: {}, cleared };
        if (!s.recorded) this.freshStats();
        // 結果が付いたあとのやり直しは、記録に入れない
        if (s.recorded) {
            if (s.mode !== 'daily') saveResume('save', null);
        } else if (s.mode === 'daily') {
            recordDaily(this.stats, s.dailyKey, { left, ms });
            save('daily', withDailyEntry(load('daily'), s.dailyKey, s.wrap, { seed: s.seed, done: { left, ms, hints: s.hints } }));
            recordResult({ game: GAME, id: dailyResultId(s.dailyKey, s.wrap), outcome: cleared ? 'win' : 'loss' });
            info.daily = s.dailyKey;
        } else if (s.mode === 'round') {
            s.scores = [...s.scores, left];
            const total = this.roundTotal();
            Object.assign(info, { hole: s.hole, scores: s.scores, total, last: s.hole === HOLES - 1 });
            if (info.last) {
                info.best = recordRound(this.stats, s.wrap, { total, hints: s.hints });
                saveResume('save', null);
                recordResult({ game: GAME, id: `${GAME}-round-${s.roundSeed}`, outcome: total <= ROUND_PAR ? 'win' : 'loss' });
            } else {
                // 次のホールの配置は、始めるときに選ぶ（途中でやめても、続きから次のホールに入れる）
                saveResume('save', { mode: 'round', seed: null, commands: [], wrap: s.wrap, solvable: s.solvable, elapsed: Math.round(s.elapsed), hints: s.hints, roundSeed: s.roundSeed, hole: s.hole + 1, scores: s.scores });
            }
        } else {
            info.best = recordFree(this.stats, s.wrap, { cleared, left, ms, hints: s.hints });
            saveResume('save', null);
            recordResult({ game: GAME, id: `${GAME}-${s.seed}`, outcome: cleared ? 'win' : 'loss' });
        }
        if (!s.recorded) this.keepStats();
        this.render();
        return info;
    }

    // 結果（ホールごと。ラウンドは最後のホールで、合計と全ホールを見せる）
    showHoleResult(info) {
        const { resultTitle, resultSub, resultList, resultBest, again, result } = this.els;
        const rows = [];
        let again_ = 'もう一度';
        let action = () => startSame(this);
        resultSub.textContent = '';
        if (info.mode === 'round') {
            const holes = info.scores.join(' ');
            if (info.last) {
                resultTitle.textContent = 'ラウンド終了';
                resultSub.textContent = info.total <= ROUND_PAR ? `合計 ${ROUND_PAR} 枚以下で、勝ちです` : '';
                rows.push(['合計の残り枚数', `${info.total}枚`], ['パー', `${ROUND_PAR}枚`], ['ホール別（残り枚数）', holes], ['タイム', formatTime(info.ms)], ['ヒント', info.hints ? `${info.hints}回` : 'なし']);
                action = () => startSame(this, 'startRound');
            } else {
                resultTitle.textContent = info.cleared ? `ホール ${info.hole + 1}：全部取った！` : `ホール ${info.hole + 1} 終了`;
                rows.push(['このホール', `残り ${info.left}枚`], ['ここまでの合計', `${info.total}枚`], ['終えたホール', `${info.hole + 1} / ${HOLES}`], ['タイム', formatTime(info.ms)]);
                again_ = '次のホール';
                action = () => this.nextHole();
            }
        } else {
            resultTitle.textContent = info.cleared ? '全部取りきった！' : 'ホール終了';
            const days = info.daily ? dailyStreak(this.stats, info.daily) : 0;
            resultSub.textContent = info.daily ? `今日の問題 ${dateLabel(info.daily)}${days > 1 ? `・${days}日連続` : ''}` : '';
            rows.push(['残り枚数', `${info.left}枚`], ['タイム', formatTime(info.ms)], ['ヒント', info.hints ? `${info.hints}回` : 'なし']);
            if (info.mode === 'daily') {
                // 今日の問題のあとで途中の対局があれば、捨てずに続きへ戻る
                again_ = this.hasUnfinished() ? '続きから' : '練習を始める';
                action = () => this.playAgain();
            }
        }
        resultList.innerHTML = rows.map(([name, value]) => `<dt>${name}</dt><dd>${value}</dd>`).join('');
        const updated = [info.best.bestLeft && '残り枚数の最少', info.best.bestMs && '最短のタイム', info.best.bestTotal && '合計の最少'].filter(Boolean);
        resultBest.hidden = !updated.length;
        resultBest.textContent = updated.length ? `${updated.join('と')}を更新しました` : '';
        again.textContent = again_;
        this.resultAction = action;
        if (!result.open) result.showModal();
    }

    playAgain() {
        if (!this.hasUnfinished()) return this.startFreeGame();
        this.closeDialogs();
        this.cancelResult?.();
        this.cancelPrompt?.();
        this.stopTimer();
        return this.resumeFree();
    }

    async nextHole() {
        this.closeDialogs();
        const s = this.session;
        if (!s || s.mode !== 'round') return;
        const { mode, wrap, solvable, elapsed, hints, roundSeed, hole, scores } = s;
        this.hideCards();
        this.session = { mode, wrap, solvable, elapsed, hints, roundSeed, hole: hole + 1, scores, seed: null };
        await this.enterHole(this.session);
    }

    // ---- メニュー・知らせ ----

    openMenu() {
        this.disarm();
        const s = this.session;
        const lines = [];
        if (this.game && s) {
            const sim = createGame({ seed: s.seed, wrap: s.wrap });
            for (const command of this.game.commands) {
                lines.push(commandText(sim, command));
                applyCommand(sim, command);
            }
        }
        this.els.log.innerHTML = lines.map(line => `<li>${line}</li>`).join('');
        this.els.restart.disabled = !this.game || (s?.done && s.mode === 'round');
        // オンラインでは、やり直す・新しいゲームを出さない
        this.els.restart.hidden = this.isOnline;
        this.els.newGame.hidden = this.isOnline;
        this.els.endHole.hidden = this.isOnline;
        this.els.endHole.disabled = !this.game || Boolean(s?.done);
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
        const toggle = (key) => () => {
            this.settings[key] = !this.settings[key];
            save('settings', this.settings);
            music.play('select');
            this.refreshTitle();
        };
        els.solvable.addEventListener('click', toggle('solvable'));
        els.wrap.addEventListener('click', toggle('wrap'));
        els.startRound.addEventListener('click', event => this.confirmTwice(els.startRound, event, this.hasUnfinished(), 'やめて新しく？', () => this.startRound()));
        els.startFree.addEventListener('click', event => this.confirmTwice(els.startFree, event, this.hasUnfinished(), 'やめて新しく？', () => this.startFreeGame()));
        els.resume.addEventListener('click', () => this.resumeFree());
        els.daily.addEventListener('click', () => this.startDaily());
        $('home').addEventListener('click', () => (this.isOnline && this.onlineLeave ? this.onlineLeave() : this.showTitle()));
        $('open-help-title').addEventListener('click', () => els.help.showModal());
        $('open-help-game').addEventListener('click', () => els.help.showModal());
        document.querySelectorAll('dialog .close').forEach(button => button.addEventListener('click', () => button.closest('dialog').close()));
        // 外側（背景）を押したら閉じる（結果と、ホールを終える確認は閉じない）
        document.querySelectorAll('dialog').forEach(dialog => dialog.addEventListener('click', event => {
            if (event.target === dialog && dialog !== els.result && dialog !== els.stuck) dialog.close();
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
        els.endHole.addEventListener('click', () => this.promptEnd());
        els.newGame.addEventListener('click', event => this.confirmTwice(els.newGame, event, this.hasUnfinished(), 'やめて新しく？', () => this.startFreeGame()));
        els.stuckEnd.addEventListener('click', () => {
            els.stuck.close();
            if (!this.session || this.session.done) return;
            this.showHoleResult(this.commitHole());
        });
        els.stuckBack.addEventListener('click', () => {
            els.stuck.close();
            if (this.stuckUndo) this.undoMove();
        });
        els.again.addEventListener('click', () => this.resultAction?.());
        $('result-home').addEventListener('click', () => {
            this.closeDialogs();
            this.showTitle();
        });

        // 別のタブを見ている間は、時間を止める
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) {
                this.persist();
                this.stopTimer();
            } else if (!els.game.hidden && this.game?.commands.length && !this.game.won && !this.session?.done) {
                this.startTimer();
            }
        });
        window.addEventListener('pagehide', () => this.persist());
    }
}
