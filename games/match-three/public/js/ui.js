/**
 * 画面の流れ（タイトル・ゲーム・一時停止・結果）と、入力・アニメーション
 *
 * 盤は DOM：宝石 1 つが 1 つの要素（#gems の中。位置は CSS の変数 --x・--y で、transition が動かす）
 * ルール（game.js）は入れ替えを一瞬で解いて、動きの材料（events）を返す。ここは、それを順に見せるだけ。
 * 見せ終わったら、必ず盤の状態に合わせ直す（syncBoard）ので、アニメーションが途中で崩れても、盤は正しい
 * 入力：宝石をタップして、隣をタップ／宝石を動かしたい向きになぞる
 * 時間：タイムアタックの時計は、最初に宝石をさわってから進み、一時停止の間は止まる
 */

import {
    MODES, SIZE, SPECIAL, STAGE_COUNT, TIME_LIMIT_MS,
    applyCommand, createGame, goalText, progressText, replay, suggest
} from './game.js';
import { gemLabel, gemSvg, gradientDefs } from './render.js';
import { renderHelpPictures } from './help-pictures.js';
import { createSeed } from './random.js';
import { bestText, formatClock, formatScore, normalizeResume, normalizeSettings, normalizeStats, recordGame, summaryOf, unlockedStage } from './stats.js';
import { load, save, saveResume } from './storage.js';
import { music } from './music.js';
import { recordResult } from './netplay/user-stats.js';

const GAME = 'match-three';
const $ = (id) => document.getElementById(id);
const MODE_NAMES = { score: 'スコアアタック', time: 'タイムアタック', mission: 'ミッション' };
const MODE_NOTES = {
    score: '30 手で、どこまで高い得点が取れるか',
    time: '60 秒で、どこまで高い得点が取れるか',
    mission: '面ごとの目標を、決まった手数で達成する'
};
const SWIPE_RATIO = 0.4;       // 宝石の大きさのこれだけなぞると、入れ替える
const HINT_MS = 3200;
const CONFIRM_MS = 4000;        // 「やめて新しく？」が元に戻るまで
const CONFIRM_GUARD_MS = 450;   // 続けざまの2回目の click を無視する間

export default class UI {
    constructor() {
        this.settings = normalizeSettings(load('settings'));
        this.stats = normalizeStats(load('stats'));
        this.game = null;
        this.paused = false;
        this.busy = false;
        this.resultShown = false;
        this.started = 0;
        this.sprites = [];
        this.selected = null;
        this.drag = null;
        this.clock = 0;               // タイムアタックの経過（ミリ秒）
        this.clockRunning = false;
        this.last = 0;
        this.raf = 0;
        this.hintTimer = 0;
        this.shown = {};
        this.race = null;             // オンラインの対戦の進め方（solo-race-kit の SoloRaceSession。online.js が渡す）
        this.onlineLeave = null;      // オンラインの対戦中の「ホーム」（online.js が決める。確認してから部屋を出る）
        this.reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
        $('gem-defs').innerHTML = gradientDefs();
        this.buildTiles();
        this.bind();
        this.renderStageGroup();
        this.applySettings();
    }

    // ---------- 設定（モード・ミッションの面） ----------

    applySettings() {
        const { mode } = this.settings;
        // まだ遊べない面は選べない（保存された面が先すぎれば、遊べる最後の面にする）
        const stage = Math.min(this.settings.stage, unlockedStage(this.stats));
        if (stage !== this.settings.stage) this.settings = { ...this.settings, stage };
        document.querySelectorAll('.mode-btn').forEach(b => b.setAttribute('aria-checked', String(b.dataset.mode === mode)));
        $('mode-note').textContent = MODE_NOTES[mode];
        $('stage-group').hidden = mode !== 'mission';
        document.querySelectorAll('.stage-btn').forEach(b => {
            const n = Number(b.dataset.stage);
            b.setAttribute('aria-checked', String(n === stage));
            b.disabled = n > unlockedStage(this.stats);
        });
        this.renderRecord();
    }

    setSetting(name, value) {
        this.settings = normalizeSettings({ ...this.settings, [name]: value });
        save('settings', this.settings);
        this.applySettings();
    }

