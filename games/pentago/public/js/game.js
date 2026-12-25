/**
 * ペンタゴの進行（2人の 6×6。options.xl が true なら、4人の 9×9）
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（乱数は使わない）
 *
 * ルール
 * - 6×6 の盤が、3×3 の小盤4つに分かれている。2人が交互に、(1) 空いているマスに自分の石を置き、(2) 小盤を1つ選んで、時計回りか反時計回りに90度回す
 * - 縦・横・斜めに自分の石が5つ以上並んだら勝ち。判定は、回したあとの盤で行う
 * - 回した結果、相手の5つ並びができたら、相手の勝ち。両方の5つ並びができたら引き分け。盤が埋まって（36個）誰も並ばなければ引き分け
 * - 黒が先手。黒の席は firstSeat（既定は席0。オンラインでは create に渡される firstSeat で毎回ランダムに決まる）
 * - 4人（xl）：9×9 の小盤9つ。黒・白・赤・青の順に打つ。回す小盤は9つのどれでもよい。回したあとに5つ並んだ色がすべて勝ち（複数なら、全員の勝ち）。
 *   盤が埋まって（81個）誰も並ばなければ引き分け。持ち時間は使わない
 *
 * 画面の都合で決めた点（README にも書く）
 * - 「置く」と「回す」は1つの操作（move）として記録する。画面では、置いてから回す小盤と向きを選ぶ2段で、選び終えるまでは盤に反映しない
 * - 回さずに終えることはできない（石を置いたあとは、必ずどれかの小盤を回す）
 */

import { BLACK, WHITE, CELLS, DIRS, SIZE, XL_SIZE, XL_PLAYERS, colorOf, colorBit, legalMoves, isEmptyAt, rotated, fiveMask, fiveLines, countStones, emptyBoard, coordName, quadNames, DIR_NAMES } from './rules.js';
import { withClock } from './clock-kit.js';

export const PLAYERS = 2;
const MAX_LOGS = 500;
const MAX_EVENTS = 150;

export const COMMAND_FIELDS = { move: ['sq', 'quad', 'dir'] };

class Game {
    // players: [{ name, isCPU, cpuLevel }]（黒が先手。黒の席は options.firstSeat、既定は席0）
    constructor(players, options = {}) {
        this.xl = options.xl === true;
        const count = this.xl ? XL_PLAYERS : PLAYERS;
        if (players.length !== count) throw new Error(`${count}人で遊びます`);
        this.size = this.xl ? XL_SIZE : SIZE;
        this.options = { ...options };
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, cpuLevel: p.cpuLevel ?? null }));
        this.board = emptyBoard(this.size);
        this.firstSeat = Number.isInteger(options.firstSeat) && options.firstSeat >= 0 && options.firstSeat < count ? options.firstSeat : 0;
        this.current = this.firstSeat;
        this.ply = 0;           // 打った手の数（石の数と同じ）
        this.phase = 'play';
        this.winner = null;     // 勝った席（引き分けは null）
        this.draw = false;
        this.winners = [];      // 勝った席の全部（4人の盤は、複数のこともある）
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
        return colorOf(seat, this.firstSeat, this.players.length);
    }

    seatOf(color) {
        return (this.firstSeat + color - 1) % this.players.length;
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
        if (!Number.isInteger(sq) || sq < 0 || sq >= this.board.length) return this.fail('マスが正しくありません');
        if (!Number.isInteger(quad) || quad < 0 || quad >= (this.size / 3) ** 2) return this.fail('小盤が正しくありません');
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
        this.log(`${this.players[seat].name}：${coordName(sq, this.size)} に置いて、${quadNames(this.size)[quad]}の小盤を${DIR_NAMES[dir]}に回した`);
        this.pushEvent({ type: 'move', seat, sq, quad, dir, color });
        const mask = fiveMask(this.board);
        if (mask) {
            const winners = this.players.map(p => p.id).filter(id => mask & colorBit(this.seatColor(id)));
            // 2人の盤で両方に並んだら引き分け。4人の盤は、並んだ人の全員が勝ち
            if (this.xl) this.finish(winners.length === 1 ? winners[0] : null, winners);
            else this.finish(winners.length === 1 ? winners[0] : null);
        } else if (this.ply >= this.board.length) {
            this.finish(null);
        } else {
            this.current = (seat + 1) % this.players.length;
        }
    }

    // 打っていない側が勝った（相手の回した小盤で、5つ並びができた）。時間切れは含まない
    wonByRotation() {
        return this.winners.length > 0 && this.lastMove !== null && !this.winners.includes(this.lastMove.seat) && this.winLines.length > 0;
    }

    finish(winner, winners = winner === null ? [] : [winner]) {
        this.phase = 'end';
        this.winner = winner;
        this.winners = winners;
        this.draw = winners.length === 0;
        this.winLines = fiveLines(this.board);
        if (winners.length > 1) {
            this.log(`終わり：${winners.map(id => this.players[id].name).join('・')}の勝ち（同時に5つ並びができた）`);
        } else if (winner === null) {
            const both = this.winLines.some(l => l.color === BLACK) && this.winLines.some(l => l.color === WHITE);
            this.log(both ? '終わり：回した結果、両方に5つ並びができて、引き分け' : '終わり：盤が埋まって、引き分け');
        } else {
            const mover = this.lastMove.seat;
            this.log(`終わり：${this.players[winner].name}の勝ち${winner === mover ? '' : '（相手の回した小盤で、5つ並びができた）'}`);
        }
        this.pushEvent({ type: 'end', winner, draw: this.draw, ...(this.xl ? { winners: [...winners] } : {}), lines: this.winLines.map(l => ({ color: l.color, cells: [...l.cells] })) });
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

    // 持ち時間の時間切れ（clock-kit.js）は winner だけを入れる
    winningSeats() {
        return this.winners.length || this.winner === null ? this.winners : [this.winner];
    }

    persist() {
        return {
            players: this.players.map(p => ({ name: p.name, isCPU: p.isCPU, cpuLevel: p.cpuLevel })),
            options: { ...this.options },
            commands: structuredClone(this.commands)
        };
    }

    static replay(players, options, commands) {
        const game = new this(players, options);
        commands.forEach(({ playerId, command }, index) => {
            if (!game.applyCommand(playerId, command)) throw new Error(`操作 ${index} を再現できませんでした: ${game.lastError}`);
        });
        return game;
    }
}

export { BLACK, WHITE, CELLS };

// 持ち時間（options.clock。clock-kit.js）。時間切れは、手番の側の負け
// 持ち時間の部品は2人用なので、4人の盤では使わない
export default class PentagoGame extends withClock(Game) {
    setClock(value) {
        if (!this.xl) super.setClock(value);
    }
}
