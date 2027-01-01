/**
 * カップルの画面
 *
 * 札は52枚の要素を作り置きし、局面から決まる位置へ transform で動かす（動きは CSS の transition）
 * 上の段は、左から山札・今の札・案内。その下が、横8×縦6の場（48マス）
 * 札を押して選び、同じ数字で、どちらも空きに接している札を押すと取れる。今の札は、空きのマスを押すとそこに置ける
 * 操作はすべて play() から game.js の applyCommand に通す。途中経過は、操作のたびに端末へ保存する
 * オンライン（同じ配牌で競う）：配られたシードの配牌を beginOnline で出す。記録・保存・ヒント・元に戻す・やり直しは使わない。操作のたびに race.changed()
 */

import {
    createGame, applyCommand, replay, undo, currentCard, isFree, fieldCount, legalCommands, pairCommand, commandError,
    rankOf, CARDS, COLS, ROWS, CELLS
} from './game.js';
import { levelCandidates, normalizeDifficulty, DIFFICULTIES } from './solver.js';
import { suggest, commandText, reasonText, undoCountToSolvable } from './hint.js';
import { normalizeStats, recordGame, formatTime } from './stats.js';
import { load, save, saveResume } from './storage.js';
import { symbolsSvg, createCardElement, cardHtml } from './art.js';
import { renderHelpPictures } from './help-pictures.js';
import { music } from './music.js';
import { createSeed } from './random.js';
import * as Motion from './motion/motion.js';
import { recordResult } from './netplay/user-stats.js';

const GAME = 'couple';
const GAP_TOP = 8; // 上の段と場のあいだ
export const EMPTY_GUARD_MS = 400; // 札を取ったマスは、この間「置く」を受け付けない（二度押しの2回目で、今の札を置かないように）

const CONFIRM_GUARD_MS = 450; // 二度押しの確かめで、続けざまの2回目を受け付けない間
const CONFIRM_MS = 4000; // 確かめの表示を戻すまで

const $ = (id) => document.getElementById(id);
const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));

// 自由に遊んだ対局の「もう一度」は、始めたときの設定で始める（タイトルの選びは変えない）
function startSame(ui) {
    const used = load('start');
    if (!used) return ui.startFree();
    const chosen = ui.difficulty;
    ui.difficulty = used.difficulty;
    try {
        return ui.startFree();
    } finally {
        ui.difficulty = chosen;
    }
}

/**
 * 知らせを出す上端の位置。いつもの場所（box）が、光らせた札（marks）に重なるときだけ、重ならない場所のうちいちばん下を返す
 * 動かさなくてよいとき・空いた場所がないときは null
 */
export function toastTop(box, marks, gap = 8) {
    const height = box.bottom - box.top;
    const hits = top => marks.some(m => m.left < box.right && m.right > box.left && m.top < top + height + gap && m.bottom > top - gap);
    if (!hits(box.top)) return null;
    const tops = marks.map(m => m.top - gap - height).filter(top => top >= gap && top < box.top && !hits(top));
    return tops.length ? Math.max(...tops) : null;
}

