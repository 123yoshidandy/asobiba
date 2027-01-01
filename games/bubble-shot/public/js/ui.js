/**
 * 画面の流れ（タイトル・ゲーム・一時停止・結果）と、指の操作・描画
 *
 * ルールは撃った瞬間に決まる（game.js）。画面は、撃つ前の盤の上で玉を飛ばしてから、消える・落ちる動きを見せる
 * 動くものがないときは、描画を止める（kick で必要なときだけ回す）
 */

import { aimFrom, applyCommand, createGame, H, R, replay, SHOOTER, trace, W, COLOR_NAMES, lowestY, DEAD_Y, ROW } from './game.js';
import { LEVEL_COUNT } from './levels.js';
import { COLORS, drawBall, drawField, drawGuide, drawShooter, label, NEXT_AT } from './render.js';
import { renderHelpPictures } from './help-pictures.js';
import { createSeed } from './random.js';
import { formatScore, normalizeStats, recordGame, unlockedLevels } from './stats.js';
import { load, save, slot } from './storage.js';
import { guardStart, notifyBrokenSave } from './safe-storage.js';
import { music } from './music.js';
import { sendResult } from './send-result.js';

const FLIGHT_SPEED = 1300;     // 玉の飛ぶ速さ（盤の単位／秒）
const RESUME_SECONDS = 2;      // 再開の前の数え
const MAX_LOG = 60;

const $ = (id) => document.getElementById(id);

export const normalizeSettings = (raw, open = LEVEL_COUNT) => ({
    mode: raw?.mode === 'endless' ? 'endless' : 'level',
    level: Number.isInteger(raw?.level) ? Math.min(open, Math.max(1, raw.level)) : open
});

// 撃つ前の盤の控え（描画用）
const snapshot = (game) => ({ rows: game.rows.map(row => row.slice()), parity: game.parity, drop: game.drop, queue: game.queue.slice(), left: game.every - game.sinceDrop });

// 1発のできごとを、履歴の1行にする
export function shotText(shot, event) {
    const name = COLOR_NAMES[event.color];
    if (!event.popped.length) return `${shot} 発目：${name}を置いた`;
    const drop = event.dropped.length ? `、${event.dropped.length} 個落とした` : '';
    return `${shot} 発目：${name}を ${event.popped.length} 個消した${drop}`;
}

const RESULT_DELAY_MS = 900;   // 終わってから、結果を出すまで（最後の盤を見せる）

export default class UI {
    constructor() {
        this.stats = normalizeStats(load('stats'));
        this.settings = normalizeSettings(load('settings'), unlockedLevels(this.stats));
        this.game = null;
        this.aim = null;               // 狙っている向き（a）。指を置いていないときは null
        this.pointerId = null;
        this.anim = null;              // 飛んでいる玉
        this.pieces = [];              // 消える・落ちる玉（見た目だけ）
        this.paused = false;
        this.resumeLeft = 0;
        this.logLines = [];
        this.raf = 0;
        this.last = 0;
        this.reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
        this.race = null;        // オンラインの対戦の進め方（solo-race-kit の SoloRaceSession。online.js が渡す）
        this.onlineLeave = null; // オンラインの対戦中の「ホーム」（online.js が決める。確認してから部屋を出る）
        this.canvas = $('board');
        this.ctx = this.canvas.getContext('2d');
        this.bind();
    }

    // ---------- タイトル ----------

    showScreen(name) {
        $('screen-title').hidden = name !== 'title';
        $('screen-game').hidden = name !== 'game';
    }

    showTitle() {
        this.stopLoop();
        this.game = null;
        this.anim = null;
        this.pieces = [];
        this.showScreen('title');
        this.renderTitle();
        this.drawTitleArt();
        renderHelpPictures($('help'));
    }

