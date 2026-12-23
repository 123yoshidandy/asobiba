/**
 * コナネ（2人）の進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（乱数は使わない）
 *
 * ルールは rules.js の冒頭に書いた。進行は 3 つの段階：
 *   open1：黒が、石を1つ取り除く／open2：白が、空いたマスの隣の白の石を1つ取り除く／play：石を飛ばして動かす（動けない側が負け）
 */

import { FIRST, SIDE_NAME, sideOfSeat, otherSide, normalizeSize, startBoard, openingRemovals, replyRemovals, legalMoves, findMove, boardAfter, countPieces, coordName } from './rules.js';
import { withClock } from './clock-kit.js';

export const PLAYERS = 2;
const MAX_LOGS = 500;
const MAX_EVENTS = 150;

export const COMMAND_FIELDS = { remove: ['sq'], move: ['from', 'to'] };

class Game {
    // players: [{ name, isCPU, cpuLevel }]（黒の席は options.firstSeat、既定は席0。options.size：盤の一辺 6 か 8）
    constructor(players, options = {}) {
        if (players.length !== PLAYERS) throw new Error('2人で遊びます');
        this.options = { ...options, size: normalizeSize(options.size) };
        this.n = this.options.size;
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, cpuLevel: p.cpuLevel ?? null }));
        this.board = startBoard(this.n);
        this.firstSeat = options.firstSeat === 1 ? 1 : 0;
        this.current = this.firstSeat;
        this.captured = [0, 0];     // 席ごとに、これまでに飛び越えて取った石の数
        this.ply = 0;               // 受け付けた手の数（最初の2手の取り除きも数える）
        this.phase = 'open1';       // open1・open2・play・end
        this.gap = -1;              // 黒が最初に取り除いたマス
        this.winner = null;         // 勝った席
        this.winReason = null;      // 'stuck'（相手が動けない）
        this.lastMove = null;       // 取り除き：{ type:'remove', seat, sq }／動き：{ type:'move', seat, from, to, captured }
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;     // 上限で前から捨てた行の数
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
    }

    isOver() {
        return this.phase === 'end';
    }

    actors() {
        return this.isOver() ? [] : [this.current];
    }

    // その席の陣営（黒の席だけ 1）
    seatSide(seat) {
        return sideOfSeat(seat, this.firstSeat);
    }

    // 今の手番の、動かせるすべての手 [{ from, to, capture, over }]（動かす段階だけ）
    moves() {
        return this.phase === 'play' ? legalMoves(this.board, this.seatSide(this.current), this.n) : [];
    }

    // 今、取り除ける石（取り除く段階だけ）
    removable() {
        if (this.phase === 'open1') return openingRemovals(this.n);
        if (this.phase === 'open2') return replyRemovals(this.board, this.gap, this.n);
        return [];
    }

    // 盤上の石の数（席ごと）
    pieces() {
        const counts = countPieces(this.board);
        return [counts[this.seatSide(0)], counts[this.seatSide(1)]];
    }

    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.isOver()) return this.fail('ゲームは終わっています');
        if (!this.actors().includes(playerId)) return this.fail('今はあなたの番ではありません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        const cells = this.n * this.n;
        const valid = (v) => Number.isInteger(v) && v >= 0 && v < cells;
        if (command.type === 'remove') {
            const { sq } = command;
            if (this.phase === 'play') return this.fail('石を取り除くのは、最初の2手だけです');
            if (!valid(sq)) return this.fail('マスが正しくありません');
            if (!this.removable().includes(sq)) return this.fail('その石は取り除けません');
            this.remove(playerId, sq);
            this.commands.push({ playerId, command: { type: 'remove', sq } });
            return true;
        }
        if (command.type === 'move') {
            const { from, to } = command;
            if (this.phase !== 'play') return this.fail('まず、石を取り除きます');
            if (!valid(from) || !valid(to)) return this.fail('マスが正しくありません');
            if (this.board[from] !== this.seatSide(playerId)) return this.fail('そこにあなたの石はありません');
            const move = findMove(this.board, from, to, this.n);
            if (!move) return this.fail('そこへは動かせません');
            this.move(playerId, move);
            this.commands.push({ playerId, command: { type: 'move', from, to } });
            return true;
        }
        return this.fail('操作が正しくありません');
    }

    remove(seat, sq) {
        const side = this.seatSide(seat);
        this.board[sq] = 0;
        this.ply++;
        this.lastMove = { type: 'remove', seat, sq, side };
        this.log(`${this.players[seat].name}：${coordName(sq, this.n)}の石を取り除く`);
        this.pushEvent({ type: 'remove', seat, sq, side });
        if (this.phase === 'open1') {
            this.gap = sq;
            this.phase = 'open2';
            this.current = 1 - seat;
            return;
        }
        this.phase = 'play';
        this.current = 1 - seat;
        // 最初の手を打つ黒に動ける手がなければ、黒の負け
        if (!legalMoves(this.board, otherSide(side), this.n).length) this.finish(seat, 'stuck');
    }

    move(seat, move) {
        const side = this.seatSide(seat);
        const { board, taken } = boardAfter(this.board, move);
        this.board = board;
        this.captured[seat] += taken.length;
        this.ply++;
        this.lastMove = { type: 'move', seat, from: move.from, to: move.to, captured: [...taken], side };
        this.log(`${this.players[seat].name}：${coordName(move.from, this.n)}→${coordName(move.to, this.n)}（${taken.length}個飛び越える）`);
        this.pushEvent({ type: 'move', seat, from: move.from, to: move.to, captured: [...taken], side });
        // 次の手番の側に動ける手がなければ、その側の負け
        if (!legalMoves(this.board, otherSide(side), this.n).length) return this.finish(seat, 'stuck');
        this.current = 1 - seat;
    }

    finish(winner, reason) {
        this.phase = 'end';
        this.winner = winner;
        this.winReason = reason;
        this.log(`終わり：${this.players[winner].name}（${SIDE_NAME[this.seatSide(winner)]}）の勝ち（相手が動けない）`);
        this.pushEvent({ type: 'end', winner, reason });
    }

    // ---- 記録 ----

    // これまでに記録した行の数（前を捨てても減らない。オンラインで新しい行だけを送る番号）
    get logTotal() {
        return this.logDropped + this.logs.length;
    }

    log(text) {
        this.logs.push(text);
        if (this.logs.length > MAX_LOGS) this.logDropped += this.logs.splice(0, this.logs.length - MAX_LOGS).length;
    }

    pushEvent(event) {
        this.events.push({ ...event, seq: ++this.eventSeq });
        if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS);
    }

    fail(message) {
        this.lastError = message;
        return false;
    }

    persist() {
        return {
            players: this.players.map(p => ({ name: p.name, isCPU: p.isCPU, cpuLevel: p.cpuLevel })),
            options: { ...this.options },
            commands: structuredClone(this.commands)
        };
    }

    static replay(players, options, commands) {
        const game = new Game(players, options);
        commands.forEach(({ playerId, command }, index) => {
            if (!game.applyCommand(playerId, command)) throw new Error(`操作 ${index} を再現できませんでした: ${game.lastError}`);
        });
        return game;
    }
}

export { FIRST };

// 持ち時間（options.clock。clock-kit.js）。時間切れは、手番の側の負け
export default withClock(Game);
