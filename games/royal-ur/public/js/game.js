/**
 * ウルの競走（ロイヤル・ゲーム・オブ・ウル）の進行（2人）
 * ルールの中身は rules.js。ここでは、先手、操作の受け付けと記録、出来事の記録を受け持つ
 * 操作は roll（賽を振る）と move（駒を動かす）の2つ。賽の目はシードから決まるので、
 * 受け付けた操作を commands に記録すれば、Game.replay で同じゲームを再現できる
 * 0 の目や動かせる駒がないときは、振った操作の中で番が移る（stuck の出来事を残す）
 */

import { createSeed, createRandom } from './random.js';
import {
    createState, legalMoves, applyMove, hasWon, isRosette, DICE_COUNT, PIECES_FULL, PIECES_SHORT, START, DONE
} from './rules.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 2;
export const PIECE_CHOICES = [PIECES_FULL, PIECES_SHORT];
// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { roll: [], move: ['piece'] };
const MAX_EVENTS = 80;

export const normalizePieces = (n) => (Number(n) === PIECES_SHORT ? PIECES_SHORT : PIECES_FULL);

export default class Game {
    // players: [{ name, isCPU }]（2人）、options: { seed, pieces }
    constructor(players, options = {}) {
        if (players.length !== 2) throw new Error('2人で遊びます');
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed, pieces: normalizePieces(options.pieces) };
        this.random = createRandom(seed);
        this.first = Math.floor(this.random() * 2);
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU }));
        this.state = { ...createState(this.options.pieces), current: this.first, phase: 'roll', roll: null, dice: null, winner: null };
        this.commands = [];
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
    }

    get current() {
        return this.isOver() ? null : this.state.current;
    }

    get phase() {
        return this.state.phase;
    }

    isOver() {
        return this.state.winner !== null;
    }

    get winner() {
        return this.state.winner;
    }

    actors() {
        return this.isOver() ? [] : [this.state.current];
    }

    // 駒を選ぶ局面での、動かせる手
    moves() {
        const s = this.state;
        if (this.isOver() || s.phase !== 'move') return [];
        return legalMoves(s, s.current, s.roll);
    }

    legalActions() {
        if (this.isOver()) return [];
        if (this.state.phase === 'roll') return [{ type: 'roll' }];
        return this.moves().map(m => ({ type: 'move', piece: m.piece }));
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false（状態は変えない）
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.isOver()) return this.fail('ゲームは終わっています');
        if (playerId !== 0 && playerId !== 1) return this.fail('席が正しくありません');
        if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('操作が正しくありません');
        if (playerId !== this.state.current) return this.fail('あなたの番ではありません');
        return command.type === 'roll' ? this.roll(playerId) : this.move(playerId, command);
    }

    roll(seat) {
        const s = this.state;
        if (s.phase !== 'roll') return this.fail('先に駒を動かしてください');
        // 四面体の賽4つ。先の白い角が上を向く数が、進むマス数（0〜4）
        s.dice = Array.from({ length: DICE_COUNT }, () => (this.random() < 0.5 ? 1 : 0));
        s.roll = s.dice.reduce((a, b) => a + b, 0);
        this.commands.push({ playerId: seat, command: { type: 'roll' } });
        this.emit({ type: 'roll', seat, roll: s.roll });
        if (legalMoves(s, seat, s.roll).length > 0) {
            s.phase = 'move';
            return true;
        }
        this.emit({ type: 'stuck', seat, roll: s.roll });
        this.pass();
        return true;
    }

    move(seat, command) {
        const s = this.state;
        if (s.phase !== 'move') return this.fail('先に賽を振ってください');
        const move = this.moves().find(m => m.piece === command.piece);
        if (!move) return this.fail('その駒は動かせません');
        const captured = applyMove(s, seat, move.piece, move.to);
        this.commands.push({ playerId: seat, command: { type: 'move', piece: move.piece } });
        this.emit({ type: 'move', seat, piece: move.piece, from: move.from, to: move.to, captured });
        if (hasWon(s, seat)) {
            s.winner = seat;
            s.phase = 'end';
            this.emit({ type: 'end', winner: seat });
            return true;
        }
        if (isRosette(move.to)) {
            s.phase = 'roll';
            this.emit({ type: 'again', seat });
        } else {
            this.pass();
        }
        return true;
    }

    pass() {
        this.state.current = 1 - this.state.current;
        this.state.phase = 'roll';
    }

    // ---- 道具 ----

    emit(event) {
        this.events.push({ seq: ++this.eventSeq, ...event });
        if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS);
    }

    fail(message) {
        this.lastError = message;
        return false;
    }

    persist() {
        return {
            players: this.players.map(p => ({ name: p.name, isCPU: p.isCPU })),
            options: structuredClone(this.options),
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

// 出来事の中で、いちばん後の駒の動き（なければ null）
export const lastMoveOf = (events) => events.findLast(e => e.type === 'move') ?? null;

// 履歴・知らせの文
export function eventText(event, nameOf) {
    switch (event.type) {
        case 'roll': return `${nameOf(event.seat)}　賽の目 ${event.roll}`;
        case 'move': {
            const base = event.from === START ? '駒を出した' : event.to === DONE ? '駒が上がった' : `駒を${event.to - event.from}進めた`;
            return `${nameOf(event.seat)}　${base}${event.captured !== null ? `（${nameOf(1 - event.seat)}の駒を戻した）` : ''}`;
        }
        case 'stuck': return `${nameOf(event.seat)}　${event.roll === 0 ? '0の目で進めない' : '動かせる駒がない'}`;
        case 'again': return `${nameOf(event.seat)}　花のマスなので、もう一度振る`;
        case 'end': return `${nameOf(event.winner)}の勝ち`;
        default: return null;
    }
}
