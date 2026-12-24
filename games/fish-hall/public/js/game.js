/**
 * 小さな水族館のゲームの進行（魚の決まりは fish.js）
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（魚の順はシードから決まる）
 *
 * 番には2回行動する。全員が番を終えたら営業。8回の営業で終わり
 */

import { createSeed, createRandom, shuffle } from './random.js';
import { SPECIES, THEMES, refusal, showOf } from './fish.js';

export const MIN_PLAYERS = 1;
export const MAX_PLAYERS = 4;
export const ROUNDS = 8;
export const ACTIONS = 2;
export const MARKET = 5;
export const MAX_TANKS = 3;
export const TANK_SIZE = 5;
export const WIDEN = 3;
export const PRICE = { feed: 2, tank: 6, widen: 4 };
export const FEED = 4;
export const POSTER = 3;
export const START = { coins: 10, food: 4 };
export const SOLO_TARGET = 150;
export const OPTIONS = [];
const MAX_LOGS = 300;

export const COMMAND_FIELDS = { buy: ['slot', 'tank'], feed: [], tank: [], widen: ['tank'], poster: [], release: ['tank', 'index'] };
export const PLAYER_COMMANDS = Object.keys(COMMAND_FIELDS);

export const newTank = () => ({ size: TANK_SIZE, widened: false, fish: [] });

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, cpuLevel }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed };
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, coins: START.coins, food: START.food, reputation: 0, tanks: [newTank(), newTank()], shown: null }));
        this.deck = shuffle(SPECIES.flatMap((s, id) => Array(s.copies).fill(id)), this.random);
        this.market = this.deck.splice(0, MARKET);
        const keys = Object.keys(THEMES);
        this.themes = [...shuffle([...keys], this.random), ...shuffle([...keys], this.random)].slice(0, ROUNDS);
        this.round = 1;
        this.first = Math.floor(this.random() * this.players.length);
        this.turn = this.first;
        this.done = 0;
        this.left = ACTIONS;
        this.phase = 'turn';
        this.winners = [];
        this.last = null;
        this.events = 0;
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
        return this.phase === 'end' ? [] : [this.turn];
    }

    applyCommand(seat, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (!this.players[seat]) return this.fail('参加していません');
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { recorded[key] = command[key] ?? null; });
        if (!this[`do_${command.type}`](this.players[seat], recorded)) return false;
        this.commands.push({ playerId: seat, command: recorded });
        this.last = { n: ++this.events, seat, type: command.type };
        this.left--;
        if (this.left <= 0) this.endTurn();
        return true;
    }

    do_buy(player, { slot, tank }) {
        const id = Number.isInteger(slot) ? this.market[slot] : undefined;
        const into = Number.isInteger(tank) ? player.tanks[tank] : undefined;
        if (id === undefined || !into) return this.fail('魚と水そうを選んでください');
        const why = refusal(into, id);
        if (why) return this.fail(why);
        if (SPECIES[id].cost > player.coins) return this.fail('お金が足りません');
        player.coins -= SPECIES[id].cost;
        into.fish.push(id);
        if (this.deck.length) this.market[slot] = this.deck.pop();
        else this.market.splice(slot, 1);
        this.log(`${player.name}：${SPECIES[id].name}を買った`);
        return true;
    }

    do_feed(player) {
        if (player.coins < PRICE.feed) return this.fail('お金が足りません');
        player.coins -= PRICE.feed;
        player.food += FEED;
        this.log(`${player.name}：えさを買った`);
        return true;
    }

    do_tank(player) {
        if (player.tanks.length >= MAX_TANKS) return this.fail(`水そうは${MAX_TANKS}つまでです`);
        if (player.coins < PRICE.tank) return this.fail('お金が足りません');
        player.coins -= PRICE.tank;
        player.tanks.push(newTank());
        this.log(`${player.name}：水そうを増やした`);
        return true;
    }

    do_widen(player, { tank }) {
        const target = Number.isInteger(tank) ? player.tanks[tank] : undefined;
        if (!target || target.widened) return this.fail('その水そうは広げられません');
        if (player.coins < PRICE.widen) return this.fail('お金が足りません');
        player.coins -= PRICE.widen;
        target.size += WIDEN;
        target.widened = true;
        this.log(`${player.name}：水そうを広げた`);
        return true;
    }

    do_poster(player) {
        player.coins += POSTER;
        this.log(`${player.name}：ポスターを配った`);
        return true;
    }

    do_release(player, { tank, index }) {
        const target = Number.isInteger(tank) ? player.tanks[tank] : undefined;
        if (!target || !Number.isInteger(index) || target.fish[index] === undefined) return this.fail('放す魚を選んでください');
        const [id] = target.fish.splice(index, 1);
        player.coins += Math.floor(SPECIES[id].cost / 2);
        this.log(`${player.name}：${SPECIES[id].name}を放した`);
        return true;
    }

    endTurn() {
        this.done++;
        this.left = ACTIONS;
        if (this.done >= this.players.length) return this.show();
        this.turn = (this.turn + 1) % this.players.length;
        return undefined;
    }

    // 営業：全員の水そうを見せて、評判とお金が入る
    show() {
        const theme = this.themes[this.round - 1];
        for (const player of this.players) {
            const result = showOf(player.tanks, player.food, theme);
            player.food -= result.eaten;
            player.shown = { appeal: result.appeal, hungry: result.hungry.length, best: false };
            player.reputation += result.appeal;
            player.coins += 4 + Math.floor(result.appeal / 2);
        }
        const top = Math.max(...this.players.map(p => p.shown.appeal));
        if (this.players.length > 1 && top > 0) {
            this.players.filter(p => p.shown.appeal === top).forEach(p => {
                p.shown.best = true;
                p.reputation += 2;
            });
        }
        this.log(`営業${this.round}回目：${this.players.map(p => `${p.name} 人気${p.shown.appeal}${p.shown.best ? '+2' : ''}`).join('、')}`);
        this.events++;
        if (this.round >= ROUNDS) return this.finish();
        this.round++;
        if (this.market.length && this.deck.length) {
            this.deck.unshift(this.market.shift());
            this.market.push(this.deck.pop());
        }
        this.first = (this.first + 1) % this.players.length;
        this.turn = this.first;
        this.done = 0;
        return undefined;
    }

    finish() {
        this.phase = 'end';
        if (this.players.length === 1) {
            const [p] = this.players;
            this.winners = p.reputation >= SOLO_TARGET ? [0] : [];
            this.log(`ゲーム終了：評判${p.reputation}。${this.winners.length ? '成功' : `目標の${SOLO_TARGET}に届きません`}`);
            return;
        }
        const value = (p) => p.reputation * 1000 + p.coins;
        const best = Math.max(...this.players.map(value));
        this.winners = this.players.filter(p => value(p) === best).map(p => p.id);
        this.log(`ゲーム終了：${this.winners.map(id => this.players[id].name).join('・')}の${this.winners.length > 1 ? '引き分け' : '勝ち'}`);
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
