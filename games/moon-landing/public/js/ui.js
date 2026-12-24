/**
 * 月への着陸の画面：下のボタンを押している間、傾けて噴射する
 */

import * as rules from './game.js';
import Shell, { $, fitCanvas, boardContext, artContext } from './shell.js';
import { draw, W, H } from './render.js';
import { unlocked, bestText, recordGame } from './stats.js';
import { music } from './music.js';

export default class UI extends Shell {
    constructor() {
        super(rules);
        this.counts = true;
        this.countMovingOnly = true;
        this.canvas = $('board');
        this.held = new Map();      // 指（pointerId）→ 押しているボタン
        this.stage = rules.normalizeStage(this.settings.stage);
        this.bind();
        this.bindControls();
        $('stage-prev').addEventListener('click', () => this.pickStage(this.stage - 1));
        $('stage-next').addEventListener('click', () => this.pickStage(this.stage + 1));
        $('next-stage').addEventListener('click', () => {
            $('result').close();
            this.stage = rules.normalizeStage(this.state.stage + 1);
            this.saveSettings({ stage: this.stage });
            this.startGame();
        });
    }

    pickStage(n) {
        this.stage = Math.max(0, Math.min(unlocked(this.stats, rules.STAGES.length) - 1, n));
        this.saveSettings({ stage: this.stage });
    }

    applySettings() {
        super.applySettings();
        const open = unlocked(this.stats, rules.STAGES.length);
        this.stage = Math.min(this.stage ?? rules.normalizeStage(this.settings.stage), open - 1);
        $('stage-name').textContent = `${this.stage + 1}/${rules.STAGES.length} ${rules.STAGES[this.stage].name}`;
        $('stage-prev').disabled = this.stage <= 0;
        $('stage-next').disabled = this.stage >= open - 1;
        $('record').textContent = bestText(this.stats, this.level, this.stage);
    }

    newOptions() { return { stage: this.stage }; }
    modeLabel(state) { return `${rules.LEVEL_LABELS[state.level]}・面${state.stage + 1} ${rules.STAGES[state.stage].name}`; }
    animating() { return this.state?.phase === 'play' && this.state.started; }
    // 「この面をもう一度」「次の面」は、遊んでいる回の難しさで（続きからは、タイトルの選択と違うことがある）
    entered() {
        this.level = this.state.level;
        this.stage = this.state.stage;
    }
    recordResult(state) { return recordGame(this.stats, state.level, { stage: state.stage, ...rules.outcomeOf(state) }); }
    bestLine(state) { return bestText(this.stats, state.level, state.stage); }

    release() {
        this.held.clear();
        this.showHeld();
        if (this.state?.input) rules.applyCommand(this.state, { type: 'input', bits: 0 });
    }

    showHeld() {
        const bits = [...this.held.values()].reduce((a, b) => a | b, 0);
        document.querySelectorAll('[data-input]').forEach(b => b.classList.toggle('held', Boolean(bits & Number(b.dataset.input))));
        return bits;
    }

    send() {
        const bits = this.showHeld();
        if (!this.playing()) return;
        if (rules.applyCommand(this.state, { type: 'input', bits }, (e) => this.onEvent(e))) {
            this.startLoop();
            this.render();
        }
    }

    bindControls() {
        for (const button of document.querySelectorAll('[data-input]')) {
            button.addEventListener('pointerdown', (e) => {
                if (e.button > 0 || !this.playing()) return;
                e.preventDefault();
                try { button.setPointerCapture(e.pointerId); } catch { /* 取れなくても遊べる */ }
                this.held.set(e.pointerId, Number(button.dataset.input));
                this.send();
            });
            const up = (e) => { if (this.held.delete(e.pointerId)) this.send(); };
            button.addEventListener('pointerup', up);
            button.addEventListener('pointercancel', up);
            button.addEventListener('lostpointercapture', up);
        }
    }

    tick() {
        rules.step(this.state, (e) => this.onEvent(e));
        if (this.state.frame % (rules.FPS * 2) === 0) this.persist();
    }

    onEvent(event) {
        switch (event.type) {
            case 'start': music.play('select'); break;
            case 'empty':
                this.toast('燃料がなくなりました');
                music.play('error');
                break;
            case 'over': {
                const line = event.landed ? `着陸成功。燃料 ${rules.fuelPercent(this.state)}% を残した` : `墜落（${this.state.why}）`;
                this.addLog(line);
                $('say').textContent = line;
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
        const ctx = this.state && boardContext(this.canvas, W);
        if (ctx) draw(ctx, this.state);
    }

    updateHud() {
        const state = this.state;
        if (!state) return;
        this.setText('score', `面${state.stage + 1} ${rules.STAGES[state.stage].name}`);
        this.setText('status', `${rules.LEVEL_LABELS[state.level]}・燃料 ${rules.fuelPercent(state)}%`);
    }

    result(state) {
        $('next-stage').hidden = !state.landed || state.stage >= rules.STAGES.length - 1;
        $('again').textContent = 'この面をもう一度';
        return {
            title: state.landed ? (state.stage >= rules.STAGES.length - 1 ? '全面の最後に着陸！' : '着陸成功！') : '墜落',
            main: state.landed ? `燃料 ${rules.fuelPercent(state)}%` : state.why,
            rows: [...rules.touchdownRows(state), ['かかった時間', `${Math.round(state.frame / rules.FPS)} 秒`]]
        };
    }

    drawTitleArt() {
        const ctx = artContext($('title-art'), W, 260);
        if (!ctx) return;
        const state = rules.createGame({ stage: 3 });
        Object.assign(state, { started: true, x: 182, y: 380, a: 0.12, input: 4 });
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, W, 260);
        ctx.clip();
        ctx.translate(0, -240);
        draw(ctx, state);
        ctx.restore();
    }
}
