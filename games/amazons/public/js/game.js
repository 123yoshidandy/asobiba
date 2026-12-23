/**
 * アマゾン（2人）の進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（乱数は使わない）
 *
 * ルール
 * - 盤は 8×8（入門）か 10×10。各自4つの女王を持つ。朱が先手（朱の席は firstSeat。既定は席0。オンラインでは毎回ランダムに決まる）
 * - 自分の番には、(1) 自分の女王を1つ、縦・横・斜めに、ほかの駒や矢を飛び越さずに好きなだけ動かし、(2) 動いた先から、同じように矢を1本撃つ。矢が落ちたマスは、その後ずっと通れず、止まれない
 * - 駒の取り合いはない。自分の番に、動かせる女王がない（4つとも、まわりを駒や矢や盤の端でふさがれた）側が負け。引き分けはない
 *
 * 画面の都合で決めた点（README にも書く）
 * - 「動かす」と「矢を撃つ」は1つの操作（move）として記録する。画面では、女王・動く先・矢の先を順に選び、選び終えるまでは盤に反映しない
 * - 矢を撃たずに終えることはできない
 */

import { RED, WHITE, SIZES, DEFAULT_SIZE, colorOf, initialBoard, moveError, played, hasMove, coordName, normalizeSize } from './rules.js';
import { withClock } from './clock-kit.js';

export const PLAYERS = 2;
const MAX_LOGS = 500;
const MAX_EVENTS = 150;

export const COMMAND_FIELDS = { move: ['from', 'to', 'arrow'] };

class Game {
    // players: [{ name, isCPU, cpuLevel }]（朱が先手。朱の席は options.firstSeat、既定は席0。盤の大きさは options.size（8 か 10。既定 10））
    constructor(players, options = {}) {
        if (players.length !== PLAYERS) throw new Error('2人で遊びます');
        this.options = { ...options };
        this.size = normalizeSize(options.size ?? DEFAULT_SIZE);
        this.options.size = this.size;
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, cpuLevel: p.cpuLevel ?? null }));
        this.board = initialBoard(this.size);
        this.firstSeat = options.firstSeat === 1 ? 1 : 0;
        this.current = this.firstSeat;
        this.ply = 0;           // 打った手の数
        this.phase = 'play';
        this.winner = null;     // 勝った席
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

    // その席の女王の色（朱の席だけ朱）
    seatColor(seat) {
        return colorOf(seat, this.firstSeat);
    }

    seatOf(color) {
        return color === RED ? this.firstSeat : 1 - this.firstSeat;
    }

    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.isOver()) return this.fail('ゲームは終わっています');
        if (!this.actors().includes(playerId)) return this.fail('今はあなたの番ではありません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        if (command.type !== 'move') return this.fail('操作が正しくありません');
        const { from, to, arrow } = command;
        const error = moveError(this.board, this.size, this.seatColor(playerId), from, to, arrow);
        if (error) return this.fail(error);
        this.move(playerId, from, to, arrow);
        this.commands.push({ playerId, command: { type: 'move', from, to, arrow } });
        return true;
    }

    move(seat, from, to, arrow) {
        const color = this.seatColor(seat);
        const n = this.size;
        this.board = played(this.board, from, to, arrow);
        this.ply++;
        this.lastMove = { seat, from, to, arrow, color };
        this.log(`${this.players[seat].name}：${coordName(from, n)} の女王を ${coordName(to, n)} へ動かし、矢を ${coordName(arrow, n)} へ撃った`);
        this.pushEvent({ type: 'move', seat, from, to, arrow, color });
        const next = 1 - seat;
        if (hasMove(this.board, n, this.seatColor(next))) {
            this.current = next;
        } else {
            this.finish(seat);
        }
    }

    finish(winner) {
        this.phase = 'end';
        this.winner = winner;
        this.log(`終わり：${this.players[1 - winner].name}は動かせる女王がなくなり、${this.players[winner].name}の勝ち`);
        this.pushEvent({ type: 'end', winner });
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

export { RED, WHITE, SIZES };

// 持ち時間（options.clock。clock-kit.js）。時間切れは、手番の側の負け
export default withClock(Game);
