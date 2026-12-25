/**
 * ダイヤモンドゲーム（2・3・4・6人）の進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（乱数は使わない）
 *
 * ルール
 * - 六角の星形の盤（穴は121個）。各自が10個の駒を、自分の陣（星の角の三角形）に置いて始める。人数は 2・3・4・6
 * - 自分の番に、駒を1つ動かす。動かし方は2つ：
 *   ・歩く：隣の空き穴へ1歩
 *   ・飛ぶ：隣の駒（だれの駒でもよい）を飛び越して、すぐ向こうの空き穴へ。着いた先から、続けて何度でも飛べる（途中で止まってもよい）。飛び越した駒は取らない
 *   歩いたあとに飛ぶことはできない
 * - 長跳び（options.longJump）：飛ぶとき、同じ線の上の離れた駒も1個だけ対称に跳び越せる（間の穴は、駒の手前も向こうも同じ数だけ空き）
 * - 自分の10個の駒を、むかいの陣（ゴール）にすべて移したら勝ち。ゴールの穴がすべてふさがり、自分の駒がそのうち9個以上のときも勝ち（相手の駒が1つ居座っても、入れなくならないように）
 *   新しい対局（options.blockedWin）では、ゴールの穴がすべてふさがり、ほかの駒がどれも元の持ち主の陣に残っている駒で、自分の陣から駒を出し切っていれば、自分の駒が1個以上で勝ち
 * - 3人のときは、むかいの陣が空いている。パスはなく、動かせる駒がなければ、その番は飛ばす
 *
 * 画面の都合で決めた点（README にも書く）
 * - 最初に勝った人で終わる（順位は付けない）
 */

import { CELLS, PIECES, MAX_SEATS, SEAT_CORNERS, validPlayerCount, initialBoard, homeOf, goalOf, checkPath, hasWon, legalMoves, inGoalCount, holeName } from './rules.js';

const MAX_LOGS = 500;
const MAX_EVENTS = 150;
const MAX_TRAIL = 240;

export const COMMAND_FIELDS = { move: ['path'] };

export default class Game {
    // players: [{ name, isCPU, cpuLevel }]（2・3・4・6人）。options.firstSeat：最初に動く席（既定 0）
    constructor(players, options = {}) {
        if (!validPlayerCount(players.length)) throw new Error('2・3・4・6人で遊びます');
        this.options = { ...options };
        this.count = players.length;
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, cpuLevel: p.cpuLevel ?? null }));
        this.board = initialBoard(this.count);
        this.longJump = options.longJump === true;   // 長跳び（設定のない対局は、隣の駒だけ）
        const first = Number(options.firstSeat);
        this.current = Number.isInteger(first) && first >= 0 && first < this.count ? first : 0;
        this.ply = 0;           // 動かした回数
        this.phase = 'play';
        this.winner = null;
        this.lastMove = null;   // { seat, path }
        this.trail = [];        // 最近の手（CPU が同じ動きの繰り返しを避けるため）[{ seat, from, to }]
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

    homeCorner(seat) {
        return homeOf(this.count, seat);
    }

    goalCorner(seat) {
        return goalOf(this.count, seat);
    }

    inGoal(seat) {
        return inGoalCount(this.board, seat, this.count);
    }

    // 席 seat の、すべての手
    moves(seat = this.current) {
        return this.isOver() ? [] : legalMoves(this.board, seat, this.longJump);
    }

    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.isOver()) return this.fail('ゲームは終わっています');
        if (!this.actors().includes(playerId)) return this.fail('今はあなたの番ではありません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        if (command.type === 'move') {
            const check = checkPath(this.board, playerId, command.path, this.longJump);
            if (!check.ok) return this.fail(check.reason);
            const path = [...command.path];
            this.move(playerId, path, check);
            this.commands.push({ playerId, command: { type: 'move', path } });
            return true;
        }
        return this.fail('操作が正しくありません');
    }

    move(seat, path, { from, to, jump }) {
        this.board[from] = 0;
        this.board[to] = seat + 1;
        this.ply++;
        this.lastMove = { seat, path: [...path] };
        this.trail.push({ seat, from, to });
        if (this.trail.length > MAX_TRAIL) this.trail.splice(0, this.trail.length - MAX_TRAIL);
        const hops = path.length - 1;
        this.log(`${this.players[seat].name}：${holeName(from)} → ${holeName(to)}${jump ? `（${hops}回飛んだ）` : ''}`);
        this.pushEvent({ type: 'move', seat, path: [...path], jump });
        if (hasWon(this.board, seat, this.count, this.options.blockedWin === true)) return this.finish(seat);
        this.advance(seat);
    }

    // 次の番へ。動かせる駒がない席は飛ばす（全員が動かせなければ終わり）
    advance(seat) {
        for (let k = 1; k <= this.count; k++) {
            const next = (seat + k) % this.count;
            if (legalMoves(this.board, next, this.longJump).length) {
                this.current = next;
                return;
            }
            this.log(`${this.players[next].name}：動かせる駒がないので、番を飛ばす`);
            this.pushEvent({ type: 'pass', seat: next });
        }
        this.finish(null);
    }

    finish(winner) {
        this.phase = 'end';
        this.winner = winner;
        this.log(winner === null ? '終わり：だれも動かせません' : `終わり：${this.players[winner].name}の勝ち（ゴールに入った駒は${this.inGoal(winner)}個）`);
        this.pushEvent({ type: 'end', winner });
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

export { CELLS, PIECES, MAX_SEATS, SEAT_CORNERS };
