/**
 * ネフタフル（2人）の進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（乱数は使わない）
 *
 * options.unarmed：丸腰の王（王は取りに加わらない）。設定のない対局は、王も挟む役ができる
 * ルールは rules.js の冒頭に書いた。攻め手が先手。王が角に着けば守り手の勝ち、王を囲んで取れば攻め手の勝ち
 */

import { ATK, DEF, KING, ATTACKER, DEFENDER, MAX_PLY, sideOfSeat, otherSide, normalizeSize, startBoard, legalMoves, movesFrom, destinationsFrom, capturesOf, kingCaptured, kingSquare, isCorner, countPieces, coordName, positionHash, sideOfPiece } from './rules.js';
import { withClock } from './clock-kit.js';

export const PLAYERS = 2;
const MAX_LOGS = 500;
const MAX_EVENTS = 150;

export const COMMAND_FIELDS = { move: ['from', 'to'] };

class Game {
    // players: [{ name, isCPU, cpuLevel }]（攻め手が先手。攻め手の席は options.firstSeat、既定は席0。options.size：盤の大きさ）
    constructor(players, options = {}) {
        if (players.length !== PLAYERS) throw new Error('2人で遊びます');
        this.options = { ...options, size: normalizeSize(options.size) };
        this.size = this.options.size;
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, cpuLevel: p.cpuLevel ?? null }));
        this.board = startBoard(this.size);
        this.unarmed = options.unarmed === true;
        this.attackerSeat = options.firstSeat === 1 ? 1 : 0;
        this.current = this.attackerSeat;
        this.ply = 0;           // 動かした回数
        this.phase = 'play';
        this.winner = null;     // 勝った席（引き分けは null）
        this.winReason = null;  // 'corner'（王が角に着いた）・'capture'（王を取った）・'stuck'（動かせる駒がない）・'repeat'・'limit'（引き分け）
        this.winSq = null;      // 決め手のマス（王の着いた角・取られた王）
        this.lastMove = null;
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;     // 上限で前から捨てた行の数
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
        // 局面の印の記録（同じ局面の繰り返し数え用）。最後に取る手があった所から後ろだけ意味がある
        this.hashes = [positionHash(this.board, ATK)];
        this.repeats = new Map([[this.hashes[0], 1]]);
        this.sinceCapture = 0;  // 最後に駒が取られてからの手数
    }

    isOver() {
        return this.phase === 'end';
    }

    actors() {
        return this.isOver() ? [] : [this.current];
    }

    // その席の陣営（攻め手の席だけ攻め手）
    seatSide(seat) {
        return sideOfSeat(seat, this.attackerSeat);
    }

    // 今の手番の、動かせるすべての手 [{ from, to, capture }]
    moves() {
        return this.isOver() ? [] : legalMoves(this.board, this.size, this.seatSide(this.current), this.unarmed);
    }

    counts() {
        return countPieces(this.board);
    }

    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.isOver()) return this.fail('ゲームは終わっています');
        if (!this.actors().includes(playerId)) return this.fail('今はあなたの番ではありません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        if (command.type !== 'move') return this.fail('操作が正しくありません');
        const { from, to } = command;
        const cells = this.size * this.size;
        if (![from, to].every(v => Number.isInteger(v) && v >= 0 && v < cells)) return this.fail('マスが正しくありません');
        const side = this.seatSide(playerId);
        const piece = this.board[from];
        if (!piece || sideOfPiece(piece) !== side) return this.fail('そこにあなたの駒はありません');
        if (!destinationsFrom(this.board, this.size, from).includes(to)) return this.fail('そこへは動かせません');
        this.move(playerId, from, to);
        this.commands.push({ playerId, command: { type: 'move', from, to } });
        return true;
    }

    move(seat, from, to) {
        const side = this.seatSide(seat);
        const n = this.size;
        const piece = this.board[from];
        const captured = capturesOf(this.board, n, from, to, this.unarmed);
        this.board[from] = 0;
        this.board[to] = piece;
        captured.forEach(sq => { this.board[sq] = 0; });
        this.ply++;
        this.lastMove = { seat, from, to, captured: [...captured], side };
        this.log(`${this.players[seat].name}：${coordName(from, n)}→${coordName(to, n)}${captured.length ? `（${captured.length}つ取る）` : ''}`);
        this.pushEvent({ type: 'move', seat, from, to, captured: [...captured], side });
        this.sinceCapture = captured.length ? 0 : this.sinceCapture + 1;
        // 王が角に着いた
        if (piece === KING && isCorner(to, n)) return this.finish(seat, 'corner', to);
        // 攻め手が王を取った
        if (side === ATK) {
            const king = kingSquare(this.board);
            if (kingCaptured(this.board, n, king, to)) return this.finish(seat, 'capture', king);
        }
        // 次の手番の側に動かせる駒がなければ、その側の負け
        const next = otherSide(side);
        const nextSeat = 1 - seat;
        if (!legalMoves(this.board, n, next, this.unarmed).length) return this.finish(seat, 'stuck', -1);
        // 引き分け
        const hash = positionHash(this.board, next);
        if (captured.length) this.repeats.clear();
        const count = (this.repeats.get(hash) ?? 0) + 1;
        this.repeats.set(hash, count);
        this.hashes.push(hash);
        if (count >= 3) return this.finish(null, 'repeat', -1);
        if (this.ply >= MAX_PLY) return this.finish(null, 'limit', -1);
        this.current = nextSeat;
    }

    finish(winner, reason, sq) {
        this.phase = 'end';
        this.winner = winner;
        this.winReason = reason;
        this.winSq = sq >= 0 ? sq : null;
        const why = { corner: '王が角に着いた', capture: '王を取った', stuck: '相手に動かせる駒がない', repeat: '同じ局面が3回出た', limit: `${MAX_PLY}手に達した` }[reason];
        this.log(winner === null ? `終わり：引き分け（${why}）` : `終わり：${this.players[winner].name}の勝ち（${why}）`);
        this.pushEvent({ type: 'end', winner, reason, sq });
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

export { ATK, DEF, KING, ATTACKER, DEFENDER, otherSide, movesFrom };

// 持ち時間（options.clock。clock-kit.js）。時間切れは、手番の側の負け
export default withClock(Game);
