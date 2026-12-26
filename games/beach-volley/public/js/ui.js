/**
 * ビーチバレーの画面：指を横へずらして動き、上へはらって跳び、短くたたくか下へはらって打つ
 * 2人で遊ぶときは、画面の左半分が左の選手、右半分が右の選手
 */

import * as rules from './game.js';
import Shell, { $, fitCanvas, boardContext, artContext } from './shell.js';
import { drawCourt, W, H, SEAT_COLORS } from './render.js';
import { bestText } from './stats.js';
import { music } from './music.js';
import { slides } from './touch.js';

const FLICK_MS = 80;        // はらいは、この間の動きで測る
const FLICK_PX = 28;
const TAP_MS = 240;
const TAP_PX = 14;
const EDGE = 0.1;           // 操作の場所の端のこの割合は、コートの端として扱う
const REASONS = { floor: '', out: 'アウト', touches: '4回さわった', long: '長いラリー' };

export default class UI extends Shell {
    constructor() {
        super(rules);
        this.counts = true;
        this.two = this.settings.two === true;
        this.canvas = $('board');
        this.pointers = new Map();
        this.bind();
        this.bindField();
        document.querySelectorAll('.mode-btn').forEach(b => b.addEventListener('click', () => {
            this.two = b.dataset.two === '1';
            this.saveSettings({ two: this.two });
            this.applySettings();
        }));
    }

    isTwo() { return this.state ? this.state.two : this.two; }
    newOptions() { return { two: this.isTwo() }; }

    applyOptions() {
        document.querySelectorAll('.mode-btn').forEach(b => b.setAttribute('aria-checked', String((b.dataset.two === '1') === this.two)));
        document.querySelector('.level-select').hidden = this.two;
    }

    recordText() { return this.isTwo() ? '' : bestText(this.stats, this.state?.level ?? this.level); }
    recordResult(state) { return state.two ? { best: false } : super.recordResult(state); }
    bestLine(state) { return state.two ? '' : this.recordText(); }
    modeLabel(state) { return state.two ? '2人で対戦' : `CPU（${rules.LEVEL_LABELS[state.level]}）`; }

    nameOf(seat) {
        if (this.state.two) return seat === 0 ? '左' : '右';
        return seat === 0 ? 'あなた' : 'CPU';
    }

    entered() {
        const two = this.state.two;
        $('pads').classList.toggle('two', two);
        $('pad-left').textContent = two ? '左の人の指' : 'このあたりを指で操作';
        $('pad-right').hidden = !two;
    }

    // ---------- 指の操作 ----------

    command(seat, command) {
        rules.applyCommand(this.state, command, null, seat);
    }

    bindField() {
        const field = $('field');
        const zoneOf = (clientX) => {
            const rect = field.getBoundingClientRect();
            if (!this.state.two) return { seat: 0, left: rect.left, width: rect.width };
            const half = rect.width / 2;
            const seat = clientX < rect.left + half ? 0 : 1;
            return { seat, left: rect.left + seat * half, width: half };
        };
        field.addEventListener('pointerdown', (e) => {
            if (e.button > 0 || !this.playing()) return;
            e.preventDefault();
            try { field.setPointerCapture(e.pointerId); } catch { /* 取れなくても遊べる */ }
            const zone = zoneOf(e.clientX);
            // 同じ側の2本目の指は、打つだけ
            if ([...this.pointers.values()].some(p => p.zone.seat === zone.seat)) {
                this.command(zone.seat, { type: 'swing' });
                return;
            }
            const point = { x: e.clientX, y: e.clientY, t: e.timeStamp };
            this.pointers.set(e.pointerId, { zone, start: point, anchor: point, sliding: false, points: [point], far: 0 });
        });
        field.addEventListener('pointermove', (e) => {
            const p = this.pointers.get(e.pointerId);
            if (!p || !this.playing()) return;
            const now = { x: e.clientX, y: e.clientY, t: e.timeStamp };
            p.points.push(now);
            while (p.points.length > 2 && now.t - p.points[1].t > FLICK_MS) p.points.shift();
            p.far = Math.max(p.far, Math.abs(now.x - p.start.x), Math.abs(now.y - p.start.y));
            const from = p.points[0];
            const dx = now.x - from.x;
            const dy = now.y - from.y;
            if (Math.abs(dy) > FLICK_PX && Math.abs(dy) > Math.abs(dx) * 0.8 && now.t - from.t < FLICK_MS * 2) {
                this.command(p.zone.seat, { type: dy < 0 ? 'jump' : 'swing' });
                p.points = [now];
                p.anchor = now;
                p.sliding = false;
                return;
            }
            p.sliding ||= slides(now.x - p.anchor.x, now.y - p.anchor.y);
            if (p.sliding) {
                const frac = (now.x - p.zone.left) / p.zone.width;
                const x = Math.round(rules.clamp((frac - EDGE) / (1 - EDGE * 2), 0, 1) * 50) * 2;
                this.command(p.zone.seat, { type: 'move', x });
            }
        });
        field.addEventListener('pointerup', (e) => {
            const p = this.pointers.get(e.pointerId);
            if (!p) return;
            this.pointers.delete(e.pointerId);
            if (this.playing() && p.far <= TAP_PX && e.timeStamp - p.start.t <= TAP_MS) this.command(p.zone.seat, { type: 'swing' });
        });
        field.addEventListener('pointercancel', (e) => this.pointers.delete(e.pointerId));
    }

