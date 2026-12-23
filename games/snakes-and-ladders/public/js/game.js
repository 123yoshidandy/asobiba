/**
 * ヘビとはしごのゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（出目はシードから決まる）
 *
 * ルール
 * - 2〜4人。順にサイコロを1個振り、出た目の数だけ盤を進む。先にゴールに着いた人の勝ち（そこで終わる。ほかの人は盤の上の位置の順）
 * - 止まったマスが、はしごの下なら上へ上がり、ヘビの頭ならしっぽまですべり落ちる。上がった先・落ちた先の効果は起きない
 * - 目えらび券（options.tickets：はじめに持つ枚数 0〜2。0 なら券のルールなし）
 *   券を持っている人は、自分の番に、サイコロを振る代わりに、券を1枚使って出したい目（1〜6）を決められる（決めた目で、そのまま進む）
 *   券はふえない。いつ・どの目に使うかが、勝負どころ（はしごを狙う・ヘビを避ける・ゴールにちょうど着く）
 * - ゴールの決まり（options.goalRule）
 *   - exact：ちょうどの目で着く（越える目が出たら、その手番は動かない）
 *   - bounce：余った分は戻る（越えた分だけ、ゴールから戻る）
 *   - free：越えてもゴール
 */

import { createSeed, createRandom } from './random.js';
import { boardOf, normalizeBoard, normalizeGoalRule, normalizeTickets, goalIndex, previewMove } from './boards.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
const MAX_LOGS = 200;
const MAX_EVENTS = 200;

