/**
 * 掼蛋（グワンダン）のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方はシードから決まる）
 *
 * 席は 0→1→2→3 の順に回る。向かい合う席（0と2、1と3）が組。札と役の決まりは rules.js
 * 流れ：配り →（2回目から）貢ぎ → 返し → 出し合い → 昇級 → 次の配り … → end
 */

import { createSeed, createRandom, shuffle } from './random.js';
import { DECK, BIG, KIND_NAMES, isWild, isJoker, numberOf, valueOf, sortCards, readPlay, levelName, faceOf } from './rules.js';

export const PLAYERS = 4;
export const HAND_SIZE = 27;
// 長さ：hands は回数で打ち切り。goal は目標の級（その級で、味方が最下位にならずに勝てば勝ち）
export const LENGTHS = {
    r4: { label: '4回', hands: 4, goal: 14 },
    to6: { label: '6級まで', hands: 30, goal: 6 },
    toA: { label: 'Aまで', hands: 40, goal: 14 }
};
export const DEFAULT_LENGTH = 'r4';
export const normalizeLength = (value) => (Object.hasOwn(LENGTHS, value) ? value : DEFAULT_LENGTH);
export const COMMAND_FIELDS = { play: ['cards'], pass: [], give: ['card'] };

export const teamOf = (seat) => seat % 2;
export const partnerOf = (seat) => (seat + 2) % PLAYERS;
// 勝った組の味方の順位（2・3・4番目）で上がる級の数
export const GAINS = { 1: 3, 2: 2, 3: 1 };

const MAX_LOGS = 300;
const MAX_EVENTS = 24;

const cardText = (card) => {
    if (isJoker(card)) return card.startsWith(BIG) ? '大ジョーカー' : '小ジョーカー';
    return `${{ S: '♠', H: '♥', D: '♦', C: '♣' }[card[1]]}${levelName(numberOf(card))}`;
};

