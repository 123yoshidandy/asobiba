/**
 * 数字の組消しの画面：9列の数字の盤（縦にスクロールする）と、戻す・ヒント・書き足す
 * 色だけに頼らない：選んだ数字は太い枠、おすすめは破線の枠と ★
 */

import * as rules from './game.js';
import Shell, { $, artContext } from './shell.js';
import { music } from './music.js';
import { saveResume } from './storage.js';

export default class UI extends Shell {
    constructor() {
        super(rules);
        this.selected = -1;
        this.hinted = [];
        this.cells = [];
        this.race = null;        // オンラインの対戦の進め方（solo-race-kit の SoloRaceSession。online.js が渡す）
        this.onlineLeave = null; // オンラインの対戦中の「ホーム」（online.js が決める。確認してから部屋を出る）
        $('grid').addEventListener('click', (e) => {
            const button = e.target.closest('button');
            if (button) this.pick(Number(button.dataset.at));
        });
        $('undo').addEventListener('click', () => this.command({ type: 'undo' }));
        $('add').addEventListener('click', () => this.command({ type: 'add' }));
        $('hint').addEventListener('click', () => this.showHint());
        // 「終える」が出ると「書き足す」が左へ寄り、二度押しが「終える」に当たるので、出た直後は受け付けない
        $('give-up').addEventListener('click', (e) => {
            if (e.detail > 0 && performance.now() - this.stuckAt < 400) return;
            this.command({ type: 'end' });
        });
        this.bind();
    }

    animating() { return false; }

    // ---------- オンライン（同じ並びで競う）。記録・続きからの保存には数えない。記録は race が送る ----------

    get isOnline() { return Boolean(this.race); }

    beginOnline(game, race) {
        this.race = race;
        this.setOnlineTools(true);
        this.enter(game);
    }

    endOnline() {
        this.race = null;
        this.setOnlineTools(false);
        this.showTitle();
    }

