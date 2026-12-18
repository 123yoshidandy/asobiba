/**
 * 画面の流れ（タイトル・ゲーム・一時停止・結果）と、入力・描画のループ
 *
 * 時間は、60 分の 1 秒の「フレーム」で game を進める。描画の速さ（requestAnimationFrame）には依存せず、
 * 足りなかった分は、次のフレームで続けて進める（1 回に進めるフレームの数には上限がある）
 * 入力：
 *   パドル      マウスの位置・タッチのドラッグ（指の位置に追従）・キーボードの ← →（A・D）
 *   打ち出す    タップ（マウスのクリック）・Space・Enter
 *   一時停止    P（手を止めたり、ほかの画面に切り替えたりしても、自動で止まる）
 * オンライン（同じシードで制限時間のあいだの得点を競う）：配られたシードのゲームを beginOnline で出す。時間は、始まってから終わるまでの間だけ進める（race.canPlay()）
 *   一時停止・成績・最高得点は使わない。1 フレームごとに race.changed()（記録は race が差分で送る）。結果は対戦の終わりに順位の窓で出す
 */

import {
    DIFFICULTIES, DIFFICULTY_IDS, FH, FPS, FW, ITEMS, STAGES, applyCommand, createGame, normalizeDifficulty, step, summary
} from './game.js';
import { ALL_LEVELS, LEVELS, normalizeStage } from './levels.js';
import { createKeyDirection, directionOfKey } from './keys.js';
import { createTap, toFieldX } from './gesture.js';
import { COLORS, drawBall, drawBrick, drawGame, drawPaddle, sceneOf } from './render.js';
import { renderHelpPictures } from './help-pictures.js';
import { createSeed } from './random.js';
import { bestText, formatClock, formatScore, normalizeStats, recordGame, unlockedStages } from './stats.js';
import { load, save } from './storage.js';
import { music, playSong, songForStage } from './music.js';
import { recordResult } from './netplay/user-stats.js';

const GAME = 'brick-breaker';
const DT = 1 / FPS;
const MAX_STEPS_PER_FRAME = 6;
const MAX_LOG = 60;
const RESULT_DELAY_MS = 900;   // 終わってから、結果を出すまで（最後の盤を見せる）

const $ = (id) => document.getElementById(id);

export const normalizeSettings = (raw) => ({
    difficulty: normalizeDifficulty(raw?.difficulty),
    stage: normalizeStage(raw?.stage)
});

// かけらの色（ブロックの文字から）
const DEBRIS = { r: '#ff6f61', o: '#ffa94d', y: '#ffe066', g: '#5fd68a', b: '#5aa9ff', p: '#b988f0', 2: '#cfd8e6', 3: '#ffd36b' };

export default class UI {
    constructor() {
        this.settings = normalizeSettings(load('settings'));
        this.stats = normalizeStats(load('stats'));
        this.game = null;
        this.paused = false;
        this.resultShown = false;
        this.endedAt = 0;
        this.started = 0;
        this.inRace = false;            // オンラインの対戦中（beginOnline〜endOnline）
        this.race = null;               // オンラインの進め方（solo-race-kit の SoloRaceSession。online.js が渡す）
        this.onlineLeave = null;        // オンラインの対戦中の「ホーム」（online.js が決める。確認してから部屋を出る）
        this.keys = createKeyDirection();
        this.tap = createTap();
        this.pointer = null;
        this.aimX = null;               // パドルを置きたい位置（盤の論理の x）。null は、まだ指定がない
        this.fx = { flash: [], particles: [], trail: true };
        this.shake = 0;
        this.acc = 0;
        this.last = 0;
        this.logLines = [];
        this.shown = {};
        this.noise = 1;                 // かけらの散らばり用の、決まった数列（Math.random を使わない）
        this.soundFrame = { wall: -9, brick: -9, paddle: -9 };
        this.lastCombo = 0;
        this.reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
        this.canvas = $('board');
        this.ctx = this.canvas.getContext('2d');
        this.view = { scale: 1, dpr: 1 };
        this.raf = 0;
        this.bind();
        this.applySettings();
    }

    // 見た目だけの、決まった順の数（0〜1）
    rnd() {
        this.noise = (Math.imul(this.noise, 1664525) + 1013904223) >>> 0;
        return this.noise / 4294967296;
    }

    // ---------- 設定（難しさ・始めるステージ） ----------

