/**
 * チェッカー（2人）の進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（乱数は使わない）
 *
 * ルール（アメリカンチェッカー。細かい決まりは rules.js の冒頭）
 * - 8×8 の盤の暗いマスに、12個ずつの駒を置く。赤が先手
 * - 斜め前に1つ進む。相手の駒を跳び越えて取る。取れるときは必ず取り、続けて取れるなら続けて跳ぶ
 * - 奥の段に着いた駒はキングになり、前後どちらにも動ける
 * - 相手の駒を全部取る、または相手が動かせなくなったら勝ち
 *
 * 設定（options。既定のときは記録に入れない）
 * - size：盤の大きさ。8（既定）か 10（駒は20個ずつ。ほかの規則は同じ）
 * - misere：true なら逆ルール（ギブアウェイ）。自分の駒がなくなる、または動かせなくなった側が勝ち。取る決まりはそのまま
 * - flying：true なら「とんで来る王」。キングは何マスでも進み、離れた駒を跳び越える（rules.js の冒頭）
 *
 * ルールにない点・画面の都合で決めた点（README にも書く）
 * - 1手は、連続ジャンプを含めて path（元のマスから着くマスまで）で1つの操作にする
 * - 引き分け：取る手もふつうの駒の手もないまま 40手ずつ（80手）続いたとき、または同じ局面が3回出たとき
 */

import { RED, WHITE, SIZE, SIZES, colorOf, legalMoves, applyMove, countPieces, initialBoard, randomOpeningBoard, pathName, samePath, isKing } from './rules.js';
import { withClock } from './clock-kit.js';
import { createRandom } from './random.js';
import { withDrawOffer, OFFER_FIELDS } from './draw-offer.js';

export const PLAYERS = 2;
export const QUIET_LIMIT = 80;      // 取る手もふつうの駒の手もない手の数がこれに届いたら引き分け
export const REPEAT_LIMIT = 3;      // 同じ局面（手番も同じ）がこの回数出たら引き分け
const MAX_LOGS = 500;
const MAX_EVENTS = 150;

export const COMMAND_FIELDS = { move: ['path'], ...OFFER_FIELDS };

const positionKey = (board, current) => `${current}${board.join('')}`;

// 設定の検査（盤の大きさは SIZES のどれか、逆ルールは真偽）
function checkOptions(options) {
    if (options.size !== undefined && !SIZES.includes(options.size)) throw new Error('盤の大きさが正しくありません');
    if (options.misere !== undefined && typeof options.misere !== 'boolean') throw new Error('ルールが正しくありません');
    if (options.flying !== undefined && typeof options.flying !== 'boolean') throw new Error('ルールが正しくありません');
    if (options.opening !== undefined && options.opening !== 'random') throw new Error('出だしの設定が正しくありません');
    // シードは、ランダムな出だしを決めるのにだけ使う
    if (options.opening === 'random' && !(Number.isInteger(options.seed) && options.seed >= 0 && options.seed < 2 ** 32)) throw new Error('シードが正しくありません');
}

