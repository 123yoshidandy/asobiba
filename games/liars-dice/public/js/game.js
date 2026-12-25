/**
 * ライアーズダイスの進行（2〜5人）
 * DOM に依存しない。受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる
 * （最初に始める人と、毎ラウンドのサイコロの目はシードから決まる）
 *
 * ルール
 * - 各自、サイコロ5個を持つ。ラウンドの始めに全員が振り、自分のカップの中で、自分だけが見る
 * - 手番には、「全員のサイコロの中に、◯の目が△個以上ある」と宣言するか、前の人の宣言を疑う（ウソだ）
 *   - 宣言は、前の宣言より、個数が多いか、同じ個数で目が大きい（1 < 2 < … < 6）。個数は、場にあるサイコロの数まで
 *   - 最初の人は疑えない（宣言から始める）
 * - 疑ったら、全員のカップを開けて数える。宣言の目が△個以上あれば、疑った人が、足りなければ宣言した人が、サイコロを1個失う
 *   - 1の目をワイルドにする（options.wild。既定はする）と、1は、どの目としても数える（1の宣言は、1だけを数える）
 * - ぴったり（options.spot。既定はなし）：手番の人は、直前の宣言の個数が「ちょうど」だと指摘できる。開けて数え、
 *   ちょうどなら指摘した人のサイコロが1個戻り（5個より増えない）、違えば指摘した人が1個失う。次のラウンドは指摘した人から
 * - サイコロがなくなった人は脱落。最後の1人が勝ち
 * - 次のラウンドは、サイコロを失った人から（脱落したら、その次の人から）
 */

import { createSeed, createRandom } from './random.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 5;
export const DICE_EACH = 5;
export const FACES = 6;
export const COMMAND_FIELDS = { bid: ['count', 'face'], doubt: [], spot: [] };
const MAX_LOGS = 400;
const MAX_EVENTS = 150;

// 宣言の大小：個数、同じなら目
export const bidRank = (bid) => bid.count * 10 + bid.face;

