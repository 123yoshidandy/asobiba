/**
 * 闘獣棋（ジャングル。2人）の進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（乱数は使わない）
 *
 * ルールは rules.js の冒頭に書いた。先手が先に動かす。相手の巣に入るか、相手の駒をすべて取ると勝ち
 */

import { FIRST, MAX_PLY, CELLS, DEN, sideOfSeat, otherSide, startBoard, legalMoves, countPieces, strengthOf, coordName, positionHash, pieceType, pieceSide, ANIMAL_NAME } from './rules.js';
import { withClock } from './clock-kit.js';

export const PLAYERS = 2;
const MAX_LOGS = 500;
const MAX_EVENTS = 150;

export const COMMAND_FIELDS = { move: ['from', 'to'] };

class Game {
    // players: [{ name, isCPU, cpuLevel }]（先手の席は options.firstSeat、既定は席0）
    constructor(players, options = {}) {
        if (players.length !== PLAYERS) throw new Error('2人で遊びます');
        this.options = { ...options };
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, cpuLevel: p.cpuLevel ?? null }));
        this.board = startBoard();
        this.firstSeat = options.firstSeat === 1 ? 1 : 0;
        this.current = this.firstSeat;
        this.captured = [0, 0];     // 席ごとに、これまでに取った駒の数
        this.ply = 0;               // 動かした回数
        this.phase = 'play';
        this.winner = null;         // 勝った席（引き分けは null）
        this.winReason = null;      // 'den'（巣に入った）・'all'（全部取った）・'stuck'（相手に動かせる駒がない）・'limit'（手数の上限で駒の強さの合計が多い／同じ）・'repeat'（引き分け）
        this.lastMove = null;
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;     // 上限で前から捨てた行の数
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
        // 局面の印の記録（同じ局面の繰り返し数え用）。最後に駒が取られた所から後ろだけ意味がある
        this.hashes = [positionHash(this.board, FIRST)];
        this.repeats = new Map([[this.hashes[0], 1]]);
        this.sinceCapture = 0;      // 最後に駒が取られてからの手数
    }

    isOver() {
        return this.phase === 'end';
    }

    actors() {
        return this.isOver() ? [] : [this.current];
    }

    // その席の陣営（先手の席だけ 1）
    seatSide(seat) {
        return sideOfSeat(seat, this.firstSeat);
    }

    // 今の手番の、動かせるすべての手 [{ from, to, capture（取れる駒の種類。なければ 0） }]
    moves() {
        return this.isOver() ? [] : legalMoves(this.board, this.seatSide(this.current));
    }

    // 盤上の駒の数（席ごと）
    pieces() {
        const counts = countPieces(this.board);
        return [counts[this.seatSide(0)], counts[this.seatSide(1)]];
    }

    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.isOver()) return this.fail('ゲームは終わっています');
        if (!this.actors().includes(playerId)) return this.fail('今はあなたの番ではありません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        if (command.type !== 'move') return this.fail('操作が正しくありません');
        const { from, to } = command;
        if (![from, to].every(v => Number.isInteger(v) && v >= 0 && v < CELLS)) return this.fail('マスが正しくありません');
        const side = this.seatSide(playerId);
        if (!this.board[from] || pieceSide(this.board[from]) !== side) return this.fail('そこにあなたの駒はありません');
        if (!legalMoves(this.board, side).some(m => m.from === from && m.to === to)) return this.fail('そこへは動かせません');
        this.move(playerId, from, to);
        this.commands.push({ playerId, command: { type: 'move', from, to } });
        return true;
    }

    move(seat, from, to) {
        const side = this.seatSide(seat);
        const piece = this.board[from];
        const taken = this.board[to];
        this.board[to] = piece;
        this.board[from] = 0;
        if (taken) this.captured[seat]++;
        this.ply++;
        this.lastMove = { seat, from, to, side, piece, captured: taken ? pieceType(taken) : 0 };
        this.log(`${this.players[seat].name}：${ANIMAL_NAME[pieceType(piece)]} ${coordName(from)}→${coordName(to)}${taken ? `（${ANIMAL_NAME[pieceType(taken)]}を取る）` : ''}`);
        this.pushEvent({ type: 'move', seat, from, to, side, piece, captured: taken ? pieceType(taken) : 0 });
        this.sinceCapture = taken ? 0 : this.sinceCapture + 1;
        const other = 1 - seat;
        // 勝ち：相手の巣に入った・相手の駒がなくなった
        if (to === DEN[otherSide(side)]) return this.finish(seat, 'den');
        if (this.pieces()[other] === 0) return this.finish(seat, 'all');
        // 次の手番の側に動かせる駒がなければ、その側の負け
        const next = otherSide(side);
        if (!legalMoves(this.board, next).length) return this.finish(seat, 'stuck');
        // 引き分け
        const hash = positionHash(this.board, next);
        if (taken) this.repeats.clear();
        const count = (this.repeats.get(hash) ?? 0) + 1;
        this.repeats.set(hash, count);
        this.hashes.push(hash);
        if (count >= 3) return this.finish(null, 'repeat');
        if (this.ply >= MAX_PLY) {
            const strength = strengthOf(this.board);
            const a = strength[this.seatSide(0)];
            const b = strength[this.seatSide(1)];
            return this.finish(a === b ? null : a > b ? 0 : 1, 'limit');
        }
        this.current = other;
    }

    finish(winner, reason) {
        this.phase = 'end';
        this.winner = winner;
        this.winReason = reason;
        const why = {
            den: '相手の巣に入った',
            all: '相手の駒をすべて取った',
            stuck: '相手に動かせる駒がない',
            repeat: '同じ局面が3回出た',
            limit: `${MAX_PLY}手に達した`
        }[reason];
        this.log(winner === null ? `終わり：引き分け（${why}）` : `終わり：${this.players[winner].name}の勝ち（${why}）`);
        this.pushEvent({ type: 'end', winner, reason });
    }

    // 最後に駒が取られてから今までの局面の印（CPU が、同じ局面の繰り返しを避けるのに使う）
    recentHashes() {
        return this.hashes.slice(this.hashes.length - 1 - this.sinceCapture);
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

// 持ち時間（options.clock。clock-kit.js）。時間切れは、手番の側の負け
export default withClock(Game);
