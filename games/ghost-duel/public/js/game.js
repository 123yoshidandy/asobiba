/**
 * おばけ合戦の進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる
 *
 * 流れ
 * 1. 並べる：2人が同時に、自分の8個のうち、良いおばけにする4個を選ぶ（setup）。相手には見えない
 * 2. 対戦：先手（シードで決まる）から交代で、駒を1つ縦横に1マス動かす。相手の駒のマスに動くと取り、正体が分かる
 * 3. 勝ち：相手の良いおばけを4個とも取る／自分の悪いおばけを4個とも取らせる／出口の良いおばけを、自分の番に外へ出す
 *
 * 決めた点：200手（100手ずつ）で決まらなければ引き分け
 * 駒の id は、席×8＋初めの場所の番号で、正体とは関係がない（ビューに入れても漏れない）
 */

import { createSeed, createRandom } from './random.js';
import { CELLS, EACH, GOODS, GOOD, BAD, zoneOf, legalMoves, isValidSetup, cellName } from './rules.js';
import { withClock } from './clock-kit.js';

export const PLAYERS = 2;
export const MAX_PLIES = 200;
const MAX_LOGS = 500;
const MAX_EVENTS = 100;

export const COMMAND_FIELDS = { setup: ['good'], move: ['from', 'to'] };

const TYPE_NAME = { [GOOD]: '良いおばけ', [BAD]: '悪いおばけ' };

class Game {
    // players: [{ name, isCPU, cpuLevel }]（席0：下側、席1：上側）、options: { seed }
    constructor(players, options = {}) {
        if (players.length !== PLAYERS) throw new Error('2人で遊びます');
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { ...options, seed };
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, cpuLevel: p.cpuLevel ?? null }));
        this.first = createRandom(seed)() < 0.5 ? 0 : 1;
        this.phase = 'setup';            // setup・play・end
        this.setups = [null, null];      // 良いおばけにした4個の番号
        this.pieces = [];                // { id, seat, type, sq, alive }
        this.board = Array(CELLS).fill(-1);
        this.current = this.first;
        this.ply = 0;                    // 対戦で指した手の数
        this.winner = null;
        this.reason = null;              // goods・bads・exit・limit
        this.history = [];               // 指した手 { seat, id, from, to, captured }（captured は取った駒の id）。誰にでも見える
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
        this.log('おばけを並べます');
    }

    isOver() {
        return this.phase === 'end';
    }

    // 今、操作できる席。並べるのは同時に、対戦は手番の席だけ
    actors() {
        if (this.phase === 'setup') return [0, 1].filter(seat => this.setups[seat] === null);
        if (this.phase === 'play') return [this.current];
        return [];
    }

    isGood(id) {
        return this.pieces[id].type === GOOD;
    }

    moves(seat = this.current) {
        return this.phase === 'play' ? legalMoves(this.board, this.pieces, seat, (id) => this.isGood(id)) : [];
    }

    // seat が取られた駒の数（正体ごと）
    lost(seat) {
        const gone = this.pieces.filter(p => p.seat === seat && !p.alive && !p.escaped);
        return { good: gone.filter(p => p.type === GOOD).length, bad: gone.filter(p => p.type === BAD).length };
    }

    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.isOver()) return this.fail('ゲームは終わっています');
        if (!this.actors().includes(playerId)) return this.fail(this.phase === 'setup' ? 'もう並べ方を決めています' : '今はあなたの番ではありません');
        if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('操作が正しくありません');
        if ((command.type === 'setup') !== (this.phase === 'setup')) return this.fail(this.phase === 'setup' ? '今は並べ方を決める時間です' : '並べ方はもう決まっています');
        let recorded;
        if (command.type === 'setup') {
            if (!isValidSetup(command.good)) return this.fail('良いおばけを4個選んでください');
            const good = [...command.good].sort((a, b) => a - b);
            this.setup(playerId, good);
            recorded = { type: 'setup', good };
        } else {
            const { from, to } = command;
            if (!this.moves(playerId).some(m => m.from === from && m.to === to)) return this.fail('そこには動かせません');
            this.move(playerId, from, to);
            recorded = { type: 'move', from, to };
        }
        this.commands.push({ playerId, command: recorded });
        return true;
    }

    setup(seat, good) {
        this.setups[seat] = good;
        this.log(`${this.players[seat].name}が並べ方を決めました`);
        this.pushEvent({ type: 'setup', seat });
        if (this.setups.every(Boolean)) this.start();
    }

    start() {
        this.phase = 'play';
        [0, 1].forEach(seat => {
            zoneOf(seat).forEach((sq, i) => {
                const id = seat * EACH + i;
                this.pieces[id] = { id, seat, type: this.setups[seat].includes(i) ? GOOD : BAD, sq, alive: true, escaped: false };
                this.board[sq] = id;
            });
        });
        this.log(`対戦開始。先手は${this.players[this.first].name}`);
        this.pushEvent({ type: 'start', first: this.first });
    }

    move(seat, from, to) {
        const id = this.board[from];
        const piece = this.pieces[id];
        const name = this.players[seat].name;
        this.board[from] = -1;
        let captured = null;
        if (to < 0) {
            piece.alive = false;
            piece.escaped = true;
            piece.sq = -1;
            this.log(`${name}：良いおばけが出口から出た`);
        } else {
            const targetId = this.board[to];
            if (targetId >= 0) {
                const target = this.pieces[targetId];
                target.alive = false;
                target.sq = -1;
                captured = targetId;
            }
            this.board[to] = id;
            piece.sq = to;
            this.log(`${name}：${cellName(from)}→${cellName(to)}${captured === null ? '' : `、${TYPE_NAME[this.pieces[captured].type]}を取った`}`);
        }
        this.ply++;
        this.history.push({ seat, id, from, to, captured });
        this.pushEvent({ type: 'move', seat, id, from, to, captured, capturedType: captured === null ? null : this.pieces[captured].type });
        this.current = 1 - seat;
        if (to < 0) return this.finish(seat, 'exit');
        if (captured !== null) {
            const foe = 1 - seat;
            const lost = this.lost(foe);
            if (lost.good >= GOODS) return this.finish(seat, 'goods');
            if (lost.bad >= GOODS) return this.finish(foe, 'bads');
        }
        if (this.ply >= MAX_PLIES) return this.finish(null, 'limit');
        return undefined;
    }

    finish(winner, reason) {
        this.phase = 'end';
        this.winner = winner;
        this.reason = reason;
        this.log(winner === null ? `引き分け（${MAX_PLIES}手で決まらない）` : `終わり：${this.players[winner].name}の勝ち`);
        this.pushEvent({ type: 'end', winner, reason });
    }

    // ---- 記録 ----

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

// 持ち時間（options.clock。clock-kit.js）。並べる間は時計を動かさず、対戦の手番の側が時間切れなら負け
export default withClock(Game, { setup: (game) => game.phase === 'setup' });