export default class UI {
    constructor() {
        this.els = {
            title: $('screen-title'), game: $('screen-game'), board: $('board'), busy: $('busy'), busyText: $('busy-text'),
            start: $('start'), resume: $('resume'), record: $('record'), difficulty: $('difficulty'),
            modeLabel: $('mode-label'), moves: $('moves'), time: $('time'), left: $('left'),
            undo: $('undo'), hint: $('hint'), hintLabel: $('hint-label'), menu: $('menu'),
            menuDialog: $('menu-dialog'), log: $('log'), restart: $('restart'), newGame: $('new-game'),
            result: $('result'), resultTitle: $('result-title'), resultSub: $('result-sub'), resultList: $('result-list'), resultBest: $('result-best'), again: $('again'),
            help: $('help'), toast: $('toast')
        };
        // 前の版が残した保存（今日の問題・設定）を消す
        save('daily', null);
        save('settings', null);
        this.stats = normalizeStats(load('stats'));
        this.difficulty = normalizeDifficulty(load('difficulty')); // 次に配る配置の難しさ
        this.game = null;
        this.session = null; // { mode: 'free' | 'online', seed, elapsed, hints, done, ... }
        this.race = null; // オンラインの対戦の進め方（solo-race-kit の SoloRaceSession。online.js が渡す）
        this.onlineLeave = null; // オンラインの対戦中の「ホーム」（online.js が決める。確認してから部屋を出る）
        this.metrics = null;
        this.where = null; // 札ごとの位置と場所（render が作る）
        this.faceDown = new Array(CARDS).fill(true); // 札ごとの、伏せているか（動きの途中でも、最後の向きに合わせる）
        this.selected = null; // 選んでいる札：{ from: 's' }（今の札）か { from: 'f', cell }
        this.emptiedAt = new Map(); // 札を取って空いたマス → 空いた時刻
        this.locked = false; // 自動で上がる・配置を選ぶ間は、操作を受けない
        this.dealToken = 0;
        this.timerSince = null;
        this.hinted = [];
        this.rescue = 0; // 取りきれないと分かっているとき、戻す手数（ヒントのボタンが「N手戻す」になる）
        this.rescueAt = 0;
        this.armed = null; // 2回押しの確かめを待っているボタン
        this.paused = false; // 窓を開いている間、時間を止めている

        $('symbols').innerHTML = symbolsSvg();
        // タイトルの絵：同じ数字の2枚（カップル）が、並ぶ
        $('title-art').innerHTML = [[0, 6], [1, 6], [2, 11], [3, 11]].map(([suit, rank], i) => cardHtml(suit * 13 + rank, { cls: `fan-${i}` })).join('');
        renderHelpPictures(document);
        this.buildBoard();
        this.bind();
        setInterval(() => this.updateInfo(), 500);
    }

    // ---- 場の部品 ----

