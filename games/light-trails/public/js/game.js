/**
 * 光の跡：対局の進行（DOM に依存しない。ブラウザ・テスト・オンライン対戦のサーバーで共通）
 *
 * 盤のマスを、全員が同時に向きを選んで1マスずつ進む。通ったマスは壁になる
 * - 向きは、今の向きの反対（真後ろ）は選べない
 * - 盤の外・障害物・だれかの跡（自分のも、相手の今いるマスも）に入ったら脱落
 * - 同じマスへ2人以上が入ったら、その全員が脱落
 * - 残りが1人以下になったら1回戦が終わる。残った人が1勝。だれも残らなければ引き分け（だれにも入らない）
 * - 目標の勝ち数に先に着いた人の勝ち。回数の上限（勝ち数×人数×3）に達したら、勝ち数の多い人の勝ち（同数は引き分け）
 *
 * 受け付けた操作を commands に記録し、Game.replay で同じ対局を再現する（障害物は種と回数から決まる）
 */

import { createSeed, createRandom } from './random.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const SIZES = { small: 9, standard: 13, large: 17 };
export const WIN_CHOICES = [1, 2, 3, 5];
export const DEFAULT_WINS = 2;
export const OBSTACLE_CHOICES = ['none', 'some'];
// 向き：0 上・1 右・2 下・3 左
export const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
export const DIR_NAMES = ['上', '右', '下', '左'];
export const COMMAND_FIELDS = { move: ['dir'] };
const MAX_LOGS = 200;

export const normalizeSize = (value) => (Object.hasOwn(SIZES, value) ? value : 'standard');
export const normalizeWins = (value) => (WIN_CHOICES.includes(Number(value)) ? Number(value) : DEFAULT_WINS);
export const normalizeObstacles = (value) => (value === 'some' ? 'some' : 'none');
export const reverseOf = (dir) => (dir + 2) % 4;

// 始める位置と向き（盤の中心を軸に、90度ずつ回した位置）。席の順は、左・右・上・下
export function startsFor(n, count) {
    const mid = (n - 1) / 2;
    const all = [
        { x: 1, y: mid + 1, dir: 1 },
        { x: n - 2, y: mid - 1, dir: 3 },
        { x: mid - 1, y: 1, dir: 2 },
        { x: mid + 1, y: n - 2, dir: 0 }
    ];
    return all.slice(0, count);
}

// 障害物：90度ずつ回しても同じ形になるように置く。始める位置の近くは空け、空いたマスがひとつながりでなければ置き直す
export function createWalls(n, random) {
    const starts = startsFor(n, MAX_PLAYERS);
    const near = (x, y) => starts.some(s => Math.abs(s.x - x) + Math.abs(s.y - y) <= 2);
    const groups = Math.max(2, Math.round((n * n) / 45));
    for (let attempt = 0; attempt < 30; attempt++) {
        const walls = new Set();
        for (let i = 0; i < groups; i++) {
            let x = Math.floor(random() * n);
            let y = Math.floor(random() * n);
            const cells = [];
            for (let r = 0; r < 4; r++) {
                cells.push([x, y]);
                [x, y] = [n - 1 - y, x];
            }
            if (cells.some(([cx, cy]) => near(cx, cy))) continue;
            cells.forEach(([cx, cy]) => walls.add(cy * n + cx));
        }
        if (walls.size && connected(n, walls)) return [...walls].sort((a, b) => a - b);
    }
    return [];
}

function connected(n, walls) {
    let first = 0;
    while (walls.has(first)) first++;
    const seen = new Set([first]);
    const queue = [first];
    while (queue.length) {
        const cell = queue.pop();
        const x = cell % n;
        const y = Math.floor(cell / n);
        for (const [dx, dy] of DIRS) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= n || ny >= n) continue;
            const next = ny * n + nx;
            if (walls.has(next) || seen.has(next)) continue;
            seen.add(next);
            queue.push(next);
        }
    }
    return seen.size === n * n - walls.size;
}

