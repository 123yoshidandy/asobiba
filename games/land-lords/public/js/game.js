/**
 * 家賃すごろくの進行（盤と札は town.js）
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（さいころとくじはシードから決まる）
 *
 * 番の流れ：roll（建てる・持ちかける → さいころ）→ buy（買うか見送る）・pay（足りないお金を作る）
 * offer は、持ちかけられた人の返事を待つ段階
 */

import { createSeed, createRandom, shuffle } from './random.js';
import { SQUARES, SIZE, SHELTER, CARDS, MAX_HOUSES, STOP_RENT, GROUPS, STOPS, groupSquares, isOwnable, rentOf } from './town.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const START_CASH = 900;
export const SALARY = 120;
export const OPTIONS = [{ key: 'rounds', label: '長さ', values: [{ value: '12', label: '12ラウンド' }, { value: '20', label: '20ラウンド' }], default: '12' }];
// 持ちかけで払える額（土地の値段の何倍か）
export const OFFER_RATES = [1.5, 2, 3];
const MAX_LOGS = 300;

export const COMMAND_FIELDS = { roll: [], buy: [], pass: [], build: ['square'], sell: ['square'], offer: ['square', 'give', 'rate'], answer: ['accept'] };
export const PLAYER_COMMANDS = Object.keys(COMMAND_FIELDS);

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, rounds, cpuLevel }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed, rounds: String(options.rounds) === '20' ? '20' : '12' };
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        this.random = createRandom(seed);
        this.deck = shuffle(CARDS.map((_, i) => i), this.random);
        this.drawn = 0;
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, cash: START_CASH, at: 0, skip: false, broke: false, total: 0 }));
        this.owner = Array(SIZE).fill(null);
        this.houses = Array(SIZE).fill(0);
        this.turn = 0;
        this.round = 1;
        this.offered = false;
        this.offer = null;
        this.debt = null;
        this.dice = null;
        this.phase = 'roll';
        this.winners = [];
        this.last = null;
        this.events = 0;
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;
        this.lastError = null;
        this.log(`${this.players[0].name}から始めます`);
    }

    isOver() {
        return this.phase === 'end';
    }

    actors() {
        if (this.phase === 'end') return [];
        return this.phase === 'offer' ? [this.offer.to] : [this.turn];
    }

    // ---- 調べる ----

    ownsGroup(seat, group) {
        return groupSquares(group).every(i => this.owner[i] === seat);
    }

    // そのマスに止まったときの家賃
    rent(square) {
        const owner = this.owner[square];
        if (owner === null) return 0;
        if (SQUARES[square].type === 'stop') return STOP_RENT[STOPS.filter(i => this.owner[i] === owner).length - 1];
        const level = this.houses[square] ? this.houses[square] + 1 : this.ownsGroup(owner, SQUARES[square].group) ? 1 : 0;
        return rentOf(square, level);
    }

    canBuild(seat, square) {
        const s = SQUARES[square];
        return Number.isInteger(square) && s?.type === 'land' && this.owner[square] === seat && this.ownsGroup(seat, s.group)
            && this.houses[square] < MAX_HOUSES && this.players[seat].cash >= GROUPS[s.group].build;
    }

    // 建物のある組の土地は、持ちかけの対象にしない
    canTrade(square) {
        const s = SQUARES[square];
        if (!isOwnable(square) || this.owner[square] === null) return false;
        return s.type === 'stop' || groupSquares(s.group).every(i => this.houses[i] === 0);
    }

    // 売るといくらになるか（建物があれば建物1つ、なければ土地。どちらも半値）
    saleValue(square) {
        const s = SQUARES[square];
        if (this.houses[square]) return GROUPS[s.group].build / 2;
        return s.price / 2;
    }

    // 建物がある組の土地は、先に建物を売る
    canSell(seat, square) {
        if (!isOwnable(square) || this.owner[square] !== seat) return false;
        const s = SQUARES[square];
        return this.houses[square] > 0 || s.type === 'stop' || groupSquares(s.group).every(i => this.houses[i] === 0);
    }

    liquid(seat) {
        return this.owner.reduce((sum, o, i) => (o !== seat ? sum : sum + SQUARES[i].price / 2 + (this.houses[i] ? this.houses[i] * GROUPS[SQUARES[i].group].build / 2 : 0)), 0);
    }

    // 総資産：お金 + 土地の値段 + 建物にかけたお金
    worth(seat) {
        return this.owner.reduce((sum, o, i) => (o !== seat ? sum : sum + SQUARES[i].price + (this.houses[i] ? this.houses[i] * GROUPS[SQUARES[i].group].build : 0)), this.players[seat].cash);
    }

    offerCash(square, rate) {
        return Math.round(SQUARES[square].price * rate / 10) * 10;
    }

    // ---- 操作 ----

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

    do_roll(seat) {
        if (this.phase !== 'roll') return this.fail('今はさいころを振れません');
        const player = this.players[seat];
        this.dice = [1 + Math.floor(this.random() * 6), 1 + Math.floor(this.random() * 6)];
        const steps = this.dice[0] + this.dice[1];
        this.log(`${player.name}：${this.dice[0]}と${this.dice[1]}で${steps}マス`);
        this.event('roll', { seat });
        this.move(player, steps);
        this.land(player);
        return true;
    }

    move(player, steps) {
        const next = player.at + steps;
        if (steps > 0 && next >= SIZE) {
            player.cash += SALARY;
            this.log(`${player.name}：駅前を通って給料${SALARY}`);
        }
        player.at = (next + SIZE) % SIZE;
    }

    // 止まったマスの出来事。chain は、くじで進んだあと（もう1枚は引かない）
    land(player, chain = false) {
        const at = player.at;
        const s = SQUARES[at];
        const seat = player.id;
        if (isOwnable(at)) {
            const owner = this.owner[at];
            if (owner === null) {
                if (player.cash >= s.price) {
                    this.phase = 'buy';
                    return;
                }
                this.log(`${player.name}：${s.name}を買うお金がありません`);
            } else if (owner !== seat) {
                const rent = this.rent(at);
                this.log(`${player.name}：${this.players[owner].name}の${s.name}で家賃${rent}`);
                this.event('rent', { seat, to: owner, amount: rent });
                return this.charge(seat, [{ to: owner, amount: rent }]);
            }
        } else if (s.type === 'fee') {
            this.log(`${player.name}：${s.name}で${s.fee}払う`);
            return this.charge(seat, [{ to: null, amount: s.fee }]);
        } else if (s.type === 'storm') {
            player.at = SHELTER;
            player.skip = true;
            this.log(`${player.name}：大雨で軒下へ。次の番は休み`);
        } else if (s.type === 'card' && !chain) {
            return this.draw(player);
        }
        return this.endTurn();
    }

    draw(player) {
        const card = CARDS[this.deck[this.drawn++ % this.deck.length]];
        const seat = player.id;
        this.log(`${player.name}のくじ：${card.text}`);
        this.event('card', { seat, text: card.text });
        const others = this.players.filter(p => p.id !== seat);
        if (card.home) {
            player.at = 0;
            player.cash += SALARY;
        } else if (card.move) {
            this.move(player, card.move);
            return this.land(player, true);
        } else if (card.money > 0) player.cash += card.money;
        else if (card.money < 0) return this.charge(seat, [{ to: null, amount: -card.money }]);
        else if (card.perHouse) {
            const count = this.houses.reduce((n, h, i) => n + (this.owner[i] === seat ? h : 0), 0);
            if (count) return this.charge(seat, [{ to: null, amount: count * card.perHouse }]);
        } else if (card.each < 0) return this.charge(seat, others.map(p => ({ to: p.id, amount: -card.each })));
        else if (card.each > 0) {
            // もらう側：持っているお金の分まで受け取る
            others.forEach(p => {
                const amount = Math.min(p.cash, card.each);
                p.cash -= amount;
                player.cash += amount;
            });
        }
        return this.endTurn();
    }

    // 支払い。足りなければ売ってもらい、売っても足りなければ破産してゲームが終わる
    charge(seat, items) {
        const player = this.players[seat];
        const total = items.reduce((sum, item) => sum + item.amount, 0);
        if (player.cash >= total) {
            this.pay(seat, items);
            return this.endTurn();
        }
        if (player.cash + this.liquid(seat) < total) {
            let left = player.cash + this.liquid(seat);
            this.owner.forEach((o, i) => {
                if (o !== seat) return;
                this.owner[i] = null;
                this.houses[i] = 0;
            });
            items.forEach(item => {
                const amount = Math.min(left, item.amount);
                left -= amount;
                if (item.to !== null) this.players[item.to].cash += amount;
            });
            player.cash = 0;
            player.broke = true;
            this.log(`${player.name}は破産しました`);
            return this.finish();
        }
        this.debt = items;
        this.phase = 'pay';
        return undefined;
    }

    pay(seat, items) {
        items.forEach(item => {
            this.players[seat].cash -= item.amount;
            if (item.to !== null) this.players[item.to].cash += item.amount;
        });
    }

    do_buy(seat) {
        if (this.phase !== 'buy') return this.fail('今は買えません');
        const player = this.players[seat];
        const s = SQUARES[player.at];
        player.cash -= s.price;
        this.owner[player.at] = seat;
        this.log(`${player.name}：${s.name}を${s.price}で買った`);
        this.event('buy', { seat, square: player.at });
        this.endTurn();
        return true;
    }

    do_pass() {
        if (this.phase !== 'buy') return this.fail('今はその操作はできません');
        this.endTurn();
        return true;
    }

    do_build(seat, { square }) {
        if (this.phase !== 'roll' || !this.canBuild(seat, square)) return this.fail('そこには建てられません');
        this.players[seat].cash -= GROUPS[SQUARES[square].group].build;
        this.houses[square]++;
        this.log(`${this.players[seat].name}：${SQUARES[square].name}に建物（${this.houses[square]}）`);
        this.event('build', { seat, square });
        return true;
    }

    do_sell(seat, { square }) {
        if (this.phase !== 'pay' || !this.canSell(seat, square)) return this.fail('それは売れません');
        const player = this.players[seat];
        const value = this.saleValue(square);
        if (this.houses[square]) this.houses[square]--;
        else this.owner[square] = null;
        player.cash += value;
        this.log(`${player.name}：${SQUARES[square].name}を売って${value}`);
        const total = this.debt.reduce((sum, item) => sum + item.amount, 0);
        if (player.cash >= total) {
            this.pay(seat, this.debt);
            this.debt = null;
            this.endTurn();
        }
        return true;
    }

    // 決まった形の持ちかけ：相手の土地 square を、お金（値段の rate 倍）で買うか、自分の土地 give と交換する
    offerProblem(seat, { square, give, rate }) {
        if (this.phase !== 'roll') return '今は持ちかけられません';
        if (this.offered) return '持ちかけは、1回の番に1度までです';
        if (!this.canTrade(square) || this.owner[square] === seat) return 'その土地は持ちかけられません';
        if (give !== null) {
            if (rate !== null || !this.canTrade(give) || this.owner[give] !== seat) return 'その交換はできません';
            return null;
        }
        if (!OFFER_RATES.includes(rate)) return '額を選んでください';
        if (this.players[seat].cash < this.offerCash(square, rate)) return 'お金が足りません';
        return null;
    }

    do_offer(seat, command) {
        const problem = this.offerProblem(seat, command);
        if (problem) return this.fail(problem);
        const { square, give, rate } = command;
        const cash = give === null ? this.offerCash(square, rate) : 0;
        this.offer = { from: seat, to: this.owner[square], square, give, cash };
        this.offered = true;
        this.phase = 'offer';
        this.log(`${this.players[seat].name}：${this.players[this.offer.to].name}の${SQUARES[square].name}を${give === null ? `${cash}で買いたい` : `${SQUARES[give].name}と交換したい`}`);
        return true;
    }

    do_answer(seat, { accept }) {
        if (this.phase !== 'offer') return this.fail('返事をする持ちかけがありません');
        if (typeof accept !== 'boolean') return this.fail('受けるか断るかを選んでください');
        const { from, square, give, cash } = this.offer;
        if (accept) {
            this.owner[square] = from;
            if (give !== null) this.owner[give] = seat;
            this.players[from].cash -= cash;
            this.players[seat].cash += cash;
            this.event('trade', { seat: from, square });
        }
        this.log(`${this.players[seat].name}：${accept ? '受けました' : '断りました'}`);
        this.offer = null;
        this.phase = 'roll';
        return true;
    }

    // ---- 番の進み ----

    endTurn() {
        this.offered = false;
        for (;;) {
            if (this.turn === this.players.length - 1) {
                if (this.round >= Number(this.options.rounds)) return this.finish();
                this.round++;
            }
            this.turn = (this.turn + 1) % this.players.length;
            const player = this.players[this.turn];
            if (!player.skip) break;
            player.skip = false;
            this.log(`${player.name}は1回休み`);
        }
        this.phase = 'roll';
        return undefined;
    }

    finish() {
        this.players.forEach(p => { p.total = p.broke ? 0 : this.worth(p.id); });
        const alive = this.players.filter(p => !p.broke);
        const best = Math.max(...alive.map(p => p.total));
        this.winners = alive.filter(p => p.total === best).map(p => p.id);
        this.phase = 'end';
        this.offer = null;
        this.debt = null;
        this.log(`ゲーム終了：${this.winners.map(id => this.players[id].name).join('・')}が総資産${best}で${this.winners.length > 1 ? '引き分け' : '勝ち'}`);
        return undefined;
    }

    event(type, extra = {}) {
        this.last = { n: ++this.events, type, ...extra };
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
