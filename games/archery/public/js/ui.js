/**
 * アーチェリーの画面：指を置いてずらすとねらい、放すと射る
 */

import * as rules from './game.js';
import Shell, { $, fitCanvas, boardContext, artContext } from './shell.js';
import { drawRange } from './render.js';
import { saveResume } from './storage.js';
import { music } from './music.js';
import Online from './online.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#screen-title'));

const { W, H, CENTER } = rules;
const FLY = 24;         // 矢が飛ぶ刻み
const HOLD = 110;       // 2本の結果を見せ終わる刻み

export default class UI extends Shell {
    constructor() {
        super(rules);
        this.canvas = $('board');
        this.drag = null;
        this.anim = null;
        this.bind();
        this.bindField();
        this.versus = new Online(this);
        this.online = this.versus.lobby;
    }

    showScreen(name) {
        super.showScreen(name);
        $('screen-online').hidden = name !== 'online';
    }

    showTitle() {
        this.versus?.stop();
        super.showTitle();
        $('online-button').hidden = !this.online?.available;
    }

    bindField() {
        const field = $('field');
        field.addEventListener('pointerdown', (e) => {
            if (e.button > 0 || this.drag || this.anim || !this.playing()) return;
            e.preventDefault();
            try { field.setPointerCapture(e.pointerId); } catch { /* 取れなくても遊べる */ }
            this.drag = { id: e.pointerId, px: e.clientX, py: e.clientY, x: CENTER.x, y: CENTER.y, t: 0 };
            this.render();
            this.startLoop();
        });
        field.addEventListener('pointermove', (e) => {
            const d = this.drag;
            if (d?.id !== e.pointerId) return;
            d.x = Math.max(0, Math.min(W, d.x + (e.clientX - d.px) / this.scale));
            d.y = Math.max(0, Math.min(H, d.y + (e.clientY - d.py) / this.scale));
            d.px = e.clientX;
            d.py = e.clientY;
        });
        field.addEventListener('pointerup', (e) => { if (this.drag?.id === e.pointerId) this.shoot(); });
        field.addEventListener('pointercancel', (e) => { if (this.drag?.id === e.pointerId) { this.drag = null; this.render(); } });
    }

    shoot() {
        const { x, y, t } = this.drag;
        this.drag = null;
        const state = this.state;
        if (!this.playing() || y > H - 40 || t < rules.MIN_DRAW) {
            if (y <= H - 40 && t < rules.MIN_DRAW) this.toast('少し引いてから放します');
            this.render();
            return;
        }
        const distance = rules.distanceOf(state.shots.length);
        if (!rules.applyCommand(state, { type: 'shoot', x: Math.round(x), y: Math.round(y), t })) return;
        const shot = state.shots.at(-1);
        this.anim = { frame: this.reduceMotion.matches ? FLY - 1 : 0, distance, shot, index: state.shots.length - 1 };
        music.play('draw');
        if (state.phase === 'play') saveResume('save', state);
        else this.record();
        this.updateHud();
        this.startLoop();
    }

    release() {
        this.drag = null;
    }

    entered() {
        this.anim = null;
    }

    animating() {
        return Boolean(this.drag || this.anim);
    }

    tick() {
        if (this.drag) this.drag.t++;
        const a = this.anim;
        if (!a) return;
        a.frame++;
        if (a.frame === FLY) {
            music.play(a.shot.you.score >= 9 ? 'gain' : 'place');
            const text = `${a.distance.meters}m：あなた ${a.shot.you.score}点・CPU ${a.shot.cpu.score}点`;
            this.toast(text);
            this.addLog(text);
        }
        if (a.frame >= HOLD) {
            this.anim = null;
            this.render();
        }
    }

    persist() {
        if (this.state?.phase === 'play' && this.state.log.length) saveResume('save', this.state);
    }

    resize() {
        this.versus?.resize();
        if ($('screen-game').hidden) return;
        this.scale = fitCanvas(this.canvas, $('field'), W, H);
        this.render();
    }

    // この距離で射った矢（今飛んでいる CPU の矢は、後から出す）
    arrows(index) {
        const from = index >= rules.TOTAL ? index : Math.floor(index / rules.ARROWS) * rules.ARROWS;
        return this.state.shots.slice(from, index + 1).flatMap((shot, i) => {
            const current = this.anim && from + i === this.anim.index;
            const list = [];
            if (!current || this.anim.frame >= FLY) list.push({ ...shot.you, who: 'you' });
            if (!current || this.anim.frame >= FLY * 2) list.push({ ...shot.cpu, who: 'cpu' });
            return list;
        });
    }

    render() {
        const state = this.state;
        const ctx = state && boardContext(this.canvas, W);
        if (!ctx) return;
        const a = this.anim;
        if (a) {
            drawRange(ctx, { distance: a.distance, wind: a.shot.wind, arrows: this.arrows(a.index), note: '○ あなた　□ CPU' });
            return;
        }
        const index = state.shots.length;
        const distance = rules.distanceOf(index);
        const view = { distance, wind: state.wind, arrows: index % rules.ARROWS && index < rules.TOTAL ? this.arrows(index - 1) : [] };
        if (this.drag) {
            const { x, y, t } = this.drag;
            const sway = rules.swayAt(state, t);
            view.sight = { x: x + sway.x, y: y + sway.y };
            view.cancel = true;
            const guide = rules.RULES[state.level].guide;
            if (guide) {
                const drift = guide === 'all' ? rules.driftOf(state) : { x: 0, y: 0 };
                view.guide = { x: x + drift.x, y: y + drift.y + distance.drop };
            }
        } else view.note = '指を置いてずらし、放して射る';
        drawRange(ctx, view);
    }

    updateHud() {
        const state = this.state;
        if (!state) return;
        const a = this.anim;
        const view = { shots: a && a.frame < FLY * 2 ? state.shots.slice(0, -1) : state.shots };
        this.setText('score', `${rules.totalOf(view, 'you')} - ${rules.totalOf(view, 'cpu')}`);
        const index = a ? a.index : state.shots.length;
        this.setText('status', index >= rules.TOTAL ? '同点決戦'
            : `${rules.distanceOf(index).meters}m・${index % rules.ARROWS + 1}本目`);
    }

    result(state) {
        const winner = rules.judge(state);
        const you = rules.totalOf(state, 'you');
        const cpu = rules.totalOf(state, 'cpu');
        const sum = (i, who) => state.shots.slice(i * rules.ARROWS, (i + 1) * rules.ARROWS).reduce((n, s) => n + s[who].score, 0);
        return {
            title: winner === 'you' ? 'あなたの勝ち！' : winner === 'cpu' ? 'CPU の勝ち' : '引き分け',
            main: `${you} - ${cpu}`,
            rows: rules.DISTANCES.map((d, i) => [`${d.meters}m`, `${sum(i, 'you')} - ${sum(i, 'cpu')}`])
        };
    }

    drawTitleArt() {
        const ctx = artContext($('title-art'), W, 240);
        if (!ctx) return;
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, W, 240);
        ctx.clip();
        ctx.translate(0, -70);
        drawRange(ctx, { distance: rules.DISTANCES[1], arrows: [{ x: 8, y: -6, who: 'you' }, { x: -22, y: 14, who: 'cpu' }], sight: { x: 250, y: 130 } });
        ctx.restore();
    }
}
