/**
 * 画面の流れ（タイトル・ゲーム・一時停止・結果）と、入力・描画のループ
 *
 * 時間は 60 分の 1 秒の「フレーム」で進め、描画の速さ（requestAnimationFrame）には依存しない
 * 入力は、盤をなぞる指の操作（gesture.js）と、下のボタンの両方がいつでも使える
 * 途中のゲームは、玉を置くたび・一時停止・ホーム・画面を離れたときに保存し、タイトルの「続きから」で戻る
 */

import { FPS, createGame, applyCommand, restore, levelOf, nextGameOf } from './game.js';
import { advance, createBrain } from './driver.js';
import { normalizeLevel } from './cpu-player.js';
import { CPU_LEVEL_LABELS } from './cpu-levels.js';
import { createSwipe } from './gesture.js';
import { CELL, GEO, COLORS, drawBoard, drawField } from './render.js';
import { renderHelpPictures } from './help-pictures.js';
import { createSeed } from './random.js';
import { bestText, formatScore, normalizeStats, recordGame } from './stats.js';
import { load, save, saveResume } from './storage.js';
import { guardStart } from './safe-storage.js';
import { music, playSong } from './music.js';
import { sendResult } from './send-result.js';
import PuzzleView from './puzzle-ui.js';
import { PUZZLE_LEVELS } from './puzzle.js';

const DT = 1 / FPS;
const MAX_STEPS = 6;
const MAX_LOG = 60;
const RESUME_SECONDS = 2;      // 止めたあと、動き出すまでの数え
const RESULT_DELAY_MS = 900;   // 終わってから結果を出すまで（最後の盤を見せる）
const REPEAT_DELAY = 170;      // 左右を押し続けたときの、続けて動くまでの時間（ms）
const REPEAT_EVERY = 75;

const $ = (id) => document.getElementById(id);

export const normalizeSettings = (raw) => ({
    mode: raw?.mode === 'cpu' || raw?.mode === 'puzzle' ? raw.mode : 'solo',
    level: normalizeLevel(raw?.level),
    puzzleLevel: PUZZLE_LEVELS.includes(raw?.puzzleLevel) ? raw.puzzleLevel : 'easy'
});

export default class UI {
    constructor() {
        this.settings = normalizeSettings(load('settings'));
        this.stats = normalizeStats(load('stats'));
        this.match = null;
        this.brains = [];
        this.paused = false;
        this.resumeLeft = 0;
        this.logLines = [];
        this.acc = 0;
        this.last = 0;
        this.raf = 0;
        this.endedAt = 0;
        this.shown = {};
        this.repeats = new Map();       // pointerId → タイマー
        this.padPointers = new Map();   // pointerId → 動作
        this.swipePointer = null;
        this.swipe = createSwipe();
        this.reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
        this.race = null;              // オンラインの対戦の進め方（solo-race-kit の SoloRaceSession。online.js が渡す）
        this.onlineLeave = null;       // オンラインの対戦中の「ホーム」（online.js が決める。確認してから部屋を出る）
        this.canvas = $('board');
        this.ctx = this.canvas.getContext('2d');
        this.bind();
        this.puzzle = new PuzzleView(this);
        this.applySettings();
    }

    // ---------- タイトル ----------

    applySettings() {
        const { mode } = this.settings;
        const level = mode === 'puzzle' ? this.settings.puzzleLevel : this.settings.level;
        document.querySelectorAll('.mode-btn').forEach(b => b.setAttribute('aria-checked', String(b.dataset.mode === mode)));
        document.querySelectorAll('.level-btn').forEach(b => b.setAttribute('aria-checked', String(b.dataset.level === level)));
        $('level-group').style.visibility = mode === 'solo' ? 'hidden' : 'visible';
        $('level-group').setAttribute('aria-label', mode === 'puzzle' ? '問題の難しさ' : 'CPU の強さ');
        $('level-label').textContent = mode === 'puzzle' ? '難しさ' : '強さ';
        $('mode-note').textContent = mode === 'cpu' ? '連鎖でじゃま玉を送り合います' : mode === 'puzzle' ? '決まった手数で、盤を全部消します' : '積み上がるまで、点を伸ばします';
        $('record').textContent = mode === 'puzzle' ? '' : bestText(this.stats, mode, level);
        $('start').textContent = 'ゲーム開始';
        this.puzzle.showTitle(mode === 'puzzle');
    }

