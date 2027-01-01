/**
 * スパイダーソリティアの画面
 *
 * 札は104枚の要素を作り置きし、局面から決まる位置へ transform で動かす（動きは CSS の transition）
 * 操作はすべて play() から game.js の applyCommand に通す。途中経過は、操作のたびに端末へ保存する
 * オンライン（同じ配牌で競う）：配られたシードの配牌を beginOnline で出す。記録・保存・ヒント・元に戻す・やり直しは使わない。操作のたびに race.changed()
 * 盤：上の段の左が取り除いた組、右が山札（配れる10枚ごとに少しずらして重ねる）。下に場の10列
 */

import {
    createGame, applyCommand, replay, undo, cardsAt, moveError, dealError, tapCommand, scoreOf, legalCommands,
    cardOf, normalizeSuits, suitOf, rankOf, setsOf, PILES, CARDS, SETS
} from './game.js';
import { scorpionDeal } from './scorpion-deals.js';
import { solvableCandidates } from './solver.js';
import { suggest, rescueSteps, commandText } from './hint.js';
import { jstDateKey, dateLabel, dailyBaseSeed, dailyResultId, dailyStatus, withDailyEntry } from './daily.js';
import { normalizeStats, freeRow, recordGame, recordDaily, dailyStreak, formatTime } from './stats.js';
import { load, save, saveResume } from './storage.js';
import { symbolsSvg, createCardElement, cardHtml, RANK_LABELS } from './art.js';
import { renderHelpPictures } from './help-pictures.js';
import { music } from './music.js';
import { createSeed } from './random.js';
import * as Motion from './motion/motion.js';
import { recordResult } from './netplay/user-stats.js';

const GAME = 'spider';
const DRAG_START = 6; // これより動いたら、タップではなくドラッグ
const DEAL_STAGGER_MS = 32; // 山札を配るとき、列ごとにずらす時間
const LEVELS = { 1: 'やさしい', 2: 'ふつう', 4: 'むずかしい' };
const LEVEL_NOTES = { 1: 'スペードだけ', 2: 'スペードとハート', 4: '4つのマーク（上がれる配置の確認はしません）' };

const SUIT_MARKS = ['♠', '♥', '♦', '♣'];
const levelName = (suits, open, small, scorpion) => `${small ? '小型・' : ''}${open ? '全部見せ・' : ''}${scorpion ? 'スコーピオン' : LEVELS[suits]}`;
// サイトの成績に送る番号（遊び方ごとに分ける）
const resultId = (seed, suits, { open, small, scorpion }) => `${GAME}-${seed}-${suits}${open ? '-open' : ''}${small ? '-small' : ''}${scorpion ? '-scorpion' : ''}`;
const CONFIRM_GUARD_MS = 450; // 二度押しの確かめで、続けざまの2回目を受け付けない間
const CONFIRM_MS = 4000; // 確かめの表示を戻すまで

const $ = (id) => document.getElementById(id);
const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));

