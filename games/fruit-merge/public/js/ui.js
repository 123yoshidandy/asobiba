/**
 * 画面の流れ（タイトル・ゲーム・一時停止・結果）と、入力・描画のループ
 *
 * 指で箱をなぞって落とす位置を決め、離すと落とす。下のボタンでも同じことができる
 * ループ（計算と描画）は、箱が静まったら止め、次に落としたときに始める。止まっている間の描き直しは、操作のたびに1回
 * 途中のゲームは、箱が静まるたび・一時停止・ホーム・画面を離れたときに保存し、タイトルの「続きから」で戻る
 */

import { FPS, FRUITS, W, createGame, applyCommand, step, restore, clampX, fruitAt } from './game.js';
import { GEO, drawBoard, drawFruit } from './render.js';
import { renderHelpPictures } from './help-pictures.js';
import { createSeed } from './random.js';
import { bestText, formatScore, normalizeStats, recordGame } from './stats.js';
import { load, save, saveResume } from './storage.js';
import { guardStart } from './safe-storage.js';
import { music } from './music.js';
import { sendResult } from './send-result.js';

const DT = 1 / FPS;
const MAX_STEPS = 6;
const MAX_LOG = 60;
const RESUME_SECONDS = 2;      // 止めたあと、動き出すまでの数え（箱が動いている途中だけ）
const RESULT_DELAY_MS = 1200;
const NUDGE = 5;               // 左右のボタンで動く量
const REPEAT_DELAY = 220;
const REPEAT_EVERY = 30;

const $ = (id) => document.getElementById(id);

export default class UI {
    constructor() {
        this.stats = normalizeStats(load('stats'));
        this.game = null;
        this.paused = false;
        this.resumeLeft = 0;
        this.aim = W / 2;
        this.rings = [];
        this.logLines = [];
        this.acc = 0;
        this.last = 0;
        this.raf = 0;
        this.aimPointer = null;
        this.repeatTimer = 0;
        this.resultTimer = 0;
        this.reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
        this.race = null;              // オンラインの対戦の進め方（solo-race-kit の SoloRaceSession。online.js が渡す）
        this.onlineLeave = null;       // オンラインの対戦中の「ホーム」（online.js が決める。確認してから部屋を出る）
        this.canvas = $('board');
        this.ctx = this.canvas.getContext('2d');
        this.bind();
    }

    // ---------- タイトル ----------

    showScreen(name) {
        $('screen-title').hidden = name !== 'title';
        $('screen-game').hidden = name !== 'game';
    }

    savedGame() {
        return restore(load('save'));
    }

    showTitle() {
        this.stopLoop();
        this.releaseInputs();
        clearTimeout(this.resultTimer);
        this.game = null;
        this.closeDialogs();
        this.showScreen('title');
        const saved = this.savedGame();
        $('resume').hidden = !saved;
        $('resume').textContent = saved ? `続きから（${formatScore(saved.score)} 点）` : '続きから';
        $('start').className = `btn ${saved ? 'secondary' : 'primary'}`;
        $('record').textContent = bestText(this.stats);
        this.drawTitleArt();
        renderHelpPictures($('help'));
    }

    drawTitleArt() {
        const canvas = $('title-art');
        const width = 220;
        const height = 130;
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = width * ratio;
        canvas.height = height * ratio;
        canvas.style.width = `${width}px`;
        canvas.style.height = `${height}px`;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.scale(ratio, ratio);
        drawFruit(ctx, 10, 110, 68, 58);
        drawFruit(ctx, 6, 42, 92, 36, -0.2);
        drawFruit(ctx, 4, 188, 100, 28, 0.25);
        drawFruit(ctx, 1, 50, 40, 17, -0.3);
        drawFruit(ctx, 0, 178, 46, 15, 0.2);
    }

    // ---------- オンライン（同じシードで得点を競う） ----------

    beginOnline(game, race) {
        this.race = race;
        // 帯が出ると盤の場所が変わるので、大きさを合わせ直す
        if (!this.fieldObserver && globalThis.ResizeObserver) {
            this.fieldObserver = new ResizeObserver(() => { if (this.race) this.resize(); });
            this.fieldObserver.observe($('field'));
        }
        $('pause').hidden = true;
        this.enter(game);
        if (!game.still) this.wake();
    }

    endOnline() {
        this.race = null;
        $('pause').hidden = false;
        this.showTitle();
    }

    // ---------- ゲームの始まり・終わり ----------

    startGame() {
        saveResume('save', null);
        this.enter(createGame(createSeed()));
        this.addLog('新しく始めた');
    }