    renderTitle() {
        const { mode, level } = this.settings;
        const open = unlockedLevels(this.stats);
        document.querySelectorAll('.mode-btn').forEach(b => b.setAttribute('aria-checked', String(b.dataset.mode === mode)));
        $('level-picker').hidden = mode !== 'level';
        $('level-list').hidden = mode !== 'level';
        $('mode-note').textContent = mode === 'level' ? '玉をぜんぶ消すと、次の面へ' : '段が増え続ける。どこまで点を取れるか';
        $('level-value').textContent = `面 ${level}`;
        $('level-note').textContent = this.stats.cleared.includes(level) ? `クリア済み・最高 ${formatScore(this.stats.levelBest[level] ?? 0)} 点` : `全 ${LEVEL_COUNT} 面`;
        $('level-prev').disabled = level <= 1;
        $('level-next').disabled = level >= open;
        $('record').textContent = mode === 'level'
            ? (this.stats.cleared.length ? `クリアした面 ${this.stats.cleared.length} / ${LEVEL_COUNT}` : 'まだ遊んでいません')
            : (this.stats.endlessBest ? `最高 ${formatScore(this.stats.endlessBest)} 点` : 'まだ遊んでいません');
        const saved = slot.peek();
        $('resume').hidden = !saved;
        $('resume').textContent = saved ? `続きから（${saved.mode === 'level' ? `面 ${saved.level}` : '終わりなし'}）` : '続きから';
    }

