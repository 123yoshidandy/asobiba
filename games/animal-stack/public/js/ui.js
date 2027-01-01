/**
 * 画面の流れ（タイトル・ゲーム・一時停止・結果）と、指の操作・描画
 *
 * 落としたあとは、固定の刻みで game を進めて見せる。静まったら、描画も計算も止める
 * 操作：盤を左右になぞると置く位置が動く。回すボタンで向き、「落とす」で置く
 */

import { applyCommand, createGame, holdBody, MAX_X, nextAnimal, replay, step, towerTop, DT } from './game.js';
import { ANIMALS } from './animals.js';
import { createBody } from './physics.js';
import { think } from './cpu-player.js';
import { createNormalizeLevel, CPU_LEVEL_LABELS, mountLevelNote } from './cpu-levels.js';
import { COLORS, drawAnimal, drawStage, label, toCm } from './render.js';
import { renderHelpPictures } from './help-pictures.js';
import { createSeed } from './random.js';
import { normalizeStats, recordGame } from './stats.js';
import { load, save, slot } from './storage.js';
import { guardStart, notifyBrokenSave } from './safe-storage.js';
import { music } from './music.js';
import { sendResult } from './send-result.js';

mountLevelNote(globalThis.document?.querySelector?.('#level-group'));

const VIEW_W = 340;            // 画面の横に入る世界の長さ
const MIN_VIEW_H = 380;
const FLOOR = -60;             // 画面の下の端の高さ（塔が低いとき）
const MAX_STEPS_PER_FRAME = 8;
const RESUME_SECONDS = 2;
const RESULT_DELAY_MS = 900;
const CPU_SHOW_MS = 650;       // CPU が置く場所を見せる間
const MAX_LOG = 60;
const normalizeLevel = createNormalizeLevel();

const $ = (id) => document.getElementById(id);

export const normalizeSettings = (raw) => ({
    mode: ['solo', 'cpu', 'two'].includes(raw?.mode) ? raw.mode : 'solo',
    level: normalizeLevel(raw?.level)
});

export const playerName = (game, turn) => {
    if (game.mode === 'solo') return 'あなた';
    if (game.mode === 'cpu') return turn === 0 ? 'あなた' : 'CPU';
    return turn === 0 ? '1P' : '2P';
};

export default class UI {
    constructor() {
        this.stats = normalizeStats(load('stats'));
        this.settings = normalizeSettings(load('settings'));
        this.game = null;
        this.hold = { x: 0, r: 0 };
        this.drag = null;
        this.paused = false;
        this.resumeLeft = 0;
        this.hinted = false;
        this.cpuTimer = 0;
        this.hintTimer = 0;
        this.resultTimer = 0;
        this.acc = 0;
        this.last = 0;
        this.raf = 0;
        this.view = { w: VIEW_W, h: MIN_VIEW_H, k: 1, dpr: 1 };
        this.bottom = FLOOR;
        this.logLines = [];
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
        // 対戦中の「ホーム」は、確認してから部屋を出る
        if (this.race && this.onlineLeave) {
            this.onlineLeave();
            return;
        }
        this.stopAll();
        this.game = null;
        this.showScreen('title');
        this.renderTitle();
        this.drawTitleArt();
        renderHelpPictures($('help'));
    }

    renderTitle() {
        const { mode, level } = this.settings;
        document.querySelectorAll('.mode-btn').forEach(b => b.setAttribute('aria-checked', String(b.dataset.mode === mode)));
        document.querySelectorAll('.level-btn').forEach(b => b.setAttribute('aria-checked', String(b.dataset.level === level)));
        $('level-group').hidden = mode !== 'cpu';
        $('mode-note').textContent = { solo: '高さと数を伸ばす', cpu: '交代で置いて、落としたほうの負け', two: '1台を2人で回して、落としたほうの負け' }[mode];
        const record = this.stats.versus[level];
        $('record').textContent = mode === 'solo'
            ? (this.stats.bestCount ? `最高 ${this.stats.bestCount} 匹・${toCm(this.stats.bestHeight)}cm` : 'まだ遊んでいません')
            : mode === 'cpu' ? `${CPU_LEVEL_LABELS[level]}に ${record.win} 勝 ${record.lose} 敗` : '';
        const saved = slot.peek();
        $('resume').hidden = !saved;
        $('resume').textContent = saved ? `続きから（${saved.log.length} 匹）` : '続きから';
    }