    setSetting(name, value) {
        this.settings = normalizeSettings({ ...this.settings, [name]: value });
        save('settings', this.settings);
        this.applySettings();
    }

    showScreen(name) {
        $('screen-title').hidden = name !== 'title';
        $('screen-game').hidden = name !== 'game';
        $('screen-puzzle').hidden = name !== 'puzzle';
    }

    savedGame() {
        return restore(load('save')?.match);
    }

    showTitle() {
        this.stopLoop();
        this.match = null;
        this.puzzle.close();
        this.releaseInputs();
        this.closeDialogs();
        this.showScreen('title');
        const saved = this.savedGame();
        $('resume').hidden = !saved;
        $('resume').textContent = saved ? `続きから（${saved.mode === 'cpu' ? `CPU ${CPU_LEVEL_LABELS[saved.cpu]}` : `${formatScore(saved.players[0].score)} 点`}）` : '続きから';
        $('start').className = `btn ${saved ? 'secondary' : 'primary'}`;
        this.applySettings();
        this.drawTitleArt();
        renderHelpPictures($('help'));
        playSong('calm');
    }

    drawTitleArt() {
        const canvas = $('title-art');
        const cell = 26;
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        const width = cell * 6 + 16;
        const height = cell * 5 + 16;
        canvas.width = width * ratio;
        canvas.height = height * ratio;
        canvas.style.width = `${width}px`;
        canvas.style.height = `${height}px`;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.scale(ratio, ratio);
        ctx.fillStyle = COLORS.bg;
        ctx.fillRect(0, 0, width, height);
        const rows = ['......', '......', '3.....', '31.42.', '331422'];
        const board = new Array(84).fill(0);
        rows.forEach((line, i) => [...line].forEach((ch, x) => { board[(4 - i) * 6 + x] = ch === '.' ? 0 : Number(ch); }));
        drawField(ctx, { x: 8, y: 8, cell, rows: 5, board, cur: { x: 2, y: 3, rot: 1, a: 1, b: 4 }, exit: false });
    }

    // ---------- オンライン（同じシードで得点を競う） ----------

    beginOnline(match, race) {
        this.race = race;
        // 帯が出ると盤の場所が変わるので、大きさを合わせ直す
        if (!this.fieldObserver && globalThis.ResizeObserver) {
            this.fieldObserver = new ResizeObserver(() => { if (this.race) this.resize(); });
            this.fieldObserver.observe($('field'));
        }
        $('pause').hidden = true;
        this.puzzle.close();
        this.enter(match);
    }

    endOnline() {
        this.race = null;
        $('pause').hidden = false;
        this.showTitle();
    }

    // ---------- ゲームの始まり・終わり ----------

    startGame() {
        saveResume('save', null);
        const [mode, level] = nextGameOf(this.match, this.settings);
        this.enter(createGame(createSeed(), mode, level));
        this.addLog(this.match.mode === 'cpu' ? `CPU（${CPU_LEVEL_LABELS[this.match.cpu]}）との対戦を始めた` : '1人で始めた');
    }

    continueGame() {
        const match = this.savedGame();
        if (!match) { this.showTitle(); return; }
        this.enter(match);
        if (match.phase === 'play') this.resumeLeft = RESUME_SECONDS;
        this.addLog('続きから始めた');
    }

    enter(match) {
        this.match = match;
        this.brains = match.mode === 'cpu' ? [createBrain(match.cpu, 1)] : [];
        this.paused = false;
        this.resumeLeft = 0;
        this.endedAt = 0;
        this.outcome = null;
        this.logLines = [];
        this.shown = {};
        this.lastCount = 0;
        this.releaseInputs();
        this.closeDialogs();
        this.showScreen('game');
        this.resize();
        this.updateHud();
        playSong('calm');
        this.startLoop();
    }

    // 途中の保存（人が1回でも操作した、終わっていないゲームだけ）
    persist() {
        // オンラインは、ひとりの途中の保存に残さない（対戦の記録は race が持つ）
        if (this.race) { this.race.save(); return; }
        const match = this.match;
        if (!match || match.phase === 'over' || !match.log.some(entry => entry[1] === 0)) return;
        saveResume('save', { match });
    }

