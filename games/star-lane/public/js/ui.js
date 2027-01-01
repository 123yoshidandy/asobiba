/**
 * 画面の流れ（タイトル・ゲーム・一時停止・結果）と、指の操作・描画のループ
 *
 * 時間は 60 分の 1 秒の固定の刻みで進め、描画の速さ（requestAnimationFrame）には依存しない
 * 指は画面のどこをなぞってもよく、動いた分だけ機体が動く。たまった分は、次の刻みでまとめて入れる
 */

import { FPS, W, H, STAGES, LEVEL_LABELS, createGame, applyCommand, step, restore, normalizeLevel } from './game.js';
import { drawField } from './render.js';
import { renderHelpPictures } from './help-pictures.js';
import { createSeed } from './random.js';
import { bestText, formatScore, normalizeStats, recordGame } from './stats.js';
import { load, save, saveResume } from './storage.js';
import { guardStart } from './safe-storage.js';
import { music, playSong } from './music.js';
import { sendResult } from './send-result.js';
import { MOVE_RANGE, moveStep } from './race-adapter.js';
import { initVibrate, vibrate, HIT, MISS } from './vibrate.js';

initVibrate('star-lane.vibrate');

const DT = 1 / FPS;
const MAX_STEPS = 6;
const MAX_LOG = 40;
const COUNT_SECONDS = 3;        // 再開の前の数え
const RESULT_DELAY_MS = 900;
const SAVE_EVERY = FPS * 5;

const $ = (id) => document.getElementById(id);

export default class UI {
    constructor() {
        this.level = normalizeLevel(load('settings')?.level);
        this.stats = normalizeStats(load('stats'));
        this.state = null;
        this.paused = false;
        this.countLeft = 0;
        this.logLines = [];
        this.blasts = [];
        this.drag = null;           // { id, x, y }
        this.pending = { dx: 0, dy: 0 };
        this.scale = 1;
        this.raf = 0;
        this.reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
        this.race = null;              // オンラインの対戦の進め方（solo-race-kit の SoloRaceSession。online.js が渡す）
        this.onlineLeave = null;       // オンラインの対戦中の「ホーム」（online.js が決める。確認してから部屋を出る）
        this.canvas = $('board');
        this.ctx = this.canvas.getContext('2d');
        this.bind();
    }

    // ---------- タイトル ----------

    applySettings() {
        document.querySelectorAll('.level-btn').forEach(b => b.setAttribute('aria-checked', String(b.dataset.level === this.level)));
        $('record').textContent = bestText(this.stats, this.level);
    }

    setLevel(level) {
        this.level = normalizeLevel(level);
        save('settings', { level: this.level });
        this.applySettings();
    }

    showScreen(name) {
        $('screen-title').hidden = name !== 'title';
        $('screen-game').hidden = name !== 'game';
    }

    savedGame() {
        return restore(load('save'));
    }

    showTitle() {
        this.stopLoop();
        this.state = null;
        this.closeDialogs();
        this.showScreen('title');
        const saved = this.savedGame();
        $('resume').hidden = !saved;
        $('resume').textContent = saved ? `続きから（${saved.stage} 面・${LEVEL_LABELS[saved.level]}）` : '続きから';
        $('start').className = `btn ${saved ? 'secondary' : 'primary'}`;
        this.applySettings();
        this.drawTitleArt();
        renderHelpPictures($('help'));
        playSong('flight');
    }

    drawTitleArt() {
        const canvas = $('title-art');
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        const [width, height] = [240, 150];
        canvas.width = width * ratio;
        canvas.height = height * ratio;
        canvas.style.width = `${width}px`;
        canvas.style.height = `${height}px`;
        ctx.scale(ratio, ratio);
        const scene = {
            frame: 0, stage: 1, boss: null,
            player: { x: 120, y: 118, inv: 0, lives: 1 },
            shots: [{ x: 120, y: 85 }, { x: 120, y: 55 }],
            drops: [{ x: 196, y: 100 }],
            enemies: [{ kind: 'drone', x: 120, y: 24 }, { kind: 'weaver', x: 60, y: 50 }, { kind: 'turret', x: 188, y: 40 }],
            bullets: [{ x: 70, y: 82, r: 5 }, { x: 170, y: 76, r: 5 }]
        };
        drawField(ctx, scene, { reduce: true });
    }

