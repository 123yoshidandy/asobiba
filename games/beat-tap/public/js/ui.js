/**
 * 画面の流れ（タイトル・ゲーム・一時停止・結果・ずれの調整）と、入力・描画のループ
 *
 * 時刻は SongClock（音の再生の時計）から取る。画面に出す時刻と判定は、調整したずれの分だけ遅らせる
 */

import Sound from './sound/engine.mjs';
import {
    LANES, LEVELS, LEVEL_LABELS, LEVEL_RULES, JUDGE_LABELS,
    buildChart, songSeconds, createState, applyCommand, advance, ratio, scoreOf, rankOf, isFullCombo, clampOffset, offsetFromTaps
} from './game.js';
import { SONGS, songById } from './songs.js';
import { drawStage } from './render.js';
import { renderHelpPictures } from './help-pictures.js';
import { bestText, formatScore, normalizeStats, recordGame } from './stats.js';
import { load, save } from './storage.js';
import { music } from './music.js';
import { SongClock, readyContext, scheduleClick } from './audio.js';
import { sendResult } from './send-result.js';

const COUNT_SECONDS = 3;
const TAIL_SECONDS = 1.2;          // 曲の終わりから結果を出すまで
const FLASH_SECONDS = 0.14;
const CLICK_INTERVAL = 0.6;
const CLICK_COUNT = 16;
const CLICK_WARMUP = 4;            // 最初の何拍かは、数えない

const $ = (id) => document.getElementById(id);

export const normalizeSettings = (raw) => ({
    song: songById(raw?.song).id,
    level: LEVELS.includes(raw?.level) ? raw.level : 'normal',
    offset: clampOffset(raw?.offset)
});

function el(tag, className, content) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (content !== undefined) node.textContent = content;
    return node;
}

export default class UI {
    constructor() {
        this.settings = normalizeSettings(load('settings'));
        this.stats = normalizeStats(load('stats'));
        this.clock = new SongClock();
        this.state = null;
        this.phase = 'idle';          // idle / loading / play / paused / over
        this.token = 0;               // 準備の途中でやめたら、古い準備を捨てる
        this.pausedAt = 0;
        this.resumeFrom = 0;
        this.flash = null;
        this.pressed = new Array(LANES).fill(0);
        this.raf = 0;
        this.shown = {};
        this.calibration = null;
        this.canvas = $('stage');
        this.ctx = this.canvas.getContext('2d');
        this.size = { w: 320, h: 480 };
        this.buildSongList();
        this.bind();
        this.applySettings();
    }

    // ---------- タイトル ----------

    buildSongList() {
        $('song-list').replaceChildren(...SONGS.map((song) => {
            const button = el('button', 'song-btn');
            button.type = 'button';
            button.dataset.song = song.id;
            button.setAttribute('role', 'radio');
            button.append(el('span', 'song-name', song.name), el('small', 'song-best'));
            button.addEventListener('click', () => this.setSetting('song', song.id));
            return button;
        }));
        this.songButtons = [...$('song-list').children];
    }