    flush() {
        if (!this.dirty) return;
        this.dirty = false;
        this.persist();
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

    record() {
        if (this.outcome) return;
        this.freshStats();
        this.outcome = recordGame(this.stats, this.match);
        this.keepStats();
        sendResult(this.match);
        saveResume('save', null);
        this.releaseInputs();
    }

    finish() {
        const match = this.match;
        const me = match.players[0];
        const { best } = this.outcome;
        const cpu = match.mode === 'cpu';
        const title = cpu ? (match.winner === 0 ? '勝ち！' : match.winner === 1 ? '負け' : '引き分け') : (best ? '新記録！' : 'ゲームオーバー');
        music.play(cpu ? (match.winner === 0 ? 'win' : match.winner === 1 ? 'lose' : 'notify') : (best ? 'win' : 'lose'));
        $('result-title').textContent = title;
        $('result-mode').textContent = cpu ? `CPU（${CPU_LEVEL_LABELS[match.cpu]}）と対戦` : 'ひとりで';
        $('result-main').textContent = `${formatScore(me.score)} 点`;
        const rows = [['最大の連鎖', `${me.maxChain} 連鎖`], ['消した玉', `${me.popped} 個`], ['置いた組', `${me.pieces} 組`]];
        if (cpu) rows.push(['送ったじゃま玉', `${me.sent} 個`]);
        $('result-list').innerHTML = rows.map(([name, value]) => `<dt>${name}</dt><dd>${value}</dd>`).join('');
        $('result-best').textContent = bestText(this.stats, match.mode, match.cpu);
        this.openDialog($('result'));
    }

    // ---------- ループ ----------

    startLoop() {
        this.stopLoop();
        this.last = performance.now();
        this.acc = 0;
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
        const match = this.match;
        if (!match) return;
        const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
        this.last = now;
        if (this.resumeLeft > 0) {
            const before = Math.ceil(this.resumeLeft);
            this.resumeLeft = Math.max(0, this.resumeLeft - dt);
            if (this.resumeLeft > 0 && Math.ceil(this.resumeLeft) !== before) music.play('select');
        } else if (match.phase !== 'over' && (!this.race || this.race.canPlay())) {
            this.acc += dt;
            let steps = 0;
            while (this.acc >= DT && steps < MAX_STEPS && match.phase !== 'over') {
                advance(match, this.brains, (event) => this.onEvent(event));
                this.flush();
                if (match.phase === 'countdown') this.countDown(match);
                this.acc -= DT;
                steps++;
            }
            if (steps >= MAX_STEPS) this.acc = 0;
            if (this.race && steps) {
                this.race.changed();
                if (match.phase === 'over') this.toast('ほかの人を待っています');
            }
        }
        this.render();
        this.updateHud();
        // オンラインは、ひとりの記録と結果の窓を使わない（順位は online.js が出す）
        if (match.phase === 'over' && !this.race) {
            this.record();
            if (!this.endedAt) this.endedAt = now;
            else if (now - this.endedAt > RESULT_DELAY_MS) {
                this.stopLoop();
                this.finish();
            }
        }
    }

    countDown(match) {
        const count = Math.ceil((3 * FPS - match.frame) / FPS);
        if (count !== this.lastCount) {
            this.lastCount = count;
            music.play('select');
        }
    }

    // ---------- 描画・表示 ----------

    resize() {
        if ($('screen-game').hidden) return;
        const rect = $('field').getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const scale = Math.min((rect.width - 2) / GEO.W, (rect.height - 2) / GEO.H);
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        this.canvas.style.width = `${Math.floor(GEO.W * scale)}px`;
        this.canvas.style.height = `${Math.floor(GEO.H * scale)}px`;
        this.canvas.width = Math.floor(GEO.W * scale * dpr);
        this.canvas.height = Math.floor(GEO.H * scale * dpr);
        this.swipe.setCell(CELL * scale * 0.9);
        this.render();
    }

    render() {
        const { ctx, match } = this;
        if (!ctx || !match) return;
        const k = this.canvas.width / GEO.W;
        ctx.setTransform(k, 0, 0, k, 0, 0);
        let banner = '';
        if (match.phase === 'countdown' && !this.race) banner = String(Math.ceil((3 * FPS - match.frame) / FPS));
        if (this.resumeLeft > 0) banner = String(Math.ceil(this.resumeLeft));
        drawBoard(ctx, match, { banner, reduce: this.reduceMotion.matches });
    }

    setText(id, value) {
        if (this.shown[id] === value) return;
        this.shown[id] = value;
        $(id).textContent = value;
    }

    updateHud() {
        const match = this.match;
        if (!match) return;
        this.setText('score', `${formatScore(match.players[0].score)}`);
        this.setText('level', `Lv ${levelOf(match)}`);
        this.setText('versus', match.mode === 'cpu' ? `CPU ${CPU_LEVEL_LABELS[match.cpu]}` : this.race ? 'オンライン' : 'ひとりで');
        const urgent = match.players[0].board.slice(6 * 8, 6 * 9).some(Boolean);
        playSong(urgent ? 'rush' : 'calm');
    }

    toast(value) {
        const el = $('toast');
        el.textContent = value;
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 1500);
    }

