/**
 * 詰めチェスの画面（問題の一覧と、1問を解く画面）。通常の対局（ui.js）とは別の画面で、対局の状態や保存には触れない
 * - 白（攻め方）を人が指し、黒は詰むまでがいちばん長くなる手で応じる
 * - 詰まなくなる手を指したら知らせて、その手の前に戻せる。ヒント（動かす駒、もう一度で手）・答え・最初から・次の問題
 */

import { Position, moveFrom, moveTo, movePromo, moveToUci, sqName } from './rules.js';
import { pieceSvg, PIECE_NAME, COLOR_NAME } from './art.js';
import { PROBLEMS } from './tsume-data.js';
import { attackerMove, defenderMove, mated, escapeMove } from './tsume.js';
import { attacksFrom } from './game-view.js';
import { loadProgress, saveProgress } from './tsume-progress.js';
import { music } from './music.js';
import * as Motion from './motion/motion.js';

const LENGTHS = Object.keys(PROBLEMS).map(Number);
const REPLY_MS = 450;
const FILES = 'abcdefgh';

const $ = (selector) => document.querySelector(selector);
const findUci = (pos, uci) => pos.legalMoves().find(m => moveToUci(m) === uci) ?? null;
const codeAt = (pos, index) => pos.toArray()[index];

export default class TsumeUI {
    constructor(ui) {
        this.ui = ui;
        this.progress = loadProgress();
        if (!PROBLEMS[this.progress.length]) this.progress.length = LENGTHS[0];
        this.index = 0;
        this.timer = null;
        this.pending = null;   // 成る駒を選んでいる手 { from, to }
        this.bind();
    }

