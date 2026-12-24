/**
 * しまじま合戦の進行（地図は map.js）
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配置とさいころはシードから決まる）
 *
 * 番の流れ：place（増兵）→ attack（攻撃。取ったら occupy で進める兵を決める）→ move（移動は1回）
 */

import { createSeed, createRandom, shuffle } from './random.js';
import { COUNT, ISLANDS, MEMBERS, NEIGHBORS, TERRITORIES } from './map.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 5;
export const OPTIONS = [{ key: 'rule', label: '勝ち方', values: [{ value: 'short', label: '短い' }, { value: 'long', label: '全部取る' }], default: 'short' }];
export const ROUND_LIMIT = { short: 15, long: 40 };
// 短い版で勝ちになる領地の数（人数ごと）
export const GOALS = { 2: 18, 3: 14, 4: 12, 5: 11 };
// はじめに1領地1人のほかに配る兵（後の番ほど1人多い）
const EXTRA = { 2: 12, 3: 10, 4: 8, 5: 6 };
export const COMMAND_FIELDS = { place: ['to', 'n'], attack: ['from', 'to', 'all'], occupy: ['n'], endAttack: [], move: ['from', 'to', 'n'], skip: [] };
export const PLAYER_COMMANDS = Object.keys(COMMAND_FIELDS);
const MAX_LOGS = 300;