    addLog(value) {
        this.logLines.push(value);
        if (this.logLines.length > MAX_LOG) this.logLines.shift();
    }

    onEvent(event) {
        const mine = event.p === 0;
        switch (event.type) {
            case 'start':
                music.play('turn');
                break;
            case 'move':
                if (mine) music.play('select', { volume: 0.35 });
                break;
            case 'rotate':
                if (mine) music.play('select', { volume: 0.55 });
                break;
            case 'hard':
                if (mine) music.play('drop');
                break;
            case 'lock':
                if (mine) {
                    music.play('place', { volume: 0.6 });
                    this.dirty = true;   // 操作を記録し終えてから保存する
                }
                break;
            case 'pop':
                music.play('pop', { volume: mine ? 1 : 0.5 });
                if (event.chain >= 3) music.play('gain', { delay: 0.12, volume: mine ? 1 : 0.5 });
                if (event.chain >= 2) this.addLog(`${mine ? 'あなた' : 'CPU'}：${event.chain} 連鎖（+${formatScore(event.gained)}）`);
                break;
            case 'allclear':
                if (mine) this.toast('全部消した！');
                this.addLog(`${mine ? 'あなた' : 'CPU'}：全部消した`);
                break;
            case 'send':
                this.addLog(`${mine ? 'あなた' : 'CPU'}が、じゃま玉を ${event.amount} 個送った`);
                if (!mine) music.play('notify');
                break;
            case 'garbage':
                music.play('thud', { volume: mine ? 1 : 0.5 });
                break;
            default:
        }
    }

    // ---------- 入力 ----------

    playing() {
        return Boolean(this.match) && !$('screen-game').hidden && !this.paused && this.resumeLeft === 0 && !document.querySelector('dialog[open]')
            && (!this.race || this.race.canPlay());
    }

    command(command) {
        if (!this.playing()) return false;
        const ok = applyCommand(this.match, { ...command, p: 0 }, (event) => this.onEvent(event));
        this.flush();
        return ok;
    }

    // 「速く落とす」を離すのは、止まっていても通す
    softOff() {
        if (this.match) applyCommand(this.match, { type: 'soft', down: false, p: 0 });
    }

    releaseInputs() {
        for (const timer of this.repeats.values()) clearTimeout(timer);
        this.repeats.clear();
        this.padPointers.clear();
        this.swipe.cancel();
        this.swipePointer = null;
        this.softOff();
        document.querySelectorAll('.pad-btn.down').forEach(b => b.classList.remove('down'));
    }

    padDown(act, pointerId) {
        if (act === 'left' || act === 'right') {
            const dir = act === 'left' ? -1 : 1;
            this.command({ type: 'move', dir });
            const again = (wait) => this.repeats.set(pointerId, setTimeout(() => {
                this.command({ type: 'move', dir });
                again(REPEAT_EVERY);
            }, wait));
            again(REPEAT_DELAY);
        } else if (act === 'soft') this.command({ type: 'soft', down: true });
        else if (act === 'hard') this.command({ type: 'hard' });
        else this.command({ type: 'rotate', dir: act === 'cw' ? 1 : -1 });
    }

    onPadDown(event) {
        const button = event.target.closest('.pad-btn');
        if (!button || !this.playing() || event.button > 0) return;
        const act = button.dataset.act;
        this.padPointers.set(event.pointerId, { act, button });
        button.classList.add('down');
        try { button.setPointerCapture(event.pointerId); } catch { /* 取れなくても遊べる */ }
        this.padDown(act, event.pointerId);
        event.preventDefault();
    }

    onPadUp(event) {
        const pressed = this.padPointers.get(event.pointerId);
        if (!pressed) return;
        this.padPointers.delete(event.pointerId);
        pressed.button.classList.remove('down');
        clearTimeout(this.repeats.get(event.pointerId));
        this.repeats.delete(event.pointerId);
        if (pressed.act === 'soft') this.softOff();
    }

    swipeCommands(commands) {
        for (const command of commands) {
            if (command.type === 'soft' && !command.down) this.softOff();
            else this.command(command);
        }
    }

