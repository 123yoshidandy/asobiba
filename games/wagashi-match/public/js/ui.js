/**
 * 和菓子ならべの画面
 *
 * 和菓子は盤のマスの数だけ要素を作り置きし、マスの位置へ transform で置く
 * 操作はすべて play() から game.js の applyCommand に通す。ロジックは1つの操作を一度に進め、画面は返ってきた出来事
 * （入れ替え・消える・落ちる・ならべ直し）を順に見せる。途中経過は、操作のたびに端末へ保存する
 * 動かす部分は、OS の「視差効果を減らす」設定のとき（Motion.enabled() が false）省いて、盤をすぐ更新する
 */

import {
    MODES, MODE_IDS, COLS, ROWS, createGame, applyCommand, replay, isLegalSwap, adjacent, rowOf, colOf,
    normalizeMode, normalizeSeed, movesLeft, isCleared
} from './game.js';
import { suggest, commandText, directionText } from './hint.js';
import { jstDateKey, dateLabel, dailySeed, dailyResultId, dailyStatus, DAILY_MODE } from './daily.js';
import { normalizeStats, recordGame, recordDaily, dailyStreak, formatTime, formatScore } from './stats.js';
import { load, save, saveResume } from './storage.js';
import { symbolsSvg, createTileElement, setTilePiece, tileHtml, kindName } from './art.js';
import { renderHelpPictures } from './help-pictures.js';
import { music } from './music.js';
import * as Motion from './motion/motion.js';
import { recordResult } from './netplay/user-stats.js';
import { createSeed } from './random.js';

const GAME = 'wagashi-match';
const TIME_LIMIT_MS = MODES.time.seconds * 1000;
const SWAP_MS = 150; // 入れ替えの動き
const CLEAR_MS = 190; // 消える動き
const FALL_BASE_MS = 100; // 落ちる動き（段の数に応じて足す）
const FALL_STEP_MS = 55;
const MODE_NOTES = {
    moves: `${MODES.moves.moves}手で、${formatScore(MODES.moves.target)}点をめざす`,
    time: `${MODES.time.seconds}秒で、高得点をめざす`,
    relax: '手数も時間も無制限。やめるまで遊べる'
};

const CONFIRM_GUARD_MS = 450; // 二度押しの確かめで、続けざまの2回目を受け付けない間
const CONFIRM_MS = 4000; // 確かめの表示を戻すまで

const $ = (id) => document.getElementById(id);
const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));
const randomSeed = () => createSeed();

// 自由に遊んだ対局の「もう一度」は、始めたときの設定で始める（タイトルの選びは変えない）
function startSame(ui) {
    const used = load('start');
    if (!used) return ui.startFree();
    return ui.startFree({ mode: used.mode });
}

