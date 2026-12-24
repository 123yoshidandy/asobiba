/**
 * からくり迷路のゲームの進行。DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（盤と宝はシードから決まる）
 *
 * 7×7 の盤。マスは 0〜48（行×7＋列）。偶数の行と列が交わる16枚は動かない。残りの34枚のうち1枚が手元の余り板
 * 板は { shape: 'I'|'L'|'T', rot: 0〜3, treasure: 宝の番号か null }。向きのビットは 北1・東2・南4・西8
 * 押す所は0〜11：0〜2 上から（列1・3・5）、3〜5 右から（行1・3・5）、6〜8 下から（列1・3・5）、9〜11 左から（行1・3・5）
 * 操作：{ type:'turn', slot, rot, to }（余り板を rot の向きで slot から押し込み、to のマスへ歩く）
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const SIZE = 7;
export const CELLS = SIZE * SIZE;
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const SLOTS = 12;
export const TREASURE_NAMES = ['鍵', '冠', '鈴', '星', '月', '花', '魚', '鳥', '舟', '傘', '壺', '剣', '盾', '本', '杯', '灯', '鏡', '笛', '葉', '栗', '貝', '旗', '輪', '珠'];
export const COUNT_OPTIONS = ['short', 'normal', 'all'];
export const MAX_TURNS = 400; // ここまで決まらなければ、宝の多い人の勝ち
export const COMMAND_FIELDS = { turn: ['slot', 'rot', 'to'] };
// 席ごとの家（出発点）。2人なら向かい合う角
export const HOMES = [42, 6, 0, 48];
const MAX_LOGS = 200;

const BASE = { I: 1 | 4, L: 1 | 2, T: 2 | 4 | 8 };
export const openings = (tile) => {
    let mask = BASE[tile.shape];
    for (let i = 0; i < tile.rot; i++) mask = ((mask << 1) | (mask >> 3)) & 15;
    return mask;
};

export const normalizeCount = (value) => (COUNT_OPTIONS.includes(value) ? value : 'normal');
export const treasuresEach = (option, players) => Math.min({ short: 3, normal: 6, all: 24 }[normalizeCount(option)], Math.floor(24 / players));

export const opposite = (slot) => (slot + 6) % SLOTS;

// 押す列（行）の7マス。押し込まれる側が先頭
export function lineOf(slot) {
    const side = Math.floor(slot / 3);
    const n = (slot % 3) * 2 + 1;
    const along = Array.from({ length: SIZE }, (_, i) => i);
    if (side === 0) return along.map((i) => i * SIZE + n);
    if (side === 2) return along.map((i) => (SIZE - 1 - i) * SIZE + n);
    if (side === 3) return along.map((i) => n * SIZE + i);
    return along.map((i) => n * SIZE + (SIZE - 1 - i));
}

// 押したあとの盤・余り板・こまの位置（元は変えない）。押し出された板の上のこまは、反対の端（入ってきた板）へ移る
export function pushBoard(board, spare, pawns, slot, rot) {
    const line = lineOf(slot);
    const next = board.slice();
    next[line[0]] = { ...spare, rot };
    for (let i = 1; i < SIZE; i++) next[line[i]] = board[line[i - 1]];
    const moved = pawns.map((cell) => {
        const at = line.indexOf(cell);
        return at < 0 ? cell : line[(at + 1) % SIZE];
    });
    return { board: next, spare: board[line[SIZE - 1]], pawns: moved };
}

const STEPS = [[1, -SIZE, 4], [2, 1, 8], [4, SIZE, 1], [8, -1, 2]]; // 向き、ずれ、隣の側の向き

// from から通路でつながっているマス（from を含む）
export function reachable(board, from) {
    const masks = board.map(openings);
    const seen = new Array(CELLS).fill(false);
    const list = [from];
    seen[from] = true;
    for (let i = 0; i < list.length; i++) {
        const cell = list[i];
        for (const [bit, step, back] of STEPS) {
            if (!(masks[cell] & bit)) continue;
            if ((bit === 2 && cell % SIZE === SIZE - 1) || (bit === 8 && cell % SIZE === 0)) continue;
            const next = cell + step;
            if (next < 0 || next >= CELLS || seen[next] || !(masks[next] & back)) continue;
            seen[next] = true;
            list.push(next);
        }
    }
    return list;
}

// 動かない16枚（行、列、形、向き）。角は出発点
const FIXED = [
    [0, 0, 'L', 1], [0, 2, 'T', 0], [0, 4, 'T', 0], [0, 6, 'L', 2],
    [2, 0, 'T', 3], [2, 2, 'T', 3], [2, 4, 'T', 0], [2, 6, 'T', 1],
    [4, 0, 'T', 3], [4, 2, 'T', 2], [4, 4, 'T', 1], [4, 6, 'T', 1],
    [6, 0, 'L', 0], [6, 2, 'T', 2], [6, 4, 'T', 2], [6, 6, 'L', 3]
];

// 盤を作る。宝は、動かない丁字12枚・動く丁字6枚・動く角6枚に置く
export function createBoard(random) {
    const board = new Array(CELLS).fill(null);
    const ids = shuffle(Array.from({ length: 24 }, (_, i) => i), random);
    FIXED.forEach(([r, c, shape, rot]) => {
        board[r * SIZE + c] = { shape, rot, treasure: shape === 'T' ? ids.pop() : null };
    });
    const loose = [];
    for (let i = 0; i < 12; i++) loose.push({ shape: 'I', treasure: null });
    for (let i = 0; i < 16; i++) loose.push({ shape: 'L', treasure: i < 6 ? ids.pop() : null });
    for (let i = 0; i < 6; i++) loose.push({ shape: 'T', treasure: ids.pop() });
    const mixed = shuffle(loose, random).map((t) => ({ ...t, rot: Math.floor(random() * 4) }));
    board.forEach((tile, i) => { if (!tile) board[i] = mixed.pop(); });
    return { board, spare: mixed.pop() };
}

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, treasures, cpuLevel }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed, treasures: normalizeCount(options.treasures) };
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        this.random = createRandom(seed);
        const { board, spare } = createBoard(this.random);
        this.board = board;
        this.spare = spare;
        const each = treasuresEach(this.options.treasures, players.length);
        const deck = shuffle(Array.from({ length: 24 }, (_, i) => i), this.random);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU,
            pos: HOMES[id], goals: deck.slice(id * each, (id + 1) * each), found: []
        }));
        this.each = each;
        this.turn = Math.floor(this.random() * players.length);
        this.turns = 0;
        this.phase = 'play';
        this.lastPush = null;   // 直前に押した所
        this.lastMove = null;   // { seat, slot, from, to, got }
        this.winners = [];
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;
        this.lastError = null;
        this.log(`宝は1人${each}つ。${this.players[this.turn].name}から始めます`);
    }

    isOver() {
        return this.phase === 'end';
    }

    actors() {
        return this.phase === 'end' ? [] : [this.turn];
    }

    // 席 seat の今のねらい（残りがなければ null＝家へ帰る）
    targetOf(seat) {
        return this.players[seat].goals[this.players[seat].found.length] ?? null;
    }

    // 押せる所（直前の押しを押し戻すことはできない）
    openSlots() {
        return Array.from({ length: SLOTS }, (_, i) => i).filter((i) => this.lastPush === null || i !== opposite(this.lastPush));
    }

    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[playerId]) return this.fail('参加していません');
        if (!command || typeof command !== 'object' || command.type !== 'turn') return this.fail('操作が正しくありません');
        if (playerId !== this.turn) return this.fail('あなたの番ではありません');
        const { slot, rot, to } = command;
        if (!Number.isInteger(slot) || slot < 0 || slot >= SLOTS) return this.fail('押す所が正しくありません');
        if (!this.openSlots().includes(slot)) return this.fail('直前の手を押し戻すことはできません');
        if (!Number.isInteger(rot) || rot < 0 || rot > 3) return this.fail('板の向きが正しくありません');
        const pushed = pushBoard(this.board, this.spare, this.players.map((p) => p.pos), slot, rot);
        const from = pushed.pawns[playerId];
        if (!Number.isInteger(to) || !reachable(pushed.board, from).includes(to)) return this.fail('そのマスへは行けません');
        this.board = pushed.board;
        this.spare = pushed.spare;
        this.players.forEach((p, i) => { p.pos = pushed.pawns[i]; });
        const player = this.players[playerId];
        player.pos = to;
        this.lastPush = slot;
        this.turns++;
        const target = this.targetOf(playerId);
        const got = target !== null && this.board[to].treasure === target ? target : null;
        if (got !== null) {
            player.found.push(got);
            this.log(`${player.name}が「${TREASURE_NAMES[got]}」を見つけた（${player.found.length}/${this.each}）`);
        }
        this.lastMove = { seat: playerId, slot, from, to, got };
        this.commands.push({ playerId, command: { type: 'turn', slot, rot, to } });
        if (player.found.length === this.each && to === HOMES[playerId]) this.finish([playerId], `${player.name}が家に帰って勝ち`);
        else if (this.turns >= MAX_TURNS) {
            const best = Math.max(...this.players.map((p) => p.found.length));
            const winners = this.players.filter((p) => p.found.length === best).map((p) => p.id);
            this.finish(winners, `${MAX_TURNS}手になったので、宝の多い人の勝ち`);
        } else this.turn = (playerId + 1) % this.players.length;
        return true;
    }

    finish(winners, text) {
        this.phase = 'end';
        this.turn = null;
        this.winners = winners;
        this.log(text);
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