    onFieldDown(event) {
        if (!this.playing() || event.button > 0 || this.swipePointer !== null) return;
        this.swipePointer = event.pointerId;
        try { $('field').setPointerCapture(event.pointerId); } catch { /* 取れなくても遊べる */ }
        this.swipe.down(event.clientX, event.clientY, event.timeStamp);
        event.preventDefault();
    }

    onFieldMove(event) {
        if (event.pointerId === this.swipePointer) this.swipeCommands(this.swipe.move(event.clientX, event.clientY, event.timeStamp));
    }

    onFieldUp(event) {
        if (event.pointerId !== this.swipePointer) return;
        this.swipePointer = null;
        this.swipeCommands(event.type === 'pointercancel' ? this.swipe.cancel() : this.swipe.up(event.clientX, event.clientY, event.timeStamp));
    }

    // ---------- 一時停止・ダイアログ ----------

    // 止める（ダイアログは出さない）
    holdGame() {
        // オンラインは止められない。指だけ離す
        if (this.race) {
            this.releaseInputs();
            this.race.save();
            return false;
        }
        if (!this.match || this.paused || $('screen-game').hidden || this.match.phase === 'over') return false;
        this.paused = true;
        this.releaseInputs();
        this.stopLoop();
        this.persist();
        return true;
    }

    pause(note = '') {
        if (this.holdGame()) this.openMenu(note);
    }

    resume() {
        if (!this.match || !this.paused) return;
        this.paused = false;
        if (this.match.phase === 'play') {
            this.resumeLeft = RESUME_SECONDS;
            music.play('select');
        }
        this.startLoop();
    }

    openMenu(note = '') {
        $('pause-note').textContent = note;
        $('log').innerHTML = [...this.logLines].reverse().map(line => `<li>${line}</li>`).join('');
        this.openDialog($('menu-dialog'));
    }

    openDialog(dialog) {
        if (dialog.open) return;
        try { dialog.showModal(); } catch { dialog.setAttribute('open', ''); }
        dialog.querySelector('h2')?.focus();
    }

    closeDialogs() {
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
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

        const away = () => this.pause('画面を離れたので、一時停止しました');
        document.addEventListener('visibilitychange', () => { if (document.hidden) away(); });
        window.addEventListener('blur', away);
        window.addEventListener('pagehide', () => { this.pause(); this.persist(); });

        document.querySelectorAll('.mode-btn').forEach(b => b.addEventListener('click', () => this.setSetting('mode', b.dataset.mode)));
        document.querySelectorAll('.level-btn').forEach(b => b.addEventListener('click', () => this.setSetting(this.settings.mode === 'puzzle' ? 'puzzleLevel' : 'level', b.dataset.level)));
        guardStart($('start'), () => (this.settings.mode !== 'puzzle' && this.savedGame() ? {} : null), () => (this.settings.mode === 'puzzle' ? this.puzzle.open() : this.startGame()));
        $('resume').addEventListener('click', () => this.continueGame());
        $('again').addEventListener('click', () => { $('result').close(); this.startGame(); });
        $('result-home').addEventListener('click', () => this.showTitle());
        // 結果の窓は閉じさせない（閉じると「もう一度」に戻れない）
        $('result').addEventListener('cancel', (e) => e.preventDefault());
        $('pause').addEventListener('click', () => this.pause());
        $('resume-game').addEventListener('click', () => $('menu-dialog').close());
        $('new-game').addEventListener('click', () => { this.menuAction = 'new'; $('menu-dialog').close(); });
        $('menu-dialog').addEventListener('close', () => {
            const action = this.menuAction;
            this.menuAction = null;
            if ($('screen-game').hidden) return;
            if (action === 'new') this.startGame();
            else this.resume();
        });
        $('home').addEventListener('click', () => {
            if (this.race && this.onlineLeave) { this.onlineLeave(); return; }
            this.persist();
            this.showTitle();
        });

        const openHelp = () => this.openDialog($('help'));
        $('open-help-title').addEventListener('click', openHelp);
        $('open-help-game').addEventListener('click', () => { this.holdGame(); openHelp(); });
        $('open-help-puzzle').addEventListener('click', openHelp);
        $('help').addEventListener('click', (e) => { if (e.target.closest('.close')) $('help').close(); });
        $('help').addEventListener('close', () => { if (!$('screen-game').hidden && this.paused) this.openMenu(); });
    }
}
