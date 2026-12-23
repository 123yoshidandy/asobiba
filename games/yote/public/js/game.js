/**
 * ヨテ（Yote。西アフリカの古典。2人）の進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（乱数は使わない）
 *
 * ルール（外部の資料との突き合わせはしていない。決まりの細部は資料によって違うので、ここでは次のようにした）
 * - 盤は 6列×5行の30マス。最初は空で、各自12個の駒を手持ちに持つ。先手は白
 * - 手番に、次のどれか1つ
 *   (1) 置く：手持ちの駒を1つ、盤の空きマスに置く
 *   (2) 歩く：自分の駒を、縦か横に隣の空きマスへ1つ動かす
 *   (3) 跳ぶ：縦か横に隣り合う相手の駒を跳び越えて、そのすぐ先の空きマスに着く。跳び越された駒を取り除く（1回だけ。連続して跳ぶことはない）
 *       さらに、相手のもう1つの駒を取り除く（ボーナス）。盤の上に相手の駒がほかにあれば、そのどれかを選んで取る。盤の上になければ、相手の手持ちから1つ取る
 * - 勝ち：相手の駒（盤の上と手持ちの合計）がなくなる。または、相手の番で、置くことも動かすこともできない
 *
 * ルールにない点・画面の都合で決めた点（README にも書く）
 * - 引き分け：同じ局面（盤・手持ち・手番）が3回出たとき、または駒を取らず置かないまま MAX_QUIET 手（両者の合計）続いたとき（終わらない試合を防ぐ）
 * - 跳んだあとの連続した跳び越しは入れていない
 */

import { CELLS, PIECES, colorOf, other, COLOR_NAME, ptName, countOn, moveList, piecesOf, emptyPoints, positionHash } from './rules.js';
import { withClock } from './clock-kit.js';

export const PLAYERS = 2;
export const MAX_QUIET = 200;
const MAX_LOGS = 500;
const MAX_EVENTS = 150;

