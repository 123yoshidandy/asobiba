/**
 * 詰将棋の画面（問題の一覧と、1問を解く画面）。通常の対局（ui.js）とは別の画面で、対局の状態や保存には触れない
 * - 攻め方（先手）を人が指し、玉方は詰むまでがいちばん長くなる手で応じる
 * - 詰まなくなる手を指したら知らせて、その手の前に戻せる。ヒント（動かす駒、もう一度で手）・答え・最初から・次の問題
 */

import { Position, SENTE, GOTE, OU, PROMOTE, SIZE, HAND_TYPES, sideOf, typeOf, moveFrom, moveTo, isDrop, dropType, isPromote } from './rules.js';
import { pieceHtml } from './art.js';
import { PIECE_NAME, KAN, squareName } from './notation.js';
import { PROBLEMS } from './tsume-data.js';
import { attackerMove, defenderMove, mated, isMate, escapeMove } from './tsume.js';
import { attacksFrom, blockedReason, moveInfo } from './game-view.js';
import { loadProgress, saveProgress } from './tsume-progress.js';
import { music } from './music.js';
import * as Motion from './motion/motion.js';

const LENGTHS = Object.keys(PROBLEMS).map(Number);
const REPLY_MS = 450;

const $ = (selector) => document.querySelector(selector);

