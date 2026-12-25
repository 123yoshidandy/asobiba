/**
 * フレンチタロットのゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方はシードから決まる）
 *
 * 席は番の順に 0→1→2→3（画面では反時計回り）。親の次の人から競り、最初の1枚も親の次の人が出す
 * 流れ：bid（競り。1人1回）→ discard（プチ・ガルドは場の6枚を取り、6枚を伏せる）→ play → 次の配り … → end
 */

import { createSeed, createRandom, shuffle } from './random.js';
import {
    PLAYER_CHOICES, HAND_SIZES, CHIEN_SIZE, DECK, BIDS, BID_NAMES, EXCUSE, CHELEM, POIGNEE_POINTS,
    isTrump, cardText, tallyTricks, petitAtEnd, sortCards, ledSuit, winningPlay, legalCards, validDiscard,
    poigneeLevel, poigneeCards, isPetitSec, handScore
} from './rules.js';

export const FIRST_DEALER = 0;
export const CYCLE_CHOICES = [1, 2, 3];   // 何周するか（1周は、全員が1回ずつ親）
export const DEFAULT_CYCLES = 1;
const MAX_LOGS = 300;
const MAX_EVENTS = 48;
export const COMMAND_FIELDS = { pass: [], bid: ['bid'], discard: ['cards', 'chelem'], poignee: [], play: ['card'] };

export const normalizeCycles = (value) => (CYCLE_CHOICES.includes(Number(value)) ? Number(value) : DEFAULT_CYCLES);
export const normalizePlayers = (value) => (PLAYER_CHOICES.includes(Number(value)) ? Number(value) : PLAYER_CHOICES[0]);

