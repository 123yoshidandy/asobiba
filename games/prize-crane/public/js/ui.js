/**
 * 画面：「横へ」「奥へ」の2つのボタンを、押している間だけ腕が動く
 */

import * as rules from './game.js';
import Shell, { $, fitCanvas, boardContext, artContext } from './shell.js';
import { draw, drawSide, W, H, SIDE_W, SIDE_H } from './render.js';
import { music } from './music.js';

export default class UI extends Shell {
    constructor() {
        super(rules);
        this.canvas = $('board');
        this.side = $('side');
        this.bind();
        this.bindButton($('move-x'));
        this.bindButton($('move-y'));
        // ボタンの外で指を離しても、腕は止まる
        for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, (e) => { if (e.pointerId === this.pointer) this.letGo(); });
    }

    bindButton(button) {
        button.addEventListener('pointerdown', (e) => {
            if (e.button > 0 || this.pointer !== undefined) return;
            e.preventDefault();
            if (this.act('press')) this.pointer = e.pointerId;
        });
        // 読み上げ・スイッチの操作は、1回目で動き始めて、2回目で止まる
        button.addEventListener('click', (e) => { if (e.detail === 0) this.act(this.state?.held ? 'release' : 'press'); });
    }

    letGo() {
        this.pointer = undefined;
        this.act('release');
    }

    act(type) {
        if (!this.playing() || !rules.applyCommand(this.state, { type }, (e) => this.onEvent(e))) return false;
        this.render();
        this.updateHud();
        this.startLoop();
        return true;
    }

    // 一時停止・画面を離れたときは、腕を止める（離した扱いにはしない）
    release() {
        this.pointer = undefined;
        if (this.state?.held) rules.applyCommand(this.state, { type: 'stop' });
    }

    animating() { return Boolean(this.state) && rules.busy(this.state); }
    entered() { this.message(''); }
    resumed() { this.updateHud(); }
    tick() { rules.step(this.state, (e) => this.onEvent(e)); }

    message(text) {
        $('message').textContent = text;
        if (text) this.addLog(text);
    }

    onEvent(event) {
        const name = event.kind && rules.KINDS[event.kind].name;
        switch (event.type) {
            case 'coin': this.message(''); music.play('pay'); break;
            case 'drop': music.play('select'); break;
            case 'grab': music.play('place'); break;
            case 'heavy': this.message(`${name}は、重心から外れて持ち上がりません`); music.play('error'); break;
            case 'slip': this.message(`${name}が、重みで滑り落ちました`); music.play('cancel'); break;
            case 'got': this.message(`${name}を取った！ +${rules.KINDS[event.kind].points}点`); music.play('gain'); break;
            default:
        }
    }

    resize() {
        if ($('screen-game').hidden) return;
        fitCanvas(this.canvas, $('field'), W, H);
        fitCanvas(this.side, $('side-field'), SIDE_W, SIDE_H);
        this.render();
    }

    render() {
        if (!this.state) return;
        const ctx = boardContext(this.canvas, W);
        if (ctx) draw(ctx, this.state);
        const side = boardContext(this.side, SIDE_W);
        if (side) drawSide(side, this.state);
    }

    updateHud() {
        const state = this.state;
        if (!state) return;
        this.setText('score', `${state.score} 点`);
        this.setText('status', `コイン${state.coins}・目標${rules.RULES[state.level].target}点`);
        $('move-x').disabled = !['readyx', 'x'].includes(state.sub);
        $('move-y').disabled = !['readyy', 'y'].includes(state.sub);
        $('move-x').classList.toggle('held', state.held && state.sub === 'x');
        $('move-y').classList.toggle('held', state.held && state.sub === 'y');
    }

    result(state) {
        const { target, coins } = rules.RULES[state.level];
        return {
            title: state.score >= target ? '目標達成！' : '終了', main: `${state.score} 点`,
            rows: [['取った景品', `${state.got.length} 個`], ['使ったコイン', `${coins - state.coins} / ${coins} 枚`], ['目標', `${target} 点`]]
        };
    }

    drawTitleArt() {
        const ctx = artContext($('title-art'), W, H, 190);
        if (!ctx) return;
        const state = rules.createGame({ seed: 7 });
        Object.assign(state.claw, { x: 66, y: 44, z: 26 });
        draw(ctx, state);
    }
}
