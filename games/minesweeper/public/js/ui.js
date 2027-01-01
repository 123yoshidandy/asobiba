/**
 * マインスイーパーの画面
 *
 * 盤のマスは、作り置きした要素を、局面から決まる見た目に合わせて描き直す（前と同じなら触らない）
 * 操作はすべて play() から game.js の applyCommand に通す。途中経過は、操作のたびに端末へ保存する
 * 運に頼らず解ける盤を探す処理は、1つ調べるたびに描画へ戻る（solver.js の layoutCandidates）
 */

import {
    createGame, applyCommand, replay, undo, minesLeft, LEVELS, LEVEL_IDS, normalizeLevel,
    MARK_NONE, MARK_FLAG, MARK_QUESTION, MARK_FLAG2, MARK_FLAG3, isFlag, totalMines, variantKey, variantLabel, walked
} from './game.js';
import { layoutCandidates } from './solver.js';
import { suggest, hintText, commandText } from './hint.js';
import { jstDateKey, dateLabel, dailyBaseSeed, dailyStart, dailyResultId, dailyStatus, withDailyEntry } from './daily.js';
import { normalizeStats, recordGame, recordDaily, dailyStreak, formatTime, statsRow } from './stats.js';
import { load, save, saveResume } from './storage.js';
import { cellView, boardHtml } from './art.js';
import { renderHelpPictures } from './help-pictures.js';
import { music } from './music.js';
import { createSeed } from './random.js';
import * as Motion from './motion/motion.js';
import { recordResult } from './netplay/user-stats.js';
import { initVibrate, vibrate } from './vibrate.js';

initVibrate('minesweeper.vibrate');

const GAME = 'minesweeper';
const LONG_PRESS_MS = 420; // これ以上押し続けたら、ロングタップ
const MOVE_SLOP = 9; // これより動いたら、タップではなく、盤をなぞって動かしている
const HEX_STEP = Math.sqrt(3) / 2; // 六角の行の間隔（マスの幅を 1 として）
const HEX_EXTRA = 2 / Math.sqrt(3) - HEX_STEP; // 最後の行が、間隔より下に出る分
const MAX_CELL = 56; // マス1つの大きさの上限（px）
const ZOOM_FACTORS = [1, 1.8, 3]; // 全体表示を 1 とした、拡大の段階
const FLIPPED_MIN_CELL = 22; // 縦横を入れ替えた盤の、マスの大きさの下限（px。高さが足りなければ、縦になぞって見る）
const FREE_LIMIT = 400; // 運に頼らず解ける盤を探す数の上限（ふつうのゲーム）
const DAILY_LIMIT = 4000; // 同じ（今日の問題）

const CONFIRM_GUARD_MS = 450; // 二度押しの確かめで、続けざまの2回目を受け付けない間
const CONFIRM_MS = 4000; // 確かめの表示を戻すまで

const $ = (id) => document.getElementById(id);
const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));

const ZOOM_IN_ICON = '<svg class="line-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5M8.5 11h5M11 8.5v5"/></svg>';
const ZOOM_OUT_ICON = '<svg class="line-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5M8.5 11h5"/></svg>';

// 旗 → はてな（入れていれば）→ なし。1マスに複数の盤は、旗の 1 → 2 → 3 → はてな → なし
const nextMark = (mark, question, multi) => {
    const order = [MARK_NONE, ...(multi ? [MARK_FLAG, MARK_FLAG2, MARK_FLAG3] : [MARK_FLAG]), ...(question ? [MARK_QUESTION] : [])];
    return order[(order.indexOf(mark) + 1) % order.length]; // 一覧にない印（はてなを切った後の ？）は、なしへ
};

// 自由に遊んだ対局の「もう一度」は、始めたときの設定で始める（タイトルの選びは変えない）
function startSame(ui) {
    const used = load('start');
    if (!used) return ui.startFree();
    return ui.startFree({ level: used.level, noGuess: used.noGuess, torus: used.torus === true, multi: used.multi === true, hex: used.hex === true, path: used.path === true, liar: used.liar === true });
}

export default class UI {
    constructor() {
        this.els = {
            title: $('screen-title'), game: $('screen-game'), field: $('field'), grid: $('grid'), busy: $('busy'), busyText: $('busy-text'),
            level: $('level'), levelNote: $('level-note'), torus: $('torus'), hex: $('hex'), multi: $('multi'), path: $('path'), liar: $('liar'), variantNote: $('variant-note'), noguess: $('noguess'), start: $('start'), resume: $('resume'), daily: $('daily'), dailyNote: $('daily-note'), record: $('record'),
            modeLabel: $('mode-label'), minesLeft: $('mines-left'), time: $('time'),
            mode: $('mode'), modeText: $('mode-text'), undo: $('undo'), hint: $('hint'), zoom: $('zoom'), zoomText: $('zoom-text'), menu: $('menu'),
            menuDialog: $('menu-dialog'), log: $('log'), newGame: $('new-game'),
            settingsDialog: $('settings-dialog'), setQuestion: $('set-question'), setUndo: $('set-undo'),
            result: $('result'), resultTitle: $('result-title'), resultSub: $('result-sub'), resultList: $('result-list'), resultBest: $('result-best'),
            again: $('again'), resultUndo: $('result-undo'), resultView: $('result-view'),
            help: $('help'), toast: $('toast')
        };
        this.settings = this.loadSettings();
        this.stats = normalizeStats(load('stats'));
        this.game = null;
        this.session = null;
        this.race = null; // オンラインの対戦の進め方（solo-race-kit の SoloRaceSession。beginOnline で渡される）
        this.onlineLeave = null; // オンラインの対戦中の「ホーム」（online.js が決める。確認してから部屋を出る）
        this.cellEls = [];
        this.cellKeys = [];
        this.gridLevel = null;
        this.flipped = false; // 盤の縦横を入れ替えて描いているか
        this.hint = null; // { cell, basis }
        this.press = null;
        this.locked = false; // 盤を探している間は、操作を受けない
        this.pickToken = 0;
        this.timerSince = null;
        this.cell = 0; // 今のマスの大きさ（px）
        this.sizes = [];
        this.armed = null; // 2回押しの確かめを待っているボタン

        $('title-art').innerHTML = boardHtml(['--1##', '--12#', '---1F', '1111#']);
        renderHelpPictures(document);
        this.bind();
        new ResizeObserver(() => {
            if (!this.els.game.hidden) this.layout();
        }).observe(this.els.field);
        setInterval(() => this.updateInfo(), 250);
    }

