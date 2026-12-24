/**
 * 隊列撃ちの画面：画面をなぞって砲台を動かし、撃つボタンを押す（別々の指で同時に押せる）
 */

import * as rules from './game.js';
import Shell, { $, fitCanvas, boardContext, artContext } from './shell.js';
import { drawField } from './render.js';
import { music } from './music.js';

export default class UI extends Shell {
    constructor() {
        super(rules);
        this.counts = true;
        this.canvas = $('board');
        this.effects = [];
        this.drag = null;
        this.firing = null;
        this.bind();
        this.bindControls();
    }

    bindControls() {
        const field = $('field');
        const fire = $('fire');
        field.addEventListener('pointerdown', (e) => {
            if (e.button > 0 || this.drag || !this.playing()) return;
            e.preventDefault();
            try { field.setPointerCapture(e.pointerId); } catch { /* 取れなくても遊べる */ }
            this.drag = { id: e.pointerId, px: e.clientX, x: this.state.input.x };
        });
        field.addEventListener('pointermove', (e) => {
            const d = this.drag;
            if (d?.id !== e.pointerId || !this.scale) return;
            d.x = Math.max(0, Math.min(rules.W, d.x + (e.clientX - d.px) / this.scale * 1.2));
            d.px = e.clientX;
            this.send();
        });
        const lift = (e) => { if (this.drag?.id === e.pointerId) this.drag = null; };
        field.addEventListener('pointerup', lift);
        field.addEventListener('pointercancel', lift);

        fire.addEventListener('pointerdown', (e) => {
            if (e.button > 0 || !this.playing()) return;
            e.preventDefault();
            try { fire.setPointerCapture(e.pointerId); } catch { /* 取れなくても遊べる */ }
            this.firing = e.pointerId;
            this.send();
        });
        const stop = (e) => {
            if (this.firing !== e.pointerId) return;
            this.firing = null;
            this.send();
        };
        fire.addEventListener('pointerup', stop);
        fire.addEventListener('pointercancel', stop);
        // 読み上げや補助の操作で「押す」だけが届くときは、撃ちつづけるを切り替える
        fire.addEventListener('click', (e) => {
            if (e.detail !== 0 || !this.playing()) return;
            this.firing = this.firing === null ? -1 : null;
            this.send();
        });
    }

    send() {
        if (!this.state) return;
        const x = this.drag ? Math.round(this.drag.x) : this.state.input.x;
        rules.applyCommand(this.state, { type: 'input', x, fire: this.firing !== null });
        $('fire').classList.toggle('on', this.firing !== null);
    }

    release() {
        this.drag = null;
        this.firing = null;
        this.send();
    }

    entered() {
        this.effects = [];
    }

    tick() {
        rules.step(this.state, (e) => this.onEvent(e));
        for (const e of this.effects) e.age++;
        this.effects = this.effects.filter(e => e.age < 18);
        if (this.state.frame % (rules.FPS * 2) === 0) this.persist();
    }

    onEvent(event) {
        switch (event.type) {
            case 'shot': music.play('select', { volume: 0.35 }); break;
            case 'march': music.play('place', { volume: 0.2 }); break;
            case 'hit':
                if (!this.reduceMotion.matches) this.effects.push({ x: event.x, y: event.y, age: 0 });
                music.play('capture', { volume: 0.6 });
                break;
            case 'hurt':
                music.play('error');
                this.toast(`当たった！ 残り ${this.state.lives}`);
                this.addLog('砲台に当たった');
                break;
            case 'wave':
                this.toast(`第 ${event.wave} 隊`);
                this.addLog(`第 ${event.wave} 隊が来た`);
                break;
            default:
        }
    }

    resize() {
        if ($('screen-game').hidden) return;
        this.scale = fitCanvas(this.canvas, $('field'), rules.W, rules.H);
        this.render();
    }

    render() {
        const ctx = this.state && boardContext(this.canvas, rules.W);
        if (ctx) drawField(ctx, this.state, { effects: this.effects, blink: !this.reduceMotion.matches, hint: this.state.frame < rules.FPS * 6 });
    }

    updateHud() {
        const state = this.state;
        if (!state) return;
        this.setText('score', `${state.score} 点`);
        this.setText('status', `第 ${state.wave} 隊／${rules.RULES[state.level].waves}・残り ${state.lives}`);
    }

    result(state) {
        return {
            title: state.cleared ? '全部の隊列を撃退！' : state.invaded ? '隊列に攻め込まれました' : '砲台がこわれました',
            main: `${state.score} 点`,
            rows: [['届いた隊', `${state.wave} / ${rules.RULES[state.level].waves}`], ['残りの命', state.cleared ? `${state.lives}（+${state.lives * rules.LIFE_BONUS}点）` : `${state.lives}`]]
        };
    }

    drawTitleArt() {
        const ctx = artContext($('title-art'), rules.W, 220);
        if (!ctx) return;
        const state = rules.createGame({ seed: 5 });
        state.enemies = state.enemies.filter(e => e.r < 3);
        state.shields = state.shields.map(([x, y]) => [x, y - 220]);
        state.bullets = [{ x: 180, y: 160 }];
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, rules.W, 220);
        ctx.clip();
        drawField(ctx, state);
        ctx.fillStyle = '#ffe0a0';
        ctx.fillRect(165, 196, 30, 12);
        ctx.fillRect(176, 186, 8, 12);
        ctx.restore();
    }
}