// 自由に遊んだ対局の「もう一度」は、始めたときの設定で始める（タイトルの選びは変えない）
function startSame(ui) {
    const used = load('start');
    if (!used) return ui.startFree();
    const chosen = ui.settings;
    ui.settings = { ...chosen, suits: normalizeSuits(used.suits), solvable: used.solvable !== false, open: used.open === true, small: used.small === true, scorpion: used.scorpion === true };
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
            level: $('level'), levelNote: $('level-note'), solvableRow: $('solvable-row'), solvable: $('solvable'),
            size: $('size'), open: $('open-cards'), stockOrder: $('stock-order'),
            start: $('start'), resume: $('resume'), daily: $('daily'), dailyNote: $('daily-note'), record: $('record'),
            modeLabel: $('mode-label'), moves: $('moves'), time: $('time'), score: $('score'),
            undo: $('undo'), hint: $('hint'), deal: $('deal'), dealLabel: $('deal-label'), menu: $('menu'),
            menuDialog: $('menu-dialog'), log: $('log'), restart: $('restart'), newGame: $('new-game'),
            result: $('result'), resultTitle: $('result-title'), resultSub: $('result-sub'), resultList: $('result-list'), resultBest: $('result-best'), again: $('again'),
            help: $('help'), toast: $('toast')
        };
        this.settings = this.loadSettings();
        this.stats = normalizeStats(load('stats'));
        this.game = null;
        this.session = null; // { mode: 'free' | 'daily' | 'online', seed, suits, elapsed, hints, undos, done, ... }
        this.race = null; // オンラインの対戦の進め方（solo-race-kit の SoloRaceSession。online.js が渡す）
        this.onlineLeave = null; // オンラインの対戦中の「ホーム」（online.js が決める。確認してから部屋を出る）
        this.metrics = null;
        this.where = null; // 札ごとの位置と場所（render が作る）
        this.cardEls = [];
        this.cardsSuits = null; // 札の要素を作ったときのマークの種類の数
        this.faceDown = new Array(CARDS).fill(true); // 札ごとの、伏せているか（めくる動きの途中でも、最後の向きに合わせる）
        this.press = null;
        this.locked = false; // 配置を選ぶ間は、操作を受けない
        this.dealToken = 0;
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
        return { suits: normalizeSuits(raw?.suits), solvable: raw?.solvable !== false, open: raw?.open === true, small: raw?.small === true, scorpion: raw?.scorpion === true };
    }

    // ---- 場の部品 ----

    buildBoard() {
        const { board } = this.els;
        this.slots = {};
        const places = ['x', 's', ...Array.from({ length: PILES }, (_, i) => `t${i}`)];
        for (const place of places) {
            const slot = document.createElement('div');
            slot.className = 'slot';
            slot.dataset.place = place;
            board.append(slot);
            this.slots[place] = slot;
        }
        this.setsNote = document.createElement('div');
        this.setsNote.className = 'sets-note';
        board.append(this.setsNote);
        new ResizeObserver(() => {
            if (this.els.game.hidden) return;
            this.measure();
            this.render(true);
        }).observe(board);
    }

    // 札の要素を、マークの種類の数に合わせて作り直す（同じなら、そのまま使う）
    ensureCards(suits) {
        if (this.cardsSuits === suits) return;
        this.cardEls.forEach(el => el.remove());
        this.cardEls = Array.from({ length: CARDS }, (_, card) => {
            const el = createCardElement(card, suits);
            el.hidden = true;
            this.els.board.append(el);
            return el;
        });
        this.cardsSuits = suits;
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
        const piles = this.game?.tableau.length ?? PILES; // 小型版は7列
        let cw = Math.floor((W - gap * (piles - 1)) / piles);
        let ch = Math.round(cw * 1.42);
        // 高さが足りない画面では、札を小さくする
        const maxCh = Math.floor(H * 0.2);
        if (ch > maxCh) {
            ch = maxCh;
            cw = Math.round(ch / 1.42);
        }
        const left = Math.floor((W - (cw * piles + gap * (piles - 1))) / 2);
        const colX = (i) => left + i * (cw + gap);
        this.metrics = { W, H, cw, ch, gap, colX, tableauY: ch + Math.max(6, Math.round(ch * 0.1)) };
        board.style.setProperty('--cw', `${cw}px`);
        board.style.setProperty('--ch', `${ch}px`);
        const put = (place, x, y) => { this.slots[place].style.transform = `translate(${x}px, ${y}px)`; };
        put('x', colX(0), 0);
        put('s', colX(piles - 1), 0);
        for (let i = 0; i < PILES; i++) {
            this.slots[`t${i}`].hidden = i >= piles;
            if (i < piles) put(`t${i}`, colX(i), this.metrics.tableauY);
        }
        const [from, to] = piles < PILES ? [3, 5] : [5, 8]; // 組の数の表示を置く列
        Object.assign(this.setsNote.style, { left: `${colX(from)}px`, top: '0px', width: `${colX(to) - colX(from)}px`, height: `${ch}px` });
    }

    // 局面から、札ごとの位置を決める
    positions(game) {
        const { cw, ch, colX, tableauY, H } = this.metrics;
        const out = new Array(CARDS);
        // 山札：配れる10枚ごとの組を、左へ少しずつずらして重ねる（次に配る組が一番上で、一番右）
        const stockStep = Math.max(3, Math.round(cw * 0.2));
        game.stock.forEach((card, index) => {
            const piles = game.tableau.length;
            const group = Math.floor((game.stock.length - 1 - index) / piles);
            out[card] = { x: colX(piles - 1) - group * stockStep, y: 0, z: (SETS - group) * 12 + (index % piles), up: false, place: 's', index };
        });
        // 取り除いた組：左から並べ、組ごとに一番上（A）だけが見える
        const setStep = Math.round(cw * 0.5);
        game.sets.forEach((cards, n) => {
            cards.forEach((card, index) => {
                out[card] = { x: colX(0) + n * setStep, y: 0, z: n * 14 + index, up: true, place: 'x', index };
            });
        });
        const open = this.session?.open === true;
        // 重なりの間隔は、全列でそろえる。余裕があれば広げ、いちばん長い列に合わせて詰める（数字とマークは札の上の端に描くので、詰めても読める）
        const room = H - tableauY - ch;
        const downStep = Math.max(4, Math.round(ch * 0.1));
        const minUp = Math.round(ch * 0.27);
        let upStep = Math.round(ch * 0.62);
        for (const pile of game.tableau) {
            // 全部見せる：伏せた札も数字が読めるように、表の札と同じ間隔で数える
            const total = pile.down.length + pile.up.length;
            if (open && total > 1) upStep = Math.min(upStep, room / (total - 1));
            else if (pile.up.length > 1) upStep = Math.min(upStep, (room - pile.down.length * downStep) / (pile.up.length - 1));
        }
        upStep = Math.max(minUp, upStep);
        game.tableau.forEach((pile, i) => {
            // それでも収まらない列だけ、さらに詰める
            const total = pile.down.length + pile.up.length;
            let down = open ? Math.min(upStep, room / Math.max(1, total - 1)) : downStep;
            let up = open ? down : upStep;
            const need = () => pile.down.length * down + Math.max(0, pile.up.length - 1) * up;
            if (need() > room && pile.down.length) down = Math.max(3, (room - Math.max(0, pile.up.length - 1) * up) / pile.down.length);
            if (need() > room && pile.up.length > 1) up = Math.max(ch * 0.2, (room - pile.down.length * down) / (pile.up.length - 1));
            let y = tableauY;
            pile.down.forEach((card, index) => {
                out[card] = { x: colX(i), y: Math.round(y), z: index, up: false, place: `t${i}`, index };
                y += down;
            });
            pile.up.forEach((card, n) => {
                const index = pile.down.length + n;
                out[card] = { x: colX(i), y: Math.round(y), z: index, up: true, place: `t${i}`, index };
                y += up;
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
            el.hidden = !p; // 小型版は、後ろ半分の札を使わない
            if (!p) return;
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
            // 全部見せる：場の伏せた札は、表を薄く見せる（動かせないのは同じ）
            const peek = this.session?.open === true && !p.up && p.place[0] === 't';
            el.classList.toggle('peek', peek);
            this.setFace(card, !p.up && !peek, instant, delay);
        });
        if (instant) {
            void this.els.board.offsetWidth;
            this.cardEls.forEach(el => el.classList.remove('no-anim'));
        }
        this.where = next;
        this.setsNote.innerHTML = `<b>${game.sets.length}</b>/${setsOf(game)}組`;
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
        const { suits, solvable, open, small, scorpion } = this.settings;
        const size = scorpion ? 'scorpion' : small ? 'small' : 'full';
        this.els.size.querySelectorAll('button').forEach(button => button.setAttribute('aria-checked', String(button.dataset.size === size)));
        document.querySelector('.more-note').textContent = scorpion ? '：スコーピオン' : small ? '：7列' : '';
        this.els.open.setAttribute('aria-checked', String(open));
        this.els.level.querySelectorAll('button').forEach(button => {
            button.setAttribute('aria-checked', String(!scorpion && Number(button.dataset.suits) === suits));
            button.disabled = scorpion; // スコーピオンは、いつも4つのマーク
        });
        this.els.levelNote.textContent = scorpion ? 'スコーピオン：52枚・難しさは使いません' : LEVEL_NOTES[suits];
        const checkable = scorpion || suits !== 4;
        this.els.solvable.setAttribute('aria-checked', String(solvable && checkable));
        this.els.solvable.disabled = !checkable;
        this.els.solvableRow.classList.toggle('off', !checkable);
        this.els.resume.hidden = !this.freeSave();
        this.els.start.className = this.els.resume.hidden ? 'btn primary' : 'btn secondary'; // 途中の対局があるときは「続きから」が主
        const key = jstDateKey();
        const { status, entry } = dailyStatus(load('daily'), key, suits);
        const note = { new: '', playing: '・途中', done: entry?.done ? `・済 ${formatTime(entry.done.ms)}` : '' }[status];
        this.els.dailyNote.textContent = `${dateLabel(key)}${note}`;
        const row = freeRow(this.stats, suits, open, small, scorpion);
        const parts = [levelName(suits, open, small, scorpion)];
        if (row.played) parts.push(`${row.won}勝（${row.played}回）`);
        if (row.bestMoves) parts.push(`最少 ${row.bestMoves}手`);
        if (row.bestMs) parts.push(`最短 ${formatTime(row.bestMs)}`);
        if (row.bestScore) parts.push(`最高 ${row.bestScore}点`);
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
    async pickSeed(base, suits, mustSolve, small = false) {
        if (!mustSolve || suits === 4) return base;
        const token = ++this.dealToken;
        this.locked = true;
        this.setBusy('配置を選んでいます…');
        await wait(30);
        let seed = null;
        let first = null;
        for (const candidate of solvableCandidates(base, suits, { small })) {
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
        recordGame(this.stats, raw.suits, { won: false, open: raw.open === true, small: raw.small === true, scorpion: raw.scorpion === true });
        this.keepStats();
        recordResult({ game: GAME, id: resultId(raw.seed, normalizeSuits(raw.suits), raw), outcome: 'loss' });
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
        const { suits, solvable, open, small, scorpion } = this.settings;
        this.hideCards();
        this.showGame();
        // スコーピオンの解ける配置は、集めてある番号から選ぶ
        const seed = scorpion
            ? (solvable ? scorpionDeal(createSeed()) : createSeed())
            : await this.pickSeed(createSeed(), suits, solvable, small);
        if (seed === null) return;
        // 途中の対局は、次の配置が決まって始まる直前に消す（選んでいる間にやめれば残る）
        this.abandonFreeSave();
        const variant = scorpion ? { suits: 4, scorpion: true } : { suits, ...(small && { small: true }) };
        this.begin({ mode: 'free', seed, ...variant, solvable, open, elapsed: 0, hints: 0, undos: 0 }, [], true);
    }

    resumeFree() {
        const raw = this.freeSave();
        if (!raw) return this.refreshTitle();
        this.showGame();
        this.begin({ mode: 'free', seed: raw.seed, suits: normalizeSuits(raw.suits), solvable: raw.solvable !== false, open: raw.open === true, ...(raw.small === true && { small: true }), ...(raw.scorpion === true && { scorpion: true }), elapsed: Number(raw.elapsed) || 0, hints: Number(raw.hints) || 0, undos: Number(raw.undos) || 0, recorded: raw.recorded === true, moved: raw.moved === true }, raw.commands, false);
    }

    async startDaily() {
        const { suits } = this.settings;
        const key = jstDateKey();
        const { status, entry } = dailyStatus(load('daily'), key, suits);
        if (status === 'done') {
            const { moves, ms, hints = 0, undos = 0 } = entry.done;
            return this.showResult({ daily: key, suits, moves, ms, score: scoreOf({ moves, undos, sets: SETS }), hints, best: {} });
        }
        this.persist();
        this.stopTimer();
        this.hideCards();
        this.showGame();
        if (status === 'playing') {
            return this.begin({ mode: 'daily', dailyKey: key, seed: entry.seed, suits, solvable: true, elapsed: Number(entry.elapsed) || 0, hints: Number(entry.hints) || 0, undos: Number(entry.undos) || 0 }, entry.commands, false);
        }
        const seed = await this.pickSeed(dailyBaseSeed(key, suits), suits, true);
        if (seed === null) return;
        this.begin({ mode: 'daily', dailyKey: key, seed, suits, solvable: true, elapsed: 0, hints: 0, undos: 0 }, [], true);
    }

    begin(session, commands, deal) {
        let game;
        try {
            game = replay({ seed: session.seed, suits: session.suits, small: session.small, scorpion: session.scorpion, commands });
        } catch {
            // 保存が壊れていたら、同じ配置の最初から
            game = createGame({ seed: session.seed, suits: session.suits, small: session.small, scorpion: session.scorpion });
        }
        this.session = { ...session, done: game.won };
        this.game = game;
        this.ensureCards(session.suits);
        this.measure(); // 列の数で、札の大きさと置き場所が変わる
        this.clearHint();
        this.hideToast();
        this.where = null;
        this.els.modeLabel.textContent = session.mode === 'daily' ? `今日の問題 ${dateLabel(session.dailyKey)}・${LEVELS[session.suits]}` : levelName(session.suits, session.open, session.small, session.scorpion);
        this.showDeal(deal);
        this.persist();
        if (commands.length && !game.won) this.startTimer();
    }

    // 局面を出す。deal なら、山札の位置に重ねてから配る
    showDeal(deal) {
        if (deal && Motion.enabled()) {
            const { colX } = this.metrics;
            this.cardEls.forEach((el, card) => {
                el.hidden = card >= setsOf(this.game) * 13;
                el.classList.add('no-anim');
                el.style.transitionDelay = '';
                el.style.transform = `translate(${colX(this.game.tableau.length - 1)}px, 0px)`;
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
        this.dealToken++;
        this.setBusy(null);
        this.locked = false;
        this.stopTimer();
        this.race = race;
        this.session = { mode: 'online', online: true, seed: game.seed, suits: game.suits, open: game.open === true, small: game.small === true, scorpion: game.scorpion === true, solvable: false, elapsed: 0, hints: 0, undos: 0, done: game.won };
        this.game = game;
        this.showGame();
        this.ensureCards(game.suits);
        this.measure();
        this.clearHint();
        this.where = null;
        this.els.modeLabel.textContent = `オンライン・${levelName(game.suits, game.open, game.small, game.scorpion)}`;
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

    // 遊び方・メニュー・要望の窓を開いている間は、時間を進めない（オンラインは除く）
    dialogPaused() {
        return !this.isOnline && Boolean(this.els.help.open || this.els.menuDialog.open || document.querySelector('dialog.pwa-feedback[open]'));
    }

    // 要望・不具合の窓を開いている間は、時間を止める（オンラインは止めない）
    pauseForFeedback() {
        const dialog = document.querySelector('dialog.pwa-feedback[open]');
        if (!dialog || this.isOnline || this.els.game.hidden) return;
        this.persist();
        this.stopTimer();
        dialog.addEventListener('close', () => this.resumeTimer());
    }

    startTimer() {
        if (this.dialogPaused()) return;
        if (this.timerSince === null && this.session && !this.session.done && !document.hidden) this.timerSince = performance.now();
    }

    stopTimer() {
        if (this.timerSince === null) return;
        if (this.session) this.session.elapsed = this.elapsedNow();
        this.timerSince = null;
    }

    // 手を打ち始めた対局の時計を、止めた所から動かす
    resumeTimer() {
        if (!this.els.game.hidden && this.game && !this.game.won && (this.game.commands.length || this.session.elapsed > 0)) this.startTimer();
    }

    // ダイアログを開く。オンラインは全員の時間が進むので、止めない
    pauseFor(dialog) {
        if (!this.isOnline) this.stopTimer();
        dialog.showModal();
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
        if (s.mode === 'daily') save('daily', withDailyEntry(load('daily'), s.dailyKey, s.suits, entry));
        else saveResume('save', { ...entry, suits: s.suits, solvable: s.solvable, ...(s.open && { open: true }), ...(s.small && { small: true }), ...(s.scorpion && { scorpion: true }) });
    }

    // 今の点（500点から、1手ごとに1点減り、1組取り除くごとに100点増える）
    scoreNow() {
        if (!this.game) return scoreOf({});
        return scoreOf({ moves: this.game.commands.length, undos: this.session?.undos ?? 0, sets: this.game.sets.length });
    }

    updateInfo() {
        this.els.moves.textContent = String(this.game ? this.game.commands.length : 0);
        this.els.time.textContent = formatTime(this.elapsedNow());
        this.els.score.textContent = String(this.scoreNow());
    }

    updateActions() {
        const game = this.game;
        const playing = Boolean(game) && !game.won;
        this.els.undo.disabled = !playing || !game.commands.length || this.locked;
        this.els.hint.disabled = !playing || this.locked;
        // オンラインでは、元に戻す・ヒントを出さない
        this.els.undo.hidden = this.isOnline;
        this.els.hint.hidden = this.isOnline;
        const deals = game ? Math.ceil(game.stock.length / game.tableau.length) : 0;
        this.els.deal.disabled = !playing || !deals || this.locked;
        this.els.dealLabel.textContent = deals ? `配る ${deals}` : '配る';
    }

    // ---- 操作 ----

    play(command, { quiet = false } = {}) {
        const game = this.game;
        if (!game || game.won) return false;
        if (this.isOnline && !this.race?.canPlay()) return false;
        const result = applyCommand(game, command);
        if (!result.ok) return false;
        this.hideToast();
        this.clearHint();
        this.startTimer();
        const won = result.events.some(event => event.type === 'win');
        if (!quiet && !won) {
            if (result.events.some(event => event.type === 'set')) music.play('gain');
            else music.play(command.type === 'deal' ? 'draw' : 'place');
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

    // 山札から配る。配れないときは、理由を伝える
    deal() {
        const game = this.game;
        if (!game || game.won || this.locked) return;
        const error = dealError(game);
        if (error) {
            music.play('error');
            this.toast(error);
            return;
        }
        this.play({ type: 'deal' });
    }

    undoMove() {
        if (!this.game || this.game.won || this.locked || this.isOnline) return;
        const before = undo(this.game);
        if (!before) return;
        this.game = before;
        this.session.moved = true; // 全部戻してからやめても、手を動かした回に数える
        this.session.undos++;
        this.hideToast();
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

    // 札を押した・つまんだときに、どこから何枚を動かすことになるか
    grab(card) {
        const p = this.where?.[card];
        if (!p) return null;
        if (p.place === 's') return { kind: 'deal' };
        if (p.place[0] !== 't' || !p.up) return null;
        const from = Number(p.place.slice(1));
        const pile = this.game.tableau[from];
        return { kind: 'cards', from, count: pile.down.length + pile.up.length - p.index, lead: card };
    }

    onPointerDown(event) {
        if (this.press || this.locked || !this.game || this.game.won || event.button > 0) return;
        const cardEl = event.target.closest('.card');
        const slotEl = event.target.closest('.slot');
        let grabbed = null;
        if (cardEl) grabbed = this.grab(Number(cardEl.dataset.card));
        else if (slotEl?.dataset.place === 's') grabbed = { kind: 'deal' };
        if (!grabbed) return;
        event.preventDefault();
        this.press = { ...grabbed, id: event.pointerId, x: event.clientX, y: event.clientY, dragging: false };
        // 同じマークで順に続いていない札は、まとめて動かせない（cards が null）
        if (grabbed.kind === 'cards') this.press.cards = cardsAt(this.game, grabbed.from, grabbed.count);
        try {
            this.els.board.setPointerCapture(event.pointerId);
        } catch {
            // つかめなくても、押した・離したは届く
        }
    }

    onPointerMove(event) {
        const press = this.press;
        if (!press || press.id !== event.pointerId || press.kind !== 'cards' || !press.cards) return;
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
        if (press.kind === 'deal') return this.deal();
        if (!press.cards) {
            // まとめて動かせない札：なぜかを伝える（どの列でも同じ文）
            this.shake([press.lead]);
            this.toast(moveError(this.game, { from: press.from, to: (press.from + 1) % this.game.tableau.length, count: press.count }) ?? '動かせません');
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

    // つまんだ札（先頭の左上が x, y）を離した場所から、置き先を決める。重なりが大きい順に、置ける列を選ぶ
    dropTarget(press, x, y) {
        const { cw, ch, colX, tableauY, H } = this.metrics;
        const overlap = (l, t, r, b) => Math.max(0, Math.min(x + cw, r) - Math.max(x, l)) * Math.max(0, Math.min(y + ch, b) - Math.max(y, t));
        const hit = [];
        for (let to = 0; to < this.game.tableau.length; to++) {
            if (to === press.from) continue;
            const area = overlap(colX(to), tableauY - 4, colX(to) + cw, H);
            if (area > 0) hit.push({ to, area });
        }
        hit.sort((a, b) => b.area - a.area);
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
        const text = hint.command
            ? `${commandText(game, hint.command)}${hint.kind === 'guess' ? '（上がれるかは分かりません）' : ''}`
            : '進める手がありません。元に戻すか、新しいゲームを始めてください';
        if (hint.command) this.markCommand(hint.command);
        this.toast(text, hint.command ? 2800 : 4200);
        if (hint.kind !== 'solver') await this.offerRescue(game, text);
    }

    // 手順が見つからないとき：上がれる手順のある局面まで戻れるなら、まとめて戻すボタンを出す
    async offerRescue(game, text) {
        const moves = game.commands.length;
        const moved = () => this.game !== game || game.commands.length !== moves;
        const steps = rescueSteps(game);
        await wait(20);
        let next = { done: false };
        while (!next.done) {
            if (moved()) return;
            next = steps.next();
            await wait(0);
        }
        const count = next.value;
        if (moved() || !count) return;
        this.toast(`${text}。${count}手 戻すと、上がれる手順が見つかります`, 8000, { label: `${count}手戻す`, run: () => this.undoMany(count) });
    }

    // ヒントの「N手戻す」：まとめて戻す（点は、戻した手の数だけ引く）
    undoMany(count) {
        const game = this.game;
        if (!game || game.won || this.locked || this.isOnline || count > game.commands.length) return;
        this.game = replay({ seed: game.seed, suits: game.suits, small: game.small, scorpion: game.scorpion, commands: game.commands.slice(0, -count) });
        this.session.moved = true;
        this.session.undos += count;
        this.clearHint();
        this.hideToast();
        music.play('cancel');
        this.render();
        this.persist();
    }

    markCommand(command) {
        const game = this.game;
        if (command.type === 'deal') {
            if (game.stock.length) this.mark(this.cardEls[game.stock[game.stock.length - 1]]);
            this.mark(this.slots.s);
            return;
        }
        cardsAt(game, command.from, command.count).forEach(card => this.mark(this.cardEls[card]));
        const up = game.tableau[command.to].up;
        this.mark(up.length ? this.cardEls[up[up.length - 1]] : this.slots[`t${command.to}`]);
    }

    // ---- 上がり ----

    finish() {
        const s = this.session;
        this.stopTimer();
        s.done = true;
        const moves = this.game.commands.length;
        const ms = Math.round(s.elapsed);
        const score = this.scoreNow();
        let best = {};
        if (!s.recorded) this.freshStats();
        // 結果が付いたあとのやり直しは、記録に入れない
        if (s.recorded) {
            if (s.mode !== 'daily') saveResume('save', null);
        } else if (s.mode === 'daily') {
            recordDaily(this.stats, s.dailyKey, s.suits, { moves, ms, score });
            save('daily', withDailyEntry(load('daily'), s.dailyKey, s.suits, { seed: s.seed, done: { moves, ms, hints: s.hints, undos: s.undos } }));
            recordResult({ game: GAME, id: dailyResultId(s.dailyKey, s.suits), outcome: 'win' });
        } else {
            best = recordGame(this.stats, s.suits, { won: true, moves, ms, score, hints: s.hints, open: s.open, small: s.small, scorpion: s.scorpion });
            saveResume('save', null);
            recordResult({ game: GAME, id: resultId(s.seed, s.suits, s), outcome: 'win' });
        }
        if (!s.recorded) this.keepStats();
        music.play('win');
        this.updateActions();
        this.cancelResult = Motion.afterIdle(() => this.showResult({ daily: s.mode === 'daily' ? s.dailyKey : null, suits: s.suits, moves, ms, score, hints: s.hints, best, open: s.open, small: s.small, scorpion: s.scorpion }), 600);
    }

    showResult({ daily, suits, moves, ms, score, hints, best, open = false, small = false, scorpion = false }) {
        const { resultTitle, resultSub, resultList, resultBest, again, result } = this.els;
        resultTitle.textContent = '上がり！';
        const streak = daily ? dailyStreak(this.stats, daily) : 0;
        resultSub.textContent = daily ? `今日の問題 ${dateLabel(daily)}・${LEVELS[suits]}${streak > 1 ? `・${streak}日連続` : ''}` : levelName(suits, open, small, scorpion);
        const rows = [['手数', `${moves}手`], ['タイム', formatTime(ms)], ['点', `${score}点`], ['ヒント', hints ? `${hints}回` : 'なし']];
        resultList.innerHTML = rows.map(([name, value]) => `<dt>${name}</dt><dd>${value}</dd>`).join('');
        const updated = [best.bestMoves && '最少の手数', best.bestMs && '最短のタイム', best.bestScore && '最高の点'].filter(Boolean);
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
            const sim = createGame({ seed: s.seed, suits: s.suits, small: this.game.small, scorpion: this.game.scorpion });
            for (const command of this.game.commands) {
                lines.push(commandText(sim, command));
                applyCommand(sim, command);
            }
        }
        this.els.log.innerHTML = lines.map(line => `<li>${line}</li>`).join('');
        // 全部見せる：山札の並びも、配る回ごとに見せる
        const showStock = Boolean(this.game && s?.open);
        this.els.stockOrder.hidden = !showStock;
        if (showStock) {
            const name = (card) => `${SUIT_MARKS[suitOf(card, this.game.suits)]}${RANK_LABELS[rankOf(card)]}`;
            const next = [...this.game.stock].reverse().map(name);
            const rows = [];
            const piles = this.game.tableau.length;
            for (let i = 0; i < next.length; i += piles) rows.push(`${i / piles + 1}回目：${next.slice(i, i + piles).join(' ')}`);
            this.els.stockOrder.textContent = `山札（左の列から配る順）\n${rows.join('\n') || 'なし'}`;
        }
        this.els.restart.disabled = !this.game;
        // オンラインでは、やり直す・新しいゲームを出さない
        this.els.restart.hidden = this.isOnline;
        this.els.newGame.hidden = this.isOnline;
        this.pauseFor(this.els.menuDialog);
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
        els.level.addEventListener('click', event => {
            const button = event.target.closest('button[data-suits]');
            if (!button) return;
            this.settings.suits = normalizeSuits(button.dataset.suits);
            save('settings', this.settings);
            music.play('select');
            this.refreshTitle();
        });
        els.size.addEventListener('click', event => {
            const button = event.target.closest('button[data-size]');
            if (!button) return;
            this.settings.small = button.dataset.size === 'small';
            this.settings.scorpion = button.dataset.size === 'scorpion';
            save('settings', this.settings);
            music.play('select');
            this.refreshTitle();
        });
        els.solvable.addEventListener('click', () => {
            if (this.settings.suits === 4 && !this.settings.scorpion) return; // むずかしいは、上がれる配置の確認をしない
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
        $('open-help-game').addEventListener('click', () => this.pauseFor(els.help));
        for (const dialog of [els.help, els.menuDialog]) dialog.addEventListener('close', () => this.resumeTimer());
        document.querySelectorAll('dialog .close').forEach(button => button.addEventListener('click', () => button.closest('dialog').close()));
        // 外側（背景）を押したら閉じる
        document.querySelectorAll('dialog').forEach(dialog => dialog.addEventListener('click', event => {
            if (event.target === dialog && dialog !== els.result) dialog.close();
        }));

        els.board.addEventListener('pointerdown', event => this.onPointerDown(event));
        els.board.addEventListener('pointermove', event => this.onPointerMove(event));
        els.board.addEventListener('pointerup', event => this.onPointerUp(event));
        els.board.addEventListener('pointercancel', event => this.onPointerUp(event, true));

        els.undo.addEventListener('click', () => this.undoMove());
        els.hint.addEventListener('click', () => this.showHint());
        els.deal.addEventListener('click', () => this.deal());
        els.menu.addEventListener('click', () => this.openMenu());
        els.restart.addEventListener('click', event => {
            const losing = Boolean(this.session && !this.session.done && this.game?.commands.length);
            this.confirmTwice(els.restart, event, losing, '最初からやり直す？', () => this.restart());
        });
        els.newGame.addEventListener('click', event => this.confirmTwice(els.newGame, event, this.hasUnfinished(), 'やめて新しく？', () => {
            if (this.session?.mode === 'daily') this.persist();
            this.startFree();
        }));
        els.again.addEventListener('click', () => this.playAgain());
        // 要望の窓は pwa.js が押されたときに作るので、作られたあとで調べる
        document.querySelectorAll('a.feedback-link').forEach(link => link.addEventListener('click', () => setTimeout(() => this.pauseForFeedback(), 0)));
        // 窓を閉じたら、2回押しの確かめを解く
        document.querySelectorAll('dialog').forEach(dialog => dialog.addEventListener('close', () => this.disarm()));
        $('result-home').addEventListener('click', () => {
            this.closeDialogs();
            this.showTitle();
        });

        // 別のタブを見ている間は、時間を止める
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) {
                this.persist();
                this.stopTimer();
            } else this.resumeTimer();
        });
        window.addEventListener('pagehide', () => this.persist());
    }
}
