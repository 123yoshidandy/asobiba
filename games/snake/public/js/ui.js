/**
 * 画面の流れ（タイトル・ゲーム・一時停止・結果）と、入力・描画のループ
 *
 * 時間は、60 分の 1 秒の「フレーム」で game を進める。描画の速さ（requestAnimationFrame）には依存せず、
 * 足りなかった分は、次のフレームで続けて進める（1 回に進めるフレームの数には上限がある）
 * 入力：
 *   スマホ      「スワイプ」（盤をなぞる。gesture.js）か「ボタン」（画面の下の 4 つ）をタイトルで選ぶ
 * オンライン（同じシードで制限時間のあいだの得点を競う）：配られたシードのゲームを beginOnline で出す。時間は、始まってから終わるまでの間だけ進める（race.canPlay()）
 *   一時停止・成績・最高記録は使わない。1 フレームごとに race.changed()（記録は race が差分で送る）。結果は対戦の終わりに順位の窓で出す
 */

import { FPS, MODES, SPEEDS, MODE_IDS, SPEED_IDS, DIRS, OPPOSITE, applyCommand, createGame, currentInterval, restartLoses, normalizeMode, normalizeSpeed, normalizeStage, STAGE_COUNT, STAGE_GOAL, step, summary } from './game.js';
import { createSwipe } from './gesture.js';
import { CELL, GEO, COLORS, drawBoard, drawField, sceneOf, isStill } from './render.js';
import { renderHelpPictures } from './help-pictures.js';
import { createSeed } from './random.js';
import { bestText, previousText, formatClock, formatScore, normalizeStats, recordGame } from './stats.js';
import { load, save } from './storage.js';
import { music, playSong, songForInterval } from './music.js';
import { recordResult } from './netplay/user-stats.js';
import { initVibrate, vibrate, MISS } from './vibrate.js';

initVibrate('snake.vibrate');

const GAME = 'snake';
const DT = 1 / FPS;
const MAX_STEPS_PER_FRAME = 6;
const MAX_LOG = 60;
const RESUME_SECONDS = 2;      // 一時停止から戻るとき、動き出すまでの数え（始まりと同じ 2 秒）
const RESULT_DELAY_MS = 800;   // 終わってから、結果を出すまで（ぶつかった盤を見せる）
const CONFIRM_MS = 4000;        // 「やめて新しく？」が元に戻るまで
const CONFIRM_GUARD_MS = 450;   // 続けざまの2回目の click を無視する間

const $ = (id) => document.getElementById(id);

export const normalizeSettings = (raw) => ({
    mode: normalizeMode(raw?.mode),
    speed: normalizeSpeed(raw?.speed),
    touch: raw?.touch === 'buttons' ? 'buttons' : 'swipe',
    ...(raw?.stage > 1 && { stage: normalizeStage(raw.stage) })
});

const REASONS = { wall: '壁にぶつかった', rock: '岩にぶつかった', self: '自分の体にぶつかった', mate: '相手にぶつかった', full: '盤がヘビでいっぱいになった', clear: '面をクリアした' };

