/**
 * 分岐の駅の画面：面の選び方・線路の盤・分かれ目のボタン
 */

import * as rules from './game.js';
import Shell, { $, fitCanvas, boardContext, artContext } from './shell.js';
import { drawBoard, drawTitle, MARKS } from './render.js';
import { normalizeStats, recordGame, unlocked, bestText } from './stats.js';
import { load, save } from './storage.js';
import { music } from './music.js';

export default class UI extends Shell {
    constructor() {
        super(rules);
        this.counts = true;
        this.countMovingOnly = true;
        this.stats = normalizeStats(load('stats'));
        this.stage = Math.min(rules.normalizeStage(this.settings.stage), unlocked(this.stats));
        this.flash = [];
        this.buttons = new Map();
        this.stageButtons = rules.STAGES.map((stage, i) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'stage-btn';
            b.setAttribute('role', 'radio');
            b.addEventListener('click', () => this.setStage(i));
            $('stages').append(b);
            return b;
        });
        this.bind();
        $('next-stage').addEventListener('click', () => {
            $('result').close();
            const { stage, level } = this.state;
            this.state = null;
            this.level = level;
            this.setStage(stage + 1);
            this.startGame();
        });
    }

    setStage(i) {
        this.stage = Math.min(rules.normalizeStage(i), unlocked(this.stats));
        this.settings.stage = this.stage;
        this.saveSettings();
        this.applySettings();
    }

    applyOptions() {
        const top = unlocked(this.stats);
        this.stageButtons.forEach((b, i) => {
            const { stars } = this.stats[this.level][i];
            b.disabled = i > top;
            b.setAttribute('aria-checked', String(i === this.stage));
            b.innerHTML = `${i + 1}<small>${i > top ? '🔒' : '★'.repeat(stars) || '&nbsp;'}</small>`;
            b.setAttribute('aria-label', `${i + 1}面 ${rules.STAGES[i].name}${i > top ? '（まだ遊べません）' : stars ? `（星${stars}つ）` : ''}`);
        });
        $('stage-name').textContent = `${this.stage + 1}面：${rules.STAGES[this.stage].name}`;
    }

    newOptions() {
        // 「もう一度」と「最初から」は、今の面をもう一度
        return { stage: this.state ? this.state.stage : this.stage };
    }

    // 数える表示は、入るたびに片付ける
    resetCount() { this.showCount(); }

    modeLabel() { return `${this.state.stage + 1}面・${rules.LEVEL_LABELS[this.state.level]}`; }
    resumed() { this.render(); }

    recordText() { return this.state ? bestText(this.stats, this.state.level, this.state.stage) : bestText(this.stats, this.level, this.stage); }

    recordResult(state) {
        const outcome = recordGame(this.stats, state.level, state.stage, rules.outcomeOf(state));
        save('stats', this.stats);
        return outcome;
    }

    entered() {
        this.flash = [];
        // 対戦の面（部屋の設定）は、ひとりの選び方には残さない
        if (!this.race) {
            this.stage = this.state.stage;
            this.settings.stage = this.stage;
            this.saveSettings();
        }
        const map = rules.track(this.state.stage);
        this.buttons = new Map(map.switches.map((node) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'switch';
            this.press(b, () => this.command(node));
            return [node, b];
        }));
        $('switches').replaceChildren(...this.buttons.values());
        this.say(`${this.state.stage + 1}面。分かれ目は${map.switches.length}か所、駅は${map.stations.map((_, i) => MARKS[i].name).join('、')}`);
    }

    tick() {
        rules.step(this.state, (e) => this.onEvent(e));
        if (this.state.frame % (rules.FPS * 2) === 0) this.persist();
    }

    command(node) {
        if (!this.playing()) return;
        if (rules.applyCommand(this.state, { type: 'switch', node }, (e) => this.onEvent(e))) this.render();
    }

    // 分かれ目の向き（左・まん中・右）
    direction(node) {
        const map = rules.track(this.state.stage);
        const [a, b] = map.out[node].map(i => rules.pointOn(map.edges[i], 40)[0]);
        const left = a <= b ? 0 : 1;
        return this.state.switches[node] === left ? '左' : '右';
    }

    onEvent(event) {
        if (event.type === 'wrong' || event.type === 'crash') this.lastMiss = { state: this.state, why: event.type === 'wrong' ? '違う駅に着いた' : '電車がぶつかった' };
        const map = rules.track(this.state.stage);
        const name = (node) => MARKS[map.stations.indexOf(node)].name;
        const mark = (at, text, color) => this.flash.push({ x: at[0], y: at[1] - 30, text, color, until: this.state.frame + rules.FPS });
        if (event.type === 'switch') {
            music.play('place');
            this.say(`分かれ目を${this.direction(event.node)}へ`);
        } else if (event.type === 'spawn') {
            music.play('notify', { volume: 0.5 });
            this.say(`${name(event.dest)}の電車が来ました`);
        } else if (event.type === 'arrive') {
            music.play('gain', { volume: 0.7 });
            mark(map.nodes[event.node], '○', '#1d6b35');
            this.addLog(`${name(event.dest)}の電車が着いた`);
        } else if (event.type === 'wrong') {
            music.play('error');
            mark(map.nodes[event.node], '×', '#b02a1c');
            this.say(`${name(event.dest)}の電車が、違う駅に着きました。残り${this.state.lives}`);
            this.addLog(`${name(event.dest)}の電車が${name(event.node)}の駅に着いた`);
        } else if (event.type === 'crash') {
            music.play('capture');
            mark(event.at, '！', '#b02a1c');
            this.say(`ぶつかりました。残り${this.state.lives}`);
            this.addLog('電車がぶつかった');
        }
    }

    resize() {
        if (!this.state) return;
        const scale = fitCanvas($('board'), $('board-box'), rules.WIDTH, rules.HEIGHT);
        if (!scale) return;
        const canvas = $('board');
        const map = rules.track(this.state.stage);
        const size = Math.max(52, Math.min(72, 68 * scale));
        for (const [node, b] of this.buttons) {
            const [x, y] = map.nodes[node];
            b.style.width = b.style.height = `${size}px`;
            b.style.left = `${canvas.offsetLeft + canvas.clientLeft + x * scale - size / 2}px`;
            b.style.top = `${canvas.offsetTop + canvas.clientTop + y * scale - size / 2}px`;
        }
        this.render();
    }

    render() {
        const state = this.state;
        if (!state) return;
        this.flash = this.flash.filter(f => f.until > state.frame && state.phase === 'play');
        const ctx = boardContext($('board'), rules.WIDTH);
        if (ctx) drawBoard(ctx, state, this.flash);
        let no = 0;
        for (const [node, b] of this.buttons) {
            no++;
            const label = `分かれ目${no}：いま${this.direction(node)}向き。押すと切り替え`;
            if (b.getAttribute('aria-label') !== label) b.setAttribute('aria-label', label);
        }
    }

    updateHud() {
        const state = this.state;
        if (!state) return;
        this.setText('score', `残り ${'♥'.repeat(state.lives) || '0'}`);
        this.setText('status', `${state.stage + 1}面・着いた ${state.correct}・あと ${state.queue.length + state.trains.length} 本`);
    }

    result(state) {
        const { won, stars } = rules.outcomeOf(state);
        $('next-stage').hidden = !won || state.stage + 1 >= rules.STAGES.length;
        return {
            title: won ? (state.stage + 1 === rules.STAGES.length ? '全線クリア！' : 'クリア！') : '運休です',
            main: won ? '★'.repeat(stars) + '☆'.repeat(3 - stars) : `${state.correct} 本`,
            rows: [['点', `${state.score} 点`], ['正しく着いた', `${state.correct} 本`], ['違う駅', `${state.wrong} 回`], ['ぶつかり', `${state.crashed} 回`],
                ...(!won && this.lastMiss?.state === state ? [['終わったわけ', this.lastMiss.why]] : [])]
        };
    }

    // ---------- オンライン（同じ電車の順番で得点を競う） ----------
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
        const ctx = artContext($('title-art'), rules.WIDTH, rules.HEIGHT, 90);
        if (ctx) drawTitle(ctx);
    }
}
