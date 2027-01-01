/**
 * ばねだまの画面：面の選び・指で引いて放す操作・盤の描画
 */

import { STAGES, createGame, applyCommand, restore, targetsLeft, canShoot, guidePoints, normalizeStage, PULL_MAX, PULL_MIN, BALL_BONUS, W, H } from './game.js';
import Shell, { $, LEVELS } from './shell.js';
import { drawField } from './render.js';
import { sceneNames, sceneHtml, drawScene, HELP_NUMBERS } from './help-pictures.js';
import { load, save } from './storage.js';
import { formatScore } from './stats.js';
import { music } from './music.js';

const EFFECT_AGE = 20;

export default class UI extends Shell {
    constructor() {
        super(W, H);
        const saved = load('progress');
        // 難しさごとの、遊べるいちばん先の面
        this.progress = Object.fromEntries(LEVELS.map(level => [level, normalizeStage(saved?.[level])]));
        this.stage = this.progress[this.level];
        this.effects = [];
        this.pull = null;
        $('stage-prev').addEventListener('click', () => this.pickStage(-1));
        $('stage-next').addEventListener('click', () => this.pickStage(1));
        $('next-stage').addEventListener('click', () => {
            this.stage = normalizeStage(this.state.stage + 1);
            $('result').close();
            this.startGame();
        });
    }

    pickStage(step) {
        this.stage = Math.max(1, Math.min(this.progress[this.level], this.stage + step));
        this.titleChanged();
    }

    titleChanged() {
        this.stage = Math.min(this.stage ?? 1, this.progress?.[this.level] ?? 1);
        if (!this.progress) return;
        $('stage-name').textContent = `${this.stage} 面 / ${STAGES}`;
        $('stage-prev').disabled = this.stage <= 1;
        $('stage-next').disabled = this.stage >= this.progress[this.level];
    }

    setLevel(level) {
        super.setLevel(level);
        this.stage = this.progress[this.level];
        this.titleChanged();
    }

    renderHelp() {
        for (const el of $('help').querySelectorAll('[data-pic]')) {
            const name = el.dataset.pic;
            if (!sceneNames.includes(name)) continue;
            el.classList.add('pic');
            el.innerHTML = sceneHtml(name);
            const ctx = el.querySelector('canvas').getContext('2d');
            if (!ctx) continue;
            ctx.scale(2, 2);
            drawScene(name, ctx);
        }
        for (const el of $('help').querySelectorAll('[data-num]')) el.textContent = HELP_NUMBERS[el.dataset.num];
    }

    savedGame() { return restore(load('save')); }
    resumeLabel(saved) { return `続きから（${saved.stage} 面）`; }
    // startedAt は記録の id（面の形は決まっていてシードがないので、途中の保存にも残す）
    newGame() { return { ...createGame(this.stage, this.level), startedAt: Date.now() }; }

    enter(state) {
        // 「もう一度」「次の面」は、遊んでいる回の難しさで（続きからは、タイトルの選択と違うことがある）
        this.level = state.level;
        this.stage = state.stage;
        this.effects = [];
        this.pull = null;
        this.wasBusy = false;
        super.enter(state);
    }

    animating() {
        const state = this.state;
        if (!state) return false;
        return Boolean(state.ball || state.moving || this.effects.length);
    }

    afterStep() {
        for (const e of this.effects) e.age++;
        this.effects = this.effects.filter(e => e.age < EFFECT_AGE);
        const busy = Boolean(this.state.ball || this.state.moving);
        if (this.wasBusy && !busy) this.persist();
        this.wasBusy = busy;
    }

    record() {
        if (this.outcome) return;
        const state = this.state;
        if (state.phase === 'clear') {
            this.progress[state.level] = Math.max(this.progress[state.level], normalizeStage(Math.min(STAGES, state.stage + 1)));
            // ほかのタブで先へ進んだ分を戻さないように、書く直前に読み直して大きいほうを残す
            const saved = load('progress');
            LEVELS.forEach(level => { this.progress[level] = Math.max(this.progress[level], normalizeStage(saved?.[level])); });
            save('progress', this.progress);
        }
        super.record();
    }

    result(state) {
        const clear = state.phase === 'clear';
        $('next-stage').hidden = !clear || state.stage >= STAGES;
        $('again').className = `btn ${clear && state.stage < STAGES ? 'secondary' : 'primary'}`;
        return {
            title: clear ? (state.stage >= STAGES ? '全部の面をクリア！' : '面クリア！') : '玉がなくなりました',
            rows: [['面', `${state.stage} / ${STAGES}`], ['使った玉', `${state.used}`],
                clear ? ['残った玉', `${state.balls}（+${formatScore(state.balls * BALL_BONUS)}点）`] : ['残った的', `${targetsLeft(state)}`]]
        };
    }

    draw(ctx, state) {
        const pull = this.pull;
        drawField(ctx, state, {
            pull,
            guide: pull ? guidePoints(state, pull.dx, pull.dy) : [],
            effects: this.effects,
            sub: canShoot(state) && !state.used ? '指で左下へ引いて、放す' : ''
        });
    }

    updateHud() {
        const state = this.state;
        if (!state) return;
        this.setText('score', formatScore(state.score));
        this.setText('stage', `${state.stage} 面`);
        this.setText('balls', `玉 ${state.balls}`);
    }

    onEvent(event) {
        switch (event.type) {
            case 'target':
                this.effects.push({ x: event.x, y: event.y, age: 0, size: 1.6 });
                music.play('gain', { volume: 0.6 });
                this.addLog('的を倒した');
                break;
            case 'break':
                this.effects.push({ x: event.x, y: event.y, age: 0, size: 0.8 });
                music.play('capture', { volume: 0.4 });
                break;
            case 'blast':
                this.effects.push({ x: event.x, y: event.y, age: 0, size: 3 });
                music.play('pay');
                break;
            case 'bounce':
            case 'crack':
                music.play('place', { volume: 0.4 });
                break;
            case 'clear':
                this.addLog('面をクリアした');
                break;
            default:
        }
    }

    releaseDrag() {
        this.drag = null;
        this.pull = null;
    }

    onDown(event) {
        if (!this.state || !canShoot(this.state)) return;
        super.onDown(event);
    }

    onMove(event) {
        if (!this.playing()) return;
        let dx = (event.clientX - this.drag.x) / this.scale;
        let dy = (event.clientY - this.drag.y) / this.scale;
        const length = Math.sqrt(dx * dx + dy * dy);
        if (length > PULL_MAX) {
            dx *= PULL_MAX / length;
            dy *= PULL_MAX / length;
        }
        this.pull = length >= PULL_MIN ? { dx: Math.round(dx), dy: Math.round(dy) } : null;
        this.render();
    }

    onUp() {
        const pull = this.pull;
        this.releaseDrag();
        if (pull && this.playing() && applyCommand(this.state, { type: 'shoot', ...pull })) {
            music.play('select');
            this.persist();
            this.updateHud();
            this.startLoop();
        }
        this.render();
    }

    drawTitleArt() {
        const canvas = $('title-art');
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        const [width, height] = [240, 150];
        canvas.width = width * ratio;
        canvas.height = height * ratio;
        canvas.style.width = `${width}px`;
        canvas.style.height = `${height}px`;
        ctx.setTransform(ratio * width / W, 0, 0, ratio * width / W, 0, -(H - height * W / width) * ratio * width / W);
        drawField(ctx, createGame(3), { pull: { dx: -60, dy: 45 } });
    }
}
