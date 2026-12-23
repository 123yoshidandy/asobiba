/**
 * 軍人将棋（2人）の進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる
 *
 * 流れ
 * 1. 配置：2人が同時に、自分の陣（3段×7列＝21マス）に21枚の駒を並べる（setup）。出来上がったら、相手の配置は見えない
 * 2. 対戦：先手（シードで決まる）から交代で、駒を1つ縦横に動かす（move）
 *    相手の駒のいるマスに動くと「ぶつかる」。審判が勝敗を判定し、強いほうが残る。同じ強さなら両方とも取り除かれる
 *    審判が告げるのは、攻め手が勝った・負けた・相打ちの、どれかだけ。駒の種類は告げない
 * 3. 勝ち：相手の軍旗を取る。または、相手が動かせる駒をなくす（手番で動ける駒がない）
 *
 * ルールブックによって細部が違うので、決めた点は README に書く
 * - 引き分け：600手（両者300手ずつ）で決着がつかないとき（CPU どうしが終わらないのを防ぐ）
 *
 * 駒の ID は、配置したマスの番号（席×21＋陣の中の位置）で、駒の種類とは関係がない。
 * ビューには駒の ID を入れてよい（種類が漏れない）
 */

import { createSeed, createRandom } from './random.js';
import {
    ARMY, ZONE_SIZE, CELLS, TYPES, zoneCells, isValidLayout, legalMoves, resolveClash, outcomeOf, normalizeLevel, rowOf, colOf, typeName
} from './rules.js';
import { withClock } from './clock-kit.js';

export const PLAYERS = 2;
export const MAX_PLIES = 600;
const MAX_LOGS = 600;
const MAX_EVENTS = 150;

export const COMMAND_FIELDS = { setup: ['layout'], move: ['from', 'to'] };

const isInt = (v) => Number.isInteger(v);
const place = (sq) => `${colOf(sq) + 1}列${rowOf(sq) + 1}段`;

