/**
 * 四目並べ（2人）の進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（乱数は使わない）
 *
 * ルール（縦に落とす4つ並べの標準）
 * - 横7列・縦6段の盤（options.size で 5列×4段・8列×7段も選べる。並べる数は4のまま）。2人が交互に、好きな列にコマを1つ落とす。コマはその列の一番下の空きに止まる。赤が先手
 * - 縦・横・斜めのどれかに、自分のコマを4つ並べたら勝ち
 * - 盤が全部埋まって、だれも4つ並べていなければ引き分け
 *
 * ミゼール（逆）ルール（options.misere）
 * - 落とし方は同じで、勝ち負けだけを反転する。縦・横・斜めのどれかに、自分のコマを4つ並べてしまった方が負け
 * - 盤が全部埋まって、だれも4つ並べていなければ引き分け。4つ並ぶ列しか落とせないときも、落とさなければならない（並べて負ける）
 *
 * オプション（options。既定のままなら記録に入れない）：size（'5x4'・'7x6'・'8x7'。既定 '7x6'）・misere（true で逆ルール）・firstSeat・startedAt
 *
 * ルールにない点・画面の都合で決めた点（README にも書く）
 * - 5つ以上並んでも勝ち（4つ並べた時点で終わるので、5つ以上になるのは、1手で2つの線がつながるときだけ）
 */

import { RED, YELLOW, BOARD_SIZES, DEFAULT_SIZE, colorOf, legalColumns, applyDrop, winLineAt, isFull, countDiscs, emptyBoard, CELLS } from './rules.js';

export const PLAYERS = 2;
const MAX_LOGS = 500;
const MAX_EVENTS = 150;

export const COMMAND_FIELDS = { drop: ['col'] };

// 遊び方（タイトル画面とロビー）。desc はタイトルの1行の説明
export const RULES = {
    normal: { label: 'ふつう', desc: '4つ並べたら勝ち' },
    misere: { label: 'ミゼール（逆）', desc: '4つ並べたら負け' }
};

// オプションを確かめる（変な値は断る）。既定の値（size '7x6'・misere なし）は入れない
export function normalizeOptions(options = {}) {
    const { size, misere, ...rest } = options;
    if (size !== undefined && !Object.hasOwn(BOARD_SIZES, size)) throw new Error('盤の大きさが正しくありません');
    if (misere !== undefined && typeof misere !== 'boolean') throw new Error('遊び方が正しくありません');
    return { ...rest, ...(size !== undefined && size !== DEFAULT_SIZE ? { size } : {}), ...(misere ? { misere: true } : {}) };
}

export default class Game {
    // players: [{ name, isCPU, cpuLevel }]（赤が先手。赤の席は options.firstSeat、既定は席0）
    constructor(players, options = {}) {
        if (players.length !== PLAYERS) throw new Error('2人で遊びます');
        this.options = normalizeOptions(options);
        this.size = this.options.size ?? DEFAULT_SIZE;
        this.cols = BOARD_SIZES[this.size].cols;
        this.rows = BOARD_SIZES[this.size].rows;
        this.misere = this.options.misere === true;
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, cpuLevel: p.cpuLevel ?? null }));
        this.board = emptyBoard(this.size);
        this.redSeat = options.firstSeat === 1 ? 1 : 0;
        this.current = this.redSeat;
        this.ply = 0;
        this.phase = 'play';
        this.winner = null;      // 勝った席（引き分けは null）
        this.winLine = null;     // 並んだマス（ミゼールでは、並べてしまった方の線）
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
        if (!Number.isInteger(col) || col < 0 || col >= this.cols) return this.fail('列が正しくありません');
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
        // ミゼールは、4つ並べた方が負け
        if (line) this.finish(this.misere ? 1 - seat : seat, line);
        else if (isFull(this.board)) this.finish(null, null);
        else this.current = 1 - seat;
    }

    finish(winner, line) {
        this.phase = 'end';
        this.winner = winner;
        this.winLine = line;
        this.log(winner === null ? '終わり：盤がいっぱいで引き分け'
            : this.misere ? `終わり：${this.players[1 - winner].name}が${line.length}つ並べてしまい、${this.players[winner].name}の勝ち`
                : `終わり：${this.players[winner].name}の勝ち（${line.length}つ並び）`);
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
