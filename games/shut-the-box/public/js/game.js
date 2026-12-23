/**
 * シャット・ザ・ボックス（Shut the Box）のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（出目はシードから決まる）
 *
 * ルール（伝統的な酒場のゲームのルール）
 * - 2〜4人。1〜9の札が並んだ箱を使う。手番ごとに、札はすべて起こした（開いた）状態から始める
 * - 手番：サイコロ2個を振り、出た目の合計と同じになるように、起きている札を1枚以上選んで伏せる
 *   （合計8なら「8」・「1と7」・「2と6」・「3と5」・「1と2と5」・「1と3と4」のどれか。1枚の札を、複数の札の合計として使うことはできない）
 *   伏せたら、また振る。これを、合計になる札の組み合わせが作れなくなるまで続ける
 * - 7・8・9の札がすべて伏せてあるときは、サイコロを1個だけ振ってもよい（2個のままでもよい）
 * - 作れなくなったら手番の終わり。起きたままの札の数字の合計が、その手番の点数（低いほどよい）
 * - 9枚すべてを伏せたら（箱を閉じたら）、その手番は0点
 * - これを全員が1回ずつ行うのを1ラウンドとして、ラウンドの数だけ繰り返す（初期は3ラウンド）。点数の合計が一番低い人の勝ち。同点なら、その全員で勝ちを分け合う
 *
 * 公式ルールにないので、次のように決めた
 * - 札の数字をつなげて読む遊び方（4と5の札が残ったら45点）もあるが、ここでは足し算の合計にする
 * - 箱を閉じても、その場で勝ちにはせず、その手番を0点として続ける（複数ラウンドで合計を競うため）
 * - 手番は席の順（席0から。オンラインは、始める席を対局ごとにくじで決める。options.firstSeat）
 */

import { createSeed, createRandom } from './random.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const DEFAULT_ROUNDS = 3;
export const MAX_ROUNDS = 9;
export const TILES = [1, 2, 3, 4, 5, 6, 7, 8, 9];
const MAX_LOGS = 200;
const MAX_EVENTS = 200;

// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { roll: ['dice'], shut: ['tiles'] };

const sum = (list) => list.reduce((s, n) => s + n, 0);

// 起きている札（昇順の配列）の中で、合計が total になる組み合わせをすべて返す（それぞれ昇順。順番は決まっている）
export function combosFor(open, total) {
    const result = [];
    (function pick(index, left, chosen) {
        if (left === 0) {
            result.push([...chosen]);
            return;
        }
        for (let i = index; i < open.length; i++) {
            if (open[i] > left) break;
            chosen.push(open[i]);
            pick(i + 1, left - open[i], chosen);
            chosen.pop();
        }
    })(0, total, []);
    return result;
}

// 7・8・9がすべて伏せてあれば、サイコロを1個にできる
export const canRollOne = (open) => !open.some(t => t >= 7);

