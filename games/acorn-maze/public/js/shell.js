// packages/shell-kit 0.1.4 からコピーしたファイル。ここでは直さず、packages/shell-kit で直してから同期する
/**
 * 画面の流れの土台（タイトル・ゲーム・一時停止・結果・遊び方）と、固定の刻みのループ
 *
 * 時間は 60 分の 1 秒の固定の刻みで進め、画面の速さ（requestAnimationFrame）には左右されない
 * 動くものがないとき・一時停止・ダイアログの間・画面が隠れているときは、ループを止めて描き直さない
 * ゲームごとの中身は ui.js が受け持つ
 */

import { LEVELS, LEVEL_LABELS, FPS, step, normalizeLevel } from './game.js';
import { bestText, formatScore, normalizeStats, recordGame } from './stats.js';
import { load, save, saveResume } from './storage.js';
import { guardStart } from './safe-storage.js';
import { music } from './music.js';
import { sendResult } from './send-result.js';

const DT = 1 / FPS;
const MAX_STEPS = 6;
const MAX_LOG = 40;
const COUNT_SECONDS = 3;
const RESULT_DELAY_MS = 900;

export const $ = (id) => document.getElementById(id);

// 成績は別のタブも同じ鍵に書くので、足す直前に読み直して、この1局の分だけを足す（add が holder.stats を書き換える。戻り値は add のもの）
// 書けなかった端末では holder.unsaved を立て、次からは読み直さずに、画面に持っている値へ足していく
export function recordStats(holder, add, { load, save, normalize, key = 'stats' }) {
    if (!holder.unsaved) holder.stats = normalize(load(key));
    const result = add();
    save(key, holder.stats);
    holder.unsaved = JSON.stringify(load(key)) !== JSON.stringify(holder.stats);
    return result;
}

export default class Shell {
    constructor(width, height) {
        this.size = { width, height };
        const settings = load('settings');
        this.level = normalizeLevel(settings?.level);
        this.stats = normalizeStats(load('stats'));
        this.state = null;
        this.paused = false;
        this.countLeft = 0;
        this.counts = false;        // true：再開の前に3つ数える
        this.logLines = [];
        this.scale = 1;
        this.raf = 0;
        this.reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
        this.canvas = $('board');
        this.ctx = this.canvas.getContext('2d');
        this.bind();
    }

    // ---------- ゲームごとに上書きするもの ----------

    savedGame() { return null; }
    resumeLabel() { return '続きから'; }
    newGame() { return null; }
    animating() { return this.state?.phase === 'play'; }
    draw() {}
    updateHud() {}
    onEvent() {}
    afterStep() {}
    drawTitleArt() {}
    result() { return { title: '終了', rows: [] }; }
    titleChanged() {}
    renderHelp() {}          // 遊び方の絵（タイトルに出るたびに描く）

    // ---------- タイトル ----------