    applySettings() {
        const { song, level, offset } = this.settings;
        for (const button of this.songButtons) {
            const id = button.dataset.song;
            button.setAttribute('aria-checked', String(id === song));
            const entry = this.stats[`${id}:${level}`];
            const bpm = Sound.library('beat-tap').songs[id].bpm;
            button.children[1].textContent = entry.played ? `${rankOf(entry.score / 1000000)} ${formatScore(entry.score)}` : `テンポ ${bpm}`;
        }
        document.querySelectorAll('.level-btn').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.level === level)));
        $('record').textContent = bestText(this.stats, song, level);
        const label = `${offset > 0 ? '+' : ''}${offset} ms`;
        $('open-adjust').textContent = `音と指のずれを調整（${label}）`;
        $('offset-value').textContent = label;
    }

    setSetting(name, value) {
        this.settings = normalizeSettings({ ...this.settings, [name]: value });
        save('settings', this.settings);
        this.applySettings();
    }

    showScreen(name) {
        $('screen-title').hidden = name !== 'title';
        $('screen-game').hidden = name !== 'game';
    }

    showTitle() {
        this.leaveSong();
        this.closeDialogs();
        this.showScreen('title');
        this.applySettings();
        renderHelpPictures($('help'));
        music.playBgm('title');
    }

    leaveSong() {
        this.token++;
        this.stopLoop();
        this.clock.stop();
        this.state = null;
        this.phase = 'idle';
    }

    // ---------- 曲の始まり・終わり ----------

    async startGame() {
        this.leaveSong();
        this.stopCalibration();
        this.closeDialogs();
        const token = this.token;
        const { song, level } = this.settings;
        const compiled = Sound.compileSong(Sound.library('beat-tap').songs[song]);
        this.playing = { song, level, length: songSeconds(compiled), startedAt: Date.now() };
        this.state = createState(buildChart(compiled, level));
        this.phase = 'loading';
        this.flash = null;
        this.shown = {};
        this.pressed.fill(0);
        this.showScreen('game');
        this.setText('song-title', `${songById(song).name}・${LEVEL_LABELS[level]}`);
        this.updateHud();
        this.resize();
        music.stopBgm();
        this.startLoop();
        await this.clock.prepare(song);
        if (token !== this.token) return;
        if (this.clock.silent) this.toast('音が出せないので、音なしで遊びます');
        // 準備の間に画面を離れた・遊び方を開いたときは、押すまで始めない
        const reading = Boolean(document.querySelector('dialog[open]'));
        if (document.hidden || this.blurred || reading) {
            this.phase = 'paused';
            this.pausedAt = 0;
            this.stopLoop();
            this.render();
            if (!reading) this.openMenu('画面を離れたので、一時停止しました');
            return;
        }
        this.startClock(0);
    }

    startClock(from) {
        this.resumeFrom = from;
        this.clock.start(from, COUNT_SECONDS);
        this.phase = 'play';
        this.startLoop();
    }

    // 調整した分だけ、画面と判定の時刻を遅らせる（音なしのときは使わない）
    get delay() {
        return this.clock.silent ? 0 : this.settings.offset / 1000;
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

    finish() {
        this.phase = 'over';
        this.stopLoop();
        this.clock.stop();
        const state = this.state;
        advance(state, Infinity);
        const { song, level } = this.playing;
        const score = scoreOf(state);
        const full = isFullCombo(state);
        this.freshStats();
        const { best } = recordGame(this.stats, song, level, { score, combo: state.maxCombo, full });
        this.keepStats();
        sendResult(this.playing);
        const rank = rankOf(ratio(state));
        music.play(rank === 'C' ? 'lose' : 'win');
        $('result-title').textContent = full ? '全部つないだ！' : best ? '新記録！' : '曲の終わり';
        $('result-mode').textContent = `${songById(song).name}・${LEVEL_LABELS[level]}${this.clock.silent ? '（音なし）' : ''}`;
        $('result-main').textContent = `${rank}　${formatScore(score)}`;
        const rows = [
            ...Object.entries(JUDGE_LABELS).map(([key, label]) => [label, `${state.counts[key]}`]),
            ['最大コンボ', `${state.maxCombo} / ${state.chart.length}`],
            ['はやい・おそい', `${state.fast}・${state.slow}`]
        ];
        $('result-list').replaceChildren(...rows.flatMap(([name, value]) => [el('dt', '', name), el('dd', '', value)]));
        $('result-best').textContent = bestText(this.stats, song, level);
        this.render();
        this.openDialog($('result'));
    }

    // ---------- ループと描画 ----------

    startLoop() {
        this.stopLoop();
        let last = performance.now();
        const frame = (now) => {
            this.raf = requestAnimationFrame(frame);
            const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
            last = now;
            this.frame(dt);
        };
        this.raf = requestAnimationFrame(frame);
    }

    stopLoop() {
        if (this.raf) cancelAnimationFrame(this.raf);
        this.raf = 0;
    }

    frame(dt) {
        if (!this.state) return;
        for (let i = 0; i < LANES; i++) this.pressed[i] = Math.max(0, this.pressed[i] - dt / FLASH_SECONDS);
        if (this.flash) this.flash.age += dt;
        if (this.phase === 'play') {
            if (!this.clock.healthy()) {
                this.pause('音が止まったので、一時停止しました');
                return;
            }
            const time = this.clock.now() - this.delay;
            if (advance(this.state, time)) this.flash = { result: 'miss', age: 0 };
            this.updateHud();
            if (this.clock.now() > this.playing.length + TAIL_SECONDS) {
                this.finish();
                return;
            }
        }
        this.render();
    }

    // 今の画面に出す時刻
    viewTime() {
        if (this.phase === 'play') return this.clock.now() - this.delay;
        if (this.phase === 'paused') return this.pausedAt - this.delay;
        return this.phase === 'over' ? this.playing.length : -COUNT_SECONDS;
    }

    render() {
        const { ctx, state } = this;
        if (!ctx || !state) return;
        const k = this.canvas.width / this.size.w;
        ctx.setTransform(k, 0, 0, k, 0, 0);
        let banner = '';
        let note = '';
        if (this.phase === 'loading') note = '曲を準備しています…';
        else if (this.phase === 'play') {
            const wait = this.resumeFrom - this.clock.now();
            if (wait > 0) banner = String(Math.ceil(wait));
            else if (state.chart.length && state.chart[0].time - this.clock.now() > 2) note = '♪ 前奏';
        }
        const time = this.viewTime();
        drawStage(ctx, this.size.w, this.size.h, {
            state, now: time, approach: LEVEL_RULES[this.playing.level].approach, pressed: this.pressed,
            flash: this.flash, banner, note, progress: time / this.playing.length
        });
    }

    resize() {
        if ($('screen-game').hidden) return;
        const rect = $('field').getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        this.size = { w: Math.floor(rect.width), h: Math.floor(rect.height) };
        this.canvas.style.width = `${this.size.w}px`;
        this.canvas.style.height = `${this.size.h}px`;
        this.canvas.width = Math.floor(this.size.w * dpr);
        this.canvas.height = Math.floor(this.size.h * dpr);
        this.render();
    }

    setText(id, value) {
        if (this.shown[id] === value) return;
        this.shown[id] = value;
        $(id).textContent = value;
    }

    updateHud() {
        if (this.state) this.setText('score', formatScore(scoreOf(this.state)));
    }

    toast(value) {
        const node = $('toast');
        node.textContent = value;
        node.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => node.classList.remove('show'), 2500);
    }

    // ---------- 入力 ----------

    onTap(event) {
        if (!this.state || this.phase !== 'play' || event.button > 0) return;
        event.preventDefault();
        const rect = this.canvas.getBoundingClientRect();
        const lane = Math.max(0, Math.min(LANES - 1, Math.floor(((event.clientX - rect.left) / rect.width) * LANES)));
        this.pressed[lane] = 1;
        // 数えの間の押しは、判定しない
        if (this.clock.now() < this.resumeFrom) return;
        // 指が触れた時刻（処理が遅れた分を戻す）
        const ago = Math.max(0, Math.min(0.1, (performance.now() - event.timeStamp) / 1000 || 0));
        const hit = applyCommand(this.state, { type: 'tap', lane, time: this.clock.now(ago) - this.delay });
        if (!hit) return;
        this.flash = { result: hit.result, delta: hit.delta, age: 0 };
        music.play('tick');
        this.updateHud();
    }

    // ---------- 一時停止・ダイアログ ----------

    // 止める（ダイアログは出さない）
    holdGame() {
        if (!this.state || this.phase !== 'play') return false;
        this.pausedAt = Math.max(this.resumeFrom, this.clock.now());
        this.clock.stop();
        this.phase = 'paused';
        this.stopLoop();
        this.render();
        return true;
    }

    pause(note = '') {
        if (this.holdGame()) this.openMenu(note);
    }

    async resume() {
        if (!this.state || this.phase !== 'paused') return;
        const token = this.token;
        if (!this.clock.silent && !(await readyContext())) this.clock.silent = true;
        if (token !== this.token || this.phase !== 'paused') return;
        this.startClock(Math.max(0, this.pausedAt));
    }

    openMenu(note = '') {
        $('pause-note').textContent = note;
        this.openDialog($('menu-dialog'));
    }

    openDialog(dialog) {
        if (dialog.open) return;
        try { dialog.showModal(); } catch { dialog.setAttribute('open', ''); }
        dialog.querySelector('h2')?.focus();
    }

    closeDialogs() {
        document.querySelectorAll('dialog[open]').forEach((d) => d.close());
    }

    // ---------- ずれの調整 ----------

    openAdjust() {
        $('adjust-note').textContent = '「拍を鳴らす」を押して、音に合わせて下の大きなボタンを押してください';
        this.openDialog($('adjust'));
    }

    async startCalibration() {
        this.stopCalibration();
        music.stopBgm();
        const context = await readyContext();
        if (!$('adjust').open) return;
        // 続けて押すと拍が二重に鳴るので、待つ間に始まった回は止める
        this.stopCalibration();
        if (!context) {
            $('adjust-note').textContent = '音が出せないので、調整できません（音なしのときは、調整は使いません）';
            return;
        }
        const first = context.currentTime + 0.6;
        const clicks = Array.from({ length: CLICK_COUNT }, (_, i) => first + i * CLICK_INTERVAL);
        const nodes = clicks.map((time) => scheduleClick(context, time));
        const timer = setTimeout(() => this.endCalibration(), (CLICK_COUNT * CLICK_INTERVAL + 1) * 1000);
        this.calibration = { context, clicks, nodes, diffs: [], timer };
        $('adjust-note').textContent = `音に合わせて押してください（最初の ${CLICK_WARMUP} 回は練習）`;
    }

    calibrationTap(event) {
        event.preventDefault();
        const run = this.calibration;
        if (!run) return;
        const ago = Math.max(0, Math.min(0.1, (performance.now() - event.timeStamp) / 1000 || 0));
        const time = run.context.currentTime - ago;
        const index = Math.round((time - run.clicks[0]) / CLICK_INTERVAL);
        if (index < CLICK_WARMUP || index >= CLICK_COUNT) return;
        run.diffs.push(time - run.clicks[index]);
        $('adjust-note').textContent = `数えた回数：${run.diffs.length}`;
    }

    endCalibration() {
        const run = this.calibration;
        if (!run) return;
        this.stopCalibration();
        const offset = offsetFromTaps(run.diffs);
        if (offset === null) {
            $('adjust-note').textContent = '押した回数が足りませんでした。もう一度どうぞ';
            return;
        }
        this.setSetting('offset', offset);
        music.play('gain');
        $('adjust-note').textContent = 'ずれを合わせました。± で細かく直せます';
    }

    stopCalibration() {
        const run = this.calibration;
        if (!run) return;
        clearTimeout(run.timer);
        for (const node of run.nodes) {
            try { node.stop(); node.disconnect(); } catch { /* 鳴り終わったものは、そのまま */ }
        }
        this.calibration = null;
    }

    bind() {
        this.canvas.addEventListener('pointerdown', (e) => this.onTap(e));
        $('field').addEventListener('contextmenu', (e) => e.preventDefault());
        window.addEventListener('resize', () => this.resize());
        window.addEventListener('orientationchange', () => setTimeout(() => this.resize(), 200));

        const away = () => {
            this.stopCalibration();
            this.pause('画面を離れたので、一時停止しました');
        };
        document.addEventListener('visibilitychange', () => { if (document.hidden) away(); });
        window.addEventListener('blur', () => { this.blurred = true; away(); });
        window.addEventListener('focus', () => { this.blurred = false; });
        window.addEventListener('pagehide', away);

        document.querySelectorAll('.level-btn').forEach((b) => b.addEventListener('click', () => this.setSetting('level', b.dataset.level)));
        $('start').addEventListener('click', () => this.startGame());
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
        $('home').addEventListener('click', () => this.showTitle());

        $('open-adjust').addEventListener('click', () => this.openAdjust());
        $('adjust-start').addEventListener('click', () => this.startCalibration());
        $('adjust-tap').addEventListener('pointerdown', (e) => this.calibrationTap(e));
        $('offset-down').addEventListener('click', () => this.setSetting('offset', this.settings.offset - 10));
        $('offset-up').addEventListener('click', () => this.setSetting('offset', this.settings.offset + 10));
        $('offset-reset').addEventListener('click', () => this.setSetting('offset', 0));
        $('adjust').addEventListener('click', (e) => { if (e.target.closest('.close')) $('adjust').close(); });
        $('adjust').addEventListener('close', () => {
            this.stopCalibration();
            if (!$('screen-title').hidden) music.playBgm('title');
        });

        const openHelp = () => this.openDialog($('help'));
        $('open-help-title').addEventListener('click', openHelp);
        $('open-help-game').addEventListener('click', () => { this.holdGame(); openHelp(); });
        $('help').addEventListener('click', (e) => { if (e.target.closest('.close')) $('help').close(); });
        $('help').addEventListener('close', () => { if (!$('screen-game').hidden && this.phase === 'paused') this.openMenu(); });
    }
}
