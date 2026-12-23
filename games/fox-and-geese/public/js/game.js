/**
 * きつねとがちょう（2人）の進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（乱数は使わない）
 *
 * ルールは rules.js の冒頭に書いた。きつねが先手。操作は { type: 'move', path: [点, 点, ...] }（始めの点から、通る点を順に。
 * がちょうは2点、きつねは1歩なら2点、飛び越えの連続なら着地点を順に並べる）の1種類
 */

import { FOX_SIDE, GEESE_SIDE, FOX, GOOSE, MAX_PLY, STALL_LIMIT, MIN_GEESE, sideOfSeat, otherSide, normalizeVariant, normalizeGeese, startBoard, movesOf, foxCanMove, applyMove, countGeese, foxSquare, coordName, samePath, CELLS } from './rules.js';
import { withClock } from './clock-kit.js';

export const PLAYERS = 2;
const MAX_LOGS = 500;
const MAX_EVENTS = 150;
const MAX_PATH = 24;

export const COMMAND_FIELDS = { move: ['path'] };

class Game {
    // players: [{ name, isCPU, cpuLevel }]（きつねが先手。きつねの席は options.firstSeat、既定は席0。options.variant：盤の形、options.geese：がちょうの数）
    constructor(players, options = {}) {
        if (players.length !== PLAYERS) throw new Error('2人で遊びます');
        this.options = { ...options, variant: normalizeVariant(options.variant), geese: normalizeGeese(options.geese) };
        this.variant = this.options.variant;
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, cpuLevel: p.cpuLevel ?? null }));
        this.board = startBoard(this.options.geese);
        this.foxSeat = options.firstSeat === 1 ? 1 : 0;
        this.current = this.foxSeat;
        this.ply = 0;           // 動かした回数
        this.captured = 0;      // 取られたがちょうの数
        this.stall = 0;         // 前へ進まないがちょうの手が続いた回数
        this.phase = 'play';
        this.winner = null;     // 勝った席（引き分けは null）
        this.winReason = null;  // 'trapped'（きつねが動けない）・'thin'（がちょうが足りない）・'blocked'（がちょうが動けない）・'stall'（がちょうが進まない）・'limit'（引き分け）
        this.winSq = null;      // 決め手の点（動けなくなったきつね）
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

    // その席の陣営（きつねの席だけ きつね）
    seatSide(seat) {
        return sideOfSeat(seat, this.foxSeat);
    }

    // 今の手番の、動かせるすべての手 [{ from, to, path, caps }]
    moves() {
        return this.isOver() ? [] : movesOf(this.board, this.variant, this.seatSide(this.current));
    }

    geeseLeft() {
        return countGeese(this.board);
    }

    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.isOver()) return this.fail('ゲームは終わっています');
        if (!this.actors().includes(playerId)) return this.fail('今はあなたの番ではありません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        if (command.type !== 'move') return this.fail('操作が正しくありません');
        const { path } = command;
        if (!Array.isArray(path) || path.length < 2 || path.length > MAX_PATH || !path.every(v => Number.isInteger(v) && v >= 0 && v < CELLS)) return this.fail('点が正しくありません');
        const move = this.moves().find(m => samePath(m.path, path));
        if (!move) return this.fail('そこへは動かせません');
        this.move(playerId, move);
        this.commands.push({ playerId, command: { type: 'move', path: [...path] } });
        return true;
    }

    move(seat, move) {
        const side = this.seatSide(seat);
        const forward = side === GEESE_SIDE && move.fwd === true;
        applyMove(this.board, move);
        this.ply++;
        this.captured += move.caps.length;
        this.lastMove = { seat, side, from: move.from, to: move.to, path: [...move.path], captured: [...move.caps] };
        const verb = side === FOX_SIDE
            ? (move.caps.length ? `${coordName(move.from)}→${coordName(move.to)}（${move.caps.length}羽取る）` : `${coordName(move.from)}→${coordName(move.to)}`)
            : `${coordName(move.from)}→${coordName(move.to)}`;
        this.log(`${this.players[seat].name}：${verb}`);
        this.pushEvent({ type: 'move', seat, side, from: move.from, to: move.to, path: [...move.path], captured: [...move.caps] });
        if (side === GEESE_SIDE) this.stall = forward ? 0 : this.stall + 1;
        if (move.caps.length) this.stall = 0;
        const next = otherSide(side);
        const nextSeat = 1 - seat;
        // がちょうが少なくなりすぎた
        if (this.geeseLeft() < MIN_GEESE) return this.finish(this.foxSeat, 'thin', -1);
        // 前へ進まない手が続いた（がちょうの負け）
        if (side === GEESE_SIDE && this.stall >= STALL_LIMIT) return this.finish(this.foxSeat, 'stall', -1);
        // 次の側が動けない
        if (next === FOX_SIDE) {
            if (!foxCanMove(this.board, this.variant)) return this.finish(seat, 'trapped', foxSquare(this.board));
        } else if (!movesOf(this.board, this.variant, GEESE_SIDE).length) {
            return this.finish(this.foxSeat, 'blocked', -1);
        }
        if (this.ply >= MAX_PLY) return this.finish(null, 'limit', -1);
        this.current = nextSeat;
    }

    finish(winner, reason, sq) {
        this.phase = 'end';
        this.winner = winner;
        this.winReason = reason;
        this.winSq = sq >= 0 ? sq : null;
        const why = { trapped: 'きつねが動けなくなった', thin: `がちょうが${MIN_GEESE}羽より少なくなった`, blocked: 'がちょうが動かせなくなった', stall: `がちょうが前へ進まないまま${STALL_LIMIT}回動いた`, limit: `${MAX_PLY}手に達した` }[reason];
        this.log(winner === null ? `終わり：引き分け（${why}）` : `終わり：${this.players[winner].name}の勝ち（${why}）`);
        this.pushEvent({ type: 'end', winner, reason, sq });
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

export { FOX_SIDE, GEESE_SIDE, FOX, GOOSE, otherSide };

// 持ち時間（options.clock。clock-kit.js）。時間切れは、手番の側の負け
export default withClock(Game);
