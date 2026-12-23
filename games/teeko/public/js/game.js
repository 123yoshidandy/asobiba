/**
 * ティーコ（Teeko。ジョン・スカーン作の2人用ゲーム）の進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（乱数は使わない）
 *
 * ルール
 * - 盤は 5列×5行の25マス。各自4個の駒を持つ。先手は白。盤は最初は空
 * - 置く：手持ちの駒がある間は、交互に空いているマスへ1つずつ置く（先手から。8手）
 * - 動かす：全部置いたら、交互に自分の駒を1つ、隣（ななめを含む8方向）の空いているマスへ1マス動かす
 * - 勝ち：自分の4個が、縦・横・ななめの一直線（4マスが切れ目なく並ぶ）か、2×2の正方形になったら、その場で勝ち。置く段階でも勝てる
 *
 * ルールにない点・画面の都合で決めた点（README にも書く）
 * - 引き分け：動かす段階で同じ局面（手番も同じ）が3回出たとき、または動かす手が MAX_MOVE_TURNS 番続いたときは引き分け（終わらない試合を防ぐ）
 * - 自分の番で動かせる駒が1つもないときは、その人の負け（4個ずつの盤では、全部の局面を調べて起きないことを確かめた。念のための決まり）
 */

import { WHITE, BLACK, PIECES, CELLS, colorOf, COLOR_NAME, ptName, NEIGHBORS, countOn, placeOptions, moveList, winningSet } from './rules.js';
import { withClock } from './clock-kit.js';

export const PLAYERS = 2;
export const MAX_MOVE_TURNS = 120;
const MAX_LOGS = 500;
const MAX_EVENTS = 150;

export const COMMAND_FIELDS = { place: ['pt'], move: ['from', 'to'] };

const isPt = (v) => Number.isInteger(v) && v >= 0 && v < CELLS;

class Game {
    // players: [{ name, isCPU, cpuLevel }]（白が先手。白の席は options.firstSeat、既定は席0）
    constructor(players, options = {}) {
        if (players.length !== PLAYERS) throw new Error('2人で遊びます');
        this.options = { ...options };
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, cpuLevel: p.cpuLevel ?? null }));
        this.board = Array(CELLS).fill(0);
        this.firstSeat = options.firstSeat === 1 ? 1 : 0;
        this.hand = [PIECES, PIECES];   // 席ごとの手持ち
        this.current = this.firstSeat;
        this.ply = 0;                   // 受け付けた操作の数
        this.turns = 0;                 // 終えた番の数
        this.moveTurns = 0;             // 動かす段階で終えた番の数
        this.seen = new Map();          // 動かす段階の局面の出た回数
        this.phase = 'place';           // place（まだ置く駒がある）・move・end
        this.winner = null;             // 勝った席（引き分けは null）
        this.reason = null;             // 終わった理由：line・square・blocked・repeat・limit
        this.winCells = [];             // 勝ちの並びのマス
        this.winKind = null;            // line・square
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

    // その席の駒の数：盤の上・手持ち・合計
    countsOf(seat) {
        const on = countOn(this.board, this.seatColor(seat));
        return { on, hand: this.hand[seat], total: on + this.hand[seat] };
    }

    // 今の手番の、次にできること。step：place・move
    step() {
        if (this.isOver()) return null;
        return this.hand[this.current] > 0 ? 'place' : 'move';
    }

    // 手番の人の合法手。place：[{ pt }]、moves：[{ from, to }]
    legal(seat = this.current) {
        const step = this.step();
        const color = this.seatColor(seat);
        const result = { step, place: [], moves: [] };
        if (this.isOver() || seat !== this.current) return result;
        if (step === 'place') result.place = placeOptions(this.board);
        else result.moves = moveList(this.board, color);
        return result;
    }

    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.isOver()) return this.fail('ゲームは終わっています');
        if (!this.actors().includes(playerId)) return this.fail('今はあなたの番ではありません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        const seat = playerId;
        const color = this.seatColor(seat);
        const step = this.step();
        let record;
        if (command.type === 'place') {
            if (step !== 'place') return this.fail('もう置く駒はありません。駒を動かしてください');
            if (!isPt(command.pt)) return this.fail('マスが正しくありません');
            if (this.board[command.pt]) return this.fail('そこには置けません');
            record = { type: 'place', pt: command.pt };
            this.place(seat, color, command.pt);
        } else if (command.type === 'move') {
            if (step !== 'move') return this.fail('まだ置く駒が残っています。駒を置いてください');
            const { from, to } = command;
            if (!isPt(from) || !isPt(to)) return this.fail('マスが正しくありません');
            if (this.board[from] !== color) return this.fail('動かせるのは自分の駒だけです');
            if (this.board[to]) return this.fail('そこには動かせません');
            if (!NEIGHBORS[from].includes(to)) return this.fail('となりの1マスだけ動かせます（ななめもよい）');
            record = { type: 'move', from, to };
            this.move(seat, color, from, to);
        } else {
            return this.fail('操作が正しくありません');
        }
        this.ply++;
        this.commands.push({ playerId, command: record });
        return true;
    }

    place(seat, color, pt) {
        this.board[pt] = color;
        this.hand[seat]--;
        this.lastMove = { seat, type: 'place', pt };
        this.log(`${this.players[seat].name}：${ptName(pt)}に置く`);
        this.pushEvent({ type: 'place', seat, pt });
        this.endTurn(seat, color);
    }

    move(seat, color, from, to) {
        this.board[from] = 0;
        this.board[to] = color;
        this.lastMove = { seat, type: 'move', from, to };
        this.log(`${this.players[seat].name}：${ptName(from)}→${ptName(to)}`);
        this.pushEvent({ type: 'move', seat, from, to });
        this.endTurn(seat, color);
    }

    // 番を終える：勝ち負け・引き分けを調べて、相手の番にする
    endTurn(seat, color) {
        const foe = 1 - seat;
        this.turns++;
        const set = winningSet(this.board, color);
        if (set) {
            this.winCells = [...set.pts];
            this.winKind = set.kind;
            return this.finish(seat, set.kind);
        }
        this.current = foe;
        if (this.hand[0] === 0 && this.hand[1] === 0) this.phase = 'move';
        if (this.phase === 'move') {
            this.moveTurns++;
            if (!moveList(this.board, this.seatColor(foe)).length) return this.finish(seat, 'blocked');
            const key = `${this.board.join('')}|${foe}`;
            const count = (this.seen.get(key) ?? 0) + 1;
            this.seen.set(key, count);
            if (count >= 3) return this.finish(null, 'repeat');
            if (this.moveTurns >= MAX_MOVE_TURNS) return this.finish(null, 'limit');
        }
        return undefined;
    }

    finish(winner, reason) {
        this.phase = 'end';
        this.winner = winner;
        this.reason = reason;
        const text = {
            line: '4つが一直線に並んだ',
            square: '4つが正方形になった',
            blocked: '動かせる駒がなくなった',
            repeat: '同じ局面が3回出た',
            limit: `動かす手が${MAX_MOVE_TURNS}番続いた`
        }[reason];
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

// 持ち時間（options.clock。clock-kit.js）。時間切れは、手番の側の負け
export default withClock(Game);
