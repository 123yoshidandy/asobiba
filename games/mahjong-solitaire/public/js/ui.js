/**
 * 麻雀ソリティアの画面
 *
 * 牌は盤のマスの数だけ要素を作り置きし、局面から決まる位置へ transform で置く
 * 操作はすべて play() から game.js の applyCommand に通す。途中経過は、操作のたびに端末へ保存する
 * オンライン（同じ盤で競う）：配られたシードの盤を beginOnline で出す。記録・保存・ヒント・元に戻す・やり直しは使わない。操作のたびに race.changed()
 */

import {
    LAYOUTS, createGame, applyCommand, replay, undo, legalPairs, geometry, isFree,
    normalizeLayout, normalizeShuffles, normalizeSeed, shufflesLeft, KIND_NAMES
} from './game.js';
import { createDuel, applyTake, replayDuel, chooseTake, turnOf, DUEL_LEVELS } from './duel.js';
import { suggest, commandText } from './hint.js';
import { jstDateKey, dateLabel, dailySeed, dailyResultId, dailyStatus, DAILY_LAYOUT, DAILY_SHUFFLES } from './daily.js';
import { normalizeStats, recordGame, recordDaily, dailyStreak, formatTime } from './stats.js';
import { load, save, saveResume } from './storage.js';
import { symbolsSvg, createTileElement, setTileKind, tileHtml } from './art.js';
import { renderHelpPictures } from './help-pictures.js';
import { music } from './music.js';
import * as Motion from './motion/motion.js';
import { recordResult } from './netplay/user-stats.js';
import { createSeed } from './random.js';

const GAME = 'mahjong-solitaire';
const HINT_LIMIT_MS = 1500; // ヒントを探す時間の上限
const ZOOMS = [1, 1.6, 2.2]; // 拡大の段階（1 は盤が横に収まる大きさ）
const MAX_TILE_W = 52; // 等倍のときの、牌の幅の上限（px）
const DEPTH_SHIFT = 0.3; // 1層上がるごとの、上と左へのずれ（半マスの幅に対する割合）
const TILE_ASPECT = 1.2; // 牌の高さ ÷ 幅
const AUTO_SHUFFLE_MS = 700; // 消せるペアがなくなってから、自動で並べ替えるまでの間

const CPU_DELAY_MS = 800; // 対戦の CPU が取るまでの間
const FOE_LABELS = { human: '2人で', easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };
const normalizeFoe = (foe) => (foe === 'human' || DUEL_LEVELS.includes(foe) ? foe : 'normal');

const CONFIRM_GUARD_MS = 450; // 二度押しの確かめで、続けざまの2回目を受け付けない間
const CONFIRM_MS = 4000; // 確かめの表示を戻すまで

const $ = (id) => document.getElementById(id);
const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));
const randomSeed = () => createSeed();

// 自由に遊んだ対局の「もう一度」は、始めたときの設定で始める（タイトルの選びは変えない）
function startSame(ui) {
    const used = load('start');
    if (!used) return ui.startFree();
    return ui.startFree({ layout: used.layout, shuffles: used.shuffles });
}

export default class UI {
    constructor() {
        this.els = {
            title: $('screen-title'), game: $('screen-game'), board: $('board'), stage: $('stage'), zoom: $('zoom'), zoomLabel: $('zoom-label'),
            layoutSeg: $('layout-seg'), layoutNote: $('layout-note'), shuffleSeg: $('shuffle-seg'), start: $('start'), resume: $('resume'),
            daily: $('daily'), dailyNote: $('daily-note'), record: $('record'),
            modeLabel: $('mode-label'), pairs: $('pairs'), time: $('time'),
            undo: $('undo'), hint: $('hint'), shuffle: $('shuffle'), shuffleLabel: $('shuffle-label-game'), menu: $('menu'),
            menuDialog: $('menu-dialog'), log: $('log'), restart: $('restart'), newGame: $('new-game'),
            result: $('result'), resultTitle: $('result-title'), resultSub: $('result-sub'), resultList: $('result-list'), resultBest: $('result-best'), again: $('again'),
            help: $('help'), toast: $('toast')
        };
        const saved = load('settings');
        this.settings = { layout: normalizeLayout(saved?.layout), shuffles: normalizeShuffles(saved?.shuffles), play: saved?.play === 'duel' ? 'duel' : 'solo', foe: normalizeFoe(saved?.foe) };
        this.cpuTimer = null;
        this.stats = normalizeStats(load('stats'));
        this.game = null;
        this.session = null; // { mode: 'free' | 'daily' | 'online', seed, layout, maxShuffles, elapsed, hints, done, ... }
        this.race = null; // オンラインの対戦の進め方（solo-race-kit の SoloRaceSession。online.js が渡す）
        this.onlineLeave = null; // オンラインの対戦中の「ホーム」（online.js が決める。確認してから部屋を出る）
        this.metrics = null;
        this.tileEls = [];
        this.dims = null;
        this.zoom = 0; // ZOOMS の番号
        this.modeText = '';
        this.selected = null;
        this.locked = false; // ヒントを探す間は、操作を受けない
        this.timerSince = null;
        this.hinted = [];
        this.autoToken = 0;
        this.armed = null; // 2回押しの確かめを待っているボタン

        $('symbols').innerHTML = symbolsSvg();
        $('title-art').innerHTML = [0, 13, 12, 19].map(kind => tileHtml(kind)).join('');
        renderHelpPictures(document);
        this.bind();
        new ResizeObserver(() => {
            if (this.els.game.hidden || !this.game) return;
            this.measure(true);
            this.render(true);
        }).observe(this.els.board);
        setInterval(() => this.updateInfo(), 500);
    }

