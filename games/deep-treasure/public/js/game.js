/**
 * 深海の宝わけのゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（札の並びはシードから決まる）
 *
 * 隠すのは山札（仲間・人物）の並びだけ。手持ちの仲間・真珠・招いた人物は、全員に見える
 * phase：turn（探る・引き取る・招く）→ offer（ほかの人が買うか）→ decide（もらうか、さらに探るか）→ … → end
 */

import { createSeed, createRandom, shuffle } from './random.js';
import { TRIBES, LORDS, lordById } from './lords.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const DIVE_MAX = 5;       // 1回の探りでめくる札の上限
export const MARKET = 4;         // 並べる人物の数
export const TURN_LIMIT = 40;    // 1人あたりの番の上限（終わらないまま続かないように）
export const OPTIONS = [{ key: 'goal', label: '終わり', values: [{ value: '5', label: '5人招く' }, { value: '4', label: '4人招く' }], default: '5' }];
// 仲間札：部族ごとに、値1が5枚〜値5が1枚。怪物が8枚
export const COPIES = { 1: 5, 2: 4, 3: 3, 4: 2, 5: 1 };
export const MONSTERS = 8;
export const DECK = [
    ...TRIBES.flatMap((_, t) => Object.entries(COPIES).flatMap(([v, n]) => Array.from({ length: n }, () => ({ t, v: Number(v) })))),
    ...Array.from({ length: MONSTERS }, () => ({ t: null, v: 0 }))
];
const MAX_LOGS = 300;

export const COMMAND_FIELDS = { dive: [], take: [], fight: [], buy: [], pass: [], council: ['tribe'], recruit: ['id'] };
export const PLAYER_COMMANDS = Object.keys(COMMAND_FIELDS);

export const cardName = (card) => (card.t === null ? '怪物' : `${TRIBES[card.t].name}の${card.v}`);
export const has = (player, power) => player.lords.some(id => lordById(id).power === power);
export const costFor = (player, lord) => lord.cost - (has(player, 'ease') ? 2 : 0);

/**
 * 人物を招くときの払い方（いちばん損の少ないもの）。払えなければ null
 * 使う部族はちょうど lord.kinds 種類で、人物の部族を含む。足りない分は真珠で1ずつ補える
 */
export function payment(player, lord) {
    const need = costFor(player, lord);
    // 鍵は「合計（need で打ち切り）,使った部族」
    let states = new Map([['0,0', { sum: 0, mask: 0, loss: 0, cards: [] }]]);
    player.hand.forEach((card, i) => {
        const next = new Map(states);
        for (const s of states.values()) {
            if (s.sum >= need) continue;
            const sum = s.sum + card.v;
            const mask = s.mask | (1 << card.t);
            const key = `${Math.min(sum, need)},${mask}`;
            const loss = s.loss + card.v + 0.1;
            if (!next.has(key) || loss < next.get(key).loss) next.set(key, { sum, mask, loss, cards: [...s.cards, i] });
        }
        states = next;
    });
    let best = null;
    for (const s of states.values()) {
        const kinds = TRIBES.filter((_, t) => s.mask & (1 << t)).length;
        const pearls = Math.max(0, need - s.sum);
        if (kinds !== lord.kinds || !(s.mask & (1 << lord.tribe)) || pearls > player.pearls) continue;
        const loss = s.loss + pearls * 1.3;
        if (!best || loss < best.loss) best = { cards: s.cards, pearls, loss };
    }
    return best;
}

