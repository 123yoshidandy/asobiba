/**
 * ピン落としの画面：面の選び・盤をなぞって向きを決める・ボタンで少しずつ直して撃つ
 * なぞって指を離しても撃たない（撃つのは「撃つ」ボタン）
 */

import { STAGES, W, H, LAUNCH, createGame, applyCommand, restore, targetsLeft, canShoot, guidePoints, normalizeStage, clampAim } from './game.js';
import Shell, { $, LEVELS } from './shell.js';
import { drawField } from './render.js';
import { load, save } from './storage.js';
import { formatScore } from './stats.js';
import { music } from './music.js';

const EFFECT_AGE = 20;
const REPEAT_WAIT = 350;
const REPEAT_EVERY = 70;

export default class UI extends Shell {
    constructor() {
        super(W, H);
        const saved = load('progress');
        // 難しさごとの、遊べるいちばん先の面
        this.progress = Object.fromEntries(LEVELS.map(level => [level, normalizeStage(saved?.[level])]));
        this.stage = this.progress[this.level];
        this.effects = [];
        this.aim = 0;
        $('stage-prev').addEventListener('click', () => this.pickStage(-1));
        $('stage-next').addEventListener('click', () => this.pickStage(1));
        $('next-stage').addEventListener('click', () => {
            this.stage = normalizeStage(this.state.stage + 1);
            $('result').close();
            this.startGame();
        });
        $('shoot').addEventListener('click', () => this.shoot());
        this.bindNudge($('aim-left'), -1);
        this.bindNudge($('aim-right'), 1);
    }

    // 向きを少しずつ直す。押し続けると、続けて動く
    bindNudge(button, step) {
        const stop = () => { clearTimeout(this.repeatTimer); clearInterval(this.repeater); };
        button.addEventListener('pointerdown', (e) => {
            e.preventDefault();
            stop();
            this.setAim(this.aim + step);
            this.repeatTimer = setTimeout(() => { this.repeater = setInterval(() => this.setAim(this.aim + step), REPEAT_EVERY); }, REPEAT_WAIT);
        });
        for (const type of ['pointerup', 'pointercancel', 'pointerleave']) button.addEventListener(type, stop);
        button.addEventListener('click', (e) => { if (e.detail === 0) this.setAim(this.aim + step); });
        this.stoppers = [...(this.stoppers ?? []), stop];
    }

    setAim(aim) {
        if (!this.playing() || !canShoot(this.state)) return;
        this.aim = clampAim(aim);
        this.state.aim = this.aim;
        this.render();
    }

    shoot() {
        if (!this.playing() || !applyCommand(this.state, { type: 'shoot', aim: this.aim })) return;
        music.play('select');
        this.persist();
        this.updateHud();
        this.startLoop();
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

    savedGame() { return restore(load('save')); }
    resumeLabel(saved) { return `続きから（${saved.stage} 面）`; }
    // startedAt は記録の id（面の形は決まっているので、途中の保存にも残す）
    // 「もう一度」「次の面」は、今の回と同じ難しさ（続きからは、タイトルの選択と違うことがある）
    newGame() { return { ...createGame(this.stage, this.state?.level ?? this.level), startedAt: Date.now() }; }

    enter(state) {
        this.stage = state.stage;
        this.aim = state.aim;
        this.effects = [];
        super.enter(state);
    }

    // 撃つ前は、盤の上を触っているときのほかは動くものがない
    animating() {
        return Boolean(this.state && (this.state.ball || this.effects.length));
    }

    afterStep() {
        for (const e of this.effects) e.age++;
        this.effects = this.effects.filter(e => e.age < EFFECT_AGE);
        const flying = Boolean(this.state.ball);
        if (this.wasFlying && !flying) this.persist();
        this.wasFlying = flying;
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
            rows: [['面', `${state.stage} / ${STAGES}`], ['撃った玉', `${state.used}`], ['残った的', `${targetsLeft(state)}`]]
        };
    }

    draw(ctx, state) {
        drawField(ctx, state, {
            aim: this.aim,
            guide: canShoot(state) ? guidePoints(state, this.aim) : [],
            effects: this.effects,
            reduce: this.reduceMotion.matches
        });
    }

    updateHud() {
        const state = this.state;
        if (!state) return;
        this.setText('score', `${formatScore(state.score)} 点`);
        this.setText('stage', `${state.stage} 面`);
        this.setText('balls', `玉 ${state.balls}・的 ${targetsLeft(state)}`);
        const ready = canShoot(state);
        $('shoot').disabled = !ready;
    }

    onEvent(event) {
        switch (event.type) {
            case 'target':
            case 'peg':
                this.effects.push({ x: event.x, y: event.y, target: event.type === 'target', age: 0 });
                music.play(event.type === 'target' ? 'gain' : 'place', { volume: event.type === 'target' ? 0.6 : 0.4 });
                break;
            case 'extra':
                this.toast('たくさん当てた！ 玉が1つ戻る');
                this.addLog(`1発で${event.hits}本を消して、玉が戻った`);
                break;
            case 'clear':
                this.addLog('面をクリアした');
                break;
            default:
        }
    }

    releaseDrag() {
        this.drag = null;
        this.stoppers?.forEach(stop => stop());
    }

    onDown(event) {
        if (!this.state || !canShoot(this.state) || event.target !== this.canvas) return;
        super.onDown(event);
        if (this.drag) this.onMove(event);
    }

    // 指の場所へ向ける
    onMove(event) {
        if (!this.playing()) return;
        const point = this.toBoard(event);
        this.setAim(Math.atan2(point.x - LAUNCH.x, Math.max(0, point.y - LAUNCH.y)) * 360 / Math.PI);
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
        ctx.setTransform(ratio * width / W, 0, 0, ratio * width / W, 0, 0);
        const sample = createGame(1, 'easy');
        drawField(ctx, sample, { aim: 70, guide: guidePoints(sample, 70) });
    }
}