export default class Game {
    // players: [{ name, isCPU, cpuLevel }]、options: { seed, length }
    constructor(players, options = {}) {
        if (players.length !== PLAYERS) throw new Error(`人数は${PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { ...options, seed, length: normalizeLength(options.length) };
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, cpuLevel: p.cpuLevel ?? null, hand: []
        }));
        this.levels = [2, 2];
        this.declarer = null;   // 前の回に勝った組
        this.round = 0;
        this.winners = [];
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
        this.lastHand = null;
        this.deal(null);
    }

    get rule() {
        return LENGTHS[this.options.length];
    }

    isOver() {
        return this.phase === 'end';
    }

    actors() {
        return this.phase === 'end' ? [] : [this.turn];
    }

    // ---- 配りと貢ぎ ----

    deal(prevOrder) {
        this.round++;
        this.level = this.declarer === null ? 2 : this.levels[this.declarer];
        const deck = shuffle([...DECK], this.random);
        this.players.forEach((p, i) => { p.hand = sortCards(deck.slice(i * HAND_SIZE, (i + 1) * HAND_SIZE), this.level); });
        this.field = null;
        this.passes = 0;
        this.passed = [false, false, false, false];
        this.finished = [];
        this.played = [];
        this.tribute = [];
        this.returnQueue = [];
        this.phase = 'play';
        this.turn = prevOrder ? prevOrder[0] : Math.floor(this.random() * PLAYERS);
        this.log(`第${this.round}回：級は${levelName(this.level)}`);
        this.emit({ type: 'deal', round: this.round });
        if (prevOrder) this.payTribute(prevOrder);
    }

    // 貢ぎ札：万能札を除いた、いちばん強い1枚（同じ強さはマークの順で決まる）
    tributeCard(seat) {
        return this.players[seat].hand.find(c => !isWild(c, this.level));
    }

    payTribute(order) {
        const [first, second] = order;
        const double = teamOf(first) === teamOf(second);
        const payers = double ? [order[2], order[3]] : [order[3]];
        const bigs = payers.reduce((n, seat) => n + this.players[seat].hand.filter(c => faceOf(c) === BIG).length, 0);
        if (bigs >= 2) {
            this.turn = first;
            this.log('大ジョーカーが2枚そろったので、貢ぎ札はなし');
            this.emit({ type: 'noTribute', payers });
            return;
        }
        const paid = payers.map(seat => ({ from: seat, card: this.tributeCard(seat) }));
        if (double) {
            // 強いほうが1位へ。同じ強さなら、出す人の次の席が1位のほうを1位へ
            const [a, b] = paid;
            const va = valueOf(a.card, this.level);
            const vb = valueOf(b.card, this.level);
            if (vb > va || (vb === va && (b.from + 1) % PLAYERS === first)) paid.reverse();
        }
        this.tribute = paid.map((p, i) => ({ from: p.from, to: i === 0 ? first : second, card: p.card, back: null }));
        for (const t of this.tribute) {
            this.moveCard(t.from, t.to, t.card);
            this.log(`${this.players[t.from].name}が${this.players[t.to].name}に貢ぐ：${cardText(t.card)}`);
            this.emit({ type: 'tribute', from: t.from, to: t.to, card: t.card });
        }
        this.phase = 'return';
        this.returnQueue = this.tribute.map(t => t.to);
        this.turn = this.returnQueue[0];
    }

    moveCard(from, to, card) {
        const source = this.players[from].hand;
        source.splice(source.indexOf(card), 1);
        this.players[to].hand = sortCards([...this.players[to].hand, card], this.level);
    }

    // 返せる札：10以下（級の札は除く）。なければ、いちばん弱い札
    returnable(seat) {
        const hand = this.players[seat].hand;
        const low = hand.filter(c => valueOf(c, this.level) <= 10);
        return low.length ? low : [hand[hand.length - 1]];
    }

    // ---- 操作 ----

    applyCommand(seat, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[seat]) return this.fail('参加していません');
        if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        if ((this.phase === 'return') !== (command.type === 'give')) return this.fail('今はその操作はできません');
        if (command.type === 'give') return this.doGive(seat, command.card);
        if (command.type === 'pass') return this.doPass(seat);
        return this.doPlay(seat, command.cards);
    }

    record(seat, command) {
        this.commands.push({ playerId: seat, command });
    }

    doGive(seat, card) {
        if (!this.returnable(seat).includes(card)) return this.fail('返せるのは10以下の札です');
        this.record(seat, { type: 'give', card });
        const t = this.tribute.find(x => x.to === seat);
        t.back = card;
        this.moveCard(seat, t.from, card);
        this.log(`${this.players[seat].name}が${this.players[t.from].name}に返す：${cardText(card)}`);
        this.emit({ type: 'give', from: seat, to: t.from, card });
        this.returnQueue.shift();
        if (this.returnQueue.length) {
            this.turn = this.returnQueue[0];
        } else {
            this.phase = 'play';
            this.turn = this.tribute[0].from; // 強い札を貢いだ人から出す
        }
        return true;
    }

    doPlay(seat, cards) {
        const player = this.players[seat];
        if (!Array.isArray(cards) || cards.length === 0 || cards.length > 10 || new Set(cards).size !== cards.length || !cards.every(c => player.hand.includes(c))) {
            return this.fail('出す札を選んでください');
        }
        const { play, why } = readPlay(cards, this.field, this.level);
        if (why) return this.fail(why);
        this.record(seat, { type: 'play', cards: [...cards] });
        player.hand = player.hand.filter(c => !cards.includes(c));
        const shown = sortCards(cards, this.level);
        this.field = { seat, cards: shown, ...play };
        this.played.push(...shown);
        this.passes = 0;
        this.passed = [false, false, false, false];
        this.log(`${player.name}：${KIND_NAMES[play.kind]} ${shown.map(cardText).join(' ')}`);
        this.emit({ type: 'play', seat, cards: shown, kind: play.kind, power: play.power });
        if (player.hand.length === 0) {
            this.finished.push(seat);
            this.log(`${player.name}が${this.finished.length}番目に上がり`);
            this.emit({ type: 'out', seat, place: this.finished.length });
            // 組の2人とも上がったら、この回は終わり
            if (this.finished.includes(partnerOf(seat))) return this.finishRound();
        }
        this.turn = this.nextSeat(seat);
        return true;
    }

    doPass(seat) {
        if (!this.field) return this.fail('最初の人はパスできません');
        this.record(seat, { type: 'pass' });
        this.passed[seat] = true;
        this.passes++;
        this.emit({ type: 'pass', seat });
        const leader = this.field.seat;
        const out = this.finished.includes(leader);
        const others = PLAYERS - this.finished.length - (out ? 0 : 1);
        if (this.passes < others) {
            this.turn = this.nextSeat(seat);
            return true;
        }
        // 全員がパス：最後に出した人から。上がっていれば味方から
        this.turn = out ? partnerOf(leader) : leader;
        this.field = null;
        this.passes = 0;
        this.passed = [false, false, false, false];
        if (out) this.log(`${this.players[this.turn].name}が、味方の上がりを引き継ぐ`);
        this.emit({ type: 'flush', seat: this.turn, relay: out });
        return true;
    }

    // 手札が残っている次の席
    nextSeat(seat) {
        let next = (seat + 1) % PLAYERS;
        while (this.finished.includes(next)) next = (next + 1) % PLAYERS;
        return next;
    }

    // ---- 回の終わり ----

    finishRound() {
        // 残った人は、手札の少ない順（同じなら、最後に上がった人の次の席から）
        const last = this.finished.at(-1);
        const rest = [1, 2, 3].map(i => (last + i) % PLAYERS).filter(s => !this.finished.includes(s))
            .sort((a, b) => this.players[a].hand.length - this.players[b].hand.length);
        const order = [...this.finished, ...rest];
        const team = teamOf(order[0]);
        const place = order.indexOf(partnerOf(order[0]));
        const goal = this.rule.goal;
        const gain = GAINS[place];
        const passed = this.declarer === team && this.level === goal && this.levels[team] === goal && place < 3;
        const before = this.levels[team];
        this.levels[team] = Math.min(goal, before + gain);
        this.declarer = team;
        this.lastHand = { round: this.round, order, team, place, gain: this.levels[team] - before, levels: [...this.levels], level: this.level };
        this.log(`${this.players[order[0]].name}の組の勝ち（味方は${place + 1}番目）。級は${levelName(this.levels[0])}と${levelName(this.levels[1])}`);
        this.emit({ type: 'roundEnd', ...this.lastHand, hands: this.players.map(p => [...p.hand]) });
        if (passed) return this.endGame(team);
        if (this.round >= this.rule.hands) {
            const [a, b] = this.levels;
            return this.endGame(a === b ? team : a > b ? 0 : 1);
        }
        this.deal(order);
        return true;
    }

    endGame(team) {
        this.phase = 'end';
        this.turn = null;
        this.field = null;
        this.winners = [team, team + 2];
        this.log(`${this.players[team].name}と${this.players[team + 2].name}の組の勝ちです`);
        this.emit({ type: 'end', winners: [...this.winners], levels: [...this.levels] });
        return true;
    }

    // ---- 道具 ----

    // 全員に見せてよい状態
    publicState() {
        return {
            phase: this.phase,
            round: this.round,
            rounds: this.rule.hands,
            length: this.options.length,
            goal: this.rule.goal,
            level: this.level,
            levels: [...this.levels],
            declarer: this.declarer,
            turn: this.turn,
            field: this.field && { ...this.field, cards: [...this.field.cards] },
            passed: [...this.passed],
            finished: [...this.finished],
            tribute: this.tribute.map(t => ({ ...t })),
            players: this.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU, count: p.hand.length }))
        };
    }

    // 出来事には手札を入れない（回の終わりの残り札は、全員に見せる）
    emit(event) {
        this.events.push({ seq: ++this.eventSeq, ...structuredClone(event) });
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
