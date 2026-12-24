/**
 * かな牌ならべの進行（DOM に依存しない。ブラウザ・テスト・オンライン対戦のサーバーで共通）
 * 順番に、手元の牌を盤の縦か横に置いて言葉を作る。全部のつながりが言葉になること
 * 操作：place（置く）・exchange（牌を交換して手番を終える）・pass
 * 山がなくなって誰かが手元を使い切るか、点のない手番（交換・パス）が人数×3回続くと終わる
 */

import { createSeed, createRandom, shuffle } from './random.js';
import { TILE_COUNTS, TILE_POINTS } from './tiles.js';
import { SIZE, RACK_SIZE, evaluate } from './rules.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const SCORELESS_ROUNDS = 3;
export const PLAYER_COMMANDS = ['place', 'exchange', 'pass'];

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, cpuLevel }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed };
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU }));
        this.bag = shuffle(Object.entries(TILE_COUNTS).flatMap(([tile, n]) => Array(n).fill(tile)), this.random);
        this.racks = this.players.map(() => this.bag.splice(0, RACK_SIZE));
        this.board = Array(SIZE * SIZE).fill(null);
        this.scores = this.players.map(() => 0);
        this.turn = 0;
        this.scoreless = 0;
        this.phase = 'play';
        this.winners = null;
        this.last = null;      // { type, seat, words, points, cells, count }
        this.commands = [];
        this.logs = [];
        this.lastError = null;
    }

    isOver() {
        return this.phase === 'end';
    }

    applyCommand(seat, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!command || typeof command !== 'object' || !PLAYER_COMMANDS.includes(command.type)) return this.fail('今はその操作はできません');
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        let record;
        if (command.type === 'place') {
            record = this.place(seat, command.tiles);
        } else if (command.type === 'exchange') {
            record = this.exchange(seat, command.tiles);
        } else {
            this.last = { type: 'pass', seat, words: [], points: 0, cells: [], count: 0 };
            this.log(`${this.players[seat].name}：パス`);
            this.scoreless += 1;
            record = { type: 'pass' };
        }
        if (!record) return false;
        this.commands.push({ playerId: seat, command: record });
        if (this.phase !== 'end') {
            if (this.scoreless >= this.players.length * SCORELESS_ROUNDS) this.finish(null);
            else this.turn = (this.turn + 1) % this.players.length;
        }
        return true;
    }

    place(seat, tiles) {
        const result = evaluate(this.board, this.racks[seat], tiles);
        if (result.error) {
            this.lastError = result.error;
            return null;
        }
        const placed = tiles.map(({ at, tile }) => ({ at, tile }));
        for (const { at, tile } of placed) {
            this.board[at] = tile;
            this.racks[seat].splice(this.racks[seat].indexOf(tile), 1);
        }
        this.racks[seat].push(...this.bag.splice(0, RACK_SIZE - this.racks[seat].length));
        this.scores[seat] += result.points;
        this.scoreless = 0;
        const words = result.words.map(({ text, points }) => ({ text, points }));
        this.last = { type: 'place', seat, words, points: result.points, cells: placed.map((t) => t.at), count: placed.length };
        this.log(`${this.players[seat].name}：${words.map((w) => w.text).join('、')}（${result.points}点）`);
        if (!this.racks[seat].length) this.finish(seat);
        return { type: 'place', tiles: placed };
    }

    exchange(seat, tiles) {
        const rack = [...this.racks[seat]];
        if (!Array.isArray(tiles) || !tiles.length) return this.refuse('交換する牌を選んでください');
        for (const tile of tiles) {
            const index = rack.indexOf(tile);
            if (index < 0) return this.refuse('手元にない牌です');
            rack.splice(index, 1);
        }
        if (tiles.length > this.bag.length) return this.refuse(`山の残りは${this.bag.length}枚です`);
        const fresh = this.bag.splice(0, tiles.length);
        this.racks[seat] = [...rack, ...fresh];
        // 返した牌は、山に混ぜる
        this.bag = shuffle([...this.bag, ...tiles], this.random);
        this.scoreless += 1;
        this.last = { type: 'exchange', seat, words: [], points: 0, cells: [], count: tiles.length };
        this.log(`${this.players[seat].name}：${tiles.length}枚を交換`);
        return { type: 'exchange', tiles: [...tiles] };
    }

    // 残った牌の点を引く。使い切った人には、みんなの残りの点を足す
    finish(outSeat) {
        const rests = this.racks.map((rack) => rack.reduce((sum, tile) => sum + TILE_POINTS[tile], 0));
        rests.forEach((rest, seat) => { this.scores[seat] -= rest; });
        if (outSeat !== null) this.scores[outSeat] += rests.reduce((a, b) => a + b, 0);
        const best = Math.max(...this.scores);
        this.winners = this.players.map((p) => p.id).filter((seat) => this.scores[seat] === best);
        this.phase = 'end';
        this.log(`終了：${this.winners.map((seat) => this.players[seat].name).join('・')}の勝ち`);
    }

    log(text) {
        this.logs.push(text);
    }

    refuse(message) {
        this.lastError = message;
        return null;
    }

    fail(message) {
        this.lastError = message;
        return false;
    }

    persist() {
        return {
            players: this.players.map((p) => ({ name: p.name, isCPU: p.isCPU })),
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
