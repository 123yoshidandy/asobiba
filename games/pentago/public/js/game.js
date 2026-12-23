/**
 * ペンタゴ（2人）の進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（乱数は使わない）
 *
 * ルール
 * - 6×6 の盤が、3×3 の小盤4つに分かれている。2人が交互に、(1) 空いているマスに自分の石を置き、(2) 小盤を1つ選んで、時計回りか反時計回りに90度回す
 * - 縦・横・斜めに自分の石が5つ以上並んだら勝ち。判定は、回したあとの盤で行う
 * - 回した結果、相手の5つ並びができたら、相手の勝ち。両方の5つ並びができたら引き分け。盤が埋まって（36個）誰も並ばなければ引き分け
 * - 黒が先手。黒の席は firstSeat（既定は席0。オンラインでは create に渡される firstSeat で毎回ランダムに決まる）
 *
 * 画面の都合で決めた点（README にも書く）
 * - 「置く」と「回す」は1つの操作（move）として記録する。画面では、置いてから回す小盤と向きを選ぶ2段で、選び終えるまでは盤に反映しない
 * - 回さずに終えることはできない（石を置いたあとは、必ずどれかの小盤を回す）
 */

import { BLACK, WHITE, CELLS, DIRS, colorOf, legalMoves, isEmptyAt, rotated, fiveMask, fiveLines, countStones, emptyBoard, coordName, QUAD_NAMES, DIR_NAMES } from './rules.js';
import { withClock } from './clock-kit.js';

export const PLAYERS = 2;
const MAX_LOGS = 500;
const MAX_EVENTS = 150;

export const COMMAND_FIELDS = { move: ['sq', 'quad', 'dir'] };

class Game {
    // players: [{ name, isCPU, cpuLevel }]（黒が先手。黒の席は options.firstSeat、既定は席0）
    constructor(players, options = {}) {
        if (players.length !== PLAYERS) throw new Error('2人で遊びます');
        this.options = { ...options };
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, cpuLevel: p.cpuLevel ?? null }));
        this.board = emptyBoard();
        this.firstSeat = options.firstSeat === 1 ? 1 : 0;
        this.current = this.firstSeat;
        this.ply = 0;           // 打った手の数（石の数と同じ）
        this.phase = 'play';
        this.winner = null;     // 勝った席（引き分けは null）
        this.draw = false;
        this.winLines = [];     // 5つ並んだ石のマス [{ color, cells }]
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
        return colorOf(seat, this.firstSeat);
    }

    seatOf(color) {
        return color === BLACK ? this.firstSeat : 1 - this.firstSeat;
    }

    // 置けるマス
    moves() {
        return this.isOver() ? [] : legalMoves(this.board);
    }

    counts() {
        return countStones(this.board);
    }

    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.isOver()) return this.fail('ゲームは終わっています');
        if (!this.actors().includes(playerId)) return this.fail('今はあなたの番ではありません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        if (command.type !== 'move') return this.fail('操作が正しくありません');
        const { sq, quad, dir } = command;
        if (!Number.isInteger(sq) || sq < 0 || sq >= CELLS) return this.fail('マスが正しくありません');
        if (!Number.isInteger(quad) || quad < 0 || quad > 3) return this.fail('小盤が正しくありません');
        if (!DIRS.includes(dir)) return this.fail('回す向きが正しくありません');
        if (!isEmptyAt(this.board, sq)) return this.fail('そのマスには石があります');
        this.move(playerId, sq, quad, dir);
        this.commands.push({ playerId, command: { type: 'move', sq, quad, dir } });
        return true;
    }

    move(seat, sq, quad, dir) {
        const color = this.seatColor(seat);
        this.board[sq] = color;
        this.board = rotated(this.board, quad, dir);
        this.ply++;
        this.lastMove = { seat, sq, quad, dir, color };
        this.log(`${this.players[seat].name}：${coordName(sq)} に置いて、${QUAD_NAMES[quad]}の小盤を${DIR_NAMES[dir]}に回した`);
        this.pushEvent({ type: 'move', seat, sq, quad, dir, color });
        const mask = fiveMask(this.board);
        if (mask) {
            this.finish(mask === 3 ? null : this.seatOf(mask));
        } else if (this.ply >= CELLS) {
            this.finish(null);
        } else {
            this.current = 1 - seat;
        }
    }

    // 打っていない側が勝った（相手の回した小盤で、5つ並びができた）。時間切れは含まない
    wonByRotation() {
        return this.winner !== null && this.lastMove !== null && this.winner !== this.lastMove.seat && this.winLines.length > 0;
    }

    finish(winner) {
        this.phase = 'end';
        this.winner = winner;
        this.draw = winner === null;
        this.winLines = fiveLines(this.board);
        if (winner === null) {
            const both = this.winLines.some(l => l.color === BLACK) && this.winLines.some(l => l.color === WHITE);
            this.log(both ? '終わり：回した結果、両方に5つ並びができて、引き分け' : '終わり：盤が埋まって、引き分け');
        } else {
            const mover = this.lastMove.seat;
            this.log(`終わり：${this.players[winner].name}の勝ち${winner === mover ? '' : '（相手の回した小盤で、5つ並びができた）'}`);
        }
        this.pushEvent({ type: 'end', winner, draw: this.draw, lines: this.winLines.map(l => ({ color: l.color, cells: [...l.cells] })) });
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
export default withClock(Game);
