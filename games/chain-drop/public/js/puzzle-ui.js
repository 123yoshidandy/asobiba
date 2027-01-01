/**
 * 連鎖の問題の画面（時間なし。1組ずつ置いて、決まった手数で全部消す）
 * 途中の手と解いた問題は chain-drop.puzzle に持つ。ふだんのゲームの「続きから」とは別
 */

import { CELL, GEO, COLORS, drawField, drawOrb, text } from './render.js';
import { landing, VISIBLE } from './game.js';
import { PUZZLES } from './puzzle-list.js';
import { PUZZLE_LEVELS, place, playPuzzle, solve, hovering, startMove, shiftMove, turnMove } from './puzzle.js';
import { CPU_LEVEL_LABELS } from './cpu-levels.js';
import { createSwipe } from './gesture.js';
import { load, save } from './storage.js';
import { music, playSong } from './music.js';
import { sendPuzzleResult } from './send-result.js';

const STEP_MS = 260;
const HOVER_Y = VISIBLE - 2;   // 子が上でも見える高さ
const $ = (id) => document.getElementById(id);

export const puzzleId = (level, n) => `${level}-${n + 1}`;

export function normalizeProgress(raw) {
    const n = Object.fromEntries(PUZZLE_LEVELS.map(level => {
        const value = raw?.n?.[level];
        return [level, Number.isInteger(value) && value >= 0 && value < PUZZLES[level].length ? value : 0];
    }));
    return {
        n,
        solved: Array.isArray(raw?.solved) ? raw.solved.filter(id => typeof id === 'string') : [],
        moves: raw?.moves && typeof raw.moves === 'object' ? { ...raw.moves } : {}
    };
}

export default class PuzzleView {
    constructor(ui) {
        this.ui = ui;
        this.progress = normalizeProgress(load('puzzle'));
        this.state = null;
        this.frames = null;
        this.timer = 0;
        this.canvas = $('puzzle-board');
        this.ctx = this.canvas.getContext('2d');
        this.swipe = createSwipe();
        this.pointer = null;
        this.bind();
    }

    get level() { return this.ui.settings.puzzleLevel; }
    get index() { return this.progress.n[this.level]; }
    get problem() { return PUZZLES[this.level][this.index]; }
    get key() { return puzzleId(this.level, this.index); }

    // タイトル画面の問題の番号と記録
    showTitle(active) {
        $('puzzle-pick').hidden = !active;
        if (!active) return;
        const mark = this.progress.solved.includes(this.key) ? '（解いた）' : '';
        $('puzzle-number').textContent = `問題 ${this.index + 1} / ${PUZZLES[this.level].length}${mark}`;
        const here = PUZZLES[this.level].filter((_, i) => this.progress.solved.includes(puzzleId(this.level, i))).length;
        $('record').textContent = `解いた問題 ${this.progress.solved.length} 問（この難しさ ${here} / ${PUZZLES[this.level].length}）`;
        $('start').textContent = this.progress.moves[this.key]?.length ? '続きから解く' : '問題を解く';
    }

    step(dir) {
        const length = PUZZLES[this.level].length;
        this.progress.n[this.level] = (this.index + dir + length) % length;
        this.persist({ level: this.level });
        this.ui.applySettings();
    }

    // ほかのタブの分を消さないように、書く直前に読み直す。解いた印は足し合わせ、
    // 問題の番号（level）と解きかけ（key）は、この画面でいま変えた1つだけを書く
    persist({ level, key } = {}) {
        const raw = load('puzzle');
        const next = normalizeProgress(raw ?? this.progress);
        this.progress.solved = [...new Set([...next.solved, ...this.progress.solved])];
        next.solved = this.progress.solved;
        if (level) next.n[level] = this.progress.n[level];
        if (key) {
            if (this.progress.moves[key]) next.moves[key] = this.progress.moves[key];
            else delete next.moves[key];
        }
        save('puzzle', next);
    }

    open() {
        this.stopSteps();
        this.state = playPuzzle(this.problem, this.progress.moves[this.key]);
        // 解いたところで止まった保存は、はじめから
        if (this.state.cleared) this.state = playPuzzle(this.problem);
        this.move = startMove();
        this.ui.closeDialogs();
        this.ui.showScreen('puzzle');
        this.resize();
        this.update();
        playSong('calm');
    }

