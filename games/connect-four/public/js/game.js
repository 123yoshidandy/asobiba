/**
 * 四目並べ（2人）の進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（乱数は使わない）
 *
 * ルール（縦に落とす4つ並べの標準）
 * - 横7列・縦6段の盤。2人が交互に、好きな列にコマを1つ落とす。コマはその列の一番下の空きに止まる。赤が先手
 * - 縦・横・斜めのどれかに、自分のコマを4つ並べたら勝ち
 * - 盤が全部埋まって、だれも4つ並べていなければ引き分け
 *
 * ルールにない点・画面の都合で決めた点（README にも書く）
 * - 5つ以上並んでも勝ち（4つ並べた時点で終わるので、5つ以上になるのは、1手で2つの線がつながるときだけ）
 */

import { RED, YELLOW, colorOf, legalColumns, applyDrop, winLineAt, isFull, countDiscs, emptyBoard, CELLS, COLS } from './rules.js';

export const PLAYERS = 2;
const MAX_LOGS = 500;
const MAX_EVENTS = 150;

export const COMMAND_FIELDS = { drop: ['col'] };

export default class Game {
    // players: [{ name, isCPU, cpuLevel }]（赤が先手。赤の席は options.firstSeat、既定は席0）
    constructor(players, options = {}) {
        if (players.length !== PLAYERS) throw new Error('2人で遊びます');
        this.options = { ...options };
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, cpuLevel: p.cpuLevel ?? null }));
        this.board = emptyBoard();
        this.redSeat = options.firstSeat === 1 ? 1 : 0;
        this.current = this.redSeat;
        this.ply = 0;
        this.phase = 'play';
        this.winner = null;      // 勝った席（引き分けは null）
        this.winLine = null;     // 並んだマス
        this.lastMove = null;
        this.commands = [];
        this.logs = [];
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

    // その席のコマの色（赤の席だけ赤）
    seatColor(seat) {
        return colorOf(seat, this.redSeat);
    }

    // 落とせる列（どの席から見ても同じ）
    moves() {
        return legalColumns(this.board);
    }

    counts() {
        return countDiscs(this.board);
    }

    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.isOver()) return this.fail('ゲームは終わっています');
        if (!this.actors().includes(playerId)) return this.fail('今はあなたの番ではありません');
        if (!command || typeof command !== 'object' || command.type !== 'drop') return this.fail('操作が正しくありません');
        const { col } = command;
        if (!Number.isInteger(col) || col < 0 || col >= COLS) return this.fail('列が正しくありません');
        if (!this.moves().includes(col)) return this.fail('その列はいっぱいです');
        this.play(playerId, col);
        this.commands.push({ playerId, command: { type: 'drop', col } });
        return true;
    }

    play(seat, col) {
        const { board, sq, row } = applyDrop(this.board, col, this.seatColor(seat));
        this.board = board;
        this.ply++;
        this.lastMove = { seat, col, row, sq };
        this.log(`${this.players[seat].name}：${col + 1}列目`);
        this.pushEvent({ type: 'drop', seat, col, row, sq });
        const line = winLineAt(this.board, sq);
        if (line) this.finish(seat, line);
        else if (isFull(this.board)) this.finish(null, null);
        else this.current = 1 - seat;
    }

    finish(winner, line) {
        this.phase = 'end';
        this.winner = winner;
        this.winLine = line;
        this.log(winner === null ? '終わり：盤がいっぱいで引き分け' : `終わり：${this.players[winner].name}の勝ち（${line.length}つ並び）`);
        this.pushEvent({ type: 'end', winner, line });
    }

    // ---- 記録 ----

    log(text) {
        this.logs.push(text);
        if (this.logs.length > MAX_LOGS) this.logs.splice(0, this.logs.length - MAX_LOGS);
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

export { RED, YELLOW, CELLS };