export default class UI {
    constructor() {
        this.settings = normalizeSettings(load('settings'));
        this.stats = normalizeStats(load('stats'));
        this.game = null;
        this.paused = false;
        this.resumeLeft = 0;            // 再開の数えの残り（秒）。この間はゲームを進めない
        this.pendingDir = null;         // 数えている間に入れた向き（動き出すときに入れる）
        this.pendingMate = null;        // 同じく、2匹目の向き
        this.swipe2 = createSwipe();    // 2匹のときの、盤の上半分のなぞり
        this.swipePointer2 = null;
        this.resultShown = false;
        this.outcome = null;            // 終わったゲームの結果（record が入れる）
        this.endedAt = 0;
        this.started = 0;
        this.inRace = false;            // オンラインの対戦中（beginOnline〜endOnline）
        this.race = null;               // オンラインの進め方（solo-race-kit の SoloRaceSession。online.js が渡す）
        this.onlineLeave = null;        // オンラインの対戦中の「ホーム」（online.js が決める。確認してから部屋を出る）
        this.swipe = createSwipe();
        this.swipePointer = null;
        this.fx = [];                  // [{ x, y, k, color }]
        this.flash = 0;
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

    // ---------- 設定（モード・速さ・スマホの操作） ----------

    applySettings() {
        const { mode, speed, touch } = this.settings;
        document.querySelectorAll('.mode-btn').forEach(b => b.setAttribute('aria-checked', String(b.dataset.mode === mode)));
        document.querySelectorAll('.speed-btn').forEach(b => b.setAttribute('aria-checked', String(b.dataset.speed === speed)));
        document.querySelectorAll('.touch-btn').forEach(b => b.setAttribute('aria-checked', String(b.dataset.touch === touch)));
        $('mode-note').textContent = MODES[mode].note;
        $('pad').dataset.touch = touch;
        $('pad2').dataset.touch = touch;
        const stage = this.settings.stage ?? 1;
        $('stage-row').hidden = mode !== 'stage';
        $('stage-name').textContent = `面 ${stage} / ${STAGE_COUNT}${this.stats.cleared?.[speed]?.includes(stage) ? ' ✓' : ''}`;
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
        const { mode, speed } = this.settings;
        $('record').textContent = [bestText(this.stats, mode, speed), previousText(this.stats, mode, speed)].filter(Boolean).join('・');
    }

    // タイトルの絵：草原に、ヘビ・エサ・岩
    drawTitleArt() {
        const canvas = $('title-art');
        const cols = 10;
        const rows = 6;
        const cell = 26;
        const width = cols * cell;
        const height = rows * cell;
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
        const path = [[7, 1], [6, 1], [5, 1], [4, 1], [3, 1], [3, 2], [3, 3], [4, 3], [5, 3], [6, 3], [6, 4], [5, 4]];
        drawField(ctx, {
            x: 0, y: 0, cell, cols, rows, calm: true, frame: 0,
            snake: path.map(([x, y]) => ({ x, y })), dir: 'right',
            rocks: [{ x: 1, y: 4 }, { x: 8, y: 3 }],
            foods: [{ kind: 'apple', x: 9, y: 1 }, { kind: 'gold', x: 1, y: 1, ttl: 270 }]
        });
    }

    // ---------- ゲームの始まり・終わり ----------

    startGame() {
        const seed = createSeed();
        this.inRace = false;
        this.enter(createGame(seed, this.settings.mode, this.settings.speed, { stage: this.settings.stage }));
        this.addLog(`${MODES[this.settings.mode].label}（${SPEEDS[this.settings.speed].label}）を始めた`);
    }

    // オンライン：配られたシードのゲームを出す（成績・記録には数えない。記録は race が送る）。再読み込みで続くときは、進んだ局面で来る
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
        document.querySelectorAll('dialog[open]').forEach(d => d.close()); // 競争の順位の窓も含めて閉じる
    }

