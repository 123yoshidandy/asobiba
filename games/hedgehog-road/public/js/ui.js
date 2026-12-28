/**
 * はりねずみの帰り道の画面：押す・なぞる・十字ボタンの操作と、盤の描画
 */

import { FPS, STAGES, createGame, applyCommand, restore } from './game.js';
import { createSeed } from './random.js';
import Shell, { $ } from './shell.js';
import { drawField, WIDTH, HEIGHT, CELL } from './render.js';
import { sceneNames, sceneHtml, drawScene, HELP_NUMBERS } from './help-pictures.js';
import { load } from './storage.js';
import { formatScore } from './stats.js';
import { music } from './music.js';
import { initVibrate, vibrate, HIT, MISS } from './vibrate.js';

initVibrate('hedgehog-road.vibrate');

const SWIPE = 20;
const SPLASH_AGE = 40;
const DIR_NAMES = ['up', 'right', 'down', 'left'];

export default class UI extends Shell {
    constructor() {
        super(WIDTH, HEIGHT);
        this.counts = true;
        this.splash = null;
        document.querySelectorAll('.pad-btn').forEach(button => button.addEventListener('pointerdown', (e) => {
            e.preventDefault();
            this.move(DIR_NAMES.indexOf(button.dataset.dir));
        }));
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
    resumeLabel(saved) { return `続きから（${saved.stage} 本目）`; }
    // 「もう一度」「最初から」は、今の回と同じ難しさ（続きからは、タイトルの選択と違うことがある）
    newGame() { return createGame(createSeed(), this.state?.level ?? this.level); }

    enter(state) {
        this.splash = null;
        super.enter(state);
    }

    move(dir) {
        if (this.playing()) applyCommand(this.state, { type: 'move', dir });
    }

    // なぞった向きへ。動かさずに離したら前へ
    onMove(event) {
        if (this.drag.moved) return;
        const dx = event.clientX - this.drag.x;
        const dy = event.clientY - this.drag.y;
        if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE) return;
        this.drag.moved = true;
        this.move(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : (dy > 0 ? 2 : 0));
    }

    onUp() {
        if (!this.drag.moved) this.move(0);
        this.drag = null;
    }

    afterStep() {
        if (this.splash && ++this.splash.age >= SPLASH_AGE) this.splash = null;
        if (this.state.frame % 300 === 0) this.persist();
    }

    draw(ctx, state) {
        let banner = '';
        if (this.countLeft > 0) banner = String(Math.ceil(this.countLeft));
        else if (state.phase === 'play' && state.ready > 0 && !this.splash) banner = `${state.stage} 本目`;
        drawField(ctx, state, { banner, splash: this.splash });
    }

    updateHud() {
        const state = this.state;
        if (!state) return;
        this.setText('score', formatScore(state.score));
        this.setText('stage', `${state.stage} 本目`);
        this.setText('time', `${Math.ceil(state.time / FPS)} 秒`);
        this.setText('lives', `残り ${state.lives}`);
    }

    result(state) {
        return {
            title: state.phase === 'clear' ? '全部の道を帰り着いた！' : 'ゲームオーバー',
            rows: [['着いた道', `${state.phase === 'clear' ? STAGES : state.stage - 1} / ${STAGES}`], ['残り', `${state.lives}`],
                ...(state.phase !== 'clear' && this.lastMiss?.state === state ? [['最後のミス', this.lastMiss.why]] : [])]
        };
    }

    onEvent(event) {
        switch (event.type) {
            case 'hop':
                music.play('select', { volume: 0.4 });
                break;
            case 'lose':
                this.splash = { ...event, age: 0 };
                music.play('pay');
                vibrate(MISS);
                this.lastMiss = { state: this.state, why: { car: '車にぶつかった', water: '川に落ちた', away: '川で流された', time: '時間切れになった' }[event.cause] };
                this.addLog(this.lastMiss.why);
                this.persist();
                break;
            case 'stage':
                music.play('gain');
                vibrate(HIT);
                this.toast('巣に着いた');
                this.addLog(`${event.stage - 1} 本目を渡りきった`);
                this.persist();
                break;
            default:
        }
    }

    // ---------- オンライン（同じ道と川で得点を競う） ----------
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
        this.releaseDrag();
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
        if (!this.race || !state) return;
        const key = state.frame;
        if (key === this.sent) return;
        this.sent = key;
        this.race.changed();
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
        const k = ratio * width / WIDTH;
        ctx.setTransform(k, 0, 0, k, 0, -(CELL * 4 + 20) * k);
        const state = createGame(3);
        state.frame = 40;
        state.player.row = 5;
        drawField(ctx, state);
    }
}
