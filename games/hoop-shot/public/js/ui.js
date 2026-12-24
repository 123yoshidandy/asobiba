/**
 * シュート練習の画面：指を上へ弾いて投げる
 */

import * as rules from './game.js';
import Shell, { $, fitCanvas, boardContext, artContext } from './shell.js';
import { draw, drawResult, W, H } from './render.js';
import { music } from './music.js';

const FULL = 260;      // 強さいっぱいになる、弾く長さ（px）
const SHORT = 24;

// 指の動き（px）を投げ方にする。下向きや短すぎる動きは null
export function flickShot(dx, dy) {
    if (-dy < SHORT) return null;
    const power = Math.min(1, Math.hypot(dx, dy) / FULL);
    const aim = Math.max(-1, Math.min(1, Math.atan2(dx, -dy) * 0.35));
    return { power, aim };
}

export default class UI extends Shell {
    constructor() {
        super(rules);
        this.canvas = $('board');
        this.mode = rules.normalizeMode(this.settings.mode);
        this.drag = null;
        this.message = '';
        this.bind();
        this.bindField();
        document.querySelectorAll('.mode-btn').forEach(b => b.addEventListener('click', () => {
            this.mode = rules.normalizeMode(b.dataset.mode);
            this.saveSettings({ mode: this.mode });
        }));
    }

    applySettings() {
        super.applySettings();
        document.querySelectorAll('.mode-btn').forEach(b => b.setAttribute('aria-checked', String(b.dataset.mode === rules.normalizeMode(this.settings.mode))));
    }

    newOptions() { return { mode: this.state?.mode ?? this.mode }; }
    modeLabel(state) { return `${rules.LEVEL_LABELS[state.level]}・${state.mode === 'versus' ? 'CPUと交互' : 'ひとりで'}`; }
    animating() { return this.state?.phase === 'play' && this.state.sub !== 'aim'; }
    release() { this.drag = null; }
    entered() { this.message = ''; }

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
            d.shot = flickShot(e.clientX - d.x, e.clientY - d.y);
            this.render();
        });
        field.addEventListener('pointerup', (e) => {
            const d = this.drag;
            if (d?.id !== e.pointerId) return;
            this.drag = null;
            const shot = this.playing() && flickShot(e.clientX - d.x, e.clientY - d.y);
            if (shot) {
                rules.applyCommand(this.state, { type: 'shot', power: Math.round(shot.power * 1000), aim: Math.round(shot.aim * 1000) }, (ev) => this.onEvent(ev));
                this.startLoop();
            }
            this.render();
        });
        field.addEventListener('pointercancel', (e) => { if (this.drag?.id === e.pointerId) { this.drag = null; this.render(); } });
    }

    tick() {
        rules.step(this.state, (e) => this.onEvent(e));
    }

    onEvent(event) {
        switch (event.type) {
            case 'shot': this.message = ''; music.play('select'); break;
            case 'rim':
            case 'board': music.play('place', { volume: 0.6 }); break;
            case 'result': {
                const who = event.seat === 0 ? 'あなた' : 'CPU';
                this.message = event.points ? `${event.clean ? 'スウィッシュ！' : '入った！'} +${event.points}` : 'はずれ';
                const line = `${this.state.shot + 1}本目 ${who}：${this.message}`;
                this.addLog(line);
                $('say').textContent = `${line}。合計 ${this.state.score[event.seat]} 点`;
                if (event.points) music.play('gain');
                break;
            }
            case 'turn': this.message = ''; this.persist(); break;
            default:
        }
    }

    resize() {
        if ($('screen-game').hidden) return;
        fitCanvas(this.canvas, $('field'), W, H);
        this.render();
    }

    render() {
        const state = this.state;
        const ctx = state && boardContext(this.canvas, W);
        if (!ctx) return;
        draw(ctx, state, this.drag?.shot ?? null);
        if (this.message && state.sub === 'after') drawResult(ctx, this.message);
    }

    updateHud() {
        const state = this.state;
        if (!state) return;
        const versus = state.mode === 'versus';
        this.setText('score', versus ? `あなた ${state.score[0]}-${state.score[1]} CPU` : `${state.score[0]} 点`);
        this.setText('status', versus ? `${state.shot + 1}/${rules.SPOTS.length}本目` : `${state.shot + 1}/${rules.SPOTS.length}本目・目標 ${rules.RULES[state.level].target} 点`);
    }

    result(state) {
        const [me, cpu] = state.score;
        const made = `${state.shots[0].filter(Boolean).length} / ${rules.SPOTS.length} 本`;
        if (state.mode === 'versus') {
            return { title: me > cpu ? 'あなたの勝ち！' : me < cpu ? 'CPU の勝ち' : '引き分け', main: `${me} - ${cpu}`, rows: [['入った数', made]] };
        }
        const target = rules.RULES[state.level].target;
        return { title: me >= target ? '目標達成！' : '終了', main: `${me} 点`, rows: [['入った数', made], ['目標', `${target} 点`]] };
    }

    drawTitleArt() {
        const ctx = artContext($('title-art'), W, 260);
        if (!ctx) return;
        const state = rules.createGame({ seed: 1 });
        state.shot = 2;
        state.ball = { x: 0.6, y: 3.6, z: 1, made: false };
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, W, 260);
        ctx.clip();
        ctx.translate(0, -70);
        draw(ctx, state);
        ctx.restore();
    }
}