    setSettings(patch) {
        this.settings = normalizeSettings({ ...this.settings, ...patch });
        save('settings', this.settings);
        this.renderTitle();
    }

    drawTitleArt() {
        const canvas = $('title-art');
        const width = 260;
        const height = 170;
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
        const map = (x, y) => [width / 2 + x * 0.85, height - 26 - y * 0.85];
        drawStage(ctx, map, width, height);
        [['elephant', -6, 27], ['turtle', 0, 70], ['chick', -8, 108]].forEach(([id, x, y]) => {
            const kind = ANIMALS.findIndex(a => a.id === id);
            drawAnimal(ctx, createBody(ANIMALS[kind].shape, x, y), kind, map);
        });
    }

    // ---------- ゲームの始まり・終わり ----------

    startGame() {
        const { mode, level } = this.settings;
        const game = createGame({ mode, level, seed: createSeed() });
        slot.save(game);
        this.enter(game);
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
        if (this.game.over) this.finish();
    }

    stopAll() {
        this.stopLoop();
        clearTimeout(this.cpuTimer);
        clearTimeout(this.hintTimer);
        clearTimeout(this.resultTimer);
        this.cpuTimer = 0;
        this.resultTimer = 0;
    }

    closeDialogs() {
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
    }

    enter(game) {
        this.stopAll();
        this.game = game;
        this.hold = { x: 0, r: 0 };
        this.drag = null;
        this.paused = false;
        this.resumeLeft = 0;
        this.hinted = false;
        this.acc = 0;
        this.logLines = [];
        this.showScreen('game');
        this.closeDialogs();
        this.resize();
        this.bottom = this.targetBottom();
        this.updateHud();
        this.startTurn();
    }

    isCpuTurn() {
        return Boolean(this.game) && this.game.mode === 'cpu' && this.game.turn === 1;
    }

    startTurn() {
        if (!this.game || this.game.over || this.game.moving) return;
        this.hold = { x: 0, r: 0 };
        this.hinted = false;
        this.updateHud();
        if (this.isCpuTurn()) this.runCpu();
    }

    // CPU は、候補を1つ試すごとに画面へ制御を返す。一時停止と画面の移動で打ち切る
    runCpu() {
        const game = this.game;
        const search = think(game, game.level);
        const waiting = () => this.game === game && !this.paused && this.resumeLeft <= 0;
        const next = () => {
            if (!waiting()) return;
            const result = search.next();
            if (!result.done) {
                this.cpuTimer = setTimeout(next, 0);
                return;
            }
            this.hold = { x: result.value.x, r: result.value.r };
            this.render();
            this.cpuTimer = setTimeout(() => { if (waiting()) this.drop(); }, CPU_SHOW_MS);
        };
        clearTimeout(this.cpuTimer);
        this.cpuTimer = setTimeout(next, 300);
    }

    drop() {
        const game = this.game;
        const kind = nextAnimal(game);
        const who = playerName(game, game.turn);
        if (!applyCommand(game, { type: 'drop', x: this.hold.x, r: this.hold.r })) return;
        // 落とした時点で保存する（落ちる途中で閉じても、置き直せない）
        // 対戦は端末に残すだけにして、静まってから送る（落ちている途中で送ると、サーバーが先に結果を決める）
        if (this.race) this.race.save();
        else slot.save(game);
        this.addLog(`${game.log.length} 匹目：${who}が${ANIMALS[kind].name}を置いた`);
        this.drag = null;
        this.hinted = false;
        this.acc = 0;
        music.play('place');
        this.updateHud();
        this.kick();
    }

