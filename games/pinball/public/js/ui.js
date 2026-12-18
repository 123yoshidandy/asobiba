/**
 * 画面の流れ（タイトル・ゲーム・一時停止・結果）と、入力・描画のループ
 *
 * 時間は、固定の刻み（physics.DT）で game を進める。描画の速さ（requestAnimationFrame）には依存せず、
 * 足りなかった分は、次のフレームで続けて進める（1フレームに進める刻みの数には上限がある）
 * 入力：画面の左半分＝左のフリッパー、右半分＝右のフリッパー。待っているときは、どこを押してもスプリングを引く
 *       キーボード：← と Z（左）・→ と /（右）・Space と ↓（スプリング）・P（一時停止）
 * オンライン（同じシードで制限時間のあいだの得点を競う）：配られたシードのゲームを beginOnline で出す。時間は、始まってから終わるまでの間だけ進める（race.canPlay()）
 *   一時停止・成績・ハイスコアは使わない。1 刻みごとに race.changed()（記録は race が差分で送る）。結果は対戦の終わりに順位の窓で出す
 */

import { applyCommand, createGame, summary, tick } from './game.js';
import { DT } from './physics.js';
import { BALLS, H, W } from './table.js';
import { COLORS, drawTable, sceneOf } from './render.js';
import { drawScene, renderHelpPictures } from './help-pictures.js';
import { createSeed } from './random.js';
import { formatScore, formatTime, normalizeStats, recordGame } from './stats.js';
import { load, save } from './storage.js';
import { music } from './music.js';
import { recordResult } from './netplay/user-stats.js';

const GAME = 'pinball';
const IDLE_PAUSE_MS = 20000;   // 打ち出したあと、何も操作しないでこれだけ経つと、一時停止にする
const MAX_STEPS_PER_FRAME = 10;
const MAX_LOG = 60;

const $ = (id) => document.getElementById(id);

export default class UI {
    constructor() {
        this.stats = normalizeStats(load('stats'));
        this.game = null;
        this.paused = false;
        this.resultShown = false;
        this.started = 0;
        this.inRace = false;            // オンラインの対戦中（beginOnline〜endOnline）
        this.race = null;               // オンラインの進め方（solo-race-kit の SoloRaceSession。online.js が渡す）
        this.onlineLeave = null;        // オンラインの対戦中の「ホーム」（online.js が決める。確認してから部屋を出る）
        this.raceNoted = false;         // オンラインで、終わったことを知らせたか
        this.pointers = new Map();   // pointerId → 'left' | 'right' | 'plunger'
        this.keys = new Set();
        this.flash = { bumpers: [], slings: [], targets: [], lanes: [] };
        this.shake = 0;
        this.acc = 0;
        this.last = 0;
        this.lastInput = 0;
        this.logLines = [];
        this.reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
        this.canvas = $('table');
        this.ctx = this.canvas.getContext('2d');
        this.view = { scale: 1, dpr: 1 };
        this.shown = {};
        this.raf = 0;
        this.bind();
    }

    // ---------- 画面 ----------

    showScreen(name) {
        $('screen-title').hidden = name !== 'title';
        $('screen-game').hidden = name !== 'game';
    }

    showTitle() {
        this.stopLoop();
        this.game = null;
        this.showScreen('title');
        this.renderRecord();
        this.drawTitleArt();
        renderHelpPictures($('help'));
    }

    renderRecord() {
        const { played, best } = this.stats;
        $('record').textContent = played ? `ハイスコア ${formatScore(best)}・${played}回` : 'まだ遊んでいません';
    }

    drawTitleArt() {
        const canvas = $('title-art');
        const width = 260;
        const height = 210;
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = width * ratio;
        canvas.height = height * ratio;
        canvas.style.width = `${width}px`;
        canvas.style.height = `${height}px`;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        const scale = width / 340;
        ctx.save();
        ctx.scale(ratio * scale, ratio * scale);
        ctx.translate(-10, -428);
        ctx.beginPath();
        ctx.roundRect(10, 428, 340, height / scale, 16);
        ctx.clip();
        drawTable(ctx, { ball: { x: 150, y: 520 }, flippers: [-0.3, Math.PI - 0.5] });
        ctx.restore();
    }

