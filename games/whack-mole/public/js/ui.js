/**
 * もぐらたたきの画面：3×3 の穴（指ごとに別々に押せる）
 */

import * as rules from './game.js';
import Shell, { $, artContext } from './shell.js';
import { ART, drawTitle } from './render.js';
import { music } from './music.js';
import { initVibrate, vibrate, HIT, MISS } from './vibrate.js';

initVibrate('whack-mole.vibrate');

const NAMES = { mole: 'もぐら', gold: '王冠のもぐら', chick: 'ひよこ（たたかない）' };

export default class UI extends Shell {
    constructor() {
        super(rules);
        this.counts = true;
        this.marks = Array(rules.HOLES).fill(null);
        this.cells = Array.from({ length: rules.HOLES }, (_, i) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'hole';
            b.innerHTML = '<span class="art"></span><span class="mark"></span>';
            b.addEventListener('pointerdown', (e) => { if (e.button <= 0) { e.preventDefault(); this.whack(i); } });
            // 読み上げの操作は pointerdown を出さないので、click（detail が 0）で受ける
            b.addEventListener('click', (e) => { if (e.detail === 0) this.whack(i); });
            $('holes').append(b);
            return b;
        });
        this.bind();
    }

    entered() {
        this.marks.fill(null);
        this.types = [];
        this.render();
    }

    tick() {
        rules.step(this.state, (e) => this.onEvent(e));
        if (this.state.frame % (rules.FPS * 2) === 0) this.persist();
    }

    whack(hole) {
        if (!this.playing()) return;
        if (rules.applyCommand(this.state, { type: 'hit', hole }, (e) => this.onEvent(e))) this.render();
        this.updateHud();
    }

    onEvent(event) {
        if (event.type === 'empty') music.play('cancel', { volume: 0.4 });
        if (event.type !== 'hit') return;
        this.marks[event.hole] = { text: event.points > 0 ? `+${event.points}` : `× ${event.points}`, until: this.state.frame + 30 };
        vibrate(event.kind === 'chick' ? MISS : HIT);
        if (event.kind === 'chick') {
            music.play('error', { volume: 0.7 });
            this.toast('ひよこはたたかない！');
            this.addLog('ひよこをたたいた');
        } else {
            music.play(event.kind === 'gold' ? 'gain' : 'place', { volume: 0.8 });
            if (event.kind === 'gold') this.addLog('王冠のもぐらをたたいた');
        }
    }

    render() {
        const state = this.state;
        if (!state) return;
        this.cells.forEach((cell, i) => {
            const h = state.holes[i];
            const [art, mark] = cell.children;
            // 引っこむ動きの間は、前の絵を残す
            if (h && this.types[i] !== h.type) {
                this.types[i] = h.type;
                art.innerHTML = ART[h.type];
            }
            cell.classList.toggle('up', Boolean(h));
            cell.classList.toggle('bonk', Boolean(h?.hit));
            cell.classList.toggle('locked', state.locks[i] > 0);
            const m = this.marks[i];
            const text = m && m.until > state.frame ? m.text : '';
            if (mark.textContent !== text) mark.textContent = text;
            const label = `${i + 1}番の穴${h ? `：${NAMES[h.type]}` : ''}`;
            if (cell.getAttribute('aria-label') !== label) cell.setAttribute('aria-label', label);
        });
    }

    updateHud() {
        const state = this.state;
        if (!state) return;
        const left = Math.ceil((rules.DURATION - state.frame) / rules.FPS);
        this.setText('score', `${state.score} 点`);
        this.setText('status', `残り${left}秒・ノルマ${rules.RULES[state.level].quota}`);
    }

    result(state) {
        const quota = rules.RULES[state.level].quota;
        return {
            title: state.score >= quota ? 'ノルマ達成！' : '時間です',
            main: `${state.score} 点`,
            rows: [['ノルマ', `${quota} 点`], ['たたいた数', `${state.hits}`], ['ひよこをたたいた', `${state.misses}`]]
        };
    }

    // ---------- オンライン（同じシードで得点を競う） ----------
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
        if (!this.race || !state) return;
        const key = state.frame;
        if (key === this.sent) return;
        this.sent = key;
        this.race.changed();
    }

    drawTitleArt() {
        const ctx = artContext($('title-art'), 240, 150);
        if (ctx) drawTitle(ctx, 240, 150);
    }
}