    setSettings(patch) {
        this.settings = normalizeSettings({ ...this.settings, ...patch }, unlockedLevels(this.stats));
        save('settings', this.settings);
        this.renderTitle();
    }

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
        ctx.fillStyle = COLORS.bg;
        ctx.fillRect(0, 0, width, height);
        [[0, 0, 1, 1, 2, 2, 3, 3], [4, 0, 1, 5, 2, 3, 4]].forEach((row, r) => row.forEach((color, c) => drawBall(ctx, 18 + c * 32 + r * 16, 18 + r * 28, color)));
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 255, 255, .7)';
        ctx.lineWidth = 3;
        ctx.lineCap = 'round';
        ctx.setLineDash([1, 9]);
        ctx.beginPath();
        ctx.moveTo(130, 126);
        ctx.lineTo(236, 92);
        ctx.lineTo(186, 68);
        ctx.stroke();
        ctx.restore();
        drawBall(ctx, 130, 126, 2);
    }

    // ---------- ゲームの始まり・終わり ----------

    startGame() {
        const { mode, level } = this.settings;
        const game = createGame({ mode, level, seed: createSeed() });
        slot.save(game);
        this.enter(game);
        this.addLog(mode === 'level' ? `面 ${level} を始めた` : '終わりなしを始めた');
    }

    resumeSaved() {
        const saved = slot.load();
        if (!saved) {
            notifyBrokenSave();
            this.showTitle();
            return;
        }
        this.enter(replay(saved));
        this.addLog('続きから');
    }

    enter(game) {
        this.game = game;
        this.aim = null;
        this.pointerId = null;
        this.anim = null;
        this.pieces = [];
        this.paused = false;
        this.resumeLeft = 0;
        this.logLines = [];
        this.showScreen('game');
        this.closeDialogs();
        this.resize();
        this.updateHud();
    }

    // ---------- オンライン（同じ盤で競う）。記録・続きからの保存には数えない。記録は race が送る ----------

    beginOnline(game, race) {
        this.race = race;
        $('pause').hidden = true; // オンラインは止められない
        this.enter(game);
    }

    endOnline() {
        this.race = null;
        $('pause').hidden = false;
        this.showTitle();
    }

    // 撃つ・入れ替えのあと：ひとりなら保存し、オンラインなら記録を送る
    keep() {
        if (this.race) this.race.changed();
        else slot.save(this.game);
    }

    closeDialogs() {
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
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
        this.freshStats();
        this.best = recordGame(this.stats, this.game).best;
        this.keepStats();
        sendResult(this.game);
        slot.clear();
    }

    finish() {
        const game = this.game;
        // 結果の窓は、対戦の終わりに online.js が出す
        if (this.race) {
            this.toast('ほかの人を待っています');
            return;
        }
        const best = this.best;
        const win = game.over === 'win';
        music.play(win || best ? 'win' : 'lose');
        $('result-title').textContent = win ? '面クリア！' : (game.mode === 'endless' && best ? '新記録！' : '線を超えました');
        $('result-score').textContent = `${formatScore(game.score)} 点`;
        $('result-note').textContent = `撃った数 ${game.shots} 発`;
        const hasNext = win && game.level < LEVEL_COUNT;
        $('again').textContent = hasNext ? '次の面' : 'もう一度';
        this.againLevel = hasNext ? game.level + 1 : game.level;
        // 最後に何が起きたかが見えるよう、少し間を置いてから結果を出す
        setTimeout(() => {
            if (this.game === game && !$('screen-game').hidden) this.openDialog($('result'));
        }, RESULT_DELAY_MS);
    }

    again() {
        const { mode } = this.game;
        $('result').close();
        if (mode === 'level') this.setSettings({ mode, level: this.againLevel });
        else this.setSettings({ mode });
        this.startGame();
    }

    // ---------- 撃つ ----------

    canAct() {
        if (this.race && !this.race.canPlay()) return false;
        return Boolean(this.game) && !this.game.over && !this.anim && !this.paused && this.resumeLeft <= 0 && !document.querySelector('dialog[open]');
    }

    swap() {
        if (!this.canAct() || !applyCommand(this.game, { type: 'swap' })) return;
        this.keep();
        music.play('select');
        this.render();
    }

    shoot(a) {
        if (!this.canAct()) return;
        const before = snapshot(this.game);
        const event = applyCommand(this.game, { type: 'shoot', a });
        if (!event) return;
        // 撃った時点で保存する（飛んでいる間に閉じても、撃ち直せない）
        this.keep();
        // 勝ち負けが決まる1発は、撃った時点で記録する（飛んでいる間にホームに戻っても残る）
        if (this.game.over && !this.race) this.record();
        const lengths = event.points.slice(1).map((p, i) => Math.hypot(p.x - event.points[i].x, p.y - event.points[i].y));
        this.anim = { event, before, lengths, total: lengths.reduce((s, v) => s + v, 0), dist: 0 };
        music.play('place');
        if (this.reduceMotion.matches) this.anim.dist = this.anim.total;
        this.kick();
    }

    // 玉が着いた：消える・落ちる動きと音を始める
    land() {
        const { event } = this.anim;
        this.anim = null;
        const game = this.game;
        if (event.popped.length) {
            music.play('gain');
            if (event.dropped.length) music.play('capture', { delay: 0.15 });
        }
        if (!this.reduceMotion.matches) {
            this.pieces = [
                ...event.popped.map(p => ({ ...p, kind: 'pop', t: 0 })),
                ...event.dropped.map((p, i) => ({ ...p, kind: 'fall', t: 0, vx: ((i % 5) - 2) * 30, vy: -40 - (i % 3) * 30 }))
            ];
        }
        this.addLog(shotText(game.shots, event));
        if (event.cleared) this.toast('盤を空にした！ ボーナス');
        else if (event.lowered && !game.over) {
            music.play('notify');
            this.toast(game.mode === 'level' ? '天井が下がった' : '段が増えた');
        }
        this.updateHud();
        if (game.over) this.finish();
    }

    // ---------- ループ ----------

    kick() {
        if (this.raf) return;
        this.last = performance.now();
        const frame = (now) => {
            this.raf = 0;
            const dt = Math.min(0.05, Math.max(0, (now - this.last) / 1000));
            this.last = now;
            if (this.game && !this.paused) this.advance(dt);
            this.render();
            if (this.game && !this.paused && (this.anim || this.pieces.length || this.resumeLeft > 0)) this.raf = requestAnimationFrame(frame);
        };
        this.raf = requestAnimationFrame(frame);
    }

    stopLoop() {
        if (this.raf) cancelAnimationFrame(this.raf);
        this.raf = 0;
    }

    advance(dt) {
        if (this.resumeLeft > 0) {
            const before = Math.ceil(this.resumeLeft);
            this.resumeLeft = Math.max(0, this.resumeLeft - dt);
            if (this.resumeLeft > 0 && Math.ceil(this.resumeLeft) !== before) music.play('select');
            return;
        }
        if (this.anim) {
            this.anim.dist += FLIGHT_SPEED * dt;
            if (this.anim.dist >= this.anim.total) this.land();
        }
        for (const p of this.pieces) {
            p.t += dt;
            if (p.kind === 'fall') {
                p.vy += 1400 * dt;
                p.x += p.vx * dt;
                p.y += p.vy * dt;
            }
        }
        this.pieces = this.pieces.filter(p => (p.kind === 'pop' ? p.t < 0.22 : p.y < H + R));
    }

    // ---------- 描画・表示 ----------

    resize() {
        const rect = $('field').getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const scale = Math.min(rect.width / W, rect.height / H);
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        this.canvas.style.width = `${Math.floor(W * scale)}px`;
        this.canvas.style.height = `${Math.floor(H * scale)}px`;
        this.canvas.width = Math.floor(W * scale * dpr);
        this.canvas.height = Math.floor(H * scale * dpr);
        this.render();
    }

    flightPoint() {
        const { event, lengths } = this.anim;
        let rest = this.anim.dist;
        for (let i = 0; i < lengths.length; i++) {
            if (rest <= lengths[i] && lengths[i] > 0) {
                const a = event.points[i];
                const b = event.points[i + 1];
                const k = rest / lengths[i];
                return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
            }
            rest -= lengths[i];
        }
        return event.points[event.points.length - 1];
    }

    render() {
        const { ctx, game } = this;
        if (!ctx || !game) return;
        const k = this.canvas.width / W;
        ctx.setTransform(k, 0, 0, k, 0, 0);
        ctx.clearRect(0, 0, W, H);
        const view = this.anim ? this.anim.before : game;
        drawField(ctx, view, { danger: lowestY(view) > DEAD_Y - ROW * 2 });
        for (const p of this.pieces) {
            if (p.kind === 'pop') drawBall(ctx, p.x, p.y, p.color, R * (1 + p.t * 2), 1 - p.t / 0.22);
            else drawBall(ctx, p.x, p.y, p.color);
        }
        if (this.anim) {
            drawShooter(ctx, null, this.anim.before.queue[1], this.anim.before.left);
            const at = this.flightPoint();
            drawBall(ctx, at.x, at.y, this.anim.event.color);
        } else {
            if (this.aim !== null && !game.over) drawGuide(ctx, game, trace(game, this.aim), game.queue[0]);
            drawShooter(ctx, game.over ? null : game.queue[0], game.over ? null : game.queue[1], game.every - game.sinceDrop);
            if (!game.shots && this.aim === null) label(ctx, '指で引いて狙い、離すと撃つ', W / 2, SHOOTER.y - 56, COLORS.muted, 14);
        }
        if (this.resumeLeft > 0) {
            ctx.fillStyle = 'rgba(6, 10, 24, .55)';
            ctx.fillRect(0, H * 0.42, W, H * 0.18);
            label(ctx, String(Math.ceil(this.resumeLeft)), W / 2, H * 0.51, COLORS.gold, 52);
        }
    }

    updateHud() {
        const game = this.game;
        if (!game) return;
        $('score').textContent = formatScore(game.score);
        $('stage').textContent = game.mode === 'level' ? `面 ${game.level}` : '終わりなし';
        $('swap').disabled = Boolean(game.over) || game.queue[0] === game.queue[1];
        this.render();
    }

    toast(text) {
        const el = $('toast');
        el.textContent = text;
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 1600);
    }

    addLog(text) {
        this.logLines.push(text);
        if (this.logLines.length > MAX_LOG) this.logLines.shift();
    }

    // ---------- 指の操作 ----------

    toBoard(event) {
        const rect = this.canvas.getBoundingClientRect();
        return { x: (event.clientX - rect.left) / rect.width * W, y: (event.clientY - rect.top) / rect.height * H };
    }

    onPointerDown(event) {
        if (!this.canAct() || this.pointerId !== null || event.button > 0) return;
        const p = this.toBoard(event);
        event.preventDefault();
        if (Math.hypot(p.x - NEXT_AT.x, p.y - NEXT_AT.y) < 30) {
            this.swap();
            this.updateHud();
            return;
        }
        this.pointerId = event.pointerId;
        try { $('field').setPointerCapture(event.pointerId); } catch { /* 取れなくても遊べる */ }
        this.aim = aimFrom(p.x, p.y);
        this.render();
    }

    onPointerMove(event) {
        if (event.pointerId !== this.pointerId || !this.canAct()) return;
        const p = this.toBoard(event);
        this.aim = aimFrom(p.x, p.y);
        this.render();
    }

    onPointerUp(event) {
        if (event.pointerId !== this.pointerId) return;
        const p = this.toBoard(event);
        const a = aimFrom(p.x, p.y);
        this.cancelAim();
        if (a !== null) this.shoot(a);
    }

    cancelAim() {
        this.pointerId = null;
        this.aim = null;
        this.render();
    }

    // ---------- 一時停止・ダイアログ ----------

    hold() {
        if (this.race || !this.game || this.game.over || this.paused || $('screen-game').hidden) return false;
        this.paused = true;
        this.cancelAim();
        return true;
    }

    pause(note = '') {
        if (this.hold()) this.openMenu(note);
    }

    resume() {
        if (!this.game || !this.paused) return;
        this.paused = false;
        this.resumeLeft = RESUME_SECONDS;
        music.play('select');
        this.kick();
    }

    openMenu(note = '') {
        $('pause-note').textContent = note;
        const log = $('log');
        log.replaceChildren(...[...this.logLines].reverse().map(line => {
            const item = document.createElement('li');
            item.textContent = line;
            return item;
        }));
        this.openDialog($('menu-dialog'));
    }

    openDialog(dialog) {
        if (dialog.open) return;
        try { dialog.showModal(); } catch { dialog.setAttribute('open', ''); }
        dialog.querySelector('h2')?.focus();
    }

    openLevels() {
        const open = unlockedLevels(this.stats);
        $('level-grid').replaceChildren(...Array.from({ length: LEVEL_COUNT }, (_, i) => {
            const n = i + 1;
            const button = document.createElement('button');
            const done = this.stats.cleared.includes(n);
            button.type = 'button';
            button.className = 'level-cell';
            button.textContent = done ? `${n} ✓` : String(n);
            button.disabled = n > open;
            button.setAttribute('aria-label', `面 ${n}${done ? '（クリア済み）' : n > open ? '（まだ選べません）' : ''}`);
            button.setAttribute('aria-pressed', String(n === this.settings.level));
            button.addEventListener('click', () => {
                this.setSettings({ level: n });
                $('levels').close();
            });
            return button;
        }));
        this.openDialog($('levels'));
    }

    bind() {
        const field = $('field');
        field.addEventListener('pointerdown', (e) => this.onPointerDown(e));
        field.addEventListener('pointermove', (e) => this.onPointerMove(e));
        field.addEventListener('pointerup', (e) => this.onPointerUp(e));
        field.addEventListener('pointercancel', () => this.cancelAim());
        field.addEventListener('contextmenu', (e) => e.preventDefault());
        window.addEventListener('resize', () => this.resize());

        const away = () => this.pause('画面を離れたので、一時停止しました');
        document.addEventListener('visibilitychange', () => { if (document.hidden) away(); });
        window.addEventListener('blur', away);
        window.addEventListener('pagehide', away);

        document.querySelectorAll('.mode-btn').forEach(b => b.addEventListener('click', () => this.setSettings({ mode: b.dataset.mode })));
        $('level-prev').addEventListener('click', () => this.setSettings({ level: this.settings.level - 1 }));
        $('level-next').addEventListener('click', () => this.setSettings({ level: this.settings.level + 1 }));
        $('level-list').addEventListener('click', () => this.openLevels());
        $('levels').addEventListener('click', (e) => { if (e.target.closest('.close')) $('levels').close(); });
        guardStart($('start'), () => (slot.peek()?.log.length ? slot.peek() : null), () => this.startGame());
        $('resume').addEventListener('click', () => this.resumeSaved());

        $('swap').addEventListener('click', () => { this.swap(); this.updateHud(); });
        // ひとりの途中のゲームは保存してある。オンラインは確認してから部屋を出る
        $('home').addEventListener('click', () => (this.race && this.onlineLeave ? this.onlineLeave() : this.showTitle()));
        $('pause').addEventListener('click', () => this.pause());
        $('resume-game').addEventListener('click', () => $('menu-dialog').close());
        $('new-game').addEventListener('click', () => { this.menuAction = 'restart'; $('menu-dialog').close(); });
        $('menu-dialog').addEventListener('close', () => {
            const action = this.menuAction;
            this.menuAction = null;
            if (action === 'restart') {
                const { mode, level } = this.game;
                this.settings = { mode, level };
                this.startGame();
            } else this.resume();
        });
        $('again').addEventListener('click', () => this.again());
        $('result-home').addEventListener('click', () => { $('result').close(); this.showTitle(); });
        // 結果の窓を Esc などで閉じたら、タイトルへ（終わった盤には操作がない）
        $('result').addEventListener('cancel', (e) => { e.preventDefault(); $('result').close(); this.showTitle(); });

        const openHelp = () => this.openDialog($('help'));
        $('open-help-title').addEventListener('click', openHelp);
        $('open-help-game').addEventListener('click', () => { this.hold(); openHelp(); });
        $('help').addEventListener('click', (e) => { if (e.target.closest('.close')) $('help').close(); });
        $('help').addEventListener('close', () => { if (!$('screen-game').hidden) this.resume(); });
    }
}
