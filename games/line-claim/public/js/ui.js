/**
 * 陣取りラインの画面：盤と、その下の向きのボタン。盤や下の場所で指を滑らせても向きが変わる
 * 指を離さずに続けて滑らせると、何度でも曲がれる
 */

import * as rules from './game.js';
import Shell, { $, fitCanvas, boardContext, artContext } from './shell.js';
import { drawState, drawGrid, drawBall, drawPlayer, CELL, WIDTH, HEIGHT } from './render.js';
import { music } from './music.js';

const SWIPE = 14; // この長さ（px）滑らせると、向きが変わる
const SAVE_EVERY = rules.FPS * 2;

export default class UI extends Shell {
    constructor() {
        super(rules);
        this.counts = true;
        this.drag = null;
        for (const area of [$('field'), $('pad')]) {
            area.addEventListener('pointerdown', (e) => this.grab(e));
            area.addEventListener('pointermove', (e) => this.slide(e));
            area.addEventListener('pointerup', (e) => this.letGo(e));
            area.addEventListener('pointercancel', (e) => this.letGo(e));
        }
        document.querySelectorAll('[data-dir]').forEach(button => {
            // 触れた瞬間に曲がる。読み上げなどの操作（detail が 0 の click）でも曲がる
            button.addEventListener('pointerdown', (e) => {
                e.stopPropagation();
                e.preventDefault();
                this.turn(Number(button.dataset.dir));
            });
            button.addEventListener('click', (e) => { if (e.detail === 0) this.turn(Number(button.dataset.dir)); });
        });
        this.bind();
    }

    entered() {
        this.announce();
    }

    release() {
        this.drag = null;
    }

    grab(e) {
        if (e.button > 0 || this.drag || !this.playing()) return;
        e.preventDefault();
        this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
        try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* 捕まえられなくても動かせる */ }
    }

    slide(e) {
        if (!this.drag || e.pointerId !== this.drag.id) return;
        const dx = e.clientX - this.drag.x;
        const dy = e.clientY - this.drag.y;
        if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE) return;
        this.turn(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 2 : 4) : (dy > 0 ? 3 : 1));
        this.drag.x = e.clientX;
        this.drag.y = e.clientY;
    }

    letGo(e) {
        if (this.drag?.id === e.pointerId) this.drag = null;
    }

    turn(dir) {
        if (!this.playing()) return;
        rules.applyCommand(this.state, { type: 'turn', dir });
    }

    tick() {
        rules.step(this.state, (e) => this.onEvent(e));
        if (this.state.frame % SAVE_EVERY === 0) this.persist();
    }

    onEvent(event) {
        if (event.type === 'start') music.play('select', { volume: 0.5 });
        else if (event.type === 'claim') {
            music.play('gain', { volume: 0.6 });
            this.toast(`+${event.points} 点`);
            this.addLog(`${event.gained}マスを取った`);
            this.persist();
        } else if (event.type === 'miss') {
            music.play('error', { volume: 0.7 });
            const why = event.reason === 'self' ? '自分の線に触れた' : event.reason === 'walker' ? '陸を回る敵に触れた' : '線を切られた';
            this.lastMiss = { state: this.state, why };
            this.toast(`${why}！`);
            this.addLog(why);
            this.persist();
        } else if (event.type === 'clear') {
            music.play('pay');
            this.addLog(`${event.stage}面を${event.percent}%でクリアした`);
        } else if (event.type === 'stage') {
            this.announce();
        }
    }

    announce() {
        $('board').setAttribute('aria-label', `${this.state.stage}面の盤。敵に線を切られないように、空き地を囲んで取ります`);
    }

    resize() {
        fitCanvas($('board'), $('field'), WIDTH, HEIGHT);
        this.render();
    }

    render() {
        const state = this.state;
        if (!state) return;
        const ctx = boardContext($('board'), WIDTH);
        if (!ctx) return;
        drawState(ctx, state, { flash: state.waiting === 'miss' && !this.reduceMotion.matches });
    }

    updateHud() {
        const state = this.state;
        if (!state) return;
        this.setText('score', `${rules.percentOf(state)}% / ${rules.RULES[state.level].goal}%`);
        this.setText('status', `${state.stage}面・残り${state.lives}・${state.score}点`);
    }

    result(state) {
        const won = state.phase === 'won';
        return {
            title: won ? '全部の面をクリア！' : 'ゲーム終了',
            main: `${state.score} 点`,
            rows: [['着いた面', `${state.stage} / ${rules.STAGES}`], ['取った割合', `${rules.percentOf(state)}%`],
                ...(!won && this.lastMiss?.state === state ? [['最後のミス', this.lastMiss.why]] : [])]
        };
    }

    // ---------- オンライン（同じ敵の出かたで得点を競う） ----------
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
        const ctx = artContext($('title-art'), 24 * CELL, 11 * CELL);
        if (!ctx) return;
        const grid = Array.from({ length: 24 * 11 }, (_, i) => {
            const x = i % 24;
            const y = Math.floor(i / 24);
            if (x < 2 || x > 21 || y < 2 || y > 8 || (x < 8 && y > 4)) return rules.LAND;
            return (x === 14 && y >= 4) || (y === 4 && x >= 8 && x < 14) ? rules.TRAIL : rules.EMPTY;
        });
        drawGrid(ctx, grid, 24, 11);
        drawBall(ctx, 190, 35);
        drawBall(ctx, 100, 30);
        drawPlayer(ctx, 145, 85);
    }
}
