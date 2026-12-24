/**
 * 双六のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（出目はシードから決まる）
 *
 * ルール
 * - 2〜4人。順にサイコロを1個振り、出た目の数だけ盤の道を進む。先にゴールに着いた人の勝ち（そこで終わる。ほかの人は、盤の上の位置の順）
 * - サイコロで止まったマスに効果があれば、すぐに起きる（進む・戻る・ふりだしに戻る・ワープ・1回休み・もう1回振る・2つから選ぶ）
 *   効果で動いた先のマスの効果は起きない（サイコロで止まったマスの効果だけ）
 * - 「1回休み」：次の自分の手番を1回飛ばす
 * - 「選ぶ」：止まった人が、2つの項目から1つを選ぶ（近道をとる・とらない、など）
 * - 進み方（options.move。指定がなければ 'dice'。記録にも入れない）
 *   - cards：サイコロの代わりに、1〜6の札を各自1組持ち、手番に1枚選んでその数だけ進む（操作 play）。使い切ったら6枚が戻る。残りの札は全員に見える
 * - ゴールの決まり（options.goalRule。タイトルで選ぶ）
 *   - bounce：余った分は戻る（ゴールを越える目が出たら、越えた分だけゴールから戻る）
 *   - exact：ちょうどの目で着く（ゴールに足りない目しか進めない。越える目が出たら、その手番は動かない）
 */

import { createSeed, createRandom } from './random.js';
import { boardOf, normalizeBoard, normalizeGoalRule, goalIndex, landing, outcomeOf, describeFx, normalizeMove, CARD_VALUES } from './boards.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
const MAX_LOGS = 200;
const MAX_EVENTS = 200;

// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { roll: [], play: ['value'], choose: ['index'] };

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, board, goalRule }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed, board: normalizeBoard(options.board), goalRule: normalizeGoalRule(options.goalRule) };
        this.cards = normalizeMove(options.move) === 'cards';
        if (this.cards) this.options.move = 'cards';
        this.board = boardOf(this.options.board);
        this.goal = goalIndex(this.board);
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU,
            pos: 0,      // いるマス（0 がふりだし）
            skip: 0,     // 休む手番の数
            turns: 0,    // 使った手番の数（休みは数えない）
            ...(this.cards ? { hand: CARD_VALUES.slice() } : {})   // まだ使っていない札
        }));
        // 最初に動く席（options.firstSeat。既定は席0で、記録に入れない）。オンラインの部屋は対局ごとに引き直す
        this.firstSeat = Number.isInteger(options.firstSeat) && options.firstSeat > 0 && options.firstSeat < players.length ? options.firstSeat : 0;
        if (this.firstSeat) this.options.firstSeat = this.firstSeat;
        this.turn = this.firstSeat;
        this.round = 1;
        this.phase = 'roll';    // roll：振る / choose：マスの効果を選ぶ / end：終わり
        this.rolled = null;     // 今の手番で最後に出た目
        this.pending = null;    // 選ぶ待ちのマス { at }
        this.again = false;     // 「もう1回振る」の途中か
        this.winners = [];
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;     // 上限で前から捨てた行の数
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
        this.players[this.turn].turns = 1;
        this.emit({ type: 'turn', seat: 0, round: 1 });
    }

    isOver() {
        return this.phase === 'end';
    }

    // 今操作が必要な人
    actors() {
        return this.phase === 'end' ? [] : [this.turn];
    }

    // 選ぶ待ちのマスの効果（なければ null）
    pendingFx() {
        return this.phase === 'choose' && this.pending ? this.board.cells[this.pending.at].fx : null;
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    // 断る操作は状態を変えない（判定をすべて先に行い、受け付けが決まってから変える）
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[playerId]) return this.fail('参加していません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        const handler = { roll: this.roll, play: this.play, choose: this.choose }[command.type];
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
        if (this.cards) return this.fail('札で進む遊び方では、サイコロを振れません');
        this.advance(seat, 1 + Math.floor(this.random() * 6));
        return { type: 'roll' };
    }

    // { type: 'play', value: 1〜6 }：札を1枚使って進む。使い切ったら、6枚が戻る
    play(seat, command) {
        if (!this.cards || this.phase !== 'roll') return this.fail('今は札を使えません');
        const player = this.players[seat];
        if (!player.hand.includes(command.value)) return this.fail('その札は持っていません');
        player.hand = player.hand.filter(v => v !== command.value);
        if (!player.hand.length) player.hand = CARD_VALUES.slice();
        this.advance(seat, command.value);
        return { type: 'play', value: command.value };
    }

    // 出た目（使った札）の数だけ進む
    advance(seat, value) {
        const player = this.players[seat];
        this.rolled = value;
        const from = player.pos;
        const move = landing(this.board, from, value, this.options.goalRule);
        this.emit({ type: 'roll', seat, value, ...(this.cards ? { card: true } : {}) });
        const got = this.cards ? `${value}の札を使って` : `${value}が出て`;
        player.pos = move.to;
        if (move.kind === 'blocked') {
            this.emit({ type: 'move', seat, from, to: from, path: [], kind: 'blocked' });
            this.log(this.cards ? `${player.name}：${value}の札は、ゴールにちょうどではないので動けない` : `${player.name}：${value}が出たが、ちょうどの目ではないので動けない`);
            this.finishTurn();
            return;
        }
        this.emit({ type: 'move', seat, from, to: move.to, path: move.path, kind: move.kind });
        if (move.kind === 'goal') {
            this.log(`${player.name}：${got}、ゴール！`);
            this.endGame(seat);
            return;
        }
        this.log(move.kind === 'bounce'
            ? `${player.name}：${got}、ゴールを越えた分だけ戻った（${this.cellName(move.to)}）`
            : `${player.name}：${got}、${this.cellName(move.to)}へ`);
        this.landOn(seat, move.to);
    }

    // { type: 'choose', index: 0 | 1 }：選ぶマスで、どちらかの項目を選ぶ
    choose(seat, command) {
        if (this.phase !== 'choose' || !this.pending) return this.fail('今は選べません');
        const fx = this.pendingFx();
        if (!Number.isInteger(command.index) || command.index < 0 || command.index >= fx.options.length) return this.fail('選ぶ項目が正しくありません');
        const player = this.players[seat];
        const at = this.pending.at;
        const option = fx.options[command.index];
        this.pending = null;
        this.phase = 'roll';
        this.emit({ type: 'chose', seat, at, index: command.index, label: option.label });
        this.log(`${player.name}：「${option.label}」を選んだ`);
        this.applyOutcome(seat, at, option, 'choice');
        this.finishTurn();
        return { type: 'choose', index: command.index };
    }

    // ---- 進行 ----

    // サイコロで止まったマスの効果を起こす
    landOn(seat, at) {
        const fx = this.board.cells[at].fx;
        if (!fx) {
            this.finishTurn();
            return;
        }
        this.emit({ type: 'effect', seat, at, fxType: fx.type, text: describeFx(fx) });
        if (fx.type === 'choice') {
            this.phase = 'choose';
            this.pending = { at };
            this.log(`${this.players[seat].name}：${fx.say}、2つから選ぶ`);
            return;
        }
        this.log(`${this.players[seat].name}：${fx.say}、${describeFx(fx)}`);
        this.applyOutcome(seat, at, fx, fx.type);
        this.finishTurn();
    }

    // 効果（または選んだ項目）を起こす：動く・休み・もう1回
    applyOutcome(seat, at, opt, kind) {
        const player = this.players[seat];
        const outcome = outcomeOf(this.board, at, opt);
        if (outcome.to !== at) {
            player.pos = outcome.to;
            this.emit({ type: 'jump', seat, from: at, to: outcome.to, kind });
        }
        if (outcome.skip > 0) {
            player.skip += outcome.skip;
            this.emit({ type: 'rest', seat, count: outcome.skip });
        }
        if (outcome.again) {
            this.again = true;
            this.emit({ type: 'again', seat });
        }
    }

    // 効果まで終わったら、「もう1回振る」なら同じ人、そうでなければ次の人
    finishTurn() {
        if (this.phase === 'end' || this.phase === 'choose') return;
        if (this.again) {
            this.again = false;
            this.phase = 'roll';
            return;
        }
        this.endTurn();
    }

    endTurn() {
        this.phase = 'roll';
        this.again = false;
        let next = this.turn;
        for (let guard = 0; guard < 100; guard++) {
            next = (next + 1) % this.players.length;
            if (next === this.firstSeat) this.round++;
            const p = this.players[next];
            if (p.skip > 0) {
                p.skip -= 1;
                this.emit({ type: 'skipped', seat: next });
                this.log(`${p.name}：1回休み`);
                continue;
            }
            break;
        }
        this.turn = next;
        this.players[next].turns++;
        this.rolled = null;
        this.emit({ type: 'turn', seat: next, round: this.round });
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
        this.pending = null;
        this.emit({ type: 'end', winners: [winner], results: this.results() });
        this.log(`${this.players[winner].name}の勝ちです（${this.players[winner].turns}手番）`);
    }

    // ---- 道具 ----

    cellName(index) {
        return this.board.cells[index].name;
    }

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
