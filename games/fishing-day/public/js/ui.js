/**
 * 釣りびよりの画面：水辺の絵・場所のボタン・合わせる・巻く／ゆるめる・釣果・図鑑
 */

import * as rules from './game.js';
import Shell, { $, fitCanvas, boardContext, artContext, recordStats } from './shell.js';
import { drawScene, W, H } from './render.js';
import { FISH, SPOTS, PATTERNS, fishOf } from './fish.js';
import { fishSvg } from './fish-art.js';
import { normalizeStats, recordCatch, recordGame, bestText } from './stats.js';
import { load, save } from './storage.js';
import { music } from './music.js';
import { initVibrate, vibrate } from './vibrate.js';

initVibrate('fishing-day.vibrate');

const LOST = {
    snap: ['糸が切れた', '巻きすぎに注意。赤に入ったら「ゆるめる」'],
    away: ['逃げられた', 'ゆるめすぎに注意。青に入ったら「巻く」'],
    out: ['糸が出きった', '引きが弱いときに巻こう'],
    missed: ['合わせそこねた', '沈んだら、すぐ「合わせる」'],
    early: ['早すぎた', 'うきが沈むまで待とう']
};

// 画面が切り替わった直後の2回目の押しは、同じ場所に出た次のボタンに当たるので捨てる（キーボードは detail が 0）
const tooSoon = (event, since) => event.detail > 0 && performance.now() - since < 400;