    close() {
        this.stopSteps();
        this.state = null;
    }

    stopSteps() {
        clearTimeout(this.timer);
        this.frames = null;
    }

    update() {
        const state = this.state;
        if (!state) return;
        $('puzzle-name').textContent = `${CPU_LEVEL_LABELS[this.level]} ${this.index + 1}`;
        const left = state.pairs.length - state.moves.length;
        $('puzzle-left').textContent = state.stuck ? '消しきれません。1手戻すか最初から' : `あと ${left} 手で全部消す`;
        $('puzzle-undo').disabled = !state.moves.length;
        $('puzzle-reset').disabled = !state.moves.length;
        $('puzzle-hint').disabled = state.stuck;
        this.render();
    }

    render() {
        const { ctx, state } = this;
        if (!ctx || !state) return;
        const k = this.canvas.width / GEO.W;
        ctx.setTransform(k, 0, 0, k, 0, 0);
        ctx.fillStyle = COLORS.bg;
        ctx.fillRect(0, 0, GEO.W, GEO.H);
        const frame = this.frames?.[0];
        const pair = !frame && !state.cleared ? state.pairs[state.moves.length] : null;
        const cur = pair ? { ...hovering(pair, this.move), y: HOVER_Y } : null;
        const ghost = pair && place(state.board, pair, this.move) ? landing({ board: state.board, cur }) : [];
        drawField(ctx, {
            x: GEO.X, y: GEO.Y, cell: CELL, board: frame?.board ?? state.board,
            popping: frame?.popping ?? [], cur, ghost, exit: false
        });
        if (frame?.chain > 1) text(ctx, `${frame.chain} 連鎖`, GEO.X + CELL * 3, GEO.Y + CELL * 4, { size: 30, color: COLORS.gold });
        const mid = GEO.SIDE + 50;
        text(ctx, '置く順', mid, GEO.Y + 8, { size: 15, color: COLORS.muted });
        state.pairs.slice(state.moves.length).forEach((next, i) => {
            const cell = i === 0 ? 34 : 26;
            const top = GEO.Y + 28 + (i ? 84 + (i - 1) * 66 : 0);
            drawOrb(ctx, next.b, mid, top + cell / 2, cell);
            drawOrb(ctx, next.a, mid, top + cell * 1.5, cell);
        });
    }

    resize() {
        if ($('screen-puzzle').hidden) return;
        const rect = $('puzzle-field').getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const scale = Math.min((rect.width - 2) / GEO.W, (rect.height - 2) / GEO.H);
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        this.canvas.style.width = `${Math.floor(GEO.W * scale)}px`;
        this.canvas.style.height = `${Math.floor(GEO.H * scale)}px`;
        this.canvas.width = Math.floor(GEO.W * scale * dpr);
        this.canvas.height = Math.floor(GEO.H * scale * dpr);
        this.swipe.setCell(CELL * scale * 0.9);
        this.render();
    }

    ready() {
        return Boolean(this.state) && !this.frames && !this.state.cleared && !this.state.stuck && !document.querySelector('dialog[open]');
    }

    command(command) {
        if (!this.ready()) return;
        if (command.type === 'move') this.move = shiftMove(this.move, command.dir);
        else if (command.type === 'rotate') this.move = turnMove(this.move, command.dir);
        else if (command.type === 'hard') { this.drop(); return; }
        else return;
        music.play('select', { volume: 0.45 });
        this.render();
    }

    drop() {
        const state = this.state;
        const pair = state.pairs[state.moves.length];
        const result = place(state.board, pair, this.move);
        if (!result) { this.ui.toast('そこには置けません'); return; }
        const moves = [...state.moves, [this.move.x, this.move.rot]];
        this.state = playPuzzle(this.problem, moves);
        if (this.state.cleared) {
            delete this.progress.moves[this.key];
            if (!this.progress.solved.includes(this.key)) this.progress.solved.push(this.key);
            sendPuzzleResult(this.key);
        } else this.progress.moves[this.key] = moves;
        this.persist({ key: this.key });
        this.move = startMove();
        music.play('drop');
        this.frames = this.ui.reduceMotion.matches ? null : result.steps.slice();
        const next = () => {
            this.frames?.shift();
            if (this.frames?.length) {
                if (this.frames[0].popping.length) music.play('pop');
                this.render();
                this.timer = setTimeout(next, STEP_MS);
                return;
            }
            this.frames = null;
            this.update();
            if (this.state.cleared) this.finish();
        };
        this.update();
        this.timer = setTimeout(next, this.frames ? STEP_MS : 0);
    }