    loadSettings() {
        const raw = load('settings') ?? {};
        const zoom = Object.fromEntries(LEVEL_IDS.map(level => [level, Number.isInteger(raw.zoom?.[level]) && raw.zoom[level] >= 0 ? raw.zoom[level] : 0]));
        return {
            level: normalizeLevel(raw.level),
            noGuess: raw.noGuess !== false,
            torus: raw.torus === true && raw.hex !== true && raw.path !== true,
            hex: raw.hex === true && raw.path !== true,
            multi: raw.multi === true && raw.path !== true,
            path: raw.path === true,
            liar: raw.liar === true && raw.path !== true && raw.torus !== true && raw.hex !== true && raw.multi !== true,
            question: raw.question === true,
            undo: raw.undo !== false,
            tapFlag: raw.tapFlag === true, // true のとき、タップで旗・ロングタップで開く
            zoom
        };
    }

    saveSettings() {
        save('settings', this.settings);
    }

    // ---- 盤の部品 ----

    // 盤の見出し（難しさと、盤の変え方）
    boardLabel(game) {
        const spec = LEVELS[game.level];
        const variant = variantLabel(game);
        return variant ? `${spec.label}・${variant}` : `${spec.label} ${spec.cols}×${spec.rows}`;
    }

    // 難しさと盤の形に合わせて、マスの要素を作り直す（同じなら使い回す）
    buildGrid(level, hex = false) {
        const { grid } = this.els;
        if (this.gridLevel === level && this.gridHex === hex) return;
        const { cols, rows } = LEVELS[level];
        grid.textContent = '';
        this.flipped = null; // 次の layout で、置き場所を必ず付け直す
        this.cell = 0;
        this.gridHex = hex;
        grid.classList.toggle('hex', hex);
        grid.style.setProperty('--cols', String(cols));
        grid.style.setProperty('--rows', String(rows));
        this.cellEls = Array.from({ length: cols * rows }, (_, i) => {
            const el = document.createElement('div');
            el.className = 'cell closed';
            el.dataset.i = String(i);
            return el;
        });
        grid.append(...this.cellEls);
        this.cellKeys = new Array(cols * rows).fill('');
        this.gridLevel = level;
    }

    // 場の大きさから、マスの大きさを決める（全体表示で、横にも縦にもはみ出さない大きさが基準）
    layout() {
        const { field, grid } = this.els;
        const level = this.game?.level ?? this.gridLevel;
        if (!level || !field.clientWidth || !field.clientHeight) return;
        const { cols, rows } = LEVELS[level];
        const pad = 6;
        const room = { w: field.clientWidth - pad * 2, h: field.clientHeight - pad * 2 };
        const sizeFor = (across, down) => Math.floor(Math.min(room.w / across, room.h / down));
        // 縦長の画面で横長の盤（上級）は、縦横を入れ替えて描く（マスの番号・局面はそのまま。置き場所だけを変える）
        const flip = cols > rows && window.innerHeight > window.innerWidth;
        this.place(flip, cols, rows);
        // 盤の横と縦が、マスの間隔の何個分か。六角は、ずれる向きに半マス多く、重なる向きは詰まる
        let [across, down] = [cols, rows];
        if (this.gridHex) [across, down] = [cols + 0.5, rows * HEX_STEP + HEX_EXTRA];
        if (flip) [across, down] = [down, across];
        let base = sizeFor(across, down);
        if (flip) base = Math.max(base, Math.min(FLIPPED_MIN_CELL, Math.floor(room.w / across)));
        const fit = Math.max(8, Math.min(MAX_CELL, base));
        this.sizes = [...new Set(ZOOM_FACTORS.map(f => Math.min(MAX_CELL, Math.round(fit * f))))];
        const index = Math.min(this.settings.zoom[level], this.sizes.length - 1);
        this.applySize(this.sizes[index]);
        this.updateZoomButton(index);
    }

    // マスの置き場所を決める。flip なら、n行m列のマスを m行n列に置く
    place(flip, cols, rows) {
        if (flip === this.flipped) return;
        this.flipped = flip;
        this.cell = 0; // 大きさを付け直す
        this.els.grid.style.setProperty('--cols', String(flip ? rows : cols));
        this.els.grid.style.setProperty('--rows', String(flip ? cols : rows));
        this.els.grid.classList.toggle('flat', Boolean(this.gridHex && flip));
        this.cellEls.forEach((el, i) => {
            const [r, c] = [Math.floor(i / cols), i % cols];
            if (this.gridHex) {
                // 半マスを1本の線として置く（奇数の行は半マスずれる。入れ替えた盤は、奇数の列が下にずれる）
                const shifted = `${c * 2 + (r % 2) + 1} / span 2`;
                el.style.gridColumn = flip ? String(r + 1) : shifted;
                el.style.gridRow = flip ? shifted : String(r + 1);
            } else {
                el.style.gridColumn = flip ? String(r + 1) : '';
                el.style.gridRow = flip ? String(c + 1) : '';
            }
        });
    }

