/**
 * 紙ずもうの画面：上下の「土俵のふち」を指でたたく。2人のときは、向かい合って1台を使う
 */

import * as rules from './game.js';
import Shell, { $, fitCanvas, boardContext, artContext } from './shell.js';
import { drawRing, W, H } from './render.js';
import { load, save } from './storage.js';
import { music } from './music.js';

const REASONS = { out: '押し出し', down: '転んだ', both: '同時' };
const NAMES = ['東', '西'];

export default class UI extends Shell {
    constructor() {
        super(rules);
        this.mode = rules.normalizeMode(load('settings')?.mode);
        this.counts = true;
        this.canvas = $('board');
        this.bind();
        this.bindPads();
        document.querySelectorAll('.mode-btn').forEach(b => b.addEventListener('click', () => {
            this.mode = rules.normalizeMode(b.dataset.mode);
            this.saveSettings();
            this.applySettings();
        }));
    }

    saveSettings() {
        save('settings', { level: this.level, mode: this.mode });
    }

    setLevel(level) {
        this.level = rules.normalizeLevel(level);
        this.saveSettings();
        this.applySettings();
    }

    applySettings() {
        super.applySettings();
        document.querySelectorAll('.mode-btn').forEach(b => b.setAttribute('aria-checked', String(b.dataset.mode === this.mode)));
        const two = this.mode === 'two';
        document.querySelector('.level-select').hidden = two;
        if (two) $('record').textContent = '2人で向かい合って遊びます（記録は残りません）';
    }

    // 結果の記録の行は、「自己最高を更新」を付けない
    bestLine(state) { return state.mode === 'two' ? '' : this.recordText(); }

    newOptions() {
        return { mode: this.state?.mode ?? this.mode };
    }

    modeLabel(state) {
        return state.mode === 'two' ? '2人で1台' : `CPU ${rules.LEVEL_LABELS[state.level]}`;
    }

    bindPads() {
        for (const [seat, id] of [[0, 'pad-bottom'], [1, 'pad-top']]) {
            const pad = $(id);
            const hit = (x) => {
                if (!this.playing() || (seat === 1 && this.state.mode !== 'two')) return;
                if (rules.applyCommand(this.state, { type: 'tap', seat, x }, (e) => this.onEvent(e))) this.render();
            };
            pad.addEventListener('pointerdown', (e) => {
                if (e.button > 0) return;
                e.preventDefault();
                const rect = pad.getBoundingClientRect();
                const k = Math.max(-1, Math.min(1, ((e.clientX - rect.left) / rect.width - 0.5) * 2.4));
                // 上の人は、向かい側から見るので左右が逆
                hit(Math.round(k * 100) * (seat === 1 ? -1 : 1) || 0);
            });
            pad.addEventListener('click', (e) => { if (e.detail === 0) hit(0); });
        }
    }

    entered() {
        const two = this.state.mode === 'two';
        $('pad-top').hidden = !two;
    }

    tick() {
        rules.step(this.state, (e) => this.onEvent(e));
        if (this.state.frame % (rules.FPS * 2) === 0) this.persist();
    }

    persist() {
        if (this.state?.phase === 'play' && this.state.log.length) save('save', this.state);
    }

    onEvent(event) {
        switch (event.type) {
            case 'tap': music.play('place', { volume: event.seat === 0 || this.state.mode === 'two' ? 0.9 : 0.35 }); break;
            case 'clash': music.play('capture', { volume: 0.4 }); break;
            case 'go': music.play('select'); break;
            case 'bout': {
                const text = event.winner === null ? '同時だったので取り直し'
                    : `${NAMES[event.winner]}の勝ち（${REASONS[event.reason]}）`;
                this.toast(text);
                this.addLog(`${this.state.bout} 番目：${text}`);
                break;
            }
            default:
        }
    }

    // 2人の勝負は、記録に入れない
    record() {
        if (this.state.mode !== 'two') return super.record();
        if (this.outcome) return undefined;
        this.outcome = { best: false };
        save('save', null);
        return undefined;
    }

    resize() {
        if ($('screen-game').hidden) return;
        fitCanvas(this.canvas, $('field'), W, H);
        this.render();
    }

    render() {
        const ctx = this.state && boardContext(this.canvas, W);
        if (ctx) drawRing(ctx, this.state, { sway: !this.reduceMotion.matches });
    }

    updateHud() {
        const state = this.state;
        if (!state) return;
        const two = state.mode === 'two';
        this.setText('score', `東 ${state.wins[0]} - ${state.wins[1]} 西`);
        this.setText('status', `${this.modeLabel(state)}・${rules.WINS}番勝ち`);
        this.setText('pad-name', two ? '東' : 'あなた（東）');
    }

    result(state) {
        const winner = state.wins[0] > state.wins[1] ? 0 : 1;
        const title = state.mode === 'two' ? `${NAMES[winner]}の勝ち！` : winner === 0 ? 'あなたの勝ち！' : 'CPU の勝ち';
        return { title, main: `${state.wins[0]} - ${state.wins[1]}`, rows: [['取組の数', `${state.bout}番`]] };
    }

    drawTitleArt() {
        const ctx = artContext($('title-art'), W, H);
        if (!ctx) return;
        const state = rules.createGame({ seed: 2 });
        state.sub = 'fight';
        drawRing(ctx, state, { sway: false });
        const canvas = $('title-art');
        canvas.style.width = '180px';
        canvas.style.height = '180px';
    }
}