    applySettings() {
        document.querySelectorAll('.level-btn').forEach(b => b.setAttribute('aria-checked', String(b.dataset.level === this.level)));
        $('record').textContent = bestText(this.stats, this.level);
        this.titleChanged();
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

    showTitle() {
        this.stopLoop();
        this.state = null;
        this.closeDialogs();
        this.showScreen('title');
        const saved = this.savedGame();
        $('resume').hidden = !saved;
        $('resume').textContent = saved ? this.resumeLabel(saved) : '続きから';
        $('start').className = `btn ${saved ? 'secondary' : 'primary'}`;
        this.applySettings();
        this.drawTitleArt();
        this.renderHelp();
    }

    // ---------- 始まりと終わり ----------

    startGame() {
        saveResume('save', null);
        this.enter(this.newGame());
        this.addLog(`${LEVEL_LABELS[this.state.level]}で始めた`);
    }

    continueGame() {
        const state = this.savedGame();
        if (!state) { this.showTitle(); return; }
        this.enter(state);
        if (this.counts) this.startCount();
        this.startLoop();
        this.addLog('続きから始めた');
    }

    enter(state) {
        this.stopLoop();
        this.state = state;
        this.paused = false;
        this.countLeft = 0;
        this.endedAt = 0;
        this.outcome = null;
        this.logLines = [];
        this.shown = {};
        this.releaseDrag();
        this.closeDialogs();
        this.showScreen('game');
        this.resize();
        this.updateHud();
        this.startLoop();
    }

    // 途中の保存（動かしたことのある、終わっていない回だけ）
    persist() {
        const state = this.state;
        if (state?.phase === 'play' && state.log.length) saveResume('save', state);
    }

    record() {
        if (this.outcome) return;
        this.outcome = recordStats(this, () => recordGame(this.stats, this.state), { load, save, normalize: normalizeStats });
        sendResult(this.state);
        saveResume('save', null);
        this.releaseDrag();
    }

    finish() {
        const state = this.state;
        const clear = state.phase === 'clear';
        music.play(clear ? 'win' : 'lose');
        const info = this.result(state);
        $('result-title').textContent = info.title;
        $('result-mode').textContent = LEVEL_LABELS[state.level];
        $('result-main').textContent = `${formatScore(state.score)} 点`;
        $('result-list').innerHTML = info.rows.map(([name, value]) => `<dt>${name}</dt><dd>${value}</dd>`).join('');
        $('result-best').textContent = bestText(this.stats, state.level);
        this.resultState = state;
        this.openDialog($('result'));
    }

    // ---------- ループ ----------

    startLoop() {
        if (this.raf || !this.state || this.paused || document.hidden) return;
        this.last = performance.now();
        this.acc = 0;
        const frame = (now) => {
            this.raf = 0;
            if (this.frame(now)) this.raf = requestAnimationFrame(frame);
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
        this.render();
    }

    // 戻り値：次の回も呼ぶか
    frame(now) {
        const state = this.state;
        if (!state || this.paused) return false;
        const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
        this.last = now;
        if (this.countLeft > 0) {
            const before = Math.ceil(this.countLeft);
            this.countLeft = Math.max(0, this.countLeft - dt);
            if (Math.ceil(this.countLeft) !== before) {
                if (this.countLeft > 0) music.play('select');
                this.render();
            }
            return true;
        }
        if (this.animating()) {
            this.acc += dt;
            let steps = 0;
            while (this.acc >= DT && steps < MAX_STEPS && this.animating()) {
                step(state, (event) => this.onEvent(event));
                this.afterStep();
                this.acc -= DT;
                steps++;
            }
            if (steps >= MAX_STEPS) this.acc = 0;
            if (steps) {
                this.render();
                this.updateHud();
            }
        }
        if (state.phase !== 'play') {
            this.record();
            if (!this.endedAt) this.endedAt = now;
            else if (now - this.endedAt > RESULT_DELAY_MS) {
                this.render();
                this.finish();
                return false;
            }
            return true;
        }
        return this.animating();
    }

    // ---------- 描画・表示 ----------

    resize() {
        if ($('screen-game').hidden) return;
        const rect = $('field').getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const { width, height } = this.size;
        this.scale = Math.min((rect.width - 2) / width, (rect.height - 2) / height);
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        this.canvas.style.width = `${Math.floor(width * this.scale)}px`;
        this.canvas.style.height = `${Math.floor(height * this.scale)}px`;
        this.canvas.width = Math.floor(width * this.scale * dpr);
        this.canvas.height = Math.floor(height * this.scale * dpr);
        this.render();
    }

    render() {
        const { ctx, state } = this;
        if (!ctx || !state) return;
        const k = this.canvas.width / this.size.width;
        ctx.setTransform(k, 0, 0, k, 0, 0);
        this.draw(ctx, state);
    }

    setText(id, value) {
        if (this.shown[id] === value) return;
        this.shown[id] = value;
        $(id).textContent = value;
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

    // ---------- 指の操作 ----------

    playing() {
        return Boolean(this.state) && !$('screen-game').hidden && !this.paused && this.countLeft === 0
            && this.state.phase === 'play' && !document.querySelector('dialog[open]');
    }

    releaseDrag() {
        this.drag = null;
    }

    // 画面の座標を、盤の座標にする
    toBoard(event) {
        const rect = this.canvas.getBoundingClientRect();
        return { x: (event.clientX - rect.left) / this.scale, y: (event.clientY - rect.top) / this.scale };
    }

    onDown(event) {
        if (event.button > 0 || this.drag || event.target.closest('button, a') || !this.playing()) return;
        this.drag = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
        try { $('screen-game').setPointerCapture(event.pointerId); } catch { /* 取れなくても遊べる */ }
        event.preventDefault();
    }

    onMove() {}
    onUp() { this.drag = null; }

    // ---------- 一時停止・ダイアログ ----------

    // 止める（ダイアログは出さない）
    holdGame() {
        if (!this.state || this.paused || $('screen-game').hidden || this.state.phase !== 'play') return false;
        this.paused = true;
        this.releaseDrag();
        this.stopLoop();
        this.render();
        this.persist();
        return true;
    }

    // 結果の窓を Esc などで閉じたあと、もう一度開く。結果をまだ出していなければ false
    reopenResult() {
        if (!this.state || this.resultState !== this.state || this.state.phase === 'play') return false;
        this.openDialog($('result'));
        return true;
    }

    pause(note = '') {
        if (this.holdGame()) this.openMenu(note);
    }

    resume() {
        if (!this.state || !this.paused) return;
        this.paused = false;
        if (this.counts) this.startCount();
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
        screen.addEventListener('pointermove', (e) => { if (this.drag?.id === e.pointerId) this.onMove(e); });
        screen.addEventListener('pointerup', (e) => { if (this.drag?.id === e.pointerId) this.onUp(e); });
        screen.addEventListener('pointercancel', (e) => { if (this.drag?.id === e.pointerId) { this.releaseDrag(); this.render(); } });
        screen.addEventListener('contextmenu', (e) => e.preventDefault());
        // iPhone は、touch-action を付けていても、素早い連打で拡大したり虫めがねを出したりすることがある
        // 指を置いた時に受けた（pointerdown を打ち消した）タッチだけ、続く touchstart でも打ち消す。click で受ける所はそのまま
        let down = null;
        screen.addEventListener('pointerdown', (e) => { down = e; }, true);
        screen.addEventListener('touchstart', (e) => { if (down?.defaultPrevented && e.cancelable) e.preventDefault(); }, { passive: false });
        window.addEventListener('resize', () => this.resize());
        window.addEventListener('orientationchange', () => setTimeout(() => this.resize(), 200));

        const away = () => this.pause('画面を離れたので、一時停止しました');
        document.addEventListener('visibilitychange', () => { if (document.hidden) away(); });
        window.addEventListener('blur', away);
        window.addEventListener('pagehide', () => { this.pause(); this.persist(); });

        document.querySelectorAll('.level-btn').forEach(b => b.addEventListener('click', () => this.setLevel(b.dataset.level)));
        guardStart($('start'), () => (this.savedGame() ? {} : null), () => this.startGame());
        $('resume').addEventListener('click', () => this.continueGame());
        $('again').addEventListener('click', () => { $('result').close(); this.startGame(); });
        $('result-home').addEventListener('click', () => this.showTitle());
        $('pause').addEventListener('click', () => { if (!this.reopenResult()) this.pause(); });
        $('resume-game').addEventListener('click', () => $('menu-dialog').close());
        $('new-game').addEventListener('click', () => { this.menuAction = 'new'; $('menu-dialog').close(); });
        $('menu-dialog').addEventListener('close', () => {
            const action = this.menuAction;
            this.menuAction = null;
            if ($('screen-game').hidden) return;
            if (action === 'new') this.startGame();
            else this.resume();
        });
        $('home').addEventListener('click', () => { this.persist(); this.showTitle(); });

        const openHelp = () => this.openDialog($('help'));
        $('open-help-title').addEventListener('click', openHelp);
        $('open-help-game').addEventListener('click', () => { this.holdGame(); openHelp(); });
        $('help').addEventListener('click', (e) => { if (e.target.closest('.close')) $('help').close(); });
        $('help').addEventListener('close', () => { if (!$('screen-game').hidden && this.paused) this.openMenu(); });
    }
}

export { LEVELS };
