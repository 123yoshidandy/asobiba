/**
 * 画面：指を左右にすべらせた分だけ、人形の行き先が動く
 */

import * as rules from './game.js';
import Shell, { $, fitCanvas, boardContext, artContext } from './shell.js';
import { draw, H } from './render.js';
import { music } from './music.js';
import { renderHelpPictures } from './help-pictures.js';

const GAIN = 1.4;   // 指の動きより少し大きく動かす

export default class UI extends Shell {
    constructor() {
        super(rules);
        renderHelpPictures(document.getElementById('help'));
        this.canvas = $('board');
        this.counts = true;
        this.pointer = null;
        this.bind();
        this.bindField();
    }

    // 盤の外（余白）をすべらせても動く
    bindField() {
        const field = $('screen-game');
        field.addEventListener('pointerdown', (e) => {
            if (e.button > 0 || this.pointer !== null || e.target.closest('button, a') || !this.playing()) return;
            e.preventDefault();
            try { field.setPointerCapture(e.pointerId); } catch { /* 取れなくても遊べる */ }
            this.pointer = e.pointerId;
            this.lastX = e.clientX;
            this.move(0);
        });
        field.addEventListener('pointermove', (e) => {
            if (e.pointerId !== this.pointer) return;
            const width = this.canvas.getBoundingClientRect().width;
            if (!width || !this.playing()) return;
            // 0.5 刻みにまとめて、記録を小さくする
            const dx = Math.round((e.clientX - this.lastX) / width * rules.W * GAIN * 2) / 2;
            if (!dx) return;
            this.lastX = e.clientX;
            this.move(dx);
        });
        const up = (e) => { if (e.pointerId === this.pointer) this.pointer = null; };
        field.addEventListener('pointerup', up);
        field.addEventListener('pointercancel', up);
    }

    move(dx) {
        const first = !this.state.started;
        if (!rules.applyCommand(this.state, { type: 'move', dx })) return;
        if (first) {
            this.message('');
            this.startLoop();
        }
    }

    release() { this.pointer = null; }
    animating() { return this.state?.phase === 'play' && this.state.started; }
    tick() { rules.step(this.state, (e) => this.onEvent(e)); }
    entered() { this.message(this.state.started ? '' : '指を置くと始まります。左右にすべらせて足場へ'); }

    message(text) {
        $('message').textContent = text;
    }

    onEvent(event) {
        if (event.type === 'bounce') music.play('select');
        if (event.type === 'spring') music.play('gain');
        if (event.type === 'break') music.play('capture');
        if (event.type === 'goal') {
            music.play('notify');
            this.toast(`目標の ${rules.RULES[this.state.level].target}m に到達！`);
            this.addLog('目標の高さに到達した');
        }
    }

    resize() {
        if ($('screen-game').hidden) return;
        fitCanvas(this.canvas, $('field'), rules.W, H);
        this.render();
    }

    render() {
        const ctx = this.state && boardContext(this.canvas, rules.W);
        if (ctx) draw(ctx, this.state);
    }

    updateHud() {
        const state = this.state;
        if (!state) return;
        this.setText('score', `${state.score} m`);
        this.setText('status', `目標 ${rules.RULES[state.level].target}m`);
    }

    recordText() {
        const s = this.stats[this.state?.level ?? this.level];
        return s.played ? `最高 ${s.best} m・達成 ${s.wins} 回（全 ${s.played} 回）` : 'まだ記録がありません';
    }

    result(state) {
        const { target } = rules.RULES[state.level];
        return { title: state.score >= target ? '目標達成！' : '落ちてしまった', main: `${state.score} m`, rows: [['目標', `${target} m`]] };
    }

    drawTitleArt() {
        const ctx = artContext($('title-art'), rules.W, 60, 200);
        if (!ctx) return;
        const state = rules.createGame({ seed: 5 });
        Object.assign(state, { x: 58, y: 24, vy: 2, camera: -8 });
        state.platforms = [
            { id: 0, x: 30, y: 0, w: 26, kind: 'solid', spring: true }, { id: 1, x: 66, y: 16, w: 22, kind: 'solid' },
            { id: 2, x: 24, y: 30, w: 20, kind: 'break' }, { id: 3, x: 80, y: 40, w: 20, kind: 'moving', phase: 70, speed: 0.3 }
        ];
        ctx.save();
        ctx.translate(0, 60 - H);
        ctx.beginPath();
        ctx.rect(0, H - 60, rules.W, 60);
        ctx.clip();
        draw(ctx, state);
        ctx.restore();
    }
}
