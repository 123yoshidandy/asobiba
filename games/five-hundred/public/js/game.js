/**
 * ファイブハンドレッドのゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方はシードから決まる）
 *
 * 席は時計回りに 0→1→2→3。向かい合う席（0と2、1と3）が組。札と点の決まりは rules.js
 * 流れ：bid（競り）→ kitty（落札した人が場の3枚を取り、3枚を捨てる）→ play（10トリック）→ 次の配り … → end
 */

import { createSeed, createRandom, shuffle } from './random.js';
import {
    PLAYERS, HAND_SIZE, KITTY_SIZE, JOKER, SUITS, STRAINS, LEVEL_CHOICES, DECK, TARGET, SUIT_NAMES,
    teamOf, partnerOf, cardText, bidText, canBid, isMisere, effSuit, winningPlay, ledSuit, legalCards, jokerLeadSuits, sortCards, handScore
} from './rules.js';

export const FIRST_DEALER = 3;
// 点が行ったり来たりして終わらないときのための、配りの回数の上限（超えたら点の多い組の勝ち）
export const MAX_ROUNDS = 40;
const MAX_LOGS = 300;
// 出来事は盤面の写しを持つので少なめに残す（全部送っても、オンラインの1通の上限 128KB に収まる数）
const MAX_EVENTS = 48;
export const COMMAND_FIELDS = { pass: [], bid: ['tricks', 'suit'], misere: [], open: [], discard: ['cards', 'jokerSuit'], play: ['card', 'suit'] };