    // ---------- ゲームの始まり・終わり ----------

    startGame() {
        const seed = createSeed();
        this.inRace = false;
        this.enter(createGame(seed));
        this.addLog('ボール 1 を待っています');
    }

    // オンライン：配られたシードのゲームを出す（成績・ハイスコアには数えない。記録は race が送る）。再読み込みで続くときは、進んだ局面で来る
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
        this.raceNoted = false;
        this.started = Date.now();
        this.paused = false;
        this.resultShown = false;
        this.logLines = [];
        this.flash = { bumpers: [], slings: [], targets: [], lanes: [] };
        this.shake = 0;
        this.shown = {};
        this.pointers.clear();
        this.keys.clear();
        this.acc = 0;
        this.lastInput = performance.now();
        this.showScreen('game');
        $('pause').hidden = this.inRace;   // オンラインでは止められない（時間は、サーバーの時計で進む）
        this.closeDialogs();
        this.resize();
        this.updateHud();
        this.startLoop();
    }

    finish() {
        this.resultShown = true;
        const game = this.game;
        const result = summary(game);
        const { best } = recordGame(this.stats, game.score);
        save('stats', this.stats);
        recordResult({ game: GAME, id: `${GAME}-${game.seed}-${this.started}`, outcome: null });
        music.play(best ? 'win' : 'notify');
        $('result-title').textContent = best ? '新記録！' : 'ゲーム終了';
        $('result-score').textContent = `${formatScore(result.score)} 点`;
        const rows = [
            ['プレイ時間', formatTime(result.seconds)],
            ['バンパー', `${result.bumper} 回`],
            ['ターゲットのボーナス', `${result.bonus} 回`],
            ['最大の倍率', `×${result.maxMultiplier}`]
        ];
        $('result-list').innerHTML = rows.map(([name, value]) => `<dt>${name}</dt><dd>${value}</dd>`).join('');
        const bestLine = $('result-best');
        bestLine.hidden = false;
        bestLine.textContent = best ? 'ハイスコアを更新しました' : `ハイスコア ${formatScore(this.stats.best)}`;
        this.releaseInputs();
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

    frame(now) {
        const game = this.game;
        if (!game) return;
        const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
        this.last = now;
        if (!this.paused && game.phase !== 'over') {
            this.acc += dt;
            let steps = 0;
            while (this.acc >= DT && steps < MAX_STEPS_PER_FRAME && game.phase !== 'over') {
                if (!this.inRace) tick(game);
                else if (this.race?.canPlay()) {   // オンライン：始まる前と、確定したあとは進めない
                    tick(game);
                    this.race.changed();
                }
                this.acc -= DT;
                steps++;
            }
            if (steps >= MAX_STEPS_PER_FRAME) this.acc = 0;
            if (!this.inRace && game.phase === 'play' && now - this.lastInput > IDLE_PAUSE_MS) this.pause('しばらく操作がなかったので、一時停止しました');
        }
        this.decay(dt);
        this.render();
        this.updateHud();
        if (this.inRace && game.phase === 'over' && !this.raceNoted) {
            this.raceNoted = true;   // オンライン：結果は順位の窓で出す。ここでは終わったことだけ知らせる
            music.play('notify');
            this.toast('ボールを使いきりました。ほかの人を待っています');
        }
        if (game.phase === 'over' && !this.resultShown) this.finish();
    }

    decay(dt) {
        for (const list of Object.values(this.flash)) {
            for (let i = 0; i < list.length; i++) if (list[i] > 0) list[i] = Math.max(0, list[i] - dt * 4);
        }
        this.shake = Math.max(0, this.shake - dt * 30);
    }

    // ---------- 描画・表示 ----------

    resize() {
        const field = $('field');
        const rect = field.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const scale = Math.min((rect.width - 8) / W, (rect.height - 8) / H);
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        this.view = { scale, dpr };
        this.canvas.style.width = `${Math.floor(W * scale)}px`;
        this.canvas.style.height = `${Math.floor(H * scale)}px`;
        this.canvas.width = Math.floor(W * scale * dpr);
        this.canvas.height = Math.floor(H * scale * dpr);
    }

    render() {
        const { ctx, game } = this;
        if (!ctx || !game) return;
        const k = this.canvas.width / W;
        ctx.setTransform(k, 0, 0, k, 0, 0);
        if (this.shake > 0 && !this.reduceMotion.matches) {
            ctx.translate((Math.random() - 0.5) * this.shake * 0.6, (Math.random() - 0.5) * this.shake * 0.6);
        }
        drawTable(ctx, sceneOf(game, this.flash, this.reduceMotion.matches));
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
        this.setText('multiplier', `×${game.multiplier}`);
        const left = Math.max(0, game.ballsLeft);
        this.setText('balls', '●'.repeat(left) + '○'.repeat(Math.max(0, BALLS - left)));
        $('balls').setAttribute('aria-label', `残りのボール ${left}個`);
        const ready = game.phase === 'ready' && !this.paused;
        if ($('prompt').hidden === ready) $('prompt').hidden = !ready;
    }

    toast(text) {
        const el = $('toast');
        el.textContent = text;
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 1800);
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
        const game = this.game;
        switch (event.type) {
            case 'launch':
                music.play('place');
                this.addLog(`ボール ${BALLS - game.ballsLeft + 1}：打ち出し（強さ ${Math.round(event.power * 100)}%）`);
                this.lastInput = performance.now();
                break;
            case 'bumper':
                this.flash.bumpers[event.i] = 1;
                music.play('select');
                this.shake = Math.max(this.shake, 2);
                break;
            case 'sling':
                this.flash.slings[event.i] = 1;
                music.play('select', { volume: 0.8 });
                break;
            case 'flipper':
                if (event.speed > 300) music.play('place', { volume: 0.5 });
                break;
            case 'target':
                this.flash.targets[event.i] = 1;
                music.play('capture');
                break;
            case 'targetsAll':
                music.play('gain', { delay: 0.12 });
                this.toast(`ターゲット全部！ ボーナス`);
                this.addLog('ターゲットを全部倒した（ボーナス）');
                break;
            case 'lane':
                this.flash.lanes[event.i] = 1;
                music.play('gain');
                break;
            case 'multiplier':
                music.play('gain', { delay: 0.15 });
                this.toast(`倍率 ×${event.value}`);
                this.addLog(`レーンがそろった（倍率 ×${event.value}）`);
                break;
            case 'drain':
                music.play('pay');
                this.shake = 12;
                this.addLog(event.ballsLeft > 0 ? `ボールを失った（残り ${event.ballsLeft} 個）` : '最後のボールを失った');
                break;
            case 'return':
                this.toast('ボールが通路に戻りました。もう一度打ち出せます');
                this.addLog('打ち出しが弱くて、ボールが戻った');
                break;
            case 'rescue':
                this.toast('ボールが止まったので、台が軽く弾きました');
                this.addLog('止まったボールを台が弾いた');
                break;
            default:
        }
    }

    // ---------- 入力 ----------

    command(command) {
        if (!this.game || this.paused || this.game.phase === 'over') return;
        if (this.inRace && !this.race?.canPlay()) return;
        this.lastInput = performance.now();
        applyCommand(this.game, command);
    }

    press(role, down) {
        if (role === 'plunger') this.command({ type: 'plunger', down });
        else this.command({ type: 'flipper', side: role, down });
    }

    releaseInputs() {
        for (const role of new Set(this.pointers.values())) this.release(role);
        this.pointers.clear();
        this.keys.clear();
    }

    // 離したときの扱い：フリッパーは下げ、スプリングは、一時停止なら取り消し、ふつうは打ち出す
    release(role) {
        if (!this.game || this.game.phase === 'over') return;
        if (role === 'plunger') applyCommand(this.game, this.paused ? { type: 'plunger', cancel: true } : { type: 'plunger', down: false });
        else applyCommand(this.game, { type: 'flipper', side: role, down: false });
    }

    gameActive() {
        return !$('screen-game').hidden && this.game && !this.paused && !document.querySelector('dialog[open]');
    }

    onPointerDown(event) {
        if (!this.gameActive() || event.button > 0) return;
        const rect = $('field').getBoundingClientRect();
        const side = event.clientX < rect.left + rect.width / 2 ? 'left' : 'right';
        const role = this.game.phase === 'ready' ? 'plunger' : side;
        this.pointers.set(event.pointerId, role);
        try { $('field').setPointerCapture(event.pointerId); } catch { /* 取れなくても遊べる */ }
        this.press(role, true);
        event.preventDefault();
    }

    onPointerUp(event) {
        const role = this.pointers.get(event.pointerId);
        if (!role) return;
        this.pointers.delete(event.pointerId);
        // 同じ役を押している指がほかに残っていれば、離さない
        if ([...this.pointers.values()].includes(role)) return;
        this.release(role);
    }

    keyRole(event) {
        switch (event.code) {
            case 'ArrowLeft': case 'KeyZ': return 'left';
            case 'ArrowRight': case 'Slash': return 'right';
            case 'Space': case 'ArrowDown': return 'plunger';
            default: return null;
        }
    }

    onKeyDown(event) {
        if (event.code === 'KeyP' && this.game && !event.repeat && !$('screen-game').hidden && !document.querySelector('dialog[open]')) {
            this.pause();
            return;
        }
        const role = this.keyRole(event);
        if (!role || !this.gameActive()) return;
        event.preventDefault();
        if (event.repeat || this.keys.has(event.code)) return;
        this.keys.add(event.code);
        this.press(role, true);
    }

    onKeyUp(event) {
        const role = this.keyRole(event);
        if (!role) return;
        if (!$('screen-game').hidden) event.preventDefault();
        if (!this.keys.delete(event.code)) return;
        if ([...this.keys].some(code => this.keyRole({ code }) === role)) return;
        this.release(role);
    }

    // ---------- 一時停止・ダイアログ ----------

    // 一時停止にする（ダイアログは出さない）。押している入力は、スプリングは取り消し、フリッパーは下げる
    holdGame() {
        if (!this.game || this.inRace || this.paused || this.game.phase === 'over' || $('screen-game').hidden) return false;
        this.paused = true; // 先に止める（release が、スプリングを取り消す側になる）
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
        this.lastInput = this.last;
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
        field.addEventListener('pointerdown', (e) => this.onPointerDown(e));
        field.addEventListener('pointerup', (e) => this.onPointerUp(e));
        field.addEventListener('pointercancel', (e) => this.onPointerUp(e));
        field.addEventListener('lostpointercapture', (e) => this.onPointerUp(e));
        field.addEventListener('contextmenu', (e) => e.preventDefault());
        document.addEventListener('keydown', (e) => this.onKeyDown(e));
        document.addEventListener('keyup', (e) => this.onKeyUp(e));
        window.addEventListener('resize', () => this.resize());
        window.addEventListener('orientationchange', () => setTimeout(() => this.resize(), 200));

        // 画面を離れたら、自動で一時停止する
        document.addEventListener('visibilitychange', () => { if (document.hidden) this.pause('画面を離れたので、一時停止しました'); });
        window.addEventListener('blur', () => this.pause('画面を離れたので、一時停止しました'));
        window.addEventListener('pagehide', () => this.pause());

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
            if (!g || g.phase === 'over' || (g.score === 0 && g.phase === 'ready' && g.ballsLeft === BALLS)) {
                this.showTitle(); // まだ何も始まっていないときは、確かめずに戻る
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

export { COLORS, drawScene };