export default class Game {
    // players: [{ name, isCPU, cpuLevel }]、options: { seed, cycles }
    constructor(players, options = {}) {
        if (!PLAYER_CHOICES.includes(players.length)) throw new Error('人数は3人か4人です');
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { ...options, seed, cycles: normalizeCycles(options.cycles) };
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, cpuLevel: p.cpuLevel ?? null, hand: [], score: 0
        }));
        this.deals = this.options.cycles * players.length;
        this.round = 1;      // 何回目の勝負か（流れた配りは数えない）
        this.dealCount = 0;  // 配った回数
        this.winners = [];
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
        this.lastHand = null;
        this.deal();
    }

    isOver() {
        return this.phase === 'end';
    }

    actors() {
        return this.phase === 'end' ? [] : [this.turn];
    }

    next(seat) {
        return (seat + 1) % this.players.length;
    }

    legalFor(seat) {
        if (this.phase !== 'play' || seat !== this.turn) return [];
        return legalCards(this.players[seat].hand, this.trick);
    }

    // この番に、ポワニエを見せられるか（自分の最初の1枚を出す前）
    canPoignee(seat) {
        return this.phase === 'play' && seat === this.turn && this.tricksDone.length === 0
            && !this.poignees.some(p => p.seat === seat) && poigneeLevel(this.players[seat].hand, this.players.length) >= 0;
    }

    applyCommand(seat, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[seat]) return this.fail('参加していません');
        if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        const table = { bid: ['pass', 'bid'], discard: ['discard'], play: ['play', 'poignee'] }[this.phase];
        if (!table.includes(command.type)) return this.fail('今はその操作はできません');
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { recorded[key] = structuredClone(command[key] ?? null); });
        if (command.type === 'poignee') return this.doPoignee(seat, recorded);
        if (this.phase === 'bid') return this.doBid(seat, recorded);
        return this.phase === 'discard' ? this.doDiscard(seat, recorded) : this.doPlay(seat, recorded);
    }

    // 受け付けが決まったら、進める前に記録する
    record(seat, command) {
        this.commands.push({ playerId: seat, command });
    }

    // ---- 配りと競り ----

    deal() {
        const n = this.players.length;
        this.dealer = (FIRST_DEALER + this.dealCount) % n;
        this.dealCount++;
        let deck;
        do {
            deck = shuffle([...DECK], this.random);
            this.players.forEach(p => { p.hand = sortCards(deck.splice(0, HAND_SIZES[n])); });
        } while (this.players.some(p => isPetitSec(p.hand)));
        this.chien = sortCards(deck);
        this.discards = [];
        this.added = [];
        this.bids = [];
        this.contract = null;
        this.chelem = false;
        this.poignees = [];
        this.trick = [];
        this.tricksDone = [];
        this.phase = 'bid';
        this.turn = this.next(this.dealer);
        this.log(`第${this.round}回：親は${this.players[this.dealer].name}`);
        this.emit({ type: 'deal', round: this.round, dealer: this.dealer });
    }

    doBid(seat, command) {
        const name = this.players[seat].name;
        let bid = null;
        if (command.type === 'bid') {
            bid = command.bid;
            if (!BIDS.includes(bid)) return this.fail('宣言が正しくありません');
            if (this.contract && BIDS.indexOf(bid) <= BIDS.indexOf(this.contract.bid)) return this.fail('今の宣言より高い宣言が必要です');
        }
        this.record(seat, command);
        this.bids.push({ seat, bid });
        if (bid) this.contract = { seat, bid };
        this.log(`${name}：${bid ? BID_NAMES[bid] : 'パス'}`);
        this.emit({ type: 'bid', seat, bid });
        if (this.bids.length < this.players.length && bid !== 'contre') {
            this.turn = this.next(seat);
            return true;
        }
        if (this.contract) return this.takeChien();
        this.log('全員がパスしたので、配り直します');
        this.emit({ type: 'redeal' });
        // 流れてばかりで終わらないときは、そこで打ち切る
        if (this.dealCount >= this.deals * 4) return this.endGame();
        this.deal();
        return true;
    }

    takeChien() {
        const { seat, bid } = this.contract;
        const player = this.players[seat];
        this.log(`${player.name}が ${BID_NAMES[bid]} で競り落としました`);
        if (bid === 'sans' || bid === 'contre') {
            this.startPlay();
            return true;
        }
        const added = [...this.chien];
        this.added = added;
        player.hand = sortCards([...player.hand, ...added]);
        this.chien = [];
        this.phase = 'discard';
        this.turn = seat;
        this.log(`場の6枚：${added.map(cardText).join('、')}`);
        this.emit({ type: 'chien', seat, added });
        return true;
    }

    // { type: 'discard', cards: [6枚], chelem }：chelem は、全部のトリックを取る宣言
    doDiscard(seat, command) {
        const player = this.players[seat];
        const { cards, chelem } = command;
        if (!validDiscard(player.hand, cards)) return this.fail('捨てる札を6枚選んでください（王・1・21・愚者は捨てられません。切り札は、ほかに捨てる札がないときだけです）');
        this.record(seat, command);
        this.discards = [...cards];
        this.chelem = chelem === true;
        player.hand = player.hand.filter(c => !cards.includes(c));
        const trumps = cards.filter(isTrump);
        if (trumps.length > 0) this.log(`${player.name}が切り札を伏せました：${trumps.map(cardText).join('、')}`);
        if (this.chelem) this.log(`${player.name}がシュレム（全部取る）を宣言しました`);
        this.startPlay();
        return true;
    }

    startPlay() {
        this.phase = 'play';
        // 全部取る宣言をした人は、最初に出す
        this.turn = this.chelem ? this.contract.seat : this.next(this.dealer);
        this.emit({ type: 'start', seat: this.contract.seat, shown: this.discards.filter(isTrump), chelem: this.chelem });
    }

    doPoignee(seat, command) {
        if (!this.canPoignee(seat)) return this.fail('今はポワニエを見せられません');
        this.record(seat, command);
        const player = this.players[seat];
        const level = poigneeLevel(player.hand, this.players.length);
        const cards = poigneeCards(player.hand, this.players.length);
        this.poignees.push({ seat, level, cards, points: POIGNEE_POINTS[level] });
        this.log(`${player.name}がポワニエを見せました（切り札${cards.length}枚）`);
        this.emit({ type: 'poignee', seat, cards });
        return true;
    }

    // ---- 出す ----

    doPlay(seat, command) {
        const player = this.players[seat];
        const { card } = command;
        if (!player.hand.includes(card)) return this.fail('持っていない札です');
        if (!legalCards(player.hand, this.trick).includes(card)) return this.fail('その札は出せません');
        this.record(seat, command);
        player.hand.splice(player.hand.indexOf(card), 1);
        this.trick.push({ seat, card });
        this.emit({ type: 'play', seat, card });
        if (this.trick.length < this.players.length) {
            this.turn = this.next(seat);
            return true;
        }
        this.finishTrick();
        return true;
    }

    // 愚者で全部取れる：最後の1枚まで全部取ってきた人が、愚者を最初に出したとき
    excuseWins() {
        const first = this.trick[0];
        if (first.card !== EXCUSE || this.players.some(p => p.hand.length > 0)) return false;
        const attack = first.seat === this.contract.seat;
        return this.tricksDone.every(t => (t.winner === this.contract.seat) === attack);
    }

    finishTrick() {
        const winner = this.excuseWins() ? this.trick[0].seat : winningPlay(this.trick).seat;
        const cards = this.trick.map(t => ({ ...t }));
        this.tricksDone.push({ plays: cards, winner, led: ledSuit(cards) });
        this.trick = [];
        this.turn = winner;
        this.log(`${this.tricksDone.length}トリック目：${cards.map(t => `${this.players[t.seat].name} ${cardText(t.card)}`).join('、')} → ${this.players[winner].name}が取る`);
        this.emit({ type: 'trick', winner, cards });
        if (this.players.every(p => p.hand.length === 0)) this.finishHand();
    }

    finishHand() {
        const { seat: taker, bid } = this.contract;
        const extra = bid === 'contre' ? [] : bid === 'sans' ? this.chien : this.discards;
        const { half, bouts } = tallyTricks(this.tricksDone, taker, extra);
        const petit = petitAtEnd(this.tricksDone, taker);
        const poignee = this.poignees.reduce((sum, p) => sum + p.points, 0);
        const won = this.tricksDone.filter(t => t.winner === taker).length;
        let chelem = 0;
        if (this.chelem) chelem = won === this.tricksDone.length ? CHELEM.announced : CHELEM.failed;
        else if (won === this.tricksDone.length) chelem = CHELEM.silent;
        else if (won === 0) chelem = -CHELEM.silent;
        const { made, points, score } = handScore({ bid, half, bouts, petit, poignee, chelem });
        const n = this.players.length;
        const deltas = this.players.map(p => (p.id === taker ? score * (n - 1) : -score));
        this.players.forEach((p, i) => { p.score += deltas[i]; });
        this.lastHand = {
            round: this.round, contract: { ...this.contract }, made, half, bouts, points, petit, poignee, chelem, score, deltas,
            scores: this.players.map(p => p.score), chien: bid === 'sans' || bid === 'contre' ? [...this.chien] : []
        };
        this.log(`${this.players[taker].name}の ${BID_NAMES[bid]} は${made ? '成功' : '失敗'}（${half / 2}点・1と21と愚者${bouts}枚）`);
        this.log(this.players.map((p, i) => `${p.name} ${deltas[i] >= 0 ? '+' : ''}${deltas[i]}`).join('、'));
        this.emit({ type: 'handEnd', ...this.lastHand });
        if (this.round >= this.deals) return this.endGame();
        this.round++;
        return this.deal();
    }

    endGame() {
        this.phase = 'end';
        this.turn = null;
        const scores = this.players.map(p => p.score);
        const top = Math.max(...scores);
        this.winners = scores.every(s => s === top) ? [] : this.players.filter(p => p.score === top).map(p => p.id);
        this.log(this.winners.length ? `${this.winners.map(i => this.players[i].name).join('と')}の勝ちです` : '引き分けです');
        this.emit({ type: 'end', winners: [...this.winners], scores });
        return true;
    }

    // ---- 道具 ----

    // 全員に見せてよい状態
    publicState() {
        return {
            phase: this.phase,
            round: this.round,
            deals: this.deals,
            dealer: this.dealer,
            turn: this.turn,
            bids: this.bids.map(b => ({ ...b })),
            contract: this.contract && { ...this.contract },
            chelem: this.chelem,
            shown: this.discards.filter(isTrump),
            poignees: this.poignees.map(p => ({ seat: p.seat, cards: [...p.cards] })),
            trick: this.trick.map(t => ({ ...t })),
            players: this.players.map(p => ({
                id: p.id, name: p.name, isCPU: p.isCPU, count: p.hand.length, score: p.score,
                tricks: this.tricksDone.filter(t => t.winner === p.id).length
            }))
        };
    }

    // 手札は本人にしか見せないので、出来事には全員分を付けておき、ビューを作るときに本人の分だけにする
    emit(event) {
        this.events.push({ seq: ++this.eventSeq, ...structuredClone(event), state: this.publicState(), hands: this.players.map(p => [...p.hand]) });
        if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS);
    }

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

export { CHIEN_SIZE };
