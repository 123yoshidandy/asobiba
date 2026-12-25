/**
 * 画面：空をタップした所へ撃つ
 */

import * as rules from './game.js';
import Shell, { $, fitCanvas, boardContext, artContext } from './shell.js';
import { draw } from './render.js';
import { music } from './music.js';
import { initVibrate, vibrate, MISS } from './vibrate.js';

initVibrate('sky-shield.vibrate');

export default class UI extends Shell {
    constructor() {
        super(rules);
        this.canvas = $('board');
        this.counts = true;
        this.bind();
        // 続けて別の指でも撃てる
        $('field').addEventListener('pointerdown', (e) => {
            if (e.button > 0 || !this.playing()) return;
            e.preventDefault();
            const rect = this.canvas.getBoundingClientRect();
            if (!rect.width) return;
            const k = rules.W / rect.width;
            this.fire((e.clientX - rect.left) * k, (e.clientY - rect.top) * k);
        });
    }

    fire(x, y) {
        if (rules.applyCommand(this.state, { type: 'fire', x, y }, (e) => this.onEvent(e))) {
            this.render();
            this.updateHud();
        } else if (this.state.ammo <= 0) {
            this.message('この波の弾を使い切りました');
        }
    }

    tick() { rules.step(this.state, (e) => this.onEvent(e)); }
    entered() { this.message(`第${this.state.wave}波。火の玉の少し先をタップ`); }

    message(text) {
        $('message').textContent = text;
    }

    onEvent(event) {
        if (event.type === 'fire') music.play('select');
        if (event.type === 'kill') {
            music.play('capture');
            vibrate(10);
        }
        if (event.type === 'house') {
            music.play('error');
            vibrate(MISS);
            const text = `家がこわれました。残り ${this.state.houses.filter(Boolean).length} 軒`;
            this.message(text);
            this.addLog(text);
        }
        if (event.type === 'clear') {
            music.play('gain');
            const text = `第${event.wave}波クリア！ +${event.bonus}点（弾${event.ammo}・家${event.houses}）`;
            this.message(text);
            this.addLog(text);
        }
        if (event.type === 'wave') {
            music.play('notify');
            this.message(`第${this.state.wave}波`);
        }
    }

    resize() {
        if ($('screen-game').hidden) return;
        fitCanvas(this.canvas, $('field'), rules.W, rules.H);
        this.render();
    }

    render() {
        const ctx = this.state && boardContext(this.canvas, rules.W);
        if (ctx) draw(ctx, this.state);
    }

    updateHud() {
        const state = this.state;
        if (!state) return;
        this.setText('score', `${state.score} 点`);
        this.setText('status', `第${state.wave}/${rules.WAVES}波・弾${state.ammo}`);
    }

    result(state) {
        return {
            title: state.cleared ? '町を守りきった！' : '町が全滅…', main: `${state.score} 点`,
            rows: [['到達した波', `${state.wave} / ${rules.WAVES}`], ['残った家', `${state.houses.filter(Boolean).length} 軒`]]
        };
    }

    drawTitleArt() {
        const ctx = artContext($('title-art'), rules.W, 70, 200);
        if (!ctx) return;
        const state = rules.createGame({ seed: 2 });
        state.ammo = 0;
        state.meteors = [{ x: 30, y: 82, vx: 0.08, vy: 0.2 }, { x: 78, y: 92, vx: -0.1, vy: 0.2 }];
        state.blasts = [{ x: 56, y: 90, r: 11, age: 20 }];
        ctx.save();
        ctx.translate(0, 70 - 132);
        ctx.beginPath();
        ctx.rect(0, 62, rules.W, 70);
        ctx.clip();
        draw(ctx, state);
        ctx.restore();
    }
}
