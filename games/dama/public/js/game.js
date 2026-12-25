/**
 * ダーマ（2人）の進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（乱数は使わない）
 *
 * ルールは rules.js の冒頭に書いた。1手は、連続ジャンプを含む1回の番（path：始めの点と、着地ごとの点の並び）
 * 終わり：相手の駒がない・動けない（勝ち）／同じ局面が3回・取りも駒の前進もない手が 40 手続く（引き分け）
 */

import { FIRST, SIDE_NAME, QUIET_LIMIT, REPEAT_LIMIT, CELLS, sideOfSeat, sideOfPiece, isKing, otherSide, startBoard, legalMoves, findMove, recordedCapture, boardAfter, countPieces, coordName, rowOf, positionKey } from './rules.js';
import { withClock } from './clock-kit.js';
import { withDrawOffer, OFFER_FIELDS } from './draw-offer.js';

export const PLAYERS = 2;
const MAX_LOGS = 500;
const MAX_EVENTS = 150;

// 記録を再生している間だけ true（Game.replay）
let replaying = false;

export const COMMAND_FIELDS = { move: ['path'], ...OFFER_FIELDS };

class Game {
    // players: [{ name, isCPU, cpuLevel }]（黒の席は options.firstSeat、既定は席0）
    constructor(players, options = {}) {
        if (players.length !== PLAYERS) throw new Error('2人で遊びます');
        this.options = { ...options };
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, cpuLevel: p.cpuLevel ?? null }));
        this.board = startBoard();
        this.firstSeat = options.firstSeat === 1 ? 1 : 0;
        this.current = this.firstSeat;
        this.captured = [0, 0];     // 席ごとに、これまでに飛び越えて取った駒の数
        this.ply = 0;               // 受け付けた手の数
        this.quiet = 0;             // 取りも駒の前進もない手が続いている数
        this.seen = new Map([[positionKey(this.board, sideOfSeat(this.current, this.firstSeat)), 1]]);
        this.phase = 'play';        // play・end
        this.winner = null;         // 勝った席（引き分けは null）
        this.winReason = null;      // 'stuck'（相手が動けない・駒がない）／'repeat'（同じ局面3回）／'quiet'（取りも駒の前進もない手が続いた）
        this.lastMove = null;       // { type:'move', seat, side, path, from, to, captured }
        this.history = [];          // 指した手（棋譜用）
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

    isDraw() {
        return this.isOver() && this.winner === null;
    }

    actors() {
        return this.isOver() ? [] : [this.current];
    }

    // その席の陣営（黒の席だけ 1）
    seatSide(seat) {
        return sideOfSeat(seat, this.firstSeat);
    }

    // 今の手番の、指せるすべての手 [{ from, to, path, over, capture }]（取れるなら取りだけ）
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
        if (!command || typeof command !== 'object' || command.type !== 'move') return this.fail('操作が正しくありません');
        const { path } = command;
        if (!Array.isArray(path) || path.length < 2 || path.length > 20 || !path.every(v => Number.isInteger(v) && v >= 0 && v < CELLS)) return this.fail('マスが正しくありません');
        const side = this.seatSide(playerId);
        if (sideOfPiece(this.board[path[0]]) !== side) return this.fail('そこにあなたの駒はありません');
        // 前の版の決まり（取った駒が手の終わりまで残る）で指した取りは、今は最多でないことがある。記録の再生では、そのまま通す
        const move = findMove(this.board, side, path) ?? (replaying ? recordedCapture(this.board, side, path) : null);
        if (!move) {
            const mustCapture = legalMoves(this.board, side).some(m => m.capture > 0);
            return this.fail(mustCapture ? '取れるときは、いちばん多く取れる手を指さなければなりません' : 'そこへは動かせません');
        }
        this.move(playerId, move);
        this.commands.push({ playerId, command: { type: 'move', path: [...move.path] } });
        return true;
    }

    move(seat, move) {
        const side = this.seatSide(seat);
        // 駒の前進（王でない駒が行を進める手）。横の動きと王の動きは、元に戻せる
        const manMove = !isKing(this.board[move.from]) && rowOf(move.from) !== rowOf(move.to);
        const { board, taken } = boardAfter(this.board, move);
        this.board = board;
        this.captured[seat] += taken.length;
        this.ply++;
        this.history.push({ path: [...move.path], capture: taken.length > 0 });
        // 取りと、駒の前進は、元に戻せない。それがないまま続いた手の数を数える
        this.quiet = taken.length || manMove ? 0 : this.quiet + 1;
        this.lastMove = { type: 'move', seat, side, path: [...move.path], from: move.from, to: move.to, captured: [...taken], promote: move.promote };
        const route = move.path.map(sq => coordName(sq)).join(taken.length ? '×' : '→');
        this.log(`${this.players[seat].name}：${route}${taken.length ? `（${taken.length}個取る）` : ''}${move.promote ? '（王に成る）' : ''}`);
        this.pushEvent({ type: 'move', seat, side, path: [...move.path], from: move.from, to: move.to, captured: [...taken], promote: move.promote });
        const next = otherSide(side);
        if (!legalMoves(this.board, next).length) return this.finish(seat, 'stuck');
        // 取りと駒の前進のあとは、前の局面には戻れないので、数えなおす
        if (taken.length || manMove) this.seen = new Map();
        const key = positionKey(this.board, next);
        const count = (this.seen.get(key) ?? 0) + 1;
        this.seen.set(key, count);
        if (count >= REPEAT_LIMIT) return this.finish(null, 'repeat');
        if (this.quiet >= QUIET_LIMIT) return this.finish(null, 'quiet');
        this.current = 1 - seat;
    }

    // winner：勝った席（引き分けは null）
    finish(winner, reason) {
        this.phase = 'end';
        this.winner = winner;
        this.winReason = reason;
        if (winner === null) this.log(`終わり：引き分け（${{ repeat: '同じ局面が3回', agreement: '合意' }[reason] ?? '取りも駒の前進もない手が続いた'}）`);
        else this.log(`終わり：${this.players[winner].name}（${SIDE_NAME[this.seatSide(winner)]}）の勝ち（${reason === 'resign' ? '投了' : '相手が動けない'}）`);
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
class DamaGame extends withClock(Game) {
    // 続きから・待った・オンラインの部屋の読み込みで使う。前の版の記録も同じ局面に戻し、これから指す手は今の決まりで判定する
    static replay(players, options, commands) {
        replaying = true;
        try {
            return super.replay(players, options, commands);
        } finally {
            replaying = false;
        }
    }
}

export default withDrawOffer(DamaGame);
