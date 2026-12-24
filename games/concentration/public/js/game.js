/**
 * 神経衰弱（Concentration）のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（並べ方はシードから決まる）
 *
 * カードは「ランク＋スート」の2文字（例：'AS'・'TD'・'KH'）。T は10。ジョーカーは 'X1'・'X2'
 * 場の位置は 0 から順の番号で、取られても詰めない（位置を覚える遊びなので）
 *
 * ルール
 * - 1〜4人。カードをすべて伏せて並べる。枚数は 24枚（A〜6）・40枚（A〜10）・52枚・54枚（ジョーカー2枚入り）
 * - 手番の人は2枚めくる。同じ数字なら2枚とも取り、もう1回めくる。違えば伏せて、次の人の番
 * - スートと色は問わない（数字が同じならそろう）。ジョーカーはジョーカーどうしでそろう
 * - すべて取られたら終わり。取った組の数が一番多い人の勝ち（同数なら、その全員の勝ち）
 * - 1人のときは、2枚めくった回数（手数）を数える（タイムは画面が計る）
 *
 * 「3枚そろえる」（triple）
 * - 同じ数字の3枚をめくると取れる。違う数字が出た時点で（2枚目でも）、伏せて次の人の番
 * - 各数字は3枚（♠♥♦）。枚数の設定 24・40・52・54 は、24（A〜8）・30（A〜10）・39（A〜K）・39 枚になる
 *
 * 「4枚そろえ」（quad）
 * - 同じ数字の4枚（4つのマーク）をめくると取れる。違う数字が出た時点で伏せる。ジョーカーは入らない（54枚は52枚になる）
 *
 * 「入れ替え」（swap）
 * - 3手ごとに、伏せた札2枚の場所が入れ替わる。どこが入れ替わったかは全員に見せる（中身は見せない）
 *
 * 決めたこと
 * - 最初の手番は、シードから決める
 * - 入れ替わる2枚は、シードと手数から決める（記録には残らず、再現すると同じになる）
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const MIN_PLAYERS = 1;
export const MAX_PLAYERS = 4;
export const COUNTS = [24, 40, 52, 54];
export const DEFAULT_COUNT = 52;
export const SUITS = ['S', 'H', 'D', 'C'];
export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K'];
export const JOKERS = ['X1', 'X2'];
export const SWAP_EVERY = 3;  // 「入れ替え」は、この手数ごと
const MAX_LOGS = 60;
// 画面に見せる出来事は、直近の分だけ持つ（前にめくられた札を、あとから読み返せないように）
const MAX_EVENTS = 12;
// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { flip: ['index'] };

export const rankOf = (card) => card[0];
export const suitOf = (card) => card[1];
export const isJoker = (card) => card[0] === 'X';
export const sameRank = (a, b) => rankOf(a) === rankOf(b);
export const normalizeCount = (count) => (COUNTS.includes(Number(count)) ? Number(count) : DEFAULT_COUNT);

// 「3枚そろえる」のときの、枚数の設定ごとの札の数（3で割り切れる組）
export const TRIPLE_COUNTS = { 24: 24, 40: 30, 52: 39, 54: 39 };

// 枚数ごとの山。24枚は A〜6、40枚は A〜10、52枚は全部、54枚はジョーカー2枚を足す
export function deckFor(count, triple = false, quad = false) {
    if (quad) return deckFor(count === 54 ? 52 : count);
    if (triple) {
        const ranks = RANKS.slice(0, TRIPLE_COUNTS[count] / 3);
        return ranks.flatMap(rank => SUITS.slice(0, 3).map(suit => rank + suit));
    }
    const ranks = RANKS.slice(0, count === 24 ? 6 : count === 40 ? 10 : RANKS.length);
    const deck = ranks.flatMap(rank => SUITS.map(suit => rank + suit));
    return count === 54 ? [...deck, ...JOKERS] : deck;
}

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, count, triple, quad, swap }（どれもない古い保存は、2枚ずつ・入れ替えなし）
    constructor(players, options = {}) {
        if (!Array.isArray(players) || players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) {
            throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        }
        const seed = (options.seed ?? createSeed()) >>> 0;
        const count = normalizeCount(options.count);
        const quad = !!options.quad;
        const triple = !quad && !!options.triple;
        const swap = !!options.swap;
        this.options = { seed, count, ...(triple && { triple }), ...(quad && { quad }), ...(swap && { swap }) };
        this.size = quad ? 4 : triple ? 3 : 2;  // そろえる枚数
        const random = createRandom(seed);
        this.cards = shuffle(deckFor(count, triple, quad), random); // 伏せた札の中身（ビューには出さない）
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU,
            pairs: 0, cards: []
        }));
        this.origin = this.cards.map((_, i) => i); // 位置ごとの、札がはじめにあった位置（入れ替えても札に付いていく）
        this.taken = this.cards.map(() => null); // 位置ごとの、取った人の席（まだ場にあれば null）
        this.open = [];              // この手番でめくった位置（そろえる枚数になるか、違う数字が出ると、すぐに結果が決まる）
        this.seen = [];              // めくられた位置を順に（CPU の記憶に使う。ビューには出さない）
        this.turn = Math.floor(random() * this.players.length);
        this.turns = 0;              // 結果が決まった回数（手数）
        this.lastMatchTurn = 0;      // 最後にそろった時の手数（CPU が長引きを知る。記録からの再現で同じになる）
        this.phase = 'play';         // play：めくる / end：終わり
        this.winners = [];
        this.commands = [];
        this.logs = [];
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
    }

    isOver() {
        return this.phase === 'end';
    }

    // 今操作が必要な人
    actors() {
        return this.phase === 'play' ? [this.turn] : [];
    }

    // 今めくれる位置
    legalFor(seat) {
        if (this.phase !== 'play' || seat !== this.turn) return [];
        return this.taken.flatMap((by, index) => (by === null && !this.open.includes(index) ? [index] : []));
    }

    remaining() {
        return this.taken.filter(by => by === null).length;
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    // 断る操作は状態を変えない（判定をすべて先に行い、受け付けが決まってから変える）
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[playerId]) return this.fail('参加していません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        if (command.type !== 'flip') return this.fail('今はその操作はできません');
        if (!this.flip(playerId, command)) return false;
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { recorded[key] = command[key]; });
        this.commands.push({ playerId, command: recorded });
        return true;
    }

    // { type: 'flip', index }：手番の人が1枚めくる。そろう枚数になるか、違う数字が出たら、結果を決める
    flip(seat, { index }) {
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        if (!Number.isInteger(index) || index < 0 || index >= this.cards.length) return this.fail('そのカードはありません');
        if (this.taken[index] !== null) return this.fail('もう取られたカードです');
        if (this.open.includes(index)) return this.fail('同じカードはめくれません');
        this.open.push(index);
        this.seen.push(index);
        this.emit({ type: 'flip', seat, index, card: this.cards[index], first: this.open.length === 1 });
        const matched = this.open.every(i => sameRank(this.cards[i], this.cards[this.open[0]]));
        if (this.open.length < 2 || (matched && this.open.length < this.size)) return true;

        const indexes = [...this.open];
        const cards = indexes.map(i => this.cards[i]);
        const player = this.players[seat];
        this.turns++;
        this.open = [];
        if (matched) {
            indexes.forEach(i => { this.taken[i] = seat; });
            player.pairs++;
            this.lastMatchTurn = this.turns;
            player.cards.push(...cards);
            this.emit({ type: 'match', seat, indexes, cards });
            this.log(`${player.name}が ${rankName(cards[0])} をそろえました`);
            if (this.remaining() === 0) this.endGame();
            else this.maybeSwap();
            return true;
        }
        this.turn = (seat + 1) % this.players.length;
        this.emit({ type: 'miss', seat, indexes, cards, next: this.turn });
        this.maybeSwap();
        return true;
    }

    // 3手ごとに、伏せた札2枚を入れ替える。めくられた順の記録（CPU の記憶のもと）も、札に付いて動かす
    maybeSwap() {
        if (!this.options.swap || this.turns % SWAP_EVERY !== 0) return;
        const down = this.taken.flatMap((by, index) => (by === null ? [index] : []));
        if (down.length < 2) return;
        const random = createRandom((this.options.seed ^ Math.imul(this.turns, 0x9E3779B1)) >>> 0);
        const [a, b] = shuffle(down, random).slice(0, 2).sort((x, y) => x - y);
        [this.cards[a], this.cards[b]] = [this.cards[b], this.cards[a]];
        [this.origin[a], this.origin[b]] = [this.origin[b], this.origin[a]];
        this.seen = this.seen.map(i => (i === a ? b : i === b ? a : i));
        this.emit({ type: 'swap', indexes: [a, b] });
        this.log('伏せた札が2枚、入れ替わりました');
    }

    endGame() {
        this.phase = 'end';
        const best = Math.max(...this.players.map(p => p.pairs));
        this.winners = this.players.filter(p => p.pairs === best).map(p => p.id);
        this.emit({ type: 'end', winners: [...this.winners], pairs: this.players.map(p => p.pairs), turns: this.turns });
        this.log(this.players.length === 1
            ? `${this.turns}手でそろえました`
            : `${this.winners.map(id => this.players[id].name).join('と')}の勝ちです`);
    }

    // ---- 道具 ----

    // 全員に見せてよい状態（イベントに付けて、画面がその時点の様子を描けるようにする）。伏せた札の中身は入れない
    publicState() {
        return {
            phase: this.phase,
            count: this.cards.length,
            turn: this.turn,
            turns: this.turns,
            taken: [...this.taken],
            open: this.open.map(index => ({ index, card: this.cards[index] })),
            players: this.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU, pairs: p.pairs, cards: [...p.cards] }))
        };
    }

    emit(event) {
        this.events.push({ seq: ++this.eventSeq, ...event, state: this.publicState() });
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

    // 保存するのは、参加者・設定・操作の記録だけ
    persist() {
        return {
            players: this.players.map(p => ({ name: p.name, isCPU: p.isCPU })),
            options: { ...this.options },
            commands: this.commands.map(c => ({ playerId: c.playerId, command: { ...c.command } }))
        };
    }

    // 記録から同じゲームを再現する
    static replay(players, options, commands) {
        const game = new Game(players, options);
        for (const { playerId, command } of commands) {
            if (!game.applyCommand(playerId, command)) throw new Error(`記録を再現できません：${game.lastError}`);
        }
        return game;
    }
}

// ログに書く数字の名前
export function rankName(card) {
    if (isJoker(card)) return 'ジョーカー';
    return rankOf(card) === 'T' ? '10' : rankOf(card);
}
