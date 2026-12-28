/**
 * クロキノールの進行（2人）
 * 物理と反則の裁きは physics.js。ここでは、席・回・点、操作の受け付けと記録、出来事の記録を受け持つ
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（乱数は、最初の先手と CPU の揺れだけに使う）
 *
 * - 1回は、1人8個。交互に1個ずつ弾く。先手は回ごとに入れ替わる
 * - 全部弾いたら、盤の上の円盤（15・10・5点）と穴に入れた数（20点）を数え、点の多い側が「差」だけを得点する
 * - 合計が目標の点（50 か 100。はじめは 100）に届いたら勝ち。30回で決まらなければ、合計の多い側の勝ち（同じなら引き分け）
 */
import { createSeed, createRandom } from './random.js';
import { normalizeShot, runShot, tally } from './physics.js';

export const PLAYER_COUNT = 2;
export const DISCS_PER_PLAYER = 8;
export const TARGETS = [50, 100];
export const DEFAULT_TARGET = 100;
export const MAX_ROUNDS = 30;
export const COMMAND_FIELDS = { flick: ['pos', 'aim', 'power'] };
const MAX_EVENTS = 40;

export const normalizeTarget = (value) => (TARGETS.includes(Number(value)) ? Number(value) : DEFAULT_TARGET);
const copy = (discs) => discs.map(d => ({ id: d.id, seat: d.seat, x: d.x, y: d.y }));

export default class Game {
    // players: [{ name, isCPU }]（2人）、options: { seed, target }
    constructor(players, options = {}) {
        if (players.length !== PLAYER_COUNT) throw new Error('2人で遊びます');
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed, target: normalizeTarget(options.target) };
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU }));
        this.state = {
            round: 0,
            first: createRandom(seed)() < 0.5 ? 0 : 1,
            shots: [0, 0],
            discs: [],
            holes: [0, 0],          // この回に穴へ入れた数
            nextId: 1,
            history: [],            // 回ごとの { points: [席0, 席1], gain: [席0, 席1] }
            totals: [0, 0],
            result: null            // { winners, totals }
        };
        this.commands = [];
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
    }

    get current() {
        if (this.isOver()) return null;
        const n = this.state.shots[0] + this.state.shots[1];
        return n % 2 === 0 ? this.state.first : 1 - this.state.first;
    }

    discsLeft(seat) {
        return DISCS_PER_PLAYER - this.state.shots[seat];
    }

    isOver() {
        return !!this.state.result;
    }

    get winner() {
        const r = this.state.result;
        return r && r.winners.length === 1 ? r.winners[0] : null;
    }

    actors() {
        return this.isOver() ? [] : [this.current];
    }

    // CPU が選べないときの予備
    legalActions() {
        return this.isOver() ? [] : [{ type: 'flick', pos: 0, aim: 0, power: 0.4 }];
    }

    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.isOver()) return this.fail('ゲームは終わっています');
        if (playerId !== 0 && playerId !== 1) return this.fail('席が正しくありません');
        if (!command || typeof command !== 'object' || command.type !== 'flick') return this.fail('操作が正しくありません');
        if (playerId !== this.current) return this.fail('あなたの番ではありません');
        const { shot, error } = normalizeShot(command);
        if (error) return this.fail(error);

        const s = this.state;
        const id = s.nextId;
        const before = copy(s.discs);
        const result = runShot(s.discs, shot, playerId, id);
        s.discs = result.discs.sort((a, b) => a.id - b.id);
        for (const h of result.holes) s.holes[h.seat]++;
        s.nextId++;
        s.shots[playerId]++;
        this.commands.push({ playerId, command: { type: 'flick', ...shot } });
        this.emit({
            type: 'flick', seat: playerId, id, round: s.round, shot, before, after: copy(s.discs),
            valid: result.valid, holes: result.holes, removed: result.removed, opposed: before.some(d => d.seat !== playerId)
        });
        if (s.shots[0] + s.shots[1] >= DISCS_PER_PLAYER * PLAYER_COUNT) this.finishRound();
        return true;
    }

    finishRound() {
        const s = this.state;
        const points = tally(s.discs, s.holes);
        const diff = points[0] - points[1];
        const gain = [Math.max(0, diff), Math.max(0, -diff)];
        s.totals = [s.totals[0] + gain[0], s.totals[1] + gain[1]];
        s.history.push({ points, gain });
        this.emit({ type: 'round', round: s.round, points, gain, totals: [...s.totals], discs: copy(s.discs), holes: [...s.holes] });
        const done = s.totals.some(t => t >= this.options.target) || s.history.length >= MAX_ROUNDS;
        if (done) {
            const winners = s.totals[0] === s.totals[1] ? [0, 1] : [s.totals[0] > s.totals[1] ? 0 : 1];
            s.result = { winners, totals: [...s.totals] };
            this.emit({ type: 'over', winners, totals: [...s.totals] });
            return;
        }
        s.round++;
        s.first = 1 - s.first;
        s.shots = [0, 0];
        s.discs = [];
        s.holes = [0, 0];
    }

    emit(event) {
        this.events.push({ seq: ++this.eventSeq, ...event });
        if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS);
    }

    fail(message) {
        this.lastError = message;
        return false;
    }

    persist() {
        return {
            players: this.players.map(p => ({ name: p.name, isCPU: p.isCPU })),
            options: structuredClone(this.options),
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

// 1打の結果の短い文
export function shotText(event) {
    if (!event.valid) return event.opposed ? '反則：相手の円盤に当たらなかった' : '反則：15点の線まで届かなかった';
    const own = event.holes.filter(h => h.seat === event.seat).length;
    const other = event.holes.length - own;
    if (own) return `20点の穴に入れた${own > 1 ? `（${own}個）` : ''}`;
    if (other) return '相手の円盤を穴に落とした';
    const out = event.removed.filter(r => r.seat !== event.seat).length;
    return out ? `相手の円盤を${out}個はじき出した` : '';
}

export function eventText(event, names) {
    const name = (seat) => names[seat] ?? `席${seat + 1}`;
    if (event.type === 'flick') {
        const t = shotText(event);
        return `${name(event.seat)}の1打${t ? `：${t}` : ''}`;
    }
    if (event.type === 'round') {
        const seat = event.gain[0] > 0 ? 0 : event.gain[1] > 0 ? 1 : null;
        const score = `${event.points[0]}対${event.points[1]}`;
        return seat === null ? `第${event.round + 1}回：${score}で得点なし` : `第${event.round + 1}回：${score}で${name(seat)}が${event.gain[seat]}点`;
    }
    return '';
}
