/**
 * コネクト6（2人）の進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（乱数は使わない）
 *
 * ルールは rules.js の冒頭に書いた。1回の手番で置く石をまとめて1つの操作（place：sqs に石のマスの並び）として受ける
 * （最初の1回は1個、そのあとは2個。1個目を置いて取り消す操作は、画面が持つだけで、ここには届かない）
 *
 * スワップ（options.swap。ふつうは記録に入れない）
 * - 黒の最初の1個のあと、白の席の人は、そのまま2個置くか、swap（色を入れ替える）かを選べる（操作 swap。最初の1個のあと1回だけ）
 * - 入れ替えると、盤の石はそのまま、2人の色（黒の席 firstSeat）が入れ替わる。黒になるのは入れ替えた人で、最初に打った人が白として次に2個置く
 *   （手番の数 turnNo は進まない）
 */

import { FIRST, SIDE_NAME, sideOfSeat, normalizeSize, startBoard, stonesToPlace, countEmpty, winLineThrough, countPieces, coordName } from './rules.js';
import { withClock } from './clock-kit.js';

export const PLAYERS = 2;
const MAX_LOGS = 500;
const MAX_EVENTS = 150;

export const COMMAND_FIELDS = { place: ['sqs'], swap: [] };

class Game {
    // players: [{ name, isCPU, cpuLevel }]（黒の席は options.firstSeat、既定は席0。options.size：盤の一辺 15 か 19）
    constructor(players, options = {}) {
        if (players.length !== PLAYERS) throw new Error('2人で遊びます');
        const { swap, ...rest } = options;
        this.options = { ...rest, size: normalizeSize(options.size), ...(swap === true ? { swap: true } : {}) };
        this.n = this.options.size;
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, cpuLevel: p.cpuLevel ?? null }));
        this.board = startBoard(this.n);
        this.firstSeat = options.firstSeat === 1 ? 1 : 0;     // 黒の席（スワップで入れ替わる）
        this.swapped = false;       // スワップで色を入れ替えたか
        this.swapAt = null;         // 入れ替えたときの手番の数
        this.current = this.firstSeat;
        this.turnNo = 0;            // 受け付けた手番の数（最初の1個も1回と数える）
        this.empties = this.n * this.n;
        this.phase = 'play';        // play・end
        this.winner = null;         // 勝った席（引き分けは null）
        this.winReason = null;      // 'six'（6個並んだ）・'full'（盤が埋まって引き分け）
        this.winLine = null;        // 勝ちを作った並び（マスの番号）
        this.lastMove = null;       // { seat, side, sqs }
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;     // 上限で前から捨てた行の数
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
    }

    get ply() {
        return this.turnNo;
    }

    isOver() {
        return this.phase === 'end';
    }

    // いま色を入れ替えられるか（スワップが有効で、黒の最初の1個の直後。入れ替えられるのは手番の白の席）
    canSwap() {
        return Boolean(this.options.swap) && !this.isOver() && this.turnNo === 1 && !this.swapped;
    }

    actors() {
        return this.isOver() ? [] : [this.current];
    }

    seatSide(seat) {
        return sideOfSeat(seat, this.firstSeat);
    }

    // 今の手番で置く石の数
    need() {
        return this.isOver() ? 0 : stonesToPlace(this.turnNo, this.empties);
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
        if (command.type === 'swap') {
            if (!this.canSwap()) return this.fail('色の入れ替えはできません');
            this.swap(playerId);
            this.commands.push({ playerId, command: { type: 'swap' } });
            return true;
        }
        if (command.type !== 'place') return this.fail('操作が正しくありません');
        const { sqs } = command;
        const need = this.need();
        if (!Array.isArray(sqs) || sqs.length !== need) return this.fail(`石は${need}個置きます`);
        const cells = this.n * this.n;
        if (!sqs.every(sq => Number.isInteger(sq) && sq >= 0 && sq < cells)) return this.fail('マスが正しくありません');
        if (new Set(sqs).size !== sqs.length) return this.fail('同じマスには置けません');
        if (sqs.some(sq => this.board[sq] !== 0)) return this.fail('そのマスには置けません');
        this.place(playerId, [...sqs]);
        this.commands.push({ playerId, command: { type: 'place', sqs: [...sqs] } });
        return true;
    }

    // 色を入れ替える。盤の石はそのまま、黒の席が入れ替わり、最初に打った人が次に（白で）2個置く
    swap(seat) {
        this.firstSeat = 1 - this.firstSeat;
        this.swapped = true;
        this.swapAt = this.turnNo;
        this.current = 1 - seat;
        this.log('色を入れ替えました（石はそのまま。最初の黒の石を持つ人が、黒になります）');
        this.pushEvent({ type: 'swap', seat });
    }

    place(seat, sqs) {
        const side = this.seatSide(seat);
        sqs.forEach(sq => { this.board[sq] = side; });
        this.empties -= sqs.length;
        this.turnNo++;
        this.lastMove = { seat, side, sqs: [...sqs] };
        this.log(`${this.players[seat].name}（${SIDE_NAME[side]}）：${sqs.map(sq => coordName(sq, this.n)).join('・')}`);
        this.pushEvent({ type: 'place', seat, side, sqs: [...sqs] });
        // 6個並んだら勝ち（置いた石のどれかを通る線）
        for (const sq of sqs) {
            const line = winLineThrough(this.board, sq, side, this.n);
            if (line) return this.finish(seat, 'six', line);
        }
        if (countEmpty(this.board) === 0) return this.finish(null, 'full', null);
        this.current = 1 - seat;
    }

    finish(winner, reason, line) {
        this.phase = 'end';
        this.winner = winner;
        this.winReason = reason;
        this.winLine = line ? [...line] : null;
        if (winner === null) this.log('終わり：盤が埋まって引き分け');
        else this.log(`終わり：${this.players[winner].name}（${SIDE_NAME[this.seatSide(winner)]}）の勝ち（${line.length}個並んだ）`);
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
export default withClock(Game, { timeoutFields: () => ({ winLine: [] }), endEvent: () => ({ line: [] }) });