export default class Game {
    // players: [{ name, isCPU, cpuLevel }]、options: { seed }
    constructor(players, options = {}) {
        if (players.length !== PLAYERS) throw new Error(`人数は${PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { ...options, seed };
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, cpuLevel: p.cpuLevel ?? null, hand: [], tricks: 0
        }));
        this.scores = [0, 0];
        this.round = 0;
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

    // 出すときの決まりに使う値
    context() {
        const contract = this.contract;
        const trump = contract?.kind === 'tricks' && contract.suit !== 'N' ? contract.suit : null;
        return { trump, jokerSuit: this.jokerSuit, misere: isMisere(contract), ledSuits: this.ledSuits };
    }

    sitOut() {
        return isMisere(this.contract) && this.phase !== 'bid' ? partnerOf(this.contract.seat) : null;
    }

    nextSeat(seat) {
        const out = this.sitOut();
        let next = (seat + 1) % PLAYERS;
        while (next === out || (this.phase === 'bid' && this.passed[next])) next = (next + 1) % PLAYERS;
        return next;
    }

    legalFor(seat) {
        if (this.phase !== 'play' || seat !== this.turn) return this.phase === 'kitty' && seat === this.turn ? [...this.players[seat].hand] : [];
        return legalCards(this.players[seat].hand, this.trick, this.context());
    }

    // オープンミゼールは、最初のトリックのあと、落札した人の手札を全員に見せる
    openHand() {
        if (this.phase !== 'play' || this.contract?.kind !== 'open' || this.tricksDone.length === 0) return null;
        return [...this.players[this.contract.seat].hand];
    }

    applyCommand(seat, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[seat]) return this.fail('参加していません');
        if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        const table = { bid: ['pass', 'bid', 'misere', 'open'], kitty: ['discard'], play: ['play'] }[this.phase];
        if (!table.includes(command.type)) return this.fail('今はその操作はできません');
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { recorded[key] = structuredClone(command[key] ?? null); });
        const ok = this.phase === 'bid' ? this.doBid(seat, recorded) : this.phase === 'kitty' ? this.doDiscard(seat, recorded) : this.doPlay(seat, recorded);
        return ok;
    }

    // 受け付けが決まったら、進める前に記録する
    record(seat, command) {
        this.commands.push({ playerId: seat, command });
    }

    // ---- 競り ----

    deal() {
        this.round++;
        this.dealer = (FIRST_DEALER + this.round - 1) % PLAYERS;
        const deck = shuffle([...DECK], this.random);
        this.players.forEach(p => {
            p.hand = sortCards(deck.splice(0, HAND_SIZE));
            p.tricks = 0;
        });
        this.kitty = deck;
        this.discards = [];
        this.bids = [];
        this.passed = [false, false, false, false];
        this.contract = null;
        this.jokerSuit = null;
        this.ledSuits = [];
        this.trick = [];
        this.tricksDone = [];
        this.phase = 'bid';
        this.turn = (this.dealer + 1) % PLAYERS;
        this.emit({ type: 'deal', round: this.round, dealer: this.dealer });
        this.log(`第${this.round}回：親は${this.players[this.dealer].name}`);
    }

    bidOf(command) {
        if (command.type !== 'bid') return { kind: command.type };
        return { kind: 'tricks', tricks: command.tricks, suit: command.suit };
    }

    doBid(seat, command) {
        const name = this.players[seat].name;
        let bid = null;
        if (command.type !== 'pass') {
            bid = this.bidOf(command);
            if (bid.kind === 'tricks' && !(LEVEL_CHOICES.includes(bid.tricks) && STRAINS.includes(bid.suit))) return this.fail('宣言が正しくありません');
            if (!canBid(bid, this.contract)) return this.fail(bid.kind === 'misere' ? 'ミゼールは、7の宣言が出ているときに言えます' : '今の宣言より高い宣言が必要です');
        }
        this.record(seat, command);
        this.bids.push({ seat, bid });
        if (bid) {
            this.contract = { seat, ...bid };
            this.log(`${name}：${bidText(bid)}`);
        } else {
            this.passed[seat] = true;
            this.log(`${name}：パス`);
        }
        this.emit({ type: 'bid', seat, bid });
        const rest = this.passed.filter(p => !p).length;
        if (!this.contract && rest === 0) {
            this.log('全員がパスしたので、配り直します');
            this.emit({ type: 'redeal' });
            this.nextDeal();
            return true;
        }
        if (this.contract && rest === 1) return this.takeKitty();
        this.turn = this.nextSeat(seat);
        return true;
    }

    takeKitty() {
        const seat = this.contract.seat;
        const player = this.players[seat];
        const added = [...this.kitty];
        this.phase = 'kitty';
        this.turn = seat;
        player.hand = sortCards([...player.hand, ...this.kitty], this.context());
        this.kitty = [];
        const out = this.sitOut();
        if (out !== null) this.players[out].hand = [];
        this.log(`${player.name}が ${bidText(this.contract)} で落札`);
        this.emit({ type: 'kitty', seat, added });
        return true;
    }

    // { type: 'discard', cards: [3枚], jokerSuit }：jokerSuit は、ノートランプ・ミゼールで手札にジョーカーがあるときに指定できる
    doDiscard(seat, command) {
        const player = this.players[seat];
        const { cards, jokerSuit } = command;
        if (!Array.isArray(cards) || cards.length !== KITTY_SIZE || new Set(cards).size !== KITTY_SIZE || !cards.every(c => player.hand.includes(c))) {
            return this.fail('捨てる札を3枚選んでください');
        }
        if (jokerSuit !== null && !(SUITS.includes(jokerSuit) && !this.context().trump && player.hand.includes(JOKER) && !cards.includes(JOKER))) {
            return this.fail('ジョーカーのスートは指定できません');
        }
        this.record(seat, command);
        this.jokerSuit = jokerSuit;
        this.discards = [...cards];
        player.hand = player.hand.filter(c => !cards.includes(c));
        const ctx = this.context();
        this.players.forEach(p => { p.hand = sortCards(p.hand, ctx); });
        this.phase = 'play';
        this.turn = seat; // 最初は、落札した人が出す
        if (jokerSuit) this.log(`${player.name}がジョーカーを${SUIT_NAMES[jokerSuit]}に指定`);
        this.emit({ type: 'discard', seat, jokerSuit });
        return true;
    }

    // { type: 'play', card, suit }：suit は、指定のないジョーカーを最初に出すときのスート
    doPlay(seat, command) {
        const player = this.players[seat];
        const { card, suit } = command;
        if (!player.hand.includes(card)) return this.fail('持っていない札です');
        const ctx = this.context();
        if (!legalCards(player.hand, this.trick, ctx).includes(card)) return this.fail('その札は出せません');
        const naming = this.trick.length === 0 && card === JOKER && !ctx.trump && !ctx.jokerSuit && jokerLeadSuits(ctx).length > 0;
        if (naming ? !jokerLeadSuits(ctx).includes(suit) : suit !== null) return this.fail(naming ? 'まだ出ていないスートを指定してください' : 'スートは指定できません');
        this.record(seat, command);
        player.hand.splice(player.hand.indexOf(card), 1);
        const play = { seat, card };
        if (this.trick.length === 0) {
            play.led = naming ? suit : effSuit(card, ctx);
            if (play.led !== 'X' && !this.ledSuits.includes(play.led)) this.ledSuits.push(play.led);
        }
        this.trick.push(play);
        this.emit({ type: 'play', seat, card, named: naming ? suit : null });
        if (this.trick.length < (this.sitOut() === null ? PLAYERS : PLAYERS - 1)) {
            this.turn = this.nextSeat(seat);
            return true;
        }
        this.finishTrick();
        return true;
    }

    finishTrick() {
        const ctx = this.context();
        const winner = winningPlay(this.trick, ctx).seat;
        const cards = this.trick.map(t => ({ ...t }));
        this.players[winner].tricks++;
        this.tricksDone.push({ plays: cards, winner, led: ledSuit(cards, ctx) });
        this.trick = [];
        this.turn = winner;
        this.emit({ type: 'trick', winner, cards });
        this.log(`${this.tricksDone.length}トリック目：${cards.map(t => `${this.players[t.seat].name} ${cardText(t.card)}`).join('、')} → ${this.players[winner].name}が取る`);
        // ミゼールは、落札した人が1回でも取ったら、そこで失敗
        const broken = isMisere(this.contract) && winner === this.contract.seat;
        if (broken || this.tricksDone.length === HAND_SIZE) this.finishHand();
    }

    finishHand() {
        const contract = this.contract;
        const taken = this.players.map(p => p.tricks);
        const { made, delta, slam } = handScore(contract, taken);
        const team = teamOf(contract.seat);
        this.scores = this.scores.map((s, i) => s + delta[i]);
        this.lastHand = {
            round: this.round, contract: { ...contract }, made, slam, delta, scores: [...this.scores],
            tricks: taken[team] + taken[team + 2]
        };
        this.emit({ type: 'handEnd', ...this.lastHand });
        this.log(`${bidText(contract)}は${made ? '成功' : '失敗'}（${this.lastHand.tricks}トリック）。得点 ${this.scores[0]} 対 ${this.scores[1]}`);
        if (made && this.scores[team] >= TARGET) return this.endGame(team);
        if (!made && this.scores[team] <= -TARGET) return this.endGame(1 - team);
        return this.nextDeal();
    }

    nextDeal() {
        if (this.round < MAX_ROUNDS) return this.deal();
        const [a, b] = this.scores;
        return this.endGame(a === b ? null : a > b ? 0 : 1);
    }

    endGame(team) {
        this.phase = 'end';
        this.turn = null;
        this.winners = team === null ? [] : [team, team + 2];
        this.emit({ type: 'end', winners: [...this.winners], scores: [...this.scores] });
        this.log(team === null ? '引き分けです' : `${this.players[team].name}と${this.players[team + 2].name}の組の勝ちです`);
    }

    // ---- 道具 ----

    // 全員に見せてよい状態
    publicState() {
        return {
            phase: this.phase,
            round: this.round,
            dealer: this.dealer,
            turn: this.turn,
            scores: [...this.scores],
            bids: this.bids.map(b => ({ seat: b.seat, bid: b.bid && { ...b.bid } })),
            passed: [...this.passed],
            contract: this.contract && { ...this.contract },
            jokerSuit: this.jokerSuit,
            ledSuits: [...this.ledSuits],
            sitOut: this.sitOut(),
            trick: this.trick.map(t => ({ ...t })),
            openHand: this.openHand(),
            players: this.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU, count: p.hand.length, tricks: p.tricks }))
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
