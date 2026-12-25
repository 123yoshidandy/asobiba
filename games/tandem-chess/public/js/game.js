/**
 * タンデムチェス（2人1組で2面）の進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じ対局を再現できる
 *
 * ルール（詳しくは README）
 * - 4席。番は 面Aの白(0) → 面Bの白(1) → 面Bの黒(2) → 面Aの黒(3) の順で回る。席0と2が組、席1と3が組
 * - 取った駒は、相棒の持ち駒になる（成った駒はポーンに戻る）。持ち駒は、空いた升に打てる（ポーンは1段目と8段目に打てない）
 * - どちらかの面で詰みになったら、詰ませた側の組の勝ち
 * - 合法な手がなくても、相棒から届く駒を打てば守れる王手は詰みにしない。その人は番を飛ばして待つ（続けて3回まで。4回目で詰み）
 *   王手でなく指す手がないときも、同じように待ち、待ちきれなければ引き分け
 * - 手数の上限（2面の合計で MAX_MOVES 手）になったら、駒の点の多い組の勝ち（差が3点より小さければ引き分け）
 */

import { createSeed } from './random.js';
import {
    Position, START_FEN, WHITE, BLACK, PAWN, KNIGHT, DROP_TYPES, LETTER, findMove, toSan, moveTo, moveFrom, moveFlag,
    isDrop, dropType, FLAG_EP, typeOf, sqName, isSquareName, moveToUci
} from './rules.js';

export const PLAYERS = 4;
export const MIN_PLAYERS = PLAYERS;
export const MAX_PLAYERS = PLAYERS;
export const MAX_MOVES = 240;
export const MAX_WAITS = 3;
export const PIECE_POINTS = [0, 1, 3, 3, 5, 9, 0];
export const BOARD_NAMES = ['A', 'B'];
export const SEATS = [
    { board: 0, color: WHITE },
    { board: 1, color: WHITE },
    { board: 1, color: BLACK },
    { board: 0, color: BLACK }
];
export const teamOf = (seat) => seat % 2;
export const partnerOf = (seat) => (seat + 2) % PLAYERS;
export const seatName = (seat) => `${BOARD_NAMES[SEATS[seat].board]}の${SEATS[seat].color === WHITE ? '白' : '黒'}`;

export const COMMAND_FIELDS = { move: ['from', 'to', 'promo'] };

const MAX_LOGS = 400;
const MAX_EVENTS = 100;

// 王手を、持ち駒がそろえば合駒で守れるか（ナイトはどの升にも打てるので、ナイトを1枚持たせて調べる）
export function canBlockLater(pos) {
    const counts = pos.pocket[pos.turn];
    const saved = counts.slice();
    counts.fill(0);
    counts[KNIGHT] = 1;
    const drops = [];
    pos.generateDrops(drops);
    const found = drops.some(m => {
        if (!pos.make(m)) return false;
        pos.unmake();
        return true;
    });
    counts.set(saved);
    return found;
}

// 手番の側に、盤の上の手も打つ手もないときの状態：'move'（指せる）・'wait'（駒を待てる）・'mate'・'stale'
export function standing(pos, legal = pos.legalMoves()) {
    if (legal.length) return 'move';
    if (pos.inCheck()) return canBlockLater(pos) ? 'wait' : 'mate';
    // 王手でないなら、空いた升があれば駒が届けば打てる
    return pos.toArray().includes('') ? 'wait' : 'stale';
}