class Game {
    // players: [{ name, isCPU, cpuLevel }]（赤が先手。赤の席は options.redSeat、既定は席0）
    constructor(players, options = {}) {
        if (players.length !== PLAYERS) throw new Error('2人で遊びます');
        checkOptions(options);
        this.options = { ...options };
        this.size = options.size ?? SIZE;
        this.misere = options.misere === true;
        this.flying = options.flying === true;
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, cpuLevel: p.cpuLevel ?? null }));
        this.opening = options.opening === 'random';
        this.board = this.opening ? randomOpeningBoard(this.size, createRandom(options.seed)) : initialBoard(this.size);
        this.redSeat = options.redSeat === 1 ? 1 : 0;
        this.current = this.redSeat;
        this.ply = 0;
        this.phase = 'play';
        this.winner = null;      // 勝った席（引き分けは null）
        this.endReason = null;   // 'wiped'（全部取った）・'blocked'（動かせない）・'quiet'・'repeat'
        this.quiet = 0;          // 取る手もふつうの駒の手もない手の数
        this.seen = { [positionKey(this.board, this.current)]: 1 };
        this.lastMove = null;
        this.history = [];          // 指した手（棋譜用）
        this.startBoard = [...this.board];
        this.commands = [];
        this.logs = this.opening ? ['出だしを無作為に進めた局面から始めます'] : [];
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

    // その席の駒の色（赤の席だけ赤）
    seatColor(seat) {
        return colorOf(seat, this.redSeat);
    }

    moves(seat = this.current) {
        return legalMoves(this.board, this.seatColor(seat), this.flying);
    }

    counts() {
        return countPieces(this.board);
    }

    // 今の局面（手番も同じ）が出た回数。REPEAT_LIMIT で引き分け
    repeats() {
        return this.seen[positionKey(this.board, this.current)] ?? 0;
    }

    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.isOver()) return this.fail('ゲームは終わっています');
        if (!this.actors().includes(playerId)) return this.fail('今はあなたの番ではありません');
        if (!command || typeof command !== 'object' || command.type !== 'move') return this.fail('操作が正しくありません');
        const { path } = command;
        if (!Array.isArray(path) || path.length < 2 || !path.every(sq => Number.isInteger(sq))) return this.fail('手が正しくありません');
        const move = this.moves(playerId).find(m => samePath(m.path, path));
        if (!move) return this.fail('その手は指せません');
        this.play(playerId, move);
        this.commands.push({ playerId, command: { type: 'move', path: [...move.path] } });
        return true;
    }

    play(seat, move) {
        const piece = this.board[move.path[0]];
        const captured = move.caps.map(sq => ({ sq, piece: this.board[sq] }));
        this.board = applyMove(this.board, move);
        this.ply++;
        this.history.push({ path: [...move.path], capture: move.caps.length > 0 });
        this.lastMove = { seat, path: [...move.path], caps: [...move.caps], promote: move.promote };
        this.log(`${this.players[seat].name}：${pathName(move.path, move.caps, this.size)}${move.caps.length ? `（${move.caps.length}個取る）` : ''}${move.promote ? '、キングになる' : ''}`);
        this.pushEvent({ type: 'move', seat, path: [...move.path], captured, promote: move.promote });

        // 取った手と、ふつうの駒の手（前へ進めるだけで戻れない）は、局面が戻らないので数え直す
        const progress = move.caps.length > 0 || !isKing(piece);
        this.quiet = progress ? 0 : this.quiet + 1;
        const next = 1 - seat;
        this.current = next;
        if (progress) this.seen = {};
        const key = positionKey(this.board, next);
        this.seen[key] = (this.seen[key] ?? 0) + 1;

        if (!this.moves(next).length) {
            const counts = this.counts();
            const left = this.seatColor(next) === RED ? counts.red : counts.white;
            // 逆ルールでは、駒がなくなった・動かせなくなった側が勝つ
            this.finish(this.misere ? next : seat, left === 0 ? 'wiped' : 'blocked');
        } else if (this.seen[key] >= REPEAT_LIMIT) {
            this.finish(null, 'repeat');
        } else if (this.quiet >= QUIET_LIMIT) {
            this.finish(null, 'quiet');
        }
    }

    finish(winner, reason) {
        this.phase = 'end';
        this.winner = winner;
        this.endReason = reason;
        const text = { wiped: this.misere ? '駒が全部なくなった' : '駒を全部取った', blocked: this.misere ? '動かせる駒がなくなった' : '相手が動かせない', quiet: `${QUIET_LIMIT / 2}手ずつ動いても取る手が出ない`, repeat: '同じ局面が3回出た', resign: '投了', agreement: '引き分けの合意' }[reason];
        this.log(`終わり：${text}。${winner === null ? '引き分け' : `${this.players[winner].name}の勝ち`}`);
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

export { RED, WHITE };

// 持ち時間（options.clock。clock-kit.js）。時間切れは、手番の側の負け
export default withDrawOffer(withClock(Game));
