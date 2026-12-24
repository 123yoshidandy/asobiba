/**
 * 画面の流れ（タイトル・ゲーム・一時停止・結果）と、入力・描画のループ
 *
 * 時間は、60 分の 1 秒の「フレーム」で game を進める。描画の速さ（requestAnimationFrame）には依存せず、
 * 足りなかった分は、次のフレームで続けて進める（1 回に進めるフレームの数には上限がある）
 * 入力：
 *   スマホ      「ボタン」（画面の下）か「スワイプ」（盤をなぞる。gesture.js）をタイトルで選ぶ
 * オンライン（同じシードで 2 分間の得点を競う）：配られたシードのゲームを beginOnline で出す。時間は、始まってから終わるまでの間だけ進める（race.canPlay()）
 *   一時停止・成績・最高記録は使わない。1 フレームごとに race.changed()（記録は race が差分で送る）。結果は対戦の終わりに順位の窓で出す
 */

import { FPS, MODES, MODE_IDS, SPRINT_LINES, ULTRA_FRAMES, MAX_LEVEL, applyCommand, createGame, normalizeMode, step, summary, variantKey, variantLabel } from './game.js';
import { createRepeater } from './das.js';
import { createSwipe } from './gesture.js';
import { CELL, COLORS, geoOf, drawBoard, drawPlayfield, sceneOf, isStill } from './render.js';
import { renderHelpPictures } from './help-pictures.js';
import { createSeed } from './random.js';
import { bestText, formatClock, formatFrames, formatScore, normalizeStats, recordGame, resultTitle } from './stats.js';
import { load, save } from './storage.js';
import { music, playSong, songForLevel } from './music.js';
import { recordResult } from './netplay/user-stats.js';

const GAME = 'falling-blocks';
const DT = 1 / FPS;
const MAX_STEPS_PER_FRAME = 6;
const MAX_LOG = 60;
const RESUME_SECONDS = 2;      // 一時停止から戻るとき、動き出すまでの数え
const RESULT_DELAY_MS = 700;   // 終わってから、結果を出すまで（最後の盤を見せる）

const $ = (id) => document.getElementById(id);

export const normalizeSettings = (raw) => ({
    mode: normalizeMode(raw?.mode),
    touch: raw?.touch === 'swipe' ? 'swipe' : 'buttons',
    // 遊び方（選んだときだけ持つ）
    ...(raw?.penta === true ? { penta: true } : {}),
    ...(raw?.invisible === true ? { invisible: true } : {})
});

// タイトルの絵（積み上がった盤の飾り。文字は種類）
const ART_ROWS = ['..........', '...I......', '.Z.I.TT.SS', 'ZZ.I..TSS.', 'JZ.IOO.LLL', 'JJJLOO.LJL'];

export default class UI {
    constructor() {
        this.settings = normalizeSettings(load('settings'));
        this.stats = normalizeStats(load('stats'));
        this.game = null;
        this.paused = false;
        this.resumeLeft = 0;            // 再開の数えの残り（秒）。この間はゲームを進めない
        this.resultShown = false;
        this.endedAt = 0;
        this.started = 0;
        this.inRace = false;            // オンラインの対戦中（beginOnline〜endOnline）
        this.race = null;               // オンラインの進め方（solo-race-kit の SoloRaceSession。online.js が渡す）
        this.onlineLeave = null;        // オンラインの対戦中の「ホーム」（online.js が決める。確認してから部屋を出る）
        this.rep = createRepeater();
        this.swipe = createSwipe({ cell: CELL });
        this.padPointers = new Map();   // pointerId → 動作
        this.swipePointer = null;
        this.flash = [];               // [{ y, k }]
        this.shake = 0;
        this.acc = 0;
        this.last = 0;
        this.logLines = [];
        this.shown = {};
        this.lastCount = 0;
        this.reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
        this.canvas = $('board');
        this.ctx = this.canvas.getContext('2d');
        this.view = { scale: 1, dpr: 1 };
        this.raf = 0;
        this.bind();
        this.applySettings();
    }

    // ---------- 設定（モード・スマホの操作） ----------

