/**
 * もぐらたたきの画面：3×3 の穴（指ごとに別々に押せる）
 */

import * as rules from './game.js';
import Shell, { $, artContext } from './shell.js';
import { ART, drawTitle } from './render.js';
import { music } from './music.js';

const NAMES = { mole: 'もぐら', gold: '王冠のもぐら', chick: 'ひよこ（たたかない）' };

export default class UI extends Shell {
    constructor() {
        super(rules);
        this.counts = true;
        this.marks = Array(rules.HOLES).fill(null);
        this.cells = Array.from({ length: rules.HOLES }, (_, i) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'hole';
            b.innerHTML = '<span class="art"></span><span class="mark"></span>';
            b.addEventListener('pointerdown', (e) => { if (e.button <= 0) { e.preventDefault(); this.whack(i); } });
            // 読み上げの操作は pointerdown を出さないので、click（detail が 0）で受ける
            b.addEventListener('click', (e) => { if (e.detail === 0) this.whack(i); });
            $('holes').append(b);
            return b;
        });
        this.bind();
    }

    entered() {
        this.marks.fill(null);
        this.types = [];
        this.render();
    }

    tick() {
        rules.step(this.state, (e) => this.onEvent(e));
        if (this.state.frame % (rules.FPS * 2) === 0) this.persist();
    }

    whack(hole) {
        if (!this.playing()) return;
        if (rules.applyCommand(this.state, { type: 'hit', hole }, (e) => this.onEvent(e))) this.render();
        this.updateHud();
    }

    onEvent(event) {
        if (event.type === 'empty') music.play('cancel', { volume: 0.4 });
        if (event.type !== 'hit') return;
        this.marks[event.hole] = { text: event.points > 0 ? `+${event.points}` : `× ${event.points}`, until: this.state.frame + 30 };
        if (event.kind === 'chick') {
            music.play('error', { volume: 0.7 });
            this.toast('ひよこはたたかない！');
            this.addLog('ひよこをたたいた');
        } else {
            music.play(event.kind === 'gold' ? 'gain' : 'place', { volume: 0.8 });
            if (event.kind === 'gold') this.addLog('王冠のもぐらをたたいた');
        }
    }

    render() {
        const state = this.state;
        if (!state) return;
        this.cells.forEach((cell, i) => {
            const h = state.holes[i];
            const [art, mark] = cell.children;
            // 引っこむ動きの間は、前の絵を残す
            if (h && this.types[i] !== h.type) {
                this.types[i] = h.type;
                art.innerHTML = ART[h.type];
            }
            cell.classList.toggle('up', Boolean(h));
            cell.classList.toggle('bonk', Boolean(h?.hit));
            cell.classList.toggle('locked', state.locks[i] > 0);
            const m = this.marks[i];
            const text = m && m.until > state.frame ? m.text : '';
            if (mark.textContent !== text) mark.textContent = text;
            const label = `${i + 1}番の穴${h ? `：${NAMES[h.type]}` : ''}`;
            if (cell.getAttribute('aria-label') !== label) cell.setAttribute('aria-label', label);
        });
    }

    updateHud() {
        const state = this.state;
        if (!state) return;
        const left = Math.ceil((rules.DURATION - state.frame) / rules.FPS);
        this.setText('score', `${state.score} 点`);
        this.setText('status', `残り${left}秒・ノルマ${rules.RULES[state.level].quota}`);
    }

    result(state) {
        const quota = rules.RULES[state.level].quota;
        return {
            title: state.score >= quota ? 'ノルマ達成！' : '時間です',
            main: `${state.score} 点`,
            rows: [['ノルマ', `${quota} 点`], ['たたいた数', `${state.hits}`], ['ひよこをたたいた', `${state.misses}`]]
        };
    }

    drawTitleArt() {
        const ctx = artContext($('title-art'), 240, 150);
        if (ctx) drawTitle(ctx, 240, 150);
    }
}