    // ---------- オンライン（同じシードで得点を競う） ----------

    beginOnline(state, race) {
        this.race = race;
        // 帯が出ると盤の場所が変わるので、大きさを合わせ直す
        if (!this.fieldObserver && globalThis.ResizeObserver) {
            this.fieldObserver = new ResizeObserver(() => { if (this.race) this.resize(); });
            this.fieldObserver.observe($('field'));
        }
        $('pause').hidden = true;
        this.enter(state);
    }

    endOnline() {
        this.race = null;
        $('pause').hidden = false;
        this.showTitle();
    }

    // ---------- 始まりと終わり ----------

    // level を渡すのは「もう一度」「最初から」（今の回と同じ難しさ。続きからは、タイトルの選択と違うことがある）
    startGame(level = this.level) {
        saveResume('save', null);
        this.enter(createGame(createSeed(), level));
        this.addLog(`${LEVEL_LABELS[level]}で出発した`);
    }

    continueGame() {
        const state = this.savedGame();
        if (!state) { this.showTitle(); return; }
        this.enter(state);
        this.startCount();
        this.addLog('続きから始めた');
    }

    enter(state) {
        this.state = state;
        this.paused = false;
        this.countLeft = 0;
        this.endedAt = 0;
        this.outcome = null;
        this.logLines = [];
        this.blasts = [];
        this.shown = {};
        this.releaseDrag();
        this.closeDialogs();
        this.showScreen('game');
        this.resize();
        this.updateHud();
        playSong(state.boss ? 'boss' : 'flight');
        this.startLoop();
    }

    // 途中の保存（動かしたことのある、終わっていない回だけ）
    persist() {
        // オンラインは、ひとりの途中の保存に残さない（対戦の記録は race が持つ）
        if (this.race) { this.race.save(); return; }
        const state = this.state;
        if (state?.phase === 'play' && state.log.length) saveResume('save', state);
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
        this.outcome = recordGame(this.stats, this.state);
        this.keepStats();
        sendResult(this.state);
        saveResume('save', null);
        this.releaseDrag();
    }

