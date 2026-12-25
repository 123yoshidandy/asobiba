/**
 * よつぞろえの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（乱数は使わない）
 *
 * ルール
 * - 盤は 4×4。駒は16個（色・高さ・形・穴の4つの特徴が2通りずつ）。駒はどちらの物でもない
 * - 先手は、相手に渡す駒を1つ選ぶ（give）。渡された人は、それを空いたマスに置き（place）、続けて、相手に渡す駒を選ぶ
 * - 置いて、同じ特徴の駒が4つ、縦・横・斜めに並んだら、置いた人の勝ち（options.square なら 2×2 の四角も）
 * - 16個を置いてもそろわなければ引き分け
 */

import { PIECES, CELLS, EMPTY, initialBoard, winningGroup, unusedPieces, emptyCells, cellName, pieceName, TRAITS } from './rules.js';
import { withClock } from './clock-kit.js';

export const PLAYERS = 2;
const MAX_LOGS = 500;
const MAX_EVENTS = 100;

export const COMMAND_FIELDS = { give: ['piece'], place: ['to'] };

const isInt = (v, limit) => Number.isInteger(v) && v >= 0 && v < limit;

class Game {
    // players: [{ name, isCPU, cpuLevel }]（先に駒を渡す席は options.firstSeat、既定は席0）。options.square：2×2 でも勝ち
    constructor(players, options = {}) {
        if (players.length !== PLAYERS) throw new Error('2人で遊びます');
        this.options = { ...options };
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, cpuLevel: p.cpuLevel ?? null }));
        this.square = options.square === true;
        this.board = initialBoard();
        this.hand = null;               // 渡されて、これから置く駒
        this.firstSeat = options.firstSeat === 1 ? 1 : 0;
        this.current = this.firstSeat;
        this.ply = 0;                   // 受け付けた操作の数
        this.phase = 'give';            // give・place・end
        this.winner = null;             // 勝った席（引き分けは null）
        this.reason = null;             // 終わった理由：line・full
        this.winCells = null;           // そろった4マス
        this.winTraits = null;          // そろった特徴の番号
        this.lastMove = null;           // 最後に置いた { seat, to }
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;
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

    // 今の手番の、次にできること。give（渡す）・place（置く）・終わったら null
    step() {
        return this.isOver() ? null : this.phase;
    }

    // 手番の人の合法手：{ places: [マス], pieces: [駒] }
    legal(seat = this.current) {
        const result = { places: [], pieces: [] };
        if (this.isOver() || seat !== this.current) return result;
        if (this.phase === 'place') result.places = emptyCells(this.board);
        else result.pieces = unusedPieces(this.board, this.hand);
        return result;
    }

    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.isOver()) return this.fail('ゲームは終わっています');
        if (!this.actors().includes(playerId)) return this.fail('今はあなたの番ではありません');
        if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('操作が正しくありません');
        if (command.type !== this.phase) return this.fail(this.phase === 'place' ? '今は、渡された駒を置く番です' : '今は、相手に渡す駒を選ぶ番です');
        if (command.type === 'give') {
            const { piece } = command;
            if (!isInt(piece, PIECES) || !unusedPieces(this.board, this.hand).includes(piece)) return this.fail('その駒は選べません');
            this.give(playerId, piece);
        } else {
            const { to } = command;
            if (!isInt(to, CELLS) || this.board[to] !== EMPTY) return this.fail('そこには置けません');
            this.place(playerId, to);
        }
        this.ply++;
        this.commands.push({ playerId, command: command.type === 'give' ? { type: 'give', piece: command.piece } : { type: 'place', to: command.to } });
        return true;
    }

    give(seat, piece) {
        this.hand = piece;
        this.log(`${this.players[seat].name}：${pieceName(piece)}を渡す`);
        this.pushEvent({ type: 'give', seat, piece });
        this.current = 1 - seat;
        this.phase = 'place';
    }

    place(seat, to) {
        const piece = this.hand;
        this.board[to] = piece;
        this.hand = null;
        this.lastMove = { seat, to };
        this.log(`${this.players[seat].name}：${cellName(to)}に置く`);
        this.pushEvent({ type: 'place', seat, to, piece });
        const found = winningGroup(this.board, to, this.square);
        if (found) {
            this.winCells = found.cells;
            this.winTraits = found.traits;
            return this.finish(seat, 'line');
        }
        if (!this.board.includes(EMPTY)) return this.finish(null, 'full');
        this.phase = 'give';
        return undefined;
    }

    finish(winner, reason) {
        this.phase = 'end';
        this.winner = winner;
        this.reason = reason;
        const traits = (this.winTraits ?? []).map(i => TRAITS[i].label).join('・');
        this.log(winner === null ? '引き分け（16個を置いてもそろわない）' : `終わり：${this.players[winner].name}の勝ち（${traits}がそろった）`);
        this.pushEvent({ type: 'end', winner, reason });
    }

    // ---- 記録 ----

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

// 持ち時間（options.clock。clock-kit.js）。時間切れは、手番の側の負け
export default withClock(Game, { timeoutFields: () => ({ winCells: null, winTraits: null }) });
