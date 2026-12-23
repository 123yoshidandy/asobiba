/**
 * ゴフスピール（ギフト・オブ・ゴフスピ）のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（賞品の並びはシードから決まる）
 *
 * 札は 1〜13（A=1・J=11・Q=12・K=13）の数。席ごとにスートが決まっていて、各自が自分のスートの13枚を持つ
 * 賞品は、別のスートの13枚（1〜13）を切って伏せたもの。点数は札の数と同じ
 * 席は 0 から。人数は 2〜4 人
 *
 * ルール
 * - 賞品を1枚めくる。全員が、手札から1枚を伏せて同時に出す。全員が出し終えたら、いっせいに開く
 * - いちばん大きい札を出した人が、賞品の点を得る（出した札の数は点に関係しない。大きさを比べるだけ）
 * - いちばん大きい札が2人以上で重なったら、だれも得ない。賞品は次の賞品にまとめて、次に勝った人が両方をもらう（持ち越し）
 * - 出した札は戻らない。13回で全員の手札がなくなり、合計点が高い人の勝ち（同点は引き分け）
 * - 最後の賞品まで持ち越したぶんは、だれの得点にもならない
 *
 * 細かい所は、次のように決めた
 * - 重なるのは「いちばん大きい札」だけ。それ以外の札が重なっても、勝敗に関係しない（3〜4人でも同じ）
 * - 手札は、開くまで公開しない。「出した札」は開いたあとに手札から外す（伏せている札も、本人以外には手札にあるものとして見える）
 * - 賞品の並びは隠す。めくった賞品と、まだ出ていない賞品の値（並びなし）は、ビューに入れる
 * - 勝ち（winners）は、合計点が最も高い人（同点は複数）
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const ROUNDS = 13;
export const SUITS = ['S', 'H', 'D', 'C'];   // 席ごとのスート（席 0 から順に）
export const CARDS = Array.from({ length: ROUNDS }, (_, i) => i + 1);
const MAX_LOGS = 400;
// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { bid: ['card'] };

export const suitOfSeat = (seat) => SUITS[seat % SUITS.length];
// 札の表示（A・2〜10・J・Q・K）
export const labelOf = (value) => ({ 1: 'A', 11: 'J', 12: 'Q', 13: 'K' }[value] ?? String(value));

export default class Game {
    // players: [{ name, isCPU }]（2〜4人）、options: { seed, cpuLevel }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed };
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU,
            hand: [...CARDS],   // まだ開いていない札（伏せて出している札を含む）
            bid: null,          // 今のラウンドで伏せて出した札
            score: 0,
            wins: 0             // 賞品を取った回数
        }));
        this.phase = 'play';            // play：出す / end：終わり
        this.prizes = shuffle([...CARDS], this.random);   // 賞品の並び（めくるのは先頭から）
        this.round = 0;                 // 今のラウンド（0 から）。今の賞品は prizes[round]
        this.pot = 0;                   // 持ち越している点（今の賞品は含まない）
        this.carried = 0;               // 持ち越している賞品の枚数
        this.history = [];              // 開いたラウンドの記録 { round, prize, stake, bids, winner, gained }
        this.winners = [];
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;     // 上限で前から捨てた行の数
        this.lastError = null;
        this.log(`${this.players.length}人で始めます（賞品は13枚）`);
    }

    isOver() {
        return this.phase === 'end';
    }

    // 今のラウンドの賞品（終わったあとは null）
    prize() {
        return this.phase === 'play' ? this.prizes[this.round] : null;
    }

    // いま賭ける点（持ち越しを含む）
    stake() {
        return this.phase === 'play' ? this.pot + this.prizes[this.round] : 0;
    }

    // まだ札を出していない人（同時に出すので、全員が並ぶ）
    actors() {
        return this.phase === 'play' ? this.players.filter(p => p.bid === null).map(p => p.id) : [];
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    // 断る操作は状態を変えない（判定をすべて先に行い、受け付けが決まってから変える）
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        const player = this.players[playerId];
        if (!player) return this.fail('参加していません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        if (!Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (player.bid !== null) return this.fail('もう札を出しています');
        if (!player.hand.includes(command.card)) return this.fail('その札は出せません');
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { recorded[key] = command[key] ?? null; });
        this.commands.push({ playerId, command: recorded });
        player.bid = command.card;
        if (this.players.every(p => p.bid !== null)) this.resolve();
        return true;
    }

    // ---- 進行 ----

    // 全員が出し終えた：開いて、勝者を決める
    resolve() {
        const prize = this.prizes[this.round];
        const stake = this.pot + prize;
        const bids = this.players.map(p => p.bid);
        const top = Math.max(...bids);
        const holders = this.players.filter(p => p.bid === top);
        const winner = holders.length === 1 ? holders[0].id : null;
        let gained = 0;
        if (winner !== null) {
            gained = stake;
            this.players[winner].score += gained;
            this.players[winner].wins++;
            this.pot = 0;
            this.carried = 0;
        } else {
            this.pot = stake;
            this.carried++;
        }
        const record = { round: this.round, prize, stake, bids, winner, gained };
        this.history.push(record);
        this.log(this.logText(record));
        this.players.forEach(p => {
            p.hand = p.hand.filter(card => card !== p.bid);
            p.bid = null;
        });
        this.round++;
        if (this.round >= ROUNDS) this.endGame();
    }

    logText(record) {
        const head = `${record.round + 1}枚目　賞品 ${labelOf(record.prize)}${record.stake > record.prize ? `（持ち越し込み ${record.stake}点）` : ''}`;
        const bids = this.players.map((p, i) => `${p.name} ${labelOf(record.bids[i])}`).join('　');
        if (record.winner === null) return `${head}　${bids}　同じ札で重なり、持ち越し`;
        return `${head}　${bids}　${this.players[record.winner].name}が ${record.gained}点`;
    }

    endGame() {
        this.phase = 'end';
        const top = Math.max(...this.players.map(p => p.score));
        this.winners = this.players.filter(p => p.score === top).map(p => p.id);
        const names = this.winners.map(id => this.players[id].name).join('・');
        const lost = this.pot > 0 ? `持ち越しの ${this.pot}点は、だれにも入りません。` : '';
        this.log(`${lost}${this.winners.length > 1 ? (this.winners.length === this.players.length ? `引き分け（${names}）` : `${names}が同点で1位`) : `${names}の勝ち`}`);
    }

    // ---- 道具 ----

    // 順位：得点の順。同じなら同じ順位
    ranking() {
        const order = [...this.players].sort((a, b) => b.score - a.score || a.id - b.id);
        const places = [];
        order.forEach((p, i) => {
            const same = i > 0 && order[i - 1].score === p.score;
            places.push({ id: p.id, place: same ? places[i - 1].place : i + 1 });
        });
        return places;
    }

    // まだめくっていない賞品の値（並びは入れない。大きい順）。今の賞品も、まだ開いていないので含める
    unseenPrizes() {
        const seen = new Set(this.history.map(r => r.prize));
        return CARDS.filter(v => !seen.has(v)).sort((a, b) => b - a);
    }

    // 全員に見せてよい状態。伏せて出している札の中身は入れない（出したかどうかだけ）
    publicState() {
        return {
            phase: this.phase,
            round: this.round,
            rounds: ROUNDS,
            prize: this.prize(),
            pot: this.pot,
            carried: this.carried,
            stake: this.stake(),
            unseen: this.unseenPrizes(),
            history: this.history.map(r => ({ ...r, bids: [...r.bids] })),
            winners: [...this.winners],
            places: this.phase === 'end' ? this.ranking() : [],
            players: this.players.map(p => ({
                id: p.id, name: p.name, isCPU: p.isCPU, score: p.score, wins: p.wins,
                hand: [...p.hand], decided: p.bid !== null
            }))
        };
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