    // ---- 盤の部品 ----

    // 盤の形に合わせて、牌の要素を作り直す（上の層の牌が手前に重なるよう、層・行・列の順に並べる）
    prepareBoard(layout) {
        if (this.dims === layout) return;
        this.tileEls.forEach(el => el.remove());
        const { positions } = LAYOUTS[layout];
        this.tileEls = [];
        positions.map((p, i) => i).sort((a, b) => positions[a].z - positions[b].z || positions[a].y - positions[b].y || positions[a].x - positions[b].x).forEach(i => {
            const el = createTileElement(i);
            this.els.stage.append(el);
            this.tileEls[i] = el;
        });
        this.dims = layout;
    }

    // 場の大きさと拡大から、牌の大きさと置き場所を決める。等倍では、盤が場の幅と高さに収まる大きさ
    measure(keepCenter = false) {
        if (!this.dims) return;
        const { board, stage } = this.els;
        const W = board.clientWidth;
        const H = board.clientHeight;
        if (!W || !H) return;
        const { size, pos } = geometry(this.dims);
        const depth = size.depth - 1;
        const before = this.metrics;
        const fit = Math.min((W - 8) / (size.w + DEPTH_SHIFT * depth), (H - 8) / (size.h * TILE_ASPECT + DEPTH_SHIFT * depth));
        const u = Math.min(fit, MAX_TILE_W / 2) * ZOOMS[this.zoom];
        const shift = DEPTH_SHIFT * u;
        const contentW = Math.ceil(size.w * u + depth * shift);
        const contentH = Math.ceil(size.h * TILE_ASPECT * u + depth * shift);
        const left = Math.max(0, Math.floor((W - contentW) / 2));
        const top = Math.max(0, Math.floor((H - contentH) / 2));
        this.metrics = { W, H, u, left, top, contentW, contentH };
        stage.style.width = `${contentW}px`;
        stage.style.height = `${contentH}px`;
        stage.style.margin = `${top}px 0 0 ${left}px`;
        stage.style.setProperty('--cw', `${2 * u}px`);
        stage.style.setProperty('--ch', `${2 * u * TILE_ASPECT}px`);
        pos.forEach((p, i) => {
            const lift = (depth - p.z) * shift;
            this.tileEls[i].style.transform = `translate(${(p.x * u + lift).toFixed(1)}px, ${(p.y * TILE_ASPECT * u + lift).toFixed(1)}px)`;
        });
        if (keepCenter && before) {
            const fx = (board.scrollLeft + W / 2 - before.left) / before.contentW;
            const fy = (board.scrollTop + H / 2 - before.top) / before.contentH;
            board.scrollLeft = fx * contentW + left - W / 2;
            board.scrollTop = fy * contentH + top - H / 2;
        } else if (!before || before.contentW !== contentW) {
            board.scrollLeft = 0;
            board.scrollTop = 0;
        }
        this.els.zoomLabel.textContent = `×${ZOOMS[this.zoom]}`;
    }

    cycleZoom() {
        this.zoom = (this.zoom + 1) % ZOOMS.length;
        this.measure(true);
    }

    // 局面に合わせて、牌の絵柄と、消えているか・取れるかを決める
    render(instant = false) {
        const game = this.game;
        if (!game || !this.metrics) return;
        const geom = geometry(game.layout);
        const animate = !instant && Motion.enabled();
        game.tiles.forEach((kind, cell) => {
            const el = this.tileEls[cell];
            if (kind >= 0) {
                const changed = el.dataset.kind !== String(kind);
                setTileKind(el, kind);
                el.classList.remove('gone');
                el.classList.toggle('blocked', !isFree(geom, game.tiles, cell));
                el.disabled = false;
                if (changed && animate && el.dataset.shown) this.pop(el);
                el.dataset.shown = '1';
            } else {
                el.classList.toggle('instant', !animate);
                el.classList.add('gone');
                el.classList.remove('selected', 'blocked');
                el.disabled = true;
            }
        });
        this.els.board.classList.toggle('settled', !animate);
        this.updateInfo();
        this.updateActions();
    }

    // 並べ替えで絵柄が変わった牌を、はずませる
    pop(el) {
        el.classList.remove('pop');
        void el.offsetWidth;
        el.classList.add('pop');
        setTimeout(() => el.classList.remove('pop'), 360);
    }

    // ---- 画面の切り替え ----

    showTitle() {
        this.autoToken++;
        clearTimeout(this.cpuTimer);
        this.setLocked(false);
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
        if (!raw || normalizeSeed(raw.seed) === null || !LAYOUTS[raw.layout] || !Array.isArray(raw.commands)) return null;
        return raw;
    }

