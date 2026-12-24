/**
 * 影はどれの画面：上に見本、下に影の選択肢。答えると正解に ○、選んだまちがいに ✕ を付けて、「次へ」で進む
 * 色だけに頼らない：正解・まちがいは記号と文字で示す
 */

import * as rules from './game.js';
import Shell, { $, artContext } from './shell.js';
import { SHAPES } from './shapes.js';
import { normalize } from './geometry.js';
import { shapeSvg } from './render.js';
import { CPU_CHOICES, normalizeCpu } from './cpu-player.js';
import { createSeed } from './random.js';
import { load, save, saveResume } from './storage.js';
import { music } from './music.js';

const CPU_LABELS = { none: 'なし', easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

export default class UI extends Shell {
    constructor() {
        super(rules);
        this.counts = true;
        this.race = null;        // オンラインの対戦の進め方（solo-race-kit の SoloRaceSession。online.js が渡す）
        this.onlineLeave = null; // オンラインの対戦中の「ホーム」（online.js が決める。確認してから部屋を出る）
        document.addEventListener('visibilitychange', () => { if (!document.hidden && this.isOnline) this.startLoop(); });
        this.cpu = normalizeCpu(load('cpu'));
        document.querySelectorAll('.cpu-btn').forEach(button => button.addEventListener('click', () => {
            this.cpu = normalizeCpu(button.dataset.cpu);
            save('cpu', this.cpu);
            this.applySettings();
        }));
        $('choices').addEventListener('click', (e) => {
            const button = e.target.closest('button');
            if (button) this.command({ type: 'pick', choice: Number(button.dataset.choice) });
        });
        $('next').addEventListener('click', () => this.command({ type: 'next' }));
        this.bind();
    }

    applySettings() {
        super.applySettings();
        const cpu = this.cpu ?? 'none';
        document.querySelectorAll('.cpu-btn').forEach(b => b.setAttribute('aria-checked', String(CPU_CHOICES.includes(b.dataset.cpu) && b.dataset.cpu === cpu)));
    }

    startGame() {
        saveResume('save', null);
        // 「もう一度」「最初から」は、今の回と同じ難しさと相手
        const { level, cpu } = this.state ?? this;
        this.enter(rules.createGame({ level, seed: createSeed(), cpu }));
        this.addLog(`${rules.LEVEL_LABELS[level]}で始めた`);
    }

    animating() { return this.state?.phase === 'play' && this.state.stage === 'ask'; }

    entered() {
        this.drawn = '';
        $('field').classList.remove('held');
        this.render();
    }

    // ---------- オンライン（同じ問題で競う）。記録・続きからの保存には数えない。記録は race が送る ----------

    get isOnline() { return Boolean(this.race); }

    beginOnline(game, race) {
        this.race = race;
        $('pause').hidden = true; // オンラインは止められない
        this.enter(game);
    }

    endOnline() {
        this.race = null;
        $('pause').hidden = false;
        this.showTitle();
    }

    playing() { return super.playing() && (!this.race || this.race.canPlay()); }

    persist() { if (!this.isOnline) super.persist(); }

    record() {
        if (this.isOnline) this.outcome = {};
        else super.record();
    }

    // 結果の窓は、対戦の終わりに online.js が出す
    finish() {
        if (this.isOnline) this.toast('ほかの人を待っています');
        else super.finish();
    }

    pause(note = '') { if (!this.isOnline) super.pause(note); }

    showTitle() {
        if (this.isOnline) this.onlineLeave?.();
        else super.showTitle();
    }

    // 止めている間は、影を見比べられないように隠す
    holdGame() {
        if (this.isOnline) return false;
        const held = super.holdGame();
        if (held) $('field').classList.add('held');
        return held;
    }

    resume() {
        $('field').classList.remove('held');
        super.resume();
    }

    tick() {
        // カウントダウン中・確定したあとは、時間を数えない
        if (this.race && !this.race.canPlay()) return;
        rules.step(this.state, (e) => this.onEvent(e));
    }

    command(command) {
        if (!this.playing()) return;
        if (!rules.applyCommand(this.state, command, (e) => this.onEvent(e))) return;
        this.render();
        this.updateHud();
        this.persist();
        this.race?.changed();
        this.startLoop();
    }

    onEvent(event) {
        if (event.type !== 'answer') return;
        // 時間切れのときも、続きから次の問題へ進めるように保存する
        this.persist();
        this.race?.changed();
        music.play(event.right ? 'gain' : 'error', { volume: 0.7 });
        this.addLog(`${this.state.index + 1}問目：${event.right ? '正解' : event.choice < 0 ? '時間切れ' : 'まちがい'}`);
    }

    // 問題と答え合わせが変わったときだけ描き直す
    render() {
        const state = this.state;
        if (!state) return;
        const key = `${state.index}:${state.stage}`;
        if (key === this.drawn) return;
        this.drawn = key;
        const question = rules.questionOf(state, state.index);
        const show = state.stage === 'show';
        $('sample').innerHTML = `<span>見本</span>${shapeSvg(normalize(SHAPES[question.shape].points), 'sample-art')}`;
        $('sample').setAttribute('aria-label', `見本の形：${SHAPES[question.shape].name}`);
        const choices = $('choices');
        choices.dataset.count = String(question.choices.length);
        choices.replaceChildren(...question.choices.map((choice, i) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.dataset.choice = String(i);
            const right = show && i === question.answer;
            const wrong = show && i === state.picked && !right;
            button.className = `choice${right ? ' right' : ''}${wrong ? ' wrong' : ''}`;
            button.disabled = show;
            button.innerHTML = `${shapeSvg(choice.points, 'shadow-art')}<span class="choice-mark">${right ? '○ 正解' : wrong ? '✕' : i + 1}</span>`;
            button.setAttribute('aria-label', `影 ${i + 1}${right ? ' 正解' : wrong ? ' まちがい' : ''}`);
            return button;
        }));
        $('next').hidden = !show;
        $('next').textContent = state.index + 1 >= rules.QUESTIONS ? '結果を見る' : '次へ';
        const last = state.last;
        const cpu = last?.cpu ? `・CPU は${(last.cpu.frames / rules.FPS).toFixed(1)}秒で${last.cpu.right ? `正解（+${last.cpu.points}）` : 'まちがい'}` : '';
        $('message').textContent = show ? `${last.right ? `正解！ +${last.points}` : state.picked < 0 ? '時間切れ' : 'ちがいます'}${cpu}` : '見本と同じ形の影はどれ？（裏返しはちがう形）';
    }

    updateHud() {
        const state = this.state;
        if (!state) return;
        const left = Math.ceil((rules.LIMIT - state.frame) / rules.FPS);
        this.setText('score', `${state.score} 点${state.cpu === 'none' ? '' : ` ／ CPU ${state.cpuScore}`}`);
        this.setText('status', `${state.index + 1} / ${rules.QUESTIONS} 問${state.stage === 'ask' ? `・残り${left}秒` : ''}`);
    }

    result(state) {
        const rows = [['正解', `${state.correct} / ${rules.QUESTIONS} 問`], ['答えた時間の合計', `${(state.time / rules.FPS).toFixed(1)}秒`]];
        let title = '終了';
        if (state.cpu !== 'none') {
            rows.push([`CPU（${CPU_LABELS[state.cpu]}）`, `${state.cpuScore} 点・${state.cpuCorrect} 問`]);
            title = state.score > state.cpuScore ? 'あなたの勝ち！' : state.score === state.cpuScore ? '引き分け' : 'CPU の勝ち';
        }
        return { title, main: `${state.score} 点`, rows };
    }

    drawTitleArt() {
        const ctx = artContext($('title-art'), 240, 110);
        if (!ctx) return;
        const paint = (points, x, color, angle = 0) => {
            ctx.save();
            ctx.translate(x, 55);
            ctx.rotate(angle);
            ctx.scale(62, 62);
            ctx.fillStyle = color;
            ctx.beginPath();
            points.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
            ctx.fill();
            ctx.restore();
        };
        const duck = normalize(SHAPES[1].points);
        paint(duck, 45, '#ffcf6a');
        paint(duck.map(([x, y]) => [-x, y]), 120, '#0b0d16');
        paint(duck, 195, '#0b0d16', Math.PI / 2);
    }
}
