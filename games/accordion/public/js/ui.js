/**
 * アコーディオンの画面
 *
 * 札は52枚の要素を作り置きし、局面から決まる位置へ transform で動かす（動きは CSS の transition）
 * 山の位置は、左から数えた番号を、場の幅に合わせた列数で折り返して決める（山が減ると、右の山が1つずつ左へ詰まる）
 * 操作はすべて play() から game.js の applyCommand に通す。途中経過は、操作のたびに端末へ保存する
 * オンライン（同じ配牌で競う）：配られたシードの配牌を beginOnline で出す。記録・保存・ヒント・元に戻す・やり直しは使わない。操作のたびに race.changed()
 */

import {
    createGame, applyCommand, replay, undo, destinations, movablePiles, topOf, isStuck, normalizeDeal,
    cardOf, CARDS, DEAL_MAX
} from './game.js';
import { solvableCandidates } from './solver.js';
import { suggest, commandText } from './hint.js';
import { normalizeStats, recordGame, formatTime } from './stats.js';
import { load, save, saveResume } from './storage.js';
import { symbolsSvg, createCardElement, cardHtml } from './art.js';
import { renderHelpPictures } from './help-pictures.js';
import { music } from './music.js';
import { createSeed } from './random.js';
import * as Motion from './motion/motion.js';
import { recordResult } from './netplay/user-stats.js';

const GAME = 'accordion';
const CARD_RATIO = 1.42; // 札の高さ / 幅
const GAP_X = 5;
const GAP_Y = 7;
const PEEK = 2; // 下の札を、上の札の左上へのぞかせる幅（2枚分まで）

const CONFIRM_GUARD_MS = 450; // 二度押しの確かめで、続けざまの2回目を受け付けない間
const CONFIRM_MS = 4000; // 確かめの表示を戻すまで

const $ = (id) => document.getElementById(id);
const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));
// 新しいディール番号（1〜DEAL_MAX）
const randomDeal = () => 1 + (createSeed() % DEAL_MAX);

// 自由に遊んだ対局の「もう一度」は、始めたときの設定で始める（タイトルの選びは変えない）
function startSame(ui) {
    const used = load('start');
    if (!used) return ui.startNew();
    const chosen = ui.settings;
    ui.settings = { ...chosen, solvable: used.solvable !== false };
    try {
        return ui.startNew();
    } finally {
        ui.settings = chosen;
    }
}

export default class UI {
    constructor() {
        this.els = {
            title: $('screen-title'), game: $('screen-game'), board: $('board'), busy: $('busy'), busyText: $('busy-text'),
            deal: $('deal'), solvable: $('solvable'), glow: $('glow'), start: $('start'), resume: $('resume'), record: $('record'),
            modeLabel: $('mode-label'), piles: $('piles'), time: $('time'),
            undo: $('undo'), hint: $('hint'), menu: $('menu'),
            menuDialog: $('menu-dialog'), log: $('log'), restart: $('restart'), newGame: $('new-game'),
            result: $('result'), resultTitle: $('result-title'), resultSub: $('result-sub'), resultList: $('result-list'), resultBest: $('result-best'), again: $('again'),
            stuck: $('stuck'), stuckSub: $('stuck-sub'), stuckUndo: $('stuck-undo'), stuckRetry: $('stuck-retry'), stuckNew: $('stuck-new'),
            help: $('help'), toast: $('toast')
        };
        this.settings = this.loadSettings();
        this.stats = normalizeStats(load('stats'));
        this.game = null;
        this.session = null; // { seed, id, elapsed, hints, done, online? }
        this.race = null; // オンラインの対戦の進め方（solo-race-kit の SoloRaceSession。online.js が渡す）
        this.onlineLeave = null; // オンラインの対戦中の「ホーム」（online.js が決める。確認してから部屋を出る）
        this.metrics = null;
        this.where = null; // 札ごとの位置と山の番号（render が作る）
        this.selected = null; // 行き先を選んでいる山の番号
        this.locked = false; // 配置を選ぶ間は、操作を受けない
        this.dealToken = 0;
        this.timerSince = null;
        this.hinted = [];
        this.marked = [];
        this.armed = null; // 2回押しの確かめを待っているボタン
        this.paused = false; // 窓を開いている間、時間を止めている

        $('symbols').innerHTML = symbolsSvg();
        $('title-art').innerHTML = [cardOf(0, 7), cardOf(1, 7), cardOf(1, 2), cardOf(3, 2)].map((card, i) => cardHtml(card, { cls: `fan-${i}` })).join('');
        renderHelpPictures(document);
        this.buildBoard();
        this.bind();
        setInterval(() => this.updateInfo(), 500);
    }