    applySettings() {
        const { mode, touch } = this.settings;
        document.querySelectorAll('.mode-btn').forEach(b => b.setAttribute('aria-checked', String(b.dataset.mode === mode)));
        document.querySelectorAll('.touch-btn').forEach(b => b.setAttribute('aria-checked', String(b.dataset.touch === touch)));
        document.querySelectorAll('.variant-btn').forEach(b => b.setAttribute('aria-pressed', String(Boolean(this.settings[b.dataset.variant]))));
        const notes = [MODES[mode].note];
        if (this.settings.penta) notes.push('5マス：盤は12列');
        if (this.settings.invisible) notes.push('固まると2秒で見えなくなる');
        $('mode-note').textContent = notes.join('。');
        $('pad').dataset.touch = touch;
        this.renderRecord();
        if (this.game) this.resize();
    }

    setSetting(name, value) {
        this.settings = normalizeSettings({ ...this.settings, [name]: value });
        save('settings', this.settings);
        this.applySettings();
    }

    // ---------- 画面 ----------

    showScreen(name) {
        $('screen-title').hidden = name !== 'title';
        $('screen-game').hidden = name !== 'game';
    }

    showTitle() {
        this.stopLoop();
        this.game = null;
        this.releaseInputs();
        this.showScreen('title');
        this.renderRecord();
        this.drawTitleArt();
        renderHelpPictures($('help'));
        playSong('calm');
    }

    renderRecord() {
        $('record').textContent = bestText(this.stats, this.settings.mode, this.settings);
    }

    drawTitleArt() {
        const canvas = $('title-art');
        const cell = 22;
        const width = 10 * cell + 20;
        const height = 8 * cell + 20;
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = width * ratio;
        canvas.height = height * ratio;
        canvas.style.width = `${width}px`;
        canvas.style.height = `${height}px`;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.scale(ratio, ratio);
        ctx.fillStyle = COLORS.bg;
        ctx.fillRect(0, 0, width, height);
        const letters = { I: 1, O: 2, T: 3, S: 4, Z: 5, J: 6, L: 7 };
        const board = Array.from({ length: 8 }, (_, y) => (y < 2 ? new Array(10).fill(0) : ART_ROWS[y - 2].split('').map(ch => letters[ch] ?? 0)));
        drawPlayfield(ctx, {
            x: 10, y: 10, cell, rows: 8, top: 0, board,
            piece: { type: 'T', rot: 2, x: 6, y: 0 },
            ghost: { type: 'T', rot: 2, x: 6, y: 3 }
        });
    }

    // ---------- ゲームの始まり・終わり ----------

    startGame() {
        const seed = createSeed();
        this.inRace = false;
        const { mode, penta, invisible } = this.settings;
        this.enter(createGame(seed, mode, { penta, invisible }));
        this.addLog(`${MODES[mode].label}${this.variantSuffix(this.settings)}を始めた`);
    }

    variantSuffix(flags) {
        const label = variantLabel(flags);
        return label ? `（${label}）` : '';
    }

    // オンライン：配られたシードのゲームを出す（成績・記録には数えない。記録は race が送る）。再読み込みで続くときは、進んだ局面で来る
    beginOnline(game, race) {
        this.race = race;
        this.inRace = true;
        this.enter(game);
        this.resultShown = true;   // 結果は、対戦の終わりに順位の窓で出す
        this.addLog(`オンライン対戦（2分アタック）${this.variantSuffix(game)}`);
    }

    // オンラインの部屋を出た
    endOnline() {
        this.race = null;
        this.inRace = false;
        this.showTitle();
    }

    closeDialogs() {
        document.querySelectorAll('dialog[open]').forEach(d => d.close()); // 競争の順位の窓も含めて閉じる
    }

    enter(game) {
        this.game = game;
        this.game.emit = (event) => this.onEvent(event);
        this.started = Date.now();
        this.paused = false;
        this.resumeLeft = 0;            // 再開の数えの残り（秒）。この間はゲームを進めない
        this.resultShown = false;
        this.outcome = null;            // 終わったゲームの結果（record が入れる）
        this.endedAt = 0;
        this.logLines = [];
        this.flash = [];
        this.shake = 0;
        this.drawnStill = false;
        this.shown = {};
        this.lastCount = 0;
        this.releaseInputs();
        this.acc = 0;
        this.showScreen('game');
        $('pause').hidden = this.inRace;   // オンラインでは止められない（時間は、サーバーの時計で進む）
        $('open-help-game').hidden = this.inRace;   // 遊び方は盤を隠すので、対戦中は開けない
        this.closeDialogs();
        this.resize();
        this.updateHud();
        playSong('calm');
        this.startLoop();
    }