    applySettings() {
        const { difficulty } = this.settings;
        const open = unlockedStages(this.stats, difficulty);
        this.settings.stage = Math.min(this.settings.stage, open);
        document.querySelectorAll('.diff-btn').forEach(b => b.setAttribute('aria-checked', String(b.dataset.diff === difficulty)));
        $('diff-note').textContent = DIFFICULTIES[difficulty].note;
        $('stage-value').textContent = `ステージ ${this.settings.stage}`;
        $('stage-name').textContent = LEVELS[this.settings.stage - 1].name;
        $('stage-prev').disabled = this.settings.stage <= 1;
        $('stage-next').disabled = this.settings.stage >= open;
        this.renderRecord();
        if (this.game) this.resize();
    }

    setSetting(name, value) {
        this.settings = normalizeSettings({ ...this.settings, [name]: value });
        save('settings', this.settings);
        this.applySettings();
    }

    stepStage(delta) {
        this.setSetting('stage', Math.min(unlockedStages(this.stats, this.settings.difficulty), Math.max(1, this.settings.stage + delta)));
    }

    // ---------- 画面 ----------

    showScreen(name) {
        $('screen-title').hidden = name !== 'title';
        $('screen-game').hidden = name !== 'game';
    }

    showTitle() {
        // 終わってから結果を出すまでの間（RESULT_DELAY_MS）に戻っても、その回の記録は残す
        if (this.game && (this.game.phase === 'over' || this.game.phase === 'won') && !this.resultShown) this.recordEnd();
        this.stopLoop();
        this.game = null;
        this.releaseInputs();
        this.showScreen('title');
        this.applySettings();
        this.drawTitleArt();
        renderHelpPictures($('help'));
        playSong('calm');
    }

    renderRecord() {
        $('record').textContent = bestText(this.stats, this.settings.difficulty);
    }

