/**
 * どうぶつ園づくりのゲームの進行（盤の決まりは zoo.js）
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（タイルの順はシードから決まる）
 *
 * 番には、タイルを1枚取って置く・囲いを作る・柵を集める のどれか1つ。全員が同じ回数の番をしたら終わり
 */

import { createSeed, createRandom, shuffle } from './random.js';
import { ANIMALS, FACILITIES, SHAPES, CELLS, shapeCells, fenceCost, tileCells, putTile, scoreOf, posName } from './zoo.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const MARKET = 4;
export const WOOD = 5;
export const WOOD_MAX = 16;
export const START_FENCES = 6;
export const OPTIONS = [{ key: 'length', label: '長さ', values: [{ value: '14', label: '14番' }, { value: '10', label: '10番' }], default: '14' }];
export const ANIMAL_COPIES = 12;
export const FACILITY_COPIES = 7;
export const BAG = [
    ...ANIMALS.flatMap((_, id) => Array.from({ length: ANIMAL_COPIES }, () => ({ kind: 'animal', id }))),
    ...Object.keys(FACILITIES).flatMap(kind => Array.from({ length: FACILITY_COPIES }, () => ({ kind })))
];
const MAX_LOGS = 300;

export const COMMAND_FIELDS = { tile: ['slot', 'cell'], fence: ['shape', 'cell'], wood: [] };
export const PLAYER_COMMANDS = Object.keys(COMMAND_FIELDS);

export const tileName = (tile) => (tile.kind === 'animal' ? ANIMALS[tile.id].name : FACILITIES[tile.kind].name);

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, length, cpuLevel }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        const length = OPTIONS[0].values.some(v => v.value === options.length) ? options.length : OPTIONS[0].default;
        this.options = { seed, length };
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, grid: Array(CELLS).fill(null), fences: START_FENCES, areas: 0, total: 0 }));
        this.bag = shuffle(BAG.map(t => ({ ...t })), this.random);
        this.market = this.bag.splice(0, MARKET);
        this.rounds = Number(length);
        this.turns = 0;
        this.turn = Math.floor(this.random() * this.players.length);
        this.phase = 'turn';
        this.winners = [];
        this.last = null;
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;
        this.lastError = null;
        this.log(`${this.players[this.turn].name}から始めます`);
    }

    // 今の回（1から）
    get round() {
        return Math.min(this.rounds, Math.floor(this.turns / this.players.length) + 1);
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
        if (!this[`do_${command.type}`](seat, recorded)) return false;
        this.commands.push({ playerId: seat, command: recorded });
        return true;
    }

    do_tile(seat, { slot, cell }) {
        const tile = Number.isInteger(slot) ? this.market[slot] : null;
        if (!tile) return this.fail('タイルを選んでください');
        const player = this.players[seat];
        if (!tileCells(player.grid, tile).includes(cell)) return this.fail('そこには置けません');
        const born = putTile(player.grid, tile, cell);
        if (this.bag.length) this.market[slot] = this.bag.pop();
        else this.market.splice(slot, 1);
        this.log(`${player.name}：${posName(cell)}に${tileName(tile)}${born ? '。子が生まれた' : ''}`);
        this.endTurn({ seat, type: 'tile', cell, born });
        return true;
    }

    do_fence(seat, { shape, cell }) {
        const player = this.players[seat];
        const cells = shapeCells(player.grid, shape, cell);
        if (!cells) return this.fail('そこには囲いを作れません');
        const cost = fenceCost(player.grid, cells);
        if (cost > player.fences) return this.fail('柵が足りません');
        player.fences -= cost;
        player.areas++;
        cells.forEach(c => { player.grid[c] = { area: player.areas, animal: null }; });
        this.log(`${player.name}：${posName(cell)}に${SHAPES[shape].name}の囲い（柵${cost}本）`);
        this.endTurn({ seat, type: 'fence', cell, born: false });
        return true;
    }

    do_wood(seat) {
        const player = this.players[seat];
        player.fences = Math.min(WOOD_MAX, player.fences + WOOD);
        // 市場が同じ顔ぶれのまま続かないように、いちばん古いタイルを流す
        if (this.bag.length) {
            this.market.shift();
            this.market.push(this.bag.pop());
        }
        this.log(`${player.name}：柵を集める`);
        this.endTurn({ seat, type: 'wood', cell: null, born: false });
        return true;
    }

    endTurn(last) {
        this.last = last;
        this.turns++;
        if (this.turns >= this.rounds * this.players.length) return this.finish();
        this.turn = (this.turn + 1) % this.players.length;
        return undefined;
    }

    finish() {
        this.players.forEach(p => { p.total = scoreOf(p.grid).total; });
        const best = Math.max(...this.players.map(p => p.total));
        this.winners = this.players.filter(p => p.total === best).map(p => p.id);
        this.phase = 'end';
        this.log(`ゲーム終了：${this.winners.map(id => this.players[id].name).join('・')}が ${best} 点で${this.winners.length > 1 ? '引き分け' : '勝ち'}`);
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