    release() { this.pointers.clear(); }

    // ---------- 進行 ----------

    tick() {
        rules.step(this.state, (e) => this.onEvent(e));
        if (this.state.frame % (rules.FPS * 3) === 0) this.persist();
    }

    onEvent(event) {
        switch (event.type) {
            case 'hit': music.play(event.kind === 'spike' ? 'place' : 'select', { volume: event.kind === 'spike' ? 1 : 0.5 }); break;
            case 'point': {
                const reason = REASONS[event.reason] ? `（${REASONS[event.reason]}）` : '';
                const text = `${this.nameOf(event.seat)}の得点${reason} ${this.state.points[0]} - ${this.state.points[1]}`;
                this.toast(text);
                this.addLog(text);
                music.play(this.state.two || event.seat === 0 ? 'gain' : 'error');
                break;
            }
            default:
        }
    }

    // ---------- 表示 ----------

    resize() {
        if ($('screen-game').hidden) return;
        fitCanvas(this.canvas, $('stage'), W, H);
        this.render();
    }

    render() {
        const state = this.state;
        const ctx = state && boardContext(this.canvas, W);
        if (!ctx) return;
        drawCourt(ctx, state);
        ctx.font = 'bold 15px sans-serif';
        ctx.textAlign = 'center';
        state.players.forEach((p, seat) => {
            ctx.fillStyle = SEAT_COLORS[seat];
            ctx.fillText(this.nameOf(seat), seat === 0 ? 40 : 320, 26);
        });
        if (state.sub === 'serve') {
            ctx.fillStyle = '#123a55';
            ctx.font = 'bold 18px sans-serif';
            ctx.fillText(rules.isBot(state, state.server) ? 'CPU のサーブ' : `${this.nameOf(state.server)}のサーブ：たたいて打つ`, W / 2, 60);
        }
    }

    updateHud() {
        const state = this.state;
        if (!state) return;
        this.setText('score', `${state.points[0]} - ${state.points[1]}`);
        // 360px の帯に収まる短さにする（何点先取かは遊び方にある）
        this.setText('status', `${this.nameOf(state.server)}のサーブ`);
    }

    result(state) {
        const win = state.winner === 0;
        const title = state.two ? `${win ? '左' : '右'}の勝ち！` : win ? 'あなたの勝ち！' : 'CPU の勝ち';
        return { title, main: `${state.points[0]} - ${state.points[1]}`, rows: [['いちばん長いラリー', `${state.longest} 打`]] };
    }

    drawTitleArt() {
        const ctx = artContext($('title-art'), W, 210);
        if (!ctx) return;
        const state = rules.createGame({ seed: 4 });
        state.players[0] = { ...state.players[0], x: 132, h: 62, swing: 7 };
        state.players[1] = { ...state.players[1], x: 262 };
        state.ball = { x: 156, y: 130, vx: 0, vy: 0 };
        ctx.save();
        ctx.translate(0, -80);
        drawCourt(ctx, state);
        ctx.restore();
    }
}