export default class TsumeUI {
    constructor(ui) {
        this.ui = ui;
        this.progress = loadProgress();
        if (!PROBLEMS[this.progress.length]) this.progress.length = LENGTHS[0];
        this.index = 0;
        this.timer = null;
        this.pending = null;   // 成るかどうかを聞いている手 { plain, promote }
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
            if (cell) this.onCell(Number(cell.dataset.sq));
        });
        $('#tsume-hand-bottom').addEventListener('click', (event) => {
            const chip = event.target.closest('[data-drop]');
            if (chip) this.onHand(Number(chip.dataset.drop));
        });
        $('#promote-yes').addEventListener('click', () => this.answerPromote(true));
        $('#promote-no').addEventListener('click', () => this.answerPromote(false));
        $('#promote').addEventListener('close', () => { this.pending = null; });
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
        $('#tsume-tabs').innerHTML = LENGTHS.map(n => `<button type="button" role="radio" data-value="${n}" aria-checked="${n === length}">${n}手詰</button>`).join('');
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
        this.pos = Position.fromSfen(this.problem.p);
        this.left = (this.progress.length + 1) / 2;  // 攻め方の残りの手の数
        this.selected = null;  // { from } か { drop }
        this.peek = null;      // 利きを見ている玉方の駒
        this.hinted = null;    // ヒントの駒 { from } か { drop }。2回目は行き先 to も
        this.last = null;
        this.placed = null;
        this.failed = null;    // 詰まなくなった手を指したあとの、戻すための状態
        this.busy = false;     // 玉方の応手と答えの再生の間
        this.watched = false;  // 答えを見た問題は、解けたことにしない
        this.done = false;
        this.show('#screen-tsume');
        this.message('王手をかけて詰ませます');
        this.render();
    }

    next() {
        const list = PROBLEMS[this.progress.length];
        if (this.index + 1 < list.length) this.open(this.index + 1);
        else this.showList();
    }

    // ---- 指す ----

    playable() {
        return !this.busy && !this.done && !this.failed;
    }

    movesFor(selected) {
        if (!selected) return [];
        return this.pos.legalMoves().filter(m => (selected.drop ? isDrop(m) && dropType(m) === selected.drop : moveFrom(m) === selected.from));
    }

    // 指せない理由を、知らせの欄に出す。出したら true
    explain(to = null) {
        const view = { board: this.pos.board, current: SENTE, check: false, moves: this.pos.legalMoves().map(moveInfo) };
        const why = blockedReason(view, this.selected, to);
        if (!why) return false;
        music.play('error');
        this.message(why, 'bad');
        return true;
    }

    // 玉方の駒の利きを見るだけの表示
    togglePeek(sq) {
        this.peek = this.peek?.sq === sq ? null : { sq, key: this.pos.board.join() };
        if (this.peek) music.play('select');
        this.selected = null;
        this.render();
    }

    onCell(sq) {
        const p = this.pos.board[sq];
        const own = p && sideOf(p) === SENTE;
        const takes = this.playable() && this.movesFor(this.selected).some(m => moveTo(m) === sq);
        if (p && !own && !takes) return this.togglePeek(sq);
        this.peek = null;
        if (!this.playable()) return this.render();
        if (this.selected) {
            const targets = this.movesFor(this.selected).filter(m => moveTo(m) === sq);
            if (targets.length) {
                if (targets.length === 2) this.askPromote(targets);
                else this.play(targets[0]);
                return;
            }
            if (!own && this.explain(sq)) {
                this.selected = null;
                return this.render();
            }
            const same = this.selected.from === sq;
            this.selected = !same && own ? { from: sq } : null;
            if (!this.selected) music.play('cancel');
            else if (!this.explain()) music.play('select');
        } else if (own) {
            this.selected = { from: sq };
            if (!this.explain()) music.play('select');
        }
        this.render();
    }

    onHand(type) {
        if (!this.playable()) return;
        this.selected = this.selected?.drop === type ? null : { drop: type };
        music.play(this.selected ? 'select' : 'cancel');
        this.render();
    }

    askPromote(targets) {
        const type = typeOf(this.pos.board[moveFrom(targets[0])]);
        this.pending = { promote: targets.find(isPromote), plain: targets.find(m => !isPromote(m)) };
        $('#promote-yes').innerHTML = `${pieceHtml(SENTE, type + PROMOTE)}成る`;
        $('#promote-no').innerHTML = `${pieceHtml(SENTE, type)}成らない`;
        $('#promote').showModal();
    }

    answerPromote(promote) {
        const pending = this.pending;
        if (!pending) return;
        this.pending = null;
        $('#promote').close();
        this.play(promote ? pending.promote : pending.plain);
    }

    // 指した手を盤に反映する（音と、置いた駒の動き）
    apply(m) {
        const capture = !isDrop(m) && !!this.pos.board[moveTo(m)];
        this.pos.make(m);
        this.last = { from: isDrop(m) ? -1 : moveFrom(m), to: moveTo(m) };
        this.placed = Motion.enabled() ? moveTo(m) : null;
        this.selected = null;
        this.hinted = null;
        music.play(capture ? 'capture' : 'place');
    }

    play(m) {
        const before = { sfen: this.pos.toSfen(), left: this.left, last: this.last };
        // 1手目は答えが1つだけ。あとの手は、残りの手数で詰む手ならどれでもよい
        const first = this.left === (this.progress.length + 1) / 2;
        this.apply(m);
        const check = this.pos.inCheck();
        const good = first ? m === this.problem.k : check && mated(this.pos, this.left - 1);
        if (!good) {
            this.failed = before;
            music.play('error');
            this.message(check ? 'その手では詰みません。「1手戻す」で戻せます' : '王手ではありません。「1手戻す」で戻せます', 'bad');
            if (check) this.showEscape(moveTo(m));
        } else {
            this.left--;
            if (isMate(this.pos)) this.solved();
            else this.reply();
        }
        this.render();
    }

    // 詰まなくなった王手には、玉方の逃れる手を1手見せる（「1手戻す」は、見せる前でも押せる）
    showEscape(to) {
        const move = escapeMove(this.pos, this.left - 1, to);
        if (move === null) return;
        this.timer = setTimeout(() => {
            this.apply(move);
            this.message('こう受けられると詰みません。「1手戻す」で戻せます', 'bad');
            this.render();
        }, REPLY_MS);
    }

    reply() {
        this.busy = true;
        this.message('玉方が応じます');
        this.timer = setTimeout(() => {
            this.apply(defenderMove(this.pos, this.left));
            this.busy = false;
            this.message(`あなたの番です（あと${this.left * 2 - 1}手）`);
            this.render();
        }, REPLY_MS);
    }

    solved() {
        this.done = true;
        if (this.watched) {
            this.message('詰み（答え）');
        } else {
            this.progress.solved.add(this.problem.p);
            saveProgress(this.progress);
            this.message('正解。詰みました', 'good');
            music.play('win');
        }
    }

    takeBack() {
        if (!this.failed) return;
        this.stopTimer();
        const { sfen, left, last } = this.failed;
        this.failed = null;
        this.pos = Position.fromSfen(sfen);
        this.left = left;
        this.last = last;
        music.play('cancel');
        this.message(`あなたの番です（あと${this.left * 2 - 1}手）`);
        this.render();
    }

    solutionMove() {
        return this.left === (this.progress.length + 1) / 2 ? this.problem.k : attackerMove(this.pos, this.left);
    }

    hint() {
        if (this.busy || this.done) return;
        this.takeBack();
        const m = this.solutionMove();
        if (m === null) return;
        // 1回目は駒だけ、もう一度押すと行き先（成るかどうか）まで
        const full = !!this.hinted;
        this.hinted = isDrop(m) ? { drop: dropType(m) } : { from: moveFrom(m) };
        this.selected = null;
        const piece = isDrop(m) ? `持ち駒の${PIECE_NAME[dropType(m)]}` : `${squareName(moveFrom(m))}の${PIECE_NAME[typeOf(this.pos.board[moveFrom(m)])]}`;
        if (full) {
            this.hinted.to = moveTo(m);
            const promote = !isDrop(m) && isPromote(m) ? '成ります' : '';
            this.message(`ヒント：${piece}を${squareName(moveTo(m))}${isDrop(m) ? 'に打ちます' : `に動かし${promote ? 'て' + promote : 'ます'}`}`);
        } else {
            this.message(`ヒント：${piece}を${isDrop(m) ? '打ちます' : '動かします'}`);
        }
        this.render();
    }

    // 最初の局面から、詰みまで順に指して見せる
    answer() {
        if (this.busy) return;
        this.open(this.index);
        this.watched = true;
        this.busy = true;
        this.message('答えを見ています');
        const step = (attack) => {
            this.timer = setTimeout(() => {
                if (attack) {
                    this.apply(this.solutionMove());
                    this.left--;
                } else {
                    this.apply(defenderMove(this.pos, this.left));
                }
                if (attack && isMate(this.pos)) {
                    this.busy = false;
                    this.solved();
                } else step(!attack);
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
        this.renderBoard();
        this.renderHands();
        const done = this.progress.solved.has(this.problem.p) ? ' ✓' : '';
        $('#tsume-title').textContent = `${this.progress.length}手詰 第${this.index + 1}問${done}`;
        $('#tsume-undo').disabled = !this.failed;
        $('#tsume-hint').disabled = this.busy || this.done;
        $('#tsume-answer').disabled = this.busy;
    }

    renderBoard() {
        const playable = this.playable();
        const peek = this.peek?.key === this.pos.board.join() ? this.peek.sq : null;
        const threats = new Set(peek === null ? [] : attacksFrom(this.pos.board, peek));
        const targets = new Set(playable ? this.movesFor(this.selected).map(moveTo) : []);
        const checkSq = this.pos.inCheck() ? this.pos.kings[this.pos.side] : -1;
        const parts = [];
        for (let i = 0; i < SIZE; i++) parts.push(`<span class="coord file">${SIZE - i}</span>`);
        parts.push('<span class="coord corner"></span>');
        for (let r = 0; r < SIZE; r++) {
            for (let c = 0; c < SIZE; c++) {
                const sq = r * SIZE + c;
                const p = this.pos.board[sq];
                const cls = ['cell'];
                if (this.last?.to === sq) cls.push('last');
                if (this.last?.from === sq) cls.push('from');
                if (this.selected?.from === sq) cls.push('sel');
                if (sq === checkSq) cls.push('check');
                if (targets.has(sq)) cls.push(p ? 'target capture' : 'target');
                if (this.hinted?.from === sq || this.hinted?.to === sq) cls.push('recommended');
                if (threats.has(sq)) cls.push('threat');
                if (sq === peek) cls.push('peek');
                const piece = p ? pieceHtml(sideOf(p), typeOf(p), { flipped: sideOf(p) === GOTE, cls: this.placed === sq ? 'placed' : '' }) : '';
                const name = squareName(sq);
                const label = p ? `${name} ${sideOf(p) === SENTE ? '攻め方' : '玉方'}の${PIECE_NAME[typeOf(p)]}` : name;
                parts.push(`<button class="${cls.join(' ')}" data-sq="${sq}" aria-label="${label}">${piece}</button>`);
            }
            parts.push(`<span class="coord rank">${KAN[r + 1]}</span>`);
        }
        const dots = [[3, 3], [6, 3], [3, 6], [6, 6]].map(([x, y]) => `<span style="left:calc(${x} * var(--cw));top:calc(${y} * var(--ch))"></span>`).join('');
        $('#tsume-board').innerHTML = `${parts.join('')}<span class="stars" aria-hidden="true">${dots}</span>`;
        $('#tsume-board').classList.toggle('mine', playable);
        this.placed = null;
    }

    renderHands() {
        const playable = this.playable();
        const chips = HAND_TYPES.filter(t => t < OU && this.pos.hands[SENTE][t]).map(t => {
            const n = this.pos.hands[SENTE][t];
            const sel = playable && this.selected?.drop === t ? ' sel' : '';
            const hint = this.hinted?.drop === t ? ' recommended' : '';
            return `<button class="chip${sel}${hint}" data-drop="${t}" ${playable ? '' : 'disabled'} aria-label="${PIECE_NAME[t]}${n > 1 ? ` ${n}枚` : ''}">${pieceHtml(SENTE, t)}${n > 1 ? `<span class="n">${n}</span>` : ''}</button>`;
        }).join('');
        $('#tsume-hand-top').innerHTML = '<span class="who">玉方</span><span class="chips"><span class="none">持ち駒は残り全部</span></span>';
        $('#tsume-hand-bottom').innerHTML = `<span class="who">攻め方</span><span class="chips">${chips || '<span class="none">持ち駒なし</span>'}</span>`;
    }
}