    // タイトルの絵：ブロックの壁と、飛んでいるボールと、パドル
    drawTitleArt() {
        const canvas = $('title-art');
        const width = 260;
        const height = 150;
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = width * ratio;
        canvas.height = height * ratio;
        canvas.style.width = `${width}px`;
        canvas.style.height = `${height}px`;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.scale(ratio, ratio);
        const gradient = ctx.createLinearGradient(0, 0, 0, height);
        gradient.addColorStop(0, COLORS.bg2);
        gradient.addColorStop(1, COLORS.bg);
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, width, height);
        const rows = ALL_LEVELS[5].rows;   // ハート
        const bw = 24;
        const bh = 12;
        const left = (width - 10 * bw) / 2;
        rows.forEach((text, r) => [...text].forEach((ch, c) => {
            if (ch === '.') return;
            const max = ch === '2' ? 2 : ch === '3' ? 3 : 1;
            drawBrick(ctx, left + c * bw, 10 + r * bh, bw, bh, { ch, hp: max, max, wall: ch === '#' });
        }));
        drawBall(ctx, 150, 104, 5, [-5, 6]);
        drawPaddle(ctx, 128, 128, 56);
    }

    // ---------- ゲームの始まり・終わり ----------

    startGame() {
        const seed = createSeed();
        this.inRace = false;
        this.enter(createGame(seed, this.settings.difficulty, { stage: this.settings.stage }));
        this.addLog(`${DIFFICULTIES[this.settings.difficulty].label}で、ステージ ${this.settings.stage} から始めた`);
    }

    // オンライン：配られたシードのゲームを出す（成績・最高得点には数えない。記録は race が送る）。再読み込みで続くときは、進んだ局面で来る
    beginOnline(game, race) {
        this.race = race;
        this.inRace = true;
        this.enter(game);
        this.resultShown = true;   // 結果は、対戦の終わりに順位の窓で出す
        this.addLog('オンライン対戦');
    }

    // オンラインの部屋を出た
    endOnline() {
        this.race = null;
        this.inRace = false;
        this.showTitle();
    }

    closeDialogs() {
        for (const id of ['menu-dialog', 'result', 'leave-dialog', 'help']) if ($(id).open) $(id).close();
    }

    enter(game) {
        this.game = game;
        this.game.emit = (event) => this.onEvent(event);
        this.started = Date.now();
        this.paused = false;
        this.resultShown = false;
        this.endedAt = 0;
        this.logLines = [];
        this.fx = { flash: [], particles: [], trail: !this.reduceMotion.matches };
        this.shake = 0;
        this.shown = {};
        this.lastCombo = 0;
        this.aimX = null;
        this.releaseInputs();
        this.acc = 0;
        this.showScreen('game');
        $('pause').hidden = this.inRace;   // オンラインでは止められない（時間は、サーバーの時計で進む）
        this.closeDialogs();
        this.resize();
        this.updateHud();
        playSong(songForStage(this.game.stage));
        this.startLoop();
    }

    // 終わった回を記録する（回数・最高得点・進んだステージ・戦績）。結果の窓を出さずに戻る場合にも使う
    recordEnd() {
        this.resultShown = true;
        const game = this.game;
        const result = summary(game);
        const { best } = recordGame(this.stats, result);
        save('stats', this.stats);
        recordResult({ game: GAME, id: `${GAME}-${game.seed}-${result.difficulty}-${this.started}`, outcome: result.won ? 'win' : null });
        return { result, best };
    }

    finish() {
        const { result, best } = this.recordEnd();
        this.releaseInputs();
        const won = result.won;
        $('result-title').textContent = won ? 'ぜんぶクリア！' : best ? '新記録！' : 'ゲームオーバー';
        $('result-sub').textContent = `${DIFFICULTIES[result.difficulty].label}・ステージ ${result.startStage} から`;
        $('result-main').textContent = `${formatScore(result.score)} 点`;
        const rows = [
            ['クリアしたステージ', `${result.reached} / ${STAGES}`],
            ['壊したブロック', `${result.broken} 個`],
            ['取ったアイテム', `${result.caught} 個`],
            ['最大のコンボ', `${result.maxCombo} 回`],
            ['遊んだ時間', formatClock(result.frames)]
        ];
        $('result-list').innerHTML = rows.map(([name, value]) => `<dt>${name}</dt><dd>${value}</dd>`).join('');
        const bestLine = $('result-best');
        bestLine.hidden = false;
        bestLine.textContent = best ? '最高得点を更新しました' : result.startStage > 1 ? 'ステージ 1 から始めた遊びだけが、最高得点になります' : bestText(this.stats, result.difficulty);
        music.play(won ? 'win' : 'lose');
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

    // 1 フレーム分の進め方（パドルの位置の指定 → ゲームの 1 フレーム）
    tick() {
        const game = this.game;
        if (this.inRace && !this.race?.canPlay()) return;   // オンライン：始まる前と、確定したあとは進めない
        if (this.aimX !== null) applyCommand(game, { type: 'aim', x: this.aimX });
        step(game);
        if (this.inRace) this.race?.changed();
    }

    frame(now) {
        const game = this.game;
        if (!game) return;
        const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
        this.last = now;
        const running = game.phase === 'serve' || game.phase === 'play' || game.phase === 'clear';
        if (!this.paused && running) {
            this.acc += dt;
            let steps = 0;
            while (this.acc >= DT && steps < MAX_STEPS_PER_FRAME && (game.phase === 'serve' || game.phase === 'play' || game.phase === 'clear')) {
                this.tick();
                this.acc -= DT;
                steps++;
            }
            if (steps >= MAX_STEPS_PER_FRAME) this.acc = 0;
        }
        this.decay(dt);
        this.render();
        this.updateHud();
        if (this.inRace && (game.phase === 'over' || game.phase === 'won') && !this.endedAt) {
            this.endedAt = now;   // オンライン：結果は順位の窓で出す。ここでは終わったことだけ知らせる
            music.play(game.phase === 'won' ? 'win' : 'lose');
            this.toast('終わりました。ほかの人を待っています');
        }
        if ((game.phase === 'over' || game.phase === 'won') && !this.resultShown) {
            if (!this.endedAt) this.endedAt = now;
            else if (now - this.endedAt > RESULT_DELAY_MS) this.finish();
        }
    }

    decay(dt) {
        for (const item of this.fx.flash) item.k = Math.max(0, item.k - dt * 5);
        this.fx.flash = this.fx.flash.filter(item => item.k > 0);
        for (const p of this.fx.particles) {
            p.x += p.dx * dt;
            p.y += p.dy * dt;
            p.dy += 520 * dt;
            p.k -= dt * 2.2;
        }
        this.fx.particles = this.fx.particles.filter(p => p.k > 0);
        this.shake = Math.max(0, this.shake - dt * 30);
    }

    // ---------- 描画・表示 ----------

    resize() {
        const field = $('field');
        const rect = field.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const scale = Math.min((rect.width - 4) / FW, (rect.height - 4) / FH);
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        this.view = { scale, dpr };
        this.canvas.style.width = `${Math.floor(FW * scale)}px`;
        this.canvas.style.height = `${Math.floor(FH * scale)}px`;
        this.canvas.width = Math.floor(FW * scale * dpr);
        this.canvas.height = Math.floor(FH * scale * dpr);
    }

    render() {
        const { ctx, game } = this;
        if (!ctx || !game) return;
        const k = this.canvas.width / FW;
        ctx.setTransform(k, 0, 0, k, 0, 0);
        if (this.shake > 0 && !this.reduceMotion.matches) {
            ctx.translate((this.rnd() - 0.5) * this.shake * 0.5, (this.rnd() - 0.5) * this.shake * 0.5);
        }
        const fx = this.reduceMotion.matches ? { flash: [], particles: [], trail: false } : this.fx;
        drawGame(ctx, sceneOf(game, fx));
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
        this.setText('stage', `ステージ ${game.stage}/${STAGES}`);
        this.setText('lives', `♥ ${game.lives}`);
    }

    toast(text) {
        const el = $('toast');
        el.textContent = text;
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 1400);
    }

    addLog(text) {
        this.logLines.push(text);
        if (this.logLines.length > MAX_LOG) this.logLines.shift();
    }

    renderLog() {
        $('log').innerHTML = [...this.logLines].reverse().map(line => `<li>${line}</li>`).join('');
    }

    // 同じフレームに同じ種類の音を重ねない
    playOnce(kind, name, options) {
        const frame = this.game?.frame ?? 0;
        if (frame - this.soundFrame[kind] < 2) return;
        this.soundFrame[kind] = frame;
        music.play(name, options);
    }

    burst(x, y, ch) {
        if (this.reduceMotion.matches) return;
        const color = DEBRIS[ch] ?? '#ffffff';
        for (let i = 0; i < 9; i++) {
            const angle = this.rnd() * Math.PI * 2;
            const speed = 40 + this.rnd() * 120;
            this.fx.particles.push({ x, y, dx: Math.cos(angle) * speed, dy: Math.sin(angle) * speed - 60, k: 0.7 + this.rnd() * 0.5, color });
        }
    }

    // ---------- ゲームのできごと（音・光り・履歴） ----------

    onEvent(event) {
        switch (event.type) {
            case 'launch':
                music.play('launch');
                break;
            case 'wall':
                this.playOnce('wall', 'wall');
                break;
            case 'paddle':
                this.playOnce('paddle', 'paddle');
                this.lastCombo = 0;
                break;
            case 'hit':
                this.fx.flash.push({ row: event.row, col: event.col, k: 1 });
                this.playOnce('brick', 'tough');
                break;
            case 'wallhit':
                this.playOnce('brick', 'clank');
                break;
            case 'break':
                this.burst(event.x, event.y, event.ch);
                this.playOnce('brick', `brick${Math.min(7, event.combo - 1)}`);
                if (event.multiplier > 1 && event.multiplier !== this.lastCombo) this.toast(`コンボ ×${event.multiplier}`);
                this.lastCombo = event.multiplier;
                break;
            case 'item':
                music.play(event.kind === 'life' ? 'gain' : 'item');
                this.toast(`${ITEMS[event.kind].label}：${ITEMS[event.kind].note}`);
                this.addLog(`アイテム「${ITEMS[event.kind].label}」を取った`);
                break;
            case 'split':
                music.play('split');
                break;
            case 'life-lost':
                this.shake = 10;
                music.play('miss');
                this.addLog(`ボールを落とした（ライフ ${event.lives}）`);
                break;
            case 'clear':
                music.play('stage');
                this.shake = 4;
                this.toast(`ステージクリア！ +${formatScore(event.bonus)}`);
                this.addLog(`ステージ ${event.stage} をクリアした（ボーナス ${formatScore(event.bonus)}）`);
                break;
            case 'stage':
                if (this.game && event.stage > 1 && this.game.frame > 0) {
                    this.addLog(`ステージ ${event.stage}「${LEVELS[event.stage - 1].name}」`);
                    playSong(songForStage(event.stage));
                }
                this.fx.flash = [];
                break;
            case 'over':
                this.addLog('ライフがなくなって、終わった');
                break;
            case 'won':
                this.addLog('ぜんぶのステージをクリアした');
                break;
            default:
        }
    }

    // ---------- 入力 ----------

    command(command) {
        const game = this.game;
        if (!game || this.paused) return false;
        if (this.inRace && !this.race?.canPlay()) return false;
        return applyCommand(game, command);
    }

    releaseInputs() {
        this.keys.clear();
        this.tap.cancel();
        this.pointer = null;
        if (this.game) applyCommand(this.game, { type: 'key', dir: 0 });
    }

    gameActive() {
        return !$('screen-game').hidden && this.game && !this.paused && !document.querySelector('dialog[open]');
    }

    // ボールを打ち出す
    launch() {
        this.command({ type: 'launch' });
    }

    aimFrom(event) {
        this.aimX = toFieldX(event.clientX, this.canvas.getBoundingClientRect(), FW);
    }

    onFieldDown(event) {
        if (!this.gameActive() || (event.pointerType === 'mouse' && event.button > 0) || this.pointer !== null) return;
        this.pointer = event.pointerId;
        try { $('field').setPointerCapture(event.pointerId); } catch { /* 取れなくても遊べる */ }
        this.aimFrom(event);
        this.tap.down(event.clientX, event.clientY, event.timeStamp);
        event.preventDefault();
    }

    onFieldMove(event) {
        if (!this.gameActive()) return;
        if (event.pointerId === this.pointer) {
            this.aimFrom(event);
            this.tap.move(event.clientX, event.clientY);
        } else if (event.pointerType === 'mouse' && this.pointer === null) {
            this.aimFrom(event);   // マウスは、押さなくても位置に追従する
        }
    }

    onFieldUp(event) {
        if (event.pointerId !== this.pointer) return;
        this.pointer = null;
        if (event.type === 'pointercancel') { this.tap.cancel(); return; }
        this.aimFrom(event);
        if (this.tap.up(event.clientX, event.clientY, event.timeStamp) && this.gameActive()) this.launch();
    }

    onKeyDown(event) {
        if (event.code === 'KeyP' && this.game && !event.repeat && !$('screen-game').hidden && !document.querySelector('dialog[open]')) {
            this.pause();
            return;
        }
        if (!this.gameActive()) return;
        const dir = directionOfKey(event.code);
        if (dir) {
            event.preventDefault();
            if (event.repeat) return;
            this.keys.press(dir);
            this.aimX = null;   // キーで動かすときは、マウスの位置の指定をやめる
            this.command({ type: 'key', dir: this.keys.dir });
        } else if (event.code === 'Space' || event.code === 'Enter') {
            event.preventDefault();
            if (!event.repeat) this.launch();
        }
    }

    onKeyUp(event) {
        const dir = directionOfKey(event.code);
        if (!dir) return;
        if (!$('screen-game').hidden) event.preventDefault();
        this.keys.release(dir);
        this.command({ type: 'key', dir: this.keys.dir });
    }

    // ---------- 一時停止・ダイアログ ----------

    // 一時停止にする（ダイアログは出さない）
    holdGame() {
        const game = this.game;
        if (!game || this.inRace || this.paused || $('screen-game').hidden || (game.phase !== 'play' && game.phase !== 'serve')) return false;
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
        document.addEventListener('keydown', (e) => this.onKeyDown(e));
        document.addEventListener('keyup', (e) => this.onKeyUp(e));
        window.addEventListener('resize', () => this.resize());
        window.addEventListener('orientationchange', () => setTimeout(() => this.resize(), 200));

        // 画面を離れたら、自動で一時停止する
        document.addEventListener('visibilitychange', () => { if (document.hidden) this.pause('画面を離れたので、一時停止しました'); });
        window.addEventListener('blur', () => this.pause('画面を離れたので、一時停止しました'));
        window.addEventListener('pagehide', () => this.pause());

        document.querySelectorAll('.diff-btn').forEach(b => b.addEventListener('click', () => this.setSetting('difficulty', b.dataset.diff)));
        $('stage-prev').addEventListener('click', () => this.stepStage(-1));
        $('stage-next').addEventListener('click', () => this.stepStage(1));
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
            if (!g || g.phase === 'over' || g.phase === 'won' || (g.phase === 'serve' && g.frame < 2)) {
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

export { DIFFICULTY_IDS };