    settled() {
        const game = this.game;
        this.updateHud();
        if (this.race) {
            // 時間切れなどで、もう結果が決まっていれば送らない
            if ((this.race.me()?.finishedAt ?? null) === null) this.race.changed();
            if (game.over) {
                music.play('error');
                this.toast('落ちました。ほかの人を待っています');
            } else this.startTurn();
            return;
        }
        if (game.over) {
            this.addLog(`${playerName(game, game.over.loser)}が落とした`);
            music.play('error');
            this.resultTimer = setTimeout(() => this.finish(), RESULT_DELAY_MS);
            return;
        }
        this.startTurn();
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
        const game = this.game;
        // 対戦の順位は online.js が出す（ひとりの記録には数えない）
        if (this.race || !game?.over) return;
        this.freshStats();
        const { best } = recordGame(this.stats, game);
        this.keepStats();
        sendResult(game);
        slot.clear();
        const loser = game.over.loser;
        let title = best ? '新記録！' : 'おしまい';
        if (game.mode === 'cpu') title = loser === 1 ? 'あなたの勝ち！' : 'あなたの負け';
        if (game.mode === 'two') title = `${playerName(game, loser ^ 1)}の勝ち！`;
        music.play(game.mode === 'cpu' && loser === 0 ? 'lose' : (game.mode === 'solo' && !best ? 'notify' : 'win'));
        $('result-title').textContent = title;
        $('result-score').textContent = `${game.bodies.length - 1} 匹・${toCm(game.height)}cm`;
        $('result-note').textContent = `${playerName(game, loser)}が台から落とした`;
        this.openDialog($('result'));
    }

    // ---------- ループ ----------

    kick() {
        if (this.raf) return;
        this.last = performance.now();
        const frame = (now) => {
            this.raf = 0;
            const dt = Math.min(0.05, Math.max(0, (now - this.last) / 1000));
            this.last = now;
            if (!this.game || this.paused) return;
            const more = this.advance(dt);
            this.render();
            if (more && !this.raf) this.raf = requestAnimationFrame(frame);
        };
        this.raf = requestAnimationFrame(frame);
    }

    stopLoop() {
        if (this.raf) cancelAnimationFrame(this.raf);
        this.raf = 0;
    }

    // 進める。まだ描き続けるなら true
    advance(dt) {
        const game = this.game;
        if (this.resumeLeft > 0) {
            const before = Math.ceil(this.resumeLeft);
            this.resumeLeft = Math.max(0, this.resumeLeft - dt);
            if (this.resumeLeft > 0) {
                if (Math.ceil(this.resumeLeft) !== before) music.play('select');
                return true;
            }
            this.updateHud();
            if (!game.moving) {
                if (game.over) this.finish();
                else if (this.isCpuTurn()) this.runCpu();
                return false;
            }
        }
        const target = this.targetBottom();
        this.bottom += (target - this.bottom) * Math.min(1, dt * 6);
        if (game.moving) {
            this.acc += dt;
            let steps = 0;
            while (this.acc >= DT && steps < MAX_STEPS_PER_FRAME && game.moving) {
                step(game);
                this.acc -= DT;
                steps++;
            }
            if (steps >= MAX_STEPS_PER_FRAME) this.acc = 0;
            if (!game.moving) this.settled();
            return true;
        }
        if (Math.abs(target - this.bottom) > 0.5) return true;
        this.bottom = target;
        return false;
    }

    // ---------- 描画・表示 ----------

    resize() {
        const rect = $('field').getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const k = Math.min(rect.width / VIEW_W, rect.height / MIN_VIEW_H);
        this.view = { w: rect.width, h: rect.height, k, dpr };
        this.canvas.style.width = `${Math.floor(rect.width)}px`;
        this.canvas.style.height = `${Math.floor(rect.height)}px`;
        this.canvas.width = Math.floor(rect.width * dpr);
        this.canvas.height = Math.floor(rect.height * dpr);
        if (this.game) this.bottom = this.targetBottom();
        this.render();
    }

    // 落とす前の動物まで入る、画面の下の端の高さ
    targetBottom() {
        const { h, k } = this.view;
        const game = this.game;
        if (!game) return FLOOR;
        return Math.max(FLOOR, towerTop(game) + 150 - h / k);
    }

    mapper() {
        const { w, h, k } = this.view;
        return (x, y) => [w / 2 + x * k, h - (y - this.bottom) * k];
    }