    loadSettings() {
        const raw = load('settings');
        return { solvable: raw?.solvable !== false, glow: raw?.glow !== false };
    }

    // ---- 場の部品 ----

    buildBoard() {
        const { board } = this.els;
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

    // 場の大きさから、列数と札の大きさを決める（52枚が全部入る中で、札が一番大きくなる列数）
    measure() {
        const { board } = this.els;
        const W = board.clientWidth;
        const H = board.clientHeight;
        if (!W || !H) return;
        let best = null;
        for (let cols = 4; cols <= 26; cols++) {
            const rows = Math.ceil(CARDS / cols);
            const byWidth = Math.floor((W - GAP_X * (cols - 1)) / cols);
            const byHeight = Math.floor((H - GAP_Y * (rows - 1)) / rows / CARD_RATIO);
            const cw = Math.min(byWidth, byHeight, 76);
            if (!best || cw > best.cw) best = { cols, rows, cw };
        }
        const { cols, rows, cw } = best;
        const ch = Math.round(cw * CARD_RATIO);
        const left = Math.floor((W - (cols * cw + (cols - 1) * GAP_X)) / 2);
        const top = Math.max(0, Math.floor((H - (rows * ch + (rows - 1) * GAP_Y)) / 2));
        this.metrics = { W, H, cols, rows, cw, ch, left, top };
        board.style.setProperty('--cw', `${cw}px`);
        board.style.setProperty('--ch', `${ch}px`);
    }

    // 山 p の左上
    slotAt(p) {
        const { cols, cw, ch, left, top } = this.metrics;
        return { x: left + (p % cols) * (cw + GAP_X), y: top + Math.floor(p / cols) * (ch + GAP_Y) };
    }

    // 局面から、札ごとの位置を決める
    positions(game) {
        const out = new Array(CARDS);
        game.piles.forEach((pile, p) => {
            const { x, y } = this.slotAt(p);
            pile.forEach((card, index) => {
                const depth = Math.min(pile.length - 1 - index, 2);
                out[card] = { x: x - depth * PEEK, y: y - depth * PEEK, z: index, pile: p, top: index === pile.length - 1, count: pile.length };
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
            el.classList.toggle('top', p.top);
            if (p.top && p.count > 1) el.dataset.count = String(p.count);
            else delete el.dataset.count;
        });
        if (instant) {
            void this.els.board.offsetWidth;
            this.cardEls.forEach(el => el.classList.remove('no-anim'));
        }
        this.where = next;
        this.updateInfo();
        this.updateActions();
        this.updateMarks();
    }

    // 動かせる札・選んだ札・行き先の札に、枠を付ける
    updateMarks() {
        this.marked.forEach(([el, name]) => el.classList.remove(name));
        this.marked = [];
        const game = this.game;
        if (!game || game.won) return;
        const mark = (pile, name) => {
            const el = this.cardEls[topOf(game.piles[pile])];
            el.classList.add(name);
            this.marked.push([el, name]);
        };
        if (this.selected !== null) {
            mark(this.selected, 'selected');
            destinations(game, this.selected).forEach(to => mark(to, 'target'));
        } else if (this.settings.glow) {
            movablePiles(game).forEach(p => mark(p, 'movable'));
        }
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
        this.closeDialogs();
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

    savedGame() {
        const raw = load('save');
        if (!raw || !Number.isInteger(raw.seed) || !Array.isArray(raw.commands)) return null;
        return raw;
    }

    refreshTitle() {
        this.disarm();
        const { solvable, glow } = this.settings;
        this.els.solvable.setAttribute('aria-checked', String(solvable));
        this.els.glow.setAttribute('aria-checked', String(glow));
        this.els.resume.hidden = !this.savedGame();
        this.els.start.className = this.els.resume.hidden ? 'btn primary' : 'btn secondary'; // 途中の対局があるときは「続きから」が主
        const { played, won, fewest, bestMs } = this.stats;
        const parts = [];
        if (played) parts.push(`${won}勝（${played}回）`);
        if (fewest && fewest > 1) parts.push(`最少 ${fewest}山`);
        if (bestMs) parts.push(`最短 ${formatTime(bestMs)}`);
        this.els.record.textContent = parts.join('・');
    }

    setBusy(text) {
        this.els.busy.hidden = !text;
        if (text) this.els.busyText.textContent = text;
    }

    // ---- 始める ----

    // 消すと失われる、途中の対局があるか（手を動かしていない対局は数えない）
    hasUnfinished() {
        const raw = this.savedGame();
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
    async pickDeal(base, mustSolve) {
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
    abandonSave() {
        const raw = this.savedGame();
        if (!raw) return;
        saveResume('save', null);
        if (raw.recorded || (!raw.commands.length && !raw.moved)) return;
        // 壊れた保存でも、止まらずに新しいゲームへ進む
        let piles;
        try { piles = replay({ seed: raw.seed, commands: raw.commands }).piles.length; } catch { return; }
        this.freshStats();
        recordGame(this.stats, { won: false, piles: Math.min(piles, raw.fewest ?? piles), hints: Number(raw.hints) || 0 });
        this.keepStats();
        recordResult({ game: GAME, id: `${GAME}-${raw.id ?? raw.seed}`, outcome: 'loss' });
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

    // 新しいゲーム。deal を渡せばそのディール番号、なければ、タイトルの欄の番号か、新しい番号
    async startNew(deal = null) {
        save('start', this.settings);
        let seed = deal;
        if (seed === null) {
            const typed = this.els.deal.value.trim();
            if (typed && !this.els.title.hidden) {
                seed = normalizeDeal(typed);
                if (seed === null) return this.toast(`ディール番号は 1〜${DEAL_MAX} の数字で入れてください`);
            }
        }
        this.cancelResult?.(); // 上がった直後に始めても、前の結果の窓を出さない
        this.closeDialogs();
        this.paused = false;
        this.persist();
        this.stopTimer();
        this.els.deal.value = '';
        this.hideCards();
        this.showGame();
        if (seed === null) seed = await this.pickDeal(randomDeal(), this.settings.solvable);
        if (seed === null) return;
        // 途中の対局は、次の配置が決まって始まる直前に消す（選んでいる間にやめれば残る）
        this.abandonSave();
        this.begin({ seed, id: `${seed}-${Date.now().toString(36)}`, elapsed: 0, hints: 0 }, [], true);
    }

    // タイトルの「ゲーム開始」：番号の誤りは先に知らせ、途中の対局があれば2回押しで始める（番号の欄は始めるときに空にする）
    startFromTitle(event) {
        const typed = this.els.deal.value.trim();
        if (typed && normalizeDeal(typed) === null) {
            this.disarm();
            return this.startNew(); // 番号の誤りを知らせるだけで、始まらない
        }
        this.confirmTwice(this.els.start, event, this.hasUnfinished(), 'やめて新しく？', () => this.startNew());
    }

    resume() {
        const raw = this.savedGame();
        if (!raw) return this.refreshTitle();
        this.showGame();
        this.begin({ seed: raw.seed, id: raw.id ?? `${raw.seed}`, elapsed: Number(raw.elapsed) || 0, hints: Number(raw.hints) || 0, recorded: raw.recorded === true, moved: raw.moved === true, fewest: raw.fewest }, raw.commands, false);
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
        this.clearHint();
        this.where = null;
        this.els.modeLabel.textContent = `ディール ${session.seed}`;
        this.showDeal(deal);
        this.persist();
        if (commands.length && !game.won) this.startTimer();
        if (isStuck(game)) this.showStuck();
    }

    // 局面を出す。deal なら、左上に重ねてから配る
    showDeal(deal) {
        if (deal && Motion.enabled()) {
            const { left, top } = this.metrics;
            this.cardEls.forEach(el => {
                el.hidden = false;
                el.classList.add('no-anim');
                el.style.transform = `translate(${left}px, ${top}px)`;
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
        this.dealToken++;
        this.setBusy(null);
        this.locked = false;
        this.stopTimer();
        this.race = race;
        this.session = { online: true, seed: game.seed, id: `online-${game.seed}`, elapsed: 0, hints: 0, done: game.won || isStuck(game) };
        this.game = game;
        this.selected = null;
        this.clearHint();
        this.where = null;
        this.showGame();
        this.els.modeLabel.textContent = 'オンライン';
        this.showDeal(!game.commands.length);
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
            if (!this.els.game.hidden && this.game && !this.game.won && !isStuck(this.game)) this.startTimer();
        }
    }

    persist() {
        const s = this.session;
        if (!s || !this.game || s.done || s.online) return;
        if (this.timerSince !== null) {
            s.elapsed = this.elapsedNow();
            this.timerSince = performance.now();
        }
        saveResume('save', { seed: s.seed, id: s.id, commands: this.game.commands, elapsed: Math.round(s.elapsed), hints: s.hints, ...(s.fewest && { fewest: s.fewest }), ...(s.recorded && { recorded: true }), ...(s.moved && { moved: true }) });
    }

    updateInfo() {
        this.els.piles.textContent = String(this.game ? this.game.piles.length : CARDS);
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
        this.selected = null;
        this.clearHint();
        this.startTimer();
        const won = result.events.some(event => event.type === 'win');
        if (!quiet && !won) music.play(result.events.some(event => event.type === 'stuck') ? 'lose' : 'place');
        this.render();
        if (this.isOnline) {
            // 結果は対戦の終わりに順位の窓で出す。上がったら（動かせる手がなくなったら）、race が確定を送る
            const stuck = result.events.some(event => event.type === 'stuck');
            if (won || stuck) {
                this.stopTimer();
                this.session.done = true;
                if (won) music.play('win');
                this.toast(won ? '1山になりました！ ほかの人を待っています' : '動かせる手がありません。ほかの人を待っています', 4200);
            }
            this.race?.changed();
            this.updateActions();
        } else if (won) this.finish();
        else {
            this.persist();
            if (result.events.some(event => event.type === 'stuck')) this.cancelResult = Motion.afterIdle(() => this.showStuck(), 450);
        }
        return true;
    }

    undoMove() {
        if (!this.game || this.game.won || this.locked || this.isOnline) return;
        const before = undo(this.game);
        if (!before) return;
        this.cancelResult?.();
        this.game = before;
        this.session.moved = true; // 全部戻してからやめても、手を動かした回に数える
        this.selected = null;
        this.clearHint();
        music.play('cancel');
        this.render();
        this.persist();
        if (!isStuck(before)) this.startTimer();
    }

    // 最初からやり直す（同じディール番号。ここまでの回は、負けとして数える）
    restart() {
        const s = this.session;
        if (!s || this.locked || s.online) return;
        this.cancelResult?.();
        this.closeDialogs();
        if (s.done) {
            // 上がったあとのやり直しは、記録に入れない新しい回として始める
            this.begin({ seed: s.seed, id: `${s.seed}-${Date.now().toString(36)}`, elapsed: 0, hints: 0, recorded: true }, [], true);
            return;
        }
        // 結果が付く前のやり直しは、同じ1回の続き（手を動かしていれば、やめたときに負けに数える。残した山の最少も持ち越す）
        if (this.game.commands.length) {
            s.moved = true;
            s.fewest = Math.min(s.fewest ?? Infinity, this.game.piles.length);
        }
        this.begin(s, [], true);
    }

    shake(card) {
        music.play('error');
        const el = this.cardEls[card];
        el.classList.add('shake');
        setTimeout(() => el.classList.remove('shake'), 300);
    }

    // 山 p を押した。行き先が1つならすぐ動かし、2つなら、選んでもらう
    tapPile(p) {
        const game = this.game;
        if (!game || game.won || this.locked) return;
        if (this.selected !== null) {
            const from = this.selected;
            if (destinations(game, from).includes(p)) {
                this.play({ type: 'move', from, to: p });
                return;
            }
            this.selected = null;
            if (p === from) {
                music.play('cancel');
                this.updateMarks();
                return;
            }
        }
        this.clearHint();
        const list = destinations(game, p);
        // 行き詰まりの窓を閉じたあとは、札を押すともう一度出す
        if (!list.length) return !this.isOnline && isStuck(game) ? this.showStuck() : this.shake(topOf(game.piles[p]));
        if (list.length === 1) {
            this.play({ type: 'move', from: p, to: list[0] });
            return;
        }
        this.selected = p;
        music.play('select');
        this.updateMarks();
    }

    onBoardClick(event) {
        const cardEl = event.target.closest('.card');
        if (!cardEl || !this.where) return;
        const place = this.where[Number(cardEl.dataset.card)];
        if (place) this.tapPile(place.pile);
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
        this.selected = null;
        this.updateMarks();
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
        const retry = game.commands.length ? '1手戻すか、新しいゲームを始めてください' : '新しいゲームを始めてください';
        if (hint.kind === 'dead') {
            const back = hint.undo ? `${hint.undo}手 戻すと、上がれる局面に戻ります` : retry;
            return this.toast(`ここからは上がれません。${back}`, 4200);
        }
        if (!hint.command) return this.toast(`動かせる手がありません。${retry}`, 4200);
        this.mark(this.cardEls[topOf(game.piles[hint.command.from])]);
        this.mark(this.cardEls[topOf(game.piles[hint.command.to])]);
        this.toast(`${commandText(game, hint.command)}${hint.kind === 'guess' ? '（上がれるかは分かりません）' : ''}`);
    }

    // ---- 終わり ----

    finish() {
        const s = this.session;
        this.stopTimer();
        s.done = true;
        const ms = Math.round(s.elapsed);
        if (!s.recorded) this.freshStats();
        // 上がったあとのやり直しは、記録に入れない
        const best = s.recorded ? {} : recordGame(this.stats, { won: true, piles: 1, ms, hints: s.hints });
        saveResume('save', null);
        if (!s.recorded) recordResult({ game: GAME, id: `${GAME}-${s.id}`, outcome: 'win' });
        if (!s.recorded) this.keepStats();
        music.play('win');
        this.updateActions();
        this.cancelResult = Motion.afterIdle(() => this.showResult({ seed: s.seed, ms, hints: s.hints, best }), 600);
    }

    showResult({ seed, ms, hints, best }) {
        const { resultTitle, resultSub, resultList, resultBest, result } = this.els;
        resultTitle.textContent = '1つの山にできました';
        resultSub.textContent = `ディール ${seed}`;
        const rows = [['タイム', formatTime(ms)], ['ヒント', hints ? `${hints}回` : 'なし']];
        resultList.innerHTML = rows.map(([name, value]) => `<dt>${name}</dt><dd>${value}</dd>`).join('');
        resultBest.hidden = !best.bestMs;
        resultBest.textContent = best.bestMs ? '最短のタイムを更新しました' : '';
        if (!result.open) result.showModal();
    }

    // 行き詰まり：動かせる手がなくなった。負けの記録は、やめるとき（abandonSave）に付ける
    showStuck() {
        const game = this.game;
        if (!game || game.won || !isStuck(game) || this.els.stuck.open || this.isOnline) return;
        this.stopTimer();
        this.els.stuckSub.textContent = `山が${game.piles.length}つ残りました。ディール ${this.session.seed}`;
        this.els.stuck.showModal();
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
        const toggle = (key, el) => el.addEventListener('click', () => {
            this.settings[key] = !this.settings[key];
            save('settings', this.settings);
            music.play('select');
            this.refreshTitle();
            this.updateMarks();
        });
        toggle('solvable', els.solvable);
        toggle('glow', els.glow);
        els.start.addEventListener('click', event => this.startFromTitle(event));
        els.deal.addEventListener('input', () => this.disarm());
        els.deal.addEventListener('keydown', event => {
            if (event.key === 'Enter' && !event.repeat) this.startFromTitle(event);
        });
        els.resume.addEventListener('click', () => this.resume());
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

        els.board.addEventListener('click', event => this.onBoardClick(event));
        // 空いた場所を押したら、選びを解く
        els.game.addEventListener('click', event => {
            if (this.selected !== null && !event.target.closest('.card') && !event.target.closest('button')) {
                this.selected = null;
                this.updateMarks();
            }
        });

        els.undo.addEventListener('click', () => this.undoMove());
        els.hint.addEventListener('click', () => this.showHint());
        els.menu.addEventListener('click', () => this.openMenu());
        const confirmRestart = button => button.addEventListener('click', event => {
            const losing = Boolean(this.session && !this.session.done && this.game?.commands.length);
            this.confirmTwice(button, event, losing, '最初からやり直す？', () => this.restart());
        });
        const confirmNew = button => button.addEventListener('click', event => this.confirmTwice(button, event, this.hasUnfinished(), 'やめて新しく？', () => this.startNew()));
        confirmRestart(els.restart);
        confirmNew(els.newGame);
        els.again.addEventListener('click', () => startSame(this));
        els.stuckUndo.addEventListener('click', () => {
            els.stuck.close();
            this.undoMove();
        });
        confirmRestart(els.stuckRetry);
        confirmNew(els.stuckNew);
        $('result-home').addEventListener('click', () => {
            this.closeDialogs();
            this.showTitle();
        });
        $('stuck-home').addEventListener('click', () => this.showTitle());

        // 別のタブを見ている間は、時間を止める
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) {
                this.persist();
                this.stopTimer();
            } else if (!els.game.hidden && this.game?.commands.length && !this.game.won && !isStuck(this.game) && !document.querySelector('dialog[open]')) {
                this.startTimer();
            }
        });
        window.addEventListener('pagehide', () => this.persist());
    }
}
