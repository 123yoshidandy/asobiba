/**
 * 見下ろしレースの画面：コースと、その下の運転のボタン（左・ブレーキ・右）。車は自分で加速する
 * ボタンの帯は、指の横の位置で左・ブレーキ・右を決める（指をすべらせて切り替えられる。2本の指で同時にも押せる）
 */

import * as rules from './game.js';
import Shell, { $, artContext } from './shell.js';
import { drawRace, drawRoad, drawCar, radOf, CAR_COLORS } from './render.js';
import { recordGame, bestText } from './stats.js';
import { music } from './music.js';

export default class UI extends Shell {
    constructor() {
        super(rules);
        this.counts = true;
        this.course = rules.normalizeCourse(this.settings.course);
        this.pointers = new Map();
        this.camera = 0;
        const pad = $('pad');
        pad.addEventListener('pointerdown', (e) => this.grab(e));
        pad.addEventListener('pointermove', (e) => this.slide(e));
        for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) pad.addEventListener(type, (e) => this.letGo(e));
        // 読み上げなどで押し続けられないとき：少しの間だけ効く
        pad.querySelectorAll('[data-zone]').forEach(button => button.addEventListener('click', (e) => {
            if (e.detail !== 0) return;
            this.pointers.set('button', button.dataset.zone);
            this.drive();
            clearTimeout(this.buttonTimer);
            this.buttonTimer = setTimeout(() => { this.pointers.delete('button'); this.drive(); }, 300);
        }));
        document.querySelectorAll('.course-btn').forEach(b => b.addEventListener('click', () => {
            this.course = rules.normalizeCourse(b.dataset.course);
            this.saveSettings({ course: this.course });
            this.applySettings();
            this.drawTitleArt();
        }));
        this.bind();
    }

    // ---------- 設定と記録 ----------

    applyOptions() {
        document.querySelectorAll('.course-btn').forEach(b => b.setAttribute('aria-checked', String(b.dataset.course === this.course)));
    }

    // 「もう一度」は、今の回と同じコース
    newOptions() { return { course: this.state?.course ?? this.course }; }

    modeLabel(state) { return `${rules.courseName(state.course)}・${rules.LEVEL_LABELS[state.level]}`; }

    recordResult(state) { return recordGame(this.stats, state.course, rules.outcomeOf(state)); }

    recordText() { return bestText(this.stats, this.state?.course ?? this.course); }

    result(state) {
        const me = state.cars[0];
        const rows = [['ベストの周', me.bestLap ? rules.timeText(me.bestLap) : '—'], ['コース', rules.courseName(state.course)]];
        return {
            title: me.finish ? `${state.place}位でゴール！` : '時間切れ',
            main: me.finish ? rules.timeText(me.finish) : `${Math.max(0, me.lap)}周`,
            rows
        };
    }

    // ---------- 運転 ----------

    // 数えの途中で抜けると数字が残るので、対局の画面に入るときに消す（オンラインは数え直さない）
    resetCount() { this.showCount(); }

    entered() {
        this.camera = radOf(this.state.cars[0].dir);
        this.wrong = 0;
        // 始めるときは、3つ数えてから（オンラインは帯の数えに任せる）
        if (!this.race && this.state.frame === 0) this.startCount();
    }

    release() {
        this.pointers.clear();
        clearTimeout(this.buttonTimer);
        if (this.state) rules.applyCommand(this.state, { type: 'drive', steer: 0, brake: false });
        this.paintPad(0, false);
    }

    zoneOf(e) {
        const rect = $('pad').getBoundingClientRect();
        const at = (e.clientX - rect.left) / (rect.width || 1);
        return at < 0.37 ? 'left' : at > 0.63 ? 'right' : 'brake';
    }

    grab(e) {
        if (e.button > 0 || !this.state) return;
        e.preventDefault();
        this.pointers.set(e.pointerId, this.zoneOf(e));
        try { $('pad').setPointerCapture(e.pointerId); } catch { /* 捕まえられなくても運転できる */ }
        this.drive();
    }

    slide(e) {
        if (!this.pointers.has(e.pointerId)) return;
        this.pointers.set(e.pointerId, this.zoneOf(e));
        this.drive();
    }

    letGo(e) {
        if (!this.pointers.delete(e.pointerId)) return;
        this.drive();
    }

    drive() {
        const zones = [...this.pointers.values()];
        const steer = (zones.includes('right') ? 1 : 0) - (zones.includes('left') ? 1 : 0);
        const brake = zones.includes('brake');
        this.paintPad(steer, brake);
        if (!this.state || this.state.phase !== 'play' || this.paused || (this.race && !this.race.canPlay())) return;
        rules.applyCommand(this.state, { type: 'drive', steer, brake });
    }

    paintPad(steer, brake) {
        const on = { left: steer < 0, right: steer > 0, brake };
        document.querySelectorAll('[data-zone]').forEach(b => b.classList.toggle('held', on[b.dataset.zone]));
    }

    // ---------- 進行と表示 ----------

    tick() {
        // 数えの間から押していた指を、走り出しで効かせる
        if (this.pointers.size) this.drive();
        rules.step(this.state, (e) => this.onEvent(e));
        this.checkWrongWay();
        if (this.state.frame % (rules.FPS * 2) === 0) this.persist();
    }

    checkWrongWay() {
        const car = this.state.cars[0];
        const [tx, ty] = rules.courseOf(this.state.course).tangents[car.seg];
        this.wrong = car.vx * tx + car.vy * ty < -5 ? this.wrong + 1 : 0;
        if (this.wrong === rules.FPS) this.toast('逆向きに走っています');
    }

    onEvent(event) {
        if (event.type === 'bump') music.play('place', { volume: 0.4 });
        else if (event.type === 'lap') {
            music.play('gain', { volume: 0.7 });
            const left = rules.LAPS - event.lap;
            this.toast(left === 1 ? `最後の1周！ ${rules.timeText(event.time)}` : `${event.lap}周 ${rules.timeText(event.time)}`);
            this.addLog(`${event.lap}周目 ${rules.timeText(event.time)}`);
        }
    }

    resize() {
        const canvas = $('board');
        const rect = $('field').getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const width = Math.floor(rect.width - 2);
        const height = Math.floor(rect.height - 2);
        canvas.style.width = `${width}px`;
        canvas.style.height = `${height}px`;
        canvas.width = width * dpr;
        canvas.height = height * dpr;
        this.render();
    }

    render() {
        const state = this.state;
        if (!state) return;
        const ctx = $('board').getContext('2d');
        if (!ctx) return;
        const target = radOf(state.cars[0].dir);
        const diff = Math.atan2(Math.sin(target - this.camera), Math.cos(target - this.camera));
        this.camera += this.reduceMotion.matches ? diff : diff * 0.14;
        drawRace(ctx, $('board').width, $('board').height, state, this.camera);
    }

    updateHud() {
        const state = this.state;
        if (!state) return;
        const car = state.cars[0];
        const lap = Math.min(rules.LAPS, Math.max(1, car.lap + 1));
        const place = state.rivals ? `・${state.place || rules.placeOf(state)}位` : '';
        this.setText('score', `${lap} / ${rules.LAPS} 周${place}`);
        this.setText('status', rules.timeText(state.frame));
    }

    // ---------- オンライン（同じコースのタイムを競う） ----------
    // 土台（shell.js）の動きを、対戦の間だけ切り替える。this.race は solo-race-kit の SoloRaceSession、this.onlineLeave は online.js が渡す

    beginOnline(state, race) {
        this.race = race;
        this.sent = null;
        // 帯が出るとコースの場所が変わるので、大きさを合わせ直す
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

    showTitle() {
        if (this.race && this.onlineLeave) this.onlineLeave();
        else super.showTitle();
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

    playing() {
        return super.playing() && (!this.race || this.race.canPlay());
    }

    frame(now) {
        if (!this.race) return super.frame(now);
        const state = this.state;
        if (state?.phase === 'play' && !this.race.canPlay()) {
            this.last = now;
            return true;
        }
        const more = super.frame(now);
        this.report();
        return more;
    }

    report() {
        const state = this.state;
        if (!this.race || !state || state.frame === this.sent) return;
        this.sent = state.frame;
        this.race.changed();
    }

    drawTitleArt() {
        const ctx = artContext($('title-art'), 200, 100);
        if (!ctx) return;
        const course = rules.courseOf(this.course);
        const xs = course.line.map(p => p[0]);
        const ys = course.line.map(p => p[1]);
        const k = Math.min(180 / (Math.max(...xs) - Math.min(...xs) + 24), 92 / (Math.max(...ys) - Math.min(...ys) + 24));
        ctx.fillStyle = '#3f7d3a';
        ctx.fillRect(0, 0, 200, 100);
        ctx.save();
        ctx.translate(100, 50);
        ctx.scale(k, k);
        ctx.translate(-(Math.max(...xs) + Math.min(...xs)) / 2, -(Math.max(...ys) + Math.min(...ys)) / 2);
        drawRoad(ctx, course);
        [0, 14, 28].forEach((i, n) => {
            const [x, y] = course.line[i];
            const [tx, ty] = course.tangents[i];
            ctx.save();
            ctx.translate(x, y);
            ctx.scale(3, 3);
            drawCar(ctx, 0, 0, Math.atan2(ty, tx), CAR_COLORS[n]);
            ctx.restore();
        });
        ctx.restore();
    }
}
