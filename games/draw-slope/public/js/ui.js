/**
 * 線引き坂の画面：盤を指でなぞって線を描き、「落とす」で玉を転がす
 */

import * as rules from './game.js';
import Shell, { $, fitCanvas, boardContext, artContext, recordStats } from './shell.js';
import { drawBoard } from './render.js';
import { load, save } from './storage.js';
import { normalizeStats, bestText, recordGame } from './stats.js';
import { createSeed } from './random.js';
import { sendResult } from './send-result.js';
import { music } from './music.js';
import { RACE_STAGES, advance } from './race.js';

const SPACING = 6;            // 線の点の間隔（盤の座標）
const RESULT_DELAY_MS = 800;
const REASONS = { out: '玉が盤の外に落ちました', still: '玉が止まりました', time: '時間切れです' };

export default class UI extends Shell {
    constructor() {
        super(rules);
        this.stage = rules.normalizeStage(this.level, load('settings')?.stage);
        this.canvas = $('board');
        this.draft = null;
        this.guide = false;
        this.bind();
        this.bindControls();
    }

    // ---------- 設定 ----------

    bind() {
        super.bind();
        $('next').addEventListener('click', () => { $('result').close(); this.nextStage(); });
    }

    saveSettings() { save('settings', { level: this.level, stage: this.stage }); }

