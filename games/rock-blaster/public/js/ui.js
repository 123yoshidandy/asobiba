/**
 * 岩くだき宇宙船の画面：指を置いてずらす操作と、撃つボタン（別々の指で同時に押せる）
 */

import * as rules from './game.js';
import Shell, { $, fitCanvas, boardContext, artContext } from './shell.js';
import { drawField } from './render.js';
import { music } from './music.js';
import { initVibrate, vibrate, MISS } from './vibrate.js';

initVibrate('rock-blaster.vibrate');

const AIM = 12;         // ここから向きが変わる（画面の px）
const THRUST = 36;      // ここから進む

export default class UI extends Shell {
    constructor() {
        super(rules);
        this.counts = true;
        this.canvas = $('board');
        this.effects = [];
        this.stick = null;
        this.firing = null;
        this.race = null;              // オンラインの対戦の進め方（solo-race-kit の SoloRaceSession。online.js が渡す）
        this.onlineLeave = null;       // オンラインの対戦中の「ホーム」（online.js が決める。確認してから部屋を出る）
        this.bind();
        this.bindControls();
        // 見えない間に対戦が始まるとループが動かないので、戻ったら動かす
        document.addEventListener('visibilitychange', () => { if (this.race && !document.hidden) this.startLoop(); });
    }

    // ---------- オンライン（同じシードで得点を競う） ----------

    beginOnline(state, race) {
        this.race = race;
        // 帯が出ると盤の場所が変わるので、大きさを合わせ直す
        if (!this.fieldObserver && globalThis.ResizeObserver) {
            this.fieldObserver = new ResizeObserver(() => { if (this.race) this.resize(); });
            this.fieldObserver.observe($('field'));
        }
        $('pause').hidden = true;
        this.enter(state);
    }

    endOnline() {
        this.race = null;
        $('pause').hidden = false;
        this.showTitle();
    }

    // オンラインは止められず、ひとりの記録・途中の保存・結果の窓を使わない
    playing() { return super.playing() && (!this.race || this.race.canPlay()); }

    animating() { return super.animating() && (!this.race || this.race.canPlay()); }

    // 始まりを待つ間も、ループは止めない
    frame(now) {
        const more = super.frame(now);
        return this.race ? more || this.state?.phase === 'play' : more;
    }

    persist() {
        if (this.race) this.race.save();
        else super.persist();
    }

    record() {
        if (!this.race) super.record();
    }

    finish() {
        if (this.race) this.toast('ほかの人を待っています');
        else super.finish();
    }

    holdGame() {
        if (!this.race) return super.holdGame();
        this.release();
        this.race.save();
        return false;
    }

    goHome() {
        if (this.race && this.onlineLeave) this.onlineLeave();
        else super.goHome();
    }

    bindControls() {
        const field = $('field');
        const fire = $('fire');
        field.addEventListener('pointerdown', (e) => {
            if (e.button > 0 || this.stick || !this.playing()) return;
            e.preventDefault();
            try { field.setPointerCapture(e.pointerId); } catch { /* 取れなくても遊べる */ }
            this.stick = { id: e.pointerId, cx: e.clientX, cy: e.clientY, dx: 0, dy: 0 };
        });
        field.addEventListener('pointermove', (e) => {
            if (this.stick?.id !== e.pointerId) return;
            const dx = e.clientX - this.stick.cx;
            const dy = e.clientY - this.stick.cy;
            const length = Math.hypot(dx, dy);
            const k = length > 48 ? 48 / length : 1;
            Object.assign(this.stick, { dx: dx * k, dy: dy * k });
            this.send();
        });
        const lift = (e) => {
            if (this.stick?.id !== e.pointerId) return;
            this.stick = null;
            this.send();
        };
        field.addEventListener('pointerup', lift);
        field.addEventListener('pointercancel', lift);

        fire.addEventListener('pointerdown', (e) => {
            if (e.button > 0 || !this.playing()) return;
            e.preventDefault();
            try { fire.setPointerCapture(e.pointerId); } catch { /* 取れなくても遊べる */ }
            (this.fingers ??= new Set()).add(e.pointerId);
            this.firing = e.pointerId;
            this.send();
        });
        // 2本の指で押したときは、全部離すまで撃ちつづける
        const stop = (e) => {
            if (!this.fingers?.delete(e.pointerId)) return;
            this.firing = [...this.fingers].at(-1) ?? null;
            this.send();
        };
        fire.addEventListener('pointerup', stop);
        fire.addEventListener('pointercancel', stop);
    }