    applySize(outer) {
        const { field, grid } = this.els;
        if (outer === this.cell) return;
        // 拡大・縮小しても、見ていた場所がそのまま中心に残るようにする
        const before = { x: (field.scrollLeft + field.clientWidth / 2) / Math.max(1, grid.offsetWidth), y: (field.scrollTop + field.clientHeight / 2) / Math.max(1, grid.offsetHeight) };
        const gap = outer >= 26 ? 2 : 1;
        this.cell = outer;
        grid.style.setProperty('--pitch', `${outer}px`);
        grid.style.setProperty('--cell', `${outer - gap}px`);
        grid.style.setProperty('--gap', `${gap}px`);
        grid.style.setProperty('--digit', `${Math.max(7, Math.round((outer - gap) * 0.62))}px`);
        field.scrollLeft = before.x * grid.offsetWidth - field.clientWidth / 2;
        field.scrollTop = before.y * grid.offsetHeight - field.clientHeight / 2;
    }

    updateZoomButton(index = this.currentZoom()) {
        const last = this.sizes.length - 1;
        this.els.zoom.disabled = last < 1;
        this.els.zoomText.textContent = index >= last ? '縮小' : '拡大';
        this.els.zoom.firstElementChild.outerHTML = index >= last && last > 0 ? ZOOM_OUT_ICON : ZOOM_IN_ICON;
    }

    currentZoom() {
        const level = this.game?.level ?? this.gridLevel;
        return level ? Math.min(this.settings.zoom[level], this.sizes.length - 1) : 0;
    }

    cycleZoom() {
        const level = this.game?.level;
        if (!level || this.sizes.length < 2) return;
        const next = (this.currentZoom() + 1) % this.sizes.length;
        this.settings.zoom[level] = next;
        this.saveSettings();
        music.play('select');
        this.applySize(this.sizes[next]);
        this.updateZoomButton(next);
    }

    // 局面に合わせて、マスの見た目を描き直す（opened：このとき開いたマス。ぱっと広がる動きに使う）
    paint(opened = []) {
        const game = this.game;
        if (!game) return;
        const over = game.status === 'lost';
        const won = game.status === 'won';
        const road = game.path ? walked(game) : null;
        const goal = game.cols * game.rows - 1;
        for (let i = 0; i < game.cols * game.rows; i++) {
            const view = cellView({
                open: game.opened[i] === 1, n: game.numbers?.[i] ?? 0, mark: game.marks[i], mine: game.mines?.[i] > 0, count: game.mines?.[i] ?? 0,
                lost: over, won, boom: over && game.lost === i
            });
            const hintFlag = this.hint ? (i === this.hint.cell ? 'T' : this.hint.basis.includes(i) ? 'S' : '') : '';
            const mark = road ? `${road[i] ? ' walked' : ''}${i === 0 ? ' start' : ''}${i === goal ? ' goal' : ''}` : '';
            const key = view.key + hintFlag + mark;
            if (this.cellKeys[i] === key) continue;
            this.cellKeys[i] = key;
            const el = this.cellEls[i];
            el.className = `cell ${view.cls}${hintFlag === 'T' ? ' recommended' : hintFlag === 'S' ? ' recommended source' : ''}${mark}`;
            el.innerHTML = view.html;
        }
        if (opened.length && Motion.enabled()) {
            const step = Math.min(14, 420 / opened.length);
            opened.forEach((i, k) => {
                const el = this.cellEls[i];
                el.style.setProperty('--d', `${Math.round(k * step)}ms`);
                el.classList.add('pop');
            });
            setTimeout(() => opened.forEach(i => this.cellEls[i]?.classList.remove('pop')), 700);
        }
        this.updateInfo();
        this.updateActions();
    }

    // ---- 画面の切り替え ----

    showTitle() {
        this.pickToken++;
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
    }

    freeSave() {
        const raw = load('save');
        if (!raw || !Number.isInteger(raw.seed) || !Array.isArray(raw.commands) || !raw.commands.length) return null;
        return raw;
    }

    refreshTitle() {
        this.disarm();
        const { level, noGuess, torus, hex, multi, path, liar } = this.settings;
        this.els.liar.setAttribute('aria-pressed', String(liar));
        this.els.path.setAttribute('aria-pressed', String(path));
        this.els.hex.setAttribute('aria-pressed', String(hex));
        this.els.torus.setAttribute('aria-pressed', String(torus));
        this.els.multi.setAttribute('aria-pressed', String(multi));
        const notes = [torus && '左右・上下の端どうしがとなりになる', hex && '六角のマス。となりは6マス', multi && '1マスに最大3個。数字は地雷の合計', path && '道のとなりを開けて、左上から右下へ', liar && '数字はどれも本当の数の+1か-1。いつも解ける盤。ほかの変え方とは併せられません'].filter(Boolean);
        this.els.variantNote.textContent = notes.join('。');
        this.els.variantNote.hidden = !notes.length;
        this.els.level.querySelectorAll('button').forEach(button => button.setAttribute('aria-checked', String(button.dataset.level === level)));
        const spec = LEVELS[level];
        this.els.levelNote.textContent = `${spec.cols}×${spec.rows}・地雷 ${totalMines(level, multi, path, liar)}`;
        this.els.noguess.setAttribute('aria-checked', String(noGuess));
        this.els.resume.hidden = !this.freeSave();
        this.els.start.className = this.els.resume.hidden ? 'btn primary' : 'btn secondary'; // 途中の対局があるときは「続きから」が主
        const key = jstDateKey();
        const { status, entry } = dailyStatus(load('daily'), key, level);
        const note = { new: '', playing: '・途中', done: entry?.done ? `・済 ${formatTime(entry.done.ms)}` : '' }[status];
        this.els.dailyNote.textContent = `${dateLabel(key)}${note}`;
        const row = statsRow(this.stats, level, variantKey(this.settings));
        const parts = [[spec.label, variantLabel(this.settings)].filter(Boolean).join('・')];
        if (row.played) parts.push(`${row.won}勝（${row.played}回）`);
        if (row.bestMs) parts.push(`最短 ${formatTime(row.bestMs)}`);
        const streak = dailyStreak(this.stats, key);
        if (streak > 1) parts.push(`今日の問題 ${streak}日連続`);
        this.els.record.textContent = parts.length > 1 ? parts.join('・') : '';
    }

