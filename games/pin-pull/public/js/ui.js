/**
 * 画面：ピンをタップして抜く。玉が管を通る間は、次を抜けない
 */

import * as rules from './game.js';
import Shell, { $, boardContext, artContext } from './shell.js';
import { draw, pinPoints, heightOf, W } from './render.js';
import { music } from './music.js';
import { renderHelpPictures } from './help-pictures.js';

const SPEED = 1 / 16;        // 1区間を16刻みで通る
const REACH = 11;            // ピンを押せる半径（盤の単位）
const GUARD_MS = 450;        // 結果の窓のボタンの押し直しが、下の盤に抜けても受けない
const FAILS = { mix: '色が混ざりました', wrong: '違う色の器に落ちました', hole: '穴に落ちました' };

export default class UI extends Shell {
    constructor() {
        super(rules);
        renderHelpPictures(document.getElementById('help'));
        this.canvas = $('board');
        this.anim = null;
        this.hint = null;
        this.guardUntil = 0;
        this.bind();
        $('stage-prev').addEventListener('click', () => this.moveStage(-1));
        $('stage-next').addEventListener('click', () => this.moveStage(1));
        $('hint').addEventListener('click', () => this.showHint());
        $('retry').addEventListener('click', () => { if (this.state?.phase === 'play' && !this.anim) this.startGame(); });
        this.canvas.addEventListener('pointerdown', (e) => {
            if (e.button > 0 || !this.playing() || this.anim) return;
            e.preventDefault();
            if (performance.now() < this.guardUntil) return;
            const rect = this.canvas.getBoundingClientRect();
            if (!rect.width) return;
            const k = W / rect.width;
            this.tap((e.clientX - rect.left) * k, (e.clientY - rect.top) * k);
        });
    }

    stageOf(level) { return rules.normalizeStage(level, this.settings.stages?.[level]); }

    moveStage(by) {
        const total = rules.stageCount(this.level);
        const next = (this.stageOf(this.level) + by + total) % total;
        this.saveSettings({ stages: { ...this.settings.stages, [this.level]: next } });
        this.applySettings();
        this.drawTitleArt();
    }

    setLevel(level) {
        super.setLevel(level);
        this.drawTitleArt();
    }

    applyOptions() {
        const stage = this.stageOf(this.level);
        const done = this.stats[this.level].cleared.includes(stage);
        $('stage-label').textContent = `${stage + 1} / ${rules.stageCount(this.level)}${done ? ' ✓' : ''}`;
    }

    newOptions() {
        return { stage: this.state ? this.state.stage : this.stageOf(this.level) };
    }

    modeLabel(state) { return `${rules.LEVEL_LABELS[state.level]} ${state.stage + 1}面`; }
    recordResult(state) {
        const result = super.recordResult(state);
        // クリアしたら、タイトルの面も次へ
        if (!state.failed) this.saveSettings({ stages: { ...this.settings.stages, [state.level]: (state.stage + 1) % rules.stageCount(state.level) } });
        return result;
    }
    recordText() {
        const level = this.state?.level ?? this.level;
        const s = this.stats[level];
        return s.cleared.length ? `クリア ${s.cleared.length} / ${rules.stageCount(level)} 面` : 'まだクリアした面はありません';
    }
    bestLine() { return this.recordText(); }

    // クリアしたら次の面、失敗したら同じ面
    again() {
        $('result').close();
        if (!this.state.failed) this.state.stage = (this.state.stage + 1) % rules.stageCount(this.state.level);
        this.startGame();
        this.guardUntil = performance.now() + GUARD_MS;
    }

    entered() {
        this.anim = null;
        this.hint = null;
        this.message('丸いピンをタップして抜く。同じ色の器へ');
    }

    release() { this.hint = null; }

    message(text) { $('message').textContent = text; }

    tap(x, y) {
        const board = rules.boardOf(this.state);
        let best = null;
        let distance = REACH;
        pinPoints(board).forEach((p, i) => {
            const d = Math.sqrt((p.x - x) ** 2 + (p.y - y) ** 2);
            if (!this.state.pulled[i] && d < distance) {
                best = i;
                distance = d;
            }
        });
        if (best === null) return;
        if (!rules.applyCommand(this.state, { type: 'pull', pin: best }, (e) => this.onEvent(e))) return;
        this.hint = null;
        this.render();
        this.updateHud();
        this.startLoop();
    }

    showHint() {
        if (!this.playing() || this.anim) return;
        this.hint = rules.suggest(this.state);
        if (this.hint === null) {
            this.message('このままでは解けません。やり直してください');
            music.play('error');
        } else {
            this.message('光っているピンを抜いてみましょう');
            music.play('notify');
        }
        this.render();
    }

    onEvent(event) {
        if (event.type === 'pull') {
            music.play('place');
            this.anim = event.move ? { ...event.move, t: 0 } : null;
            this.message(event.move ? '' : 'ピンを抜きました');
            this.addLog(`${this.state.log.length}本目を抜いた`);
        }
        if (event.type === 'over' && this.state.failed) this.message(FAILS[this.state.failed]);
    }

    animating() { return Boolean(this.anim); }

    // 玉が落ちている間に戻る・閉じると、結果がまだ記録されていないので、ここで記録する
    persist() {
        if (this.state && this.state.phase !== 'play') this.record();
        else super.persist();
    }

    tick() {
        if (!this.anim) return;
        this.anim.t += SPEED;
        if (this.anim.t >= this.anim.path.length - 1) {
            this.anim = null;
            music.play(this.state.failed ? 'error' : 'capture');
            this.render();
        }
    }

    resize() {
        if ($('screen-game').hidden || !this.state) return;
        const rect = $('field').getBoundingClientRect();
        const height = heightOf(rules.boardOf(this.state));
        if (!rect.width || !rect.height) return;
        const scale = Math.min((rect.width - 2) / W, (rect.height - 2) / height);
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        this.canvas.style.width = `${Math.floor(W * scale)}px`;
        this.canvas.style.height = `${Math.floor(height * scale)}px`;
        this.canvas.width = Math.floor(W * scale * dpr);
        this.canvas.height = Math.floor(height * scale * dpr);
        this.render();
    }

    render() {
        const ctx = this.state && boardContext(this.canvas, W);
        if (ctx) draw(ctx, this.state, this.anim, this.hint);
    }

    updateHud() {
        const state = this.state;
        if (!state) return;
        this.setText('score', `${state.stage + 1}面`);
        this.setText('status', rules.LEVEL_LABELS[state.level]);
        $('hint').disabled = state.phase !== 'play';
    }

    result(state) {
        return {
            title: state.failed ? '失敗…' : 'クリア！', main: `${state.stage + 1} 面`,
            rows: [['抜いたピン', `${state.log.length} 本`], ...(state.failed ? [['理由', FAILS[state.failed]]] : [])]
        };
    }

    finish() {
        super.finish();
        $('again').textContent = this.state.failed ? 'もう一度' : '次の面';
    }

    drawTitleArt() {
        const state = rules.createGame({ level: this.level, stage: this.stageOf(this.level) });
        const height = heightOf(rules.boardOf(state));
        const ctx = artContext($('title-art'), W, height, Math.round(130 * W / height));
        if (ctx) draw(ctx, state);
    }
}
