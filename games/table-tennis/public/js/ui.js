/**
 * 卓球の画面：指を置いて横へ動かして構え、はじいて打つ
 */

import * as rules from './game.js';
import Shell, { $, fitCanvas, boardContext, artContext } from './shell.js';
import { drawTable, W, H } from './render.js';
import { music } from './music.js';

const RECENT = 110;     // はじきの向きと速さを、放すまでのこの間（ミリ秒）で測る
const REASONS = { net: 'ネット', out: 'アウト', miss: '空振り' };

export default class UI extends Shell {
    constructor() {
        super(rules);
        this.counts = true;
        this.canvas = $('board');
        this.drag = null;
        this.bind();
        this.bindField();
    }

    // 画面の横の位置を、ラケットの位置（-100〜100）にする
    xOf(clientX) {
        const rect = this.canvas.getBoundingClientRect();
        return Math.round(Math.max(-1, Math.min(1, (clientX - rect.left - rect.width / 2) / (rect.width * 0.4))) * 100);
    }

    bindField() {
        const field = $('field');
        field.addEventListener('pointerdown', (e) => {
            if (e.button > 0 || this.drag || !this.playing()) return;
            e.preventDefault();
            try { field.setPointerCapture(e.pointerId); } catch { /* 取れなくても遊べる */ }
            this.drag = { id: e.pointerId, points: [{ x: e.clientX, y: e.clientY, t: e.timeStamp }] };
            this.move(this.xOf(e.clientX));
        });
        field.addEventListener('pointermove', (e) => {
            const d = this.drag;
            if (d?.id !== e.pointerId || !this.playing()) return;
            d.points.push({ x: e.clientX, y: e.clientY, t: e.timeStamp });
            while (d.points.length > 2 && e.timeStamp - d.points[1].t > RECENT) d.points.shift();
            // 速いはじきの間は、構えた位置を動かさない
            const first = d.points[0];
            if (Math.abs(e.clientY - first.y) < 20) this.move(this.xOf(e.clientX));
        });
        field.addEventListener('pointerup', (e) => {
            const d = this.drag;
            if (d?.id !== e.pointerId) return;
            this.drag = null;
            if (!this.playing()) return;
            const first = d.points.find(p => e.timeStamp - p.t <= RECENT) ?? d.points.at(-1);
            const stroke = rules.strokeFrom(e.clientX - first.x, e.clientY - first.y, e.timeStamp - first.t);
            if (!stroke) return;
            rules.applyCommand(this.state, { type: 'swing', x: Math.round(this.state.racket[0] * 100), ...stroke }, (ev) => this.onEvent(ev));
            this.render();
        });
        field.addEventListener('pointercancel', (e) => { if (this.drag?.id === e.pointerId) this.drag = null; });
    }

    move(x) {
        rules.applyCommand(this.state, { type: 'move', x: Math.round(x / 5) * 5 });
        this.render();
    }

    release() {
        this.drag = null;
    }

    tick() {
        rules.step(this.state, (e) => this.onEvent(e));
        if (this.state.frame % (rules.FPS * 3) === 0) this.persist();
    }

    onEvent(event) {
        switch (event.type) {
            case 'hit': music.play('place'); break;
            case 'bounce': music.play('select', { volume: 0.4 }); break;
            case 'whiff':
                if (event.seat === 0) this.toast(event.why === 'early' ? '早すぎ' : '届かない');
                break;
            case 'point': {
                const who = event.seat === 0 ? 'あなた' : 'CPU';
                // ネット・アウト・空振りは、点を失った側のもの
                const text = `${who}の得点（${event.seat === 0 ? '相手' : 'あなた'}が${REASONS[event.reason]}） ${this.state.points[0]} - ${this.state.points[1]}`;
                this.toast(text);
                this.addLog(text);
                music.play(event.seat === 0 ? 'gain' : 'error');
                break;
            }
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
        drawTable(ctx, state, { guide: state.level === 'easy' });
        if (state.sub === 'serve') {
            ctx.fillStyle = '#f6f8fb';
            ctx.font = 'bold 18px sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(rules.serverOf(state) === 0 ? 'はじいてサーブ' : 'CPU のサーブ', W / 2, 436);
        }
    }

    updateHud() {
        const state = this.state;
        if (!state) return;
        this.setText('score', `${state.points[0]} - ${state.points[1]}`);
        this.setText('status', `${rules.POINTS}点先取・${rules.serverOf(state) === 0 ? 'あなた' : 'CPU'}のサーブ`);
    }

    result(state) {
        return {
            title: state.points[0] > state.points[1] ? 'あなたの勝ち！' : 'CPU の勝ち',
            main: `${state.points[0]} - ${state.points[1]}`,
            rows: [['いちばん長いラリー', `${state.longest} 打`]]
        };
    }

    drawTitleArt() {
        const ctx = artContext($('title-art'), W, 300);
        if (!ctx) return;
        const state = rules.createGame({ seed: 4 });
        state.flight = { hitter: 0, t: 30, x0: -0.3, x1: 0.4, depth: 0.6, spin: 0.2, side: 0, tb: 40, t2: 30, fault: null };
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, W, 300);
        ctx.clip();
        ctx.translate(0, -45);
        drawTable(ctx, state);
        ctx.restore();
    }
}
