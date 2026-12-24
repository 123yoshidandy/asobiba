/**
 * 紙飛行機の画面：弾いて飛ばし、下の上げ下げで操る
 */

import * as rules from './game.js';
import Shell, { $, fitCanvas, boardContext, artContext } from './shell.js';
import { draw, W, H } from './render.js';
import { music } from './music.js';

const FULL = 220;      // 強さいっぱいになる、弾く長さ（px）
const SHORT = 30;

// 指の動き（px）を飛ばし方にする。左向きや短すぎる動きは null
export function flickThrow(dx, dy) {
    const length = Math.hypot(dx, dy);
    if (dx <= 0 || length < SHORT) return null;
    return {
        power: Math.min(1, length / FULL),
        angle: Math.max(-10, Math.min(60, Math.round(Math.atan2(-dy, dx) * 180 / Math.PI)))
    };
}

export default class UI extends Shell {
    constructor() {
        super(rules);
        this.counts = true;
        this.countMovingOnly = true;
        this.canvas = $('board');
        this.fold = rules.normalizeFold(this.settings.fold);
        this.drag = null;
        this.held = new Map();
        this.bind();
        this.bindField();
        this.bindControls();
        document.querySelectorAll('.fold-btn').forEach(b => b.addEventListener('click', () => {
            this.fold = rules.normalizeFold(b.dataset.fold);
            this.saveSettings({ fold: this.fold });
        }));
    }

    applySettings() {
        super.applySettings();
        document.querySelectorAll('.fold-btn').forEach(b => b.setAttribute('aria-checked', String(b.dataset.fold === rules.normalizeFold(this.settings.fold))));
    }

    newOptions() { return { fold: this.state?.fold ?? this.fold }; }
    modeLabel(state) { return `${rules.LEVEL_LABELS[state.level]}・${rules.FOLDS[state.fold].name}`; }
    animating() { return this.state?.phase === 'play' && this.state.sub === 'fly'; }

    release() {
        this.drag = null;
        this.held.clear();
        this.showHeld();
        if (this.state?.input) rules.applyCommand(this.state, { type: 'input', bits: 0 });
    }

    showHeld() {
        const bits = [...this.held.values()].reduce((a, b) => a | b, 0);
        document.querySelectorAll('[data-input]').forEach(b => b.classList.toggle('held', Boolean(bits & Number(b.dataset.input))));
        return bits;
    }

    send() {
        const bits = this.showHeld();
        if (this.playing()) rules.applyCommand(this.state, { type: 'input', bits });
    }

    bindControls() {
        for (const button of document.querySelectorAll('[data-input]')) {
            button.addEventListener('pointerdown', (e) => {
                if (e.button > 0 || !this.playing()) return;
                e.preventDefault();
                try { button.setPointerCapture(e.pointerId); } catch { /* 取れなくても遊べる */ }
                this.held.set(e.pointerId, Number(button.dataset.input));
                this.send();
            });
            const up = (e) => { if (this.held.delete(e.pointerId)) this.send(); };
            button.addEventListener('pointerup', up);
            button.addEventListener('pointercancel', up);
            button.addEventListener('lostpointercapture', up);
        }
    }

    bindField() {
        const field = $('field');
        field.addEventListener('pointerdown', (e) => {
            if (e.button > 0 || this.drag || !this.playing() || this.state.sub !== 'aim') return;
            e.preventDefault();
            try { field.setPointerCapture(e.pointerId); } catch { /* 取れなくても遊べる */ }
            this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, shot: null };
        });
        field.addEventListener('pointermove', (e) => {
            const d = this.drag;
            if (d?.id !== e.pointerId || !this.playing()) return;
            d.shot = flickThrow(e.clientX - d.x, e.clientY - d.y);
            this.render();
        });
        field.addEventListener('pointerup', (e) => {
            const d = this.drag;
            if (d?.id !== e.pointerId) return;
            this.drag = null;
            const shot = this.playing() && flickThrow(e.clientX - d.x, e.clientY - d.y);
            if (shot) {
                rules.applyCommand(this.state, { type: 'throw', power: Math.round(shot.power * 1000), angle: shot.angle }, (ev) => this.onEvent(ev));
                this.startLoop();
            }
            this.render();
        });
        field.addEventListener('pointercancel', (e) => { if (this.drag?.id === e.pointerId) { this.drag = null; this.render(); } });
    }

    tick() {
        rules.step(this.state, (e) => this.onEvent(e));
        if (this.state.frame % (rules.FPS * 2) === 0) this.persist();
    }

    say(line) {
        this.addLog(line);
        $('say').textContent = line;
    }

    onEvent(event) {
        switch (event.type) {
            case 'throw': music.play('select'); break;
            case 'ring':
                music.play('gain');
                this.say(`輪をくぐった（${this.state.rings}こ目）`);
                break;
            case 'goal':
                music.play('place');
                this.toast('目標の距離を越えた！');
                this.say('目標の距離を越えた');
                break;
            case 'over': this.say(`${Math.floor(this.state.x)} m で着地。${rules.scoreOf(this.state)} 点`); break;
            default:
        }
    }

    resize() {
        if ($('screen-game').hidden) return;
        fitCanvas(this.canvas, $('field'), W, H);
        this.render();
    }

    render() {
        const ctx = this.state && boardContext(this.canvas, W);
        if (ctx) draw(ctx, this.state, this.drag?.shot ?? null, this.reduceMotion.matches);
    }

    updateHud() {
        const state = this.state;
        if (!state) return;
        this.setText('score', `${rules.scoreOf(state)} 点`);
        this.setText('status', `目標 ${rules.RULES[state.level].goal}m・${rules.FOLDS[state.fold].name}`);
    }

    result(state) {
        const { won, score } = rules.outcomeOf(state);
        return {
            title: won ? '目標達成！' : '着地',
            main: `${score} 点`,
            rows: [['距離', `${Math.floor(state.x)} m`], ['くぐった輪', `${state.rings} こ`], ['目標', `${rules.RULES[state.level].goal} m`]]
        };
    }

    drawTitleArt() {
        const ctx = artContext($('title-art'), W, 240);
        if (!ctx) return;
        const state = rules.createGame({ seed: 3 });
        Object.assign(state, { sub: 'fly', x: 18, h: 12, g: 0.15 });
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, W, 240);
        ctx.clip();
        ctx.translate(0, -150);
        draw(ctx, state, null, true);
        ctx.restore();
    }
}
