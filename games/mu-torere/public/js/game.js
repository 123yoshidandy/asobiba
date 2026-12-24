/**
 * ムトレレ（Mū Tōrere。ニュージーランドのマオリの古典）の進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（乱数は使わない）
 *
 * ルール
 * - 盤は、外周の8点が輪になり、中央に1点がある星形。各自4個の駒を持つ。先手は白
 * - 最初の並び：白が外周の 0〜3、黒が 4〜7。中央は空き
 * - 交互に、自分の駒を1つ、隣の空き点へ動かす（外周の隣、または中央）
 * - 外周の駒が中央へ入れるのは、その駒の外周の隣のどちらかが相手の駒のときだけ。中央の駒は、外周の空き点のどこへでも動かせる
 * - 自分の番で動かせなければ、その人の負け
 *
 * ルールにない点・画面の都合で決めた点（README にも書く）
 * - 引き分け：同じ局面（手番も同じ）が3回出たときは引き分け（終わらない試合を防ぐ）
 */

import { WHITE, BLACK, PIECES, CELLS, CENTER, colorOf, ptName, initialBoard, countOn, moveList, isLegalMove } from './rules.js';

export const PLAYERS = 2;
const MAX_LOGS = 500;
const MAX_EVENTS = 150;

export const COMMAND_FIELDS = { move: ['from', 'to'] };

const isPt = (v) => Number.isInteger(v) && v >= 0 && v < CELLS;

export default class Game {
    // players: [{ name, isCPU, cpuLevel }]（白が先手。白の席は options.firstSeat、既定は席0）
    constructor(players, options = {}) {
        if (players.length !== PLAYERS) throw new Error('2人で遊びます');
        this.options = { ...options };
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, cpuLevel: p.cpuLevel ?? null }));
        this.board = initialBoard();
        this.firstSeat = options.firstSeat === 1 ? 1 : 0;
        this.current = this.firstSeat;
        this.ply = 0;                   // 受け付けた操作の数
        this.phase = 'move';            // move・end
        this.seen = new Map([[`${this.board.join('')}|${this.current}`, 1]]); // 局面（手番つき）の出た回数
        this.winner = null;             // 勝った席（引き分けは null）
        this.reason = null;             // 終わった理由：blocked・repeat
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

    // その席の駒の色（先手だけ白）
    seatColor(seat) {
        return colorOf(seat, this.firstSeat);
    }

    // その席の駒の数（いつも4個）
    countsOf(seat) {
        return { on: countOn(this.board, this.seatColor(seat)), total: PIECES };
    }

    // 今の手番の、次にできること。move・終わったら null
    step() {
        return this.isOver() ? null : 'move';
    }

    // 手番の人の合法手：{ step, moves: [{ from, to }] }
    legal(seat = this.current) {
        const result = { step: this.step(), moves: [] };
        if (this.isOver() || seat !== this.current) return result;
        result.moves = moveList(this.board, this.seatColor(seat));
        return result;
    }

    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.isOver()) return this.fail('ゲームは終わっています');
        if (!this.actors().includes(playerId)) return this.fail('今はあなたの番ではありません');
        if (!command || typeof command !== 'object' || command.type !== 'move') return this.fail('操作が正しくありません');
        const seat = playerId;
        const color = this.seatColor(seat);
        const { from, to } = command;
        if (!isPt(from) || !isPt(to)) return this.fail('点が正しくありません');
        if (this.board[from] !== color) return this.fail('動かせるのは自分の駒だけです');
        if (this.board[to]) return this.fail('そこには動かせません');
        if (!isLegalMove(this.board, color, from, to)) {
            return this.fail(to === CENTER ? '中央へ入れるのは、隣に相手の駒がある駒だけです' : '隣の空いている点へだけ動かせます');
        }
        this.move(seat, color, from, to);
        this.ply++;
        this.commands.push({ playerId, command: { type: 'move', from, to } });
        return true;
    }

    move(seat, color, from, to) {
        this.board[from] = 0;
        this.board[to] = color;
        this.lastMove = { seat, type: 'move', from, to };
        this.log(`${this.players[seat].name}：${ptName(from)}→${ptName(to)}`);
        this.pushEvent({ type: 'move', seat, from, to });
        this.endTurn(seat);
    }

    // 同じ局面を数えるときの値（盤と手番の席）
    positionKey(seat = this.current) {
        return `${this.board.join('')}|${seat}`;
    }

    // 番を終える：勝ち負け・引き分けを調べて、相手の番にする
    endTurn(seat) {
        const foe = 1 - seat;
        this.current = foe;
        if (!moveList(this.board, this.seatColor(foe)).length) return this.finish(seat, 'blocked');
        const key = this.positionKey(foe);
        const count = (this.seen.get(key) ?? 0) + 1;
        this.seen.set(key, count);
        if (count >= 3) return this.finish(null, 'repeat');
        return undefined;
    }

    finish(winner, reason) {
        this.phase = 'end';
        this.winner = winner;
        this.reason = reason;
        const text = { blocked: '相手が動かせなくなった', repeat: '同じ局面が3回出た' }[reason];
        this.log(winner === null ? `引き分け（${text}）` : `終わり：${this.players[winner].name}の勝ち（${text}）`);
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

export { WHITE, BLACK };
