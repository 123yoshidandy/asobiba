// packages/shell-kit 0.1.4 からコピーしたファイル。ここでは直さず、packages/shell-kit で直してから同期する
/**
 * 画面の流れの土台（タイトル・ゲーム・一時停止・結果・遊び方）と、固定の刻みのループ
 * 時間は 60 分の 1 秒の固定の刻みで進め、画面の速さには左右されない
 * 一時停止・ダイアログの間・画面が隠れているときは、ループを止める
 * ゲームごとの違いは、ui.js でこのクラスを継いで、下の「ゲームごとに上書きするもの」を書き換える
 */

import { bestText, normalizeStats, recordGame } from './stats.js';
import * as storage from './storage.js';
import { guardStart } from './safe-storage.js';
import { createSeed } from './random.js';
import { music } from './music.js';
import { sendResult } from './send-result.js';

const { load, save } = storage;
// 途中の保存の書き方は、storage.js に saveResume があればそれを使う（ないゲームは save）
const saveResume = storage.saveResume ?? storage.save;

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
    // rules：ゲームの game.js（LEVEL_LABELS・FPS・normalizeLevel・createGame・restore・outcomeOf）
    constructor(rules) {
        this.rules = rules;
        this.settings = load('settings') ?? {};
        this.level = rules.normalizeLevel(this.settings.level);
        this.stats = normalizeStats(load('stats'));
        this.state = null;
        this.paused = false;
        this.countLeft = 0;
        this.counts = false;        // true：再開の前に3つ数える
        this.countMovingOnly = false; // true：数えるのは、動くもの（animating）があるときだけ
        this.logLines = [];
        this.shown = {};
        this.raf = 0;
        this.reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    }

    // ---------- ゲームごとに上書きするもの ----------

    animating() { return this.state?.phase === 'play'; }
    tick() {}
    render() {}
    resize() {}
    updateHud() {}
    onEvent() {}
    entered() {}
    release() {}
    left() {}                            // 対局からタイトルへ戻るとき
    resumed() {}                         // 一時停止から戻るとき
    resetCount() {}                      // 対局の画面に入るとき（数える表示の片付け）
    drawTitleArt() {}
    result() { return { title: '終了', main: '', rows: [] }; }
    newOptions() { return {}; }          // 次の回の設定（createGame に足す）
    modeLabel(state) { return this.rules.LEVEL_LABELS[state.level]; }
    recordResult(state) { return recordGame(this.stats, state.level, this.rules.outcomeOf(state)); }   // 終わった回を記録する。{ best }
    recordText() { return bestText(this.stats, this.state?.level ?? this.level); }
    // 結果の窓の記録の行（2人で遊んだ回は出さない）
    bestLine(state) { return state.mode === 'two' ? '' : `${this.outcome?.best ? '自己最高を更新！ ' : ''}${this.recordText()}`; }
    applyOptions() {}                    // タイトルの設定の表示
    again() { $('result').close(); this.startGame(); }
    leaveResult() { this.showTitle(); }
    goHome() { this.persist(); this.showTitle(); }

    // ---------- タイトル ----------

    saveSettings(patch = { level: this.level }) {
        this.settings = { ...this.settings, ...patch };
        save('settings', this.settings);
    }

    applySettings() {
        document.querySelectorAll('.level-btn').forEach(b => b.setAttribute('aria-checked', String(b.dataset.level === this.level)));
        this.applyOptions();
        $('record').textContent = this.recordText();
    }

    setLevel(level) {
        this.level = this.rules.normalizeLevel(level);
        this.saveSettings();
        this.applySettings();
    }

    showScreen(name) {
        $('screen-title').hidden = name !== 'title';
        $('screen-game').hidden = name !== 'game';
    }

    savedGame() { return this.rules.restore(load('save')); }

    showTitle() {
        this.stopLoop();
        if (this.state) this.left();
        this.state = null;
        this.release();
        this.closeDialogs();
        this.showScreen('title');
        const saved = this.savedGame();
        $('resume').hidden = !saved;
        $('start').className = `btn ${saved ? 'secondary' : 'primary'}`;
        this.applySettings();
        this.drawTitleArt();
    }

    // ---------- 始まりと終わり ----------

    startGame() {
        // 「もう一度」「最初から」は、今の回と同じ遊び方（続きからは、タイトルの選択と違うことがある）
        saveResume('save', null);
        this.enter(this.rules.createGame({ level: this.state?.level ?? this.level, seed: createSeed(), ...this.newOptions() }));
        this.addLog(`${this.modeLabel(this.state)}で始めた`);
    }

    continueGame() {
        const state = this.savedGame();
        if (!state) { this.showTitle(); return; }
        this.enter(state);
        this.addLog('続きから始めた');
        this.countBeforePlay();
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
        this.release();
        this.closeDialogs();
        this.showScreen('game');
        this.resetCount();
        this.entered();
        this.resize();
        this.updateHud();
        this.startLoop();
    }

    // 途中の保存（操作したことのある、終わっていない回だけ）
    persist() {
        const state = this.state;
        if (state?.phase === 'play' && state.log.length) saveResume('save', state);
    }

    record() {
        if (this.outcome) return;
        this.outcome = recordStats(this, () => this.recordResult(this.state), { load, save, normalize: normalizeStats });
        sendResult(this.state);
        saveResume('save', null);
        this.release();
    }

    finish() {
        const state = this.state;
        const info = this.result(state);
        const { won, draw } = this.rules.outcomeOf(state);
        music.play(won ? 'win' : draw ? 'notify' : 'lose');
        $('result-title').textContent = info.title;
        $('result-mode').textContent = this.modeLabel(state);
        $('result-main').textContent = info.main;
        const list = $('result-list');
        list.replaceChildren(...info.rows.flatMap(([name, value]) => {
            const dt = document.createElement('dt');
            const dd = document.createElement('dd');
            dt.textContent = name;
            dd.textContent = value;
            return [dt, dd];
        }));
        $('result-best').textContent = this.bestLine(state);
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
            if (this.frame(now) && !this.raf) this.raf = requestAnimationFrame(frame);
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
        this.showCount();
        this.startLoop();
    }

    countBeforePlay() {
        if (this.counts && (!this.countMovingOnly || this.animating())) this.startCount();
    }

    showCount() {
        const el = $('count');
        el.hidden = this.countLeft <= 0;
        el.textContent = String(Math.ceil(this.countLeft));
    }

    // 戻り値：次の回も呼ぶか
    frame(now) {
        const state = this.state;
        if (!state || this.paused) return false;
        const step = 1 / this.rules.FPS;
        const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
        this.last = now;
        if (this.countLeft > 0) {
            const before = Math.ceil(this.countLeft);
            this.countLeft = Math.max(0, this.countLeft - dt);
            if (Math.ceil(this.countLeft) !== before) {
                if (this.countLeft > 0) music.play('select');
                this.showCount();
            }
            return true;
        }
        if (this.animating()) {
            this.acc += dt;
            let steps = 0;
            while (this.acc >= step && steps < MAX_STEPS && this.animating()) {
                this.tick();
                this.acc -= step;
                steps++;
            }
            if (steps >= MAX_STEPS) this.acc = 0;
            if (steps) {
                this.render();
                this.updateHud();
            }
        }
        if (state.phase !== 'play' && !this.animating()) {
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

    // ---------- 表示 ----------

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

    say(text) { $('say').textContent = text; }

    addLog(value) {
        this.logLines.push(value);
        if (this.logLines.length > MAX_LOG) this.logLines.shift();
    }

    playing() {
        return Boolean(this.state) && !$('screen-game').hidden && !this.paused && this.countLeft === 0
            && this.state.phase === 'play' && !document.querySelector('dialog[open]');
    }

    // 指を置いた時に反応する。読み上げの操作は click（detail が 0）で受ける
    press(button, action) {
        button.addEventListener('pointerdown', (e) => { if (e.button <= 0) { e.preventDefault(); action(); } });
        button.addEventListener('click', (e) => { if (e.detail === 0) action(); });
    }

    // ---------- 一時停止・ダイアログ ----------

    // 止める（ダイアログは出さない）
    holdGame() {
        if (!this.state || this.paused || $('screen-game').hidden || this.state.phase !== 'play') return false;
        this.paused = true;
        this.release();
        this.stopLoop();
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
        this.countBeforePlay();
        this.resumed();
        this.startLoop();
    }

    openMenu(note = '') {
        $('pause-note').textContent = note;
        $('log').replaceChildren(...[...this.logLines].reverse().map(line => {
            const li = document.createElement('li');
            li.textContent = line;
            return li;
        }));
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
        $('again').addEventListener('click', () => this.again());
        $('result-home').addEventListener('click', () => this.leaveResult());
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
        $('home').addEventListener('click', () => this.goHome());

        const openHelp = () => this.openDialog($('help'));
        $('open-help-title').addEventListener('click', openHelp);
        $('open-help-game').addEventListener('click', () => { this.holdGame(); openHelp(); });
        $('help').addEventListener('click', (e) => { if (e.target.closest('.close')) $('help').close(); });
        $('help').addEventListener('close', () => { if (!$('screen-game').hidden && this.paused) this.openMenu(); });
    }
}

// canvas を、入れ物に収まる大きさにする。戻り値：盤の1が画面の何 px か
export function fitCanvas(canvas, field, width, height) {
    const rect = field.getBoundingClientRect();
    if (!rect.width || !rect.height) return 0;
    const scale = Math.min((rect.width - 2) / width, (rect.height - 2) / height);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.style.width = `${Math.floor(width * scale)}px`;
    canvas.style.height = `${Math.floor(height * scale)}px`;
    canvas.width = Math.floor(width * scale * dpr);
    canvas.height = Math.floor(height * scale * dpr);
    return scale;
}

// 盤の座標で描けるようにした context を返す
export function boardContext(canvas, width) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const k = canvas.width / width;
    ctx.setTransform(k, 0, 0, k, 0, 0);
    return ctx;
}

// タイトルの絵の大きさを決めて、context を返す（盤の座標の width × height を、画面の cssWidth 幅にする）
export function artContext(canvas, width, height, cssWidth = 240) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const cssHeight = Math.round(cssWidth * height / width);
    canvas.width = cssWidth * ratio;
    canvas.height = cssHeight * ratio;
    canvas.style.width = `${cssWidth}px`;
    canvas.style.height = `${cssHeight}px`;
    ctx.setTransform(ratio * cssWidth / width, 0, 0, ratio * cssWidth / width, 0, 0);
    return ctx;
}