    refreshTitle() {
        this.disarm();
        const { layout, shuffles } = this.settings;
        this.els.layoutSeg.querySelectorAll('button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === layout)));
        this.els.shuffleSeg.querySelectorAll('button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === String(shuffles))));
        const { positions, kinds } = LAYOUTS[layout];
        this.els.layoutNote.textContent = `${positions.length}枚・絵柄 ${kinds}種類`;
        this.els.resume.hidden = !this.freeSave();
        this.els.start.className = this.els.resume.hidden ? 'btn primary' : 'btn secondary'; // 途中の対局があるときは「続きから」が主
        const key = jstDateKey();
        const { status, entry } = dailyStatus(load('daily'), key);
        const note = { new: '', playing: '・途中', done: entry?.done ? `・済 ${formatTime(entry.done.ms)}` : '' }[status];
        this.els.dailyNote.textContent = `${dateLabel(key)}${note}`;
        const row = this.stats.free[layout];
        const parts = [];
        if (row.played) parts.push(`${LAYOUTS[layout].label}：${row.won}勝（${row.played}回）`);
        if (row.bestMs !== null) parts.push(`ヒントなしの最短 ${formatTime(row.bestMs)}`);
        if (row.bestHints !== null) parts.push(`ヒント最少 ${row.bestHints}回`);
        const streak = dailyStreak(this.stats, key);
        if (streak > 1) parts.push(`今日の問題 ${streak}日連続`);
        this.els.record.textContent = parts.join('・');
        this.refreshDuelTitle();
    }

    // 対戦を選んだときは、並べ替えと今日の問題を隠して、相手を選ぶ
    refreshDuelTitle() {
        const duel = this.settings.play === 'duel';
        $('play-seg').querySelectorAll('button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === this.settings.play)));
        $('foe-seg').querySelectorAll('button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === this.settings.foe)));
        $('foe-row').hidden = !duel;
        $('shuffle-row').hidden = duel;
        this.els.daily.hidden = duel;
        this.els.start.textContent = duel ? '対戦を始める' : 'ゲーム開始';
        if (!duel) return;
        this.els.layoutNote.textContent = `${LAYOUTS[this.settings.layout].positions.length}枚・並べ替えはありません`;
        this.els.resume.hidden = !this.duelSave();
        this.els.start.className = this.els.resume.hidden ? 'btn primary' : 'btn secondary';
        const row = load('duelStats')?.[this.settings.foe];
        this.els.record.textContent = this.settings.foe === 'human' ? '1台を2人で遊びます' : row?.played ? `CPU（${FOE_LABELS[this.settings.foe]}）と ${row.played}回・${row.won}勝` : '';
    }

    // ---- 交互に取る対戦 ----

    get isDuel() {
        return this.session?.mode === 'duel';
    }

    duelSave() {
        const raw = load('duel');
        return raw && normalizeSeed(raw.seed) !== null && LAYOUTS[raw.layout] && Array.isArray(raw.commands) && raw.commands.length ? raw : null;
    }

    startDuel({ seed = randomSeed(), layout = this.settings.layout, foe = this.settings.foe } = {}) {
        saveResume('duel', null);
        const id = normalizeLayout(layout);
        this.openDuel(createDuel({ seed, layout: id }), { foe: normalizeFoe(foe) }, true);
    }

    resumeDuel() {
        const raw = this.duelSave();
        if (!raw) return this.refreshTitle();
        const game = replayDuel(raw);
        if (game.over) return this.startDuel(raw);
        this.openDuel(game, { foe: normalizeFoe(raw.foe), counted: raw.counted === true }, false);
    }

    // 対戦の盤を出す。online があれば、サーバーの局面（自分の席 seat・名前 names・操作を送る send）
    openDuel(game, { foe = 'human', online = null, counted = false }, fresh) {
        this.closeDialogs();
        this.cancelResult?.();
        this.stopTimer();
        clearTimeout(this.cpuTimer);
        this.autoToken++;
        this.setLocked(false);
        this.session = { mode: 'duel', online: Boolean(online), net: online, foe, seed: game.seed, layout: game.layout, maxShuffles: 0, elapsed: 0, hints: 0, done: game.over, counted };
        this.game = game;
        this.selected = null;
        this.clearHint();
        this.showGame();
        this.prepareBoard(game.layout);
        this.zoom = 0;
        this.metrics = null;
        this.measure();
        this.modeText = `${online ? 'オンライン' : '対戦'}・${LAYOUTS[game.layout].label}`;
        this.tileEls.forEach(el => { delete el.dataset.shown; });
        this.render(true);
        if (fresh && Motion.enabled()) music.play('shuffle');
        this.persist();
        if (!game.over && game.commands.length) this.startTimer();
        this.scheduleCpu();
    }

    // オンラインの対戦：届いた局面を映す
    showDuelOnline(view, send) {
        const net = { seat: view.seat, names: view.names, send, startAt: view.startAt };
        if (!this.isDuel || !this.session.online || this.session.net.startAt !== view.startAt) {
            this.openDuel(view, { online: net }, !view.commands.length);
            if (view.over) this.finishDuel();
            return;
        }
        const changed = view.commands.length !== this.game.commands.length;
        this.session.net = net;
        this.game = view;
        if (changed) {
            this.clearHint();
            this.setSelected(null);
            this.startTimer();
            music.play('gain');
        }
        this.render(false);
        if (view.over && !this.session.done) this.finishDuel();
    }

    duelName(seat) {
        const s = this.session;
        if (s.online) return `${s.net.names[seat] ?? ''}${seat === s.net.seat ? '（あなた）' : ''}`;
        if (s.foe === 'human') return `${seat + 1}人目`;
        return seat === 0 ? 'あなた' : 'CPU';
    }

    isCpuSeat(seat) {
        const s = this.session;
        return !s.online && s.foe !== 'human' && seat !== 0;
    }

    // 今、画面の人が取れるか
    myTurn() {
        if (!this.game || this.game.over) return false;
        const seat = turnOf(this.game);
        return this.session.online ? seat === this.session.net.seat : !this.isCpuSeat(seat);
    }

    takeDuel(command) {
        const result = applyTake(this.game, command);
        if (!result.ok) return false;
        this.clearHint();
        this.setSelected(null);
        this.startTimer();
        music.play('gain');
        this.render(false);
        if (this.game.over) this.finishDuel();
        else {
            if (result.again) this.toast('同じ絵柄がもう1組取れるので、続けて取れます');
            this.persist();
            this.scheduleCpu();
        }
        return true;
    }

    scheduleCpu() {
        clearTimeout(this.cpuTimer);
        const game = this.game;
        if (!this.isDuel || this.session.online || game.over || !this.isCpuSeat(turnOf(game))) return;
        this.cpuTimer = setTimeout(() => {
            if (this.game !== game || this.els.game.hidden) return;
            if (document.querySelector('dialog[open]')) return this.scheduleCpu();
            this.takeDuel(chooseTake(game, this.session.foe));
        }, CPU_DELAY_MS);
    }

    // 待った：自分（2人なら直前の人）が取る前まで戻す
    undoDuel() {
        const game = this.game;
        if (this.session.online || !game.commands.length) return;
        clearTimeout(this.cpuTimer);
        this.cancelResult?.();   // 終局の直後に戻したとき、戻した盤の上に結果を出さない
        let commands = game.commands;
        let before;
        do {
            commands = commands.slice(0, -1);
            before = replayDuel({ seed: game.seed, layout: game.layout, first: game.first, commands });
        } while (commands.length && this.isCpuSeat(turnOf(before)));
        this.game = before;
        this.session.done = false;
        this.clearHint();
        this.setSelected(null);
        music.play('cancel');
        this.render();
        saveResume('duel', null);
        this.persist();
        this.scheduleCpu();
    }

    finishDuel() {
        const s = this.session;
        const game = this.game;
        this.stopTimer();
        clearTimeout(this.cpuTimer);
        s.done = true;
        const me = s.online ? s.net.seat : 0;
        const mine = s.online || s.foe !== 'human';
        if (!s.online) saveResume('duel', null);
        // 成績は1局に1回（終局のあとに戻して打ち直しても、足さない）
        if (!s.online && !s.counted) {
            s.counted = true;
            if (mine) {
                const stats = load('duelStats') ?? {};
                const row = stats[s.foe] ?? { played: 0, won: 0 };
                stats[s.foe] = { played: row.played + 1, won: row.won + (game.winner === 0 ? 1 : 0) };
                save('duelStats', stats);
            }
            recordResult({ game: GAME, id: `${GAME}-duel-${game.seed}-${game.layout}`, outcome: !mine ? null : game.winner === 0 ? 'win' : 'loss' });
        }
        music.play(mine && game.winner !== me ? 'error' : 'win');
        this.updateInfo();
        this.updateActions();
        const show = () => {
            const { resultTitle, resultSub, resultList, resultBest, again, result } = this.els;
            resultTitle.textContent = mine ? (game.winner === me ? '勝ち！' : '負け') : `${this.duelName(game.winner)}の勝ち！`;
            resultSub.textContent = game.scores[0] === game.scores[1] ? '同じ数なので、最後に取った人の勝ちです' : '取れる組がなくなりました';
            resultList.textContent = '';
            for (const seat of [0, 1]) {
                const dt = document.createElement('dt');
                dt.textContent = this.duelName(seat);
                const dd = document.createElement('dd');
                dd.textContent = `${game.scores[seat]}組`;
                resultList.append(dt, dd);
            }
            resultBest.hidden = true;
            again.textContent = 'もう一度';
            if (!result.open) result.showModal();
        };
        this.cancelResult = Motion.afterIdle(show, 600);
    }

    updateDuelBar() {
        const bar = $('duel-bar');
        bar.hidden = !this.isDuel || !this.game;
        if (bar.hidden) return;
        const game = this.game;
        for (const seat of [0, 1]) {
            const el = $(`duel-player-${seat}`);
            el.textContent = `${this.duelName(seat)} ${game.scores[seat]}組`;
            el.classList.toggle('turn', !game.over && turnOf(game) === seat);
        }
    }

    setLocked(locked) {
        this.locked = locked;
        this.updateActions();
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

    // 上がらずにやめた（1手でも動かしていれば、負けとして数える）
    abandonFreeSave() {
        const raw = this.freeSave();
        if (!raw) return;
        saveResume('save', null);
        if (raw.recorded || (!raw.commands.length && !raw.moved)) return;
        this.freshStats();
        recordGame(this.stats, { layout: raw.layout, won: false });
        this.keepStats();
        recordResult({ game: GAME, id: `${GAME}-${raw.seed}-${raw.layout}-${raw.started ?? 0}`, outcome: 'loss' });
    }

    hideTiles() {
        this.game = null;
        this.session = null;
        this.tileEls.forEach(el => { el.classList.add('gone', 'instant'); el.disabled = true; delete el.dataset.shown; });
        this.selected = null;
        this.updateInfo();
        this.updateActions();
    }

    // 新しいゲーム。options：{ seed, layout, shuffles }（省くと、設定とおまかせのシード）
    startFree({ seed = randomSeed(), layout = this.settings.layout, shuffles = this.settings.shuffles } = {}) {
        save('start', { layout, shuffles });
        this.closeDialogs();
        this.cancelResult?.();
        this.stopTimer();
        this.abandonFreeSave();
        this.hideTiles();
        this.showGame();
        this.begin({ mode: 'free', seed, layout: normalizeLayout(layout), maxShuffles: normalizeShuffles(shuffles), started: Date.now(), elapsed: 0, hints: 0 }, [], true);
    }

    resumeFree() {
        const raw = this.freeSave();
        if (!raw) return this.refreshTitle();
        this.showGame();
        this.begin({ mode: 'free', seed: raw.seed, layout: raw.layout, maxShuffles: normalizeShuffles(raw.maxShuffles), started: raw.started ?? 0, elapsed: Number(raw.elapsed) || 0, hints: Number(raw.hints) || 0, recorded: raw.recorded === true, moved: raw.moved === true }, raw.commands, false);
    }

    startDaily() {
        const key = jstDateKey();
        const { status, entry } = dailyStatus(load('daily'), key);
        if (status === 'done') {
            return this.showResult({ daily: key, layout: DAILY_LAYOUT, ms: entry.done.ms, shuffles: entry.done.shuffles ?? 0, hints: entry.done.hints ?? 0, best: {} });
        }
        this.persist();
        this.stopTimer();
        this.hideTiles();
        this.showGame();
        const base = { mode: 'daily', dailyKey: key, layout: DAILY_LAYOUT, maxShuffles: DAILY_SHUFFLES };
        if (status === 'playing') {
            return this.begin({ ...base, seed: entry.seed, elapsed: Number(entry.elapsed) || 0, hints: Number(entry.hints) || 0 }, entry.commands, false);
        }
        this.begin({ ...base, seed: dailySeed(key), elapsed: 0, hints: 0 }, [], true);
    }

    begin(session, commands, fresh) {
        clearTimeout(this.cpuTimer);
        const setup = { seed: session.seed, layout: session.layout, maxShuffles: session.maxShuffles };
        let game;
        try {
            game = replay({ ...setup, commands });
        } catch {
            // 保存が壊れていたら、同じ問題の最初から
            game = createGame(setup);
        }
        this.autoToken++;
        this.session = { ...session, done: game.won };
        this.game = game;
        this.selected = null;
        this.clearHint();
        this.prepareBoard(game.layout);
        this.zoom = 0;
        this.metrics = null;
        this.measure();
        this.modeText = session.mode === 'daily' ? `今日の問題 ${dateLabel(session.dailyKey)}` : `${LAYOUTS[session.layout].label}・#${session.seed}`;
        this.tileEls.forEach(el => { delete el.dataset.shown; });
        this.render(true);
        if (fresh && Motion.enabled()) {
            music.play('shuffle');
            const { pos } = geometry(game.layout);
            this.tileEls.forEach((el, cell) => {
                el.style.transitionDelay = `${(pos[cell].x + pos[cell].y * 2 + pos[cell].z * 6) * 3}ms`;
                this.pop(el);
            });
            setTimeout(() => this.tileEls.forEach(el => { el.style.transitionDelay = ''; }), 700);
        }
        this.persist();
        if (commands.length && !game.won) this.startTimer();
        // 並べ替えの前に閉じた盤などは、ここで並べ替えるか知らせる
        if (!fresh && !game.won) this.checkStuck();
    }

    // オンライン：配られたシードの盤を出す（成績・保存には数えない。記録は race が送る）。再読み込みで続くときは、手が進んだ局面で来る
    beginOnline(game, race) {
        this.closeDialogs();
        this.cancelResult?.();
        this.stopTimer();
        clearTimeout(this.cpuTimer);
        this.autoToken++;
        this.setLocked(false);
        this.race = race;
        this.session = { mode: 'online', online: true, seed: game.seed, layout: game.layout, maxShuffles: game.maxShuffles, elapsed: 0, hints: 0, done: game.won || this.isDead(game) };
        this.game = game;
        this.selected = null;
        this.clearHint();
        this.showGame();
        this.prepareBoard(game.layout);
        this.zoom = 0;
        this.metrics = null;
        this.measure();
        this.modeText = `オンライン・${LAYOUTS[game.layout].label}`;
        this.tileEls.forEach(el => { delete el.dataset.shown; });
        this.render(true);
        if (!game.commands.length && Motion.enabled()) {
            music.play('shuffle');
            const { pos } = geometry(game.layout);
            this.tileEls.forEach((el, cell) => {
                el.style.transitionDelay = `${(pos[cell].x + pos[cell].y * 2 + pos[cell].z * 6) * 3}ms`;
                this.pop(el);
            });
            setTimeout(() => this.tileEls.forEach(el => { el.style.transitionDelay = ''; }), 700);
        }
        if (game.commands.length && !this.session.done) this.startTimer();
        this.updateActions();
        if (!this.session.done) this.checkStuck();
    }

    // オンラインの部屋を出た
    endOnline() {
        this.race = null;
        this.autoToken++;
        clearTimeout(this.cpuTimer);
        this.stopTimer();
        this.hideTiles();
        this.showTitle();
    }

    get isOnline() {
        return this.session?.online === true;
    }

    // 取れるペアも、並べ替えの回数もなく、もう進められない
    isDead(game) {
        return !game.won && shufflesLeft(game) <= 0 && !legalPairs(game).length;
    }

    // ---- 時間と保存 ----

    elapsedNow() {
        if (!this.session) return 0;
        return this.session.elapsed + (this.timerSince === null ? 0 : performance.now() - this.timerSince);
    }

    startTimer() {
        const reading = !this.isOnline && document.querySelector('#menu-dialog[open], #help[open], dialog.pwa-feedback[open]'); // 読んでいる間は数えない
        if (this.timerSince === null && this.session && !this.session.done && !document.hidden && !reading) this.timerSince = performance.now();
    }

    // 止めていた時間を、遊びの画面に戻ったときに動かす
    resumeTimer() {
        if (!this.els.game.hidden && this.game?.commands.length && !this.game.won) this.startTimer();
    }

    // 要望・不具合の窓を開いている間は、時間を止める（オンラインは止めない）
    pauseForFeedback() {
        const dialog = document.querySelector('dialog.pwa-feedback[open]');
        if (!dialog || this.isOnline || this.els.game.hidden) return;
        this.persist();
        this.stopTimer();
        dialog.addEventListener('close', () => this.resumeTimer());
    }

    stopTimer() {
        if (this.timerSince === null) return;
        if (this.session) this.session.elapsed = this.elapsedNow();
        this.timerSince = null;
    }

    persist() {
        const s = this.session;
        if (!s || !this.game || s.done || s.online) return;
        if (s.mode === 'duel') {
            const { seed, layout, first, commands } = this.game;
            if (commands.length) saveResume('duel', { seed, layout, first, commands, foe: s.foe, ...(s.counted && { counted: true }) });
            return;
        }
        if (this.timerSince !== null) {
            s.elapsed = this.elapsedNow();
            this.timerSince = performance.now();
        }
        // 終えた今日の問題のやり直しは、ふつうのゲームの保存と終えた記録を残すため保存しない
        if (s.recorded && s.mode === 'daily') return;
        const entry = { seed: s.seed, commands: this.game.commands, elapsed: Math.round(s.elapsed), hints: s.hints, ...(s.recorded && { recorded: true }), ...(s.moved && { moved: true }) };
        if (s.mode === 'daily') save('daily', { key: s.dailyKey, ...entry });
        else saveResume('save', { ...entry, layout: s.layout, maxShuffles: s.maxShuffles, started: s.started });
    }

    updateInfo() {
        this.updateDuelBar();
        this.els.pairs.textContent = String(this.game ? this.game.remaining / 2 : 0);
        if (this.game && this.modeText && this.isDuel) {
            const turn = this.game.over ? '対戦終了' : `${this.duelName(turnOf(this.game))}の番`;
            this.els.modeLabel.textContent = `${this.modeText}・${turn}`;
        } else if (this.game && this.modeText) {
            const open = this.game.won ? 0 : legalPairs(this.game).length;
            const stuck = !this.game.won && !open && shufflesLeft(this.game) <= 0;
            this.els.modeLabel.textContent = !stuck ? `取れる${open}組・${this.modeText}` : this.isOnline ? '行き詰まり' : '行き詰まり：元に戻せます';
            this.els.undo.classList.toggle('stuck', stuck && !this.isOnline);
        }
        this.els.time.textContent = formatTime(this.elapsedNow());
    }

    updateActions() {
        const game = this.game;
        const playing = Boolean(game) && !game.won;
        this.els.undo.disabled = !playing || !game.commands.length || this.locked;
        this.els.hint.disabled = !playing || this.locked;
        const left = game ? shufflesLeft(game) : 0;
        this.els.shuffle.disabled = !playing || this.locked || left <= 0;
        this.els.shuffleLabel.textContent = game ? `並べ替え ${left}` : '並べ替え';
        // オンラインでは、元に戻す・ヒントを出さない
        this.els.undo.hidden = this.isOnline;
        this.els.hint.hidden = this.isOnline;
        this.els.shuffle.hidden = this.isDuel;
        if (this.isDuel && game) {
            this.els.undo.disabled = !game.commands.length || this.session.online;
            this.els.hint.disabled = !this.myTurn();
        }
    }

    // ---- 操作 ----

    play(command, { quiet = false } = {}) {
        const game = this.game;
        if (!game || game.won) return false;
        if (this.isDuel) {
            if (!this.myTurn()) return false;
            if (!this.session.online) return this.takeDuel(command);
            this.session.net.send(command);
            this.setSelected(null);
            return true;
        }
        if (this.isOnline && !this.race?.canPlay()) return false;
        const result = applyCommand(game, command);
        if (!result.ok) return false;
        this.clearHint();
        this.setSelected(null);
        this.startTimer();
        const removed = result.events.find(event => event.type === 'remove');
        const won = result.events.some(event => event.type === 'win');
        if (removed) {
            if (!quiet && !won) music.play('gain');
        } else if (!quiet) {
            music.play('shuffle');
        }
        this.render(false);
        if (this.isOnline) {
            // 結果は対戦の終わりに順位の窓で出す。上がるか行き詰まったら、race が確定を送る
            const stuck = this.isDead(game);
            if (won || stuck) {
                this.stopTimer();
                this.session.done = true;
                if (won) music.play('win');
                this.toast(won ? '全部消えました！ ほかの人を待っています' : '取れるペアも、並べ替えの回数もありません。ほかの人を待っています', 4200);
            } else if (removed) {
                this.checkStuck();
            }
            this.race?.changed();
            this.updateActions();
        } else if (won) this.finish();
        else {
            this.persist();
            if (!quiet && removed) this.checkStuck();
        }
        return true;
    }

    // つなげられるペアがなくなっていたら、並べ替える（回数が残っていれば自動で）
    checkStuck() {
        const game = this.game;
        if (!game || game.won || this.isDuel || legalPairs(game).length) return;
        if (shufflesLeft(game) > 0) {
            const token = ++this.autoToken;
            const left = shufflesLeft(game) - 1;
            this.toast(`取れるペアがないので、並べ替えます（残り${left}回）`, 2400);
            setTimeout(() => {
                if (token === this.autoToken && this.game === game && !game.won) this.play({ type: 'shuffle' });
            }, AUTO_SHUFFLE_MS);
        } else if (!this.isOnline) {
            music.play('error');
            this.toast('取れるペアも、並べ替えの回数もありません。元に戻してください', 4800);
        }
    }

    shuffleBoard() {
        const game = this.game;
        if (!game || game.won || this.locked || shufflesLeft(game) <= 0) return;
        if (this.isOnline && !this.race?.canPlay()) return;
        this.autoToken++;
        this.play({ type: 'shuffle' });
        this.toast(`並べ替えました（残り${shufflesLeft(game)}回）`, 2000);
    }

    undoMove() {
        if (this.isDuel) return this.undoDuel();
        if (!this.game || this.game.won || this.locked || this.isOnline) return;
        const before = undo(this.game);
        if (!before) return;
        this.autoToken++;
        this.game = before;
        this.session.moved = true; // 全部戻してからやめても、手を動かした回に数える
        this.clearHint();
        this.setSelected(null);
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
        if (s.mode === 'duel') return this.startDuel({ seed: s.seed, layout: s.layout, foe: s.foe });
        if (s.done) {
            // 上がったあとのやり直しは、記録に入れない新しい回として始める
            this.begin({ ...s, started: Date.now(), elapsed: 0, hints: 0, recorded: true, moved: false }, [], true);
            return;
        }
        // 結果が付く前のやり直しは、同じ1回の続き（手を動かしていれば、やめたときに負けに数える）
        if (this.game.commands.length) s.moved = true;
        this.begin({ ...s, elapsed: 0 }, [], true);
    }

    setSelected(cell) {
        if (this.selected !== null) this.tileEls[this.selected]?.classList.remove('selected');
        this.selected = cell;
        if (cell !== null) this.tileEls[cell].classList.add('selected');
    }

    shake(cells) {
        music.play('error');
        const els = cells.map(cell => this.tileEls[cell]);
        els.forEach(el => el.classList.add('shake'));
        setTimeout(() => els.forEach(el => el.classList.remove('shake')), 300);
    }

    onTileClick(cell) {
        const game = this.game;
        if (!game || game.won || this.locked || !(game.tiles[cell] >= 0)) return;
        if (this.isDuel ? !this.myTurn() : this.isOnline && !this.race?.canPlay()) return;
        this.clearHint();
        if (!isFree(geometry(game.layout), game.tiles, cell)) {
            this.shake([cell]);
            this.toast('その牌は取れません（上に牌があるか、左右ともふさがっています）');
            return;
        }
        const first = this.selected;
        if (first === null) {
            this.setSelected(cell);
            music.play('select');
            return;
        }
        if (first === cell) {
            this.setSelected(null);
            music.play('cancel');
            return;
        }
        if (game.tiles[first] !== game.tiles[cell]) {
            // ちがう絵柄なら、選びなおす
            this.setSelected(cell);
            music.play('select');
            return;
        }
        this.play({ type: 'remove', a: first, b: cell });
    }

    // ---- ヒント ----

    clearHint() {
        this.hinted.forEach(el => el.classList.remove('recommended'));
        this.hinted = [];
    }

    async showHint() {
        const game = this.game;
        if (!game || game.won || this.locked || this.isOnline) return;
        this.clearHint();
        if (this.isDuel) {
            if (!this.myTurn()) return;
            const move = chooseTake(game, 'strong');
            this.setSelected(null);
            [move.a, move.b].forEach(cell => {
                this.tileEls[cell].classList.add('recommended');
                this.hinted.push(this.tileEls[cell]);
            });
            music.play('select');
            return this.toast(`おすすめは${KIND_NAMES[game.tiles[move.a]]}の組です`);
        }
        this.setLocked(true);
        this.toast('調べています…', 6000);
        await wait(20);
        const hint = suggest(game, { deadline: Date.now() + HINT_LIMIT_MS });
        this.setLocked(false);
        if (this.game !== game) return;
        // 何も教えられなかったときは、ヒントに数えない（次の2枚も、戻す手の数も出ない）
        if ((hint.command && hint.kind !== 'lost') || hint.undo) {
            this.session.hints++;
            this.persist();
        }
        music.play('select');
        const left = shufflesLeft(game);
        const back = hint.undo ? `${hint.undo}手 戻すと、消し切れる局面に戻ります` : '元に戻してください';
        if (hint.kind === 'dead') {
            return this.toast(`取れるペアがありません。${left > 0 ? '「並べ替え」を使いましょう' : back}`, 4200);
        }
        if (hint.kind === 'lost') {
            return this.toast(`ここからは、並べ替えなしでは消し切れません。${left > 0 ? '並べ替えるか、' : ''}${back}`, 4600);
        }
        this.setSelected(null);
        [hint.command.a, hint.command.b].forEach(cell => {
            this.tileEls[cell].classList.add('recommended');
            this.hinted.push(this.tileEls[cell]);
        });
        this.toast(`${commandText(game, hint.command).replace('を消した', 'のペアを取れます')}${hint.kind === 'guess' ? '（消し切れるかは分かりません）' : ''}`);
    }

    // ---- 上がり ----

    finish() {
        const s = this.session;
        this.stopTimer();
        s.done = true;
        const ms = Math.round(s.elapsed);
        const shuffles = this.game.shuffles;
        let best = {};
        if (!s.recorded) this.freshStats();
        // 結果が付いたあとのやり直しは、記録に入れない
        if (s.recorded) {
            if (s.mode !== 'daily') saveResume('save', null);
        } else if (s.mode === 'daily') {
            recordDaily(this.stats, s.dailyKey, { ms, hints: s.hints });
            save('daily', { key: s.dailyKey, seed: s.seed, done: { ms, hints: s.hints, shuffles } });
            recordResult({ game: GAME, id: dailyResultId(s.dailyKey), outcome: 'win' });
        } else {
            best = recordGame(this.stats, { layout: s.layout, won: true, ms, hints: s.hints });
            saveResume('save', null);
            recordResult({ game: GAME, id: `${GAME}-${s.seed}-${s.layout}-${s.started ?? 0}`, outcome: 'win' });
        }
        if (!s.recorded) this.keepStats();
        music.play('win');
        this.updateActions();
        this.cancelResult = Motion.afterIdle(() => this.showResult({ daily: s.mode === 'daily' ? s.dailyKey : null, seed: s.seed, layout: s.layout, ms, shuffles, hints: s.hints, best }), 600);
    }

    showResult({ daily, seed, layout, ms, shuffles, hints, best }) {
        this.resultDaily = Boolean(daily);
        const { resultTitle, resultSub, resultList, resultBest, again, result } = this.els;
        resultTitle.textContent = '全部消えました！';
        const streak = daily ? dailyStreak(this.stats, daily) : 0;
        resultSub.textContent = daily ? `今日の問題 ${dateLabel(daily)}${streak > 1 ? `・${streak}日連続` : ''}` : `${LAYOUTS[layout].label}・#${seed}`;
        const rows = [['時間', formatTime(ms)], ['並べ替え', `${shuffles}回`], ['ヒント', hints ? `${hints}回` : 'なし']];
        resultList.innerHTML = rows.map(([name, value]) => `<dt>${name}</dt><dd>${value}</dd>`).join('');
        const updated = [best.bestMs && 'ヒントなしの最短の時間'].filter(Boolean);
        resultBest.hidden = !updated.length;
        resultBest.textContent = updated.length ? `${updated.join('・')}を更新しました` : '';
        // 途中の対局があるときは、それに戻るのを主にする（新しく始めると、負けに数えて消える）
        again.textContent = this.freeSave() ? '続きから' : daily ? '新しいゲーム' : 'もう一度';
        if (!result.open) result.showModal();
    }

    // 結果の窓の主のボタン
    playAgain() {
        if (this.isDuel) {
            this.closeDialogs();
            if (this.session.online) return this.onlineRematch?.();
            return this.startDuel({ layout: this.session.layout, foe: this.session.foe });
        }
        if (!this.freeSave()) return this.resultDaily ? this.startFree() : startSame(this);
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
        if (this.game && s?.mode === 'duel') {
            for (const command of this.game.commands) lines.push(`${this.duelName(command.seat)}：${KIND_NAMES[command.kind]}を取った`);
        } else if (this.game && s) {
            const sim = createGame({ seed: s.seed, layout: s.layout, maxShuffles: s.maxShuffles });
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
        if (!this.isOnline) this.stopTimer();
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
        const choose = (seg, apply) => seg.addEventListener('click', event => {
            const button = event.target.closest('button[data-value]');
            if (!button) return;
            apply(button.dataset.value);
            save('settings', this.settings);
            music.play('select');
            this.refreshTitle();
        });
        choose($('play-seg'), value => { this.settings.play = value === 'duel' ? 'duel' : 'solo'; });
        choose($('foe-seg'), value => { this.settings.foe = normalizeFoe(value); });
        choose(els.layoutSeg, value => { this.settings.layout = normalizeLayout(value); });
        choose(els.shuffleSeg, value => { this.settings.shuffles = normalizeShuffles(Number(value)); });
        els.start.addEventListener('click', event => {
            if (this.settings.play === 'duel') return this.confirmTwice(els.start, event, this.duelSave() !== null, 'やめて新しく？', () => this.startDuel());
            this.confirmTwice(els.start, event, this.hasUnfinished(), 'やめて新しく？', () => this.startFree());
        });
        els.resume.addEventListener('click', () => (this.settings.play === 'duel' ? this.resumeDuel() : this.resumeFree()));
        els.daily.addEventListener('click', () => this.startDaily());
        $('home').addEventListener('click', () => (this.isOnline && this.onlineLeave ? this.onlineLeave() : this.showTitle()));
        $('open-help-title').addEventListener('click', () => els.help.showModal());
        $('open-help-game').addEventListener('click', () => {
            if (!this.isOnline) this.stopTimer();
            els.help.showModal();
        });
        [els.menuDialog, els.help].forEach(dialog => dialog.addEventListener('close', () => this.resumeTimer()));
        document.querySelectorAll('dialog .close').forEach(button => button.addEventListener('click', () => button.closest('dialog').close()));
        // 外側（背景）を押したら閉じる
        document.querySelectorAll('dialog').forEach(dialog => dialog.addEventListener('click', event => {
            if (event.target === dialog && dialog !== els.result) dialog.close();
        }));

        els.board.addEventListener('click', event => {
            const tile = event.target.closest('.tile');
            if (tile) this.onTileClick(Number(tile.dataset.cell));
        });

        els.zoom.addEventListener('click', () => this.cycleZoom());
        els.undo.addEventListener('click', () => this.undoMove());
        els.hint.addEventListener('click', () => this.showHint());
        els.shuffle.addEventListener('click', () => this.shuffleBoard());
        els.menu.addEventListener('click', () => this.openMenu());
        els.restart.addEventListener('click', event => {
            const losing = Boolean(this.session && !this.session.done && this.game?.commands.length);
            this.confirmTwice(els.restart, event, losing, '最初からやり直す？', () => this.restart());
        });
        els.newGame.addEventListener('click', event => {
            const duel = this.isDuel;
            this.confirmTwice(els.newGame, event, duel ? Boolean(this.game.commands.length && !this.game.over) : this.hasUnfinished(), 'やめて新しく？', () => {
                if (duel) return this.startDuel({ layout: this.session.layout, foe: this.session.foe });
                if (this.session?.mode === 'daily') this.persist();
                this.startFree();
            });
        });
        els.again.addEventListener('click', () => this.playAgain());
        // 要望の窓は pwa.js が押されたときに作るので、作られたあとで調べる
        document.querySelectorAll('a.feedback-link').forEach(link => link.addEventListener('click', () => setTimeout(() => this.pauseForFeedback(), 0)));
        // 窓を閉じたら、2回押しの確かめを解く
        document.querySelectorAll('dialog').forEach(dialog => dialog.addEventListener('close', () => this.disarm()));
        $('result-home').addEventListener('click', () => {
            this.closeDialogs();
            if (this.isDuel && this.session.online) return this.onlineHome?.();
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