export const COMMAND_FIELDS = { place: ['pt'], move: ['from', 'to'], remove: ['pt'] };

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
        this.mustRemove = false;        // 跳んだあと、ボーナスで取る駒を選ぶ途中
        this.ply = 0;                   // 受け付けた操作の数
        this.turns = 0;                 // 終えた番の数
        this.quiet = 0;                 // 駒を取らず、置かずに続いた番の数
        this.seen = new Map();          // 局面（positionHash）の出た回数
        this.phase = 'play';            // play・end
        this.winner = null;             // 勝った席（引き分けは null）
        this.reason = null;             // 終わった理由：pieces・blocked・repeat・limit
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

    // 今の手番の、次にできること。act：置く・歩く・跳ぶのどれか／remove：跳んだあとのボーナスで取る駒を選ぶ
    step() {
        if (this.isOver()) return null;
        return this.mustRemove ? 'remove' : 'act';
    }

    // 手番の人の合法手。place：[pt]、moves：[{ from, to, over }]（over が null なら歩く、数なら跳ぶ）、remove：[pt]
    legal(seat = this.current) {
        const step = this.step();
        const color = this.seatColor(seat);
        const result = { step, place: [], moves: [], remove: [] };
        if (this.isOver() || seat !== this.current) return result;
        if (step === 'remove') {
            result.remove = piecesOf(this.board, other(color));
        } else {
            if (this.hand[seat] > 0) result.place = emptyPoints(this.board);
            result.moves = moveList(this.board, color);
        }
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
            if (step !== 'act') return this.fail('先に、取る駒を選んでください');
            if (this.hand[seat] <= 0) return this.fail('もう置く駒はありません。駒を動かしてください');
            if (!isPt(command.pt)) return this.fail('マスが正しくありません');
            if (this.board[command.pt]) return this.fail('そこには置けません');
            record = { type: 'place', pt: command.pt };
            this.place(seat, color, command.pt);
        } else if (command.type === 'move') {
            if (step !== 'act') return this.fail('先に、取る駒を選んでください');
            const { from, to } = command;
            if (!isPt(from) || !isPt(to)) return this.fail('マスが正しくありません');
            if (this.board[from] !== color) return this.fail('動かせるのは自分の駒だけです');
            if (this.board[to]) return this.fail('そこには動かせません');
            const found = moveList(this.board, color).find(m => m.from === from && m.to === to);
            if (!found) return this.fail('縦か横に1マス歩くか、隣の相手の駒を跳び越えてください');
            record = { type: 'move', from, to };
            this.move(seat, color, found);
        } else if (command.type === 'remove') {
            if (step !== 'remove') return this.fail('今は駒を取れません');
            if (!isPt(command.pt) || this.board[command.pt] !== other(color)) return this.fail('相手の駒を選んでください');
            record = { type: 'remove', pt: command.pt };
            this.remove(seat, color, command.pt);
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
        this.endTurn(seat, true);
    }

    move(seat, color, { from, to, over }) {
        this.board[from] = 0;
        this.board[to] = color;
        this.lastMove = { seat, type: 'move', from, to, over };
        if (over === null) {
            this.log(`${this.players[seat].name}：${ptName(from)}→${ptName(to)}`);
            this.pushEvent({ type: 'move', seat, from, to, over: null });
            this.endTurn(seat, false);
            return;
        }
        const foe = other(color);
        const victim = 1 - seat;
        this.pushEvent({ type: 'move', seat, from, to, over, color: foe });
        this.board[over] = 0;
        this.log(`${this.players[seat].name}：${ptName(from)}→${ptName(to)}と跳んで、${ptName(over)}の${COLOR_NAME[foe]}を取る`);
        // ボーナス：盤の上に相手の駒が残っていれば選ばせる。なければ手持ちから1つ取る
        if (piecesOf(this.board, foe).length) {
            this.mustRemove = true;
            return;
        }
        if (this.hand[victim] > 0) {
            this.hand[victim]--;
            this.lastMove = { ...this.lastMove, fromHand: true };
            this.log(`${this.players[seat].name}：${this.players[victim].name}の手持ちから1つ取る`);
            this.pushEvent({ type: 'removeHand', seat, victim });
        }
        this.endTurn(seat, true);
    }

    remove(seat, color, pt) {
        const foe = other(color);
        this.board[pt] = 0;
        this.mustRemove = false;
        this.lastMove = { ...this.lastMove, removed: pt };
        this.log(`${this.players[seat].name}：ボーナスで${ptName(pt)}の${COLOR_NAME[foe]}を取る`);
        this.pushEvent({ type: 'remove', seat, pt, color: foe });
        this.endTurn(seat, true);
    }

    // 番を終える：勝ち負け・引き分けを調べて、相手の番にする。progress：駒を取った・置いた（局面が戻らない）
    endTurn(seat, progress) {
        const foe = 1 - seat;
        this.turns++;
        if (progress) {
            this.quiet = 0;
            this.seen.clear();
        } else {
            this.quiet++;
        }
        if (this.countsOf(foe).total === 0) return this.finish(seat, 'pieces');
        this.current = foe;
        if (this.hand[foe] === 0 && !moveList(this.board, this.seatColor(foe)).length) return this.finish(seat, 'blocked');
        const key = this.positionKey(foe);
        const count = (this.seen.get(key) ?? 0) + 1;
        this.seen.set(key, count);
        if (count >= 3) return this.finish(null, 'repeat');
        if (this.quiet >= MAX_QUIET) return this.finish(null, 'limit');
        return undefined;
    }

    // 手番 seat のときの局面の値（手持ちは白・黒の順）
    positionKey(seat) {
        const white = this.firstSeat;
        return positionHash(this.board, this.hand[white], this.hand[1 - white], this.seatColor(seat));
    }

    finish(winner, reason) {
        this.phase = 'end';
        this.mustRemove = false;
        this.winner = winner;
        this.reason = reason;
        const text = {
            pieces: '駒がなくなった',
            blocked: '置くことも動かすこともできなくなった',
            repeat: '同じ局面が3回出た',
            limit: `駒を取らないまま${MAX_QUIET}手続いた`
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

// 持ち時間（options.clock。clock-kit.js）。時間切れは、手番の側の負け
export default withClock(Game);