    buildBoard() {
        const { board } = this.els;
        this.slots = {};
        const places = ['s', 'c', ...Array.from({ length: CELLS }, (_, cell) => cell)];
        for (const place of places) {
            const slot = document.createElement('div');
            slot.className = 'slot';
            slot.dataset.place = String(place);
            board.append(slot);
            this.slots[place] = slot;
        }
        this.tip = document.createElement('div');
        this.tip.className = 'tip';
        board.append(this.tip);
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

    // 場の大きさから、札の大きさと置き場所を決める
    measure() {
        const { board } = this.els;
        const W = board.clientWidth;
        const H = board.clientHeight;
        if (!W || !H) return;
        const gap = W < 430 ? 4 : 6;
        let cw = Math.floor((W - gap * (COLS - 1)) / COLS);
        let ch = Math.round(cw * 1.4);
        // 高さが足りない画面では、札を小さくする（上の段1つと、場の ROWS 段）
        const needH = (ROWS + 1) * ch + (ROWS - 1) * gap + GAP_TOP;
        if (needH > H) {
            ch = Math.floor((H - (ROWS - 1) * gap - GAP_TOP) / (ROWS + 1));
            cw = Math.round(ch / 1.4);
        }
        const span = cw * COLS + gap * (COLS - 1);
        const left = Math.floor((W - span) / 2);
        const colX = (c) => left + c * (cw + gap);
        const gridY = ch + GAP_TOP;
        const cellY = (r) => gridY + r * (ch + gap);
        this.metrics = { W, H, cw, ch, gap, colX, cellY, span };
        board.style.setProperty('--cw', `${cw}px`);
        board.style.setProperty('--ch', `${ch}px`);
        const put = (el, x, y) => { el.style.transform = `translate(${x}px, ${y}px)`; };
        put(this.slots.s, colX(0), 0);
        put(this.slots.c, colX(1), 0);
        for (let cell = 0; cell < CELLS; cell++) put(this.slots[cell], colX(cell % COLS), cellY(Math.floor(cell / COLS)));
        // 今の札（左端）と、次に出る5枚（右へ並ぶ）のあとの、右の2列
        put(this.tip, colX(COLS - 2), 0);
        this.tip.style.width = `${(cw + gap) * 2 - gap}px`;
        this.tip.style.height = `${ch}px`;
    }

    // 局面から、札ごとの位置を決める（取った札は null）
    positions(game) {
        const { colX, cellY } = this.metrics;
        const out = new Array(CARDS).fill(null);
        // 山札は最初から全部表向き：一番上（今の札）が左端、次に出る札が右へ順に並ぶ
        game.stock.forEach((card, index) => {
            const depth = game.stock.length - 1 - index;
            out[card] = { x: colX(depth), y: 0, z: 20 - depth, up: true, place: 's', top: depth === 0 };
        });
        game.field.forEach((card, cell) => {
            if (card === null) return;
            out[card] = { x: colX(cell % COLS), y: cellY(Math.floor(cell / COLS)), z: 20, up: true, place: 'f', cell };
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
            el.classList.remove('dragging');
            if (!p) {
                // 取った札：消す（動きがなければ、すぐ見えなくする）
                el.classList.add('gone');
                el.hidden = instant || !Motion.enabled();
                if (!el.hidden) setTimeout(() => { if (this.where?.[card] === null) el.hidden = true; }, 280);
                return;
            }
            el.hidden = false;
            if (instant) el.classList.add('no-anim');
            const moved = !before || !before[card] || before[card].x !== p.x || before[card].y !== p.y;
            el.classList.remove('gone');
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
        this.renderTip();
        this.renderSelection();
        this.updateInfo();
        this.updateActions();
    }

    // 上の段の案内：山札の残りと、ルールの一言
    renderTip() {
        const game = this.game;
        const n = game.stock.length;
        this.tip.innerHTML = `<b>山札 ${n}枚</b><span>${game.won ? '全部取りました' : '左が今の札'}</span>`;
    }

    // 札の見た目：空きに接していない札は暗く、選んだ札は光らせ、取れる相手の札には印を付ける
    renderSelection() {
        const game = this.game;
        const sel = this.selected;
        const current = game ? currentCard(game) : undefined;
        if (sel && (!game || game.won || (sel.from === 's' && current === undefined) || (sel.from === 'f' && game.field[sel.cell] === null))) this.selected = null;
        const picked = this.selected ? (this.selected.from === 's' ? current : game.field[this.selected.cell]) : undefined;
        this.cardEls.forEach((el, card) => {
            const p = this.where?.[card];
            const blocked = !p || (p.place === 'f' && !isFree(game, p.cell));
            el.classList.toggle('blocked', Boolean(p) && blocked);
            el.classList.toggle('queued', Boolean(p) && p.place === 's' && !p.top);
            el.classList.toggle('selected', picked === card);
            el.classList.toggle('mate', picked !== undefined && picked !== card && Boolean(p) && !blocked && p.place === 'f' && rankOf(card) === rankOf(picked));
        });
        this.slots.c.classList.toggle('target', false);
        for (let cell = 0; cell < CELLS; cell++) this.slots[cell].classList.toggle('target', this.selected?.from === 's' && game.field[cell] === null);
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
        this.els.resume.hidden = !this.freeSave();
        this.els.start.className = this.els.resume.hidden ? 'btn primary' : 'btn secondary'; // 途中の対局があるときは「続きから」が主
        const difficulty = normalizeDifficulty(this.difficulty);
        this.els.difficulty.querySelectorAll('button').forEach(button => button.setAttribute('aria-checked', String(button.dataset.value === difficulty)));
        const line = (row, legacy) => {
            const parts = [`${row.won}勝（${row.played}回）`];
            if (legacy && row.bestMoves) parts.push(`最少 ${row.bestMoves}手`);
            if (row.noPlace) parts.push(`置かずに上がり ${row.noPlace}回`);
            if (row.bestMs) parts.push(`最短 ${formatTime(row.bestMs)}`);
            return parts.join('・');
        };
        const { free } = this.stats;
        const lines = [this.stats[difficulty].played ? line(this.stats[difficulty]) : 'この難しさの記録は、まだありません'];
        if (free.played) lines.push(`難しさのない記録：${line(free, true)}`);
        this.els.record.textContent = lines.join('\n');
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

    // 難しさに合う解ける配置を探す（ときどき描画へ戻る）。途中でやめたら null
    async pickSeed(base, difficulty) {
        const token = ++this.dealToken;
        this.locked = true;
        this.setBusy('配置を選んでいます…');
        await wait(30);
        let seed = null;
        let yielded = performance.now();
        for (const candidate of levelCandidates(base, difficulty)) {
            if (candidate.solved) seed = candidate.seed;
            else if (performance.now() - yielded > 16) {
                await wait(0);
                yielded = performance.now();
            }
            if (token !== this.dealToken) return null;
        }
        this.setBusy(null);
        this.locked = false;
        return seed;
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
        recordGame(this.stats, { won: false, difficulty: raw.difficulty });
        this.keepStats();
        recordResult({ game: GAME, id: `${GAME}-${raw.seed}`, outcome: 'loss' });
    }

    hideCards() {
        this.game = null;
        this.session = null;
        this.where = null;
        this.selected = null;
        this.rescue = 0;
        this.cardEls.forEach(el => { el.hidden = true; });
        this.updateInfo();
        this.updateActions();
    }

    async startFree() {
        save('start', { difficulty: this.difficulty });
        this.cancelResult?.(); // 上がった直後に始めても、前の結果の窓を出さない
        this.closeDialogs();
        this.paused = false;
        this.persist();
        this.stopTimer();
        this.hideCards();
        this.showGame();
        const difficulty = normalizeDifficulty(this.difficulty);
        const seed = await this.pickSeed(createSeed(), difficulty);
        if (seed === null) return;
        // 途中の対局は、次の配置が決まって始まる直前に消す（選んでいる間にやめれば残る）
        this.abandonFreeSave();
        this.begin({ mode: 'free', seed, difficulty, elapsed: 0, hints: 0 }, [], true);
    }

    resumeFree() {
        const raw = this.freeSave();
        if (!raw) return this.refreshTitle();
        this.showGame();
        this.begin({ mode: 'free', seed: raw.seed, difficulty: raw.difficulty, elapsed: Number(raw.elapsed) || 0, hints: Number(raw.hints) || 0, recorded: raw.recorded === true, moved: raw.moved === true }, raw.commands, false);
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
        this.selected = null;
        this.rescue = 0;
        this.clearHint();
        this.where = null;
        const level = DIFFICULTIES.find(item => item.id === session.difficulty);
        this.els.modeLabel.textContent = level ? `解ける配置・${level.label}` : '解ける配置';
        if (deal && Motion.enabled()) {
            // 山札の位置に重ねてから、配る
            const { colX } = this.metrics;
            this.cardEls.forEach((el, card) => {
                el.hidden = false;
                el.classList.remove('gone');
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
        if ((commands.length || session.moved) && !game.won) this.startTimer();
        // 行き詰まったまま保存した対局の続きは、開いたときにも知らせる
        if (commands.length && !game.won && !legalCommands(game).length) this.showDead('動かせる手がありません', undoCountToSolvable(game));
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
        this.session = { mode: 'online', online: true, seed: game.seed, elapsed: 0, hints: 0, done: game.won || !legalCommands(game).length };
        this.game = game;
        this.selected = null;
        this.rescue = 0;
        this.clearHint();
        this.where = null;
        this.showGame();
        this.els.modeLabel.textContent = 'オンライン';
        if (!game.commands.length && Motion.enabled()) {
            // 山札の位置に重ねてから、配る
            const { colX } = this.metrics;
            this.cardEls.forEach((el, card) => {
                el.hidden = false;
                el.classList.remove('gone');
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
        const entry = { seed: s.seed, ...(s.difficulty && { difficulty: s.difficulty }), commands: this.game.commands, elapsed: Math.round(s.elapsed), hints: s.hints, ...(s.recorded && { recorded: true }), ...(s.moved && { moved: true }) };
        saveResume('save', entry);
    }

    updateInfo() {
        this.els.moves.textContent = String(this.game ? this.game.commands.length : 0);
        this.els.time.textContent = formatTime(this.elapsedNow());
        this.els.left.textContent = String(this.game ? fieldCount(this.game) + this.game.stock.length : 0);
    }

    updateActions() {
        const game = this.game;
        const playing = Boolean(game) && !game.won;
        this.els.undo.disabled = !playing || !game.commands.length || this.locked;
        this.els.hint.disabled = !playing || this.locked;
        // 取りきれないと分かっている間は、ヒントのボタンから、取りきれる所まで戻れる
        const rescue = playing ? this.rescue : 0;
        this.els.hint.classList.toggle('accent', Boolean(rescue));
        this.els.hintLabel.textContent = rescue ? `${rescue}手戻す` : 'ヒント';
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
        this.selected = null;
        this.rescue = 0;
        const emptied = command.type === 'pair' ? [command.a, command.b] : command.type === 'take' ? [command.cell] : [];
        for (const cell of emptied) this.emptiedAt.set(cell, performance.now());
        this.startTimer();
        const won = result.events.some(event => event.type === 'win');
        if (!quiet && !won) music.play(command.type === 'place' ? 'place' : 'gain');
        this.render();
        if (this.isOnline) {
            // 結果は対戦の終わりに順位の窓で出す。上がるか行き詰まったら、race が確定を送る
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
        else {
            this.persist();
            if (!quiet && !legalCommands(game).length) this.showDead('動かせる手がありません', undoCountToSolvable(game));
        }
        return true;
    }

    undoMove() {
        if (!this.game || this.game.won || this.locked || this.isOnline) return;
        const before = undo(this.game);
        if (!before) return;
        this.game = before;
        this.session.moved = true; // 全部戻してからやめても、手を動かした回に数える
        this.selected = null;
        this.rescue = 0;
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
            this.begin({ ...s, mode: 'free', elapsed: 0, hints: 0, recorded: true, moved: false }, [], true);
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

    // 場を押した：札か、空きのマスか
    onTap(event) {
        if (this.locked || !this.game || this.game.won) return;
        const cardEl = event.target.closest('.card');
        if (cardEl) {
            const card = Number(cardEl.dataset.card);
            const p = this.where?.[card];
            if (!p) return;
            if (p.place === 's') return p.top ? this.tapCurrent() : this.toast('使えるのは、左端の今の札だけです', 1800);
            return this.tapField(p.cell);
        }
        const place = event.target.closest('.slot')?.dataset.place;
        if (place !== undefined && /^\d+$/.test(place)) this.tapEmpty(Number(place));
    }

    // 今の札を押した：選ぶ（もう一度押すと、選びなおす）
    tapCurrent() {
        this.selected = this.selected?.from === 's' ? null : { from: 's' };
        this.clearHint();
        music.play('select');
        this.renderSelection();
        if (this.selected) this.toast('同じ数字の札か、置きたい空きを押してください', 2200);
    }

    // 場の札を押した
    tapField(cell) {
        const game = this.game;
        const card = game.field[cell];
        const sel = this.selected;
        if (!isFree(game, cell)) {
            this.shake([card]);
            this.toast('となりに空きのある札だけ、取れます', 1800);
            return;
        }
        if (sel?.from === 'f' && sel.cell === cell) {
            this.selected = null;
            return this.renderSelection();
        }
        if (sel) {
            const command = sel.from === 's' ? { type: 'take', cell } : pairCommand(sel.cell, cell);
            if (!commandError(game, command)) return void this.play(command);
        }
        this.selected = { from: 'f', cell };
        this.clearHint();
        music.play('select');
        this.renderSelection();
    }

    // 空きのマスを押した：今の札があれば、そこへ置く
    tapEmpty(cell) {
        const game = this.game;
        if (this.selected?.from === 'f') {
            this.selected = null;
            return this.renderSelection();
        }
        if (performance.now() - (this.emptiedAt.get(cell) ?? -Infinity) < EMPTY_GUARD_MS) return;
        if (!game.stock.length) {
            music.play('error');
            return this.toast('山札がなくなったので、置く札はありません', 1800);
        }
        const command = { type: 'place', cell };
        if (commandError(game, command) || !this.play(command)) music.play('error');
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
        if (hint.kind === 'dead') return this.showDead('ここからは取りきれません', hint.undo);
        if (!hint.command) return this.showDead('動かせる手がありません', null);
        this.markCommand(hint.command);
        const reason = reasonText(game, hint.command);
        const note = hint.kind === 'guess' ? '（取りきれるかは分かりません）' : '';
        this.toast(`${commandText(game, hint.command)}${reason ? `。${reason}` : ''}${note}`, 4200);
    }

    // 詰み・手詰まりの知らせ。戻す手数が分かれば、ヒントのボタンを「N手戻す」にする
    showDead(head, count) {
        this.rescue = count ?? 0;
        this.rescueAt = performance.now();
        this.updateActions();
        this.toast(`${head}。${count ? `下の「${count}手戻す」で、取りきれる所まで戻れます` : '元に戻すか、新しいゲームを始めてください'}`, 4200);
    }

    // 取りきれる所まで戻す
    rescueNow() {
        const count = this.rescue;
        // ヒントを二度押ししただけでは、戻さない
        if (!count || !this.game || this.game.won || this.locked || performance.now() - this.rescueAt < EMPTY_GUARD_MS) return;
        this.game = replay({ seed: this.game.seed, commands: this.game.commands.slice(0, -count) });
        this.session.moved = true;
        this.selected = null;
        this.rescue = 0;
        this.clearHint();
        music.play('cancel');
        this.render();
        this.persist();
        this.toast(`${count}手戻しました`, 2200);
    }

    markCommand(command) {
        const game = this.game;
        if (command.type === 'pair') {
            this.mark(this.cardEls[game.field[command.a]]);
            this.mark(this.cardEls[game.field[command.b]]);
        } else if (command.type === 'take') {
            this.mark(this.cardEls[currentCard(game)]);
            this.mark(this.cardEls[game.field[command.cell]]);
        } else {
            this.mark(this.cardEls[currentCard(game)]);
            this.mark(this.slots[command.cell]);
        }
    }

    // ---- 上がり ----

    finish() {
        const s = this.session;
        this.stopTimer();
        s.done = true;
        const moves = this.game.commands.length;
        const ms = Math.round(s.elapsed);
        const placed = this.game.commands.filter(command => command.type === 'place').length;
        if (!s.recorded) this.freshStats();
        // 上がったあとのやり直しは、記録に入れない
        const best = s.recorded ? {} : recordGame(this.stats, { won: true, moves, ms, placed, hints: s.hints, difficulty: s.difficulty });
        saveResume('save', null);
        if (!s.recorded) recordResult({ game: GAME, id: `${GAME}-${s.seed}`, outcome: 'win' });
        if (!s.recorded) this.keepStats();
        music.play('win');
        this.updateActions();
        this.cancelResult = Motion.afterIdle(() => this.showResult({ placed, ms, hints: s.hints, best }), 600);
    }

    showResult({ placed, ms, hints, best }) {
        const { resultTitle, resultSub, resultList, resultBest, result } = this.els;
        resultTitle.textContent = '上がり！';
        resultSub.textContent = '52枚すべてを取りました';
        const rows = [['置いた札', `${placed}枚（0枚なら最高）`], ['タイム', formatTime(ms)], ['ヒント', hints ? `${hints}回` : 'なし']];
        resultList.innerHTML = rows.map(([name, value]) => `<dt>${name}</dt><dd>${value}</dd>`).join('');
        const news = [best.noPlace && '一度も置かずに上がりました', best.bestMs && '最短のタイムを更新しました'].filter(Boolean);
        resultBest.hidden = !news.length;
        resultBest.textContent = news.join('。');
        if (!result.open) result.showModal();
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
        this.placeToast();
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => toast.classList.remove('show'), ms);
    }

    // 知らせで、ヒントの光らせた所を隠さない
    placeToast() {
        const { style } = this.els.toast;
        style.top = style.bottom = '';
        if (!this.hinted.length) return;
        const top = toastTop(this.els.toast.getBoundingClientRect(), this.hinted.map(el => el.getBoundingClientRect()));
        if (top === null) return;
        style.top = `${top}px`;
        style.bottom = 'auto';
    }

    bind() {
        const { els } = this;
        els.start.addEventListener('click', event => this.confirmTwice(els.start, event, this.hasUnfinished(), 'やめて新しく？', () => this.startFree()));
        els.resume.addEventListener('click', () => this.resumeFree());
        els.difficulty.querySelectorAll('button').forEach(button => button.addEventListener('click', () => {
            this.difficulty = normalizeDifficulty(button.dataset.value);
            save('difficulty', this.difficulty);
            this.refreshTitle();
        }));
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

        els.board.addEventListener('click', event => this.onTap(event));

        els.undo.addEventListener('click', () => this.undoMove());
        els.hint.addEventListener('click', () => (this.rescue ? this.rescueNow() : this.showHint()));
        els.menu.addEventListener('click', () => this.openMenu());
        els.restart.addEventListener('click', event => {
            const losing = Boolean(this.session && !this.session.done && this.game?.commands.length);
            this.confirmTwice(els.restart, event, losing, '最初からやり直す？', () => this.restart());
        });
        els.newGame.addEventListener('click', event => this.confirmTwice(els.newGame, event, this.hasUnfinished(), 'やめて新しく？', () => this.startFree()));
        els.again.addEventListener('click', () => startSame(this));
        $('result-same').addEventListener('click', () => this.restart());
        $('result-home').addEventListener('click', () => {
            this.closeDialogs();
            this.showTitle();
        });

        // 別のタブを見ている間は、時間を止める
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) {
                this.persist();
                this.stopTimer();
            } else if (!els.game.hidden && this.game && (this.game.commands.length || this.session?.moved) && !this.game.won && !document.querySelector('dialog[open]')) {
                this.startTimer();
            }
        });
        window.addEventListener('pagehide', () => this.persist());
    }
}
