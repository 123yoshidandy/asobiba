/**
 * ブレイクスルー（2人）の進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（乱数は使わない）
 *
 * ルール
 * - n×n の盤（options.size：6 か 8。既定 8）。手前の2列に、橙と紫が n 個ずつ並んで始まる。橙が先手
 * - 駒は、前か斜め前に1マス動ける。前は空いているときだけ。斜め前は、空きなら動くだけ、相手の駒があれば取れる
 * - 桂馬跳び（options.knight。ナイトスルー）：駒は前向きの桂馬跳び（前2横1・前1横2）で動き、行き先の相手の駒を取る
 * - 先後の入れ替え（options.swap。パイの決まり。既定はなし）：先手の1手目のあと、後手は打つかわりに色の入れ替えを選べる。
 *   入れ替えると、選んだ人が橙（1手目の駒はそのまま）になり、次は元の先手（紫になる）が打つ
 * - 相手の最奥の列に、最初に駒を届けた方の勝ち。相手の駒を全部取っても勝ち。引き分けはない
 */

import { ORANGE, VIOLET, colorOf, normalizeSize, startBoard, legalMoves, movesFrom, winnerOf, countPieces, coordName, other, goalRow, rowOf } from './rules.js';
import { withClock } from './clock-kit.js';

export const PLAYERS = 2;
const MAX_LOGS = 500;
const MAX_EVENTS = 150;

export const COMMAND_FIELDS = { move: ['from', 'to'], swap: [] };

class Game {
    // players: [{ name, isCPU, cpuLevel }]（橙が先手。橙の席は options.firstSeat、既定は席0。options.size：盤の大きさ）
    constructor(players, options = {}) {
        if (players.length !== PLAYERS) throw new Error('2人で遊びます');
        this.options = { ...options, size: normalizeSize(options.size) };
        this.size = this.options.size;
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, cpuLevel: p.cpuLevel ?? null }));
        this.board = startBoard(this.size);
        this.knight = options.knight === true;   // 桂馬跳び（設定のない対局は、ふつうの動き）
        this.orangeSeat = options.firstSeat === 1 ? 1 : 0;
        this.current = this.orangeSeat;
        this.ply = 0;           // 動かした回数（入れ替えは数えない）
        this.swapped = false;   // 先後を入れ替えたか
        this.phase = 'play';
        this.winner = null;     // 勝った席
        this.winReason = null;  // 'goal'（最奥に届いた）・'wiped'（相手の駒がなくなった）
        this.winSq = null;      // 最奥に届いた駒のマス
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

    // その席の駒の色（橙の席だけ橙）
    seatColor(seat) {
        return colorOf(seat, this.orangeSeat);
    }

    // 今の手番の、動けるすべての手 [{ from, to, capture }]
    moves() {
        return this.isOver() ? [] : legalMoves(this.board, this.size, this.seatColor(this.current), this.knight);
    }

    counts() {
        return countPieces(this.board);
    }

    get swapEnabled() {
        return this.options.swap === true;
    }

    canSwap(seat = this.current) {
        return this.swapEnabled && !this.swapped && !this.isOver() && this.ply === 1 && seat === this.current;
    }

    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.isOver()) return this.fail('ゲームは終わっています');
        if (!this.actors().includes(playerId)) return this.fail('今はあなたの番ではありません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        if (command.type === 'swap') {
            if (!this.swapEnabled) return this.fail('この対局は入れ替えなしです');
            if (!this.canSwap(playerId)) return this.fail('入れ替えできるのは、先手の1手目のあとだけです');
            this.swap(playerId);
            this.commands.push({ playerId, command: { type: 'swap' } });
            return true;
        }
        if (command.type !== 'move') return this.fail('操作が正しくありません');
        const { from, to } = command;
        const cells = this.size * this.size;
        if (![from, to].every(v => Number.isInteger(v) && v >= 0 && v < cells)) return this.fail('マスが正しくありません');
        const color = this.seatColor(playerId);
        if (this.board[from] !== color) return this.fail('そこにあなたの駒はありません');
        const move = movesFrom(this.board, this.size, color, from, this.knight).find(m => m.to === to);
        if (!move) return this.fail('そこへは動かせません');
        this.move(playerId, move);
        this.commands.push({ playerId, command: { type: 'move', from, to } });
        return true;
    }

    // 色が入れ替わる。盤はそのままで、選んだ人が橙になる。次は元の先手（紫）が打つ
    swap(seat) {
        this.swapped = true;
        this.orangeSeat = seat;
        this.current = 1 - seat;
        this.log(`${this.players[seat].name}：先後を入れ替える（2人の色が入れ替わる）`);
        this.pushEvent({ type: 'swap', seat });
    }

    move(seat, { from, to, capture }) {
        const color = this.seatColor(seat);
        this.board[to] = color;
        this.board[from] = 0;
        this.ply++;
        this.lastMove = { seat, from, to, capture, color };
        this.log(`${this.players[seat].name}：${coordName(from, this.size)}→${coordName(to, this.size)}${capture ? '（取る）' : ''}`);
        this.pushEvent({ type: 'move', seat, from, to, capture, color });
        const result = winnerOf(this.board, this.size);
        if (result) return this.finish(seat, result.reason, result.sq);
        // 一番進んだ駒の行き先には味方がいないので、必ず動かせる（桂馬跳びでも、横に2マスの先はどちらかが盤の中）。動けなくて止まることはない
        this.current = 1 - seat;
    }

    finish(winner, reason, sq) {
        this.phase = 'end';
        this.winner = winner;
        this.winReason = reason;
        this.winSq = sq >= 0 ? sq : null;
        const why = reason === 'goal' ? '相手の最奥の列に駒を届けた' : '相手の駒を全部取った';
        this.log(`終わり：${this.players[winner].name}の勝ち（${why}）`);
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

export { ORANGE, VIOLET, other, goalRow, rowOf };

// 持ち時間（options.clock。clock-kit.js）。時間切れは、手番の側の負け
export default withClock(Game);