// 目 face として数えるサイコロか（ワイルドの1は、1以外の宣言で数える）
export const counts = (die, face, wild) => die === face || (wild && die === 1 && face !== 1);

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, wild, spot }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed, wild: options.wild !== false, ...(options.spot === true && { spot: true }) };
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU,
            dice: [],        // 振ったサイコロ（見えるのは本人だけ）。枚数は公開
            count: DICE_EACH, // 持っているサイコロの数
            out: false,
            lost: 0,         // 失ったサイコロの数
            outRound: null   // 脱落したラウンド
        }));
        this.round = 0;
        this.start = Math.floor(this.random() * players.length);
        this.winner = null;
        this.commands = [];
        this.logs = [];
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
        this.startRound();
    }

    get wild() {
        return this.options.wild;
    }

    get spot() {
        return this.options.spot === true;
    }

    // ---- 状態 ----

    totalDice() {
        return this.players.reduce((s, p) => s + p.count, 0);
    }

    activeSeats() {
        return this.players.filter(p => !p.out).map(p => p.id);
    }

    nextActive(seat) {
        const n = this.players.length;
        for (let i = 1; i <= n; i++) {
            const s = (seat + i) % n;
            if (!this.players[s].out) return s;
        }
        return null;
    }

    isOver() {
        return this.phase === 'end';
    }

    actors() {
        return this.phase === 'end' ? [] : [this.current];
    }

    // 今の宣言より大きい宣言か（宣言がなければ、1〜場のサイコロの数・1〜6 なら何でも）
    isValidBid(bid) {
        if (!bid || !Number.isInteger(bid.count) || !Number.isInteger(bid.face)) return false;
        if (bid.face < 1 || bid.face > FACES || bid.count < 1 || bid.count > this.totalDice()) return false;
        return !this.bid || bidRank(bid) > bidRank(this.bid);
    }

    // 目 face に当たるサイコロの数（seat の分）
    matchesOf(seat, face) {
        return this.players[seat].dice.filter(d => counts(d, face, this.wild)).length;
    }

    // ---- ラウンド ----

    startRound() {
        this.round++;
        for (const p of this.players) {
            p.dice = p.out ? [] : Array.from({ length: p.count }, () => 1 + Math.floor(this.random() * FACES)).sort((a, b) => a - b);
        }
        this.phase = 'bid';
        this.current = this.players[this.start].out ? this.nextActive(this.start) : this.start;
        this.bid = null;
        this.bids = [];
        this.emit({ type: 'round', round: this.round, start: this.current });
        this.log(`第${this.round}ラウンド：全員がサイコロを振りました（${this.players[this.current].name}から）`);
    }

    // ---- 操作 ----

    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!Number.isInteger(playerId) || !this.players[playerId]) return this.fail('席が正しくありません');
        if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('操作が正しくありません');
        if (!this.actors().includes(playerId)) return this.fail('あなたの番ではありません');
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(k => { if (command[k] !== undefined) recorded[k] = command[k]; });
        const handler = { bid: this.bidCommand, doubt: this.doubt, spot: this.spotOn }[command.type];
        if (!handler.call(this, playerId, recorded)) return false;
        this.commands.push({ playerId, command: recorded });
        return true;
    }

    // { type: 'bid', count, face }：宣言する（最初の宣言か、前の宣言より大きい宣言）
    bidCommand(seat, { count, face }) {
        if (!Number.isInteger(count) || !Number.isInteger(face) || face < 1 || face > FACES) return this.fail('個数と目を選んでください');
        if (count < 1 || count > this.totalDice()) return this.fail(`個数は1〜${this.totalDice()}です`);
        if (!this.isValidBid({ count, face })) return this.fail('前の宣言より、個数を増やすか、同じ個数で大きい目にしてください');
        this.bid = { seat, count, face };
        this.bids.push({ seat, count, face });
        this.emit({ type: 'bid', seat, count, face });
        this.log(`${this.players[seat].name}：${face}の目が${count}個以上`);
        this.current = this.nextActive(seat);
        return true;
    }

    // { type: 'doubt' }：前の宣言を疑う。全員のカップを開けて数え、サイコロを1個失う人が決まる
    doubt(seat) {
        if (!this.bid) return this.fail('最初の人は疑えません。宣言してください');
        const { count, face, seat: bidder } = this.bid;
        const dice = this.players.map(p => [...p.dice]);
        const matches = this.players.map(p => p.dice.filter(d => counts(d, face, this.wild)).length);
        const total = matches.reduce((s, n) => s + n, 0);
        const bidTrue = total >= count;
        const loser = bidTrue ? seat : bidder;
        this.emit({ type: 'doubt', seat, bidder, count, face });
        this.emit({ type: 'reveal', challenger: seat, bidder, count, face, wild: this.wild, dice, matches, total, bidTrue, loser });
        this.log(`${this.players[seat].name}が「ウソだ！」：${face}の目は全部で${total}個（宣言は${count}個以上）`);
        this.log(`${this.players[loser].name}がサイコロを1個失います`);
        this.loseDie(loser);
        return true;
    }

    // { type: 'spot' }：直前の宣言の個数がちょうどだと指摘する（options.spot のときだけ）
    spotOn(seat) {
        if (!this.spot) return this.fail('このゲームに「ぴったり」はありません');
        if (!this.bid) return this.fail('最初の人は指摘できません。宣言してください');
        const { count, face, seat: bidder } = this.bid;
        const dice = this.players.map(p => [...p.dice]);
        const matches = this.players.map(p => p.dice.filter(d => counts(d, face, this.wild)).length);
        const total = matches.reduce((s, n) => s + n, 0);
        const exact = total === count;
        const me = this.players[seat];
        const gained = exact && me.count < DICE_EACH;
        this.emit({ type: 'spot', seat, bidder, count, face });
        this.emit({ type: 'reveal', spot: true, challenger: seat, bidder, count, face, wild: this.wild, dice, matches, total, bidTrue: total >= count, exact, gained, loser: exact ? null : seat });
        this.log(`${me.name}が「ぴったり！」：${face}の目は全部で${total}個（宣言は${count}個以上）`);
        if (!exact) {
            this.log(`${me.name}がサイコロを1個失います`);
            this.loseDie(seat);
            return true;
        }
        if (gained) {
            me.count++;
            this.emit({ type: 'gain', seat, remaining: me.count });
            this.log(`${me.name}がサイコロを1個取り戻します`);
        } else this.log(`${me.name}は${DICE_EACH}個持っているので、サイコロは増えません`);
        this.start = seat;
        this.startRound();
        return true;
    }

    loseDie(seat) {
        const p = this.players[seat];
        p.count--;
        p.lost++;
        this.emit({ type: 'lost', seat, remaining: p.count });
        if (p.count === 0) {
            p.out = true;
            p.outRound = this.round;
            this.emit({ type: 'out', seat });
            this.log(`${p.name}はサイコロがなくなり、脱落しました`);
        }
        const active = this.activeSeats();
        if (active.length === 1) return this.finish(active[0]);
        this.start = p.out ? this.nextActive(seat) : seat;
        this.startRound();
    }

    finish(seat) {
        this.winner = seat;
        this.phase = 'end';
        this.current = null;
        this.bid = null;
        this.bids = [];
        for (const p of this.players) p.dice = [];
        this.emit({ type: 'end', winner: seat });
        this.log(`${this.players[seat].name}の勝ちです`);
    }

    // ---- 道具 ----

    emit(event) {
        this.events.push({ seq: ++this.eventSeq, ...event });
        if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS);
    }

    log(text) {
        this.logs.push(text);
        if (this.logs.length > MAX_LOGS) this.logs.splice(0, this.logs.length - MAX_LOGS);
    }

    fail(message) {
        this.lastError = message;
        return false;
    }

    persist() {
        return {
            players: this.players.map(p => ({ name: p.name, isCPU: p.isCPU })),
            options: { ...this.options },
            commands: structuredClone(this.commands)
        };
    }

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