    finish() {
        const state = this.state;
        const clear = state.phase === 'clear';
        music.play(clear || this.outcome.best ? 'win' : 'lose');
        $('result-title').textContent = clear ? '全面突破！' : (this.outcome.best ? '新記録！' : 'ゲームオーバー');
        $('result-mode').textContent = LEVEL_LABELS[state.level];
        $('result-main').textContent = `${formatScore(state.score)} 点`;
        const rows = [['着いた面', `${state.stage} / ${STAGES}`], ['落とした敵', `${state.kills}`], ['残りの機体', `${state.player.lives}`]];
        $('result-list').innerHTML = rows.map(([name, value]) => `<dt>${name}</dt><dd>${value}</dd>`).join('');
        $('result-best').textContent = bestText(this.stats, state.level);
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

    startCount() {
        this.countLeft = COUNT_SECONDS;
        music.play('select');
    }

    tick() {
        const state = this.state;
        const { dx, dy } = this.pending;
        if (this.race) {
            // オンラインの記録は整数の動きにする。送れなかった端数は、次の刻みに回す
            const mx = moveStep(dx);
            const my = moveStep(dy);
            if (mx || my) applyCommand(state, { type: 'move', dx: mx, dy: my });
            const rest = (value) => Math.max(-MOVE_RANGE, Math.min(MOVE_RANGE, value));
            this.pending = { dx: rest(dx - mx), dy: rest(dy - my) };
        } else if (dx || dy) {
            applyCommand(state, { type: 'move', dx, dy });
            this.pending = { dx: 0, dy: 0 };
        }
        step(state, (event) => this.onEvent(event));
        for (const b of this.blasts) b.age++;
        this.blasts = this.blasts.filter(b => b.age < 20);
        if (state.frame % SAVE_EVERY === 0) this.persist();
    }

    frame(now) {
        const state = this.state;
        if (!state) return;
        const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
        this.last = now;
        if (this.countLeft > 0) {
            const before = Math.ceil(this.countLeft);
            this.countLeft = Math.max(0, this.countLeft - dt);
            if (this.countLeft > 0 && Math.ceil(this.countLeft) !== before) music.play('select');
        } else if (state.phase === 'play' && (!this.race || this.race.canPlay())) {
            this.acc += dt;
            let steps = 0;
            while (this.acc >= DT && steps < MAX_STEPS && state.phase === 'play') {
                this.tick();
                this.acc -= DT;
                steps++;
            }
            if (steps >= MAX_STEPS) this.acc = 0;
            if (this.race && steps) {
                this.race.changed();
                if (state.phase !== 'play') this.toast('ほかの人を待っています');
            }
        }
        this.render();
        this.updateHud();
        // オンラインは、ひとりの記録と結果の窓を使わない（順位は online.js が出す）
        if (state.phase !== 'play' && !this.race) {
            this.record();
            if (!this.endedAt) this.endedAt = now;
            else if (now - this.endedAt > RESULT_DELAY_MS) {
                this.stopLoop();
                this.finish();
            }
        }
    }

    // ---------- 描画・表示 ----------

    resize() {
        if ($('screen-game').hidden) return;
        const rect = $('field').getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        this.scale = Math.min(rect.width / W, rect.height / H);
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        this.canvas.style.width = `${Math.floor(W * this.scale)}px`;
        this.canvas.style.height = `${Math.floor(H * this.scale)}px`;
        this.canvas.width = Math.floor(W * this.scale * dpr);
        this.canvas.height = Math.floor(H * this.scale * dpr);
        this.render();
    }

    render() {
        const { ctx, state } = this;
        if (!ctx || !state) return;
        const k = this.canvas.width / W;
        ctx.setTransform(k, 0, 0, k, 0, 0);
        let banner = '';
        let sub = '';
        if (this.countLeft > 0) {
            banner = String(Math.ceil(this.countLeft));
            sub = '指を置いて、なぞって動かす';
        } else if (state.phase === 'play' && state.stageFrame < 100) {
            banner = `${state.stage} 面`;
            sub = state.stage === 1 ? '画面のどこでも、なぞって動かす' : '';
        }
        drawField(ctx, state, { blasts: this.blasts, banner, sub, reduce: this.reduceMotion.matches });
    }

    setText(id, value) {
        if (this.shown[id] === value) return;
        this.shown[id] = value;
        $(id).textContent = value;
    }

    updateHud() {
        const state = this.state;
        if (!state) return;
        this.setText('score', formatScore(state.score));
        this.setText('lives', `機体 ${state.player.lives}`);
        this.setText('stage', `${state.stage} 面`);
    }

    toast(value) {
        const el = $('toast');
        el.textContent = value;
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 1600);
    }

    addLog(value) {
        this.logLines.push(value);
        if (this.logLines.length > MAX_LOG) this.logLines.shift();
    }

    blast(event, size) {
        this.blasts.push({ x: event.x, y: event.y, age: 0, size });
    }

    onEvent(event) {
        switch (event.type) {
            case 'boom':
                this.blast(event, 1.2);
                music.play('capture', { volume: 0.5 });
                break;
            case 'hurt':
                this.blast(event, 2.5);
                music.play('pay');
                vibrate(MISS);
                this.addLog('弾に当たった');
                break;
            case 'power':
                music.play('gain');
                break;
            case 'boss':
                music.play('notify');
                playSong('boss');
                this.toast(`${event.name} があらわれた`);
                this.addLog(`${event.name} があらわれた`);
                break;
            case 'bossdown':
                this.blast(event, 5);
                vibrate(HIT);
                music.play('gain');
                playSong('flight');
                this.addLog(`${this.state.stage} 面の親玉を落とした`);
                break;
            case 'stage':
                music.play('turn');
                this.addLog(`${event.stage} 面に入った`);
                this.persist();
                break;
            default:
        }
    }

