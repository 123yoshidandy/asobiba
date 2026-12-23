/**
 * 詰碁の画面（問題の一覧と、1問を解く画面）。通常の対局（ui.js）とは別の画面で、対局の状態や保存には触れない
 * - 黒を人が指し、白は黒が受けなければならない手で応じる
 * - 結果が変わる手を打ったら知らせて、その手の前に戻せる。ヒント（打つ点）・答え・最初から・次の問題
 */

import { boardBaseSvg, boardExtent, pointXY, stoneAt, MARGIN } from './art.js';
import { sqName } from './rules.js';
import { PROBLEMS } from './tsume-data.js';
import { Problem, SIZE, BLACK, WHITE } from './tsume.js';
import { loadProgress, saveProgress } from './tsume-progress.js';
import { music } from './music.js';
import * as Motion from './motion/motion.js';

const LEVELS = { easy: 'やさしい', normal: 'ふつう', hard: 'むずかしい' };
const REPLY_MS = 450;

const $ = (selector) => document.querySelector(selector);

export default class TsumeUI {
    constructor(ui) {
        this.ui = ui;
        this.progress = loadProgress();
        this.index = 0;
        this.timer = null;
        this.bind();
    }

    bind() {
        $('#open-tsume').addEventListener('click', () => this.showList());
        $('#tsume-back').addEventListener('click', () => this.close());
        $('#tsume-list-button').addEventListener('click', () => this.showList());
        $('#tsume-tabs').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-value]');
            if (!button) return;
            this.progress.level = button.dataset.value;
            saveProgress(this.progress);
            this.renderList();
        });
        $('#tsume-grid').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-index]');
            if (button) this.open(Number(button.dataset.index));
        });
        $('#tsume-board').addEventListener('click', (event) => {
            const sq = this.pointAt(event);
            if (sq !== null) this.onPoint(sq);
        });
        $('#tsume-undo').addEventListener('click', () => this.takeBack());
        $('#tsume-hint').addEventListener('click', () => this.hint());
        $('#tsume-answer').addEventListener('click', () => this.answer());
        $('#tsume-reset').addEventListener('click', () => this.open(this.index));
        $('#tsume-next').addEventListener('click', () => this.next());
    }

    // ---- 画面の切り替え ----

    stopTimer() {
        clearTimeout(this.timer);
        this.timer = null;
    }

    show(id) {
        this.stopTimer();
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        for (const screen of ['#screen-title', '#screen-game', '#screen-tsume-list', '#screen-tsume']) $(screen).hidden = screen !== id;
    }

    close() {
        this.show('#screen-title');
        this.ui.showTitle();
    }

    showList() {
        this.show('#screen-tsume-list');
        this.renderList();
    }

    renderList() {
        const { level, solved } = this.progress;
        const list = PROBLEMS[level];
        $('#tsume-tabs').innerHTML = Object.entries(LEVELS).map(([id, label]) => `<button type="button" role="radio" data-value="${id}" aria-checked="${id === level}">${label}</button>`).join('');
        $('#tsume-count').textContent = `${list.filter(p => solved.has(p.p)).length} / ${list.length}`;
        $('#tsume-grid').innerHTML = list.map((p, i) => {
            const done = solved.has(p.p);
            return `<button type="button" data-index="${i}" class="${done ? 'done' : ''}" aria-label="第${i + 1}問${done ? '（解けた）' : ''}">${i + 1}${done ? '<span aria-hidden="true">✓</span>' : ''}</button>`;
        }).join('');
    }

    // 問題を最初の局面から始める
    open(index) {
        this.index = index;
        this.data = PROBLEMS[this.progress.level][index];
        this.problem = new Problem(this.data.p);
        this.state = this.problem.initial();
        this.first = true;       // 次の黒の手が初手か
        this.last = -1;          // 直前に打った点（盤の番号）
        this.placed = -1;
        this.hinted = -1;
        this.failed = null;      // 失敗した手を打ったあとの、戻すための状態
        this.busy = false;       // 白の応手と答えの再生の間
        this.watched = false;    // 答えを見た問題は、解けたことにしない
        this.done = false;
        this.show('#screen-tsume');
        this.message(this.goal());
        this.render();
    }

    goal() {
        return this.problem.kill ? '黒の番です。白を取ってください' : '黒の番です。黒を生きてください';
    }

    next() {
        const list = PROBLEMS[this.progress.level];
        if (this.index + 1 < list.length) this.open(this.index + 1);
        else this.showList();
    }

    // ---- 打つ ----

    // 押した場所に一番近い交点（盤の外なら null）
    pointAt(event) {
        const rect = $('#tsume-board').getBoundingClientRect();
        const ext = boardExtent(SIZE);
        const x = (event.clientX - rect.left) / rect.width * ext - MARGIN;
        const y = (event.clientY - rect.top) / rect.height * ext - MARGIN;
        const c = Math.round(x);
        const r = Math.round(y);
        if (c < 0 || r < 0 || c >= SIZE || r >= SIZE || Math.abs(x - c) > 0.62 || Math.abs(y - r) > 0.62) return null;
        return r * SIZE + c;
    }

    playable() {
        return !this.busy && !this.done && !this.failed;
    }

    onPoint(sq) {
        if (!this.playable()) return;
        const i = this.problem.local(sq);
        const { board, ko } = this.state;
        if (i < 0) {
            if (this.data.p[sq] === '.') this.message('そこは問題の外です。囲みの中に打ってください');
            return;
        }
        if (board[i] !== 0) return;
        const move = i === ko ? null : this.problem.play(board, i, BLACK);
        if (!move) {
            music.play('error');
            this.message(i === ko ? 'コウなので、すぐには取り返せません' : 'そこには打てません（自殺手）');
            return;
        }
        this.play(i, move);
    }

    // 打った手を盤に反映する（音と、置いた石の動き）
    apply(i, move) {
        this.state = move;
        this.last = this.problem.points[i];
        this.placed = Motion.enabled() ? this.last : -1;
        this.hinted = -1;
        music.play(move.captured.length ? 'capture' : 'place');
    }

    play(i, move) {
        const before = { state: this.state, first: this.first, last: this.last };
        // 初手は答えが1つだけ。あとの手は、結果が変わらない手ならどれでもよい
        const good = this.first ? this.problem.points[i] === this.data.k : this.problem.holds(move);
        this.apply(i, move);
        this.first = false;
        if (!good) {
            this.failed = before;
            music.play('error');
            this.message(`${this.problem.kill ? 'その手では白が生きます' : 'その手では黒が取られます'}。「1手戻す」で戻せます`, 'bad');
        } else if (this.problem.settled(move)) {
            this.solved();
        } else {
            this.reply();
        }
        this.render();
    }

    // 白の応手を打つ
    answerAsWhite() {
        const r = this.problem.reply(this.state);
        this.apply(r.i, r);
    }

    reply() {
        this.busy = true;
        this.message('白が応じます');
        this.timer = setTimeout(() => {
            this.answerAsWhite();
            this.busy = false;
            this.message('黒の番です');
            this.render();
        }, REPLY_MS);
    }

    solved() {
        this.done = true;
        const result = this.problem.kill ? '白は生きられません' : '黒は生きています';
        if (this.watched) {
            this.message(`${result}（答え）`);
        } else {
            this.progress.solved.add(this.data.p);
            saveProgress(this.progress);
            this.message(`正解。${result}`, 'good');
            music.play('win');
        }
    }

    takeBack() {
        if (!this.failed) return;
        const { state, first, last } = this.failed;
        this.failed = null;
        this.state = state;
        this.first = first;
        this.last = last;
        music.play('cancel');
        this.message('黒の番です');
        this.render();
    }

    // 次の黒の手（初手は答えの手）
    solutionMove() {
        if (!this.first) return this.problem.solution(this.state);
        const i = this.problem.local(this.data.k);
        return { i, ...this.problem.play(this.state.board, i, BLACK) };
    }

    hint() {
        if (this.busy || this.done) return;
        this.takeBack();
        const move = this.solutionMove();
        if (!move) return;
        this.hinted = this.problem.points[move.i];
        this.message(`ヒント：${sqName(this.hinted, SIZE)} に打ちます`);
        this.render();
    }

    // 最初の局面から、決まるまで順に打って見せる
    answer() {
        if (this.busy) return;
        this.open(this.index);
        this.watched = true;
        this.busy = true;
        this.message('答えを見ています');
        const step = (black) => {
            this.timer = setTimeout(() => {
                let settled = false;
                if (black) {
                    const move = this.solutionMove();
                    this.apply(move.i, move);
                    this.first = false;
                    settled = this.problem.settled(move);
                } else {
                    this.answerAsWhite();
                }
                if (settled) {
                    this.busy = false;
                    this.solved();
                } else step(!black);
                this.render();
            }, REPLY_MS * 2);
        };
        step(true);
    }

    message(text, kind = '') {
        const el = $('#tsume-message');
        el.textContent = text;
        el.className = `tsume-message ${kind}`;
    }

    // ---- 描く ----

    render() {
        const parts = [boardBaseSvg(SIZE)];
        const wall = { b: BLACK, w: WHITE };
        [...this.data.p].forEach((ch, sq) => {
            const i = this.problem.local(sq);
            const color = i < 0 ? wall[ch] : this.state.board[i];
            if (color) parts.push(stoneAt(sq, SIZE, color, this.placed === sq ? 'drop' : ''));
        });
        if (this.last >= 0) {
            const [x, y] = pointXY(this.last, SIZE);
            parts.push(`<circle class="last" cx="${x}" cy="${y}" r="0.2" stroke-width="0.07"/>`);
        }
        if (this.hinted >= 0) {
            const [x, y] = pointXY(this.hinted, SIZE);
            parts.push(`<circle class="recommended" cx="${x}" cy="${y}" r="0.44" stroke-width="0.1"/>`);
        }
        this.placed = -1;
        const board = $('#tsume-board');
        const ext = boardExtent(SIZE);
        board.setAttribute('viewBox', `0 0 ${ext} ${ext}`);
        board.innerHTML = parts.join('');
        board.classList.toggle('mine', this.playable());
        const done = this.progress.solved.has(this.data.p) ? ' ✓' : '';
        $('#tsume-title').textContent = `${this.problem.kill ? '黒先で取る' : '黒先で生きる'} 第${this.index + 1}問${done}`;
        $('#tsume-undo').disabled = !this.failed;
        $('#tsume-hint').disabled = this.busy || this.done;
        $('#tsume-answer').disabled = this.busy;
    }
}