export default class Game {
    // players: [{ name, isCPU, cpuLevel }]（席の順）。options: { seed, fens（テスト用）, maxMoves }
    constructor(players, options = {}) {
        if (players.length !== PLAYERS) throw new Error('4席で遊びます');
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed };
        if (options.fens) this.options.fens = [...options.fens];
        if (options.maxMoves) this.options.maxMoves = options.maxMoves;
        this.maxMoves = options.maxMoves ?? MAX_MOVES;
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, cpuLevel: p.cpuLevel ?? null }));
        this.boards = [0, 1].map(i => new Position(options.fens?.[i] ?? START_FEN, { drops: true }));
        this.lastMoves = [null, null];   // 面ごとの直前の手 { from, to }（打った手は from が null）
        this.turn = 0;
        this.waits = [0, 0, 0, 0];
        this.moveCount = 0;
        this.phase = 'play';
        this.winnerTeam = null;          // 勝った組（0・1）。引き分けは null
        this.reason = null;              // 'mate'・'points'・'stale'
        this.endBoard = null;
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
        return this.isOver() ? [] : [this.turn];
    }

    get winners() {
        return this.winnerTeam === null ? [] : [this.winnerTeam, this.winnerTeam + 2];
    }

    boardOf(seat) {
        return this.boards[SEATS[seat].board];
    }

    // 手番の席の合法手（UCI の文字。打つ手は 'N@f3'）
    legalFor(seat) {
        if (this.isOver() || seat !== this.turn) return [];
        return this.boardOf(seat).legalMoves().map(moveToUci);
    }

    // { type: 'move', from: 'e2' か 'N@', to: 'e4', promo: 'q' など }
    // 断る操作は状態を変えない
    applyCommand(seat, command) {
        this.lastError = null;
        if (this.isOver()) return this.fail('対局は終わっています');
        if (!this.players[seat]) return this.fail('参加していません');
        if (!command || typeof command !== 'object' || command.type !== 'move') return this.fail('今はその操作はできません');
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        const { from, to } = command;
        const promo = command.promo ?? '';
        if (typeof from !== 'string' || !(isSquareName(from) || /^[PNBRQ]@$/.test(from)) || !isSquareName(to) || !['', 'q', 'r', 'b', 'n'].includes(promo)) {
            return this.fail('操作が正しくありません');
        }
        const pos = this.boardOf(seat);
        const legal = pos.legalMoves();
        const move = findMove(legal, from, to, promo);
        if (move === null) return this.fail('その手は指せません');
        this.play(seat, move, legal);
        this.commands.push({ playerId: seat, command: promo ? { type: 'move', from, to, promo } : { type: 'move', from, to } });
        return true;
    }

    play(seat, move, legal = this.boardOf(seat).legalMoves()) {
        const { board, color } = SEATS[seat];
        const pos = this.boards[board];
        const san = toSan(pos, move, legal);
        // 取る駒（成った駒はポーン）
        let captured = 0;
        if (pos.isCapture(move)) {
            const sq = moveFlag(move) === FLAG_EP ? moveTo(move) + (color === WHITE ? -16 : 16) : moveTo(move);
            captured = pos.promoted[sq] ? PAWN : typeOf(pos.board[sq]);
        }
        pos.make(move);
        pos.sp = 0;   // 戻さないので、記録の場所を空ける
        if (captured) {
            // 取った側の持ち駒には入れず、相棒（もう一方の面の反対の色）に渡す
            pos.pocket[color][captured] -= 1;
            this.boards[1 - board].pocket[color ^ 1][captured] += 1;
            this.boards.forEach(b => b.computeHash());
        }
        this.lastMoves[board] = { from: isDrop(move) ? null : sqName(moveFrom(move)), to: sqName(moveTo(move)) };
        this.waits[seat] = 0;
        this.moveCount += 1;
        const given = captured ? LETTER[captured] : null;
        this.emit({ type: 'move', seat, board, san, drop: isDrop(move) ? LETTER[dropType(move)] : null, given, check: pos.inCheck() });
        this.log(`${seatName(seat)} ${this.players[seat].name}：${san}`);

        // 指した面の相手が、守りようのない詰みになったら終わり
        const reply = pos.legalMoves();
        if (standing(pos, reply) === 'mate') return this.finish(teamOf(seat), 'mate', board);
        if (this.moveCount >= this.maxMoves) return this.finishByPoints();
        return this.advance();
    }

    // 次に指せる席まで番を回す。駒を待つ人は飛ばす
    advance() {
        for (;;) {
            this.turn = (this.turn + 1) % PLAYERS;
            const { board, color } = SEATS[this.turn];
            const pos = this.boards[board];
            if (pos.turn !== color) continue;   // この面は、相手の番（待っている）
            const state = standing(pos);
            if (state === 'move') return true;
            if (state === 'wait' && this.waits[this.turn] < MAX_WAITS) {
                this.waits[this.turn] += 1;
                this.emit({ type: 'wait', seat: this.turn, board });
                this.log(`${seatName(this.turn)} ${this.players[this.turn].name}：駒を待つ（${this.waits[this.turn]}回目）`);
                continue;
            }
            if (pos.inCheck()) return this.finish(teamOf(this.turn) ^ 1, 'mate', board);
            return this.finish(null, 'stale', board);
        }
    }

    // 組の駒の点（盤の上と持ち駒）
    points(team) {
        return [team, team + 2].reduce((sum, seat) => {
            const { board, color } = SEATS[seat];
            const pos = this.boards[board];
            let points = DROP_TYPES.reduce((n, type) => n + pos.pocket[color][type] * PIECE_POINTS[type], 0);
            for (let sq = 0; sq < 128; sq++) {
                const p = (sq & 0x88) ? 0 : pos.board[sq];
                if (p && (p >> 3) === color) points += PIECE_POINTS[typeOf(p)];
            }
            return sum + points;
        }, 0);
    }

    finishByPoints() {
        const diff = this.points(0) - this.points(1);
        return this.finish(Math.abs(diff) < 3 ? null : (diff > 0 ? 0 : 1), 'points', null);
    }

    finish(team, reason, board) {
        this.phase = 'end';
        this.winnerTeam = team;
        this.reason = reason;
        this.endBoard = board;
        this.emit({ type: 'end', team, reason, board });
        const names = team === null ? '引き分け' : `${this.players[team].name}・${this.players[team + 2].name}の組の勝ち`;
        const why = reason === 'mate' ? `${BOARD_NAMES[board]}面で詰み` : reason === 'stale' ? `${BOARD_NAMES[board]}面で指す手がない` : `${this.maxMoves}手になった（駒の点 ${this.points(0)} 対 ${this.points(1)}）`;
        this.log(`${why}。${names}`);
        return true;
    }

    emit(event) {
        this.events.push({ seq: ++this.eventSeq, ...event });
        if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS);
    }

    get logTotal() {
        return this.logDropped + this.logs.length;
    }

    log(text) {
        this.logs.push(text);
        if (this.logs.length > MAX_LOGS) this.logDropped += this.logs.splice(0, this.logs.length - MAX_LOGS).length;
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
            if (!game.applyCommand(playerId, command)) {
                throw new Error(`操作 ${index} を再現できませんでした: ${game.lastError}`);
            }
        });
        return game;
    }
}