    // オンラインは、戻す・ヒント・一時停止を使わない
    setOnlineTools(online) {
        for (const id of ['undo', 'hint', 'pause']) $(id).hidden = online;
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

    holdGame() { return this.isOnline ? false : super.holdGame(); }

    showTitle() {
        if (this.isOnline) this.onlineLeave?.();
        else super.showTitle();
    }

    // 時間の進まない遊びなので、画面を離れたときは保存だけする
    pause(note = '') {
        if (this.isOnline) return;
        if (note) this.persist();
        else super.pause();
    }

    entered() {
        this.selected = -1;
        this.hinted = [];
        $('field').scrollTop = 0;
        this.render();
    }

    pick(at) {
        if (!this.playing() || !this.state.cells[at]) return;
        this.hinted = [];
        const first = this.selected;
        if (first < 0 || first === at) {
            this.selected = first === at ? -1 : at;
            music.play('select', { volume: 0.5 });
            this.render();
            return;
        }
        const problem = rules.pairProblem(this.state, first, at);
        if (problem) {
            this.selected = at;
            music.play('cancel', { volume: 0.5 });
            this.toast(problem);
            this.render();
            return;
        }
        this.command({ type: 'pair', a: first, b: at });
    }

    command(command) {
        if (!this.playing() || (this.isOnline && ['undo', 'end'].includes(command.type))) return;
        const state = this.state;
        const before = { rows: state.rows, cells: state.cells };
        if (!rules.applyCommand(state, command)) return;
        this.selected = -1;
        this.hinted = [];
        if (command.type === 'pair') {
            music.play(state.rows > before.rows ? 'gain' : 'place', { volume: 0.8 });
            this.addLog(`${before.cells[command.a]} と ${before.cells[command.b]} を消した${state.rows > before.rows ? '（行が消えた）' : ''}`);
        } else if (command.type === 'add') {
            music.play('select', { volume: 0.8 });
            this.addLog('残りの数字を書き足した');
        } else if (command.type === 'undo') {
            music.play('cancel', { volume: 0.5 });
            this.addLog('1手戻した');
        }
        this.render();
        this.updateHud();
        this.persist();
        // 1手もない所まで戻すと、土台の保存は書かず、戻す前の途中が残る。ここで書き直す
        if (command.type === 'undo' && !state.log.length && !this.isOnline) saveResume('save', state);
        this.race?.changed();
        if (state.phase !== 'play') this.startLoop();
    }

    showHint() {
        if (!this.playing()) return;
        const move = rules.suggest(this.state);
        if (!move) {
            this.toast(rules.canAdd(this.state) ? '組がありません。書き足しましょう' : '組がありません');
            return;
        }
        this.selected = -1;
        this.hinted = [move.a, move.b];
        this.render();
        this.cells[move.a]?.scrollIntoView({ block: 'nearest' });
        this.toast(`★の ${this.state.cells[move.a]} と ${this.state.cells[move.b]} が組にできます`);
    }

    render() {
        const state = this.state;
        if (!state) return;
        const grid = $('grid');
        while (this.cells.length < state.cells.length) {
            const button = document.createElement('button');
            button.type = 'button';
            button.dataset.at = String(this.cells.length);
            this.cells.push(button);
            grid.append(button);
        }
        while (this.cells.length > state.cells.length) this.cells.pop().remove();
        this.cells.forEach((button, at) => {
            const value = state.cells[at];
            const hinted = this.hinted.includes(at);
            const text = value ? String(value) : '';
            if (button.textContent !== text) button.textContent = text;
            button.className = `num${value ? '' : ' gone'}${at === this.selected ? ' selected' : ''}${hinted ? ' recommended' : ''}`;
            button.disabled = !value;
            button.setAttribute('aria-pressed', String(at === this.selected));
            button.setAttribute('aria-label', `${Math.floor(at / rules.COLS) + 1}行${(at % rules.COLS) + 1}列 ${value || '消えた所'}${hinted ? ' おすすめ' : ''}`);
        });
        const stuck = rules.stuck(state);
        $('add').textContent = `書き足す（あと${state.adds}回）`;
        $('add').disabled = !rules.canAdd(state);
        $('undo').disabled = !state.log.length;
        const hidden = !stuck || this.isOnline;
        if ($('give-up').hidden && !hidden) this.stuckAt = performance.now();
        $('give-up').hidden = hidden;
        $('message').textContent = stuck ? (this.isOnline ? '手詰まりです' : '手詰まりです。戻すか、終えるかを選びます') : !rules.pairsOf(state.cells).length && state.phase === 'play' ? '組がありません。書き足しましょう' : '同じ数か、足して10の2つを消す';
    }

    updateHud() {
        const state = this.state;
        if (!state) return;
        this.setText('score', `${state.score} 点`);
        this.setText('status', `残り ${state.cells.filter(Boolean).length} 個・消した組 ${state.pairs}`);
    }

    result(state) {
        return {
            title: state.won ? '全部消せました！' : 'ここまで',
            main: `${state.score} 点`,
            rows: [['消した組', `${state.pairs}`], ['消した行', `${state.rows}`], ['残りの数字', `${state.cells.filter(Boolean).length}`]]
        };
    }

    drawTitleArt() {
        const ctx = artContext($('title-art'), 240, 120);
        if (!ctx) return;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = '800 26px sans-serif';
        [[7, 3, 9, 4, 4], [1, 6, 2, 8, 5]].forEach((row, r) => row.forEach((n, c) => {
            const x = 30 + c * 45;
            const y = 34 + r * 50;
            const picked = (r === 0 && c === 0) || (r === 0 && c === 1) || (r === 0 && c >= 3);
            ctx.fillStyle = picked ? '#ffe0a0' : 'rgba(255, 255, 255, .14)';
            ctx.fillRect(x - 20, y - 22, 40, 44);
            ctx.fillStyle = picked ? '#1d2a22' : '#fff';
            ctx.fillText(String(n), x, y + 1);
        }));
    }
}
