/**
 * ペンテ（2人）の進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（乱数は使わない）
 *
 * ルール（詳しくは rules.js）
 * - 19×19 の盤の交点に、黒（先手）と白が交互に石を1つずつ置く。置いた石は動かさない（取られるまで）
 * - 縦・横・斜めに自分の石を5つ以上並べたら勝ち
 * - 相手の石がちょうど2つ並んでいるところを、自分の石で両側から挟むと、その2つを取る。取った石が5組（10個）になったら勝ち
 * - options.restrict = 'tournament'（既定は 'none'）：先手の1手目は中央、先手の2手目は中央から3マス以上離れたところ
 *
 * 画面の都合で決めた点（README にも書く）
 * - 5つ並んだ瞬間に勝ち（相手が挟んで崩せるかは見ない）
 * - 盤が埋まったら引き分け（実際にはほぼ起きない）
 */

import { BLACK, WHITE, CELLS, WIN_PAIRS, colorOf, legalMoves, isEmptyAt, allowedByRestrict, capturesAt, lineThrough, countStones, emptyBoard, coordName } from './rules.js';
import { withClock } from './clock-kit.js';

export const PLAYERS = 2;
export const RESTRICTS = ['none', 'tournament'];
const MAX_LOGS = 500;
const MAX_EVENTS = 150;

export const COMMAND_FIELDS = { place: ['sq'] };

class Game {
    // players: [{ name, isCPU, cpuLevel }]（黒が先手。黒の席は options.firstSeat、既定は席0。options.restrict：制限ルール）
    constructor(players, options = {}) {
        if (players.length !== PLAYERS) throw new Error('2人で遊びます');
        this.options = { ...options };
        if (!RESTRICTS.includes(this.options.restrict)) this.options.restrict = 'none';
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, cpuLevel: p.cpuLevel ?? null }));
        this.board = emptyBoard();
        this.blackSeat = options.firstSeat === 1 ? 1 : 0;
        this.current = this.blackSeat;
        this.ply = 0;           // 置いた手の数（取られた石も数える）
        this.pairs = [0, 0];    // 席ごとに、取った組の数
        this.phase = 'play';
        this.winner = null;     // 勝った席（引き分けは null）
        this.winLine = null;    // 5つ並んだ石のマス（取って勝ったときは null）
        this.winBy = null;      // 'line'・'capture'・'draw'
        this.lastMove = null;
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

    // その席の石の色（黒の席だけ黒）
    seatColor(seat) {
        return colorOf(seat, this.blackSeat);
    }

    get restrict() {
        return this.options.restrict;
    }

    // 置けるマス（どの席から見ても同じ。制限ルールがあれば、その手に置けるところだけ）
    moves() {
        return this.isOver() ? [] : legalMoves(this.board, this.ply, this.restrict);
    }

    counts() {
        return countStones(this.board);
    }

    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.isOver()) return this.fail('ゲームは終わっています');
        if (!this.actors().includes(playerId)) return this.fail('今はあなたの番ではありません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        if (command.type === 'place') {
            const { sq } = command;
            if (!Number.isInteger(sq) || sq < 0 || sq >= CELLS) return this.fail('マスが正しくありません');
            if (!isEmptyAt(this.board, sq)) return this.fail('そこには石があります');
            if (!allowedByRestrict(this.restrict, this.ply, sq)) {
                return this.fail(this.ply === 0 ? '先手の1手目は、中央に置きます' : '先手の2手目は、中央から3マス以上離れたところに置きます');
            }
            this.place(playerId, sq);
            this.commands.push({ playerId, command: { type: 'place', sq } });
            return true;
        }
        return this.fail('操作が正しくありません');
    }

    place(seat, sq) {
        const color = this.seatColor(seat);
        const taken = capturesAt(this.board, sq, color);
        this.board[sq] = color;
        taken.forEach(t => { this.board[t] = 0; });
        this.pairs[seat] += taken.length / 2;
        this.ply++;
        this.lastMove = { seat, sq, color, captured: [...taken] };
        const took = taken.length ? `（${taken.length / 2}組を取った：${taken.map(coordName).join('・')}）` : '';
        this.log(`${this.players[seat].name}：${coordName(sq)}${took}`);
        this.pushEvent({ type: 'place', seat, sq, color, captured: [...taken] });
        const line = lineThrough(this.board, sq, color);
        if (line) this.finish(seat, 'line', line);
        else if (this.pairs[seat] >= WIN_PAIRS) this.finish(seat, 'capture', null);
        else if (this.ply >= CELLS || this.moves().length === 0) this.finish(null, 'draw', null);
        else this.current = 1 - seat;
    }

    finish(winner, by, line) {
        this.phase = 'end';
        this.winner = winner;
        this.winLine = line;
        this.winBy = by;
        if (by === 'draw') this.log('終わり：引き分け（置けるところがなくなった）');
        else if (by === 'line') this.log(`終わり：${this.players[winner].name}の勝ち（${line.length}個を並べた）`);
        else this.log(`終わり：${this.players[winner].name}の勝ち（${this.pairs[winner]}組を取った）`);
        this.pushEvent({ type: 'end', winner, by, line });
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

export { BLACK, WHITE, CELLS };

// 持ち時間（options.clock。clock-kit.js）。時間切れは、手番の側の負け
export default withClock(Game, { timeoutFields: () => ({ winLine: [], winBy: 'timeout' }), endEvent: () => ({ line: [] }) });
