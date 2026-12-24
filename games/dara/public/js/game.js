/**
 * ダラ（Dara。北アフリカの古典。2人）の進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（乱数は使わない）
 *
 * ルール（外部の資料との突き合わせはしていない。決まりの細部は資料によって違うので、ここでは次のようにした）
 * - 盤は 6列×5行の30マス。各自12個の駒を持つ。先手は白
 * - 置く：手持ちの駒がある間は、交互に空いているマスへ1つずつ置く。置く段階では、縦か横に4つ以上の並びができるマスには置けない
 *   （どこに置いても4つ以上になるときだけは、空きのどこへでも置ける）。置く段階では、3つ並んでも駒は取れない
 * - 動かす：全部置いたら、交互に自分の駒を1つ、縦か横に1マス、空いているマスへ動かす（先手から）
 * - 取る：動かした先で、縦か横に「ちょうど3つ」の並びができたら、相手の駒を1つ取る（どの駒でも取れる）。4つ以上の並びは数えない
 *   並びを崩して作り直せば、何度でも取れる
 * - 負け：駒が2つ以下になる、または自分の番で動かせる駒がなくなる
 *
 * ルールにない点・画面の都合で決めた点（README にも書く）
 * - 引き分け：同じ局面が3回出たとき、または駒を取らないまま MAX_QUIET 手（両者の合計）続いたときは引き分け（終わらない試合を防ぐ）
 * - 動かす段階で、4つ以上の並びができる手は指せる（置く段階と違い、禁じない）。ただし、その並びでは取れない
 */

import { WHITE, BLACK, PIECES, CELLS, colorOf, other, COLOR_NAME, ptName, NEIGHBORS, countOn, placeOptions, makesThree, moveList, removableFor, formedLines } from './rules.js';
import { withClock } from './clock-kit.js';

export const PLAYERS = 2;
export const MAX_QUIET = 80;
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
        this.mustRemove = false;        // 3つの並びができて、相手の駒を取る途中
        this.ply = 0;                   // 受け付けた操作の数
        this.turns = 0;                 // 終えた番の数
        this.quiet = 0;                 // 動かす段階で、駒を取らずに続いた番の数
        this.seen = new Map();          // 動かす段階の局面の出た回数
        this.phase = 'place';           // place（まだ置く駒がある）・move・end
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

    // 今の手番の、次にできること。step：place・move・remove
    step() {
        if (this.isOver()) return null;
        if (this.mustRemove) return 'remove';
        return this.hand[this.current] > 0 ? 'place' : 'move';
    }

    // 手番の人の合法手。place：[{ pt, three }]、moves：[{ from, to, capture }]、remove：[pt]
    legal(seat = this.current) {
        const step = this.step();
        const color = this.seatColor(seat);
        const result = { step, place: [], moves: [], remove: [] };
        if (this.isOver() || seat !== this.current) return result;
        if (step === 'remove') {
            result.remove = removableFor(this.board, other(color));
        } else if (step === 'place') {
            result.place = placeOptions(this.board, color);
        } else {
            result.moves = moveList(this.board, color).map(m => ({ ...m, capture: makesThree(this.board, m.to, color, m.from) }));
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
            if (step !== 'place') return this.fail(step === 'remove' ? '先に、取る駒を選んでください' : 'もう置く駒はありません。駒を動かしてください');
            if (!isPt(command.pt)) return this.fail('マスが正しくありません');
            if (this.board[command.pt]) return this.fail('そこには置けません');
            if (!placeOptions(this.board, color).some(m => m.pt === command.pt)) return this.fail('縦か横に4つ以上並ぶので、置けません');
            record = { type: 'place', pt: command.pt };
            this.place(seat, color, command.pt);
        } else if (command.type === 'move') {
            if (step !== 'move') return this.fail(step === 'remove' ? '先に、取る駒を選んでください' : 'まだ置く駒が残っています。駒を置いてください');
            const { from, to } = command;
            if (!isPt(from) || !isPt(to)) return this.fail('マスが正しくありません');
            if (this.board[from] !== color) return this.fail('動かせるのは自分の駒だけです');
            if (this.board[to]) return this.fail('そこには動かせません');
            if (!NEIGHBORS[from].includes(to)) return this.fail('縦か横に1マスだけ動かせます');
            record = { type: 'move', from, to };
            this.move(seat, color, from, to);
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
        const three = makesThree(this.board, pt, color);
        this.lastMove = { seat, type: 'place', pt };
        this.log(`${this.players[seat].name}：${ptName(pt)}に置く${three ? '（3つ並び。置く間は取れない）' : ''}`);
        this.pushEvent({ type: 'place', seat, pt, three });
        this.afterAction(seat, color, false);
    }

    move(seat, color, from, to) {
        const capture = makesThree(this.board, to, color, from);
        this.board[from] = 0;
        this.board[to] = color;
        this.lastMove = { seat, type: 'move', from, to };
        this.log(`${this.players[seat].name}：${ptName(from)}→${ptName(to)}${capture ? '（3つ並び）' : ''}`);
        this.pushEvent({ type: 'move', seat, from, to, capture });
        this.afterAction(seat, color, capture);
    }

    // 動かしたあと：3つの並びができて取れる駒があれば、取る段階へ。なければ番を終える
    afterAction(seat, color, capture) {
        if (capture && removableFor(this.board, other(color)).length) {
            this.mustRemove = true;
            return;
        }
        this.endTurn(seat, false);
    }

    remove(seat, color, pt) {
        this.board[pt] = 0;
        this.mustRemove = false;
        this.lastMove = { ...this.lastMove, removed: pt };
        this.log(`${this.players[seat].name}：${ptName(pt)}の${COLOR_NAME[other(color)]}を取る`);
        this.pushEvent({ type: 'remove', seat, pt });
        this.endTurn(seat, true);
    }

    // 同じ局面を数えるときの値（盤と手番の席）
    positionKey(seat = this.current) {
        return `${this.board.join('')}|${seat}`;
    }

    // 番を終える：勝ち負け・引き分けを調べて、相手の番にする
    endTurn(seat, captured) {
        const foe = 1 - seat;
        this.turns++;
        if (captured) {
            this.quiet = 0;
            this.seen.clear();
        }
        if (this.countsOf(foe).total <= 2) return this.finish(seat, 'pieces');
        this.current = foe;
        if (this.hand[0] === 0 && this.hand[1] === 0) this.phase = 'move';
        if (this.phase === 'move') {
            if (!captured) this.quiet++;
            const moves = moveList(this.board, this.seatColor(foe));
            if (!moves.length) return this.finish(seat, 'blocked');
            const key = this.positionKey(foe);
            const count = (this.seen.get(key) ?? 0) + 1;
            this.seen.set(key, count);
            if (count >= 3) return this.finish(null, 'repeat');
            if (this.quiet >= MAX_QUIET) return this.finish(null, 'limit');
        } else {
            this.quiet = 0;
        }
    }

    finish(winner, reason) {
        this.phase = 'end';
        this.mustRemove = false;
        this.winner = winner;
        this.reason = reason;
        const text = {
            pieces: '駒が2つになった',
            blocked: '動かせる駒がなくなった',
            repeat: '同じ局面が3回出た',
            limit: `駒を取らないまま${MAX_QUIET}手続いた`
        }[reason];
        this.log(winner === null ? `引き分け（${text}）` : `終わり：${this.players[winner].name}の勝ち（${text}）`);
        this.pushEvent({ type: 'end', winner, reason });
    }

    // そろっている3つの並び（画面で線を出す）
    lines() {
        return formedLines(this.board);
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