    render() {
        const { ctx, game } = this;
        if (!ctx || !game) return;
        const { w, h, dpr } = this.view;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);
        const map = this.mapper();
        drawStage(ctx, map, w, h);
        game.bodies.forEach((body, i) => drawAnimal(ctx, body, game.kinds[i], map));
        if (!game.moving && !game.over) {
            const held = holdBody(game, this.hold.x, this.hold.r);
            const [x, y] = map(held.x, held.y);
            ctx.save();
            ctx.strokeStyle = 'rgba(255, 255, 255, .35)';
            ctx.setLineDash([3, 7]);
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.lineTo(x, map(0, 0)[1]);
            ctx.stroke();
            ctx.restore();
            drawAnimal(ctx, held, nextAnimal(game), map, { outline: this.hinted ? COLORS.gold : COLORS.ink });
            if (!game.log.length) label(ctx, 'なぞって動かし、「落とす」で置く', w / 2, 40, COLORS.muted, 12);
        }
        if (this.resumeLeft > 0) {
            ctx.fillStyle = 'rgba(6, 18, 24, .55)';
            ctx.fillRect(0, h * 0.4, w, h * 0.2);
            label(ctx, String(Math.ceil(this.resumeLeft)), w / 2, h * 0.5, COLORS.gold, 52);
        }
    }

    updateHud() {
        const game = this.game;
        if (!game) return;
        const count = game.bodies.length - (game.over ? 1 : 0);
        $('score').textContent = `${count} 匹・${toCm(game.height)}cm`;
        const turn = game.mode === 'solo' ? 'ひとりで' : `${playerName(game, game.turn)}の番`;
        const after = game.over ? '' : `・つぎ ${ANIMALS[nextAnimal(game, game.moving ? 0 : 1)].name}`;
        $('turn').textContent = `${turn}${after}`;
        const locked = !this.canAct();
        for (const id of ['rotate-left', 'rotate-right', 'drop', 'hint']) $(id).disabled = locked;
        $('drop').classList.toggle('recommended', this.hinted);
        this.render();
    }

    addLog(text) {
        this.logLines.push(text);
        if (this.logLines.length > MAX_LOG) this.logLines.shift();
    }

    // ---------- オンライン（同じ順番の動物で、たくさん積む） ----------
    // this.race は solo-race-kit の SoloRaceSession、this.onlineLeave は online.js が渡す

    beginOnline(game, race) {
        this.race = race;
        if (!this.fieldObserver && globalThis.ResizeObserver) {
            this.fieldObserver = new ResizeObserver(() => { if (this.race) this.resize(); });
            this.fieldObserver.observe($('field'));
        }
        $('pause').hidden = true;
        $('hint').hidden = true;
        this.enter(game);
    }

    endOnline() {
        this.race = null;
        $('pause').hidden = false;
        $('hint').hidden = false;
        this.showTitle();
    }

    // 画面に戻ったとき、落ちている途中なら続きを動かす
    wake() {
        if (this.game?.moving) this.kick();
    }

    toast(text) {
        const el = $('toast');
        el.textContent = text;
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 1600);
    }

    // ---------- 指の操作 ----------

    canAct() {
        const game = this.game;
        return Boolean(game) && !game.over && !game.moving && !this.paused && this.resumeLeft <= 0 && !this.isCpuTurn() && !document.querySelector('dialog[open]')
            && (!this.race || this.race.canPlay());
    }

    moveHold(x) {
        this.hold.x = Math.max(-MAX_X, Math.min(MAX_X, Math.round(x)));
        this.render();
    }

    rotate(delta) {
        if (!this.canAct()) return;
        this.hold.r = (this.hold.r + delta + 24) % 24;
        music.play('select');
        this.render();
    }

    // 候補を1つ試すごとに画面へ制御を返す（まとめて読むと、画面が止まる）
    hint() {
        if (this.race || !this.canAct()) return;
        const game = this.game;
        const count = game.log.length;
        const held = this.hold;
        const { x, r } = held;
        const search = think(game, 'strong');
        const next = () => {
            // 読んでいる間に置いた・動かした・回した・止めたときは、おすすめを出さない
            if (this.game !== game || game.log.length !== count || this.hold !== held || held.x !== x || held.r !== r || !this.canAct()) return;
            const result = search.next();
            if (!result.done) {
                this.hintTimer = setTimeout(next, 0);
                return;
            }
            this.hold = { x: result.value.x, r: result.value.r };
            this.hinted = true;
            music.play('select');
            this.updateHud();
        };
        clearTimeout(this.hintTimer);
        next();
    }

    // ---------- 一時停止・ダイアログ ----------

    holdGame() {
        // オンラインは止められない
        if (this.race) {
            this.drag = null;
            this.race.save();
            return false;
        }
        if (!this.game || this.paused || $('screen-game').hidden || (this.game.over && !this.game.moving)) return false;
        this.paused = true;
        this.drag = null;
        this.stopLoop();
        clearTimeout(this.cpuTimer);
        return true;
    }

    pause(note = '') {
        if (this.holdGame()) this.openMenu(note);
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
        $('log').replaceChildren(...[...this.logLines].reverse().map(line => {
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

    bind() {
        const field = $('field');
        field.addEventListener('pointerdown', (e) => {
            if (!this.canAct() || e.button > 0) return;
            e.preventDefault();
            this.drag = { id: e.pointerId, from: e.clientX, x: this.hold.x };
            try { field.setPointerCapture(e.pointerId); } catch { /* 取れなくても遊べる */ }
        });
        field.addEventListener('pointermove', (e) => {
            if (this.drag?.id !== e.pointerId || !this.canAct()) return;
            this.hinted = false;
            this.moveHold(this.drag.x + (e.clientX - this.drag.from) / this.view.k);
        });
        const release = (e) => { if (this.drag?.id === e.pointerId) this.drag = null; };
        field.addEventListener('pointerup', release);
        field.addEventListener('pointercancel', release);
        field.addEventListener('contextmenu', (e) => e.preventDefault());
        window.addEventListener('resize', () => this.resize());

        const away = () => this.pause('画面を離れたので、一時停止しました');
        document.addEventListener('visibilitychange', () => { if (document.hidden) away(); });
        window.addEventListener('blur', away);
        window.addEventListener('pagehide', away);

        $('rotate-left').addEventListener('click', () => this.rotate(1));
        $('rotate-right').addEventListener('click', () => this.rotate(-1));
        $('drop').addEventListener('click', () => { if (this.canAct()) this.drop(); });
        $('hint').addEventListener('click', () => this.hint());

        document.querySelectorAll('.mode-btn').forEach(b => b.addEventListener('click', () => this.setSettings({ mode: b.dataset.mode })));
        document.querySelectorAll('.level-btn').forEach(b => b.addEventListener('click', () => this.setSettings({ level: b.dataset.level })));
        guardStart($('start'), () => (slot.peek()?.log.length ? slot.peek() : null), () => this.startGame());
        $('resume').addEventListener('click', () => this.resumeSaved());

        $('home').addEventListener('click', () => {
            // 途中のゲームは保存してある。落とした結果が出る前なら、ここで記録する
            if (this.game?.over) this.finish();
            this.closeDialogs();
            this.showTitle();
        });
        $('pause').addEventListener('click', () => this.pause());
        $('resume-game').addEventListener('click', () => $('menu-dialog').close());
        $('new-game').addEventListener('click', () => { this.menuAction = 'restart'; $('menu-dialog').close(); });
        $('menu-dialog').addEventListener('close', () => {
            const action = this.menuAction;
            this.menuAction = null;
            if (action === 'restart') {
                this.settings = { mode: this.game.mode, level: this.game.level };
                this.startGame();
            } else this.resume();
        });
        $('again').addEventListener('click', () => {
            $('result').close();
            this.settings = { mode: this.game.mode, level: this.game.level };
            this.startGame();
        });
        $('result-home').addEventListener('click', () => { $('result').close(); this.showTitle(); });
        $('result').addEventListener('cancel', (e) => { e.preventDefault(); $('result').close(); this.showTitle(); });

        const openHelp = () => this.openDialog($('help'));
        $('open-help-title').addEventListener('click', openHelp);
        $('open-help-game').addEventListener('click', () => { this.holdGame(); openHelp(); });
        $('help').addEventListener('click', (e) => { if (e.target.closest('.close')) $('help').close(); });
        $('help').addEventListener('close', () => { if (!$('screen-game').hidden) this.resume(); });
    }
}