    // 終わった時点で記録する（結果の窓を出す前に、ホームに戻ったり閉じたりしても残る）
    record() {
        if (this.outcome) return;
        const game = this.game;
        const result = summary(game);
        const { best } = recordGame(this.stats, result);
        save('stats', this.stats);
        const outcome = result.mode === 'sprint' ? (result.cleared ? 'win' : 'loss') : null;
        const variant = variantKey(result);
        recordResult({ game: GAME, id: `${GAME}-${game.seed}-${result.mode}${variant ? `-${variant}` : ''}-${this.started}`, outcome });
        this.outcome = { result, best };
    }

    finish() {
        this.record();
        this.resultShown = true;
        const { result, best } = this.outcome;
        this.releaseInputs();

        const title = resultTitle(result, best);
        const toppedOut = result.mode === 'ultra' && result.reason !== 'time';
        let main;
        let rows;
        const common = [['プレイ時間', formatFrames(result.frames)], ['ブロック', `${result.pieces} 個`], ['最大のコンボ', `${Math.max(0, result.maxCombo)} 回`], result.penta ? ['5 列消し', `${result.clears[5]} 回`] : ['4 列消し', `${result.clears[4]} 回`]];
        if (result.mode === 'sprint') {
            main = result.cleared ? formatFrames(result.frames) : `${result.lines} 列`;
            rows = [['得点', formatScore(result.score)], ['レベル', `${result.level}`], ...common.slice(1)];
        } else if (result.mode === 'ultra') {
            main = `${formatScore(result.score)} 点`;
            rows = [['消した列', `${result.lines} 列`], ['レベル', `${result.level}`], ...(toppedOut ? common : common.slice(1))];
        } else {
            main = `${formatScore(result.score)} 点`;
            rows = [['消した列', `${result.lines} 列`], ['レベル', `${result.level}`], ...common];
        }
        music.play(result.mode === 'sprint' ? (result.cleared ? 'win' : 'lose') : (best ? 'win' : toppedOut ? 'lose' : 'notify'));
        $('result-title').textContent = title;
        $('result-mode').textContent = MODES[result.mode].label + this.variantSuffix(result);
        $('result-main').textContent = main;
        $('result-list').innerHTML = rows.map(([name, value]) => `<dt>${name}</dt><dd>${value}</dd>`).join('');
        const bestLine = $('result-best');
        bestLine.hidden = false;
        bestLine.textContent = best ? '記録を更新しました' : bestText(this.stats, result.mode, result);
        this.openDialog($('result'));
    }

    // ---------- ループ ----------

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

    // 1 フレーム分の進め方（長押しの連続移動 → ゲームの 1 フレーム）
    tick() {
        const game = this.game;
        if (this.inRace && !this.race?.canPlay()) return;   // オンライン：始まる前と、確定したあとは進めない
        if (game.phase === 'play') {
            const dir = this.rep.step();
            if (dir) applyCommand(game, { type: 'move', dir });
        }
        step(game);
        const count = Math.ceil(game.countdown / FPS);
        if (game.phase === 'countdown' && count !== this.lastCount) {
            this.lastCount = count;
            if (count > 0) music.play('select');
        }
        if (this.inRace) this.race?.changed();
    }

    frame(now) {
        const game = this.game;
        if (!game) return;
        const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
        this.last = now;
        const running = game.phase === 'countdown' || game.phase === 'play';
        if (!this.paused && this.resumeLeft > 0) {
            this.countResume(dt);
        } else if (!this.paused && running) {
            this.acc += dt;
            let steps = 0;
            while (this.acc >= DT && steps < MAX_STEPS_PER_FRAME && (game.phase === 'countdown' || game.phase === 'play')) {
                this.tick();
                this.acc -= DT;
                steps++;
            }
            if (steps >= MAX_STEPS_PER_FRAME) this.acc = 0;
        }
        this.decay(dt);
        // 一時停止中と終わったあとは、光りなどが消えたら描き直さない（電池を使わない）
        const still = isStill({ paused: this.paused, phase: game.phase, shake: this.shake, flash: this.flash });
        if (!still || !this.drawnStill) this.render();
        this.drawnStill = still;
        this.updateHud();
        if (this.inRace && (game.phase === 'over' || game.phase === 'done') && !this.endedAt) {
            this.endedAt = now;   // オンライン：結果は順位の窓で出す。ここでは終わったことだけ知らせる
            music.play(game.phase === 'done' ? 'win' : 'lose');
            this.toast('終わりました。ほかの人を待っています');
        }
        if ((game.phase === 'over' || game.phase === 'done') && !this.resultShown) {
            this.record();
            if (!this.endedAt) this.endedAt = now;
            else if (now - this.endedAt > RESULT_DELAY_MS) this.finish();
        }
    }

