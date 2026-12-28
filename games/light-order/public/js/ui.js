/**
 * 光った順の画面：パネルと、いまの番の表示
 */

import * as rules from './game.js';
import Shell, { $ } from './shell.js';
import { PANELS, panelName, panelSvg } from './panels.js';
import { normalizeStats, recordGame, bestText, keyOf } from './stats.js';
import { load, save } from './storage.js';
import { music } from './music.js';

export default class UI extends Shell {
    constructor() {
        super(rules);
        this.stats = normalizeStats(load('stats'));
        this.options = {
            panels: rules.normalizePanels(this.settings.panels),
            reverse: Boolean(this.settings.reverse),
            vs: Boolean(this.settings.vs)
        };
        this.pads = PANELS.map((panel, i) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'pad';
            b.style.setProperty('--pad', panel.color);
            b.innerHTML = panelSvg(i);
            this.press(b, () => this.tap(i));
            $('pads').append(b);
            return b;
        });
        document.querySelectorAll('[data-option]').forEach(b => b.addEventListener('click', () => {
            const { option, value } = b.dataset;
            this.options[option] = option === 'panels' ? Number(value) : value === '1';
            Object.assign(this.settings, this.options);
            this.saveSettings();
            this.applySettings();
        }));
        this.bind();
    }

    applyOptions() {
        document.querySelectorAll('[data-option]').forEach(b => {
            const current = this.options[b.dataset.option];
            b.setAttribute('aria-checked', String(Number(current) === Number(b.dataset.value)));
        });
        this.drawTitleArt();
    }

    // 「もう一度」と「最初から」は、今の回と同じ遊び方
    newOptions() {
        const { panels, reverse, vs } = this.state ?? this.options;
        return { panels, reverse, vs };
    }

    // 数える表示は、入るたびに片付ける
    resetCount() { this.showCount(); }

    modeLabel() {
        const s = this.state;
        return `${rules.LEVEL_LABELS[s.level]}・${s.panels}枚${s.reverse ? '・逆の順' : ''}${s.vs ? '・CPU と勝負' : ''}`;
    }

    resumed() { this.render(); }

    recordText() { return bestText(this.stats, this.state ?? { ...this.options, level: this.level }); }

    recordResult(state) {
        const outcome = recordGame(this.stats, keyOf(state), rules.outcomeOf(state));
        save('stats', this.stats);
        return outcome;
    }

    animating() { return Boolean(this.state) && rules.moving(this.state); }

    // 遊んでいる間は BGM を止め、パネルの音を聞き取れるようにする
    entered() {
        music.stopBgm();
        const n = this.state.panels;
        $('pads').dataset.count = n;
        this.pads.forEach((b, i) => {
            b.hidden = i >= n;
            b.setAttribute('aria-label', panelName(i));
        });
        // 読み直した回は、お手本を最初から見せる
        const state = this.state;
        if (!this.race && ['show', 'input'].includes(state.step) && state.log.length) Object.assign(state, { step: 'ready', timer: 40, lit: -1, flash: 0, input: 0 });
        this.render();
    }

    left() { music.playBgm('hoshi'); }

    // お手本の途中で止めたら、はじめから見せ直す
    resume() {
        if (this.paused && this.state?.step === 'show') Object.assign(this.state, { step: 'ready', timer: 40, lit: -1, flash: 0, input: 0 });
        super.resume();
    }

    tap(panel) {
        if (!this.playing()) return;
        if (!rules.applyCommand(this.state, { type: 'tap', panel }, (e) => this.onEvent(e))) return;
        this.render();
        this.updateHud();
        this.persist();
        this.report();
        this.startLoop();
    }

    tick() {
        rules.step(this.state, (e) => this.onEvent(e));
        if (['input', 'add'].includes(this.state.step) && !this.state.flash) this.persist();
    }

    onEvent(event) {
        const state = this.state;
        if (event.type === 'light') {
            music.play(state.bad ? 'error' : `tone${event.panel}`);
            if (state.step === 'show' || state.step === 'cpu') this.say(panelName(event.panel));
        } else if (event.type === 'turn') {
            this.say(`あなたの番。${state.reverse ? '逆の順に' : ''}${state.seq.length}個`);
        } else if (event.type === 'miss') {
            music.play('error');
            this.toast(`ちがいます。正しくは ${panelName(event.answer)}`);
            this.addLog(`まちがえた（${state.seq.length}個）`);
        } else if (event.type === 'good') {
            music.play('gain', { delay: 0.25 });
            this.addLog(`${event.length}個 できた`);
        } else if (event.type === 'added') {
            this.addLog(`あなたが${panelName(event.panel)}を足した`);
        } else if (event.type === 'cpumiss') {
            music.play('notify');
            this.toast('CPU がまちがえた！');
            this.addLog('CPU がまちがえた');
        } else if (event.type === 'cpuadd') {
            this.addLog(`CPU が${panelName(event.panel)}を足した`);
        }
    }

    render() {
        const state = this.state;
        if (!state) return;
        this.pads.forEach((b, i) => {
            b.classList.toggle('lit', state.lit === i);
            b.classList.toggle('bad', state.lit === i && state.bad);
        });
        const n = state.seq.length;
        const text = {
            ready: 'よく見て…',
            show: 'よく見て覚える',
            input: `${state.reverse ? '逆の順で' : 'あなたの番'} ${state.input}/${n}`,
            good: 'できた！',
            miss: 'ざんねん',
            add: '1つ足してください',
            wait: 'CPU の番',
            cpu: 'CPU の番'
        }[state.step];
        this.setText('turn', text);
        $('pads').classList.toggle('waiting', !['input', 'add'].includes(state.step));
    }

    updateHud() {
        const state = this.state;
        if (!state) return;
        const hearts = (n) => '♥'.repeat(Math.max(0, n)) || '0';
        this.setText('score', state.vs ? `長さ ${state.seq.length}` : `長さ ${state.seq.length} / ${rules.goalOf(state)}`);
        this.setText('status', state.vs ? `あなた ${hearts(state.lives)}・CPU ${hearts(state.cpuLives)}` : `残り ${hearts(state.lives)}`);
    }

    result(state) {
        const title = state.vs ? (state.draw ? '引き分け' : state.won ? 'あなたの勝ち！' : 'CPU の勝ち') : state.won ? 'クリア！' : 'まちがえました';
        const rows = [['覚えた長さ', `${state.score} 個`]];
        if (state.vs) rows.push(['つづいた長さ', `${state.seq.length} 個`]);
        else rows.push(['目標', `${rules.goalOf(state)} 個`]);
        return { title, main: `${state.score} 個`, rows };
    }

    // ---------- オンライン（覚えた長さを競う） ----------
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
        const key = `${state.log.length}:${state.phase}`;
        if (key === this.sent) return;
        this.sent = key;
        this.race.changed();
    }

    drawTitleArt() {
        $('title-art').innerHTML = PANELS.slice(0, this.options.panels).map((p, i) => `<span style="background:${p.color}">${panelSvg(i)}</span>`).join('');
    }
}