    enter(game) {
        this.game = game;
        this.game.emit = (event) => this.onEvent(event);
        this.started = Date.now();
        this.paused = false;
        this.resumeLeft = 0;
        this.pendingDir = null;
        this.pendingMate = null;
        const duo = Boolean(game.mate);
        $('screen-game').classList.toggle('duo', duo);
        $('pad2').hidden = !duo;
        this.resultShown = false;
        this.outcome = null;
        this.endedAt = 0;
        this.logLines = [];
        this.fx = [];
        this.flash = 0;
        this.drawnStill = false;
        this.clearNotice();
        this.shown = {};
        this.lastCount = 0;
        this.releaseInputs();
        this.acc = 0;
        this.showScreen('game');
        $('pause').hidden = this.inRace;   // オンラインでは止められない（時間は、サーバーの時計で進む）
        this.closeDialogs();
        this.resize();
        this.updateHud();
        this.updateSong();
        this.startLoop();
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

    // 終わった時点で記録する（結果の窓を出す前に、ホームに戻ったり閉じたりしても残る）。オンラインは数えない
    record() {
        if (this.inRace || this.outcome) return;
        const game = this.game;
        const result = summary(game);
        this.freshStats();
        const { best } = recordGame(this.stats, result);
        this.keepStats();
        recordResult({ game: GAME, id: `${GAME}-${game.seed}-${result.mode}-${result.speed}-${this.started}`, outcome: null });
        this.outcome = { result, best };
    }

    finish() {
        this.record();
        this.resultShown = true;
        const { result, best } = this.outcome;
        this.releaseInputs();

        music.play(result.full || result.cleared || best ? 'win' : 'lose');
        $('result-title').textContent = result.cleared ? `面 ${result.stage} クリア！` : result.full ? '盤がいっぱい！' : best ? '新記録！' : 'ゲームオーバー';
        $('result-mode').textContent = `${MODES[result.mode].label}${result.stage ? ` ${result.stage}` : ''}・${SPEEDS[result.speed].label}`;
        $('again').textContent = result.cleared && result.stage < STAGE_COUNT ? '次の面' : 'もう一度';
        $('result-main').textContent = `${formatScore(result.score)} 点`;
        const rows = [
            ['長さ（いちばん長いとき）', `${result.maxLength}`],
            ['食べたエサ', `${result.eaten} 個`],
            ['金のエサ', `${result.golds} 個`],
            ['レベル', `${result.level}`],
            ['遊んだ時間', formatClock(result.frames)],
            ['終わったわけ', REASONS[result.reason] ?? '']
        ];
        $('result-list').innerHTML = rows.map(([name, value]) => `<dt>${name}</dt><dd>${value}</dd>`).join('');
        const bestLine = $('result-best');
        bestLine.hidden = false;
        bestLine.textContent = best ? '記録を更新しました' : bestText(this.stats, result.mode, result.speed);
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

    tick() {
        const game = this.game;
        if (this.inRace && !this.race?.canPlay()) return;   // オンライン：始まる前と、確定したあとは進めない
        if (game.phase === 'play') this.applyPending();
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
        const still = isStill({ paused: this.paused, phase: game.phase, fx: this.fx, flash: this.flash });
        if (!still || !this.drawnStill) this.render();
        this.drawnStill = still;
        this.updateHud();
        if (this.inRace && (game.phase === 'over' || game.phase === 'done') && !this.endedAt) {
            this.endedAt = now;   // オンライン：結果は順位の窓で出す。ここでは終わったことだけ知らせる
            music.play(game.phase === 'done' ? 'win' : 'lose');
            this.notice('ほかの人を待っています');
        }
        if ((game.phase === 'over' || game.phase === 'done') && !this.resultShown) {
            if (!this.endedAt) this.endedAt = now;
            else if (now - this.endedAt > RESULT_DELAY_MS) this.finish();
        }
    }

    decay(dt) {
        for (const item of this.fx) item.k = Math.max(0, item.k - dt * 3);
        this.fx = this.fx.filter(item => item.k > 0);
        this.flash = Math.max(0, this.flash - dt * 2);
    }

    // ---------- 描画・表示 ----------

    resize() {
        const field = $('field');
        const rect = field.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const scale = Math.min((rect.width - 4) / GEO.W, (rect.height - 4) / GEO.H);
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        this.view = { scale, dpr };
        this.canvas.style.width = `${Math.floor(GEO.W * scale)}px`;
        this.canvas.style.height = `${Math.floor(GEO.H * scale)}px`;
        this.canvas.width = Math.floor(GEO.W * scale * dpr);
        this.canvas.height = Math.floor(GEO.H * scale * dpr);
        this.swipe.setThreshold(CELL * scale * 0.9);
        this.swipe2.setThreshold(CELL * scale * 0.9);
        this.drawnStill = false;   // 大きさを変えると消えるので、描き直す
    }

    render() {
        const { ctx, game } = this;
        if (!ctx || !game) return;
        const k = this.canvas.width / GEO.W;
        ctx.setTransform(k, 0, 0, k, 0, 0);
        const calm = this.reduceMotion.matches;
        drawBoard(ctx, sceneOf(game, { calm, fx: calm ? [] : this.fx, flash: calm ? 0 : this.flash }));
        // 始まる前と、再開の前の数え
        if (this.resumeLeft > 0 || game.phase === 'countdown') {
            const count = this.resumeLeft > 0 ? Math.ceil(this.resumeLeft) : Math.ceil(game.countdown / FPS);
            ctx.save();
            ctx.fillStyle = 'rgba(6, 16, 13, .55)';
            ctx.fillRect(0, GEO.H * 0.36, GEO.W, GEO.H * 0.2);
            ctx.fillStyle = COLORS.gold;
            ctx.font = `800 ${CELL * 2.2}px ${'Georgia, serif'}`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(String(count), GEO.W / 2, GEO.H * 0.46);
            ctx.restore();
        }
        if (this.pendingDir) this.drawPending(this.pendingDir, game.snake[0]);
        if (this.pendingMate) this.drawPending(this.pendingMate, game.mate.snake[0]);
    }

    // 覚えた向きを、ヘビの頭の先に矢印で見せる（壁の外になるときは、盤の端に寄せる）
    drawPending(dir, head) {
        const { ctx } = this;
        const [dx, dy] = DIRS[dir];
        const inside = (value, max) => Math.min(max - CELL / 2, Math.max(CELL / 2, value));
        ctx.save();
        ctx.translate(inside((head.x + 0.5 + dx) * CELL, GEO.W), inside((head.y + 0.5 + dy) * CELL, GEO.H));
        ctx.rotate(Math.atan2(dy, dx));
        ctx.beginPath();
        ctx.moveTo(CELL * 0.45, 0);
        ctx.lineTo(-CELL * 0.3, -CELL * 0.4);
        ctx.lineTo(-CELL * 0.3, CELL * 0.4);
        ctx.closePath();
        ctx.fillStyle = COLORS.gold;
        ctx.strokeStyle = 'rgba(6, 16, 13, .9)';
        ctx.lineWidth = 2;
        ctx.fill();
        ctx.stroke();
        ctx.restore();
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
        this.setText('level', game.mode === 'stage' ? `面${game.stage} ${game.apples}/${STAGE_GOAL}` : `Lv ${game.level}`);
        this.setText('length', game.mate ? `長さ ${game.snake.length}+${game.mate.snake.length}` : `長さ ${game.snake.length}`);
        this.setText('clock', formatClock(game.t));
    }

    toast(text) {
        const el = $('toast');
        el.textContent = text;
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 1500);
    }

    // 遊んでいる間の知らせ。盤を隠さないように、上の帯の数の行と入れ替えて短く出す
    notice(text) {
        const el = $('note');
        el.textContent = text;
        el.hidden = false;
        $('counts').hidden = true;
        clearTimeout(this.noticeTimer);
        this.noticeTimer = setTimeout(() => this.clearNotice(), 1500);
    }

    clearNotice() {
        clearTimeout(this.noticeTimer);
        $('note').hidden = true;
        $('counts').hidden = false;
    }

    addLog(text) {
        this.logLines.push(text);
        if (this.logLines.length > MAX_LOG) this.logLines.shift();
    }

    renderLog() {
        $('log').innerHTML = [...this.logLines].reverse().map(line => `<li>${line}</li>`).join('');
    }

    updateSong() {
        playSong(songForInterval(currentInterval(this.game)));
    }

    // ---------- ゲームのできごと（音・光り・履歴） ----------

    onEvent(event) {
        switch (event.type) {
            case 'start':
                music.play('turn');
                if (this.game) this.applyPending();
                break;
            case 'turn':
                music.play('place', { volume: 0.35 });
                break;
            case 'eat': {
                vibrate(10);
                const color = event.kind === 'gold' ? COLORS.gold : event.kind === 'shrink' ? '#b8c8ff' : COLORS.red;
                this.fx.push({ x: event.x, y: event.y, k: 1, color });
                if (event.kind === 'gold') {
                    music.play('sparkle');
                    this.notice(`金のエサ！ +${formatScore(event.gained)}`);
                    this.addLog(`金のエサを食べた（+${formatScore(event.gained)}）`);
                } else if (event.kind === 'shrink') {
                    music.play('shrink');
                    this.addLog('短くなる実を食べた');
                } else {
                    music.play('chomp');
                }
                if (this.game) this.updateSong();
                break;
            }
            case 'special':
                music.play('notify', { volume: 0.6 });
                this.notice(event.kind === 'gold' ? '金のエサが出た！' : '短くなる実が出た');
                break;
            case 'shrink':
                this.notice(`体が ${event.removed.length} つ短くなった`);
                break;
            case 'level':
                music.play('notify', { delay: 0.25 });
                this.notice(`レベル ${event.level}`);
                this.addLog(`レベル ${event.level} になった`);
                break;
            case 'rocks':
                this.addLog(`岩が ${event.added} つ増えた`);
                break;
            case 'over':
                this.flash = 1;
                music.play('crash');
                vibrate(MISS);
                this.addLog(`${REASONS[event.reason]}（長さ ${this.game.snake.length}）`);
                this.record();
                break;
            case 'done':
                this.addLog(REASONS[event.reason]);
                this.record();
                break;
            default:
        }
    }

    // ---------- 入力 ----------

    turn(dir, who = 0) {
        const game = this.game;
        const actor = who === 1 ? game?.mate : game;
        if (!actor || this.paused) return false;
        const key = who === 1 ? 'pendingMate' : 'pendingDir';
        if (this.waiting()) {
            // 最後の向きを 1 つだけ覚える。引き返す向きは受け付けず、今の向きなら取り消し
            const last = actor.queue.at(-1) ?? actor.dir;
            if (dir === OPPOSITE[last]) return false;
            const next = dir === last ? null : dir;
            if (next && next !== this[key]) music.play('place', { volume: 0.35 });
            this[key] = next;
            return true;
        }
        if (game.phase !== 'play') return false;
        if (this.inRace && !this.race?.canPlay()) return false;
        return applyCommand(game, { type: 'turn', dir, ...(who === 1 && { who }) });
    }

    releaseInputs() {
        for (const command of this.swipe.cancel()) this.turn(command.dir);
        this.swipe2.cancel();
        this.swipePointer2 = null;
        this.swipePointer = null;
        document.querySelectorAll('.pad-btn.down').forEach(b => b.classList.remove('down'));
    }

    gameActive() {
        return !$('screen-game').hidden && this.game && !this.paused && !document.querySelector('dialog[open]');
    }

    onPadDown(event) {
        const button = event.target.closest('.pad-btn');
        if (!button || !this.gameActive() || event.button > 0) return;
        button.classList.add('down');
        this.turn(button.dataset.dir, button.closest('#pad2') ? 1 : 0);
        event.preventDefault();
    }

    onPadUp(event) {
        event.target.closest?.('.pad-btn')?.classList.remove('down');
    }

    onFieldDown(event) {
        if (this.settings.touch !== 'swipe' || !this.gameActive() || event.button > 0) return;
        // 2匹のときは、盤の上半分が2匹目
        const rect = $('field').getBoundingClientRect();
        const upper = Boolean(this.game.mate) && event.clientY < rect.top + rect.height / 2;
        if ((upper ? this.swipePointer2 : this.swipePointer) !== null) return;
        if (upper) {
            this.swipePointer2 = event.pointerId;
            try { $('field').setPointerCapture(event.pointerId); } catch { /* 取れなくても遊べる */ }
            this.swipe2.down(event.clientX, event.clientY);
            event.preventDefault();
            return;
        }
        this.swipePointer = event.pointerId;
        try { $('field').setPointerCapture(event.pointerId); } catch { /* 取れなくても遊べる */ }
        this.swipe.down(event.clientX, event.clientY);
        event.preventDefault();
    }

    onFieldMove(event) {
        if (event.pointerId === this.swipePointer2) {
            for (const command of this.swipe2.move(event.clientX, event.clientY)) this.turn(command.dir, 1);
        }
        if (event.pointerId !== this.swipePointer) return;
        for (const command of this.swipe.move(event.clientX, event.clientY)) this.turn(command.dir);
    }

    onFieldUp(event) {
        if (event.pointerId === this.swipePointer2) {
            this.swipePointer2 = null;
            this.swipe2.up();
        }
        if (event.pointerId !== this.swipePointer) return;
        this.swipePointer = null;
        this.swipe.up();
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
        // 盤に目と指を戻す間を作る。ゲームのフレームは進めないので、記録には影響しない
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
        // 始まりの数えの途中で止めていたときは、始まるとき（start）に入れる
        if (after === 0 && this.game.phase === 'play') this.applyPending();
    }

    applyPending() {
        const dir = this.pendingDir;
        const mate = this.pendingMate;
        this.pendingDir = null;
        this.pendingMate = null;
        if (dir) applyCommand(this.game, { type: 'turn', dir });
        if (mate) applyCommand(this.game, { type: 'turn', dir: mate, who: 1 });
    }

    // 動き出す前（始まりの数え・再開の数え・オンラインの開始待ち）か
    waiting() {
        const game = this.game;
        if (this.resumeLeft > 0 || game.phase === 'countdown') return true;
        return this.inRace && game.phase === 'play' && game.frame === 0 && !this.race?.canPlay();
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
        const field = $('field');
        field.addEventListener('pointerdown', (e) => this.onFieldDown(e));
        field.addEventListener('pointermove', (e) => this.onFieldMove(e));
        field.addEventListener('pointerup', (e) => this.onFieldUp(e));
        field.addEventListener('pointercancel', (e) => this.onFieldUp(e));
        field.addEventListener('contextmenu', (e) => e.preventDefault());
        for (const pad of [$('pad'), $('pad2')]) {
            pad.addEventListener('pointerdown', (e) => this.onPadDown(e));
            pad.addEventListener('pointerup', (e) => this.onPadUp(e));
            pad.addEventListener('pointercancel', (e) => this.onPadUp(e));
            pad.addEventListener('contextmenu', (e) => e.preventDefault());
        }
        const moveStage = (step_) => this.setSetting('stage', ((this.settings.stage ?? 1) - 1 + step_ + STAGE_COUNT) % STAGE_COUNT + 1);
        $('stage-prev').addEventListener('click', () => moveStage(-1));
        $('stage-next').addEventListener('click', () => moveStage(1));
        window.addEventListener('resize', () => this.resize());
        window.addEventListener('orientationchange', () => setTimeout(() => this.resize(), 200));

        // 画面を離れたら、自動で一時停止する
        document.addEventListener('visibilitychange', () => { if (document.hidden) this.pause('画面を離れたので、一時停止しました'); });
        window.addEventListener('blur', () => this.pause('画面を離れたので、一時停止しました'));
        window.addEventListener('pagehide', () => this.pause());

        document.querySelectorAll('.mode-btn').forEach(b => b.addEventListener('click', () => this.setSetting('mode', b.dataset.mode)));
        document.querySelectorAll('.speed-btn').forEach(b => b.addEventListener('click', () => this.setSetting('speed', b.dataset.speed)));
        document.querySelectorAll('.touch-btn').forEach(b => b.addEventListener('click', () => this.setSetting('touch', b.dataset.touch)));
        $('start').addEventListener('click', () => this.startGame());
        $('again').addEventListener('click', () => {
            $('result').close();
            const result = this.outcome?.result;
            if (result?.cleared && result.stage < STAGE_COUNT) this.setSetting('stage', result.stage + 1);
            this.startGame();
        });
        $('result-home').addEventListener('click', () => { $('result').close(); this.showTitle(); });
        $('pause').addEventListener('click', () => this.pause());
        $('resume-game').addEventListener('click', () => $('menu-dialog').close());
        $('new-game').addEventListener('click', (event) => this.confirmTwice($('new-game'), event, restartLoses(this.game), 'やめて新しく？', () => {
            this.menuAction = 'new';
            $('menu-dialog').close();
        }));
        $('menu-dialog').addEventListener('close', () => {
            this.disarm();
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

        const openHelp = () => {
            $('help-race-note').hidden = !this.inRace;   // 対戦中は、窓を開いてもヘビは進む
            this.openDialog($('help'));
        };
        $('open-help-title').addEventListener('click', openHelp);
        $('open-help-game').addEventListener('click', () => { this.holdGame(); openHelp(); });
        $('help').addEventListener('click', (e) => { if (e.target.closest('.close')) $('help').close(); });
        $('help').addEventListener('close', () => { if (!$('screen-game').hidden && this.paused) this.openMenu(); });
    }
}

export { MODE_IDS, SPEED_IDS };