class Game {
    // players: [{ name, isCPU, cpuLevel }]（席0：下の陣、席1：上の陣）、options: { seed }
    constructor(players, options = {}) {
        if (players.length !== PLAYERS) throw new Error('2人で遊びます');
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.random = createRandom(seed);
        this.options = { seed };
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, cpuLevel: p.cpuLevel ? normalizeLevel(p.cpuLevel) : null
        }));
        this.first = this.random() < 0.5 ? 0 : 1;
        this.phase = 'setup';        // setup / play / end
        this.layouts = [null, null]; // 出した配置（陣のマスの昇順の種類の並び）
        this.pieces = [];            // { id, seat, type, sq, alive, moved, reach }
        this.board = Array(CELLS).fill(-1); // マス → 駒の ID（空きは -1）
        this.current = this.first;
        this.ply = 0;
        this.winner = null;          // 勝った席（引き分けなら null）
        this.result = null;          // 'flag' | 'stuck' | 'limit'
        this.lastMove = null;
        this.recent = [];            // 最近の手（同じ駒を行き来させないための目安）{ seat, id, from, to }
        this.clashes = [];           // ぶつかりの記録 { ply, seat(攻め手), attackerId, defenderId, outcome(攻め手から見た結果) }
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;     // 上限で前から捨てた行の数
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
        this.log('配置：駒を並べます');
    }

    isOver() {
        return this.phase === 'end';
    }

    // 今、操作できる席。配置は同時に、対戦は手番の席だけ
    actors() {
        if (this.phase === 'setup') return [0, 1].filter(seat => this.layouts[seat] === null);
        if (this.phase === 'play') return [this.current];
        return [];
    }

    // 規則の判定用の盤（マス → { seat, type, id }）。全部の駒の種類が入っている
    cells() {
        return this.board.map(id => (id < 0 ? null : { seat: this.pieces[id].seat, type: this.pieces[id].type, id }));
    }

    moves(seat = this.current) {
        return this.phase === 'play' ? legalMoves(this.cells(), seat) : [];
    }

    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.isOver()) return this.fail('ゲームは終わっています');
        if (!this.actors().includes(playerId)) return this.fail(this.phase === 'setup' ? '配置はもう出しています' : '今はあなたの番ではありません');
        if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('操作が正しくありません');
        if ((command.type === 'setup') !== (this.phase === 'setup')) return this.fail(this.phase === 'setup' ? '今は駒を並べる時間です' : '配置はもう終わっています');
        const ok = command.type === 'setup' ? this.setup(playerId, command) : this.move(playerId, command);
        if (!ok) return false;
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => {
            if (command[key] !== undefined) recorded[key] = structuredClone(command[key]);
        });
        this.commands.push({ playerId, command: recorded });
        return true;
    }

    setup(seat, { layout }) {
        if (!isValidLayout(layout)) return this.fail('駒の並べ方が正しくありません');
        this.layouts[seat] = [...layout];
        this.log(`${this.players[seat].name}が配置を決めました`);
        this.pushEvent({ type: 'setup', seat });
        if (this.layouts.every(Boolean)) this.start();
        return true;
    }

    // 配置がそろったので、駒を盤に置いて始める
    start() {
        this.phase = 'play';
        [0, 1].forEach(seat => {
            zoneCells(seat).forEach((sq, i) => {
                const id = seat * ZONE_SIZE + i;
                this.pieces[id] = { id, seat, type: this.layouts[seat][i], sq, alive: true, moved: false, reach: 0 };
                this.board[sq] = id;
            });
        });
        this.current = this.first;
        this.log(`対戦開始：${this.players[this.first].name}が先手`);
        this.pushEvent({ type: 'start', first: this.first });
    }

    move(seat, { from, to }) {
        if (!isInt(from) || !isInt(to) || from < 0 || from >= CELLS || to < 0 || to >= CELLS) return this.fail('マスが正しくありません');
        if (this.board[from] < 0 || this.pieces[this.board[from]].seat !== seat) return this.fail('自分の駒を選んでください');
        if (!this.moves(seat).some(m => m.from === from && m.to === to)) return this.fail('そこへは動けません');
        this.advance(seat, from, to);
        return true;
    }

    // 駒を動かす（判定はすべて済んでいる）
    advance(seat, from, to) {
        const atk = this.pieces[this.board[from]];
        const defId = this.board[to];
        const dist = Math.abs(rowOf(to) - rowOf(from)) + Math.abs(colOf(to) - colOf(from));
        const name = this.players[seat].name;
        this.ply++;
        atk.moved = true;
        atk.reach = Math.max(atk.reach, dist);
        this.board[from] = -1;
        this.lastMove = { seat, from, to, id: atk.id, clash: false };
        this.recent.push({ seat, id: atk.id, from, to });
        if (this.recent.length > 6) this.recent.shift();
        let won = false;
        if (defId < 0) {
            this.board[to] = atk.id;
            atk.sq = to;
            this.log(`${name}：${place(from)}→${place(to)}`);
            this.pushEvent({ type: 'move', seat, id: atk.id, from, to });
        } else {
            const def = this.pieces[defId];
            const verdict = resolveClash(atk.type, def.type);
            const outcome = outcomeOf(atk.type, def.type);
            if (verdict === 'attacker') {
                def.alive = false;
                def.sq = -1;
                this.board[to] = atk.id;
                atk.sq = to;
            } else if (verdict === 'defender') {
                atk.alive = false;
                atk.sq = -1;
            } else {
                atk.alive = false;
                atk.sq = -1;
                def.alive = false;
                def.sq = -1;
                this.board[to] = -1;
            }
            this.clashes.push({ ply: this.ply, seat, attackerId: atk.id, defenderId: def.id, outcome });
            this.lastMove.clash = true;
            this.lastMove.outcome = outcome;
            const text = { win: '攻め手の勝ち', lose: '守り手の勝ち', tie: '相打ち' }[outcome];
            this.log(`${name}：${place(from)}→${place(to)}にぶつかる。審判：${text}`);
            this.pushEvent({ type: 'clash', seat, attackerId: atk.id, defenderId: def.id, from, to, outcome });
            won = def.type === 'gunki';
        }
        if (won) return this.finish(seat, 'flag');
        this.current = 1 - seat;
        if (!this.moves(this.current).length) return this.finish(seat, 'stuck');
        if (this.ply >= MAX_PLIES) return this.finish(null, 'limit');
    }

    finish(winner, result) {
        this.phase = 'end';
        this.winner = winner;
        this.result = result;
        const text = { flag: '軍旗を取った', stuck: '相手に動かせる駒がない', limit: `${MAX_PLIES}手で決着がつかない` }[result];
        this.log(winner === null ? `引き分け：${text}` : `${this.players[winner].name}の勝ち：${text}`);
        // 終わったら、残った駒の種類を明かす
        const reveal = this.pieces.filter(p => p.alive).map(p => `${this.players[p.seat].name}の${typeName(p.type)}`);
        this.log(`終局の盤：${reveal.join('、')}`);
        this.pushEvent({ type: 'end', winner, result });
    }

    // 残っている駒（種類の数）。席ごと
    remaining(seat) {
        const left = {};
        this.pieces.forEach(p => {
            if (p.seat === seat && p.alive) left[p.type] = (left[p.type] ?? 0) + 1;
        });
        return left;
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

export { ARMY, TYPES };

// 持ち時間（options.clock。clock-kit.js）。時間切れは、手番の側の負け
export default withClock(Game, { setup: (game) => game.phase === 'setup' });