// 点の内訳（途中でも出せる）
export function scoreOf(player) {
    const lords = player.lords.reduce((sum, id) => sum + lordById(id).points, 0);
    const power = has(player, 'crown') ? player.lords.length * 2 : 0;
    const allies = TRIBES.reduce((sum, _, t) => sum + Math.max(0, ...player.hand.filter(c => c.t === t).map(c => c.v)), 0);
    const pearls = Math.floor(player.pearls / 3);
    return { lords: lords + power, allies, pearls, total: lords + power + allies + pearls };
}

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, goal, cpuLevel }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        const goal = OPTIONS[0].values.some(v => v.value === options.goal) ? options.goal : OPTIONS[0].default;
        this.options = { seed, goal };
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, hand: [], lords: [], pearls: 2, total: 0 }));
        this.goal = Number(goal);
        this.deck = shuffle(DECK.map(c => ({ ...c })), this.random);
        this.discard = [];
        this.lordDeck = shuffle(LORDS.map(l => l.id), this.random);
        this.market = this.lordDeck.splice(0, MARKET);
        this.council = TRIBES.map(() => []);
        this.dive = null;
        this.turns = 0;
        this.first = Math.floor(this.random() * this.players.length);
        this.turn = this.first;
        this.closing = false;
        this.phase = 'turn';
        this.winners = [];
        this.last = null;
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;
        this.lastError = null;
        this.log(`${this.players[this.turn].name}から始めます`);
    }

    isOver() {
        return this.phase === 'end';
    }

    actors() {
        if (this.phase === 'end') return [];
        if (this.phase === 'offer') return [this.dive.offer[0]];
        return [this.turn];
    }

    applyCommand(seat, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (!this.players[seat]) return this.fail('参加していません');
        if (seat !== this.actors()[0]) return this.fail('あなたの番ではありません');
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { recorded[key] = command[key] ?? null; });
        if (!this[`do_${command.type}`](seat, recorded)) return false;
        this.commands.push({ playerId: seat, command: recorded });
        return true;
    }

    drawCard() {
        if (!this.deck.length) this.deck = shuffle(this.discard.splice(0), this.random);
        return this.deck.pop();
    }

    // 1枚めくる。仲間なら、真珠の足りる人に順に買うかを聞く
    reveal() {
        const card = this.drawCard();
        if (!card) return this.endTurn();
        const dive = this.dive;
        dive.card = card;
        dive.count++;
        const n = this.players.length;
        const price = dive.bought.length + 1;
        dive.offer = card.t === null ? [] : Array.from({ length: n - 1 }, (_, i) => (this.turn + i + 1) % n)
            .filter(id => !dive.bought.includes(id) && this.players[id].pearls >= price);
        this.phase = dive.offer.length ? 'offer' : 'decide';
        this.log(`${this.players[this.turn].name}の探り（${dive.count}枚目）：${cardName(card)}`);
        return undefined;
    }

    do_dive(seat) {
        if (this.phase === 'turn') {
            this.dive = { count: 0, card: null, offer: [], bought: [] };
            this.last = { seat, type: 'dive' };
            this.reveal();
            return true;
        }
        if (this.phase !== 'decide' || this.dive.count >= DIVE_MAX) return this.fail('これ以上は探れません');
        const card = this.dive.card;
        if (card.t === null) this.discard.push(card);
        else this.council[card.t].push(card);
        this.last = { seat, type: 'dive' };
        this.reveal();
        return true;
    }

    do_take(seat) {
        if (this.phase !== 'decide' || this.dive.card.t === null) return this.fail('もらえる札がありません');
        const player = this.players[seat];
        const bonus = (this.dive.count >= DIVE_MAX ? 1 : 0) + (has(player, 'deep') ? 1 : 0);
        player.hand.push(this.dive.card);
        player.pearls += bonus;
        this.log(`${player.name}：${cardName(this.dive.card)}をもらう${bonus ? `（真珠+${bonus}）` : ''}`);
        this.last = { seat, type: 'take' };
        this.endTurn();
        return true;
    }

    do_fight(seat) {
        if (this.phase !== 'decide' || this.dive.card.t !== null) return this.fail('怪物はいません');
        const player = this.players[seat];
        const gain = Math.min(this.dive.count, 3);
        player.pearls += gain;
        this.discard.push(this.dive.card);
        this.log(`${player.name}：怪物を追い払う（真珠+${gain}）`);
        this.last = { seat, type: 'fight' };
        this.endTurn();
        return true;
    }

    do_buy(seat) {
        if (this.phase !== 'offer') return this.fail('今は買えません');
        const price = this.dive.bought.length + 1;
        const player = this.players[seat];
        player.pearls -= price;
        this.players[this.turn].pearls += price;
        player.hand.push(this.dive.card);
        this.dive.bought.push(seat);
        this.log(`${player.name}：真珠${price}個で${cardName(this.dive.card)}を買う`);
        this.last = { seat, type: 'buy' };
        if (this.dive.count >= DIVE_MAX) this.endTurn();
        else this.reveal();
        return true;
    }

    do_pass(seat) {
        if (this.phase !== 'offer') return this.fail('今は見送れません');
        this.dive.offer.shift();
        if (!this.dive.offer.length) this.phase = 'decide';
        this.last = { seat, type: 'pass' };
        return true;
    }

    do_council(seat, { tribe }) {
        if (this.phase !== 'turn') return this.fail('今は引き取れません');
        const pile = Number.isInteger(tribe) ? this.council[tribe] : null;
        if (!pile?.length) return this.fail('その評定の場は空です');
        this.players[seat].hand.push(...pile.splice(0));
        this.log(`${this.players[seat].name}：${TRIBES[tribe].name}の評定の札を引き取る`);
        this.last = { seat, type: 'council' };
        this.endTurn();
        return true;
    }

    do_recruit(seat, { id }) {
        if (this.phase !== 'turn') return this.fail('今は招けません');
        const at = this.market.indexOf(id);
        if (at < 0) return this.fail('その人物はいません');
        const player = this.players[seat];
        const lord = lordById(id);
        const pay = payment(player, lord);
        if (!pay) return this.fail('仲間が足りません');
        this.discard.push(...pay.cards.map(i => player.hand[i]));
        player.hand = player.hand.filter((_, i) => !pay.cards.includes(i));
        player.pearls -= pay.pearls;
        player.lords.push(id);
        if (this.lordDeck.length) this.market[at] = this.lordDeck.pop();
        else this.market.splice(at, 1);
        this.log(`${player.name}：${lord.name}を招く（${lord.points}点）`);
        this.last = { seat, type: 'recruit', id };
        this.endTurn();
        return true;
    }

    endTurn() {
        this.dive = null;
        this.turns++;
        const n = this.players.length;
        if (!this.closing && (this.players[this.turn].lords.length >= this.goal || !this.market.length)) {
            this.closing = true;
            this.log('最後の回です。全員の番の数がそろったら終わります');
        }
        const next = (this.turn + 1) % n;
        if ((this.closing && next === this.first) || this.turns >= TURN_LIMIT * n) return this.finish();
        this.turn = next;
        this.phase = 'turn';
        if (has(this.players[next], 'spring')) this.players[next].pearls++;
        return undefined;
    }

    finish() {
        this.players.forEach(p => { p.total = scoreOf(p).total; });
        const key = (p) => p.total * 100 + p.pearls;
        const best = Math.max(...this.players.map(key));
        this.winners = this.players.filter(p => key(p) === best).map(p => p.id);
        this.phase = 'end';
        this.log(`ゲーム終了：${this.winners.map(id => this.players[id].name).join('・')}が ${this.players[this.winners[0]].total} 点で${this.winners.length > 1 ? '引き分け' : '勝ち'}`);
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
            players: this.players.map(p => ({ name: p.name, isCPU: p.isCPU })),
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