    finish() {
        music.play('win');
        $('puzzle-result-note').textContent = `${CPU_LEVEL_LABELS[this.level]}の問題 ${this.index + 1}（${this.state.pairs.length} 手の問題を ${this.state.moves.length} 手で）`;
        this.ui.openDialog($('puzzle-result'));
    }

    undo() {
        if (!this.state?.moves.length || this.frames) return;
        this.rewind(this.state.moves.slice(0, -1));
    }

    rewind(moves) {
        this.stopSteps();
        this.state = playPuzzle(this.problem, moves);
        if (moves.length) this.progress.moves[this.key] = moves;
        else delete this.progress.moves[this.key];
        this.persist({ key: this.key });
        this.move = startMove();
        this.update();
    }

    // 解ける置き方へ、組を合わせる（置くのは自分で）
    hint() {
        if (!this.ready()) return;
        const answer = solve(this.state.board, this.state.pairs.slice(this.state.moves.length));
        if (!answer) { this.ui.toast('この形からは消しきれません。1手戻してください'); return; }
        const [x, rot] = answer[0];
        this.move = { x, rot };
        this.ui.toast('この置き方で解けます');
        this.render();
    }

    bind() {
        // 解けた窓は閉じさせない（閉じると「次の問題」に進めない）
        $('puzzle-result').addEventListener('cancel', (e) => e.preventDefault());
        $('puzzle-prev').addEventListener('click', () => this.step(-1));
        $('puzzle-next').addEventListener('click', () => this.step(1));
        $('puzzle-undo').addEventListener('click', () => this.undo());
        $('puzzle-reset').addEventListener('click', () => { if (this.state) this.rewind([]); });
        $('puzzle-hint').addEventListener('click', () => this.hint());
        $('puzzle-home').addEventListener('click', () => this.ui.showTitle());
        $('puzzle-again').addEventListener('click', () => { $('puzzle-result').close(); this.rewind([]); });
        $('puzzle-forward').addEventListener('click', () => { $('puzzle-result').close(); this.step(1); this.open(); });
        $('puzzle-result-home').addEventListener('click', () => { $('puzzle-result').close(); this.ui.showTitle(); });
        $('puzzle-pad').addEventListener('click', (e) => {
            const act = e.target.closest('.pad-btn')?.dataset.act;
            if (act === 'left' || act === 'right') this.command({ type: 'move', dir: act === 'left' ? -1 : 1 });
            else if (act === 'ccw' || act === 'cw') this.command({ type: 'rotate', dir: act === 'cw' ? 1 : -1 });
            else if (act === 'hard') this.command({ type: 'hard' });
        });
        const field = $('puzzle-field');
        field.addEventListener('pointerdown', (e) => {
            if (!this.ready() || e.button > 0 || this.pointer !== null) return;
            this.pointer = e.pointerId;
            try { field.setPointerCapture(e.pointerId); } catch { /* 取れなくても遊べる */ }
            this.swipe.down(e.clientX, e.clientY, e.timeStamp);
            e.preventDefault();
        });
        field.addEventListener('pointermove', (e) => {
            if (e.pointerId === this.pointer) this.swipe.move(e.clientX, e.clientY, e.timeStamp).forEach(c => this.command(c));
        });
        const up = (e) => {
            if (e.pointerId !== this.pointer) return;
            this.pointer = null;
            const commands = e.type === 'pointercancel' ? this.swipe.cancel() : this.swipe.up(e.clientX, e.clientY, e.timeStamp);
            commands.forEach(c => this.command(c));
        };
        field.addEventListener('pointerup', up);
        field.addEventListener('pointercancel', up);
        field.addEventListener('contextmenu', (e) => e.preventDefault());
        window.addEventListener('resize', () => this.resize());
        window.addEventListener('orientationchange', () => setTimeout(() => this.resize(), 200));
    }
}