    setBusy(text) {
        this.els.busy.hidden = !text;
        if (text) this.els.busyText.textContent = text;
    }

    // ---- 始める ----

    // 運に頼らず解ける地雷の置き方を探す（1つ調べるたびに、ときどき描画へ戻る）。途中でやめたら null
    // 見つからなければ、最初の候補（solved: false）
    async pickLayout(base, level, start, limit, rules = {}) {
        const token = ++this.pickToken;
        this.locked = true;
        const busyTimer = setTimeout(() => this.setBusy('盤を作っています…'), 150);
        let first = null;
        let picked = null;
        let count = 0;
        for (const candidate of layoutCandidates(base, level, start, rules)) {
            first ??= candidate;
            if (candidate.solved) {
                picked = candidate;
                break;
            }
            if (candidate.index + 1 >= limit) {
                picked = { ...first, solved: false };
                break;
            }
            if (++count % 6 === 0) {
                await wait(0);
                if (token !== this.pickToken) break;
            }
        }
        clearTimeout(busyTimer);
        if (token !== this.pickToken) return null;
        this.setBusy(null);
        this.locked = false;
        return picked;
    }

    // 消すと失われる、途中の対局があるか（旗を置いただけの対局は数えない）
    hasUnfinished() {
        return Boolean(this.freeSave()?.commands.some(command => command.type !== 'mark'));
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

    // ---- オンライン ----

    // 配られたシードの盤を出す（記録・最短・成績・続きからの保存には数えない。記録は race が送る）。game は race が持つゲームそのもの
    beginOnline(game, race) {
        this.pickToken++;
        this.setBusy(null);
        this.locked = false;
        this.stopTimer();
        this.cancelResult?.();
        this.closeDialogs();
        this.race = race;
        this.game = game;
        this.session = { mode: 'online', online: true, level: game.level, seed: game.seed, noGuess: false, elapsed: 0, hints: 0, undos: 0, booms: 0, done: game.status === 'won' || game.status === 'lost' };
        this.hint = null;
        this.showGame();
        this.buildGrid(game.level, game.hex);
        this.cellKeys.fill('');
        this.els.modeLabel.textContent = `オンライン・${this.boardLabel(game)}`;
        this.els.grid.classList.toggle('torus', game.torus);
        this.els.time.hidden = true; // 時間は、オンラインの帯に出る
        this.els.time.previousElementSibling.hidden = true;
        this.els.field.scrollTo(0, 0);
        this.cell = 0;
        this.layout();
        this.paint();
    }

    // オンラインの部屋を出た
    endOnline() {
        this.race = null;
        this.els.time.hidden = false;
        this.els.time.previousElementSibling.hidden = false;
        this.hideBoard();
        this.showTitle();
    }

    get isOnline() {
        return this.session?.online === true;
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

    // 上がらずにやめた（地雷を開けるところまで進めていれば、負けとして数える）
    abandonFreeSave() {
        const raw = this.freeSave();
        if (!raw) return;
        const moved = this.hasUnfinished();
        saveResume('save', null);
        if (!moved) return;
        this.freshStats();
        recordGame(this.stats, raw.level, { won: false, variant: variantKey(raw) });
        this.keepStats();
        recordResult({ game: GAME, id: `${GAME}-${raw.seed}-${normalizeLevel(raw.level)}-a`, outcome: 'loss' });
    }

    hideBoard() {
        this.game = null;
        this.session = null;
        this.hint = null;
        this.updateInfo();
        this.updateActions();
    }

    startFree({ level = this.settings.level, seed = createSeed(), noGuess = this.settings.noGuess, torus = this.settings.torus, multi = this.settings.multi, hex = this.settings.hex, path = this.settings.path, liar = this.settings.liar } = {}) {
        save('start', { level, noGuess, torus, multi, hex, path, liar });
        this.closeDialogs();
        this.cancelResult?.();
        this.stopTimer();
        this.abandonFreeSave();
        this.showGame();
        this.begin({ mode: 'free', level: normalizeLevel(level), seed, noGuess, torus, multi, hex, path, liar, fixedStart: null, layout: null, elapsed: 0, hints: 0, undos: 0, booms: 0 }, []);
    }

    resumeFree() {
        const raw = this.freeSave();
        if (!raw) return this.refreshTitle();
        this.showGame();
        this.begin({
            mode: 'free', level: normalizeLevel(raw.level), seed: raw.seed, noGuess: raw.noGuess !== false, torus: raw.torus === true, multi: raw.multi === true, hex: raw.hex === true, path: raw.path === true, liar: raw.liar === true, fixedStart: null, layout: null,
            elapsed: Number(raw.elapsed) || 0, hints: Number(raw.hints) || 0, undos: Number(raw.undos) || 0, booms: Number(raw.booms) || 0
        }, raw.commands);
    }

    async startDaily() {
        const { level } = this.settings;
        const key = jstDateKey();
        const { status, entry } = dailyStatus(load('daily'), key, level);
        if (status === 'done') {
            return this.showResult({ kind: 'won', daily: key, level, ms: entry.done.ms, hints: entry.done.hints ?? 0, undos: entry.done.undos ?? 0, best: {} });
        }
        this.persist();
        this.stopTimer();
        this.cancelResult?.();
        this.hideBoard();
        this.showGame();
        const base = { mode: 'daily', dailyKey: key, level, noGuess: true }; // 今日の問題は、いつもふつうの盤
        if (status === 'playing') {
            return this.begin({
                ...base, seed: entry.seed, fixedStart: entry.start, layout: entry.layout,
                elapsed: Number(entry.elapsed) || 0, hints: Number(entry.hints) || 0, undos: Number(entry.undos) || 0, booms: Number(entry.booms) || 0
            }, entry.commands);
        }
        const seed = dailyBaseSeed(key, level);
        const start = dailyStart(key, level);
        this.buildGrid(level);
        this.layout();
        const picked = await this.pickLayout(seed, level, start, DAILY_LIMIT);
        if (!picked) return;
        this.begin({ ...base, seed, fixedStart: start, layout: picked.layout, elapsed: 0, hints: 0, undos: 0, booms: 0 }, []);
    }

    // 今日の問題を、同じ盤の最初からやり直す（地雷を踏んだあと）
    restartDaily() {
        const s = this.session;
        if (!s || s.mode !== 'daily') return;
        this.cancelResult?.();
        this.closeDialogs();
        this.begin({ ...s, elapsed: 0, hints: 0, undos: 0 }, []);
    }

    begin(session, commands) {
        const board = { seed: session.seed, level: session.level, start: session.fixedStart, layout: session.layout, torus: session.torus, multi: session.multi, hex: session.hex, path: session.path, liar: session.liar };
        let game;
        try {
            game = replay({ ...board, commands });
        } catch {
            // 保存が壊れていたら、同じ盤の最初から
            game = createGame(board);
        }
        this.session = { ...session, done: game.status === 'won' || game.status === 'lost' };
        this.game = game;
        this.hint = null;
        this.buildGrid(game.level, game.hex);
        this.cellKeys.fill('');
        this.els.modeLabel.textContent = session.mode === 'daily'
            ? `今日の問題 ${dateLabel(session.dailyKey)}・${LEVELS[game.level].label}`
            : this.boardLabel(game);
        this.els.grid.classList.toggle('torus', game.torus);
        this.els.field.scrollTo(0, 0);
        this.cell = 0;
        this.layout();
        this.paint();
        this.persist();
        if (game.status === 'playing' && game.commands.length) this.startTimer();
        if (this.session.done) this.cancelResult = Motion.afterIdle(() => this.showResult(this.resultInfo()), 400);
    }

    // ---- 時間と保存 ----

    elapsedNow() {
        if (!this.session) return 0;
        return this.session.elapsed + (this.timerSince === null ? 0 : performance.now() - this.timerSince);
    }

    // 遊び方・メニュー・設定・要望の窓を開いている間は、時間を進めない（オンラインは除く）
    dialogPaused() {
        const { help, menuDialog, settingsDialog } = this.els;
        return !this.isOnline && Boolean(help.open || menuDialog.open || settingsDialog.open || document.querySelector('dialog.pwa-feedback[open]'));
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
        if (!this.els.game.hidden && this.game?.status === 'playing' && this.game.commands.length) this.startTimer();
    }

    // ダイアログを開く。オンラインは全員の時間が進むので、止めない
    pauseFor(dialog) {
        if (!this.isOnline) this.stopTimer();
        dialog.showModal();
    }

    persist() {
        const s = this.session;
        if (!s || !this.game || s.online) return;
        if (s.done) {
            // 負けた今日の問題は、盤の状態を残す（開き直すと、負けた盤から「やり直す」を選べる）
            if (s.mode === 'daily' && this.game.status === 'lost') this.saveDaily(s);
            return;
        }
        if (this.timerSince !== null) {
            s.elapsed = this.elapsedNow();
            this.timerSince = performance.now();
        }
        if (s.mode === 'daily') this.saveDaily(s);
        else if (this.game.commands.length) saveResume('save', { seed: s.seed, level: s.level, noGuess: s.noGuess, torus: s.torus, multi: s.multi, hex: s.hex, path: s.path, liar: s.liar, commands: this.game.commands, elapsed: Math.round(s.elapsed), hints: s.hints, undos: s.undos, booms: s.booms });
        else saveResume('save', null);
    }

    saveDaily(s) {
        const entry = { seed: s.seed, start: s.fixedStart, layout: s.layout, commands: this.game.commands, elapsed: Math.round(s.elapsed), hints: s.hints, undos: s.undos, booms: s.booms };
        save('daily', withDailyEntry(load('daily'), s.dailyKey, s.level, entry));
    }

    updateInfo() {
        const game = this.game;
        this.els.minesLeft.textContent = String(!game || game.status === 'won' ? 0 : minesLeft(game)); // 解いたら、旗がなくても 0
        this.els.time.textContent = formatTime(this.elapsedNow());
    }

    updateActions() {
        const game = this.game;
        const ended = !game || game.status === 'won' || game.status === 'lost';
        this.els.undo.hidden = !this.settings.undo || this.isOnline;
        this.els.hint.hidden = this.isOnline;
        this.els.undo.disabled = !game || game.status === 'won' || !game.commands.length || this.locked;
        this.els.hint.disabled = ended || this.locked;
        this.els.mode.setAttribute('aria-pressed', String(this.settings.tapFlag));
        this.els.mode.classList.toggle('flag-mode', this.settings.tapFlag);
        this.els.modeText.textContent = this.settings.tapFlag ? 'タップ：旗' : 'タップ：開く';
        this.els.mode.setAttribute('aria-label', this.settings.tapFlag ? 'タップで旗（ロングタップで開く）' : 'タップで開く（ロングタップで旗）');
    }

    // ---- 操作 ----

    play(command, { quiet = false } = {}) {
        const game = this.game;
        if (!game || this.session.done) return false;
        if (this.isOnline && !this.race?.canPlay()) return false;
        const result = applyCommand(game, command);
        if (!result.ok) return false;
        this.hint = null;
        if (game.status === 'playing') this.startTimer();
        const opened = result.events.find(event => event.type === 'open')?.cells ?? [];
        const boom = result.events.some(event => event.type === 'boom');
        const won = result.events.some(event => event.type === 'win');
        if (!quiet && !boom && !won) {
            const mark = result.events.find(event => event.type === 'mark');
            if (mark) music.play(mark.mark === MARK_NONE ? 'cancel' : 'select');
            else music.play(opened.length > 12 ? 'gain' : 'place');
        }
        this.paint(opened);
        if (this.isOnline) {
            // オンライン：結果は対戦の終わりに順位の窓で出す。終わったら、記録を送って確定する
            if (boom || won) {
                this.session.done = true;
                music.play(won ? 'win' : 'lose');
            }
            this.race?.changed();
            return true;
        }
        if (boom) this.finish('lost');
        else if (won) this.finish('won');
        else this.persist();
        return true;
    }

    // マスを開く。最初の1手で運に頼らず解ける盤にするときは、盤を探してから開く
    async openCell(i) {
        const game = this.game;
        if (!game || this.locked) return;
        const command = { type: 'open', i };
        if (game.status === 'ready' && (this.session.noGuess || game.liar)) {
            const picked = await this.pickLayout(game.seed, game.level, i, FREE_LIMIT, { torus: game.torus, multi: game.multi, hex: game.hex, liar: game.liar });
            if (!picked || this.game !== game) return;
            command.layout = picked.layout;
            if (!picked.solved) this.toast('この盤には、運に頼る場面があるかもしれません', 3600);
        }
        if (!this.play(command) && game.path && !game.opened[i]) {
            this.shake(i);
            this.toast('道（色の付いたマス）のとなりから開けます');
        }
    }

    shake(i) {
        music.play('error');
        const el = this.cellEls[i];
        if (!el || !Motion.enabled()) return;
        el.classList.add('shake');
        setTimeout(() => el.classList.remove('shake'), 300);
    }

    // マスへの操作（intent：'open' か 'flag'）
    cellAction(i, intent) {
        const game = this.game;
        if (!game || this.locked || this.session.done) return;
        if (this.isOnline && !this.race?.canPlay()) return;
        if (game.opened[i]) {
            // 開いた数字のマス：まわりを一度に開ける
            if (game.numbers[i] > 0 && !this.play({ type: 'chord', i })) {
                if (game.liar) this.toast('うそつきの盤では、まわりを一度に開けられません');
                this.shake(i);
            }
            return;
        }
        if (intent === 'flag') {
            this.play({ type: 'mark', i, mark: nextMark(game.marks[i], this.settings.question, game.multi) });
            return;
        }
        if (isFlag(game.marks[i])) return this.shake(i); // 旗のマスは開かない
        this.openCell(i);
    }

    onPointerDown(event) {
        if (this.press && performance.now() - this.press.at > 1500) this.cancelPress(); // 離したことを受け取れなかった押しは捨てる
        if (this.press || this.locked || !this.game || this.session.done) return;
        const el = event.target.closest('.cell');
        if (!el) return;
        const i = Number(el.dataset.i);
        if (event.pointerType === 'mouse' && event.button === 2) {
            event.preventDefault();
            this.cellAction(i, 'flag');
            return;
        }
        if (event.pointerType === 'mouse' && event.button > 0) return;
        this.press = { i, id: event.pointerId, x: event.clientX, y: event.clientY, at: performance.now(), long: false, timer: setTimeout(() => this.onLongPress(), LONG_PRESS_MS) };
        el.classList.add('pressing');
    }

    onPointerMove(event) {
        const press = this.press;
        if (!press || press.id !== event.pointerId || press.long) return;
        if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > MOVE_SLOP) this.cancelPress();
    }

    onPointerUp(event) {
        const press = this.press;
        if (!press || press.id !== event.pointerId) return;
        const { i, long } = press;
        this.cancelPress();
        if (!long) this.cellAction(i, this.settings.tapFlag ? 'flag' : 'open');
    }

    onLongPress() {
        const press = this.press;
        if (!press) return;
        press.long = true;
        vibrate(12);
        this.cellEls[press.i]?.classList.remove('pressing');
        this.cellAction(press.i, this.settings.tapFlag ? 'open' : 'flag');
    }

    // 押している途中の状態をやめる（なぞり始めた・指を離した）。ロングタップの済んだ押しは、離すまで残す
    cancelPress() {
        const press = this.press;
        if (!press) return;
        clearTimeout(press.timer);
        this.cellEls[press.i]?.classList.remove('pressing');
        this.press = null;
    }

    undoMove() {
        const game = this.game;
        if (!game || game.status === 'won' || this.locked || !this.settings.undo || this.isOnline) return;
        const before = undo(game);
        if (!before) return;
        this.cancelResult?.();
        this.closeDialogs();
        this.game = before;
        this.session.undos++;
        this.session.done = false;
        this.hint = null;
        music.play('cancel');
        this.paint();
        this.persist();
        if (before.status === 'playing') this.startTimer();
    }

    // ---- ヒント ----

    clearHint() {
        if (!this.hint) return;
        this.hint = null;
        this.paint();
    }

    showHint() {
        const game = this.game;
        if (!game || this.locked || this.session.done || this.isOnline) return;
        const hint = suggest(game);
        const found = ['safe', 'mine', 'wrongFlag'].includes(hint.kind);
        if (found) {
            this.session.hints++;
            this.hint = { cell: hint.cell, basis: hint.basis };
            this.paint();
            this.persist();
            this.cellEls[hint.cell].scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }
        music.play('select');
        // 根拠が2つ以上の文は長いので、長めに出す
        // 光るマスが画面の下のほうにあるときは、知らせを上に出す
        const low = found && this.cellEls[hint.cell].getBoundingClientRect().bottom > window.innerHeight * 0.6;
        this.toast(hintText(game, hint, { flip: this.flipped }), hint.basis?.length === 1 ? 4200 : 7000, low);
    }

    // ---- 終わり ----

    // 勝ち・負けを記録して、結果を出す
    finish(kind) {
        const s = this.session;
        this.stopTimer();
        s.done = true;
        const ms = Math.round(s.elapsed);
        const won = kind === 'won';
        const assisted = s.hints > 0 || s.undos > 0;
        let best = {};
        if (!won) s.booms++;
        this.freshStats();
        if (s.mode === 'daily') {
            if (won) {
                recordDaily(this.stats, s.dailyKey, s.level, { ms });
                save('daily', withDailyEntry(load('daily'), s.dailyKey, s.level, { seed: s.seed, start: s.fixedStart, layout: s.layout, done: { ms, hints: s.hints, undos: s.undos } }));
                recordResult({ game: GAME, id: dailyResultId(s.dailyKey, s.level), outcome: 'win' });
            } else {
                this.persist();
                recordResult({ game: GAME, id: `${dailyResultId(s.dailyKey, s.level)}-b${s.booms}`, outcome: 'loss' });
            }
        } else {
            best = recordGame(this.stats, s.level, { won, ms, assisted, variant: variantKey(s) });
            saveResume('save', null);
            recordResult({ game: GAME, id: `${GAME}-${s.seed}-${s.level}${variantKey(s) && `-${variantKey(s)}`}-${won ? 'w' : `l${s.booms}`}`, outcome: won ? 'win' : 'loss' });
        }
        this.keepStats();
        music.play(won ? 'win' : 'lose');
        this.updateActions();
        this.cancelResult = Motion.afterIdle(() => this.showResult({ ...this.resultInfo(), best }), won ? 500 : 800);
    }

    resultInfo() {
        const s = this.session;
        const game = this.game;
        return {
            kind: game.status === 'won' ? 'won' : 'lost', daily: s.mode === 'daily' ? s.dailyKey : null, level: s.level,
            ms: Math.round(s.elapsed), hints: s.hints, undos: s.undos, opened: game.openedCount, total: game.safeTotal, variant: variantLabel(game), best: {}
        };
    }

    showResult({ kind, daily, level, ms, hints, undos, opened, total, best, variant = '' }) {
        const { resultTitle, resultSub, resultList, resultBest, again, resultUndo, resultView, result } = this.els;
        const won = kind === 'won';
        resultTitle.textContent = won ? 'クリア！' : '地雷を踏みました';
        const streak = daily ? dailyStreak(this.stats, daily) : 0;
        resultSub.textContent = `${daily ? `今日の問題 ${dateLabel(daily)}・` : ''}${LEVELS[level].label}${variant && `・${variant}`}${won && streak > 1 ? `・${streak}日連続` : ''}`;
        const rows = [['タイム', formatTime(ms)], ['ヒント', hints ? `${hints}回` : 'なし'], ['元に戻す', undos ? `${undos}回` : 'なし']];
        if (!won && opened !== undefined) rows.splice(1, 0, ['開けたマス', `${opened} / ${total}`]);
        resultList.innerHTML = rows.map(([name, value]) => `<dt>${name}</dt><dd>${value}</dd>`).join('');
        resultBest.hidden = !best?.bestMs;
        resultBest.textContent = best?.bestMs ? '最短のタイムを更新しました' : '';
        this.resultDaily = Boolean(daily);
        this.resultRetry = Boolean(daily) && !won;
        again.textContent = !daily ? 'もう一度' : !won ? 'やり直す' : this.hasUnfinished() ? '続きから' : '新しいゲーム';
        resultUndo.hidden = won || !this.settings.undo || !this.game || this.game.status !== 'lost';
        resultView.hidden = won || !this.game || this.game.status !== 'lost';
        if (!result.open) result.showModal();
    }

    // 結果の窓の主ボタン。今日の問題のあとで途中の対局があれば、捨てずに続きへ戻る
    playAgain() {
        if (!this.resultDaily) return startSame(this);
        if (!this.hasUnfinished()) return this.startFree();
        this.closeDialogs();
        this.cancelResult?.();
        this.stopTimer();
        this.hideBoard();
        this.resumeFree();
    }

    // ---- メニュー・知らせ ----

    openMenu() {
        this.disarm();
        const s = this.session;
        const lines = [];
        if (this.game && s) {
            const sim = createGame({ seed: s.seed, level: s.level, start: this.game.fixedStart, layout: this.game.layout, torus: this.game.torus, multi: this.game.multi, hex: this.game.hex, path: this.game.path, liar: this.game.liar });
            this.game.commands.forEach((command, n) => {
                lines.push(`${n + 1}. ${commandText(sim, command, { flip: this.flipped })}`);
                applyCommand(sim, command);
            });
        }
        this.els.log.innerHTML = lines.map(line => `<li>${line}</li>`).join('');
        this.els.newGame.hidden = this.isOnline;
        this.pauseFor(this.els.menuDialog);
        this.els.log.scrollTop = this.els.log.scrollHeight;
    }

    openSettings() {
        const { setQuestion, setUndo, settingsDialog } = this.els;
        setQuestion.setAttribute('aria-checked', String(this.settings.question));
        setUndo.setAttribute('aria-checked', String(this.settings.undo));
        this.pauseFor(settingsDialog);
    }

    closeDialogs() {
        document.querySelectorAll('dialog[open]').forEach(dialog => dialog.close());
    }

    toast(text, ms = 2800, top = false) {
        const { toast } = this.els;
        toast.textContent = text;
        toast.classList.toggle('top', top);
        toast.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => toast.classList.remove('show'), ms);
    }

