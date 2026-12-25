/**
 * ファノロナ（2人）の進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（乱数は使わない）
 *
 * ルールは rules.js の冒頭に書いた。白が先手。操作は次の2種類
 *   { type: 'move', from, to, kind }  駒を1つ動かす（kind：'approach' 接近・'withdraw' 後退・'paika' 取らない動き。
 *                                     接近と後退が両方できる動きでは kind が要る。1つしかなければ省いてもよい）
 *   { type: 'stop' }                  取ったあと、続けて取れるときに、そこで番を終える
 * 1番は、取る動きを続けた何回かの move（と、最後の stop）でできている。連続して取る途中は chain に入り、手番は替わらない
 *
 * ルールにない点・画面の都合で決めた点（README にも書く）
 * - 引き分け：取る手のないまま QUIET_LIMIT 番（両者の番を合わせて）続いたとき、または MAX_TURNS 番に達したとき
 */

import { WHITE, BLACK, QUIET_LIMIT, MAX_TURNS, CELLS, sideOfSeat, otherSide, startBoard, openingSteps, captureSteps, applyStep, countPieces, coordName, visitedMask, velaActive, velaSteps, VELA_LEFT } from './rules.js';
import { withClock } from './clock-kit.js';

export const PLAYERS = 2;
const MAX_LOGS = 500;
const MAX_EVENTS = 150;
const KINDS = ['approach', 'withdraw', 'paika'];
const KIND_NAME = { approach: '接近', withdraw: '後退', paika: '' };

export const COMMAND_FIELDS = { move: ['from', 'to', 'kind'], stop: [] };

class Game {
    // players: [{ name, isCPU, cpuLevel }]（白が先手。白の席は options.firstSeat、既定は席0）
    constructor(players, options = {}) {
        if (players.length !== PLAYERS) throw new Error('2人で遊びます');
        this.options = { ...options };
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, cpuLevel: p.cpuLevel ?? null }));
        this.board = startBoard();
        this.whiteSeat = options.firstSeat === 1 ? 1 : 0;
        this.current = this.whiteSeat;
        this.ply = 0;           // 終わった番の数
        this.quiet = 0;         // 取る手のない番が続いた数
        this.chain = null;      // 連続して取る途中：{ sq（いまの点）, visited（その番に通った点）, lastDir（直前の向き） }
        this.turnPath = [];     // いまの番に通った点（始めの点から）
        this.turnCaps = [];     // いまの番に取った点
        this.phase = 'play';
        this.winner = null;     // 勝った席（引き分けは null）
        this.winReason = null;  // 'wiped'（全部取った）・'blocked'（動かせない）・'quiet'・'limit'（引き分け）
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

    // その席の陣営（白の席だけ白）
    seatSide(seat) {
        return sideOfSeat(seat, this.whiteSeat);
    }

    // 今、指せる動き [{ from, to, d, kind, caps }]
    moves() {
        if (this.isOver()) return [];
        const side = this.seatSide(this.current);
        if (this.chain) return captureSteps(this.board, this.chain.sq, side, visitedMask(this.chain.visited), this.chain.lastDir);
        return this.velaNow() ? velaSteps(this.board, side) : openingSteps(this.board, side);
    }

    // ヴェラ（options.vela）の前半で、黒が取れない間か
    velaNow() {
        return velaActive(this.board, this.options.vela);
    }

    // 連続して取る途中で、ここで止められるか
    canStop() {
        return !this.isOver() && this.chain !== null;
    }

    counts() {
        return countPieces(this.board);
    }

    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.isOver()) return this.fail('ゲームは終わっています');
        if (!this.actors().includes(playerId)) return this.fail('今はあなたの番ではありません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        if (command.type === 'stop') {
            if (!this.chain) return this.fail('いまは止められません');
            this.stop(playerId);
            this.commands.push({ playerId, command: { type: 'stop' } });
            return true;
        }
        if (command.type !== 'move') return this.fail('操作が正しくありません');
        const { from, to, kind } = command;
        if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < 0 || from >= CELLS || to >= CELLS) return this.fail('点が正しくありません');
        if (kind !== undefined && !KINDS.includes(kind)) return this.fail('取り方が正しくありません');
        const found = this.moves().filter(m => m.from === from && m.to === to && (kind === undefined || m.kind === kind));
        if (!found.length) return this.fail(this.chain ? 'そこへは続けて動かせません' : 'そこへは動かせません');
        if (found.length > 1) return this.fail('接近と後退のどちらで取るかを選んでください');
        const step = found[0];
        this.play(playerId, step);
        this.commands.push({ playerId, command: { type: 'move', from, to, kind: step.kind } });
        return true;
    }

    play(seat, step) {
        const side = this.seatSide(seat);
        const vela = this.velaNow();
        applyStep(this.board, step, side);
        if (!this.turnPath.length) this.turnPath.push(step.from);
        this.turnPath.push(step.to);
        this.turnCaps.push(...step.caps);
        this.lastMove = { seat, side, from: this.turnPath[0], to: step.to, path: [...this.turnPath], captured: [...this.turnCaps] };
        const how = step.kind === 'paika' ? '' : `（${KIND_NAME[step.kind]}で${step.caps.length}個取る）`;
        this.log(`${this.players[seat].name}：${coordName(step.from)}→${coordName(step.to)}${how}`);
        this.pushEvent({ type: 'move', seat, side, from: step.from, to: step.to, kind: step.kind, captured: [...step.caps] });
        if (vela && !this.velaNow()) this.log(`黒が${VELA_LEFT}個になった。ここからはふつうの決まり`);
        if (!vela && step.kind !== 'paika' && countPieces(this.board)[otherSide(side)] > 0) {
            const visited = this.chain ? [...this.chain.visited, step.to] : [step.from, step.to];
            if (captureSteps(this.board, step.to, side, visitedMask(visited), step.d).length) {
                this.chain = { sq: step.to, visited, lastDir: step.d };
                return;
            }
        }
        this.endTurn(seat);
    }

    stop(seat) {
        this.log(`${this.players[seat].name}：ここで止める`);
        this.pushEvent({ type: 'stop', seat });
        this.endTurn(seat);
    }

    // 番を終える。勝ち負け・引き分けを調べて、手番を渡す
    endTurn(seat) {
        const side = this.seatSide(seat);
        const took = this.turnCaps.length > 0;
        this.chain = null;
        this.turnPath = [];
        this.turnCaps = [];
        this.ply++;
        this.quiet = took ? 0 : this.quiet + 1;
        const nextSeat = 1 - seat;
        this.current = nextSeat;
        const n = countPieces(this.board);
        if (n[otherSide(side)] === 0) return this.finish(seat, 'wiped');
        if (!this.moves().length) return this.finish(seat, 'blocked');
        if (this.quiet >= QUIET_LIMIT) return this.finish(null, 'quiet');
        if (this.ply >= MAX_TURNS) return this.finish(null, 'limit');
    }

    finish(winner, reason) {
        this.phase = 'end';
        this.winner = winner;
        this.winReason = reason;
        const why = { wiped: '相手の駒を全部取った', blocked: '相手が動かせない', quiet: `取る手のないまま${QUIET_LIMIT}番続いた`, limit: `${MAX_TURNS}番に達した` }[reason];
        this.log(winner === null ? `終わり：引き分け（${why}）` : `終わり：${this.players[winner].name}の勝ち（${why}）`);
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

export { WHITE, BLACK, otherSide };

// 持ち時間（options.clock。clock-kit.js）。時間切れは、手番の側の負け
export default withClock(Game);
