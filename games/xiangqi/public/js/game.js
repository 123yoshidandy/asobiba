/**
 * シャンチー（中国象棋。2人）の進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（乱数は使わない）
 *
 * ルール（駒の動きは rules.js）
 * - 赤が先手（赤の席は options.firstSeat、既定は席0）。相手の将が詰み（王手を外せる手がない）になれば勝ち
 * - 自分の将が王手のままになる手と、2つの将が向き合う手は指せない
 * - 動ける手がない側は負け（王手でなくても。ステイルメイトは負け）
 * - 千日手：同じ局面（手番も同じ）が3回出たら引き分け。ただし、片方だけが王手をかけ続けて繰り返したときは、王手をかけ続けた側の負け
 *   （両方が王手をかけ続けたときは引き分け。「長捉」＝取る手をかけ続ける反則は見ない）
 * - 駒を取らないまま120手（双方60手ずつ）が過ぎたら引き分け
 */

import { RED, BLACK, startBoard, legalMoves, legalMovesFrom, pseudoMovesFrom, inCheck, hasLegalMove, kingSquare, positionKey, pieceChar, coordName, SIDE_NAME, CELLS } from './rules.js';
import { withClock } from './clock-kit.js';

export const PLAYERS = 2;
export const NO_CAPTURE_LIMIT = 120;
const MAX_LOGS = 500;
const MAX_EVENTS = 150;

export const COMMAND_FIELDS = { move: ['from', 'to'] };
const DRAW_WARNING_MOVES = 10; // 駒を取らない引き分けまで、残りがこれ以下なら知らせる

// 指せない手の理由（指せるなら null）
export function moveError(board, from, to) {
    if (legalMovesFrom(board, from).some(m => m.to === to)) return null;
    if (!pseudoMovesFrom(board, from, []).includes(to)) return 'その駒はそこへ動けません';
    return inCheck(board, board[from] >> 3) ? '王手を外せません' : '将を取られるので動かせません';
}

// 指せる手が1つもない駒を押したときの理由
export function pieceError(board, from) {
    if (legalMovesFrom(board, from).length) return null;
    if (!pseudoMovesFrom(board, from, []).length) return 'その駒は、いまは動けるマスがありません';
    return inCheck(board, board[from] >> 3) ? 'その駒では王手を外せません' : '将を取られるので、その駒は動かせません';
}