    bind() {
        const { els } = this;
        els.level.addEventListener('click', event => {
            const button = event.target.closest('button[data-level]');
            if (!button) return;
            this.settings.level = normalizeLevel(button.dataset.level);
            this.saveSettings();
            music.play('select');
            this.refreshTitle();
        });
        for (const key of ['torus', 'hex', 'multi', 'path', 'liar']) {
            els[key].addEventListener('click', () => {
                this.settings[key] = !this.settings[key];
                // 六角の盤と、端がつながる盤は、片方だけ
                if (this.settings[key] && (key === 'torus' || key === 'hex')) this.settings[key === 'hex' ? 'torus' : 'hex'] = false;
                // 道をたどる盤は、ほかの変え方と一緒にしない
                // うそつきも、ほかと一緒にしない（後から押したほうを残す）
                if (this.settings[key]) {
                    const others = key === 'path' || key === 'liar' ? ['torus', 'hex', 'multi', 'path', 'liar'].filter(k => k !== key) : ['path', 'liar'];
                    for (const other of others) this.settings[other] = false;
                }
                this.saveSettings();
                music.play('select');
                this.refreshTitle();
            });
        }
        els.noguess.addEventListener('click', () => {
            this.settings.noGuess = !this.settings.noGuess;
            this.saveSettings();
            music.play('select');
            this.refreshTitle();
        });
        els.start.addEventListener('click', event => this.confirmTwice(els.start, event, this.hasUnfinished(), 'やめて新しく？', () => this.startFree()));
        els.resume.addEventListener('click', () => this.resumeFree());
        els.daily.addEventListener('click', () => this.startDaily());
        $('home').addEventListener('click', () => (this.isOnline && this.onlineLeave ? this.onlineLeave() : this.showTitle()));
        $('open-help-title').addEventListener('click', () => els.help.showModal());
        $('open-help-game').addEventListener('click', () => this.pauseFor(els.help));
        for (const dialog of [els.help, els.menuDialog, els.settingsDialog]) dialog.addEventListener('close', () => this.resumeTimer());
        $('open-settings-title').addEventListener('click', () => this.openSettings());
        $('open-settings-game').addEventListener('click', () => {
            els.menuDialog.close();
            this.openSettings();
        });
        const toggleSetting = (button, key) => button.addEventListener('click', () => {
            this.settings[key] = !this.settings[key];
            this.saveSettings();
            music.play('select');
            button.setAttribute('aria-checked', String(this.settings[key]));
            this.updateActions();
        });
        toggleSetting(els.setQuestion, 'question');
        toggleSetting(els.setUndo, 'undo');
        document.querySelectorAll('dialog .close').forEach(button => button.addEventListener('click', () => button.closest('dialog').close()));
        // 外側（背景）を押したら閉じる
        document.querySelectorAll('dialog').forEach(dialog => dialog.addEventListener('click', event => {
            if (event.target === dialog && dialog !== els.result) dialog.close();
        }));

        const { grid } = els;
        grid.addEventListener('pointerdown', event => this.onPointerDown(event));
        grid.addEventListener('pointermove', event => this.onPointerMove(event));
        grid.addEventListener('pointerup', event => this.onPointerUp(event));
        grid.addEventListener('pointercancel', () => this.cancelPress());
        grid.addEventListener('contextmenu', event => event.preventDefault());

        els.mode.addEventListener('click', () => {
            this.settings.tapFlag = !this.settings.tapFlag;
            this.saveSettings();
            music.play('select');
            this.updateActions();
        });
        els.undo.addEventListener('click', () => this.undoMove());
        els.hint.addEventListener('click', () => this.showHint());
        els.zoom.addEventListener('click', () => this.cycleZoom());
        els.menu.addEventListener('click', () => this.openMenu());
        els.newGame.addEventListener('click', event => this.confirmTwice(els.newGame, event, this.hasUnfinished(), 'やめて新しく？', () => {
            if (this.session?.mode === 'daily') this.persist();
            this.startFree();
        }));
        els.again.addEventListener('click', () => {
            if (this.resultRetry) this.restartDaily();
            else this.playAgain();
        });
        els.resultUndo.addEventListener('click', () => this.undoMove());
        els.resultView.addEventListener('click', () => els.result.close());
        // 要望の窓は pwa.js が押されたときに作るので、作られたあとで調べる
        document.querySelectorAll('a.feedback-link').forEach(link => link.addEventListener('click', () => setTimeout(() => this.pauseForFeedback(), 0)));
        // 窓を閉じたら、2回押しの確かめを解く
        document.querySelectorAll('dialog').forEach(dialog => dialog.addEventListener('close', () => this.disarm()));
        $('result-home').addEventListener('click', () => this.showTitle());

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
