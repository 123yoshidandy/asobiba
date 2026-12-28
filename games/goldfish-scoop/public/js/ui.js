/**
 * 画面：指で押すと紙が水に入り、なぞって動かし、離すとすくい上げる
 */

import * as rules from './game.js';
import Shell, { $, fitCanvas, boardContext, artContext } from './shell.js';
import { draw, W, H } from './render.js';
import { music } from './music.js';
import { initVibrate, vibrate, HIT, MISS } from './vibrate.js';

initVibrate('goldfish-scoop.vibrate');

const LIFT_PX = 44;   // 指で隠れないように、紙を指より上に出す

export default class UI extends Shell {
    constructor() {
        super(rules);
        this.canvas = $('board');
        this.counts = true;
        this.pointer = null;
        this.bind();
        this.bindField();
    }

    bindField() {
        const field = $('field');
        field.addEventListener('pointerdown', (e) => {
            if (e.button > 0 || this.pointer !== null || !this.playing()) return;
            e.preventDefault();
            try { field.setPointerCapture(e.pointerId); } catch { /* 取れなくても遊べる */ }
            this.pointer = e.pointerId;
            this.touch(e, true);
        });
        field.addEventListener('pointermove', (e) => { if (e.pointerId === this.pointer) this.touch(e, true); });
        field.addEventListener('pointerup', (e) => {
            if (e.pointerId !== this.pointer) return;
            this.touch(e, false);
            this.pointer = null;
        });
        field.addEventListener('pointercancel', (e) => {
            if (e.pointerId !== this.pointer) return;
            this.release();
            this.render();
        });
    }

    touch(e, down) {
        if (!this.playing()) return;
        const rect = this.canvas.getBoundingClientRect();
        if (!rect.width) return;
        const k = W / rect.width;
        const lift = e.pointerType === 'mouse' ? 0 : LIFT_PX;
        rules.applyCommand(this.state, { type: 'touch', x: (e.clientX - rect.left) * k, y: (e.clientY - rect.top - lift) * k, down }, (ev) => this.onEvent(ev));
        this.render();
        this.updateHud();
    }

    // 一時停止・画面を離れたときは、すくわずに紙を上げる
    release() {
        this.pointer = null;
        if (this.state) rules.applyCommand(this.state, { type: 'cancel' });
    }

    animating() { return this.state?.phase === 'play'; }
    tick() { rules.step(this.state, (e) => this.onEvent(e)); }
    entered() { this.message(''); }

    message(text) {
        $('message').textContent = text;
        if (text) this.addLog(text);
    }

    onEvent(event) {
        if (event.type === 'dip') music.play('select');
        if (event.type === 'tear') {
            this.pointer = null;
            music.play('error');
            vibrate(MISS);
            this.message(event.left ? `紙が破れました。残り ${event.left} 枚` : '紙が破れました');
        }
        if (event.type === 'lift' && event.kinds.length) {
            music.play('gain');
            vibrate(HIT);
            const points = event.kinds.reduce((sum, kind) => sum + rules.KINDS[kind].points, 0);
            this.message(event.kinds.length === 1 ? `${rules.KINDS[event.kinds[0]].name}をすくった！ +${points}点` : `${event.kinds.length}匹すくった！ +${points}点`);
        }
    }

    resize() {
        if ($('screen-game').hidden) return;
        fitCanvas(this.canvas, $('field'), W, H);
        this.render();
    }

    render() {
        const ctx = this.state && boardContext(this.canvas, W);
        if (ctx) draw(ctx, this.state);
    }

    updateHud() {
        const state = this.state;
        if (!state) return;
        this.setText('score', `${state.caught}匹・${state.score}点`);
        this.setText('status', `紙${state.pois}枚・目標${rules.RULES[state.level].target}点`);
    }

    result(state) {
        const { target } = rules.RULES[state.level];
        return { title: state.score >= target ? '目標達成！' : '紙がなくなりました', main: `${state.caught} 匹`, rows: [['点', `${state.score} 点`], ['目標', `${target} 点`]] };
    }

    drawTitleArt() {
        const ctx = artContext($('title-art'), W, 66, 220);
        if (!ctx) return;
        const state = rules.createGame({ seed: 3 });
        state.fish = state.fish.map((f) => ({ ...f, y: 8 + f.y * 0.38 }));
        state.poi = { x: 66, y: 34 };
        state.input.down = true;
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, W, 66);
        ctx.clip();
        draw(ctx, state);
        ctx.restore();
    }
}