class Game {
    // players: [{ name, isCPU, cpuLevel }]（赤が先手。赤の席は options.firstSeat、既定は席0）
    constructor(players, options = {}) {
        if (players.length !== PLAYERS) throw new Error('2人で遊びます');
        this.options = { ...options };
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, cpuLevel: p.cpuLevel ?? null }));
        this.board = startBoard();
        this.redSeat = options.firstSeat === 1 ? 1 : 0;
        this.current = this.redSeat;
        this.ply = 0;               // 指した手数
        this.sinceCapture = 0;      // 最後に駒を取ってから指した手数
        this.phase = 'play';
        this.winner = null;         // 勝った席（引き分けは null）
        this.endReason = null;      // 'mate'（詰み）・'stalemate'（動ける手がない）・'perpetual'（連続王手の反則）・'repeat'（千日手）・'norun'（駒を取らずに長く続いた）
        this.lastMove = null;
        this.keys = [positionKey(this.board, RED)];  // 各手のあとの局面（千日手の数え上げ）
        this.gaveCheck = [];        // 各手が王手だったか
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

    // その席の駒の側（赤の席だけ赤）
    seatSide(seat) {
        return seat === this.redSeat ? RED : BLACK;
    }

    seatOf(side) {
        return side === RED ? this.redSeat : 1 - this.redSeat;
    }

    // 今の手番の、指せるすべての手 [{ from, to, capture }]
    moves() {
        return this.isOver() ? [] : legalMoves(this.board, this.seatSide(this.current));
    }

    // 今の手番の将が王手をかけられているか
    inCheck() {
        return !this.isOver() && inCheck(this.board, this.seatSide(this.current));
    }

    // 王手をかけられている将のマス（なければ -1）
    checkSquare() {
        return this.inCheck() ? kingSquare(this.board, this.seatSide(this.current)) : -1;
    }

    // この局面（手番も同じ）が、ここまでに何回出たか
    countOf(board, side) {
        const key = positionKey(board, side);
        return this.keys.filter(k => k === key).length;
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
        const p = this.board[from];
        if (!p || (p >> 3) !== side) return this.fail('そこにあなたの駒はありません');
        const move = legalMovesFrom(this.board, from).find(m => m.to === to);
        if (!move) return this.fail(inCheck(this.board, side) ? '王手を外せない手です' : 'そこへは動かせません');
        this.move(playerId, move);
        this.commands.push({ playerId, command: { type: 'move', from, to } });
        return true;
    }

    move(seat, { from, to, capture }) {
        const side = this.seatSide(seat);
        const p = this.board[from];
        this.board[to] = p;
        this.board[from] = 0;
        this.ply++;
        this.sinceCapture = capture ? 0 : this.sinceCapture + 1;
        const check = inCheck(this.board, 1 - side);
        this.gaveCheck.push(check);
        this.lastMove = { seat, from, to, piece: p, capture, check };
        this.log(`${this.players[seat].name}（${SIDE_NAME[side]}）：${pieceChar(p)} ${coordName(from)}→${coordName(to)}${capture ? `（${pieceChar(capture)}を取る）` : ''}${check ? '（王手）' : ''}`);
        this.pushEvent({ type: 'move', seat, from, to, piece: p, capture, check });
        this.current = 1 - seat;
        this.keys.push(positionKey(this.board, 1 - side));
        // 動ける手がなければ負け（王手なら詰み、そうでなければステイルメイト）
        if (!hasLegalMove(this.board, 1 - side)) return this.finish(seat, check ? 'mate' : 'stalemate');
        const repeated = this.repetition();
        if (repeated) return this.finish(repeated.winner === null ? null : this.seatOf(repeated.winner), repeated.reason);
        if (this.sinceCapture >= NO_CAPTURE_LIMIT) return this.finish(null, 'norun');
    }

    // 今の局面が3回目なら、千日手の結果（{ winner（側または null）, reason }）。そうでなければ null
    repetition() {
        const key = this.keys.at(-1);
        const at = [];
        this.keys.forEach((k, i) => { if (k === key) at.push(i); });
        if (at.length < 3) return null;
        // 前に同じ局面が出てから今までに指された手（keys[i] は i 手目のあとの局面なので、その次の手から）
        const checks = this.checksSince(at.at(-2));
        if (checks[RED] && !checks[BLACK]) return { winner: BLACK, reason: 'perpetual' };
        if (checks[BLACK] && !checks[RED]) return { winner: RED, reason: 'perpetual' };
        return { winner: null, reason: 'repeat' };
    }

    // from 手目から今までに、それぞれの側が王手をかけ続けたか
    checksSince(from) {
        const checks = [true, true];
        for (let i = from; i < this.gaveCheck.length; i++) {
            const side = this.seatSide(this.commandSeat(i));
            if (!this.gaveCheck[i]) checks[side] = false;
        }
        return checks;
    }

    // 引き分け・反則負けが近いことの知らせ（なければ null。2つあれば2行）
    warning() {
        if (this.isOver()) return null;
        const lines = [];
        const at = [];
        this.keys.forEach((k, i) => { if (k === this.keys.at(-1)) at.push(i); });
        if (at.length === 2) {
            const checks = this.checksSince(at[0]);
            lines.push(checks[RED] !== checks[BLACK] ? '同じ局面が2回目（王手を続けた側が負け）' : '同じ局面が2回目（3回目で千日手）');
        }
        const left = NO_CAPTURE_LIMIT - this.sinceCapture;
        if (left <= DRAW_WARNING_MOVES) lines.push(`駒を取らなければ、あと${left}手で引き分け`);
        return lines.length ? lines.join('\n') : null;
    }

    // i 手目（0 始まり）を指した席。赤の席が先手なので、偶数手目が赤の席
    commandSeat(i) {
        return i % 2 === 0 ? this.redSeat : 1 - this.redSeat;
    }

    finish(winner, reason) {
        this.phase = 'end';
        this.winner = winner;
        this.endReason = reason;
        const why = {
            mate: '詰み',
            stalemate: '動ける手がない',
            perpetual: '連続王手の反則',
            repeat: '千日手',
            norun: '駒を取らずに長く続いた'
        }[reason];
        if (winner === null) this.log(`終わり：引き分け（${why}）`);
        else this.log(`終わり：${this.players[winner].name}（${SIDE_NAME[this.seatSide(winner)]}）の勝ち（${why}）`);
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

export { RED, BLACK };

// 持ち時間（options.clock。clock-kit.js）。時間切れは、手番の側の負け
export default withClock(Game);