    renderStageGroup() {
        $('stage-group').innerHTML = Array.from({ length: STAGE_COUNT }, (_, i) => (
            `<button type="button" class="seg stage-btn" role="radio" data-stage="${i + 1}" aria-checked="false" aria-label="${i + 1} 面">${i + 1}</button>`
        )).join('');
        document.querySelectorAll('.stage-btn').forEach(b => b.addEventListener('click', () => {
            if (!b.disabled) this.setSetting('stage', Number(b.dataset.stage));
        }));
    }

    renderRecord() {
        $('record').textContent = bestText(this.stats, this.settings.mode, this.settings.stage);
        const resume = normalizeResume(load('resume'));
        $('continue').hidden = !resume;
        $('start').className = resume ? 'btn secondary' : 'btn primary'; // 途中の対局があるときは「続きから」が主
        if (resume) $('continue').textContent = `続きから（${MODE_NAMES[resume.mode]}${resume.mode === 'mission' ? ` ${resume.stage} 面` : ''}）`;
    }

    // ---------- 画面 ----------

    showScreen(name) {
        this.disarm();
        $('screen-title').hidden = name !== 'title';
        $('screen-game').hidden = name !== 'game';
    }

    showTitle() {
        this.stopLoop();
        this.game = null;
        this.paused = false;
        this.busy = false;
        this.token = (this.token ?? 0) + 1;      // 動いているアニメーションを捨てる
        document.querySelectorAll('dialog[open]').forEach(d => d.close()); // 競争の順位の窓も含めて閉じる
        this.showScreen('title');
        this.applySettings();
        this.drawTitleArt();
        renderHelpPictures($('help'));
    }

