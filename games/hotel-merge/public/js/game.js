/**
 * ホテルの合併のゲームの進行（盤の決まりは hotel.js）
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（札の順はシードから決まる）
 *
 * 番の流れ：place（土地を置く）→ found（建てる名前）・survivor（残すほう）・settle（株の清算）→ buy（株を買う）
 */

import { createSeed, createRandom, shuffle } from './random.js';
import { CELLS, LONE, HOTELS, STOCKS, SAFE_SIZE, END_SIZE, analyze, playable, sizesOf, priceOf, bonusesFor, posName } from './hotel.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 5;
export const HAND = 5;
export const START_CASH = 6000;
export const BUY_MAX = 3;
export const OPTIONS = [{ key: 'open', label: 'ほかの株とお金', values: [{ value: 'on', label: '見える' }, { value: 'off', label: '見えない' }], default: 'on' }];
const MAX_LOGS = 300;

export const COMMAND_FIELDS = { place: ['cell'], found: ['hotel'], survivor: ['hotel'], settle: ['sell', 'trade'], buy: ['stocks'] };
export const PLAYER_COMMANDS = Object.keys(COMMAND_FIELDS);

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, open, cpuLevel }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        const open = options.open === 'off' ? 'off' : 'on';
        this.options = { seed, open };
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        this.random = createRandom(seed);
        this.bag = shuffle(Array.from({ length: CELLS }, (_, i) => i), this.random);
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, cash: START_CASH, shares: HOTELS.map(() => 0), hand: this.bag.splice(0, HAND), total: 0 }));
        this.grid = Array(CELLS).fill(null);
        this.bank = HOTELS.map(() => STOCKS);
        this.turn = Math.floor(this.random() * this.players.length);
        this.turns = 0;
        this.idle = 0; // 土地を置けない番が続いた数
        this.pending = null;
        this.phase = 'place';
        this.winners = [];
        this.last = null;
        this.events = 0;
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;
        this.lastError = null;
        this.log(`${this.players[this.turn].name}から始めます`);
        this.startTurn();
    }

    isOver() {
        return this.phase === 'end';
    }

    actors() {
        if (this.phase === 'end') return [];
        return this.phase === 'settle' ? [this.pending.queue[0]] : [this.turn];
    }

    applyCommand(seat, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (!this.players[seat]) return this.fail('参加していません');
        if (seat !== this.actors()[0]) return this.fail('あなたの番ではありません');
        if (command.type !== this.phase) return this.fail('今はその操作はできません');
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { recorded[key] = Array.isArray(command[key]) ? [...command[key]] : command[key] ?? null; });
        if (!this[`do_${command.type}`](seat, recorded)) return false;
        this.commands.push({ playerId: seat, command: recorded });
        return true;
    }

    // 番の初め：ずっと置けない札は捨てて引き直し、置ける札がなければ株を買うだけにする
    startTurn() {
        const player = this.players[this.turn];
        for (let i = 0; i < player.hand.length;) {
            if (analyze(this.grid, player.hand[i]).type !== 'dead') {
                i++;
                continue;
            }
            const [dead] = player.hand.splice(i, 1);
            if (this.bag.length) player.hand.push(this.bag.pop());
            this.log(`${player.name}：${posName(dead)}の札は使えないので引き直し`);
        }
        this.pending = null;
        if (player.hand.some(cell => playable(this.grid, cell))) this.phase = 'place';
        else {
            this.phase = 'buy';
            this.idle++;
        }
    }

    event(type, extra = {}) {
        this.last = { n: ++this.events, type, seat: this.turn, ...extra };
    }

    do_place(seat, { cell }) {
        const player = this.players[seat];
        if (!player.hand.includes(cell)) return this.fail('手札の土地を選んでください');
        const found = analyze(this.grid, cell);
        if (found.type === 'dead' || found.type === 'blocked') return this.fail('その土地は今は置けません');
        player.hand.splice(player.hand.indexOf(cell), 1);
        this.idle = 0;
        this.log(`${player.name}：${posName(cell)}に土地`);
        this.event('place', { cell });
        if (found.type === 'merge') return this.startMerge(cell, found);
        if (found.type === 'grow') {
            [cell, ...found.lone].forEach(c => { this.grid[c] = found.hotel; });
            this.phase = 'buy';
        } else {
            this.grid[cell] = LONE;
            if (found.type === 'found') {
                this.pending = { cell, cells: [cell, ...found.lone] };
                this.phase = 'found';
            } else this.phase = 'buy';
        }
        return true;
    }

    do_found(seat, { hotel }) {
        if (!Number.isInteger(hotel) || !HOTELS[hotel] || sizesOf(this.grid)[hotel] !== 0) return this.fail('そのホテルは建てられません');
        this.pending.cells.forEach(c => { this.grid[c] = hotel; });
        const player = this.players[seat];
        let gift = '';
        if (this.bank[hotel] > 0) {
            this.bank[hotel]--;
            player.shares[hotel]++;
            gift = '（株を1枚もらう）';
        }
        this.log(`${player.name}：${HOTELS[hotel].name}ホテルを建てた${gift}`);
        this.event('found', { hotel });
        this.pending = null;
        this.phase = 'buy';
        return true;
    }

    startMerge(cell, { hotels, lone }) {
        this.grid[cell] = LONE;
        const sizes = sizesOf(this.grid);
        const top = hotels.filter(h => sizes[h] === sizes[hotels[0]]);
        this.pending = { cell, hotels, lone, sizes, choices: top, survivor: null, defunct: [], current: null, queue: [] };
        if (top.length > 1) this.phase = 'survivor';
        else this.resolve(top[0]);
        return true;
    }

    do_survivor(seat, { hotel }) {
        if (!this.pending.choices.includes(hotel)) return this.fail('残せるのは、いちばん大きいホテルです');
        this.resolve(hotel);
        return true;
    }

    resolve(survivor) {
        this.pending.survivor = survivor;
        this.pending.defunct = this.pending.hotels.filter(h => h !== survivor);
        this.log(`${HOTELS[survivor].name}ホテルが${this.pending.defunct.map(h => HOTELS[h].name).join('・')}を合併`);
        this.event('merge', { hotel: survivor });
        this.nextDefunct();
    }

    nextDefunct() {
        const p = this.pending;
        while (p.defunct.length) {
            const hotel = p.defunct.shift();
            p.current = hotel;
            this.payBonuses(hotel, p.sizes[hotel]);
            const count = this.players.length;
            p.queue = Array.from({ length: count }, (_, i) => (this.turn + i) % count).filter(s => this.players[s].shares[hotel] > 0);
            if (p.queue.length) {
                this.phase = 'settle';
                return;
            }
        }
        const { survivor, hotels, cell, lone } = p;
        for (let c = 0; c < CELLS; c++) if (hotels.includes(this.grid[c])) this.grid[c] = survivor;
        [cell, ...lone].forEach(c => { this.grid[c] = survivor; });
        this.pending = null;
        this.phase = 'buy';
    }

    payBonuses(hotel, size) {
        const pay = bonusesFor(hotel, size, this.players.map(p => p.shares[hotel]));
        pay.forEach((amount, seat) => {
            if (!amount) return;
            this.players[seat].cash += amount;
            this.log(`${this.players[seat].name}：${HOTELS[hotel].name}の配当 ${amount}`);
        });
    }

    do_settle(seat, { sell, trade }) {
        const { current, survivor, sizes } = this.pending;
        const player = this.players[seat];
        const held = player.shares[current];
        if (!Number.isInteger(sell) || !Number.isInteger(trade) || sell < 0 || trade < 0 || sell + trade > held) return this.fail('枚数が正しくありません');
        if (trade % 2 !== 0) return this.fail('替えるのは2枚ずつです');
        if (trade / 2 > this.bank[survivor]) return this.fail('替える先の株が足りません');
        player.shares[current] -= sell + trade;
        this.bank[current] += sell + trade;
        player.cash += sell * priceOf(current, sizes[current]);
        player.shares[survivor] += trade / 2;
        this.bank[survivor] -= trade / 2;
        const detail = this.options.open === 'on' ? `売る${sell}・替える${trade}・残す${held - sell - trade}` : '株を清算';
        this.log(`${player.name}：${HOTELS[current].name}は${detail}`);
        this.pending.queue.shift();
        if (!this.pending.queue.length) this.nextDefunct();
        return true;
    }

    do_buy(seat, { stocks }) {
        const player = this.players[seat];
        const sizes = sizesOf(this.grid);
        if (!Array.isArray(stocks) || stocks.length !== HOTELS.length || stocks.some(n => !Number.isInteger(n) || n < 0)) return this.fail('枚数が正しくありません');
        const count = stocks.reduce((a, b) => a + b, 0);
        if (count > BUY_MAX) return this.fail(`株は1回に${BUY_MAX}枚までです`);
        if (stocks.some((n, h) => n > 0 && (sizes[h] < 2 || n > this.bank[h]))) return this.fail('その株は買えません');
        const cost = stocks.reduce((sum, n, h) => sum + n * priceOf(h, sizes[h]), 0);
        if (cost > player.cash) return this.fail('お金が足りません');
        player.cash -= cost;
        stocks.forEach((n, h) => {
            player.shares[h] += n;
            this.bank[h] -= n;
        });
        if (count) {
            const detail = this.options.open === 'on' ? stocks.map((n, h) => (n ? `${HOTELS[h].name}${n}枚` : '')).filter(Boolean).join('・') : '株';
            this.log(`${player.name}：${detail}を買った`);
        }
        this.endTurn(player, count);
        return true;
    }

    endTurn(player, bought) {
        this.turns++;
        if (bought) this.event('buy');
        const sizes = sizesOf(this.grid).filter(s => s > 0);
        const done = sizes.some(s => s >= END_SIZE) || (sizes.length > 0 && sizes.every(s => s >= SAFE_SIZE));
        const stuck = this.idle >= this.players.length * 2
            || this.players.every(p => !p.hand.some(c => playable(this.grid, c))) && !this.bag.length;
        if (done || stuck) return this.finish();
        if (this.bag.length && player.hand.length < HAND) player.hand.push(this.bag.pop());
        // 置けない番が続くときは、手札を1枚入れ替えて先へ進める
        else if (this.bag.length && this.idle > 0) player.hand.push(this.bag.pop()), this.bag.unshift(player.hand.shift());
        this.turn = (this.turn + 1) % this.players.length;
        this.startTurn();
        return undefined;
    }

    finish() {
        const sizes = sizesOf(this.grid);
        // 結果の内訳：手元のお金・最後の配当・株を売ったお金
        this.players.forEach(p => { p.final = { cash: p.cash, bonus: 0, stock: 0 }; });
        sizes.forEach((size, h) => {
            if (size < 2) return;
            const before = this.players.map(p => p.cash);
            this.payBonuses(h, size);
            this.players.forEach((p, i) => {
                p.final.bonus += p.cash - before[i];
                p.final.stock += p.shares[h] * priceOf(h, size);
                p.cash += p.shares[h] * priceOf(h, size);
                this.bank[h] += p.shares[h];
                p.shares[h] = 0;
            });
        });
        this.players.forEach(p => { p.total = p.cash; });
        const best = Math.max(...this.players.map(p => p.total));
        this.winners = this.players.filter(p => p.total === best).map(p => p.id);
        this.phase = 'end';
        this.pending = null;
        this.log(`ゲーム終了：${this.winners.map(id => this.players[id].name).join('・')}が ${best} で${this.winners.length > 1 ? '引き分け' : '勝ち'}`);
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