    decay(dt) {
        for (const item of this.flash) item.k = Math.max(0, item.k - dt * 3.5);
        this.flash = this.flash.filter(item => item.k > 0);
        this.shake = Math.max(0, this.shake - dt * 30);
    }

    // ---------- 描画・表示 ----------

    resize() {
        const field = $('field');
        const rect = field.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const geo = geoOf(this.game?.cols);
        const scale = Math.min((rect.width - 4) / geo.W, (rect.height - 4) / geo.H);
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        this.view = { scale, dpr };
        this.canvas.style.width = `${Math.floor(geo.W * scale)}px`;
        this.canvas.style.height = `${Math.floor(geo.H * scale)}px`;
        this.canvas.width = Math.floor(geo.W * scale * dpr);
        this.canvas.height = Math.floor(geo.H * scale * dpr);
        this.swipe.setCell(CELL * scale);
        this.drawnStill = false;   // 大きさを変えると消えるので、描き直す
    }

    render() {
        const { ctx, game } = this;
        if (!ctx || !game) return;
        const k = this.canvas.width / geoOf(game.cols).W;
        ctx.setTransform(k, 0, 0, k, 0, 0);
        if (this.shake > 0 && !this.reduceMotion.matches) {
            ctx.translate((Math.random() - 0.5) * this.shake * 0.5, (Math.random() - 0.5) * this.shake * 0.5);
        }
        const flash = this.reduceMotion.matches ? [] : this.flash;
        const scene = sceneOf(game, { flash });
        if (this.resumeLeft > 0) scene.banner = String(Math.ceil(this.resumeLeft));
        drawBoard(ctx, scene);
    }

    setText(id, text) {
        if (this.shown[id] === text) return;
        this.shown[id] = text;
        $(id).textContent = text;
    }

    updateHud() {
        const game = this.game;
        if (!game) return;
        this.setText('score', formatScore(game.score));
        this.setText('level', `Lv ${game.level}`);
        if (game.mode === 'sprint') {
            this.setText('lines', `${Math.min(game.lines, SPRINT_LINES)}/${SPRINT_LINES}列`);
            this.setText('clock', formatFrames(game.t));
        } else if (game.mode === 'ultra') {
            this.setText('lines', `${game.lines}列`);
            this.setText('clock', `残${formatClock(Math.ceil((ULTRA_FRAMES - game.t) / FPS) * FPS)}`);
        } else {
            this.setText('lines', `${game.lines}列`);
            this.setText('clock', formatClock(game.t));
        }
    }

