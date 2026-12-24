/**
 * PK戦の画面：6つのコースのボタンと、蹴る動き
 */

import * as rules from './game.js';
import Shell, { $, fitCanvas, boardContext, artContext } from './shell.js';
import { drawPitch, W, H } from './render.js';
import { saveResume } from './storage.js';
import { music } from './music.js';
import Online from './online.js';

const FLIGHT = 34;      // 球が飛ぶ刻み
const HOLD = 100;       // 結果を見せ終わる刻み
const WORDS = { goal: 'ゴール', save: '止められた', miss: '枠の外' };

export default class UI extends Shell {
    constructor() {
        super(rules);
        this.canvas = $('board');
        this.shot = null;
        this.zones = rules.ZONE_NAMES.map((name, zone) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'zone';
            b.textContent = name;
            b.addEventListener('click', () => this.pick(zone));
            $('zones').append(b);
            return b;
        });
        this.bind();
        this.versus = new Online(this);
        this.online = this.versus.lobby;
    }

    showScreen(name) {
        super.showScreen(name);
        $('screen-online').hidden = name !== 'online';
    }

    showTitle() {
        this.versus?.stop();
        super.showTitle();
        $('online-button').hidden = !this.online?.available;
    }

    entered() {
        this.shot = null;
    }

    animating() {
        return this.shot !== null && this.shot.frame < HOLD;
    }

    tick() {
        const shot = this.shot;
        shot.frame++;
        shot.t = shot.frame / FLIGHT;
        if (shot.frame === FLIGHT) this.announce(shot);
        if (shot.frame >= HOLD) {
            this.shot = null;
            this.render();
        }
    }

    pick(zone) {
        if (!this.playing() || this.shot) return;
        const state = this.state;
        if (!rules.applyCommand(state, { type: 'pick', zone })) return;
        this.shot = { ...state.kicks.at(-1), frame: 0, t: 0 };
        if (this.reduceMotion.matches) {
            this.shot.frame = FLIGHT - 1;
        }
        music.play('place');
        if (state.phase === 'play') saveResume('save', state);
        else this.record();
        this.updateHud();
        this.render();
        this.startLoop();
    }

    announce(shot) {
        const mine = shot.by === 'you';
        music.play((shot.result === 'goal') === mine ? 'gain' : 'pay');
        const text = `${mine ? 'あなた' : 'CPU'}：${rules.ZONE_NAMES[shot.kick]}へ蹴り、${WORDS[shot.result]}（キーパーは${rules.ZONE_NAMES[shot.dive]}）`;
        this.toast(text);
        this.addLog(text);
    }

    persist() {
        if (this.state?.phase === 'play' && this.state.log.length) saveResume('save', this.state);
    }

    resize() {
        this.versus?.resize();
        if ($('screen-game').hidden) return;
        const scale = fitCanvas(this.canvas, $('field'), W, H);
        const pitch = $('pitch');
        pitch.style.width = `${Math.floor(W * scale)}px`;
        pitch.style.height = `${Math.floor(H * scale)}px`;
        this.render();
    }

    render() {
        const ctx = this.state && boardContext(this.canvas, W);
        if (!ctx) return;
        // 結果が出るまで、この本の印は出さない
        const kicks = this.shot && this.shot.t < 1 ? this.state.kicks.slice(0, -1) : this.state.kicks;
        drawPitch(ctx, { kicks, shot: this.shot });
        const off = Boolean(this.shot) || this.state.phase !== 'play';
        for (const b of this.zones) {
            b.disabled = off;
            b.setAttribute('aria-label', `${b.textContent}${rules.kickerOf(this.state) === 'you' ? 'へ蹴る' : 'へ飛んで守る'}`);
        }
    }

    updateHud() {
        const state = this.state;
        if (!state) return;
        const kicks = this.shot && this.shot.t < 1 ? state.kicks.slice(0, -1) : state.kicks;
        const view = { kicks };
        this.setText('score', `${rules.goalsOf(view, 'you')} - ${rules.goalsOf(view, 'cpu')}`);
        const by = rules.kickerOf(state);
        const round = Math.floor(state.kicks.length / 2) + 1;
        this.setText('status', this.shot ? '…' : by === 'you' ? `${round}本目・蹴る` : `${round}本目・守る`);
    }

    result(state) {
        const winner = rules.judge(state);
        const you = rules.goalsOf(state, 'you');
        const cpu = rules.goalsOf(state, 'cpu');
        return {
            title: winner === 'you' ? 'あなたの勝ち！' : winner === 'cpu' ? 'CPU の勝ち' : '引き分け',
            main: `${you} - ${cpu}`,
            rows: [['あなたのゴール', `${you}`], ['CPU のゴール', `${cpu}`]]
        };
    }

    drawTitleArt() {
        const ctx = artContext($('title-art'), W, 240);
        if (ctx) drawPitch(ctx, { shot: { by: 'you', kick: 2, dive: 3, result: 'goal', t: 0.8 } });
    }
}