    // ---------- 指の操作 ----------

    playing() {
        return Boolean(this.state) && !$('screen-game').hidden && !this.paused && this.countLeft === 0 && !document.querySelector('dialog[open]')
            && (!this.race || this.race.canPlay());
    }

    releaseDrag() {
        this.drag = null;
        this.pending = { dx: 0, dy: 0 };
    }

    onDown(event) {
        if (event.button > 0 || this.drag || event.target.closest('button, a')) return;
        this.drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
        try { $('screen-game').setPointerCapture(event.pointerId); } catch { /* 取れなくても遊べる */ }
        event.preventDefault();
    }

    onMove(event) {
        const drag = this.drag;
        if (!drag || event.pointerId !== drag.id) return;
        // 数えの間に指を置き直しても、機体は飛ばない
        if (this.playing()) {
            this.pending.dx += (event.clientX - drag.x) / this.scale;
            this.pending.dy += (event.clientY - drag.y) / this.scale;
        }
        drag.x = event.clientX;
        drag.y = event.clientY;
    }

    onUp(event) {
        if (this.drag?.id === event.pointerId) this.drag = null;
    }

    // ---------- 一時停止・ダイアログ ----------

    // 止める（ダイアログは出さない）
    holdGame() {
        // オンラインは止められない。指だけ離す
        if (this.race) {
            this.releaseDrag();
            this.race.save();
            return false;
        }
        if (!this.state || this.paused || $('screen-game').hidden || this.state.phase !== 'play') return false;
        this.paused = true;
        this.releaseDrag();
        this.stopLoop();
        this.persist();
        return true;
    }

    pause(note = '') {
        if (this.holdGame()) this.openMenu(note);
    }

    resume() {
        if (!this.state || !this.paused) return;
        this.paused = false;
        this.startCount();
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
        const screen = $('screen-game');
        screen.addEventListener('pointerdown', (e) => this.onDown(e));
        screen.addEventListener('pointermove', (e) => this.onMove(e));
        screen.addEventListener('pointerup', (e) => this.onUp(e));
        screen.addEventListener('pointercancel', (e) => this.onUp(e));
        screen.addEventListener('contextmenu', (e) => e.preventDefault());
        window.addEventListener('resize', () => this.resize());
        window.addEventListener('orientationchange', () => setTimeout(() => this.resize(), 200));

        const away = () => this.pause('画面を離れたので、一時停止しました');
        document.addEventListener('visibilitychange', () => { if (document.hidden) away(); });
        window.addEventListener('blur', away);
        window.addEventListener('pagehide', () => { this.pause(); this.persist(); });

        document.querySelectorAll('.level-btn').forEach(b => b.addEventListener('click', () => this.setLevel(b.dataset.level)));
        guardStart($('start'), () => (this.savedGame() ? {} : null), () => this.startGame());
        $('resume').addEventListener('click', () => this.continueGame());
        $('again').addEventListener('click', () => { $('result').close(); this.startGame(this.state?.level); });
        // 結果の窓は Esc や「戻る」で閉じない（開き直すボタンがない）
        $('result').addEventListener('cancel', (e) => e.preventDefault());
        $('result-home').addEventListener('click', () => this.showTitle());
        $('pause').addEventListener('click', () => this.pause());
        $('resume-game').addEventListener('click', () => $('menu-dialog').close());
        $('new-game').addEventListener('click', () => { this.menuAction = 'new'; $('menu-dialog').close(); });
        $('menu-dialog').addEventListener('close', () => {
            const action = this.menuAction;
            this.menuAction = null;
            if ($('screen-game').hidden) return;
            if (action === 'new') this.startGame(this.state?.level);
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
        $('help').addEventListener('click', (e) => { if (e.target.closest('.close')) $('help').close(); });
        $('help').addEventListener('close', () => { if (!$('screen-game').hidden && this.paused) this.openMenu(); });
    }
}
