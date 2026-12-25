/**
 * 玉ころがしの画面：盤と、その下の傾けるための場所（指で引いた向きに盤が傾く。指を離すと平らに戻る）
 * 盤の上で引いても傾くが、下の場所を使えば指が玉を隠さない。端末の傾きの検出は使わない
 */

import * as rules from './game.js';
import Shell, { $, fitCanvas, boardContext, artContext } from './shell.js';
import { drawBoard, drawBall, fallShrink } from './render.js';
import { music } from './music.js';

const PULL = 52; // この長さ（px）引くと、傾きが最大

export default class UI extends Shell {
    constructor() {
        super(rules);
        this.counts = true;
        this.drag = null;
        this.drawn = '';
        for (const area of [$('field'), $('pad')]) {
            area.addEventListener('pointerdown', (e) => this.grab(e));
            area.addEventListener('pointermove', (e) => this.pull(e));
            area.addEventListener('pointerup', (e) => this.letGo(e));
            area.addEventListener('pointercancel', (e) => this.letGo(e));
        }
        // 読み上げなどで引けないとき：向きのボタンを押すと、その向きに少しの間傾く
        document.querySelectorAll('[data-nudge]').forEach(button => button.addEventListener('click', (e) => {
            if (e.detail !== 0) return;
            const [x, y] = button.dataset.nudge.split(',').map(Number);
            this.tilt(x * 4, y * 4);
            clearTimeout(this.nudgeTimer);
            this.nudgeTimer = setTimeout(() => this.tilt(0, 0), 300);
        }));
        this.bind();
    }

    entered() {
        this.drawn = '';
        this.shownStage = this.state.stage;
        this.announce();
    }

    release() {
        this.drag = null;
        clearTimeout(this.nudgeTimer);
        // 一時停止で呼ばれても、盤は平らに戻す
        if (this.state) rules.applyCommand(this.state, { type: 'tilt', x: 0, y: 0 });
        this.knob(0, 0);
    }

    grab(e) {
        if (e.button > 0 || this.drag || !this.playing()) return;
        e.preventDefault();
        this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
        try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* 捕まえられなくても動かせる */ }
    }

    pull(e) {
        if (!this.drag || e.pointerId !== this.drag.id) return;
        const dx = e.clientX - this.drag.x;
        const dy = e.clientY - this.drag.y;
        const length = Math.hypot(dx, dy);
        const scale = length > PULL ? PULL / length : 1;
        this.knob(dx * scale, dy * scale);
        this.tilt(Math.round(dx * scale / PULL * rules.TILT_MAX), Math.round(dy * scale / PULL * rules.TILT_MAX));
    }

    letGo(e) {
        if (!this.drag || e.pointerId !== this.drag.id) return;
        this.drag = null;
        this.tilt(0, 0);
        this.knob(0, 0);
    }

    tilt(x, y) {
        if (!this.state || this.state.phase !== 'play' || this.paused) return;
        rules.applyCommand(this.state, { type: 'tilt', x, y });
    }

    knob(x, y) {
        $('knob').style.transform = `translate(${x}px, ${y}px)`;
    }

    tick() {
        rules.step(this.state, (e) => this.onEvent(e));
        if (this.state.frame % (rules.FPS * 2) === 0) this.persist();
    }

    onEvent(event) {
        if (event.type === 'bump') music.play('place', { volume: 0.25 });
        else if (event.type === 'fall') {
            music.play('error', { volume: 0.7 });
            this.toast('穴に落ちた！ 旗から');
            this.addLog(`${this.state.stage + 1}面で穴に落ちた`);
        } else if (event.type === 'flag') {
            music.play('gain', { volume: 0.7 });
            this.toast('旗に着いた');
            this.addLog(`${this.state.stage + 1}面の旗に着いた`);
        } else if (event.type === 'clear') {
            music.play('gain');
            this.toast(`${event.stage + 1}面クリア！`);
            this.addLog(`${event.stage + 1}面をクリアした`);
        }
    }

    announce() {
        $('board').setAttribute('aria-label', `${this.state.stage + 1}面の盤。灰色の玉を、穴をよけて緑のゴールへ転がします`);
    }

    resize() {
        this.scale = fitCanvas($('board'), $('field'), rules.WIDTH, rules.HEIGHT);
        this.drawn = '';
        this.render();
    }

    render() {
        const state = this.state;
        if (!state) return;
        const canvas = $('board');
        const reduce = this.reduceMotion.matches;
        canvas.style.transform = reduce ? '' : `perspective(700px) rotateX(${-state.ty * 0.8}deg) rotateY(${state.tx * 0.8}deg)`;
        const shrink = fallShrink(state, reduce);
        const key = `${state.stage}|${state.ball.x.toFixed(3)}|${state.ball.y.toFixed(3)}|${shrink.toFixed(2)}`;
        if (key === this.drawn) return;
        const ctx = boardContext(canvas, rules.WIDTH);
        if (!ctx) return;
        this.drawn = key;
        drawBoard(ctx, rules.boardOf(state.level, state.stage));
        drawBall(ctx, state.ball.x, state.ball.y, shrink);
    }

    updateHud() {
        const state = this.state;
        if (!state) return;
        if (this.shownStage !== state.stage) {
            this.shownStage = state.stage;
            this.announce();
        }
        this.setText('score', `${state.stage + 1} / ${rules.STAGES} 面`);
        this.setText('status', `${Math.floor((state.frame - state.stageStart) / rules.FPS)}秒・落ちた ${state.falls} 回`);
    }

    result(state) {
        return {
            title: '全部の面をクリア！',
            main: `${state.score} 点`,
            rows: [['時間', `${Math.floor(state.frame / rules.FPS)}秒`], ['落ちた回数', `${state.falls}`]]
        };
    }

    // ---------- オンライン（同じ面で得点を競う） ----------
    // 土台（shell.js）の動きを、対戦の間だけ切り替える。this.race は solo-race-kit の SoloRaceSession、this.onlineLeave は online.js が渡す

    beginOnline(state, race) {
        this.race = race;
        this.sent = null;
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

    // 対戦中の「ホーム」は、確認してから部屋を出る
    showTitle() {
        if (this.race && this.onlineLeave) this.onlineLeave();
        else super.showTitle();
    }

    // ひとりの途中の保存には残さない（対戦の記録は race が持つ）
    persist() {
        if (this.race) this.race.save();
        else super.persist();
    }

    // ひとりの記録・成績の送信・結果の窓は使わない（順位は online.js が出す）
    record() {
        if (!this.race) super.record();
    }

    finish() {
        if (this.race) this.toast('ほかの人を待っています');
        else super.finish();
    }

    // オンラインは止められない
    holdGame() {
        if (!this.race) return super.holdGame();
        this.release();
        this.race.save();
        return false;
    }

    playing() {
        return super.playing() && (!this.race || this.race.canPlay());
    }

    frame(now) {
        if (!this.race) return super.frame(now);
        const state = this.state;
        // 始まる前と時間切れは、進めない
        if (state?.phase === 'play' && !this.race.canPlay()) {
            this.last = now;
            return true;
        }
        const more = super.frame(now);
        this.report();
        return more;
    }

    // 進んだことを知らせる（記録を送る・保存する）
    report() {
        const state = this.state;
        if (!this.race || !state || state.frame === this.sent) return;
        this.sent = state.frame;
        this.race.changed();
    }

    drawTitleArt() {
        const ctx = artContext($('title-art'), 9, 4);
        if (!ctx) return;
        drawBoard(ctx, ['.........', '..#..o...', '..#...#.G', 'o.....#..']);
        drawBall(ctx, 1.2, 1.4);
    }
}