// 操作の種類ごとに、記録する項目
//   roll：サイコロを振る / pick：券を1枚使って、出す目（value：1〜6）を決める
export const COMMAND_FIELDS = { roll: [], pick: ['value'] };

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, board, goalRule, tickets }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = {
            seed,
            board: normalizeBoard(options.board),
            goalRule: normalizeGoalRule(options.goalRule),
            tickets: normalizeTickets(options.tickets)
        };
        this.board = boardOf(this.options.board);
        this.goal = goalIndex(this.board);
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU,
            pos: 0,                         // いるマス（0 がふりだし）
            tickets: this.options.tickets,  // 持っている目えらび券の数
            turns: 0                        // 使った手番の数
        }));
        // 最初に動く席（options.firstSeat。既定は席0で、記録に入れない）。オンラインの部屋は対局ごとに引き直す
        this.firstSeat = Number.isInteger(options.firstSeat) && options.firstSeat > 0 && options.firstSeat < players.length ? options.firstSeat : 0;
        if (this.firstSeat) this.options.firstSeat = this.firstSeat;
        this.turn = this.firstSeat;
        this.round = 1;
        this.phase = 'roll';    // roll：振る（か、券で目を決める） / end：終わり
        this.rolled = null;     // 今の手番で出た目
        this.winners = [];
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;     // 上限で前から捨てた行の数
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
        this.players[this.turn].turns = 1;
        this.emit({ type: 'turn', seat: this.turn, round: 1 });
    }

    isOver() {
        return this.phase === 'end';
    }

    // 今操作が必要な人
    actors() {
        return this.phase === 'end' ? [] : [this.turn];
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    // 断る操作は状態を変えない（判定をすべて先に行い、受け付けが決まってから変える）
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[playerId]) return this.fail('参加していません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        const handler = { roll: this.roll, pick: this.pick }[command.type];
        if (!handler || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (playerId !== this.turn) return this.fail('あなたの番ではありません');
        const recorded = handler.call(this, playerId, command);
        if (!recorded) return false;
        this.commands.push({ playerId, command: recorded });
        return true;
    }

    // { type: 'roll' }：サイコロを振って進む
    roll(seat) {
        if (this.phase !== 'roll') return this.fail('今は振れません');
        const value = 1 + Math.floor(this.random() * 6);
        this.rolled = value;
        this.emit({ type: 'roll', seat, value });
        this.move(seat, value);
        return { type: 'roll' };
    }

    // { type: 'pick', value: 1〜6 }：券を1枚使って、出す目を決めて進む
    pick(seat, command) {
        if (this.phase !== 'roll') return this.fail('今は目を決められません');
        const player = this.players[seat];
        if (player.tickets < 1) return this.fail('目えらび券がありません');
        if (!Number.isInteger(command.value) || command.value < 1 || command.value > 6) return this.fail('目は1〜6です');
        player.tickets -= 1;
        this.rolled = command.value;
        this.emit({ type: 'roll', seat, value: command.value, picked: true, left: player.tickets });
        this.log(`${player.name}：券を使って、${command.value}を選んだ（券あと${player.tickets}枚）`);
        this.move(seat, command.value);
        return { type: 'pick', value: command.value };
    }

    // ---- 進行 ----

    // 目 value で進み、止まったマスの効果を起こして、手番を移す
    move(seat, value) {
        const player = this.players[seat];
        const from = player.pos;
        const result = previewMove(this.board, from, value, this.options.goalRule);
        this.phase = 'roll';
        this.emit({ type: 'move', seat, value, from, to: result.landed, path: result.path, kind: result.kind });
        player.pos = result.landed;
        if (result.kind === 'blocked') {
            this.log(`${player.name}：${value}が出たが、ちょうどの目ではないので動けない`);
            this.endTurn();
            return;
        }
        if (result.kind === 'goal') {
            this.log(`${player.name}：${value}が出て、ゴール！`);
            this.endGame(seat);
            return;
        }
        this.log(result.kind === 'bounce'
            ? `${player.name}：${value}が出て、ゴールを越えた分だけ戻った（${result.landed}マス目）`
            : `${player.name}：${value}が出て、${result.landed}マス目へ`);
        if (result.jump) {
            player.pos = result.jump.to;
            this.emit({ type: 'jump', seat, from: result.jump.from, to: result.jump.to, kind: result.jump.kind });
            this.log(result.jump.kind === 'ladder'
                ? `${player.name}：はしごで ${result.jump.to}マス目へ上がった`
                : `${player.name}：ヘビにのまれて ${result.jump.to}マス目へ落ちた`);
        }
        this.endTurn();
    }

    endTurn() {
        this.phase = 'roll';
        this.turn = (this.turn + 1) % this.players.length;
        if (this.turn === this.firstSeat) this.round++;
        this.players[this.turn].turns++;
        this.rolled = null;
        this.emit({ type: 'turn', seat: this.turn, round: this.round });
    }

    // 順位：勝った人が1位、ほかは盤の上の位置が先の人から（同じ位置なら同順位）
    results() {
        const winner = this.winners[0];
        const ranked = this.players.map(p => ({ seat: p.id, pos: p.pos, turns: p.turns }));
        ranked.sort((a, b) => (a.seat === winner ? -1 : b.seat === winner ? 1 : b.pos - a.pos));
        let rank = 0;
        let last = null;
        return ranked.map((r, i) => {
            const key = r.seat === winner ? 'w' : r.pos;
            if (key !== last) rank = i + 1;
            last = key;
            return { ...r, rank };
        });
    }

    endGame(winner) {
        this.phase = 'end';
        this.winners = [winner];
        this.emit({ type: 'end', winners: [winner], results: this.results() });
        this.log(`${this.players[winner].name}の勝ちです（${this.players[winner].turns}手番）`);
    }

    // ---- 道具 ----

    emit(event) {
        this.events.push({ seq: ++this.eventSeq, ...event });
        if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS);
    }

    // これまでに記録した行の数（前を捨てても減らない。オンラインで新しい行だけを送る番号）
    get logTotal() {
        return this.logDropped + this.logs.length;
    }

    log(text) {
        this.logs.push(text);
        if (this.logs.length > MAX_LOGS) this.logDropped += this.logs.splice(0, this.logs.length - MAX_LOGS).length;
    }

    fail(message) {
        this.lastError = message;
        return false;
    }

    // 保存する形（参加者・設定・操作の記録）。オンライン対戦のサーバーもこの形で保存する
    persist() {
        return {
            players: this.players.map(p => ({ name: p.name, isCPU: p.isCPU })),
            options: { ...this.options },
            commands: structuredClone(this.commands)
        };
    }

    // 操作の記録から同じゲームを作り直す
    static replay(players, options, commands) {
        const game = new Game(players, options);
        commands.forEach(({ playerId, command }, index) => {
            if (!game.applyCommand(playerId, command)) {
                throw new Error(`操作 ${index} を再現できませんでした: ${game.lastError}`);
            }
        });
        return game;
    }
}