    drawTitleArt() {
        $('title-art').innerHTML = [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0], [5, 0]].map(([c], i) => `<span class="art-gem" style="--i:${i}">${gemSvg(c)}</span>`).join('')
            + [[0, SPECIAL.ROW], [1, SPECIAL.COL], [2, SPECIAL.BOMB], [-1, SPECIAL.RAINBOW]].map(([c, s], i) => `<span class="art-gem" style="--i:${i + 6}">${gemSvg(c, s)}</span>`).join('');
    }

    // ---------- ゲームの始まり・終わり ----------

    startGame(options = {}) {
        const mode = options.mode ?? this.settings.mode;
        const stage = options.stage ?? this.settings.stage;
        const seed = options.seed ?? createSeed();
        this.game = options.game ?? createGame({ seed, mode, stage });
        this.token = (this.token ?? 0) + 1;
        this.started = Date.now();
        this.paused = false;
        this.busy = false;
        this.resultShown = false;
        this.outcome = null;
        this.selected = null;
        this.drag = null;
        this.shown = {};
        this.clock = options.clock ?? 0;
        this.clockRunning = this.clock > 0;
        for (const id of ['menu-dialog', 'result', 'help']) if ($(id).open) $(id).close();
        this.showScreen('game');
        this.setupHud();
        this.resize();
        this.buildBoard();
        this.updateHud();
        if (!options.game) this.saveResume();
        this.startLoop();
        if (options.pausedNote) {
            this.paused = true;
            this.openMenu(options.pausedNote);
        } else if (this.game.mode === 'time' && !this.clockRunning) {
            this.toast('宝石をさわると、時間が動き始めます');
        } else if (this.game.mode === 'mission') {
            this.toast(`${this.game.stage} 面：${goalText(this.game.goal)}（${this.game.movesMax} 手）`);
        }
    }

    // オンライン：配られたシードの盤を出す（記録・続きからの保存・成績には数えない。記録は race が送る）
    beginOnline(game, race) {
        this.race = race;
        this.startGame({ game, mode: 'score', stage: 1, seed: game.seed });
        this.updateOnlineChrome();
        this.updateHud();
    }

    // オンラインでは、ヒントと一時停止のボタンを出さない
    updateOnlineChrome() {
        $('hint').hidden = this.isOnline;
        $('pause').hidden = this.isOnline;
    }

    // 開いている窓（一時停止・結果・遊び方）を閉じる（オンラインの順位の窓の前に呼ばれる）
    closeDialogs() {
        for (const id of ['menu-dialog', 'result', 'help']) if ($(id).open) $(id).close();
    }

    // オンラインの部屋を出た
    endOnline() {
        this.race = null;
        this.updateOnlineChrome();
        this.showTitle();
    }

    get isOnline() {
        return this.race !== null;
    }

    // 続きから
    resumeSaved() {
        const saved = normalizeResume(load('resume'));
        if (!saved) { saveResume('resume', null); this.renderRecord(); return; }
        const game = replay(saved.seed, saved.mode, saved.stage, saved.log);
        if (game.over) { saveResume('resume', null); this.renderRecord(); return; }
        this.settings = normalizeSettings({ mode: saved.mode, stage: saved.stage });
        save('settings', this.settings);
        this.startGame({ game, mode: saved.mode, stage: saved.stage, seed: saved.seed, clock: saved.clock, pausedNote: saved.mode === 'time' ? '続きからです。「再開」で時間が動き始めます' : '' });
        if (saved.mode !== 'time') this.toast('続きから始めます');
    }

    saveResume() {
        if (this.isOnline) return;
        const g = this.game;
        if (!g || g.over) { saveResume('resume', null); return; }
        saveResume('resume', { seed: g.seed, mode: g.mode, stage: g.stage, log: g.log, clock: Math.round(this.clock) });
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

    // 終わった時点で記録する（消える動きや結果の窓を待たずに戻っても残る）。オンラインは数えない
    record() {
        if (this.outcome || this.isOnline) return;
        const game = this.game;
        const result = summaryOf(game);
        this.freshStats();
        const { best } = recordGame(this.stats, result);
        this.keepStats();
        saveResume('resume', null);
        const outcome = game.mode === 'mission' ? (game.outcome === 'cleared' ? 'win' : 'loss') : null;
        recordResult({ game: GAME, id: `${GAME}-${game.seed}-${game.mode}-${game.stage}-${this.started}`, outcome });
        this.outcome = { result, best };
    }

    // 間をおいて結果を出す。待つ間にホームに戻る・別のゲームを始めると出さない（始めたばかりのゲームを終わりにしない）
    finishSoon(ms) {
        const token = this.token;
        setTimeout(() => {
            if (token === this.token) this.finish();
        }, ms);
    }

    finish() {
        if (this.resultShown || !this.game) return;
        this.resultShown = true;
        this.clockRunning = false;
        const game = this.game;
        // オンライン：結果は対戦の終わりに順位の窓で出す（記録・成績には数えない）
        if (this.isOnline) {
            music.play('notify');
            this.toast('終了！ ほかの人を待っています');
            return;
        }
        this.record();
        const { result, best } = this.outcome;

        let title;
        const rows = [];
        const common = [['最大の連鎖', `${game.maxChain} 連鎖`], ['消した宝石', `${game.gemsCleared} 個`], ['特別な宝石', `${game.specialsMade} 個`]];
        if (game.mode === 'mission') {
            title = game.outcome === 'cleared' ? `${game.stage} 面 クリア！` : `${game.stage} 面 失敗`;
            rows.push(['目標', goalText(game.goal)], ['達成', progressText(game)]);
            if (game.outcome === 'cleared') rows.push(['残り手数', `${Math.max(0, game.movesLeft)} 手`]);
            rows.push(...common);
        } else if (game.mode === 'time') {
            title = best ? '新記録！' : 'タイムアップ';
            rows.push(['手数', `${game.moves} 手`], ...common);
        } else {
            title = best ? '新記録！' : '終了！';
            rows.push(...common);
        }
        music.play(game.outcome === 'failed' ? 'lose' : (best || game.outcome === 'cleared' ? 'win' : 'notify'));
        $('result-title').textContent = title;
        $('result-mode').textContent = game.mode === 'mission' ? `ミッション ${game.stage} 面` : MODE_NAMES[game.mode];
        $('result-main').textContent = `${formatScore(game.score)} 点`;
        $('result-list').innerHTML = rows.map(([name, value]) => `<dt>${name}</dt><dd>${value}</dd>`).join('');
        const bestLine = $('result-best');
        bestLine.hidden = false;
        bestLine.textContent = best ? (game.mode === 'mission' ? '初めてのクリアです' : '記録を更新しました') : bestText(this.stats, game.mode, game.stage);
        $('next-stage').hidden = !(game.mode === 'mission' && game.outcome === 'cleared' && game.stage < STAGE_COUNT);
        this.openDialog($('result'));
    }

    // ---------- ループ（時計・ヒント・表示の更新） ----------

    startLoop() {
        this.stopLoop();
        this.last = performance.now();
        const frame = (now) => {
            this.raf = requestAnimationFrame(frame);
            this.frame(now);
        };
        this.raf = requestAnimationFrame(frame);
    }

    stopLoop() {
        if (this.raf) cancelAnimationFrame(this.raf);
        this.raf = 0;
    }

    frame(now) {
        const game = this.game;
        if (!game) return;
        const dt = Math.min(250, Math.max(0, now - this.last));
        this.last = now;
        if (game.mode === 'time' && this.clockRunning && !this.paused && !game.over) {
            this.clock = Math.min(TIME_LIMIT_MS, this.clock + dt);
            if (this.clock >= TIME_LIMIT_MS && !this.busy) this.timeUp();
        }
        this.updateHud();
    }

    timeUp() {
        const game = this.game;
        if (!game || game.over) return;
        applyCommand(game, { type: 'end', t: TIME_LIMIT_MS });
        this.record();
        this.clock = TIME_LIMIT_MS;
        this.updateHud();
        this.clearSelection();
        music.play('notify');
        this.toast('タイムアップ！');
        this.finishSoon(700);
    }

    // ---------- 表示 ----------

    setText(id, text) {
        if (this.shown[id] === text) return;
        this.shown[id] = text;
        $(id).textContent = text;
    }

    setupHud() {
        const mode = this.game.mode;
        $('timebar').hidden = mode !== 'time';
        $('hud-moves-label').textContent = mode === 'time' ? '手数' : '残り手数';
        $('hud-goal-label').textContent = mode === 'mission' ? '目標' : mode === 'time' ? '残り時間' : '最高';
        $('hud').dataset.mode = mode;
        if (this.isOnline) $('hud-goal-label').textContent = 'モード';
    }

    updateHud() {
        const game = this.game;
        if (!game) return;
        this.setText('score', formatScore(game.score));
        if (game.mode === 'time') {
            this.setText('hud-moves', `${game.moves}`);
            const left = TIME_LIMIT_MS - this.clock;
            this.setText('hud-goal', formatClock(left));
            const fill = $('timebar-fill');
            const ratio = `${Math.max(0, Math.min(1, left / TIME_LIMIT_MS)) * 100}%`;
            if (this.shown.fill !== ratio) { this.shown.fill = ratio; fill.style.width = ratio; }
            $('hud').classList.toggle('urgent', left <= 10000 && this.clockRunning);
        } else if (game.mode === 'mission') {
            this.setText('hud-moves', `${game.movesLeft}`);
            this.setText('hud-goal', progressText(game));
        } else {
            this.setText('hud-moves', `${game.movesLeft}`);
            this.setText('hud-goal', this.isOnline ? 'オンライン' : this.stats.score.best ? formatScore(this.stats.score.best) : '―');
        }
    }

    toast(text) {
        const el = $('toast');
        el.textContent = text;
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 1700);
    }

    renderLog() {
        const g = this.game;
        const lines = g ? [...g.history].reverse().map(h => {
            const label = h.kind === 'rainbow' || h.kind === 'rainbow-all' ? 'レインボー' : h.kind === 'combo' ? '特別な宝石どうし' : `${h.chain} 連鎖`;
            return `${h.move} 手目：${h.cleared} 個消した・${label}・+${formatScore(h.points)} 点${h.specials ? `・特別な宝石 ${h.specials} 個` : ''}`;
        }) : [];
        $('log').innerHTML = lines.map(line => `<li>${line}</li>`).join('');
    }

    // ---------- 盤の組み立て ----------

    buildTiles() {
        $('tiles').innerHTML = Array.from({ length: SIZE * SIZE }, (_, i) => `<div class="tile${(i % SIZE + Math.floor(i / SIZE)) % 2 ? ' alt' : ''}" data-x="${i % SIZE}" data-y="${Math.floor(i / SIZE)}"></div>`).join('');
    }

    resize() {
        const field = $('field');
        const rect = field.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const cell = Math.max(24, Math.floor(Math.min(rect.width - 4, rect.height - 4) / SIZE));
        $('board').style.setProperty('--cell', `${cell}px`);
        this.cell = cell;
    }

    makeGem(x, y, g) {
        const el = document.createElement('div');
        el.className = 'gem';
        el.dataset.c = String(g.c);
        el.dataset.s = String(g.s);
        el.setAttribute('aria-label', gemLabel(g.c, g.s));
        el.innerHTML = gemSvg(g.c, g.s);
        this.place(el, x, y);
        return el;
    }

    place(el, x, y) {
        el.style.setProperty('--x', String(x));
        el.style.setProperty('--y', String(y));
    }

    setGem(el, g) {
        el.dataset.c = String(g.c);
        el.dataset.s = String(g.s);
        el.setAttribute('aria-label', gemLabel(g.c, g.s));
        el.innerHTML = gemSvg(g.c, g.s);
    }

    buildBoard() {
        const gems = $('gems');
        gems.innerHTML = '';
        $('fx').innerHTML = '';
        this.sprites = Array.from({ length: SIZE }, () => Array(SIZE).fill(null));
        this.syncBoard();
    }

    // 盤の状態に、画面の宝石・氷を合わせる
    syncBoard() {
        const game = this.game;
        if (!game) return;
        const gems = $('gems');
        const keep = new Set();
        for (let y = 0; y < SIZE; y++) {
            for (let x = 0; x < SIZE; x++) {
                const g = game.board[y][x];
                let el = this.sprites[y][x];
                if (!el || !el.isConnected) {
                    el = this.makeGem(x, y, g);
                    gems.appendChild(el);
                    this.sprites[y][x] = el;
                } else {
                    el.classList.remove('pop', 'born', 'gone');
                    if (el.dataset.c !== String(g.c) || el.dataset.s !== String(g.s)) this.setGem(el, g);
                    this.place(el, x, y);
                }
                keep.add(el);
            }
        }
        [...gems.children].forEach(el => { if (!keep.has(el)) el.remove(); });
        document.querySelectorAll('#tiles .tile').forEach(tile => {
            const iced = game.ice[Number(tile.dataset.y)][Number(tile.dataset.x)];
            tile.classList.toggle('ice', iced);
            tile.classList.remove('crack');
        });
        this.renderSelection();
    }

    // ---------- アニメーション ----------

    wait(ms) {
        if (this.reduceMotion.matches) ms = Math.min(ms, 60);
        return new Promise(resolve => setTimeout(resolve, ms));
    }

    setDuration(ms) {
        $('board').style.setProperty('--dur', this.reduceMotion.matches ? '0s' : `${ms}ms`);
    }

    async animate(events) {
        const token = this.token;
        for (const event of events) {
            if (token !== this.token) return;
            if (event.type === 'swap') await this.animSwap(event.a, event.b);
            else if (event.type === 'revert') { music.play('error', { volume: 0.6 }); await this.animSwap(event.a, event.b); }
            else if (event.type === 'clear') await this.animClear(event);
            else if (event.type === 'fall') await this.animFall(event);
            else if (event.type === 'shuffle') await this.animShuffle();
        }
    }

    async animSwap(a, b) {
        const ea = this.sprites[a[1]][a[0]];
        const eb = this.sprites[b[1]][b[0]];
        if (!ea || !eb) return;
        this.setDuration(180);
        this.sprites[a[1]][a[0]] = eb;
        this.sprites[b[1]][b[0]] = ea;
        this.place(eb, a[0], a[1]);
        this.place(ea, b[0], b[1]);
        music.play('select', { volume: 0.5 });
        await this.wait(200);
    }

    fxLine(kind, x, y) {
        const el = document.createElement('div');
        el.className = `fx-beam ${kind}`;
        el.style.setProperty('--x', String(x));
        el.style.setProperty('--y', String(y));
        $('fx').appendChild(el);
        setTimeout(() => el.remove(), 520);
    }

    fxText(text, x, y, cls = '') {
        const el = document.createElement('div');
        el.className = `fx-text ${cls}`;
        el.textContent = text;
        el.style.setProperty('--x', String(x));
        el.style.setProperty('--y', String(y));
        $('fx').appendChild(el);
        setTimeout(() => el.remove(), 900);
    }

    async animClear(event) {
        const chain = Math.min(event.chain, 6);
        music.play(`chime${chain}`);
        if (event.spawns.length) music.play('special', { delay: 0.05 });
        for (const blast of event.blasts) {
            if (blast.s === SPECIAL.ROW) this.fxLine('row', 0, blast.y);
            else if (blast.s === SPECIAL.COL) this.fxLine('col', blast.x, 0);
            else if (blast.s === SPECIAL.BOMB) this.fxLine('ring', blast.x - 1, blast.y - 1);
            else if (blast.s === SPECIAL.RAINBOW) this.fxLine('flash', 0, 0);
        }
        if (event.blasts.length) music.play(event.blasts.some(b => b.s === SPECIAL.RAINBOW) ? 'rainbow' : 'blast');
        for (const [x, y] of event.ice) {
            document.querySelector(`#tiles .tile[data-x="${x}"][data-y="${y}"]`)?.classList.add('crack');
        }
        this.setDuration(180);
        for (const cell of event.cells) this.sprites[cell.y][cell.x]?.classList.add('pop');
        for (const sp of event.spawns) {
            const el = this.sprites[sp.y][sp.x];
            if (el) { this.setGem(el, { c: sp.c, s: sp.s }); el.classList.add('born'); }
        }
        if (event.cells.length) {
            const mid = event.cells[Math.floor(event.cells.length / 2)];
            this.fxText(`+${event.points}`, mid.x, mid.y, event.chain >= 2 ? 'big' : '');
        }
        if (event.chain >= 2) this.fxText(`${event.chain} 連鎖！`, 1.6, 3, 'chain');
        await this.wait(260);
        for (const cell of event.cells) {
            const el = this.sprites[cell.y][cell.x];
            if (el) { el.remove(); this.sprites[cell.y][cell.x] = null; }
        }
        for (const [x, y] of event.ice) {
            document.querySelector(`#tiles .tile[data-x="${x}"][data-y="${y}"]`)?.classList.remove('ice', 'crack');
        }
        for (const sp of event.spawns) this.sprites[sp.y][sp.x]?.classList.remove('born');
    }

    async animFall(event) {
        if (!event.moves.length && !event.spawns.length) return;
        let far = 1;
        const moved = event.moves.map(m => ({ el: this.sprites[m.from[1]][m.from[0]], to: m.to, dist: m.to[1] - m.from[1] }));
        event.moves.forEach(m => { this.sprites[m.from[1]][m.from[0]] = null; });
        const gems = $('gems');
        const fresh = event.spawns.map(sp => {
            const el = this.makeGem(sp.from[0], sp.from[1], { c: sp.c, s: SPECIAL.NONE });
            gems.appendChild(el);
            return { el, to: sp.to, dist: sp.to[1] - sp.from[1] };
        });
        void gems.offsetWidth;      // 動き出す前の位置を確定させる
        this.setDuration(Math.min(380, 130 + 55 * Math.max(1, ...moved.concat(fresh).map(m => m.dist))));
        far = Math.max(1, ...moved.concat(fresh).map(m => m.dist));
        for (const { el, to } of moved) {
            if (!el) continue;
            this.sprites[to[1]][to[0]] = el;
            this.place(el, to[0], to[1]);
        }
        for (const { el, to } of fresh) {
            this.sprites[to[1]][to[0]] = el;
            this.place(el, to[0], to[1]);
        }
        await this.wait(this.reduceMotion.matches ? 0 : 130 + 55 * far + 40);
    }

    async animShuffle() {
        this.toast('動かせる手がないので、シャッフルしました');
        music.play('shuffle');
        this.buildBoard();
        $('gems').classList.add('shuffled');
        await this.wait(380);
        $('gems').classList.remove('shuffled');
    }

    // ---------- 入力 ----------

    cellAt(event) {
        const rect = $('board').getBoundingClientRect();
        const cell = rect.width / SIZE;
        const x = Math.floor((event.clientX - rect.left) / cell);
        const y = Math.floor((event.clientY - rect.top) / cell);
        return x >= 0 && x < SIZE && y >= 0 && y < SIZE ? { x, y } : null;
    }

    canPlay() {
        return !!this.game && !this.game.over && !this.busy && !this.paused && !$('screen-game').hidden && !document.querySelector('dialog[open]') && this.race?.canPlay() !== false;
    }

    clearSelection() {
        this.selected = null;
        this.renderSelection();
    }

    renderSelection() {
        document.querySelectorAll('.gem.selected').forEach(el => el.classList.remove('selected'));
        if (this.selected) this.sprites[this.selected.y]?.[this.selected.x]?.classList.add('selected');
    }

    clearHint() {
        clearTimeout(this.hintTimer);
        document.querySelectorAll('.gem.hint').forEach(el => el.classList.remove('hint'));
    }

    showHint() {
        if (!this.canPlay() || this.isOnline) return;
        this.startClock();
        const move = suggest(this.game);
        if (!move) return;
        this.clearHint();
        this.sprites[move.y1][move.x1]?.classList.add('hint');
        this.sprites[move.y2][move.x2]?.classList.add('hint');
        this.hintTimer = setTimeout(() => this.clearHint(), HINT_MS);
        music.play('select', { volume: 0.5 });
    }

    startClock() {
        if (this.game?.mode === 'time' && !this.clockRunning) this.clockRunning = true;
    }

    onBoardDown(event) {
        if (!this.canPlay() || event.button > 0) return;
        const cell = this.cellAt(event);
        if (!cell) return;
        event.preventDefault();
        try { $('board').setPointerCapture(event.pointerId); } catch { /* 取れなくても遊べる */ }
        this.startClock();
        this.clearHint();
        const sel = this.selected;
        if (sel && Math.abs(sel.x - cell.x) + Math.abs(sel.y - cell.y) === 1) {
            this.drag = null;
            this.move(sel.x, sel.y, cell.x, cell.y);
            return;
        }
        if (sel && sel.x === cell.x && sel.y === cell.y) {
            this.clearSelection();
            this.drag = { ...cell, px: event.clientX, py: event.clientY, id: event.pointerId, was: true };
            return;
        }
        this.selected = cell;
        this.renderSelection();
        music.play('select', { volume: 0.4 });
        this.drag = { ...cell, px: event.clientX, py: event.clientY, id: event.pointerId };
    }

    onBoardMove(event) {
        const drag = this.drag;
        if (!drag || event.pointerId !== drag.id || !this.canPlay()) return;
        const dx = event.clientX - drag.px;
        const dy = event.clientY - drag.py;
        const need = (this.cell ?? 40) * SWIPE_RATIO;
        if (Math.abs(dx) < need && Math.abs(dy) < need) return;
        const horizontal = Math.abs(dx) > Math.abs(dy);
        const tx = drag.x + (horizontal ? Math.sign(dx) : 0);
        const ty = drag.y + (horizontal ? 0 : Math.sign(dy));
        this.drag = null;
        if (tx < 0 || tx >= SIZE || ty < 0 || ty >= SIZE) return;
        this.move(drag.x, drag.y, tx, ty);
    }

    onBoardUp(event) {
        if (this.drag && event.pointerId === this.drag.id) this.drag = null;
    }

    // 入れ替えを 1 手指して、動きを見せる
    async move(x1, y1, x2, y2) {
        if (!this.canPlay()) return;
        const game = this.game;
        this.busy = true;
        this.clearHint();
        this.clearSelection();
        const token = this.token;
        const t = game.mode === 'time' ? Math.round(this.clock) : null;
        const result = applyCommand(game, { type: 'move', x1, y1, x2, y2, t });
        if (game.over) this.record();
        await this.animate(result.events);
        if (token !== this.token) return;
        this.syncBoard();
        this.updateHud();
        this.busy = false;
        if (result.ok) {
            this.saveResume();
            this.race?.changed(); // オンライン：記録を送る（30手を終えていれば確定する）
        }
        if (game.over) {
            this.clockRunning = false;
            if (game.mode === 'time') this.toast('タイムアップ！');
            this.finishSoon(600);
        } else if (game.mode === 'time' && this.clock >= TIME_LIMIT_MS) {
            this.timeUp();
        }
    }

    // ---------- 一時停止・ダイアログ ----------

    holdGame() {
        if (this.isOnline) return false; // オンラインは全員が同時に進むので、止められない
        if (!this.game || this.paused || $('screen-game').hidden || this.game.over) return false;
        this.paused = true;
        this.drag = null;
        this.saveResume();
        return true;
    }

    pause(note = '') {
        if (this.holdGame()) this.openMenu(note);
    }

    resume() {
        if (!this.game || !this.paused) return;
        this.paused = false;
        this.last = performance.now();
        if (this.game.mode === 'time' && this.clock > 0) this.clockRunning = true;
    }

    openMenu(note = '') {
        $('pause-note').textContent = note;
        this.renderLog();
        this.openDialog($('menu-dialog'));
    }

    openDialog(dialog) {
        if (dialog.open) return;
        try { dialog.showModal(); } catch { dialog.setAttribute('open', ''); }
        dialog.querySelector('h2')?.focus();
    }

    goHome() {
        if (this.isOnline && this.onlineLeave) { this.onlineLeave(); return; }
        this.saveResume();
        this.showTitle();
    }

    // needed のときは、2回押して初めて run する。1回目はボタンの文を label に変える
    confirmTwice(button, event, needed, label, run) {
        if (needed && this.armed?.button !== button) {
            this.disarm();
            this.armed = { button, text: button.textContent, guardUntil: performance.now() + CONFIRM_GUARD_MS, timer: setTimeout(() => this.disarm(), CONFIRM_MS) };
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
        armed.button.textContent = armed.text;
        this.armed = null;
    }

    bind() {
        const board = $('board');
        board.addEventListener('pointerdown', (e) => this.onBoardDown(e));
        board.addEventListener('pointermove', (e) => this.onBoardMove(e));
        board.addEventListener('pointerup', (e) => this.onBoardUp(e));
        board.addEventListener('pointercancel', (e) => this.onBoardUp(e));
        board.addEventListener('contextmenu', (e) => e.preventDefault());
        window.addEventListener('resize', () => this.resize());
        window.addEventListener('orientationchange', () => setTimeout(() => this.resize(), 200));
        if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => this.resize()).observe($('field'));

        // 画面を離れたら、自動で一時停止する
        document.addEventListener('visibilitychange', () => { if (document.hidden) this.pause('画面を離れたので、一時停止しました'); });
        window.addEventListener('blur', () => this.pause('画面を離れたので、一時停止しました'));
        window.addEventListener('pagehide', () => this.pause());

        document.querySelectorAll('.mode-btn').forEach(b => b.addEventListener('click', () => this.setSetting('mode', b.dataset.mode)));
        // 途中の対局（1手でも指している）があるときは、2回押して新しく始める（保存は全モードで1つ）
        $('start').addEventListener('click', (e) => this.confirmTwice($('start'), e, Boolean(normalizeResume(load('resume'))?.log.length), 'やめて新しく？', () => {
            saveResume('resume', null);
            this.startGame();
        }));
        $('continue').addEventListener('click', () => this.resumeSaved());
        $('again').addEventListener('click', () => { $('result').close(); this.startGame({ mode: this.game.mode, stage: this.game.stage }); });
        $('next-stage').addEventListener('click', () => {
            const stage = Math.min(STAGE_COUNT, this.game.stage + 1);
            $('result').close();
            this.settings = normalizeSettings({ mode: 'mission', stage });
            save('settings', this.settings);
            this.startGame({ mode: 'mission', stage });
        });
        $('result-home').addEventListener('click', () => { $('result').close(); this.showTitle(); });
        $('hint').addEventListener('click', () => this.showHint());
        $('pause').addEventListener('click', () => this.pause());
        $('resume-game').addEventListener('click', () => $('menu-dialog').close());
        $('new-game').addEventListener('click', (e) => this.confirmTwice($('new-game'), e, Boolean(this.game && !this.game.over && this.game.log.length), 'やめて新しく？', () => {
            this.menuAction = 'new';
            $('menu-dialog').close();
        }));
        $('menu-dialog').addEventListener('close', () => {
            this.disarm();
            const action = this.menuAction;
            this.menuAction = null;
            if (action === 'new' && this.game) this.startGame({ mode: this.game.mode, stage: this.game.stage });
            else this.resume();
        });
        $('home').addEventListener('click', () => this.goHome());

        const openHelp = () => {
            this.disarm();
            this.openDialog($('help'));
        };
        $('open-help-title').addEventListener('click', openHelp);
        $('open-help-game').addEventListener('click', () => { this.holdGame(); openHelp(); });
        $('help').addEventListener('click', (e) => { if (e.target.closest('.close')) $('help').close(); });
        $('help').addEventListener('close', () => { if (!$('screen-game').hidden && this.paused) this.openMenu(); });
    }
}

export { MODES };