/**
 * 知らせを出す上端の位置。いつもの場所（box）が、光らせた和菓子（marks）に重なるときだけ、重ならない場所のうちいちばん下を返す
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
            title: $('screen-title'), game: $('screen-game'), board: $('board'),
            modeSeg: $('mode-seg'), modeNote: $('mode-note'), start: $('start'), resume: $('resume'),
            daily: $('daily'), dailyNote: $('daily-note'), record: $('record'),
            modeLabel: $('mode-label'), score: $('score'), limit: $('limit'), meter: $('meter'), meterFill: $('meter-fill'),
            hint: $('hint'), menu: $('menu'),
            menuDialog: $('menu-dialog'), log: $('log'), restart: $('restart'), newGame: $('new-game'), finishNow: $('finish'),
            result: $('result'), resultTitle: $('result-title'), resultSub: $('result-sub'), resultList: $('result-list'), resultBest: $('result-best'), again: $('again'),
            help: $('help'), toast: $('toast'), actions: document.querySelector('.actions')
        };
        const saved = load('settings');
        this.settings = { mode: normalizeMode(saved?.mode) };
        this.stats = normalizeStats(load('stats'));
        this.game = null;
        this.session = null; // { kind, mode, seed, ..., online（オンラインの対戦中か） }
        this.race = null; // オンラインの対戦の進め方（solo-race-kit の SoloRaceSession。online.js が渡す）
        this.onlineLeave = null; // オンラインの対戦中の「ホーム」（online.js が決める。確認してから部屋を出る）
        this.metrics = null;
        this.tileEls = [];
        this.selected = null;
        this.busy = false; // 入れ替えの動きを見せている間・ヒントを探す間は、操作を受けない
        this.ending = false; // 動きの途中で「ここで終わる」を押した
        this.token = 0; // 新しいゲームを始めたら進める（前のゲームの動きを途中で止める）
        this.shownScore = null; // 動きを見せている間の、見せている得点
        this.timerSince = null;
        this.timerArmed = false; // 時間制限：最初の1手を打ったあと
        this.covered = false; // 窓（メニュー・遊び方）が盤をおおっている
        this.hinted = [];
        this.drag = null;
        this.armed = null; // 2回押しの確かめを待っているボタン

        $('symbols').innerHTML = symbolsSvg();
        $('title-art').innerHTML = [0, 1, 2, 3, 4, 5].map(kind => tileHtml(kind)).join('');
        renderHelpPictures(document);
        this.buildBoard();
        this.bind();
        new ResizeObserver(() => {
            if (!this.els.game.hidden) this.measure();
        }).observe(this.els.board);
        setInterval(() => this.tick(), 200);
    }

    // ---- 盤の部品 ----

    buildBoard() {
        this.tileEls = Array.from({ length: COLS * ROWS }, (_, cell) => {
            const el = createTileElement(cell);
            el.classList.add('gone');
            this.els.board.append(el);
            return el;
        });
    }

    // 場の大きさから、マスの大きさと置き場所を決める（正方形のマス）
    measure() {
        const { board } = this.els;
        const W = board.clientWidth;
        const H = board.clientHeight;
        if (!W || !H) return;
        const size = Math.floor(Math.min(W / COLS, H / ROWS));
        const left = Math.floor((W - COLS * size) / 2);
        const top = Math.floor((H - ROWS * size) / 2);
        this.metrics = { W, H, size, left, top };
        board.style.setProperty('--cell', `${size}px`);
        this.tileEls.forEach((el, cell) => {
            el.style.transform = `translate(${left + colOf(cell) * size}px, ${top + rowOf(cell) * size}px)`;
        });
    }

    // 盤を、局面（種類と特別の並び）のとおりに描く
    paint(tiles, specials) {
        tiles.forEach((kind, cell) => {
            const el = this.tileEls[cell];
            if (kind >= 0) {
                setTilePiece(el, kind, specials[cell]);
                el.classList.remove('gone');
                el.disabled = false;
            } else {
                setTilePiece(el, -1);
                el.classList.add('gone');
                el.disabled = true;
                el.classList.remove('selected');
            }
        });
    }

    inner(cell) {
        return this.tileEls[cell].firstElementChild;
    }

    // マス cell の和菓子を、マス from から来たように動かす
    slideFrom(cell, from, ms = SWAP_MS) {
        const { size } = this.metrics;
        const dx = (colOf(from) - colOf(cell)) * size;
        const dy = (rowOf(from) - rowOf(cell)) * size;
        this.inner(cell).animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'translate(0, 0)' }], { duration: ms, easing: 'ease-out' });
    }

    // ---- 画面の切り替え ----

    showTitle() {
        this.token++;
        this.busy = false;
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
        if (!raw || normalizeSeed(raw.seed) === null || !MODES[raw.mode] || !Array.isArray(raw.commands)) return null;
        return raw;
    }

    refreshTitle() {
        this.disarm();
        const { mode } = this.settings;
        this.els.modeSeg.querySelectorAll('button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === mode)));
        this.els.modeNote.textContent = MODE_NOTES[mode];
        this.els.resume.hidden = !this.freeSave();
        this.els.start.className = this.els.resume.hidden ? 'btn primary' : 'btn secondary'; // 途中の対局があるときは「続きから」が主
        const key = jstDateKey();
        const { status, entry } = dailyStatus(load('daily'), key);
        const note = { new: '', playing: '・途中', done: entry?.done ? `・済 ${formatScore(entry.done.score)}点` : '' }[status];
        this.els.dailyNote.textContent = `${dateLabel(key)}${note}`;
        const row = this.stats[mode];
        const parts = [];
        if (row.played) parts.push(`${MODES[mode].label}：${row.played}回`);
        if (mode === 'moves' && row.played) parts.push(`クリア ${row.cleared}回`);
        if (mode === 'relax') {
            if (row.bestChain) parts.push(`最大 ${row.bestChain}連鎖`);
        } else if (row.best !== null) {
            parts.push(`最高 ${formatScore(row.best)}点`);
        }
        const streak = dailyStreak(this.stats, key);
        if (streak > 1) parts.push(`今日の問題 ${streak}日連続`);
        this.els.record.textContent = parts.join('・');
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

    // 終わらずにやめた（1手でも動かしていれば、回数に数える）
    abandonFreeSave() {
        const raw = this.freeSave();
        if (!raw) return;
        saveResume('save', null);
        if (raw.recorded || (!raw.commands.length && !raw.moved)) return;
        this.freshStats();
        recordGame(this.stats, { mode: raw.mode });
        this.keepStats();
        recordResult({ game: GAME, id: `${GAME}-${raw.seed}-${raw.mode}-${raw.started ?? 0}`, outcome: raw.mode === 'moves' ? 'loss' : null });
    }

    hideTiles() {
        this.token++;
        this.busy = false;
        this.game = null;
        this.session = null;
        this.tileEls.forEach(el => { setTilePiece(el, -1); el.classList.add('gone'); el.disabled = true; });
        this.selected = null;
        this.shownScore = null;
        this.updateInfo();
        this.updateActions();
    }

    // 新しいゲーム。options：{ seed, mode }（省くと、設定とおまかせのシード）
    startFree({ seed = randomSeed(), mode = this.settings.mode } = {}) {
        save('start', { mode });
        this.closeDialogs();
        this.cancelResult?.();
        this.stopTimer();
        this.abandonFreeSave();
        this.hideTiles();
        this.showGame();
        this.begin({ kind: 'free', mode: normalizeMode(mode), seed, started: Date.now(), elapsed: 0, hints: 0 }, [], true);
    }

    resumeFree() {
        const raw = this.freeSave();
        if (!raw) return this.refreshTitle();
        this.showGame();
        this.begin({ kind: 'free', mode: raw.mode, seed: raw.seed, started: raw.started ?? 0, elapsed: Number(raw.elapsed) || 0, hints: Number(raw.hints) || 0, recorded: raw.recorded === true, moved: raw.moved === true }, raw.commands, false);
    }

    // オンライン：配られたシードの盤を出す（記録・続きからの保存には数えない。記録は race が送る）
    beginOnline(game, race) {
        this.closeDialogs();
        this.cancelResult?.();
        this.stopTimer();
        this.hideTiles();
        this.race = race;
        this.showGame();
        this.begin({ kind: 'online', online: true, mode: game.mode, seed: game.seed, started: 0, elapsed: 0, hints: 0 }, [], true, game);
    }

    // オンラインの部屋を出た
    endOnline() {
        this.race = null;
        this.hideTiles();
        this.showTitle();
    }

    get isOnline() {
        return this.session?.online === true;
    }

    // オンライン：まだ始まっていない（カウントダウン中）・確定した・時間切れのあいだは、操作しない
    get raceLocked() {
        return this.race !== null && !this.race.canPlay();
    }

    startDaily() {
        const key = jstDateKey();
        const { status, entry } = dailyStatus(load('daily'), key);
        if (status === 'done') {
            return this.showResult({ daily: key, mode: DAILY_MODE, ...entry.done, moves: MODES[DAILY_MODE].moves, target: MODES[DAILY_MODE].target, best: {} });
        }
        this.persist();
        this.stopTimer();
        this.hideTiles();
        this.showGame();
        const base = { kind: 'daily', mode: DAILY_MODE, dailyKey: key };
        if (status === 'playing') return this.begin({ ...base, seed: entry.seed, elapsed: 0, hints: Number(entry.hints) || 0 }, entry.commands, false);
        this.begin({ ...base, seed: dailySeed(key), elapsed: 0, hints: 0 }, [], true);
    }

    // preset：オンラインで、race が持つゲーム（同じものを遊ぶ。記録の送り元になる）
    begin(session, commands, fresh, preset = null) {
        const setup = { seed: session.seed, mode: session.mode };
        let game = preset;
        if (!game) {
            try {
                game = replay({ ...setup, commands });
            } catch {
                // 保存が壊れていたら、同じ問題の最初から
                game = createGame(setup);
            }
        }
        this.token++;
        this.busy = false;
        this.ending = false;
        this.session = { ...session, done: game.over, reached: isCleared(game), outcome: null };
        this.game = game;
        this.selected = null;
        this.shownScore = null;
        this.timerArmed = false;
        this.covered = false; // 始める前に窓は閉じてある（閉じた知らせが届く前でも、時間を動かせるようにする）
        this.clearHint();
        this.measure();
        this.paint(game.tiles, game.specials);
        this.updateInfo();
        this.updateActions();
        if (fresh && Motion.enabled()) {
            music.play('shuffle');
            this.tileEls.forEach((el, cell) => {
                this.inner(cell).animate([{ transform: 'scale(.5)', opacity: 0 }, { transform: 'scale(1.1)', opacity: 1, offset: 0.7 }, { transform: 'scale(1)', opacity: 1 }], { duration: 300, delay: (rowOf(cell) + colOf(cell)) * 28, easing: 'ease-out', fill: 'backwards' });
            });
        }
        // 時間制限の続きは、開いた時点から時計を進める（止めたまま盤を眺めて考えられないように）
        if (game.mode === 'time' && game.commands.length && !game.over) this.startTimer();
        this.persist();
        // 終わった局面のまま保存が残っていたら、ここで結果を付ける
        if (game.over && !session.online) this.finish();
    }

    // ---- 時間と保存 ----

    elapsedNow() {
        if (!this.session) return 0;
        return this.session.elapsed + (this.timerSince === null ? 0 : performance.now() - this.timerSince);
    }

    startTimer() {
        this.timerArmed = true;
        if (this.timerSince === null && this.session && !this.session.done && !this.covered && !document.hidden) this.timerSince = performance.now();
    }

    stopTimer() {
        if (this.timerSince === null) return;
        if (this.session) this.session.elapsed = this.elapsedNow();
        this.timerSince = null;
    }

    // メニュー・遊び方を開いている間は時間を止め、閉じたら続きから（オンラインは全員が同時に進むので止めない）
    setCovered(open) {
        const covered = open && !this.isOnline;
        if (covered === this.covered) return;
        this.covered = covered;
        if (covered) this.stopTimer();
        else if (!this.els.game.hidden && this.timerArmed && this.game && !this.game.over) this.startTimer();
    }

    // 時間制限の残り（ミリ秒。時間制限でなければ null）
    timeLeft() {
        return this.game?.mode === 'time' ? TIME_LIMIT_MS - this.elapsedNow() : null;
    }

    persist() {
        const s = this.session;
        if (!s || !this.game || s.done) return;
        if (this.timerSince !== null) {
            s.elapsed = this.elapsedNow();
            this.timerSince = performance.now();
        }
        if (s.online) return;
        // 終えた今日の問題のやり直しは、終えた記録を残すため保存しない
        if (s.recorded && s.kind === 'daily') return;
        const entry = { seed: s.seed, commands: this.game.commands, hints: s.hints, ...(s.recorded && { recorded: true }), ...(s.moved && { moved: true }) };
        if (s.kind === 'daily') save('daily', { key: s.dailyKey, ...entry });
        else saveResume('save', { ...entry, mode: s.mode, elapsed: Math.round(s.elapsed), started: s.started });
    }

    // 時間を見る（時間制限が切れたら、動きが終わるのを待って終わりにする）
    tick() {
        this.updateInfo();
        const left = this.timeLeft();
        if (left !== null && left <= 0 && !this.game.over && !this.busy) this.play({ type: 'end' });
    }

    updateInfo() {
        const game = this.game;
        const s = this.session;
        this.els.score.textContent = formatScore(game ? (this.shownScore ?? game.score) : 0);
        if (!game || !s) {
            this.els.limit.textContent = '';
            this.els.meter.hidden = true;
            return;
        }
        const target = s.online ? null : game.target; // オンラインは目標の点を使わない（得点の多さで競う）
        const label = s.online ? 'オンライン' : s.kind === 'daily' ? '今日の問題' : MODES[game.mode].label;
        this.els.modeLabel.textContent = target !== null ? `${label}・目標 ${formatScore(target)}点` : label;
        const shown = this.shownScore ?? game.score;
        let ratio = null;
        if (game.mode === 'moves') {
            this.els.limit.textContent = `残り${movesLeft(game)}手`;
            ratio = target === null ? null : Math.min(1, shown / target);
        } else if (game.mode === 'time') {
            const left = Math.max(0, this.timeLeft());
            this.els.limit.textContent = `残り ${formatTime(Math.ceil(left / 1000) * 1000)}`;
            ratio = left / TIME_LIMIT_MS;
        } else {
            this.els.limit.textContent = `${game.moves}手`;
        }
        this.els.meter.hidden = ratio === null;
        this.els.meter.classList.toggle('reached', game.mode === 'moves' && target !== null && shown >= target);
        this.els.meterFill.style.width = `${Math.round((ratio ?? 0) * 100)}%`;
    }

    updateActions() {
        const playing = Boolean(this.game) && !this.game.over;
        this.els.hint.disabled = !playing || this.busy;
        // オンラインでは、ヒントとメニュー（やり直し・新しいゲーム）を出さない
        this.els.actions.hidden = this.isOnline;
    }

    // ---- 操作 ----

    async play(command, { quiet = false } = {}) {
        const game = this.game;
        if (!game || game.over || this.busy) return false;
        const scoreBefore = game.score;
        const result = applyCommand(game, command);
        if (!result.ok) return false;
        const token = this.token;
        this.busy = true;
        this.shownScore = scoreBefore; // 動きを見せている間は、消えるたびに増やして見せる
        this.clearHint();
        this.setSelected(null);
        if (command.type === 'swap' && game.mode === 'time') this.startTimer();
        this.persist();
        this.race?.changed(); // オンライン：記録を送る（手数を使い切っていれば確定する）
        if (game.over && !this.isOnline) this.record(); // 動きの途中でホームに戻る・読み込み直すと finish まで来ないので、先に記録する
        this.updateActions();
        if (quiet) {
            this.paint(game.tiles, game.specials);
        } else {
            await this.playEvents(result.events, token);
            if (token !== this.token) return true;
            this.paint(game.tiles, game.specials);
        }
        this.busy = false;
        this.shownScore = null;
        this.updateInfo();
        this.updateActions();
        if (game.over) this.finish();
        else {
            if (game.target !== null && !this.session.online && !this.session.reached && isCleared(game)) {
                this.session.reached = true;
                this.toast('目標達成！ここからは高得点をめざそう', 3000);
            }
            const left = this.timeLeft();
            if ((left !== null && left <= 0) || this.ending) this.play({ type: 'end' });
        }
        return true;
    }

    // 「ここで終わる」。動きの途中なら、終わるのを待って終わりにする
    endNow() {
        if (this.busy) this.ending = true;
        else this.play({ type: 'end' });
    }

    // 出来事を順に見せる（token が変わったら、新しいゲームが始まったので止める）
    async playEvents(events, token) {
        for (const event of events) {
            if (token !== this.token) return;
            if (event.type === 'swap') await this.showSwap(event);
            else if (event.type === 'clear') await this.showClear(event);
            else if (event.type === 'fall') await this.showFall(event);
            else if (event.type === 'reshuffle') await this.showReshuffle(event);
        }
    }

    async showSwap(event) {
        this.paint(event.tiles, event.specials);
        this.updateInfo();
        if (!Motion.enabled()) return;
        this.slideFrom(event.a, event.b);
        this.slideFrom(event.b, event.a);
        await wait(SWAP_MS);
    }

    async showClear(event) {
        const animate = Motion.enabled();
        this.shownScore = event.score;
        if (animate) {
            event.cells.forEach(cell => {
                this.inner(cell).animate([{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(.25) rotate(25deg)', opacity: 0 }], { duration: CLEAR_MS, easing: 'ease-in', fill: 'forwards' });
            });
            this.showPoints(event);
            music.play('gain', { volume: Math.min(1.6, 1 + 0.15 * (event.chain - 1)) });
            await wait(CLEAR_MS);
        } else {
            music.play('gain');
        }
        this.paint(event.tiles, event.specials);
        this.tileEls.forEach(el => el.firstElementChild.getAnimations().forEach(a => a.cancel()));
        if (animate) {
            event.spawns.forEach(({ cell }) => {
                this.inner(cell).animate([{ transform: 'scale(.4)' }, { transform: 'scale(1.18)', offset: 0.6 }, { transform: 'scale(1)' }], { duration: 260, easing: 'ease-out' });
            });
        }
        this.updateInfo();
    }

    // 消えたところに、点と連鎖の回数を浮かべる
    showPoints(event) {
        const { size, left, top } = this.metrics;
        const cx = event.cells.reduce((sum, cell) => sum + colOf(cell) + 0.5, 0) / event.cells.length;
        const cy = event.cells.reduce((sum, cell) => sum + rowOf(cell) + 0.5, 0) / event.cells.length;
        const popup = document.createElement('div');
        popup.className = `popup${event.chain > 1 ? ' chain' : ''}`;
        popup.textContent = `${event.chain > 1 ? `${event.chain}連鎖 ` : ''}+${event.points}`;
        popup.style.left = `${left + cx * size}px`;
        popup.style.top = `${top + cy * size}px`;
        this.els.board.append(popup);
        setTimeout(() => popup.remove(), 800);
    }

    async showFall(event) {
        this.paint(event.tiles, event.specials);
        if (!Motion.enabled()) return;
        const { size } = this.metrics;
        let longest = 0;
        const drop = (to, rows) => {
            longest = Math.max(longest, rows);
            this.inner(to).animate([{ transform: `translateY(${-rows * size}px)` }, { transform: 'translateY(0)' }], { duration: FALL_BASE_MS + FALL_STEP_MS * rows, easing: 'cubic-bezier(.4,.1,.7,1)' });
        };
        event.moves.forEach(({ from, to }) => drop(to, rowOf(to) - rowOf(from)));
        event.fresh.forEach(({ to, from }) => drop(to, rowOf(to) - from));
        await wait(FALL_BASE_MS + FALL_STEP_MS * longest);
    }

    async showReshuffle(event) {
        this.paint(event.tiles, event.specials);
        music.play('shuffle');
        this.toast('動かせる手がないので、ならべ直しました');
        if (!Motion.enabled()) return;
        this.tileEls.forEach((el, cell) => {
            this.inner(cell).animate([{ transform: 'scale(.6)' }, { transform: 'scale(1.1)', offset: 0.7 }, { transform: 'scale(1)' }], { duration: 320, delay: (rowOf(cell) + colOf(cell)) * 22, easing: 'ease-out' });
        });
        await wait(520);
    }

    setSelected(cell) {
        if (this.selected !== null) this.tileEls[this.selected]?.classList.remove('selected');
        this.selected = cell;
        if (cell !== null) this.tileEls[cell].classList.add('selected');
    }

    // 並ばない入れ替えは、少し動いて戻る
    async bump(a, b) {
        music.play('error');
        this.setSelected(null);
        if (!Motion.enabled()) return;
        const { size } = this.metrics;
        const nudge = (cell, to) => {
            const dx = (colOf(to) - colOf(cell)) * size * 0.35;
            const dy = (rowOf(to) - rowOf(cell)) * size * 0.35;
            this.inner(cell).animate([{ transform: 'translate(0, 0)' }, { transform: `translate(${dx}px, ${dy}px)` }, { transform: 'translate(0, 0)' }], { duration: 220, easing: 'ease-in-out' });
        };
        nudge(a, b);
        nudge(b, a);
    }

    // 入れ替えを試す（a と b は隣り合うマス）
    trySwap(a, b) {
        const game = this.game;
        if (!game || game.over || this.busy || this.timeUp() || this.raceLocked) return;
        this.clearHint();
        if (!isLegalSwap(game, a, b)) {
            this.bump(a, b);
            this.toast('その入れ替えでは、並びません');
            return;
        }
        this.play({ type: 'swap', a, b });
    }

    timeUp() {
        const left = this.timeLeft();
        return left !== null && left <= 0;
    }

    // 和菓子を1つ押した（選ぶ・選びなおす・隣なら入れ替える）
    onTap(cell) {
        const game = this.game;
        if (!game || game.over || this.busy || this.timeUp() || this.raceLocked || !(game.tiles[cell] >= 0)) return;
        this.clearHint();
        const first = this.selected;
        if (first === null) {
            this.setSelected(cell);
            music.play('select');
        } else if (first === cell) {
            this.setSelected(null);
            music.play('cancel');
        } else if (adjacent(first, cell)) {
            this.setSelected(null);
            this.trySwap(first, cell);
        } else {
            this.setSelected(cell);
            music.play('select');
        }
    }

    // なぞった向きの隣のマス（盤の外なら null）
    neighbor(cell, dx, dy) {
        if (Math.abs(dx) >= Math.abs(dy)) {
            const c = colOf(cell) + Math.sign(dx);
            return c < 0 || c >= COLS ? null : cell + Math.sign(dx);
        }
        const r = rowOf(cell) + Math.sign(dy);
        return r < 0 || r >= ROWS ? null : cell + Math.sign(dy) * COLS;
    }

    // ---- ヒント ----

    clearHint() {
        this.hinted.forEach(el => el.classList.remove('recommended'));
        this.hinted = [];
    }

    showHint() {
        const game = this.game;
        if (!game || game.over || this.busy || this.timeUp() || this.isOnline) return;
        this.clearHint();
        const hint = suggest(game);
        if (!hint.command) return;
        this.session.hints++;
        this.persist();
        music.play('select');
        this.setSelected(null);
        const { a, b } = hint.command;
        [a, b].forEach(cell => {
            this.tileEls[cell].classList.add('recommended');
            this.hinted.push(this.tileEls[cell]);
        });
        this.toast(`${kindName(game.tiles[a], game.specials[a])}を${directionText(game, a, b)}入れ替えると、+${hint.gain}点`);
    }

    // ---- 終わり ----

    finish() {
        const s = this.session;
        const game = this.game;
        this.stopTimer();
        // オンライン：結果は対戦の終わりに順位の窓で出す（記録・成績には数えない）
        if (s.online) {
            s.done = true;
            music.play('notify');
            this.updateActions();
            this.toast('終了！ ほかの人を待っています');
            return;
        }
        const { result, best } = this.record();
        // 動きの途中で時間が切れ、ホームに戻ったあとで終わった：記録だけ付けて、タイトルの上に窓を出さない
        if (this.els.game.hidden) return this.refreshTitle();
        music.play(game.mode === 'moves' ? (result.cleared ? 'win' : 'lose') : (best.best ? 'win' : 'notify'));
        this.updateActions();
        this.cancelResult = Motion.afterIdle(() => this.showResult({ daily: s.kind === 'daily' ? s.dailyKey : null, ...result, moves: game.moves, target: game.target, best }), 500);
    }

    // 終わった対局の結果を、記録と保存に付ける（1回だけ。2回目は同じ結果を返す）
    record() {
        const s = this.session;
        const game = this.game;
        if (s.outcome) return s.outcome;
        s.done = true;
        const cleared = isCleared(game);
        const result = { mode: game.mode, score: game.score, cleared, maxChain: game.maxChain, hints: s.hints };
        let best = {};
        if (!s.recorded) this.freshStats();
        // 終えたあとのやり直しは、記録に入れない
        if (s.recorded) {
            if (s.kind === 'free') saveResume('save', null);
        } else if (s.kind === 'daily') {
            recordDaily(this.stats, s.dailyKey, { score: game.score, cleared });
            save('daily', { key: s.dailyKey, seed: s.seed, done: { score: game.score, cleared, maxChain: game.maxChain, hints: s.hints } });
            recordResult({ game: GAME, id: dailyResultId(s.dailyKey), outcome: cleared ? 'win' : 'loss' });
        } else {
            best = recordGame(this.stats, result);
            saveResume('save', null);
            recordResult({ game: GAME, id: `${GAME}-${s.seed}-${game.mode}-${s.started ?? 0}`, outcome: game.mode === 'moves' ? (cleared ? 'win' : 'loss') : null });
        }
        if (!s.recorded) this.keepStats();
        s.outcome = { result, best };
        return s.outcome;
    }

    showResult({ daily, mode, score, cleared, moves, maxChain, hints, target, best }) {
        const { resultTitle, resultSub, resultList, resultBest, again, result } = this.els;
        resultTitle.textContent = mode === 'moves' ? (cleared ? '目標達成！' : '目標に届きませんでした') : mode === 'time' ? 'タイムアップ！' : 'おつかれさまでした';
        const streak = daily ? dailyStreak(this.stats, daily) : 0;
        resultSub.textContent = daily ? `今日の問題 ${dateLabel(daily)}${streak > 1 ? `・${streak}日連続` : ''}` : MODES[mode].label;
        const rows = [['得点', `${formatScore(score)}点`]];
        if (target !== null && target !== undefined) rows.push(['目標', `${formatScore(target)}点`]);
        rows.push(['手数', `${moves}手`], ['最大連鎖', `${maxChain}連鎖`], ['ヒント', hints ? `${hints}回` : 'なし']);
        resultList.innerHTML = rows.map(([name, value]) => `<dt>${name}</dt><dd>${value}</dd>`).join('');
        resultBest.hidden = !best.best;
        resultBest.textContent = best.best ? (mode === 'relax' ? '最大連鎖を更新しました' : '最高点を更新しました') : '';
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
        this.hideTiles();
        this.resumeFree();
    }

    // ---- メニュー・知らせ ----

    openMenu() {
        this.disarm();
        const s = this.session;
        const lines = [];
        if (this.game && s) {
            const sim = createGame({ seed: s.seed, mode: s.mode });
            for (const command of this.game.commands) {
                lines.push(commandText(sim, command));
                applyCommand(sim, command);
            }
        }
        this.els.log.innerHTML = lines.slice(-100).map(line => `<li>${line}</li>`).join('');
        this.els.restart.disabled = !this.game;
        this.els.finishNow.hidden = !(this.game && this.game.mode === 'relax' && !this.game.over);
        this.setCovered(true);
        this.els.menuDialog.showModal();
        this.els.log.scrollTop = this.els.log.scrollHeight;
    }

    restart() {
        const s = this.session;
        if (!s || this.busy) return;
        this.cancelResult?.();
        this.closeDialogs();
        this.stopTimer();
        if (s.done && s.kind === 'free') {
            // 終わったあとのやり直しは、記録に入れない新しい回として始める
            this.begin({ kind: 'free', mode: s.mode, seed: s.seed, started: Date.now(), elapsed: 0, hints: 0, recorded: true }, [], true);
            return;
        }
        if (s.done) s.recorded = true; // 終えた今日の問題のやり直し
        // 結果が付く前のやり直しは、同じ1回の続き（手を動かしていれば、やめたときに数える。ヒントの回数も引き継ぐ）
        else if (this.game.commands.length) s.moved = true;
        this.begin({ ...s, elapsed: 0 }, [], true);
    }

    closeDialogs() {
        document.querySelectorAll('dialog[open]').forEach(dialog => dialog.close());
    }

    toast(text, ms = 2600) {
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
        els.modeSeg.addEventListener('click', event => {
            const button = event.target.closest('button[data-value]');
            if (!button) return;
            this.settings.mode = normalizeMode(button.dataset.value);
            save('settings', this.settings);
            music.play('select');
            this.refreshTitle();
        });
        els.start.addEventListener('click', event => this.confirmTwice(els.start, event, this.hasUnfinished(), 'やめて新しく？', () => this.startFree()));
        els.resume.addEventListener('click', () => this.resumeFree());
        els.daily.addEventListener('click', () => this.startDaily());
        $('home').addEventListener('click', () => (this.isOnline && this.onlineLeave ? this.onlineLeave() : this.showTitle()));
        $('open-help-title').addEventListener('click', () => els.help.showModal());
        $('open-help-game').addEventListener('click', () => {
            this.setCovered(true);
            els.help.showModal();
        });
        for (const dialog of [els.menuDialog, els.help]) {
            dialog.addEventListener('close', () => this.setCovered(els.menuDialog.open || els.help.open));
        }
        document.querySelectorAll('dialog .close').forEach(button => button.addEventListener('click', () => button.closest('dialog').close()));
        // 外側（背景）を押したら閉じる
        document.querySelectorAll('dialog').forEach(dialog => dialog.addEventListener('click', event => {
            if (event.target === dialog && dialog !== els.result) dialog.close();
        }));

        // 盤：押す（選ぶ・隣と入れ替える）と、なぞる（その向きの隣と入れ替える）の両方に対応する
        const { board } = els;
        board.addEventListener('pointerdown', event => {
            const tile = event.target.closest('.tile');
            if (!tile || this.busy || event.button > 0) return;
            this.drag = { id: event.pointerId, cell: Number(tile.dataset.cell), x: event.clientX, y: event.clientY, swiped: false };
        });
        board.addEventListener('pointermove', event => {
            const drag = this.drag;
            if (!drag || drag.id !== event.pointerId || drag.swiped || !this.metrics) return; // 別の指の動きは見ない
            const dx = event.clientX - drag.x;
            const dy = event.clientY - drag.y;
            if (Math.max(Math.abs(dx), Math.abs(dy)) < this.metrics.size * 0.3) return;
            drag.swiped = true;
            const to = this.neighbor(drag.cell, dx, dy);
            if (to === null) return;
            this.setSelected(null);
            this.trySwap(drag.cell, to);
        });
        board.addEventListener('pointerup', event => {
            const drag = this.drag;
            if (drag?.id !== event.pointerId) return;
            this.drag = null;
            if (!drag.swiped) this.onTap(drag.cell);
        });
        board.addEventListener('pointercancel', event => { if (this.drag?.id === event.pointerId) this.drag = null; });
        // キーボード（Enter・Space）は click で来る
        board.addEventListener('click', event => {
            const tile = event.target.closest('.tile');
            if (tile && event.detail === 0) this.onTap(Number(tile.dataset.cell));
        });

        els.hint.addEventListener('click', () => this.showHint());
        els.menu.addEventListener('click', () => this.openMenu());
        els.restart.addEventListener('click', event => {
            const losing = Boolean(this.session && !this.session.done && this.game?.commands.length);
            this.confirmTwice(els.restart, event, losing, '最初からやり直す？', () => this.restart());
        });
        els.newGame.addEventListener('click', event => this.confirmTwice(els.newGame, event, this.hasUnfinished(), 'やめて新しく？', () => {
            if (this.session?.kind === 'daily') this.persist();
            this.startFree();
        }));
        els.finishNow.addEventListener('click', () => {
            this.closeDialogs();
            this.endNow();
        });
        els.again.addEventListener('click', () => this.playAgain());
        // 窓を閉じたら、2回押しの確かめを解く
        document.querySelectorAll('dialog').forEach(dialog => dialog.addEventListener('close', () => this.disarm()));
        $('result-home').addEventListener('click', () => {
            this.closeDialogs();
            this.showTitle();
        });

        // 別のタブを見ている間と、画面が見えたまま操作がほかへ移った間は、時間を止める
        const away = () => {
            this.persist();
            this.stopTimer();
        };
        const back = () => {
            if (!els.game.hidden && this.timerArmed && this.game && !this.game.over) this.startTimer();
        };
        document.addEventListener('visibilitychange', () => (document.hidden ? away() : back()));
        window.addEventListener('blur', away);
        window.addEventListener('focus', back);
        window.addEventListener('pagehide', () => this.persist());
    }
}