    continueGame() {
        const game = this.savedGame();
        if (!game) { this.showTitle(); return; }
        this.enter(game);
        if (!game.still) this.resumeLeft = RESUME_SECONDS;
        this.addLog('続きから始めた');
        this.wake();
    }

    enter(game) {
        this.game = game;
        this.paused = false;
        this.resumeLeft = 0;
        this.outcome = null;
        this.aim = W / 2;
        this.rings = [];
        this.logLines = [];
        clearTimeout(this.resultTimer);
        this.stopLoop();
        this.releaseInputs();
        this.closeDialogs();
        this.showScreen('game');
        this.resize();
        this.updateHud();
    }

    // 途中の保存（1回でも落とした、終わっていないゲームだけ）
    persist() {
        // オンラインは、ひとりの途中の保存に残さない（対戦の記録は race が持つ）
        if (this.race) { this.race.save(); return; }
        const game = this.game;
        if (!game || game.phase !== 'play' || game.n === 0) return;
        saveResume('save', game);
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

    over() {
        // オンラインは、ひとりの記録と結果の窓を使わない（順位は online.js が出す）
        if (this.race) {
            this.releaseInputs();
            this.toast('ほかの人を待っています');
            return;
        }
        const game = this.game;
        this.freshStats();
        this.outcome = recordGame(this.stats, game);
        this.keepStats();
        sendResult(game);
        saveResume('save', null);
        this.releaseInputs();
        this.resultTimer = setTimeout(() => this.finish(), RESULT_DELAY_MS);
    }

    finish() {
        const game = this.game;
        if (!game || !this.outcome) return;
        const { best } = this.outcome;
        music.play(best ? 'win' : 'lose');
        $('result-title').textContent = best ? '新記録！' : 'あふれました';
        $('result-main').textContent = `${formatScore(game.score)} 点`;
        const rows = [['いちばん大きい果物', FRUITS[game.best].name], ['落とした数', `${game.n} 個`], ['くっついた回数', `${game.merges} 回`]];
        $('result-list').innerHTML = rows.map(([name, value]) => `<dt>${name}</dt><dd>${value}</dd>`).join('');
        $('result-best').textContent = bestText(this.stats);
        this.openDialog($('result'));
    }

    // ---------- ループ ----------

    // 動くものがあればループを始め、なければ1回だけ描く
    wake() {
        const game = this.game;
        if (!game || this.paused) return;
        if (!this.raf && (!game.still || this.rings.length || this.resumeLeft > 0)) {
            this.last = performance.now();
            this.acc = 0;
            const frame = (now) => {
                this.raf = requestAnimationFrame(frame);
                this.frame(now);
            };
            this.raf = requestAnimationFrame(frame);
        } else if (!this.raf) this.render();
    }

    stopLoop() {
        if (this.raf) cancelAnimationFrame(this.raf);
        this.raf = 0;
    }

    frame(now) {
        const game = this.game;
        if (!game) return;
        const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
        this.last = now;
        if (this.resumeLeft > 0) {
            const before = Math.ceil(this.resumeLeft);
            this.resumeLeft = Math.max(0, this.resumeLeft - dt);
            if (this.resumeLeft > 0 && Math.ceil(this.resumeLeft) !== before) music.play('select');
        } else if (!this.race || this.race.canPlay()) {
            this.acc += dt;
            let steps = 0;
            while (this.acc >= DT && steps < MAX_STEPS) {
                step(game, (event) => this.onEvent(event));
                this.acc -= DT;
                steps++;
            }
            if (steps >= MAX_STEPS) this.acc = 0;
            if (steps) this.race?.changed();
        }
        for (const ring of this.rings) ring.k -= dt * 3;
        this.rings = this.rings.filter(ring => ring.k > 0);
        this.updateHud();
        this.render();
        if (game.still && !this.rings.length && this.resumeLeft === 0) {
            this.stopLoop();
            this.persist();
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
        this.render();
    }

    render() {
        const { ctx, game } = this;
        if (!ctx || !game) return;
        const k = this.canvas.width / GEO.W;
        ctx.setTransform(k, 0, 0, k, 0, 0);
        const banner = this.resumeLeft > 0 ? String(Math.ceil(this.resumeLeft)) : '';
        drawBoard(ctx, game, { aim: this.aim, rings: this.rings, banner });
    }

    updateHud() {
        const game = this.game;
        if (!game) return;
        const score = formatScore(game.score);
        if ($('score').textContent !== score) $('score').textContent = score;
        const biggest = game.n ? `最大 ${FRUITS[game.best].name}` : '離すと落ちます';
        if ($('biggest').textContent !== biggest) $('biggest').textContent = biggest;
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
        switch (event.type) {
            case 'drop':
                music.play('drop');
                break;
            case 'merge':
            case 'clear': {
                const big = event.type === 'clear' || event.level >= 6;
                music.play(big ? 'big' : 'pop', { volume: 0.8 });
                if (!this.reduceMotion.matches) this.rings.push({ x: event.x, y: event.y, r: FRUITS[event.level].r, k: 1 });
                if (event.type === 'clear') {
                    this.toast('すいかが2つそろって、消えた！');
                    this.addLog('すいか同士がくっついて消えた');
                } else if (event.level >= 5) this.addLog(`${FRUITS[event.level].name}ができた`);
                break;
            }
            case 'warn':
                music.play('notify');
                break;
            case 'over':
                this.addLog('箱があふれた');
                this.over();
                break;
            default:
        }
    }

    // ---------- 入力 ----------

    playing() {
        return Boolean(this.game) && this.game.phase === 'play' && !$('screen-game').hidden && !this.paused && this.resumeLeft === 0 && !document.querySelector('dialog[open]')
            && (!this.race || this.race.canPlay());
    }

    setAim(x) {
        if (!this.game) return;
        this.aim = clampX(x, fruitAt(this.game.seed, this.game.n));
        if (!this.raf) this.render();
    }

    drop() {
        if (!this.playing()) return false;
        const ok = applyCommand(this.game, { type: 'drop', x: this.aim }, (event) => this.onEvent(event));
        if (ok) {
            this.updateHud();
            this.race?.changed();
            this.wake();
        }
        return ok;
    }

    // 画面の横位置を、箱の中の位置にする
    aimAt(clientX) {
        const rect = this.canvas.getBoundingClientRect();
        if (rect.width) this.setAim((clientX - rect.left) / rect.width * GEO.W);
    }

    releaseInputs() {
        clearTimeout(this.repeatTimer);
        this.aimPointer = null;
        document.querySelectorAll('.pad-btn.down').forEach(b => b.classList.remove('down'));
    }

    onFieldDown(event) {
        if (!this.playing() || event.button > 0 || this.aimPointer !== null) return;
        this.aimPointer = event.pointerId;
        try { $('field').setPointerCapture(event.pointerId); } catch { /* 取れなくても遊べる */ }
        this.aimAt(event.clientX);
        event.preventDefault();
    }

    onFieldMove(event) {
        if (event.pointerId === this.aimPointer) this.aimAt(event.clientX);
    }

    onFieldUp(event) {
        if (event.pointerId !== this.aimPointer) return;
        this.aimPointer = null;
        if (event.type === 'pointercancel') return;
        this.aimAt(event.clientX);
        this.drop();
    }

    onPadDown(event) {
        const button = event.target.closest('.pad-btn');
        if (!button || !this.playing() || event.button > 0) return;
        event.preventDefault();
        this.releaseInputs();
        const act = button.dataset.act;
        if (act === 'drop') { this.drop(); return; }
        button.classList.add('down');
        try { button.setPointerCapture(event.pointerId); } catch { /* 取れなくても遊べる */ }
        const dir = act === 'left' ? -1 : 1;
        const again = (wait) => {
            this.repeatTimer = setTimeout(() => {
                if (!this.playing()) return;
                this.setAim(this.aim + dir * NUDGE);
                again(REPEAT_EVERY);
            }, wait);
        };
        this.setAim(this.aim + dir * NUDGE);
        again(REPEAT_DELAY);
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
        if (!this.game || this.paused || $('screen-game').hidden || this.game.phase !== 'play') return false;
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
        if (!this.game || !this.paused) return;
        this.paused = false;
        if (!this.game.still) {
            this.resumeLeft = RESUME_SECONDS;
            music.play('select');
        }
        this.wake();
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
        for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) pad.addEventListener(type, () => this.releaseInputs());
        pad.addEventListener('contextmenu', (e) => e.preventDefault());
        window.addEventListener('resize', () => this.resize());
        window.addEventListener('orientationchange', () => setTimeout(() => this.resize(), 200));

        const away = () => this.pause('画面を離れたので、一時停止しました');
        document.addEventListener('visibilitychange', () => { if (document.hidden) away(); });
        window.addEventListener('blur', away);
        window.addEventListener('pagehide', () => { this.pause(); this.persist(); });

        guardStart($('start'), () => (this.savedGame() ? {} : null), () => this.startGame());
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
        $('help').addEventListener('click', (e) => { if (e.target.closest('.close')) $('help').close(); });
        $('help').addEventListener('close', () => { if (!$('screen-game').hidden && this.paused) this.openMenu(); });
    }
}
