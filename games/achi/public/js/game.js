/**
 * アチ（Achi。西アフリカ・ガーナの古典）の進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（乱数は使わない）
 *
 * ルール
 * - 盤は 3×3 の交点（9点）。各自4個の駒を持つ。先手は白
 * - 置く段階：空の盤から、交互に1つずつ、空き点へ駒を置く（8個置く）
 * - 動かす段階：置き終えたら、交互に、自分の駒を線に沿って隣の空き点へ1つ動かす（跳び越えない）。
 *   線は、縦・横の隣と、四隅と中央の間の斜め4本。置き終えたあとは盤に空き点が1つだけなので、動かせる駒は少ない
 * - 自分の駒を3つ一直線（縦・横・斜め）に並べたら勝ち。置く段階でも、動かす段階でも、並べた瞬間に勝つ
 * - 自分の番で動かせなければ負け
 *
 * 駒3個の遊び方（options.three。タパタン）：各自3個。先手の最初の1手は中央に置けない。設定のない対局は4個
 *
 * ルールにない点・画面の都合で決めた点（README にも書く）
 * - 引き分け：同じ局面（手番も同じ）が3回出たときは引き分け（終わらない試合を防ぐ）
 */

import { WHITE, BLACK, piecesOf, CENTER, CELLS, colorOf, ptName, initialBoard, countOn, moveList, placeList, phaseOf, lineOf, isLegalMove } from './rules.js';

export const PLAYERS = 2;
const MAX_LOGS = 500;
const MAX_EVENTS = 150;

export const COMMAND_FIELDS = { place: ['to'], move: ['from', 'to'] };

const isPt = (v) => Number.isInteger(v) && v >= 0 && v < CELLS;

export default class Game {
    // players: [{ name, isCPU, cpuLevel }]（白が先手。白の席は options.firstSeat、既定は席0）
    constructor(players, options = {}) {
        if (players.length !== PLAYERS) throw new Error('2人で遊びます');
        this.options = { ...options };
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, cpuLevel: p.cpuLevel ?? null }));
        this.board = initialBoard();
        this.three = options.three === true;   // 駒3個の遊び方
        this.pieces = piecesOf(this.three);
        this.firstSeat = options.firstSeat === 1 ? 1 : 0;
        this.current = this.firstSeat;
        this.ply = 0;                   // 受け付けた操作の数
        this.phase = 'place';           // place・move・end
        this.seen = new Map([[`${this.board.join('')}|${this.current}`, 1]]); // 局面（手番つき）の出た回数
        this.winner = null;             // 勝った席（引き分けは null）
        this.reason = null;             // 終わった理由：line・blocked・repeat
        this.winLine = null;            // 並んだ3つの点（line のとき）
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

    // その席の駒の数：盤の上の数と、まだ置いていない手持ち（駒は取られないので、置いた数が盤の上の数）
    countsOf(seat) {
        const on = countOn(this.board, this.seatColor(seat));
        return { on, hand: this.pieces - on, total: this.pieces };
    }

    // 今の手番の、次にできること。place（置く）・move（動かす）・終わったら null
    step() {
        return this.isOver() ? null : this.phase;
    }

    // 手番の人の合法手：{ step, places: [点], moves: [{ from, to }] }
    legal(seat = this.current) {
        const result = { step: this.step(), places: [], moves: [] };
        if (this.isOver() || seat !== this.current) return result;
        if (this.phase === 'place') result.places = placeList(this.board, this.three);
        else result.moves = moveList(this.board, this.seatColor(seat));
        return result;
    }

    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.isOver()) return this.fail('ゲームは終わっています');
        if (!this.actors().includes(playerId)) return this.fail('今はあなたの番ではありません');
        if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('操作が正しくありません');
        if (command.type !== this.phase) return this.fail(this.phase === 'place' ? '今は駒を置く番です' : '駒がそろいました。今は駒を動かす番です');
        const seat = playerId;
        const color = this.seatColor(seat);
        if (command.type === 'place') {
            const { to } = command;
            if (!isPt(to)) return this.fail('点が正しくありません');
            if (this.board[to]) return this.fail('そこには置けません');
            if (this.three && to === CENTER && this.ply === 0) return this.fail('最初の1手は、中央に置けません');
            this.place(seat, color, to);
            this.ply++;
            this.commands.push({ playerId, command: { type: 'place', to } });
            return true;
        }
        const { from, to } = command;
        if (!isPt(from) || !isPt(to)) return this.fail('点が正しくありません');
        if (this.board[from] !== color) return this.fail('動かせるのは自分の駒だけです');
        if (this.board[to]) return this.fail('そこには動かせません');
        if (!isLegalMove(this.board, color, from, to, this.three)) return this.fail('線でつながった隣の空いている点へだけ動かせます');
        this.move(seat, color, from, to);
        this.ply++;
        this.commands.push({ playerId, command: { type: 'move', from, to } });
        return true;
    }

    place(seat, color, to) {
        this.board[to] = color;
        this.lastMove = { seat, type: 'place', from: null, to };
        this.log(`${this.players[seat].name}：${ptName(to)}に置く`);
        this.pushEvent({ type: 'place', seat, to });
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

    // 同じ局面を数えるときの値（盤と手番の席）
    positionKey(seat = this.current) {
        return `${this.board.join('')}|${seat}`;
    }

    // 番を終える：3つ並んだか・相手が動かせないか・同じ局面が3回目かを調べて、相手の番にする
    endTurn(seat, color) {
        const foe = 1 - seat;
        const line = lineOf(this.board, color);
        if (line) {
            this.winLine = line;
            this.current = foe;
            return this.finish(seat, 'line');
        }
        this.phase = phaseOf(this.board, this.three);
        this.current = foe;
        if (this.phase === 'move' && !moveList(this.board, this.seatColor(foe)).length) return this.finish(seat, 'blocked');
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
        const text = { line: '3つ並んだ', blocked: '相手が動かせなくなった', repeat: '同じ局面が3回出た' }[reason];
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