    toast(text) {
        const el = $('toast');
        el.textContent = text;
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 1500);
    }

    addLog(text) {
        this.logLines.push(text);
        if (this.logLines.length > MAX_LOG) this.logLines.shift();
    }

    renderLog() {
        $('log').innerHTML = [...this.logLines].reverse().map(line => `<li>${line}</li>`).join('');
    }

    // ---------- ゲームのできごと（音・光り・履歴） ----------

    onEvent(event) {
        switch (event.type) {
            case 'start':
                music.play('turn');
                break;
            case 'rotate':
                music.play('select', { volume: 0.5 });
                break;
            case 'hard':
                this.hardNow = true;
                music.play('drop');
                this.shake = Math.max(this.shake, 3 + Math.min(event.rows, 12) * 0.3);
                break;
            case 'lock':
                if (!this.hardNow) music.play('place', { volume: 0.6 });
                this.hardNow = false;
                break;
            case 'hold':
                music.play('select');
                break;
            case 'clear': {
                for (const y of event.rows) this.flash.push({ y, k: 1 });
                const names = ['', '1 列', '2 列', '3 列', '4 列', '5 列'];
                if (event.count >= 4) {
                    music.play('quad');
                    this.shake = 10;
                    this.toast(`${event.count} 列消し！ +${formatScore(event.gained)}`);
                } else {
                    music.play('gain');
                    if (event.combo > 0) this.toast(`コンボ ${event.combo}`);
                }
                this.addLog(`${names[event.count]}を消した（+${formatScore(event.gained)}${event.combo > 0 ? `・コンボ ${event.combo}` : ''}）`);
                break;
            }
            case 'level':
                music.play('notify', { delay: 0.25 });
                this.toast(`レベル ${event.level}${event.level >= MAX_LEVEL ? '（最高）' : ''}`);
                this.addLog(`レベル ${event.level} になった`);
                playSong(songForLevel(event.level));
                break;
            case 'over':
                this.shake = 12;
                this.addLog(event.reason === 'lockout' ? '出口の中で固まって、終わった' : '出口がふさがれて、終わった');
                break;
            case 'done':
                this.addLog(event.reason === 'goal' ? `${SPRINT_LINES} 列を消した` : '2 分が経った');
                break;
            default:
        }
    }

    // ---------- 入力 ----------

    command(command) {
        const game = this.game;
        if (!game || this.paused || this.resumeLeft > 0 || game.phase !== 'play') return false;
        if (this.inRace && !this.race?.canPlay()) return false;
        const ok = applyCommand(game, command);
        if (!ok && command.type === 'hold') music.play('error', { volume: 0.7 });
        return ok;
    }

    releaseInputs() {
        this.rep.clear();
        for (const role of this.padPointers.values()) if (role === 'soft') this.command({ type: 'soft', down: false });
        this.padPointers.clear();
        for (const command of this.swipe.cancel()) this.command(command);
        this.swipePointer = null;
        if (this.game && this.game.phase === 'play') applyCommand(this.game, { type: 'soft', down: false });
        document.querySelectorAll('.pad-btn.down').forEach(b => b.classList.remove('down'));
    }

    gameActive() {
        return !$('screen-game').hidden && this.game && !this.paused && !document.querySelector('dialog[open]');
    }

    // ボタンの動作（押した瞬間）
    padDown(act) {
        switch (act) {
            case 'left': this.rep.press(-1); break;
            case 'right': this.rep.press(1); break;
            case 'soft': this.command({ type: 'soft', down: true }); break;
            case 'hard': this.command({ type: 'hard' }); break;
            case 'cw': this.command({ type: 'rotate', dir: 1 }); break;
            case 'ccw': this.command({ type: 'rotate', dir: -1 }); break;
            case 'hold': this.command({ type: 'hold' }); break;
            default:
        }
    }

    padUp(act) {
        if (act === 'left') this.rep.release(-1);
        else if (act === 'right') this.rep.release(1);
        else if (act === 'soft') this.command({ type: 'soft', down: false });
    }

    onPadDown(event) {
        const button = event.target.closest('.pad-btn');
        if (!button || !this.gameActive() || event.button > 0) return;
        const act = button.dataset.act;
        this.padPointers.set(event.pointerId, act);
        button.classList.add('down');
        try { button.setPointerCapture(event.pointerId); } catch { /* 取れなくても遊べる */ }
        this.padDown(act);
        event.preventDefault();
    }

    onPadUp(event) {
        const act = this.padPointers.get(event.pointerId);
        if (!act) return;
        this.padPointers.delete(event.pointerId);
        event.target.closest?.('.pad-btn')?.classList.remove('down');
        this.padUp(act);
    }

    onFieldDown(event) {
        if (this.settings.touch !== 'swipe' || !this.gameActive() || event.button > 0 || this.swipePointer !== null) return;
        this.swipePointer = event.pointerId;
        try { $('field').setPointerCapture(event.pointerId); } catch { /* 取れなくても遊べる */ }
        this.swipe.down(event.clientX, event.clientY, event.timeStamp);
        event.preventDefault();
    }

    onFieldMove(event) {
        if (event.pointerId !== this.swipePointer) return;
        for (const command of this.swipe.move(event.clientX, event.clientY, event.timeStamp)) this.command(command);
    }

    onFieldUp(event) {
        if (event.pointerId !== this.swipePointer) return;
        this.swipePointer = null;
        const commands = event.type === 'pointercancel' ? this.swipe.cancel() : this.swipe.up(event.clientX, event.clientY, event.timeStamp);
        for (const command of commands) this.command(command);
    }

    // ---------- 一時停止・ダイアログ ----------

    // 一時停止にする（ダイアログは出さない）
    holdGame() {
        const game = this.game;
        if (!game || this.inRace || this.paused || $('screen-game').hidden || (game.phase !== 'play' && game.phase !== 'countdown')) return false;
        this.paused = true;
        this.releaseInputs();
        return true;
    }

    pause(note = '') {
        if (this.holdGame()) this.openMenu(note);
    }

    resume() {
        if (!this.game || !this.paused) return;
        this.paused = false;
        this.last = performance.now();
        this.acc = 0;
        // 落ちているブロックに目と指を戻す間を作る。ゲームは進めないので、記録には影響しない
        const { phase, countdown } = this.game;
        if (phase === 'play' || (phase === 'countdown' && countdown < RESUME_SECONDS * FPS)) {
            this.resumeLeft = RESUME_SECONDS;
            music.play('select');
        }
    }

    countResume(dt) {
        const before = Math.ceil(this.resumeLeft);
        this.resumeLeft = Math.max(0, this.resumeLeft - dt);
        const after = Math.ceil(this.resumeLeft);
        if (after > 0 && after !== before) music.play('select');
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

    bind() {
        const field = $('field');
        field.addEventListener('pointerdown', (e) => this.onFieldDown(e));
        field.addEventListener('pointermove', (e) => this.onFieldMove(e));
        field.addEventListener('pointerup', (e) => this.onFieldUp(e));
        field.addEventListener('pointercancel', (e) => this.onFieldUp(e));
        field.addEventListener('contextmenu', (e) => e.preventDefault());
        const pad = $('pad');
        pad.addEventListener('pointerdown', (e) => this.onPadDown(e));
        pad.addEventListener('pointerup', (e) => this.onPadUp(e));
        pad.addEventListener('pointercancel', (e) => this.onPadUp(e));
        pad.addEventListener('lostpointercapture', (e) => this.onPadUp(e));
        pad.addEventListener('contextmenu', (e) => e.preventDefault());
        window.addEventListener('resize', () => this.resize());
        window.addEventListener('orientationchange', () => setTimeout(() => this.resize(), 200));

        // 画面を離れたら、自動で一時停止する
        document.addEventListener('visibilitychange', () => { if (document.hidden) this.pause('画面を離れたので、一時停止しました'); });
        window.addEventListener('blur', () => this.pause('画面を離れたので、一時停止しました'));
        window.addEventListener('pagehide', () => this.pause());

        document.querySelectorAll('.mode-btn').forEach(b => b.addEventListener('click', () => this.setSetting('mode', b.dataset.mode)));
        document.querySelectorAll('.touch-btn').forEach(b => b.addEventListener('click', () => this.setSetting('touch', b.dataset.touch)));
        document.querySelectorAll('.variant-btn').forEach(b => b.addEventListener('click', () => this.setSetting(b.dataset.variant, !this.settings[b.dataset.variant])));
        $('start').addEventListener('click', () => this.startGame());
        $('again').addEventListener('click', () => { $('result').close(); this.startGame(); });
        $('result-home').addEventListener('click', () => { $('result').close(); this.showTitle(); });
        $('pause').addEventListener('click', () => this.pause());
        $('resume-game').addEventListener('click', () => $('menu-dialog').close());
        $('new-game').addEventListener('click', () => { this.menuAction = 'new'; $('menu-dialog').close(); });
        $('menu-dialog').addEventListener('close', () => {
            const action = this.menuAction;
            this.menuAction = null;
            if (action === 'new') this.startGame();
            else this.resume();
        });
        $('home').addEventListener('click', () => {
            if (this.inRace && this.onlineLeave) {
                this.onlineLeave();
                return;
            }
            const g = this.game;
            if (!g || g.phase === 'over' || g.phase === 'done' || (g.phase === 'countdown')) {
                this.showTitle(); // まだ何も始まっていないときと、終わったあとは、確かめずに戻る
                return;
            }
            this.holdGame();
            this.openDialog($('leave-dialog'));
        });
        $('leave-yes').addEventListener('click', () => { $('leave-dialog').close(); this.showTitle(); });
        $('leave-no').addEventListener('click', () => $('leave-dialog').close());
        $('leave-dialog').addEventListener('close', () => { if (!$('screen-game').hidden) this.openMenu(); });

        const openHelp = () => this.openDialog($('help'));
        $('open-help-title').addEventListener('click', openHelp);
        $('open-help-game').addEventListener('click', () => { this.holdGame(); openHelp(); });
        $('help').addEventListener('click', (e) => { if (e.target.closest('.close')) $('help').close(); });
        $('help').addEventListener('close', () => { if (!$('screen-game').hidden && this.paused) this.openMenu(); });
    }
}

export { MODE_IDS };
