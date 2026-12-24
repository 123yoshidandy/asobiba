/**
 * 超三目並べ（2人）の進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（乱数は使わない）
 *
 * ルール
 * - 3×3 の小盤が3×3で並んだ大盤。2人が交互に、小盤のマスに自分の印（朱＝×、藍＝○）を1つ置く。朱が先手。最初の手は、どの小盤のどのマスでもよい
 * - 打ったマスの、小盤の中の位置が、次の人が打つ小盤の大盤の中の位置になる（例：小盤の右上に打ったら、次の人は大盤の右上の小盤に打つ）
 * - 小盤の中で、同じ印を縦・横・斜めに3つ並べると、その小盤を取る（取った小盤には、もう打てない）
 * - 小盤が三目なしで埋まったら引き分けの小盤（どちらの取り分でもない。もう打てない）
 * - 送り先の小盤が、取られているか埋まっているときは、決まっていない小盤のどこにでも打てる
 * - 取った小盤を、大盤で縦・横・斜めに3つ並べたら勝ち。決まっていない小盤がなくなっても三目が出なければ引き分け
 *
 * 決まり（options.rule：'open'・'heavy'。ないときは、ふつう。rules.js）
 *
 * 画面の都合で決めた点（README にも書く）
 * - 引き分けは、取った小盤の数が多い方の勝ち、にはしない（数えずに引き分け）
 */

import { X, O, CELLS, markOf, emptyCells, emptyOwners, ownerOfBoard, bigWinner, hasOpenBoard, forcedBoard, legalMoves, countMarks, countBoards, boardOf, posOf, coordName, boardName, DRAW_BOARD, normalizeRule, weightedBoards, X as MARK_X } from './rules.js';
import { withClock } from './clock-kit.js';

export const PLAYERS = 2;
const MAX_LOGS = 500;
const MAX_EVENTS = 150;

export const COMMAND_FIELDS = { place: ['sq'] };

class Game {
    // players: [{ name, isCPU, cpuLevel }]（朱が先手。朱の席は options.firstSeat、既定は席0）
    constructor(players, options = {}) {
        if (players.length !== PLAYERS) throw new Error('2人で遊びます');
        this.options = { ...options };
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, cpuLevel: p.cpuLevel ?? null }));
        this.rule = normalizeRule(options.rule);
        this.cells = emptyCells();
        this.owners = emptyOwners();
        this.xSeat = options.firstSeat === 1 ? 1 : 0;
        this.current = this.xSeat;
        this.ply = 0;           // 打った数
        this.forced = -1;       // 次に打つ小盤（-1：どこでもよい）
        this.phase = 'play';
        this.winner = null;     // 勝った席（引き分けは null）
        this.draw = false;
        this.winLine = null;    // 3つ並べた小盤の番号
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

    // その席の印（朱の席だけ朱）
    seatMark(seat) {
        return markOf(seat, this.xSeat);
    }

    // 打てるマス（どの席から見ても同じ）
    moves() {
        return this.isOver() ? [] : legalMoves(this.cells, this.owners, this.forced, this.rule);
    }

    counts() {
        return { ...countMarks(this.cells), boards: countBoards(this.owners) };
    }

    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.isOver()) return this.fail('ゲームは終わっています');
        if (!this.actors().includes(playerId)) return this.fail('今はあなたの番ではありません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        if (command.type === 'place') {
            const { sq } = command;
            if (!Number.isInteger(sq) || sq < 0 || sq >= CELLS) return this.fail('マスが正しくありません');
            if (this.cells[sq] !== 0) return this.fail('そのマスには印があります');
            const b = boardOf(sq);
            if (this.owners[b] !== 0 && this.rule !== 'open') return this.fail('その小盤はもう決まっています');
            if (this.forced >= 0 && b !== this.forced) return this.fail('その小盤には打てません。送り先の小盤に打ちます');
            this.place(playerId, sq);
            this.commands.push({ playerId, command: { type: 'place', sq } });
            return true;
        }
        return this.fail('操作が正しくありません');
    }

    place(seat, sq) {
        const mark = this.seatMark(seat);
        const b = boardOf(sq);
        this.cells[sq] = mark;
        this.ply++;
        this.lastMove = { seat, sq, mark };
        // 取った小盤に置き足しても（'open'）、持ち主は変わらない
        const undecided = this.owners[b] === 0;
        const owner = undecided ? ownerOfBoard(this.cells, b) : this.owners[b];
        this.owners[b] = owner;
        const event = { type: 'place', seat, sq, mark };
        let text = `${this.players[seat].name}：${coordName(sq)}`;
        if (undecided && owner === mark) {
            event.taken = b;
            text += `（${boardName(b)}を取った）`;
        } else if (undecided && owner === DRAW_BOARD) {
            event.full = b;
            text += `（${boardName(b)}は引き分け）`;
        }
        this.log(text);
        this.pushEvent(event);
        const win = bigWinner(this.owners);
        if (win) return this.finish(seat, win.line);
        if (!hasOpenBoard(this.owners)) return this.finish(this.countWinner(), null);
        this.forced = forcedBoard(this.owners, sq);
        this.current = 1 - seat;
    }

    // 三目が出ないまま終わったときの勝った席（'heavy' だけ。ほかは引き分けで null）
    countWinner() {
        if (this.rule !== 'heavy') return null;
        const { 1: x, 2: o } = weightedBoards(this.owners);
        if (x === o) return null;
        return (x > o) === (this.seatMark(0) === MARK_X) ? 0 : 1;
    }

    finish(winner, line) {
        this.phase = 'end';
        this.winner = winner;
        this.draw = winner === null;
        this.winLine = line;
        this.forced = -1;
        if (winner === null) this.log('終わり：引き分け（決まっていない小盤がなくなりました）');
        else this.log(`終わり：${this.players[winner].name}の勝ち（${line ? '小盤を3つ並べた' : '取った小盤の数。真ん中は2枚分'}）`);
        this.pushEvent({ type: 'end', winner, line });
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

export { X, O, CELLS, posOf };

// 持ち時間（options.clock。clock-kit.js）。時間切れは、手番の側の負け
export default withClock(Game);