    applySettings() {
        document.querySelectorAll('.level-btn').forEach(b => b.setAttribute('aria-checked', String(b.dataset.level === this.level)));
        $('stages').replaceChildren(...this.stats[this.level].map((entry, i) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'seg stage-btn';
            b.setAttribute('role', 'radio');
            b.setAttribute('aria-checked', String(i === this.stage));
            b.setAttribute('aria-label', `${i + 1}面 星${entry.stars}つ`);
            const num = document.createElement('b');
            num.textContent = String(i + 1);
            const star = document.createElement('small');
            star.textContent = entry.stars ? '★'.repeat(entry.stars) : '・';
            b.append(num, star);
            b.addEventListener('click', () => this.setStage(i));
            return b;
        }));
        $('record').textContent = bestText(this.stats, this.level, this.stage);
    }

    setLevel(level) {
        this.level = rules.normalizeLevel(level);
        this.stage = rules.normalizeStage(this.level, this.stage);
        this.saveSettings();
        this.applySettings();
    }

    setStage(stage) {
        this.stage = rules.normalizeStage(this.level, stage);
        this.saveSettings();
        this.applySettings();
    }

    // 「もう一度」「最初から」は今の面。タイトルからは選んだ面
    newOptions() { return { stage: this.state ? this.state.stage : this.stage }; }

    modeLabel(state) { return `${rules.LEVEL_LABELS[state.level]} ${state.stage + 1}面`; }

    nextStage() {
        const { level, stage } = this.state;
        this.level = level;
        this.stage = rules.normalizeStage(level, stage + 1);
        this.saveSettings();
        this.state = null;
        this.startGame();
    }

    entered() {
        this.draft = null;
        this.guide = false;
        $('hint').setAttribute('aria-pressed', 'false');
        this.resetSkip();
    }

    // ---------- 操作 ----------

    command(command) {
        if (!this.playing() || !rules.applyCommand(this.state, command)) return false;
        this.persist();
        this.render();
        this.updateHud();
        return true;
    }

    bindControls() {
        const canvas = this.canvas;
        const pointOf = (e) => {
            const r = canvas.getBoundingClientRect();
            const clamp = (v, hi) => Math.max(0, Math.min(hi, Math.round(v)));
            return [clamp((e.clientX - r.left) / r.width * rules.W, rules.W), clamp((e.clientY - r.top) / r.height * rules.H, rules.H)];
        };
        const add = (point) => {
            const d = this.draft;
            const last = d.points[d.points.length - 1];
            if (d.points.length >= rules.MAX_POINTS || Math.hypot(point[0] - last[0], point[1] - last[1]) < SPACING) return;
            d.points.push(point);
            d.bad = Boolean(rules.strokeProblem(this.state.level, this.state.stage, d.points));
            this.render();
            this.updateHud();
        };
        canvas.addEventListener('pointerdown', (e) => {
            if (e.button > 0 || this.draft || !this.playing() || this.state.phase === 'run') return;
            e.preventDefault();
            try { canvas.setPointerCapture(e.pointerId); } catch { /* 取れなくても遊べる */ }
            if (this.state.phase === 'fail') this.command({ type: 'stop' });
            this.draft = { id: e.pointerId, points: [pointOf(e)], bad: false };
        });
        canvas.addEventListener('pointermove', (e) => { if (this.draft?.id === e.pointerId) add(pointOf(e)); });
        canvas.addEventListener('pointerup', (e) => {
            if (this.draft?.id !== e.pointerId) return;
            add(pointOf(e));
            const { points } = this.draft;
            this.draft = null;
            const problem = points.length > 1 && rules.strokeProblem(this.state.level, this.state.stage, points);
            if (points.length > 1 && !this.command({ type: 'stroke', points })) {
                music.play('error');
                this.toast(problem || `線は${rules.MAX_STROKES}本までです`);
            } else if (points.length > 1) music.play('place');
            this.render();
            this.updateHud();
        });
        canvas.addEventListener('pointercancel', (e) => {
            if (this.draft?.id !== e.pointerId) return;
            this.draft = null;
            this.render();
        });

        $('skip').addEventListener('click', () => this.skip());
        $('undo').addEventListener('click', () => this.command({ type: 'undo' }));
        $('clear').addEventListener('click', () => this.command({ type: 'clear' }));
        $('drop').addEventListener('click', () => {
            if (this.state?.phase !== 'draw') { this.command({ type: 'stop' }); return; }
            if (this.command({ type: 'drop' })) {
                music.play('select');
                this.startLoop();
            }
        });
        $('hint').addEventListener('click', () => {
            this.guide = !this.guide;
            $('hint').setAttribute('aria-pressed', String(this.guide));
            if (this.guide) this.addLog('手本を見た');
            this.render();
        });
    }

    release() { this.draft = null; }

    // ---------- 進める ----------

    animating() { return this.state?.phase === 'run'; }

    playing() {
        return Boolean(this.state) && !$('screen-game').hidden && !this.paused && this.state.phase !== 'clear' && !document.querySelector('dialog[open]')
            && (!this.race || this.race.canPlay());
    }

    holdGame() {
        // オンラインは止められない
        if (this.race) {
            this.release();
            this.race.save();
            return false;
        }
        if (!this.state || this.paused || $('screen-game').hidden || this.state.phase === 'clear') return false;
        this.paused = true;
        this.release();
        this.stopLoop();
        this.persist();
        return true;
    }

    persist() {
        // 対戦の記録は race が持つ（ひとりの途中の保存には残さない）
        if (this.race) {
            this.race.save();
            return;
        }
        const state = this.state;
        if (state && state.phase !== 'clear' && state.log.length) save('save', state);
    }

    frame(now) {
        const state = this.state;
        if (!state || this.paused) return false;
        const step = 1 / rules.FPS;
        this.acc += Math.min(0.1, Math.max(0, (now - this.last) / 1000));
        this.last = now;
        const segments = rules.segmentsOf(state);
        let steps = 0;
        while (this.acc >= step && steps < 6 && state.phase === 'run') {
            rules.step(state, (e) => this.onEvent(e), segments);
            this.acc -= step;
            steps++;
        }
        if (this.race) {
            if (state.phase === 'clear') this.nextRaceStage(state.strokes);
        } else if (state.phase === 'clear') {
            this.record();
            this.endedAt ||= now;
            if (now - this.endedAt > RESULT_DELAY_MS) {
                this.finish();
                return false;
            }
        }
        this.render();
        this.updateHud();
        // 対戦は、解いた時点で次の面にする（全部終えたあとは動かすものがない）
        return state.phase === 'run' || (state.phase === 'clear' && !this.race);
    }

    onEvent(event) {
        if (event.type === 'hit') music.play('place', { volume: 0.25 });
        else if (event.type === 'clear') music.play('capture');
        else if (event.type === 'fail') {
            music.play('error');
            this.toast(REASONS[event.reason]);
            this.addLog(REASONS[event.reason]);
        }
    }

    record() {
        if (this.outcome) return;
        const { level, stage, strokes } = this.state;
        const length = rules.lengthOf(strokes);
        const stars = rules.starsFor(level, stage, length);
        // ほかのタブの分を消さないように、足す直前に読み直して書く
        this.outcome = { stars, length, ...recordStats(this, () => recordGame(this.stats, level, stage, { stars, length }), { load, save, normalize: normalizeStats }) };
        sendResult(this.state);
        save('save', null);
    }

    finish() {
        const { stars, length, best } = this.outcome;
        const { level, stage } = this.state;
        music.play('win');
        $('result-title').textContent = 'ゴール！';
        $('result-mode').textContent = this.modeLabel(this.state);
        $('result-main').textContent = '★'.repeat(stars) + '☆'.repeat(3 - stars);
        const data = rules.stageData(level, stage);
        $('result-list').replaceChildren(...[['線の長さ', String(length)], ['星3つ', `${data.par3} 以下`], ['星2つ', `${data.par2} 以下`]].flatMap(([name, value]) => {
            const dt = document.createElement('dt');
            const dd = document.createElement('dd');
            dt.textContent = name;
            dd.textContent = value;
            return [dt, dd];
        }));
        $('result-best').textContent = `${best ? '最短を更新！ ' : ''}${bestText(this.stats, level, stage)}`;
        $('next').hidden = stage + 1 >= rules.countOf(level);
        this.resultState = this.state;
        this.openDialog($('result'));
    }

    startGame() {
        save('save', null);
        const level = this.state?.level ?? this.level;
        this.enter(rules.createGame({ level, seed: createSeed(), ...this.newOptions() }));
        this.addLog(`${this.modeLabel(this.state)}で始めた`);
    }

    // ---------- 表示 ----------

    resize() {
        if ($('screen-game').hidden) return;
        fitCanvas(this.canvas, $('field'), rules.W, rules.H);
        this.render();
    }

    render() {
        const ctx = this.state && boardContext(this.canvas, rules.W);
        if (!ctx) return;
        const guide = this.guide ? rules.stageData(this.state.level, this.state.stage).solution : null;
        drawBoard(ctx, this.state, { draft: this.draft, guide });
    }

    updateHud() {
        const state = this.state;
        if (!state) return;
        const draft = this.draft ? [this.draft.points] : [];
        const length = rules.lengthOf([...state.strokes, ...draft]);
        const data = rules.stageData(state.level, state.stage);
        this.setText('score', `線 ${length}`);
        const label = this.race ? `${Math.min(state.race.entries.length + 1, RACE_STAGES)}/${RACE_STAGES}面目` : this.modeLabel(state);
        this.setText('status', `${label} ★3:${data.par3}`);
        this.setText('drop', state.phase === 'draw' ? '落とす' : 'やり直す');
        $('undo').disabled = state.phase === 'run' || !state.history.length;
        $('clear').disabled = state.phase === 'run' || !state.strokes.length;
    }

    // ---------- オンライン（同じ5面を解いて競う） ----------
    // this.race は solo-race-kit の SoloRaceSession、this.onlineLeave は online.js が渡す

    beginOnline(state, race) {
        this.race = race;
        if (!this.fieldObserver && globalThis.ResizeObserver) {
            this.fieldObserver = new ResizeObserver(() => { if (this.race) this.resize(); });
            this.fieldObserver.observe($('field'));
        }
        $('pause').hidden = true;
        $('hint').hidden = true;
        $('skip').hidden = false;
        this.enter(state);
    }

    endOnline() {
        this.race = null;
        $('pause').hidden = false;
        $('hint').hidden = false;
        $('skip').hidden = true;
        this.showTitle();
    }

    // 対戦中の「ホーム」は、確認してから部屋を出る
    showTitle() {
        if (this.race && this.onlineLeave) this.onlineLeave();
        else super.showTitle();
    }

    // 画面に戻ったとき、落としている途中なら続きを動かす
    wake() {
        if (this.state?.phase === 'run') this.startLoop();
    }

    // 解いた線（飛ばすときは 0）を記録して、次の面へ
    nextRaceStage(entry) {
        const state = this.state;
        if (!advance(state, entry)) return;
        // 「飛ばす」の1回目は、次の面に持ち越さない
        this.resetSkip();
        this.draft = null;
        const left = RACE_STAGES - state.race.entries.length;
        this.toast(left ? `${entry ? 'ゴール！' : '飛ばしました。'}あと${left}面` : '5面を終えました。ほかの人を待っています');
        this.race.changed();
        this.render();
        this.updateHud();
    }

    // まちがって押さないように、2回押して飛ばす
    skip() {
        if (!this.race || !this.playing() || this.state.phase === 'run') return;
        if (!this.skipTimer) {
            $('skip').textContent = 'もう一度';
            this.skipTimer = setTimeout(() => this.resetSkip(), 2000);
            return;
        }
        this.resetSkip();
        this.nextRaceStage(0);
    }

    resetSkip() {
        clearTimeout(this.skipTimer);
        this.skipTimer = 0;
        $('skip').textContent = '飛ばす';
    }

    drawTitleArt() {
        const ctx = artContext($('title-art'), rules.W, 200);
        if (!ctx) return;
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, rules.W, 200);
        ctx.clip();
        ctx.fillStyle = '#23463b';
        ctx.fillRect(0, 0, rules.W, 200);
        ctx.strokeStyle = '#f6f8fb';
        ctx.lineWidth = 7;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(40, 60);
        ctx.quadraticCurveTo(120, 190, 320, 130);
        ctx.stroke();
        ctx.fillStyle = '#ffcf6a';
        ctx.beginPath();
        ctx.arc(78, 80, 18, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ff6b7a';
        ctx.beginPath();
        ctx.moveTo(322, 60);
        ctx.lineTo(352, 72);
        ctx.lineTo(322, 84);
        ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.fillRect(318, 60, 4, 64);
        ctx.restore();
    }
}
