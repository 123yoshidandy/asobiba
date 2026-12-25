/**
 * ヘックス（2人）の進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（乱数は使わない）
 *
 * 盤の大きさと形（options.size・options.shape。rules.js。ないときは 11 のひし形）：三角の盤は、3つの辺すべてをつないだ色の勝ち
 *
 * ルール
 * - 11×11 の菱形の盤（六角形のマス）。2人が交互に、空いているマスに自分の石を1つ置く。赤が先手
 * - 赤は上の辺と下の辺を、青は左の辺と右の辺を、自分の石の連なりでつなげたら勝ち。引き分けはない
 * - スワップ（パイ）ルール（options.swap。既定はなし）：先手の1手目のあと、後手は、普通に打つかわりに「スワップ」ができる。
 *   スワップすると、2人の色が入れ替わる（1手目の石は盤に残り、それを打った人の色を後手が引き継ぐ）。次は、元の先手（青になる）が打つ
 *   先手は、後手がスワップしたくなるほど強くも、しなくてよいほど弱くもない1手目を選ぶことになり、先手の有利が薄まる
 *
 * 逆ヘックス（options.rex。既定はなし）：自分の辺を先につないだ方が負け（つないだ道が winLine）
 *
 * 目隠し（options.blind。既定はなし）：相手の石は見えない。相手の石があるマスに置こうとすると、そこに石があると分かり、
 * 番は移らずに選び直す（この操作も記録に残し、分かったマスは known に入れる）。スワップは使わない。終わったら全部見せる
 *
 * 画面の都合で決めた点（README にも書く）
 * - スワップできるのは1手目のあとの1回だけ
 */

import { RED, BLUE, CELLS, colorOf, legalMoves, isEmptyAt, winPath, countStones, emptyBoard, coordName, geometryOf } from './rules.js';
import { withClock } from './clock-kit.js';

export const PLAYERS = 2;
const MAX_LOGS = 500;
const MAX_EVENTS = 150;

export const COMMAND_FIELDS = { place: ['sq'], swap: [] };

class Game {
    // players: [{ name, isCPU, cpuLevel }]（赤が先手。赤の席は options.firstSeat、既定は席0。options.swap：スワップルール）
    constructor(players, options = {}) {
        if (players.length !== PLAYERS) throw new Error('2人で遊びます');
        this.options = { ...options };
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, cpuLevel: p.cpuLevel ?? null }));
        this.board = emptyBoard(options.size, options.shape);
        this.blind = !!options.blind;
        this.rex = !!options.rex;
        this.known = [[], []];  // 目隠し：席ごとに、ぶつかって分かった相手の石のマス
        this.redSeat = options.firstSeat === 1 ? 1 : 0;
        this.current = this.redSeat;
        this.ply = 0;           // 置いた石の数
        this.swapped = false;
        this.phase = 'play';
        this.winner = null;     // 勝った席
        this.winLine = null;    // 2つの辺をつないだ石のマス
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

    // その席の石の色（赤の席だけ赤）
    seatColor(seat) {
        return colorOf(seat, this.redSeat);
    }

    get swapEnabled() {
        return !!this.options.swap && !this.blind;
    }

    // スワップできるか：ルールがあり、先手が1手目を置いたところで、後手の番（1回だけ）
    canSwap(seat = this.current) {
        return this.swapEnabled && !this.swapped && !this.isOver() && this.ply === 1 && seat === this.current;
    }

    // 置けるマス（どの席から見ても同じ）
    moves() {
        return this.isOver() ? [] : legalMoves(this.board);
    }

    counts() {
        return countStones(this.board);
    }

    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.isOver()) return this.fail('ゲームは終わっています');
        if (!this.actors().includes(playerId)) return this.fail('今はあなたの番ではありません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        if (command.type === 'place') {
            const { sq } = command;
            if (!Number.isInteger(sq) || sq < 0 || sq >= this.board.length) return this.fail('マスが正しくありません');
            if (isEmptyAt(this.board, sq)) this.place(playerId, sq);
            else if (this.isUnknown(playerId, sq)) this.bump(playerId, sq);
            else return this.fail('そのマスには石があります');
            this.commands.push({ playerId, command: { type: 'place', sq } });
            return true;
        }
        if (command.type === 'swap') {
            if (!this.swapEnabled) return this.fail('このゲームはスワップなしです');
            if (!this.canSwap(playerId)) return this.fail('スワップできるのは、先手の1手目のあとだけです');
            this.swap(playerId);
            this.commands.push({ playerId, command: { type: 'swap' } });
            return true;
        }
        return this.fail('操作が正しくありません');
    }

    // 目隠しで、その席にはまだ見えていない相手の石か
    isUnknown(seat, sq) {
        return this.blind && this.board[sq] !== this.seatColor(seat) && !this.known[seat].includes(sq);
    }

    // 相手の石にぶつかった。番は移らない
    bump(seat, sq) {
        this.known[seat].push(sq);
        this.pushEvent({ type: 'bump', seat, sq });
    }

    place(seat, sq) {
        const color = this.seatColor(seat);
        this.board[sq] = color;
        this.ply++;
        this.lastMove = { seat, sq, color };
        // 記録の行は2人とも読めるので、目隠しではマスの名前を書かない
        this.log(`${this.players[seat].name}：${this.blind ? '石を置いた' : coordName(sq, geometryOf(this.board))}`);
        this.pushEvent({ type: 'place', seat, sq, color });
        const line = winPath(this.board, color);
        if (line) this.finish(this.rex ? 1 - seat : seat, line);
        else this.current = 1 - seat;
    }

    // 色が入れ替わる。1手目の石（赤）は盤に残り、スワップした人が赤になる。次は、元の先手（青）が打つ
    swap(seat) {
        this.swapped = true;
        this.redSeat = seat;
        this.current = 1 - seat;
        this.log(`${this.players[seat].name}：スワップ（2人の色が入れ替わる）`);
        this.pushEvent({ type: 'swap', seat });
    }

    finish(winner, line) {
        this.phase = 'end';
        this.winner = winner;
        this.winLine = line;
        // つないだ人（逆ヘックスでは、負けた方）
        const maker = this.rex ? 1 - winner : winner;
        const sides = geometryOf(this.board).shape === 'triangle' ? '3つ' : this.seatColor(maker) === RED ? '上下' : '左右';
        const who = this.rex ? `${this.players[maker].name}が` : '';
        this.log(`終わり：${this.players[winner].name}の勝ち（${who}${line.length}個の石で、${sides}の辺をつないだ）`);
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

export { RED, BLUE, CELLS };

// 持ち時間（options.clock。clock-kit.js）。時間切れは、手番の側の負け
export default withClock(Game, { timeoutFields: () => ({ winLine: [] }), endEvent: () => ({ line: [] }) });