    bind() {
        $('#open-tsume').addEventListener('click', () => this.showList());
        $('#tsume-back').addEventListener('click', () => this.close());
        $('#tsume-list-button').addEventListener('click', () => this.showList());
        $('#tsume-tabs').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-value]');
            if (!button) return;
            this.progress.length = Number(button.dataset.value);
            saveProgress(this.progress);
            this.renderList();
        });
        $('#tsume-grid').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-index]');
            if (button) this.open(Number(button.dataset.index));
        });
        $('#tsume-board').addEventListener('click', (event) => {
            const cell = event.target.closest('[data-sq]');
            if (cell) this.onCell(cell.dataset.sq);
        });
        $('#promo-choices').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-promo]');
            if (!button || !this.pending) return;
            const { from, to } = this.pending;
            this.pending = null;
            $('#promo').close();
            this.play(from + to + button.dataset.promo);
        });
        $('#promo').addEventListener('close', () => { this.pending = null; });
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
        const { length, solved } = this.progress;
        const list = PROBLEMS[length];
        $('#tsume-tabs').innerHTML = LENGTHS.map(n => `<button type="button" role="radio" data-value="${n}" aria-checked="${n === length}">${n}手詰め</button>`).join('');
        $('#tsume-count').textContent = `${list.filter(p => solved.has(p.p)).length} / ${list.length}`;
        $('#tsume-grid').innerHTML = list.map((p, i) => {
            const done = solved.has(p.p);
            return `<button type="button" data-index="${i}" class="${done ? 'done' : ''}" aria-label="第${i + 1}問${done ? '（解けた）' : ''}">${i + 1}${done ? '<span aria-hidden="true">✓</span>' : ''}</button>`;
        }).join('');
    }

    // 問題を最初の局面から始める
    open(index) {
        this.index = index;
        this.problem = PROBLEMS[this.progress.length][index];
        this.pos = new Position(this.problem.p);
        this.left = this.progress.length;  // 白の残りの手数
        this.selected = null;
        this.peek = null;
        this.hintSquare = null;
        this.hintTarget = null;  // ヒントを2回押したときの行き先
        this.last = null;
        this.anim = null;
        this.failed = null;    // 詰まなくなった手を指したあとの、戻すための状態
        this.busy = false;     // 黒の応手と答えの再生の間
        this.watched = false;  // 答えを見た問題は、解けたことにしない
        this.done = false;
        this.show('#screen-tsume');
        this.message('白の番です');
        this.render();
    }

    next() {
        const list = PROBLEMS[this.progress.length];
        if (this.index + 1 < list.length) this.open(this.index + 1);
        else this.showList();
    }

    // ---- 指す ----

    // 黒の駒の利きを見るだけの表示
    togglePeek(sq) {
        const board = this.pos.toArray();
        this.peek = this.peek?.sq === sq ? null : { sq, key: board.join() };
        if (this.peek) music.play('select');
        this.selected = null;
        this.render();
    }

    onCell(sq) {
        const piece = codeAt(this.pos, (8 - Number(sq[1])) * 8 + FILES.indexOf(sq[0]));
        const takes = !this.busy && !this.done && !this.failed && this.selected
            && this.pos.legalMoves().some(m => sqName(moveFrom(m)) === this.selected && sqName(moveTo(m)) === sq);
        if (piece && piece === piece.toLowerCase() && !takes) return this.togglePeek(sq);
        this.peek = null;
        if (this.busy || this.done || this.failed) return this.render();
        const code = codeAt(this.pos, (8 - Number(sq[1])) * 8 + FILES.indexOf(sq[0]));
        const moves = this.pos.legalMoves();
        if (this.selected) {
            const targets = moves.filter(m => sqName(moveFrom(m)) === this.selected && sqName(moveTo(m)) === sq);
            if (targets.length) {
                if (targets.some(movePromo)) this.askPromotion(this.selected, sq);
                else this.play(this.selected + sq);
                return;
            }
        }
        const own = code && code === code.toUpperCase();
        if (own && sq !== this.selected) {
            this.selected = sq;
            music.play('select');
        } else {
            if (this.selected) music.play('cancel');
            this.selected = null;
        }
        this.render();
    }

    askPromotion(from, to) {
        this.pending = { from, to };
        $('#promo-choices').innerHTML = ['q', 'r', 'b', 'n'].map(c =>
            `<button type="button" data-promo="${c}" aria-label="${PIECE_NAME[c]}">${pieceSvg(c.toUpperCase())}<span>${PIECE_NAME[c]}</span></button>`).join('');
        $('#promo').showModal();
    }

    // 指した手を盤に反映する（音と、滑る動き）
    apply(move) {
        const uci = moveToUci(move);
        const from = uci.slice(0, 2);
        const to = uci.slice(2, 4);
        const capture = !!codeAt(this.pos, (8 - Number(to[1])) * 8 + FILES.indexOf(to[0]));
        this.pos.make(move);
        this.last = { from, to };
        this.anim = Motion.enabled() ? this.last : null;
        this.selected = null;
        this.hintSquare = null;
        this.hintTarget = null;
        music.play(capture ? 'capture' : 'place');
    }

    play(uci) {
        const move = findUci(this.pos, uci);
        if (move === null) return;
        const before = { fen: this.pos.fen(), left: this.left, last: this.last };
        // 1手目は答えが1つだけ。2手目からは、残りの手数で詰む手ならどれでもよい
        const first = this.left === this.progress.length;
        this.apply(move);
        const good = first ? uci === this.problem.k : mated(this.pos, this.left - 1);
        if (!good) {
            this.failed = before;
            music.play('error');
            this.message('その手では詰みません。「1手戻す」で戻せます', 'bad');
            this.showEscape(uci.slice(2, 4));
        } else {
            this.left--;
            if (!this.pos.legalMoves().length) this.solved();
            else this.reply();
        }
        this.render();
    }

    // 詰まなくなった手には、黒の逃れる手を1手見せる（「1手戻す」は、見せる前でも押せる）
    showEscape(to) {
        const left = this.left - 1;
        // 最後の1手がチェックでなければ、逃げるものがない
        if (!left && !this.pos.inCheck()) return;
        const move = escapeMove(this.pos, left, to);
        if (move === null) return this.message('ステイルメイトになります。「1手戻す」で戻せます', 'bad');
        this.timer = setTimeout(() => {
            this.apply(move);
            this.message('こう受けられると詰みません。「1手戻す」で戻せます', 'bad');
            this.render();
        }, REPLY_MS);
    }

    reply() {
        this.busy = true;
        this.message('黒が応じます');
        this.timer = setTimeout(() => {
            this.apply(defenderMove(this.pos, this.left));
            this.busy = false;
            this.message(`白の番です（あと${this.left}手）`);
            this.render();
        }, REPLY_MS);
    }

    solved() {
        this.done = true;
        if (this.watched) {
            this.message('チェックメイト（答え）');
        } else {
            this.progress.solved.add(this.problem.p);
            saveProgress(this.progress);
            this.message('正解。チェックメイトです', 'good');
            music.play('win');
        }
    }

    takeBack() {
        if (!this.failed) return;
        this.stopTimer();
        const { fen, left, last } = this.failed;
        this.failed = null;
        this.pos = new Position(fen);
        this.left = left;
        this.last = last;
        music.play('cancel');
        this.message(`白の番です（あと${this.left}手）`);
        this.render();
    }

    hint() {
        if (this.busy || this.done) return;
        this.takeBack();
        const move = this.solutionMove();
        if (move === null) return;
        // 1回目は駒だけ、もう一度押すと行き先（成る駒）まで
        const full = !!this.hintSquare;
        this.hintSquare = sqName(moveFrom(move));
        this.hintTarget = full ? sqName(moveTo(move)) : null;
        this.selected = null;
        const promo = movePromo(move) ? `（${PIECE_NAME[moveToUci(move)[4]]}に成る）` : '';
        this.message(full ? `ヒント：${this.hintSquare} の駒を ${this.hintTarget} へ${promo}` : `ヒント：${this.hintSquare} の駒を動かします`);
        this.render();
    }

    solutionMove() {
        return this.left === this.progress.length ? findUci(this.pos, this.problem.k) : attackerMove(this.pos, this.left);
    }

    // 最初の局面から、詰みまで順に指して見せる
    answer() {
        if (this.busy) return;
        this.open(this.index);
        this.watched = true;
        this.busy = true;
        this.message('答えを見ています');
        const step = (white) => {
            this.timer = setTimeout(() => {
                if (white) {
                    this.apply(this.solutionMove());
                    this.left--;
                } else {
                    this.apply(defenderMove(this.pos, this.left));
                }
                if (white && !this.pos.legalMoves().length) {
                    this.busy = false;
                    this.solved();
                } else step(!white);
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
        const board = this.pos.toArray();
        const playable = !this.busy && !this.done && !this.failed;
        const legal = playable ? this.pos.legalMoves() : [];
        const targets = new Set(legal.filter(m => sqName(moveFrom(m)) === this.selected).map(m => sqName(moveTo(m))));
        const movable = new Set(legal.map(m => sqName(moveFrom(m))));
        const check = this.pos.inCheck() ? sqName(this.pos.kings[this.pos.turn]) : null;
        const peek = this.peek?.key === board.join() ? this.peek.sq : null;
        const threats = new Set(peek === null ? [] : attacksFrom(board, (8 - Number(peek[1])) * 8 + FILES.indexOf(peek[0])));
        const anim = this.anim;
        this.anim = null;
        const cells = [];
        for (let i = 0; i < 64; i++) {
            const row = Math.floor(i / 8);
            const col = i % 8;
            const sq = FILES[col] + (8 - row);
            const code = board[i];
            const cls = ['cell', (row + col) % 2 ? 'dark' : 'light'];
            if (this.last && (this.last.from === sq || this.last.to === sq)) cls.push('last');
            if (sq === this.selected) cls.push('selected');
            if (sq === this.hintSquare || sq === this.hintTarget) cls.push('recommended');
            if (sq === check) cls.push('check');
            if (movable.has(sq)) cls.push('movable');
            if (threats.has(i)) cls.push('threat');
            if (sq === peek) cls.push('peek');
            let piece = '';
            if (code) {
                const slide = anim?.to === sq;
                const style = slide ? ` style="--dx:${FILES.indexOf(anim.from[0]) - col};--dy:${8 - Number(anim.from[1]) - row}"` : '';
                piece = `<span class="pc ${slide ? 'slide' : ''}"${style}>${pieceSvg(code)}</span>`;
            }
            const dot = targets.has(sq) ? `<span class="${code ? 'ring' : 'dot'}"></span>` : '';
            const file = row === 7 ? `<span class="coord file">${sq[0]}</span>` : '';
            const rank = col === 0 ? `<span class="coord rank">${sq[1]}</span>` : '';
            const color = code && COLOR_NAME[code === code.toUpperCase() ? 0 : 1];
            const label = code ? `${sq}（${color}の${PIECE_NAME[code.toLowerCase()]}）` : sq;
            cells.push(`<button class="${cls.join(' ')}" data-sq="${sq}" aria-label="${label}">${file}${rank}${piece}${dot}</button>`);
        }
        $('#tsume-board').innerHTML = cells.join('');
        $('#tsume-board').classList.toggle('mine', playable);
        const done = this.progress.solved.has(this.problem.p) ? ' ✓' : '';
        $('#tsume-title').textContent = `${this.progress.length}手詰め 第${this.index + 1}問${done}`;
        $('#tsume-undo').disabled = !this.failed;
        $('#tsume-hint').disabled = this.busy || this.done;
        $('#tsume-answer').disabled = this.busy;
    }
}
