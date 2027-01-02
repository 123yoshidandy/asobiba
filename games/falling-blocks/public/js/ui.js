/**
 * 画面の流れ（タイトル・ゲーム・一時停止・結果）と、入力・描画のループ
 *
 * 時間は、60 分の 1 秒の「フレーム」で game を進める。描画の速さ（requestAnimationFrame）には依存せず、
 * 足りなかった分は、次のフレームで続けて進める（1 回に進めるフレームの数には上限がある）
 * 入力：
 *   スマホ      「ボタン」（画面の下）か「スワイプ」（盤をなぞる。gesture.js）をタイトルで選ぶ
 * CPU との対戦（versus.js）：this.match に対戦、this.game は自分の盤。進めるのは stepVersus、操作は applyVersus
 * オンライン（同じシードで 2 分間の得点を競う）：配られたシードのゲームを beginOnline で出す。時間は、始まってから終わるまでの間だけ進める（race.canPlay()）
 *   一時停止・成績・最高記録は使わない。1 フレームごとに race.changed()（記録は race が差分で送る）。結果は対戦の終わりに順位の窓で出す
 */

import { FPS, MODES, MODE_IDS, SPRINT_LINES, ULTRA_FRAMES, MAX_LEVEL, applyCommand, createGame, normalizeMode, step, summary, variantKey, variantLabel } from './game.js';
import { applyCoop, coopSummary, createCoop, stepCoop } from './coop.js';
import { COOP_GEO, drawCoop } from './coop-view.js';
import { createRepeater } from './das.js';
import { createSwipe } from './gesture.js';
import { CELL, COLORS, geoOf, drawBoard, drawPlayfield, sceneOf, isStill } from './render.js';
import { renderHelpPictures } from './help-pictures.js';
import { createSeed } from './random.js';
import { VERSUS_LEVELS, applyVersus, createVersus, stepVersus } from './versus.js';
import { drawVersus, versusGeo } from './versus-view.js';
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
    ...(raw?.coop === 'two' || raw?.coop === 'cpu' ? { coop: raw.coop } : {}),
    ...(raw?.coop !== 'two' && raw?.coop !== 'cpu' && Object.hasOwn(VERSUS_LEVELS, raw?.versus ?? '') ? { versus: raw.versus } : {}),   // CPU との対戦（強さ）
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
        this.match = null;              // CPU との対戦中だけ
        this.paused = false;
        this.resumeLeft = 0;            // 再開の数えの残り（秒）。この間はゲームを進めない
        this.resultShown = false;
        this.endedAt = 0;
        this.started = 0;
        this.inRace = false;            // オンラインの対戦中（beginOnline〜endOnline）
        this.race = null;               // オンラインの進め方（solo-race-kit の SoloRaceSession。online.js が渡す）
        this.onlineLeave = null;        // オンラインの対戦中の「ホーム」（online.js が決める。確認してから部屋を出る）
        this.rep = createRepeater();
        this.rep2 = createRepeater();   // 協力の2人目
        this.swipe = createSwipe({ cell: CELL });
        this.padPointers = new Map();   // pointerId → { act, player }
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
        // 2人で遊ぶときの、2人目のボタン（1人目のボタンの写し）
        this.pad2 = $('pad').cloneNode(true);
        this.pad2.id = 'pad2';
        this.pad2.dataset.player = '1';
        this.pad2.hidden = true;
        $('pad').after(this.pad2);
        this.raf = 0;
        this.bind();
        this.applySettings();
    }

    // ---------- 設定（モード・スマホの操作） ----------

    applySettings() {
        const { mode, touch, coop, versus } = this.settings;
        document.querySelectorAll('.mode-btn').forEach(b => b.setAttribute('aria-checked', String(b.dataset.mode === mode)));
        document.querySelectorAll('.touch-btn').forEach(b => b.setAttribute('aria-checked', String(b.dataset.touch === touch)));
        document.querySelectorAll('.variant-btn').forEach(b => b.setAttribute('aria-pressed', String(Boolean(this.settings[b.dataset.variant]))));
        document.querySelectorAll('.coop-btn').forEach(b => b.setAttribute('aria-checked', String(b.dataset.coop === (versus ? 'versus' : coop ?? 'none'))));
        // 対戦はモードが決まっている（あふれるまで）ので、モードの列のかわりに強さの列を出す
        document.querySelectorAll('.level-btn').forEach(b => b.setAttribute('aria-checked', String(b.dataset.level === versus)));
        $('mode-row').hidden = Boolean(versus);
        $('level-row').hidden = !versus;
        document.querySelectorAll('.variant-btn').forEach(b => { b.disabled = Boolean(coop); });
        const notes = [versus ? '列を消して相手に送る' : MODES[mode].note];
        if (coop) notes.push(coop === 'cpu' ? 'CPU の相棒と広い盤' : '1台を2人で持って広い盤');
        else if (this.settings.penta) notes.push('5マス：盤は12列');
        if (!coop && this.settings.invisible) notes.push('固まると2秒で見えなくなる');
        $('mode-note').textContent = notes.join('。');
        $('pad').dataset.touch = coop === 'two' ? 'buttons' : touch;
        this.renderRecord();
        if (this.game) this.resize();
    }

    setSetting(name, value) {
        let change = { [name]: value };
        // 協力と対戦は、どちらかだけ
        if (name === 'coop') change = value === 'versus' ? { coop: null, versus: this.settings.versus ?? 'normal' } : { coop: value, versus: null };
        this.settings = normalizeSettings({ ...this.settings, ...change });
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
        this.match = null;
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
        const { mode, penta, invisible, coop, versus } = this.settings;
        if (versus) {
            const match = createVersus(seed, { level: versus, penta, invisible });
            this.enter(match.players[0], match);
            this.addLog(`CPUとの対戦（${VERSUS_LEVELS[versus]}）${this.variantSuffix({ penta, invisible })}を始めた`);
            return;
        }
        this.enter(coop ? createCoop(seed, mode, { coop }) : createGame(seed, mode, { penta, invisible }));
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

    enter(game, match = null) {
        this.game = game;
        this.match = match;
        if (match) match.emit = (event) => this.onVersus(event);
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
        const duo = game.coop === 'two';
        $('screen-game').classList.toggle('duo', duo);
        this.pad2.hidden = !duo;
        $('pad').dataset.touch = duo ? 'buttons' : this.settings.touch;
        this.showScreen('game');
        $('pause').hidden = this.inRace;   // オンラインでは止められない（時間は、サーバーの時計で進む）
        $('open-help-game').hidden = this.inRace;   // 遊び方は盤を隠すので、対戦中は開けない
        this.closeDialogs();
        this.resize();
        this.updateHud();
        playSong('calm');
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

    // 終わった時点で記録する（結果の窓を出す前に、ホームに戻ったり閉じたりしても残る）
    record() {
        if (this.outcome) return;
        const game = this.game;
        const match = this.match;
        const result = match
            ? { ...summary(game), versus: match.level, won: match.winner === 0, draw: match.winner === null, sent: match.sent[0] }
            : game.coop ? coopSummary(game) : summary(game);
        this.freshStats();
        const { best } = recordGame(this.stats, result);
        this.keepStats();
        const outcome = match ? (result.draw ? null : result.won ? 'win' : 'loss')
            : result.mode === 'sprint' ? (result.cleared ? 'win' : 'loss') : null;
        const variant = [match && `versus-${match.level}`, variantKey(result)].filter(Boolean).join('-');
        recordResult({ game: GAME, id: `${GAME}-${game.seed}-${result.mode}${variant ? `-${variant}` : ''}-${this.started}`, outcome });
        this.outcome = { result, best };
    }

    finish() {
        this.record();
        this.resultShown = true;
        const { result, best } = this.outcome;
        this.releaseInputs();
        if (result.versus) {
            this.finishVersus(result);
            return;
        }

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
        const why = { blockout: '出口がふさがれた', lockout: '出口の中で固まった', garbage: '下からの列で盤があふれた' }[result.reason];
        if (why) rows.push(['終わったわけ', why]);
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

    finishVersus(result) {
        const rows = [['送った列', `${result.sent} 列`], ['消した列', `${result.lines} 列`], ['得点', formatScore(result.score)], ['ブロック', `${result.pieces} 個`], ['最大のコンボ', `${Math.max(0, result.maxCombo)} 回`]];
        music.play(result.won ? 'win' : result.draw ? 'notify' : 'lose');
        $('result-title').textContent = result.won ? '勝ちです！' : result.draw ? '引き分け' : '負けです';
        $('result-mode').textContent = `CPUとの対戦（${VERSUS_LEVELS[result.versus]}）${this.variantSuffix(result)}`;
        $('result-main').textContent = formatFrames(result.frames);
        $('result-list').innerHTML = rows.map(([name, value]) => `<dt>${name}</dt><dd>${value}</dd>`).join('');
        const record = $('result-best');
        record.hidden = false;
        record.textContent = bestText(this.stats, result.mode, result);
        this.openDialog($('result'));
    }

    // 対戦のできごと（来る列・送った列・せり上がり）
    onVersus(event) {
        if (event.type === 'sudden') {
            this.toast('長引いたので、両方に列が来ます');
        } else if (event.type === 'incoming' && event.to === 0) {
            this.toast(`${event.rows} 列が来ます`);
            this.addLog(`${event.rows} 列が来ることになった`);
        } else if (event.type === 'incoming') {
            this.addLog(`相手へ ${event.rows} 列を送った`);
        } else if (event.type === 'rise' && event.to === 0) {
            music.play('notify', { volume: 0.6 });
            this.shake = Math.max(this.shake, 6);
            this.addLog(`下から ${event.rows} 列がせり上がった`);
        }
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
            if (dir) this.send(0, { type: 'move', dir });
            const dir2 = this.rep2.step();
            if (dir2) this.send(1, { type: 'move', dir: dir2 });
        }
        if (this.match) stepVersus(this.match);
        else if (game.coop) stepCoop(game);
        else step(game);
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
        const geo = this.geo();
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

    geo() {
        if (this.game?.coop) return COOP_GEO;
        return this.match ? versusGeo(this.game.cols) : geoOf(this.game?.cols);
    }

    render() {
        const { ctx, game } = this;
        if (!ctx || !game) return;
        const k = this.canvas.width / this.geo().W;
        ctx.setTransform(k, 0, 0, k, 0, 0);
        if (this.shake > 0 && !this.reduceMotion.matches) {
            ctx.translate((Math.random() - 0.5) * this.shake * 0.5, (Math.random() - 0.5) * this.shake * 0.5);
        }
        const flash = this.reduceMotion.matches ? [] : this.flash;
        const banner = this.resumeLeft > 0 ? String(Math.ceil(this.resumeLeft)) : null;
        if (game.coop) {
            drawCoop(ctx, game, { flash, banner });
            return;
        }
        if (this.match) {
            drawVersus(ctx, this.match, { flash, banner });
            return;
        }
        const scene = sceneOf(game, { flash });
        if (banner) scene.banner = banner;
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
                this.addLog(event.reason === 'lockout' ? '出口の中で固まって、終わった' : event.reason === 'garbage' ? '下からの列で、盤があふれた' : '出口がふさがれて、終わった');
                break;
            case 'done':
                this.addLog(event.reason === 'goal' ? `${SPRINT_LINES} 列を消した` : '2 分が経った');
                break;
            default:
        }
    }

    // ---------- 入力 ----------

    // 盤に操作を入れる（協力は席ごと）
    send(player, command) {
        if (this.match) return applyVersus(this.match, command);
        return this.game.coop ? applyCoop(this.game, player, command) : applyCommand(this.game, command);
    }

    command(command, player = 0) {
        const game = this.game;
        if (!game || this.paused || this.resumeLeft > 0 || game.phase !== 'play') return false;
        if (this.inRace && !this.race?.canPlay()) return false;
        const ok = this.send(player, command);
        if (!ok && command.type === 'hold') music.play('error', { volume: 0.7 });
        return ok;
    }

    releaseInputs() {
        this.rep.clear();
        this.rep2.clear();
        for (const { act, player } of this.padPointers.values()) if (act === 'soft') this.command({ type: 'soft', down: false }, player);
        this.padPointers.clear();
        for (const command of this.swipe.cancel()) this.command(command);
        this.swipePointer = null;
        if (this.game && this.game.phase === 'play') for (const player of this.game.coop ? [0, 1] : [0]) this.send(player, { type: 'soft', down: false });
        document.querySelectorAll('.pad-btn.down').forEach(b => b.classList.remove('down'));
    }

    gameActive() {
        return !$('screen-game').hidden && this.game && !this.paused && !document.querySelector('dialog[open]');
    }

    // ボタンの動作（押した瞬間）
    padDown(act, player) {
        const rep = player ? this.rep2 : this.rep;
        switch (act) {
            case 'left': rep.press(-1); break;
            case 'right': rep.press(1); break;
            case 'soft': this.command({ type: 'soft', down: true }, player); break;
            case 'hard': this.command({ type: 'hard' }, player); break;
            case 'cw': this.command({ type: 'rotate', dir: 1 }, player); break;
            case 'ccw': this.command({ type: 'rotate', dir: -1 }, player); break;
            case 'hold': this.command({ type: 'hold' }, player); break;
            default:
        }
    }

    padUp(act, player) {
        const rep = player ? this.rep2 : this.rep;
        if (act === 'left') rep.release(-1);
        else if (act === 'right') rep.release(1);
        else if (act === 'soft') this.command({ type: 'soft', down: false }, player);
    }

    onPadDown(event) {
        const button = event.target.closest('.pad-btn');
        if (!button || !this.gameActive() || event.button > 0) return;
        const act = button.dataset.act;
        const player = Number(button.parentElement.dataset.player ?? 0);
        this.padPointers.set(event.pointerId, { act, player });
        button.classList.add('down');
        try { button.setPointerCapture(event.pointerId); } catch { /* 取れなくても遊べる */ }
        this.padDown(act, player);
        event.preventDefault();
    }

    onPadUp(event) {
        const held = this.padPointers.get(event.pointerId);
        if (!held) return;
        this.padPointers.delete(event.pointerId);
        // 同じボタンをほかの指が押している間は、押したままにする
        if ([...this.padPointers.values()].some(p => p.act === held.act && p.player === held.player)) return;
        event.target.closest?.('.pad-btn')?.classList.remove('down');
        this.padUp(held.act, held.player);
    }

    onFieldDown(event) {
        if (this.settings.touch !== 'swipe' || this.game?.coop === 'two' || !this.gameActive() || event.button > 0 || this.swipePointer !== null) return;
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
        for (const pad of [$('pad'), this.pad2]) {
            pad.addEventListener('pointerdown', (e) => this.onPadDown(e));
            pad.addEventListener('pointerup', (e) => this.onPadUp(e));
            pad.addEventListener('pointercancel', (e) => this.onPadUp(e));
            pad.addEventListener('lostpointercapture', (e) => this.onPadUp(e));
            pad.addEventListener('contextmenu', (e) => e.preventDefault());
        }
        window.addEventListener('resize', () => this.resize());
        window.addEventListener('orientationchange', () => setTimeout(() => this.resize(), 200));

        // 画面を離れたら、自動で一時停止する
        document.addEventListener('visibilitychange', () => { if (document.hidden) this.pause('画面を離れたので、一時停止しました'); });
        window.addEventListener('blur', () => this.pause('画面を離れたので、一時停止しました'));
        window.addEventListener('pagehide', () => this.pause());

        document.querySelectorAll('.mode-btn').forEach(b => b.addEventListener('click', () => this.setSetting('mode', b.dataset.mode)));
        document.querySelectorAll('.touch-btn').forEach(b => b.addEventListener('click', () => this.setSetting('touch', b.dataset.touch)));
        document.querySelectorAll('.variant-btn').forEach(b => b.addEventListener('click', () => this.setSetting(b.dataset.variant, !this.settings[b.dataset.variant])));
        document.querySelectorAll('.coop-btn').forEach(b => b.addEventListener('click', () => this.setSetting('coop', b.dataset.coop)));
        document.querySelectorAll('.level-btn').forEach(b => b.addEventListener('click', () => this.setSetting('versus', b.dataset.level)));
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
