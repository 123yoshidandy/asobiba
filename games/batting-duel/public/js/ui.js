/**
 * 打席の勝負の画面：打撃板を押して打つ・投げる
 */

import * as rules from './game.js';
import Shell, { $, fitCanvas, boardContext, artContext } from './shell.js';
import { draw, padToZone, W, H, VIEW } from './render.js';
import { music } from './music.js';

export default class UI extends Shell {
    constructor() {
        super(rules);
        this.counts = true;
        this.countMovingOnly = true;
        this.canvas = $('board');
        this.kind = 'fast';
        this.innings = rules.normalizeInnings(this.settings.innings);
        this.bind();
        this.bindField();
        document.querySelectorAll('.innings-btn').forEach(b => b.addEventListener('click', () => {
            this.innings = rules.normalizeInnings(b.dataset.innings);
            this.saveSettings({ innings: this.innings });
        }));
        document.querySelectorAll('[data-pitch]').forEach(b => b.addEventListener('click', () => {
            this.kind = b.dataset.pitch;
            this.showKind();
        }));
    }

    applySettings() {
        super.applySettings();
        document.querySelectorAll('.innings-btn').forEach(b => b.setAttribute('aria-checked', String(Number(b.dataset.innings) === rules.normalizeInnings(this.settings.innings))));
    }

    newOptions() { return { innings: this.state?.innings ?? this.innings }; }
    modeLabel(state) { return `${rules.LEVEL_LABELS[state.level]}・${state.innings}回`; }
    animating() { return this.state?.phase === 'play' && this.state.sub !== 'choose'; }
    entered() { this.showKind(); }

    showKind() {
        document.querySelectorAll('[data-pitch]').forEach(b => {
            b.setAttribute('aria-pressed', String(b.dataset.pitch === this.kind));
            b.disabled = this.state?.half === 0;
        });
    }

    bindField() {
        this.canvas.addEventListener('pointerdown', (e) => {
            if (e.button > 0 || !this.playing()) return;
            e.preventDefault();
            const rect = this.canvas.getBoundingClientRect();
            const x = (e.clientX - rect.left) * W / rect.width;
            const y = (e.clientY - rect.top) * H / rect.height;
            if (y < VIEW) return;
            const at = padToZone(x, y);
            const state = this.state;
            const command = state.half === 0 ? { type: 'swing', ...at } : { type: 'pitch', kind: this.kind, ...at };
            if (!rules.applyCommand(state, command, (ev) => this.onEvent(ev))) return;
            this.render();
            this.updateHud();
            this.startLoop();
        });
    }

    tick() {
        rules.step(this.state, (e) => this.onEvent(e));
    }

    say(text) {
        $('say').textContent = text;
    }

    onEvent(event) {
        switch (event.type) {
            case 'pitch': music.play('select', { volume: 0.5 }); break;
            case 'result': {
                const who = event.side === 0 ? 'あなた' : 'CPU';
                const line = `${this.state.inning}回 ${who}：${event.text}${event.runs ? `（${event.runs}点）` : ''}`;
                this.addLog(line);
                this.say(`${line}。${this.state.balls}ボール ${this.state.strikes}ストライク ${this.state.outs}アウト`);
                if (event.runs) music.play(event.side === 0 ? 'gain' : 'error');
                else if (event.ball) music.play('place');
                this.persist();
                break;
            }
            case 'change':
                this.showKind();
                this.say(event.half === 0 ? 'あなたの攻撃です' : '守りです。球種を選んで、投げる場所を押します');
                break;
            case 'choose':
                this.say('投げる球を選んでください');
                this.persist();
                break;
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
        const guide = { easy: 'always', normal: 'late', strong: 'none' }[state.level];
        draw(ctx, state, { guide, still: this.reduceMotion.matches });
    }

    updateHud() {
        const state = this.state;
        if (!state) return;
        this.setText('score', `あなた ${state.score[0]}-${state.score[1]} CPU`);
        this.setText('status', `${state.inning}/${state.innings}回${state.half === 0 ? '表' : '裏'} ${state.balls}B ${state.strikes}S ${state.outs}O`);
    }

    result(state) {
        const [me, cpu] = state.score;
        return {
            title: me > cpu ? 'あなたの勝ち！' : me < cpu ? 'CPU の勝ち' : '引き分け',
            main: `${me} - ${cpu}`,
            rows: [['ヒット（あなた - CPU）', `${state.hits[0]} - ${state.hits[1]}`], ['ホームラン', `${state.homers} 本`]]
        };
    }

    drawTitleArt() {
        const ctx = artContext($('title-art'), W, 240);
        if (!ctx) return;
        const state = rules.createGame({ seed: 4 });
        state.sub = 'pitch';
        state.pitch = { kind: 'curve', x: 0.2, y: 0.1, t: 52, T: 68, swung: null };
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, W, 240);
        ctx.clip();
        ctx.translate(0, -40);
        draw(ctx, state);
        ctx.restore();
    }
}
