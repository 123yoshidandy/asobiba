/**
 * ルドーの進行（2〜4人）
 * ルールの中身は rules.js。ここでは、席と先手、操作の受け付けと記録、出来事の記録を受け持つ
 * 操作は roll（サイコロを振る）と move（駒を動かす）の2つ。サイコロの目はシードから決まるので、
 * 受け付けた操作を commands に記録すれば、Game.replay で同じゲームを再現できる
 */

import { createSeed, createRandom } from './random.js';
import {
    createState, legalMoves, applyMove, nextTurn, hasWon, onBoardCount, ownerOf, partnerOf, GOAL, YARD, PIECES, COLOR_NAMES
} from './rules.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { roll: [], move: ['piece'] };
const MAX_EVENTS = 80;
const MAX_TRIES = 3; // 盤に駒がないときは、6 が出るまで3回まで振れる

export default class Game {
    // players: [{ name, isCPU }]（2〜4人）、options: { seed, voidSixes, looseGoal, teams（4人の2対2。付けないときは項目なし） }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error('2〜4人で遊びます');
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed, voidSixes: options.voidSixes !== false, looseGoal: options.looseGoal === true };
        if (options.teams === true && players.length === MAX_PLAYERS) this.options.teams = true;
        this.random = createRandom(seed);
        this.first = Math.floor(this.random() * players.length);
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU }));
        this.state = createState({ n: players.length, first: this.first, teams: this.options.teams });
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
        return !!this.state.result;
    }

    get winner() {
        return this.state.result ? this.state.result.winner : null;
    }

    // チーム戦の勝った組の席（それ以外は、勝者1人）
    get winners() {
        if (!this.state.result) return [];
        const { winner } = this.state.result;
        return this.state.teams ? [winner, partnerOf(this.state, winner)].sort((a, b) => a - b) : [winner];
    }

    actors() {
        return this.isOver() ? [] : [this.state.current];
    }

    // 今できる操作（振る、または動かせる駒の一覧）
    legalActions() {
        if (this.isOver()) return [];
        const s = this.state;
        if (s.phase === 'roll') return [{ type: 'roll' }];
        return this.moves().map(m => ({ type: 'move', piece: m.piece }));
    }

    // 駒を選ぶ局面での、動かせる駒（[{ piece, from, to, captures }]）
    moves() {
        const s = this.state;
        if (this.isOver() || s.phase !== 'move') return [];
        return legalMoves(s, s.current, s.dice, this.options);
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false（状態は変えない）
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.isOver()) return this.fail('ゲームは終わっています');
        if (!Number.isInteger(playerId) || playerId < 0 || playerId >= this.players.length) return this.fail('席が正しくありません');
        if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('操作が正しくありません');
        if (playerId !== this.state.current) return this.fail('あなたの番ではありません');
        return command.type === 'roll' ? this.roll(playerId) : this.move(playerId, command);
    }

    roll(seat) {
        const s = this.state;
        if (s.phase !== 'roll') return this.fail('先に駒を動かしてください');
        const dice = 1 + Math.floor(this.random() * 6);
        s.dice = dice;
        this.commands.push({ playerId: seat, command: { type: 'roll' } });
        if (dice === 6) s.sixes++;
        this.emit({ type: 'roll', seat, dice });
        // 6 が3回続いたら、その目は無効で、手番が移る
        if (dice === 6 && this.options.voidSixes && s.sixes >= 3) {
            this.emit({ type: 'void', seat });
            this.pass();
            return true;
        }
        if (legalMoves(s, seat, dice, this.options).length > 0) {
            s.phase = 'move';
            return true;
        }
        // 動かせる駒がない。盤に駒がないあいだは、3回まで振り直せる
        if (onBoardCount(s, ownerOf(s, seat)) === 0 && s.tries + 1 < MAX_TRIES) {
            s.tries++;
            this.emit({ type: 'retry', seat, tries: s.tries });
            return true;
        }
        this.emit({ type: 'stuck', seat });
        this.pass();
        return true;
    }

    move(seat, command) {
        const s = this.state;
        if (s.phase !== 'move') return this.fail('先にサイコロを振ってください');
        const move = this.moves().find(m => m.piece === command.piece);
        if (!move) return this.fail('その駒は動かせません');
        const owner = move.owner ?? seat;
        const captures = applyMove(s, owner, move.piece, move.to);
        this.commands.push({ playerId: seat, command: { type: 'move', piece: move.piece } });
        this.emit({ type: 'move', seat, piece: move.piece, from: move.from, to: move.to, dice: s.dice, captures, ...(owner !== seat ? { owner } : {}) });
        if (hasWon(s, owner)) {
            s.result = { winner: seat };
            this.emit({ type: 'end', winner: seat, ...(s.teams ? { partner: partnerOf(s, seat) } : {}) });
            return true;
        }
        if (s.dice === 6) {
            // 6 なら、もう一度振る
            s.phase = 'roll';
            s.tries = 0;
            this.emit({ type: 'again', seat });
        } else {
            this.pass();
        }
        return true;
    }

    pass() {
        nextTurn(this.state);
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

// 出来事の中で、動かせる駒がなく番が移ったもの { seat, dice }（なければ null）
export function stuckOf(events) {
    const stuck = events.findLast(e => e.type === 'stuck');
    if (!stuck) return null;
    const roll = events.findLast(e => e.type === 'roll' && e.seat === stuck.seat && e.seq < stuck.seq);
    return roll ? { seat: stuck.seat, dice: roll.dice } : null;
}

// 履歴・知らせの文
export function eventText(event, nameOf) {
    switch (event.type) {
        case 'roll': return `${nameOf(event.seat)}　サイコロ ${event.dice}`;
        case 'move': {
            const piece = event.owner === undefined ? '駒' : '味方の駒';
            const base = event.from === YARD ? `${piece}を出した` : event.to === GOAL ? `${piece}がゴールした` : `${piece}を${event.to - event.from}進めた`;
            const names = event.captures.map(c => nameOf(c.seat));
            return `${nameOf(event.seat)}　${base}${names.length ? `（${[...new Set(names)].join('・')}の駒を陣地へ戻した）` : ''}`;
        }
        case 'void': return `${nameOf(event.seat)}　6が3回続いたので無効`;
        case 'stuck': return `${nameOf(event.seat)}　動かせる駒がない`;
        case 'retry': return `${nameOf(event.seat)}　駒が盤にないので、もう一度振る`;
        case 'again': return `${nameOf(event.seat)}　6なので、もう一度振る`;
        case 'end': return event.partner === undefined ? `${nameOf(event.winner)}の勝ち` : `${nameOf(event.winner)}と${nameOf(event.partner)}の組の勝ち`;
        default: return null;
    }
}

export { PIECES, COLOR_NAMES };
