/**
 * バグ・チャル（2人）の進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（乱数は使わない）
 *
 * ルールは rules.js の冒頭に書いた。ヤギが先手。操作は2種類：
 *   { type: 'place', to }（ヤギを手元から盤に置く）／{ type: 'move', from, to }（駒を動かす。トラの飛び越えも、着く点を指す）
 */

import { GOAT_SIDE, TIGER_SIDE, GOAT, TIGER, GOATS_TOTAL, CAPTURE_WIN, MAX_PLY, REPEAT_LIMIT, CELLS, sideOfSeat, otherSide, startBoard, movesOf, tigerCanMove, applyMove, countOf, coordName, positionKey, hashKey } from './rules.js';
import { withClock } from './clock-kit.js';

export const PLAYERS = 2;
const MAX_LOGS = 500;
const MAX_EVENTS = 150;

export const COMMAND_FIELDS = { place: ['to'], move: ['from', 'to'] };

const isPointNumber = (v) => Number.isInteger(v) && v >= 0 && v < CELLS;

class Game {
    // players: [{ name, isCPU, cpuLevel }]（ヤギが先手。ヤギの席は options.firstSeat、既定は席0）
    constructor(players, options = {}) {
        if (players.length !== PLAYERS) throw new Error('2人で遊びます');
        this.options = { ...options };
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, cpuLevel: p.cpuLevel ?? null }));
        this.board = startBoard();
        this.goatSeat = options.firstSeat === 1 ? 1 : 0;
        this.current = this.goatSeat;
        this.ply = 0;               // 動かした回数
        this.inHand = GOATS_TOTAL;  // 手元のヤギの数
        this.captured = 0;          // 取られたヤギの数
        this.phase = 'play';
        this.winner = null;         // 勝った席（引き分けは null）
        this.winReason = null;      // 'captured'（5頭取った）・'trapped'（トラが動けない）・'stuck'（ヤギが動かせない）・'repeat'（同じ局面3回）・'limit'（引き分け）
        this.winSq = null;          // 決め手の点（動けなくなったトラ。5頭目を取った点）
        this.lastMove = null;
        this.positions = new Map(); // 局面の鍵 → 出た回数（引き分けの判定用）
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;     // 上限で前から捨てた行の数
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
        this.countPosition();
    }

    isOver() {
        return this.phase === 'end';
    }

    actors() {
        return this.isOver() ? [] : [this.current];
    }

    // その席の陣営（ヤギの席だけ ヤギ）
    seatSide(seat) {
        return sideOfSeat(seat, this.goatSeat);
    }

    // 今の手番の、動かせるすべての手
    moves() {
        return this.isOver() ? [] : movesOf(this.board, this.seatSide(this.current), this.inHand);
    }

    // 盤の上にいるヤギの数
    goatsOnBoard() {
        return countOf(this.board, GOAT);
    }

    // 局面を数える。戻り値は、その局面が出た回数
    countPosition() {
        const key = positionKey(this.board, this.seatSide(this.current), this.inHand);
        const n = (this.positions.get(key) ?? 0) + 1;
        this.positions.set(key, n);
        return n;
    }

    // CPU が繰り返しを避けるための、これまでに出た局面の数（鍵の要約 → 回数）
    repeatCounts() {
        const out = {};
        for (const [key, n] of this.positions) out[hashKey(key)] = n;
        return out;
    }

    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.isOver()) return this.fail('ゲームは終わっています');
        if (!this.actors().includes(playerId)) return this.fail('今はあなたの番ではありません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        let move;
        if (command.type === 'place') {
            if (!isPointNumber(command.to)) return this.fail('点が正しくありません');
            move = this.moves().find(m => m.kind === 'place' && m.to === command.to);
            if (!move) return this.fail(this.inHand > 0 && this.seatSide(playerId) === GOAT_SIDE ? 'そこには置けません' : '今は置けません');
        } else if (command.type === 'move') {
            if (!isPointNumber(command.from) || !isPointNumber(command.to)) return this.fail('点が正しくありません');
            move = this.moves().find(m => m.kind === 'move' && m.from === command.from && m.to === command.to);
            if (!move) return this.fail('そこへは動かせません');
        } else {
            return this.fail('操作が正しくありません');
        }
        this.move(playerId, move);
        this.commands.push({ playerId, command: command.type === 'place' ? { type: 'place', to: command.to } : { type: 'move', from: command.from, to: command.to } });
        return true;
    }

    move(seat, move) {
        const side = this.seatSide(seat);
        applyMove(this.board, move, side);
        this.ply++;
        if (move.kind === 'place') this.inHand--;
        if (move.over >= 0) this.captured++;
        this.lastMove = { seat, side, kind: move.kind, from: move.from, to: move.to, captured: move.over >= 0 ? [move.over] : [] };
        const text = move.kind === 'place'
            ? `${coordName(move.to)}にヤギを置く`
            : `${coordName(move.from)}→${coordName(move.to)}${move.over >= 0 ? '（ヤギを取る）' : ''}`;
        this.log(`${this.players[seat].name}：${text}`);
        this.pushEvent({ type: 'move', seat, side, kind: move.kind, from: move.from, to: move.to, captured: move.over >= 0 ? [move.over] : [] });
        // トラが5頭取った
        if (this.captured >= CAPTURE_WIN) return this.finish(seat, 'captured', move.over);
        const nextSeat = 1 - seat;
        const next = otherSide(side);
        // 次の側が動けない
        if (next === TIGER_SIDE) {
            if (!tigerCanMove(this.board)) return this.finish(seat, 'trapped', -1);
        } else if (!movesOf(this.board, GOAT_SIDE, this.inHand).length) {
            return this.finish(seat, 'stuck', -1);
        }
        this.current = nextSeat;
        // 同じ局面が3回になった／手数の上限
        if (this.countPosition() >= REPEAT_LIMIT) return this.finish(null, 'repeat', -1);
        if (this.ply >= MAX_PLY) return this.finish(null, 'limit', -1);
    }

    finish(winner, reason, sq) {
        this.phase = 'end';
        this.winner = winner;
        this.winReason = reason;
        this.winSq = sq >= 0 ? sq : null;
        const why = { captured: `ヤギを${CAPTURE_WIN}頭取った`, trapped: 'トラがすべて動けなくなった', stuck: 'ヤギが動かせなくなった', repeat: `同じ局面が${REPEAT_LIMIT}回になった`, limit: `${MAX_PLY}手に達した` }[reason];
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

export { GOAT_SIDE, TIGER_SIDE, GOAT, TIGER, otherSide };

// 持ち時間（options.clock。clock-kit.js）。時間切れは、手番の側の負け
export default withClock(Game);