const isSpot = (i) => Number.isInteger(i) && i >= 0 && i < COUNT;

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, rule, cpuLevel }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed, rule: options.rule === 'long' ? 'long' : 'short' };
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, out: false }));
        this.goal = this.options.rule === 'long' ? COUNT : GOALS[players.length];
        this.rounds = ROUND_LIMIT[this.options.rule];
        this.deal();
        this.turn = 0;
        this.round = 1;
        this.winners = [];
        this.reason = null;
        this.last = null;
        this.events = 0;
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;
        this.lastError = null;
        this.log(`${this.players[0].name}から始めます`);
        this.startTurn();
    }

    // 領地を順に配り（余りは後の番から）、残りの兵をでたらめに置く
    deal() {
        const n = this.players.length;
        this.owner = Array(COUNT).fill(0);
        this.armies = Array(COUNT).fill(1);
        shuffle(TERRITORIES.map((_, i) => i), this.random).forEach((spot, k) => { this.owner[spot] = n - 1 - (k % n); });
        for (let seat = 0; seat < n; seat++) {
            const own = this.spotsOf(seat);
            for (let k = 0; k < EXTRA[n] + seat; k++) this.armies[own[Math.floor(this.random() * own.length)]]++;
        }
    }

    startTurn() {
        this.phase = 'place';
        this.reserve = this.income(this.turn);
        this.battle = null;
        this.pending = null;
    }

    isOver() {
        return this.phase === 'end';
    }

    actors() {
        return this.phase === 'end' ? [] : [this.turn];
    }

    // ---- 調べる ----

    spotsOf(seat) {
        return this.owner.flatMap((o, i) => (o === seat ? [i] : []));
    }

    countOf(seat) {
        return this.owner.reduce((n, o) => n + (o === seat ? 1 : 0), 0);
    }

    armiesOf(seat) {
        return this.owner.reduce((n, o, i) => n + (o === seat ? this.armies[i] : 0), 0);
    }

    ownsIsland(seat, island) {
        return MEMBERS[island].every(i => this.owner[i] === seat);
    }

    // 番の始めにもらえる兵
    income(seat) {
        const bonus = ISLANDS.reduce((sum, island, i) => sum + (this.ownsIsland(seat, i) ? island.bonus : 0), 0);
        return Math.max(3, Math.floor(this.countOf(seat) / 3)) + bonus;
    }

    canAttack(seat, from, to) {
        return isSpot(from) && isSpot(to) && this.owner[from] === seat && this.owner[to] !== seat
            && this.armies[from] >= 2 && NEIGHBORS[from].includes(to);
    }

    // 自分の領地だけをたどって行けるところ
    reach(from) {
        const seat = this.owner[from];
        const seen = new Set([from]);
        const queue = [from];
        while (queue.length) {
            for (const next of NEIGHBORS[queue.shift()]) {
                if (seen.has(next) || this.owner[next] !== seat) continue;
                seen.add(next);
                queue.push(next);
            }
        }
        seen.delete(from);
        return [...seen];
    }

    // ---- 操作 ----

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

    do_place(seat, { to, n }) {
        if (this.phase !== 'place') return this.fail('今は増兵できません');
        if (!isSpot(to) || this.owner[to] !== seat) return this.fail('自分の領地を選んでください');
        if (!Number.isInteger(n) || n < 1 || n > this.reserve) return this.fail('置く兵の数が正しくありません');
        this.armies[to] += n;
        this.reserve -= n;
        this.log(`${this.players[seat].name}：${TERRITORIES[to].name}に${n}人`);
        this.event('place', { seat, to, n });
        if (this.reserve === 0) this.phase = 'attack';
        return true;
    }

    roll(count) {
        return Array.from({ length: count }, () => 1 + Math.floor(this.random() * 6)).sort((a, b) => b - a);
    }

    do_attack(seat, { from, to, all }) {
        if (this.phase !== 'attack') return this.fail('今は攻撃できません');
        if (!this.canAttack(seat, from, to)) return this.fail('そこは攻撃できません');
        if (all !== null && typeof all !== 'boolean') return this.fail('今はその操作はできません');
        const foe = this.owner[to];
        const lost = [0, 0];
        let att;
        let def;
        do {
            att = this.roll(Math.min(3, this.armies[from] - 1));
            def = this.roll(Math.min(2, this.armies[to]));
            for (let i = 0; i < Math.min(att.length, def.length); i++) {
                const side = att[i] > def[i] ? 1 : 0;   // 同じ目は守りの勝ち
                lost[side]++;
                this.armies[side ? to : from]--;
            }
        } while (all && this.armies[to] > 0 && this.armies[from] > 1);
        const taken = this.armies[to] === 0;
        this.battle = { from, to, att, def, lost, taken };
        this.event('attack', { seat, from, to, taken });
        this.log(`${this.players[seat].name}：${TERRITORIES[from].name}→${TERRITORIES[to].name}（失った兵 攻${lost[0]}・守${lost[1]}）${taken ? ' 取った' : ''}`);
        if (!taken) return true;
        this.owner[to] = seat;
        // 振ったさいころの数は進める（残りが少なければ、残り全部）
        const max = this.armies[from] - 1;
        const min = Math.min(att.length, max);
        if (this.countOf(foe) === 0) {
            this.players[foe].out = true;
            this.log(`${this.players[foe].name}は領地をすべて失いました`);
        }
        this.pending = { from, to, min, max };
        this.phase = 'occupy';
        if (min === max) this.advance(min);
        return true;
    }

    do_occupy(seat, { n }) {
        if (this.phase !== 'occupy') return this.fail('今はその操作はできません');
        if (!Number.isInteger(n) || n < this.pending.min || n > this.pending.max) return this.fail('進める兵の数が正しくありません');
        this.advance(n);
        return true;
    }

    advance(n) {
        const { from, to } = this.pending;
        this.armies[from] -= n;
        this.armies[to] += n;
        this.pending = null;
        this.phase = 'attack';
        const seat = this.turn;
        if (this.countOf(seat) >= this.goal || this.players.every(p => p.id === seat || p.out)) this.finish([seat], 'goal');
    }

    do_endAttack() {
        if (this.phase !== 'attack') return this.fail('今はその操作はできません');
        this.phase = 'move';
        return true;
    }

    do_move(seat, { from, to, n }) {
        if (this.phase !== 'move') return this.fail('今は移動できません');
        if (!isSpot(from) || !isSpot(to) || this.owner[from] !== seat || !this.reach(from).includes(to)) return this.fail('そこへは移動できません');
        if (!Number.isInteger(n) || n < 1 || n >= this.armies[from]) return this.fail('動かす兵の数が正しくありません');
        this.armies[from] -= n;
        this.armies[to] += n;
        this.log(`${this.players[seat].name}：${TERRITORIES[from].name}から${TERRITORIES[to].name}へ${n}人`);
        this.event('move', { seat, from, to, n });
        this.endTurn();
        return true;
    }

    do_skip() {
        if (this.phase !== 'move') return this.fail('今はその操作はできません');
        this.endTurn();
        return true;
    }

    // ---- 番の進み ----

    endTurn() {
        do {
            if (this.turn === this.players.length - 1) {
                if (this.round >= this.rounds) return this.finishByCount();
                this.round++;
            }
            this.turn = (this.turn + 1) % this.players.length;
        } while (this.players[this.turn].out);
        this.startTurn();
        return undefined;
    }

    // 上限まで決まらなければ、領地の数、同じなら兵の数
    finishByCount() {
        const score = (p) => this.countOf(p.id) * 10000 + this.armiesOf(p.id);
        const best = Math.max(...this.players.map(score));
        this.finish(this.players.filter(p => score(p) === best).map(p => p.id), 'limit');
    }

    finish(winners, reason) {
        this.winners = winners;
        this.reason = reason;
        this.phase = 'end';
        this.pending = null;
        this.log(`ゲーム終了：${winners.map(id => this.players[id].name).join('・')}の${winners.length > 1 ? '引き分け' : '勝ち'}`);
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
