/** 画面：「たたく」を押して強さをため、離してたたく */
import * as rules from './game.js';
import Shell, { $, fitCanvas, boardContext, artContext } from './shell.js';
import { draw, W, H } from './render.js';
import { music } from './music.js';

export default class UI extends Shell {
    constructor() {
        super(rules);
        this.canvas = $('board');
        this.bind();
        const button = $('knock');
        button.addEventListener('pointerdown', (e) => {
            if (e.button > 0 || this.pointer !== undefined) return;
            e.preventDefault();
            if (this.act('press')) this.pointer = e.pointerId;
        });
        // 読み上げ・スイッチの操作は、1回目でため始めて、2回目でたたく
        button.addEventListener('click', (e) => { if (e.detail === 0) this.act(this.state?.held ? 'release' : 'press'); });
        for (const type of ['pointerup', 'pointercancel']) {
            window.addEventListener(type, (e) => {
                if (e.pointerId !== this.pointer) return;
                this.pointer = undefined;
                this.act(type === 'pointerup' ? 'release' : 'stop');
            });
        }
    }

    act(type) {
        if (!this.playing() || !rules.applyCommand(this.state, { type }, (e) => this.onEvent(e))) return false;
        this.render();
        this.updateHud();
        this.startLoop();
        return true;
    }

    release() {
        this.pointer = undefined;
        if (this.state?.held) rules.applyCommand(this.state, { type: 'stop' });
    }

    animating() { return Boolean(this.state) && rules.busy(this.state); }
    entered() { this.message('明るい帯の強さで、傾きが真ん中のときに離します'); }
    resumed() { this.updateHud(); }
    tick() { rules.step(this.state, (e) => this.onEvent(e)); }

    message(text) {
        $('message').textContent = text;
    }

    onEvent(event) {
        const texts = {
            perfect: ['ぴたり！ 塔が立ち直りました', 'gain'], clean: ['抜けました', 'place'], weak: ['弱くて抜けません', 'error'],
            hard: ['強すぎて、大きく傾きました', 'capture'], fall: ['塔が崩れました', 'cancel'], land: ['だるまが着地しました！', 'gain'], out: ['槌を使い切りました', 'cancel']
        };
        const [text, sound] = texts[event.type] ?? [];
        if (!text) return;
        this.message(text);
        this.addLog(text);
        music.play(sound);
    }

    resize() {
        if ($('screen-game').hidden) return;
        fitCanvas(this.canvas, $('field'), W, H);
        this.render();
    }

    render() {
        if (!this.state) return;
        const ctx = boardContext(this.canvas, W);
        if (ctx) draw(ctx, this.state);
    }

    updateHud() {
        const state = this.state;
        if (!state) return;
        this.setText('score', `${state.score} 点`);
        this.setText('status', `残り${rules.RULES[state.level].blocks - state.next}段・槌${state.swings}回`);
        $('knock').disabled = state.sub !== 'aim';
        $('knock').classList.toggle('held', state.held);
    }

    result(state) {
        const total = rules.RULES[state.level].blocks;
        return {
            title: state.won ? '全部抜いた！' : state.sub === 'fall' ? '塔が崩れました' : '槌を使い切りました', main: `${state.score} 点`,
            rows: [['抜いた段', `${state.next} / ${total}`], ['ぴたり', `${state.perfect} 回`], ['残った槌', `${state.swings} 回`]]
        };
    }

    drawTitleArt() {
        const ctx = artContext($('title-art'), W, H, 150);
        if (!ctx) return;
        draw(ctx, rules.createGame({ level: 'easy', seed: 3 }));
    }
}