    send() {
        if (!this.state) return;
        const stick = this.stick;
        const length = stick ? Math.hypot(stick.dx, stick.dy) : 0;
        const dir = length < AIM ? -1 : (Math.round(Math.atan2(stick.dy, stick.dx) / (Math.PI * 2) * rules.DIRS) + rules.DIRS) % rules.DIRS;
        const power = dir < 0 ? 0 : length < THRUST ? 1 : 2;
        rules.applyCommand(this.state, { type: 'input', dir, power, fire: this.firing !== null });
        $('fire').classList.toggle('on', this.firing !== null);
    }

    release() {
        this.stick = null;
        this.firing = null;
        this.fingers?.clear();
        this.send();
    }

    entered() {
        this.effects = [];
    }

    tick() {
        rules.step(this.state, (e) => this.onEvent(e));
        for (const e of this.effects) e.age++;
        this.effects = this.effects.filter(e => e.age < 20);
        if (this.state.frame % (rules.FPS * 2) === 0) this.persist();
        this.race?.changed();
    }

    onEvent(event) {
        switch (event.type) {
            case 'shot': music.play('select', { volume: 0.35 }); break;
            case 'break':
                if (!this.reduceMotion.matches) this.effects.push({ x: event.x, y: event.y, age: 0, size: event.size * 0.9 });
                music.play('capture', { volume: 0.6 });
                vibrate(10);
                break;
            case 'hurt':
                music.play('error');
                vibrate(MISS);
                this.toast(`ぶつかった！ 残り ${this.state.lives}`);
                this.addLog('岩にぶつかった');
                break;
            case 'wave':
                this.toast(`第 ${event.wave} 波`);
                this.addLog(`第 ${event.wave} 波が来た`);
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
        if (!ctx) return;
        let stick = null;
        if (this.stick && this.scale) {
            const rect = this.canvas.getBoundingClientRect();
            const s = this.scale;
            stick = { x: (this.stick.cx - rect.left) / s, y: (this.stick.cy - rect.top) / s, dx: this.stick.dx / s, dy: this.stick.dy / s };
        }
        // 始めのうちは、操作の案内を出す
        const hint = this.state.frame < rules.FPS * 6;
        drawField(ctx, this.state, { effects: this.effects, stick, blink: !this.reduceMotion.matches, hint });
    }

    updateHud() {
        const state = this.state;
        if (!state) return;
        this.setText('score', `${state.score} 点`);
        this.setText('status', `第 ${Math.max(1, state.wave)} 波／${rules.WAVES}・残り ${state.lives}`);
    }

    result(state) {
        return {
            title: state.cleared ? '全部の波を突破！' : '船がこわれました',
            main: `${state.score} 点`,
            rows: [['届いた波', `${state.wave} / ${rules.WAVES}`], ['残りの命', state.cleared ? `${state.lives}（+${state.lives * rules.LIFE_BONUS}点）` : `${state.lives}`]]
        };
    }

    drawTitleArt() {
        const ctx = artContext($('title-art'), rules.W, 220);
        if (!ctx) return;
        const state = rules.createGame({ seed: 5 });
        rules.step(state);
        state.ship = { x: 180, y: 110, angle: -0.6, safe: 0 };
        state.rocks = state.rocks.slice(0, 3).map((r, i) => ({ ...r, size: 3 - i, x: [70, 290, 230][i], y: [70, 70, 180][i] }));
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, rules.W, 220);
        ctx.clip();
        drawField(ctx, state);
        ctx.restore();
    }
}