// 起きたままの札の点数
export const penaltyOf = (open) => sum(open);

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, rounds }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        const rounds = Number.isInteger(options.rounds) && options.rounds >= 1 && options.rounds <= MAX_ROUNDS ? options.rounds : DEFAULT_ROUNDS;
        this.options = { seed, rounds };
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU,
            scores: [] // ラウンドごとの点数
        }));
        this.rounds = rounds;
        // 最初に動く席（options.firstSeat。既定は席0で、記録に入れない）。オンラインの部屋は対局ごとに引き直す
        this.firstSeat = Number.isInteger(options.firstSeat) && options.firstSeat > 0 && options.firstSeat < players.length ? options.firstSeat : 0;
        if (this.firstSeat) this.options.firstSeat = this.firstSeat;
        this.turn = this.firstSeat;
        this.round = 1;
        this.open = [...TILES];  // 手番の人の、起きている札
        this.dice = [];          // 今の手番で最後に振った目（まだ振っていなければ空）
        this.phase = 'roll';     // roll：振る / pick：札を選んで伏せる / end：終わり
        this.lastTurn = null;    // 直前に終わった手番：{ seat, round, dice, open, score, perfect }
        this.winners = [];
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;     // 上限で前から捨てた行の数
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
        this.emit({ type: 'turn', seat: this.turn, round: this.round });
    }

    isOver() {
        return this.phase === 'end';
    }

    // 今操作が必要な人
    actors() {
        return this.phase === 'end' ? [] : [this.turn];
    }

    total() {
        return sum(this.dice);
    }

    // 振った目で伏せられる札の組み合わせ（pick のとき）
    combos() {
        return this.phase === 'pick' ? combosFor(this.open, this.total()) : [];
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    // 断る操作は状態を変えない（判定をすべて先に行い、受け付けが決まってから変える）
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[playerId]) return this.fail('参加していません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        const handler = { roll: this.roll, shut: this.shut }[command.type];
        if (!handler || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (playerId !== this.turn) return this.fail('あなたの番ではありません');
        const recorded = handler.call(this, playerId, command);
        if (!recorded) return false;
        this.commands.push({ playerId, command: recorded });
        return true;
    }

    // { type: 'roll', dice: 1 | 2 }：サイコロを振る。1個にできるのは、7・8・9がすべて伏せてあるとき
    roll(seat, command) {
        if (this.phase !== 'roll') return this.fail('先に札を選んで伏せてください');
        const count = command.dice;
        if (count !== 1 && count !== 2) return this.fail('サイコロの数が正しくありません');
        if (count === 1 && !canRollOne(this.open)) return this.fail('サイコロを1個にできるのは、7・8・9がすべて伏せてあるときだけです');
        this.dice = Array.from({ length: count }, () => 1 + Math.floor(this.random() * 6));
        const total = this.total();
        const combos = combosFor(this.open, total);
        const player = this.players[seat];
        this.emit({ type: 'roll', seat, dice: [...this.dice], total, movable: combos.length > 0 });
        if (combos.length === 0) {
            this.log(`${player.name}：${this.dice.join('＋')}＝${total}。伏せられる札がありません`);
            this.endTurn(seat);
        } else {
            this.phase = 'pick';
            this.log(`${player.name}：${this.dice.join('＋')}＝${total}`);
        }
        return { type: 'roll', dice: count };
    }

    // { type: 'shut', tiles: [札の数字…] }：合計が出た目と同じになる札を伏せる
    shut(seat, command) {
        if (this.phase !== 'pick') return this.fail('先にサイコロを振ってください');
        const tiles = command.tiles;
        if (!Array.isArray(tiles) || tiles.length === 0 || !tiles.every(t => Number.isInteger(t))) return this.fail('札の指定が正しくありません');
        if (new Set(tiles).size !== tiles.length) return this.fail('同じ札を2回選べません');
        if (!tiles.every(t => this.open.includes(t))) return this.fail('伏せてある札は選べません');
        const total = this.total();
        if (sum(tiles) !== total) return this.fail(`札の合計を${total}にしてください`);
        const sorted = [...tiles].sort((a, b) => a - b);
        this.open = this.open.filter(t => !sorted.includes(t));
        this.emit({ type: 'shut', seat, tiles: sorted });
        this.log(`${this.players[seat].name}：${sorted.join('・')}を伏せました`);
        if (this.open.length === 0) this.endTurn(seat);
        else this.phase = 'roll';
        return { type: 'shut', tiles: sorted };
    }

    // ---- 進行 ----

    // 手番を終えて点数を書き、次の人の番にする
    endTurn(seat) {
        const player = this.players[seat];
        const score = penaltyOf(this.open);
        const perfect = this.open.length === 0;
        player.scores.push(score);
        this.lastTurn = { seat, round: this.round, dice: [...this.dice], open: [...this.open], score, perfect };
        this.emit({ type: 'turnEnd', seat, round: this.round, score, perfect, open: [...this.open] });
        this.log(perfect
            ? `${player.name}：箱を閉じました（0点）`
            : `${player.name}：残り ${this.open.join('・')} で${score}点`);
        this.nextTurn();
    }

    nextTurn() {
        this.open = [...TILES];
        this.dice = [];
        this.phase = 'roll';
        const next = (this.turn + 1) % this.players.length;
        if (next === this.firstSeat) this.round++;
        if (this.round > this.rounds) {
            this.endGame();
            return;
        }
        this.turn = next;
        this.emit({ type: 'turn', seat: this.turn, round: this.round });
    }

    results() {
        return this.players.map(p => ({ seat: p.id, scores: [...p.scores], total: sum(p.scores) }));
    }

    endGame() {
        this.phase = 'end';
        this.round = this.rounds;
        const results = this.results();
        const best = Math.min(...results.map(r => r.total));
        this.winners = results.filter(r => r.total === best).map(r => r.seat);
        this.emit({ type: 'end', winners: [...this.winners], results });
        this.log(`${this.winners.map(id => this.players[id].name).join('と')}の勝ちです（${best}点）`);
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
