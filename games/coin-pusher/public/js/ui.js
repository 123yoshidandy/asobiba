/**
 * 画面：台をタップした横の位置に、実を落とす
 */

import * as rules from './game.js';
import Shell, { $, fitCanvas, boardContext, artContext } from './shell.js';
import { draw, drawItem } from './render.js';
import { music } from './music.js';
import { renderHelpPictures } from './help-pictures.js';

export default class UI extends Shell {
    constructor() {
        super(rules);
        renderHelpPictures(document.getElementById('help'));
        this.canvas = $('board');
        this.counts = true;
        this.bind();
        $('field').addEventListener('pointerdown', (e) => {
            if (e.button > 0 || !this.playing()) return;
            e.preventDefault();
            const rect = this.canvas.getBoundingClientRect();
            if (rect.width) this.drop((e.clientX - rect.left) * rules.W / rect.width);
        });
    }

    drop(x) {
        if (rules.applyCommand(this.state, { type: 'drop', x }, (e) => this.onEvent(e))) {
            this.render();
            this.updateHud();
        } else if (this.state.stock > 0 && !this.state.cool) {
            this.message('台がいっぱいです。実が落ちるまで待ってください');
        }
    }

    tick() { rules.step(this.state, (e) => this.onEvent(e)); }
    entered() { this.message('台をタップして落とす。板が引いた時がねらい目'); }

    message(text) {
        $('message').textContent = text;
    }

    onEvent(event) {
        if (event.type === 'drop') music.play('select');
        if (event.type === 'land') music.play('place');
        if (event.type === 'lost') music.play('cancel');
        if (event.type === 'got') {
            music.play('gain');
            const { name, points, bonus } = rules.KINDS[event.kind];
            const text = `${name} +${points}点${bonus ? `・持ち玉 +${bonus}` : ''}`;
            this.message(text);
            if (bonus) this.addLog(text);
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
        this.setText('status', `持ち玉${state.stock}・目標${rules.RULES[state.level].target}点`);
    }

    result(state) {
        const { target } = rules.RULES[state.level];
        return {
            title: state.score >= target ? '目標達成！' : '持ち玉がなくなった', main: `${state.score} 点`,
            rows: [['受け皿の実', `${state.got} 個`], ['こぼれた実', `${state.lost} 個`], ['目標', `${target} 点`]]
        };
    }

    drawTitleArt() {
        const ctx = artContext($('title-art'), rules.W, 46, 200);
        if (!ctx) return;
        ctx.fillStyle = '#2c7a5e';
        ctx.fillRect(0, 0, rules.W, 46);
        ctx.fillStyle = '#a06d40';
        ctx.fillRect(0, 0, rules.W, 11);
        ['glass', 'acorn', 'walnut', 'chestnut', 'glass'].forEach((kind, i) => drawItem(ctx, kind, 14 + i * 18, i % 2 ? 31 : 23, i, 7));
    }
}