export default class UI extends Shell {
    constructor() {
        super(rules);
        this.counts = true;
        this.countMovingOnly = true;
        this.stats = normalizeStats(load('stats'));
        this.held = new Map();
        SPOTS.forEach((spot, i) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'spot';
            b.innerHTML = `<b>${spot.name}</b><small>${spot.note}</small>`;
            b.addEventListener('click', (e) => { if (!tooSoon(e, this.nextAt)) this.command({ type: 'cast', spot: i }); });
            $('spots').append(b);
        });
        this.press($('hook'), () => this.command({ type: 'hook' }));
        this.holdButton($('reel'), 'reel');
        this.holdButton($('loose'), 'loose');
        $('next').addEventListener('click', (e) => {
            if (tooSoon(e, this.resultAt)) return;
            this.nextAt = performance.now();
            this.command({ type: 'next' });
        });
        for (const id of ['open-book', 'open-book-game']) {
            $(id).addEventListener('click', () => { if (id === 'open-book-game') this.holdGame(); this.showBook(); });
        }
        $('book').addEventListener('click', (e) => { if (e.target.closest('.close')) $('book').close(); });
        $('book').addEventListener('close', () => { if (!$('screen-game').hidden && this.paused) this.openMenu(); });
        this.bind();
    }

    // 押している間だけ効くボタン。読み上げの操作（click の detail が 0）は、押すたびに切り替える
    holdButton(button, mode) {
        const up = (e) => {
            if (!this.held.delete(e.pointerId)) return;
            this.command({ type: 'hold', mode: [...this.held.values()].pop() ?? 'none' });
        };
        button.addEventListener('pointerdown', (e) => {
            if (e.button > 0) return;
            e.preventDefault();
            try { button.setPointerCapture(e.pointerId); } catch { /* 捕まえられなくても続ける */ }
            this.held.set(e.pointerId, mode);
            this.command({ type: 'hold', mode });
        });
        button.addEventListener('pointerup', up);
        button.addEventListener('pointercancel', up);
        button.addEventListener('lostpointercapture', up);
        button.addEventListener('click', (e) => {
            if (e.detail === 0) this.command({ type: 'hold', mode: this.state?.mode === mode ? 'none' : mode });
        });
    }

    animating() {
        return this.state?.phase === 'play' && ['wait', 'bite', 'fight'].includes(this.state.step);
    }

    // 止めるときは、押していたボタンを離した状態にする
    release() {
        this.held?.clear();
        if (this.state?.step === 'fight') rules.applyCommand(this.state, { type: 'hold', mode: 'none' });
    }

    // 数える表示は、入るたびに片付ける
    resetCount() { this.showCount(); }

    modeLabel() { return rules.LEVEL_LABELS[this.state.level]; }
    resumed() { this.render(); }

    recordText() { return bestText(this.stats, this.state?.level ?? this.level); }

    recordResult(state) {
        const outcome = recordGame(this.stats, state.level, rules.outcomeOf(state));
        save('stats', this.stats);
        return outcome;
    }

    entered() {
        this.shownStep = '';
        this.render();
        if (this.state.step === 'aim') this.say('投げる場所を選んでください');
    }

    command(command) {
        if (!this.playing()) return;
        if (!rules.applyCommand(this.state, command, (e) => this.onEvent(e))) return;
        this.render();
        this.updateHud();
        this.persist();
        this.startLoop();
    }

    tick() {
        rules.step(this.state, (e) => this.onEvent(e));
        if (this.state.step === 'result' || this.state.frame % (rules.FPS * 2) === 0) this.persist();
    }

    onEvent(event) {
        if (event.type === 'cast') {
            music.play('place');
            this.say(`${SPOTS[this.state.spot].name}に投げました。当たりを待ちます`);
        } else if (event.type === 'nibble') {
            music.play('select', { volume: 0.5 });
            this.say('ちょんと揺れた');
        } else if (event.type === 'bite') {
            music.play('notify');
            vibrate(120);
            this.say('沈んだ！合わせる');
        } else if (event.type === 'early') {
            music.play('cancel');
            this.toast('早すぎた。もう少し待とう');
        } else if (event.type === 'hook') {
            music.play('capture');
            this.say('かかりました。巻くとゆるめるで引き寄せます');
        } else if (event.type === 'danger') {
            music.play('error', { volume: 0.6 });
            this.say('糸が切れそう');
        } else if (event.type === 'slack') {
            this.say('糸がゆるんでいる');
        } else if (event.fish) {
            const fish = fishOf(event.fish.id);
            if (event.type === 'catch') {
                // ほかのタブの分を消さないように、足す直前に読み直して書く
                this.firstTime = recordStats(this, () => recordCatch(this.stats, event.fish), { load, save, normalize: normalizeStats });
                music.play('gain');
                this.addLog(`${fish.name} ${event.fish.size}cm（+${event.fish.points}）`);
                this.say(`${fish.name}、${event.fish.size}センチを釣りました。${event.fish.points}点`);
            } else {
                music.play('pay');
                this.firstTime = false;
                this.addLog(LOST[event.type][0]);
                this.say(LOST[event.type][0]);
            }
        }
    }

    resize() {
        if (!this.state) return;
        fitCanvas($('scene'), $('scene-box'), W, H);
        this.render();
    }

    render() {
        const state = this.state;
        if (!state) return;
        const ctx = boardContext($('scene'), W);
        if (ctx) drawScene(ctx, state, { time: state.frame / rules.FPS, still: this.reduceMotion.matches });
        const panel = state.step === 'bite' ? 'wait' : state.step;
        if (this.shownStep !== state.step) {
            const changed = (this.shownStep === 'bite' ? 'wait' : this.shownStep) !== panel;
            this.shownStep = state.step;
            for (const name of ['aim', 'wait', 'fight', 'result']) $(`panel-${name}`).hidden = name !== panel;
            $('hook').classList.toggle('bite', state.step === 'bite');
            $('wait-text').textContent = state.step === 'bite' ? '沈んだ！いま！' : 'うきが沈むのを待つ…';
            if (changed && state.step === 'result') this.showResult();
        }
        if (state.step === 'fight') {
            $('needle').style.left = `${state.tension}%`;
            $('reel').setAttribute('aria-pressed', String(state.mode === 'reel'));
            $('loose').setAttribute('aria-pressed', String(state.mode === 'loose'));
            this.setText('line', `魚まで ${state.line.toFixed(1)} m`);
            this.setText('mood', state.tension >= rules.RED ? '切れそう！ゆるめて'
                : state.tension <= rules.BLUE ? 'ゆるすぎる！巻いて'
                    : state.pull > 0.6 ? '強く引いている' : state.pull > 0.35 ? '引いている' : 'おとなしい（巻くチャンス）');
        }
    }

    showResult() {
        const { kind, id, size, points } = this.state.result;
        const fish = fishOf(id);
        const got = kind === 'catch';
        this.resultAt = performance.now();
        $('catch-art').innerHTML = got ? fishSvg(fish, { label: fish.name }) : '';
        $('catch-title').textContent = got ? `${fish.name} ${size}cm` : LOST[kind][0];
        $('catch-note').textContent = got ? `+${points} 点・${PATTERNS[fish.pattern]}${this.firstTime ? '・はじめて！' : ''}` : LOST[kind][1];
        $('next').textContent = this.state.casts >= rules.CASTS ? '結果を見る' : 'つぎを投げる';
    }

    updateHud() {
        const state = this.state;
        if (!state) return;
        this.setText('score', `${state.score} 点`);
        this.setText('status', `${Math.min(rules.CASTS, state.casts + (state.step === 'result' ? 0 : 1))}/${rules.CASTS} 投目・目標 ${rules.RULES[state.level].quota}`);
    }

    result(state) {
        const quota = rules.RULES[state.level].quota;
        const big = [...state.catches].sort((a, b) => b.points - a.points)[0];
        return {
            title: state.score >= quota ? '目標達成！' : '日が暮れました',
            main: `${state.score} 点`,
            rows: [['目標', `${quota} 点`], ['釣れた', `${state.catches.length} 匹`], ['いちばん', big ? `${fishOf(big.id).name} ${big.size}cm` : 'なし']]
        };
    }

    showBook() {
        const { book } = this.stats;
        $('book-count').textContent = `${Object.keys(book).length} / ${FISH.length} 種類`;
        $('book-list').replaceChildren(...FISH.map(fish => {
            const li = document.createElement('li');
            const one = book[fish.id];
            const where = Object.keys(fish.spots).map(i => SPOTS[i].name).join('・');
            li.innerHTML = fishSvg(fish, { shadow: !one })
                + `<b>${one ? fish.name : '？？？'}</b><small>${where}</small><small>${one ? `最大 ${one.max}cm・${one.count}匹` : 'まだ釣っていない'}</small>`;
            return li;
        }));
        this.openDialog($('book'));
    }

    drawTitleArt() {
        const ctx = artContext($('title-art'), W, H, 210);
        if (!ctx) return;
        drawScene(ctx, { step: 'wait', spot: 3, nibbles: [], timer: 100, tension: 0 });
    }
}