class Game {
    // players: [{ name, isCPU, cpuLevel }]、options: { seed, size, obstacles, wins }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = {
            ...options, seed,
            size: normalizeSize(options.size),
            obstacles: normalizeObstacles(options.obstacles),
            wins: normalizeWins(options.wins)
        };
        this.n = SIZES[this.options.size];
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, cpuLevel: p.cpuLevel ?? null }));
        this.wins = this.players.map(() => 0);
        this.round = 0;
        this.maxRounds = this.options.wins * this.players.length * 3;
        this.phase = 'play';        // play・end
        this.winners = [];
        this.lastRound = null;      // 直前に終わった回の盤面（結果を見せるため）
        this.ply = 0;               // 全員が進んだ回数（通し）
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;
        this.lastError = null;
        this.newRound();
    }

    newRound() {
        this.round++;
        this.turn = 0;
        const n = this.n;
        const random = createRandom((this.options.seed ^ Math.imul(this.round, 0x9E3779B1)) >>> 0);
        this.walls = this.options.obstacles === 'some' ? createWalls(n, random) : [];
        this.blocked = new Array(n * n).fill(false);
        this.walls.forEach(c => { this.blocked[c] = true; });
        this.riders = startsFor(n, this.players.length).map(s => {
            const cell = s.y * n + s.x;
            this.blocked[cell] = true;
            return { dir: s.dir, alive: true, path: [cell] };
        });
        this.choices = this.players.map(() => null);
    }

    isOver() {
        return this.phase === 'end';
    }

    // まだ向きを選んでいない、残っている人（同時に選ぶので、全員が並ぶ）
    actors() {
        return this.isOver() ? [] : this.riders.flatMap((r, i) => (r.alive && this.choices[i] === null ? [i] : []));
    }

    // seat が向き dir で進んだときのマス。盤の外なら null
    target(seat, dir) {
        const n = this.n;
        const head = this.riders[seat].path.at(-1);
        const x = (head % n) + DIRS[dir][0];
        const y = Math.floor(head / n) + DIRS[dir][1];
        return x < 0 || y < 0 || x >= n || y >= n ? null : y * n + x;
    }

    applyCommand(seat, command) {
        this.lastError = null;
        if (this.isOver()) return this.fail('ゲームは終わっています');
        const rider = this.riders[seat];
        if (!rider) return this.fail('参加していません');
        if (!rider.alive) return this.fail('この回は脱落しています');
        if (this.choices[seat] !== null) return this.fail('もう向きを選んでいます');
        if (command?.type !== 'move' || ![0, 1, 2, 3].includes(command.dir)) return this.fail('操作が正しくありません');
        if (command.dir === reverseOf(rider.dir)) return this.fail('真後ろには進めません');
        this.commands.push({ playerId: seat, command: { type: 'move', dir: command.dir } });
        this.choices[seat] = command.dir;
        if (this.actors().length === 0) this.resolve();
        return true;
    }

    // 全員がそろった：いっせいに1マス進む
    resolve() {
        const movers = this.riders.flatMap((r, i) => (r.alive ? [i] : []));
        const targets = new Map(movers.map(i => [i, this.target(i, this.choices[i])]));
        const crashed = movers.filter(i => {
            const t = targets.get(i);
            return t === null || this.blocked[t] || movers.some(j => j !== i && targets.get(j) === t);
        });
        movers.forEach(i => {
            const rider = this.riders[i];
            rider.dir = this.choices[i];
            if (crashed.includes(i)) rider.alive = false;
        });
        movers.filter(i => !crashed.includes(i)).forEach(i => {
            this.riders[i].path.push(targets.get(i));
            this.blocked[targets.get(i)] = true;
        });
        this.choices = this.players.map(() => null);
        this.turn++;
        this.ply++;
        const alive = movers.filter(i => !crashed.includes(i));
        if (alive.length <= 1) this.finishRound(alive[0] ?? null, crashed);
    }

    finishRound(winner, crashed) {
        if (winner !== null) this.wins[winner]++;
        this.lastRound = {
            round: this.round, winner, crashed, turns: this.turn, walls: [...this.walls],
            riders: this.riders.map(r => ({ dir: r.dir, alive: r.alive, path: [...r.path] }))
        };
        this.log(`第${this.round}回：${winner === null ? '引き分け' : `${this.players[winner].name}の勝ち`}（${this.turn}手）`);
        const best = Math.max(...this.wins);
        if (best >= this.options.wins || this.round >= this.maxRounds) {
            this.phase = 'end';
            this.winners = this.wins.flatMap((w, i) => (w === best ? [i] : []));
            this.log(this.winners.length === 1 ? `${this.players[this.winners[0]].name}の勝ちです` : '引き分けです');
            return;
        }
        this.newRound();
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

export default Game;
