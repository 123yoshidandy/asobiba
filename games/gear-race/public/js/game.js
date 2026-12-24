/**
 * ギアの競走のゲームの進行（コースの決まりは track.js）
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（札の順はシードから決まる）
 *
 * 番には、全員が plan（ギアと札）を出し、そろったら前の車から順に進む。熱の札は 0
 */

import { createSeed, createRandom, shuffle } from './random.js';
import { LAP, TRACKS, drive, slipFrom } from './track.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 5;
export const HAND = 6;
export const ENGINE = 6;
export const HEAT = 0;
export const DECK = [1, 1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 4, 5, HEAT];
export const MAX_TURNS = 60;
export const OPTIONS = [
    { key: 'course', label: 'コース', values: Object.entries(TRACKS).map(([value, t]) => ({ value, label: t.name })), default: 'port' },
    { key: 'laps', label: '長さ', values: [{ value: '1', label: '1周' }, { value: '2', label: '2周' }], default: '2' }
];
const MAX_LOGS = 300;

export const COMMAND_FIELDS = { plan: ['gear', 'cards'] };
export const PLAYER_COMMANDS = Object.keys(COMMAND_FIELDS);

export const canShift = (from, to, engine) => Number.isInteger(to) && to >= 1 && to <= 4 && (Math.abs(to - from) <= 1 || (Math.abs(to - from) === 2 && engine >= 1));
export const needCards = (gear, hand) => Math.min(gear, hand.filter(c => c !== HEAT).length);
export const coolOf = (gear) => (gear === 1 ? 2 : gear === 2 ? 1 : 0);

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, course, laps, cpuLevel }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed };
        OPTIONS.forEach(o => { this.options[o.key] = o.values.some(v => v.value === options[o.key]) ? options[o.key] : o.default; });
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        this.random = createRandom(seed);
        this.goal = Number(this.options.laps) * LAP;
        this.players = players.map((p, id) => {
            const deck = shuffle([...DECK], this.random);
            return { id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, gear: 1, engine: ENGINE, progress: 0, hand: deck.splice(0, HAND), deck, discard: [], plan: null };
        });
        this.order = shuffle(this.players.map(p => p.id), this.random); // 前の車から
        this.turns = 0;
        this.phase = 'plan';
        this.winners = [];
        this.last = null;
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;
        this.lastError = null;
        this.log(`${TRACKS[this.options.course].name}の${this.options.laps}周。出発！`);
    }

    isOver() {
        return this.phase === 'end';
    }

    actors() {
        return this.phase === 'end' ? [] : this.players.filter(p => !p.plan).map(p => p.id);
    }

    applyCommand(seat, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (command?.type !== 'plan') return this.fail('今はその操作はできません');
        const player = this.players[seat];
        if (!player) return this.fail('参加していません');
        if (player.plan) return this.fail('もう決めています');
        const { gear, cards } = command;
        if (!canShift(player.gear, gear, player.engine)) return this.fail('そのギアには変えられません');
        if (!Array.isArray(cards) || cards.length !== needCards(gear, player.hand)) return this.fail(`札を${needCards(gear, player.hand)}枚選んでください`);
        const rest = [...player.hand];
        for (const card of cards) {
            const at = rest.indexOf(card);
            if (card === HEAT || at < 0) return this.fail('手札にない札です');
            rest.splice(at, 1);
        }
        player.plan = { gear, cards: [...cards] };
        this.commands.push({ playerId: seat, command: { type: 'plan', gear, cards: [...cards] } });
        if (this.players.every(p => p.plan)) this.resolve();
        return true;
    }

    resolve() {
        const moves = [];
        const course = this.options.course;
        for (const seat of this.order) {
            const player = this.players[seat];
            const { gear, cards } = player.plan;
            const shift = Math.abs(gear - player.gear) === 2 ? 1 : 0;
            this.payHeat(player, shift);
            player.gear = gear;
            for (const card of cards) player.hand.splice(player.hand.indexOf(card), 1);
            player.discard.push(...cards);
            const speed = cards.reduce((a, b) => a + b, 0);
            const from = player.progress;
            const result = drive(course, from, speed, player.engine);
            this.payHeat(player, result.cost);
            const others = this.players.filter(p => p !== player).map(p => p.progress);
            const slip = result.spin ? 0 : slipFrom(course, result.to, speed, others);
            player.progress = Math.max(from, result.to + slip);
            if (result.spin) player.gear = 1;
            let cooled = 0;
            while (cooled < coolOf(gear) && player.hand.includes(HEAT)) {
                player.hand.splice(player.hand.indexOf(HEAT), 1);
                player.engine++;
                cooled++;
            }
            moves.push({ seat, gear, cards, speed, from, to: player.progress, slip, heat: shift + result.cost, spin: result.spin, cooled });
            const notes = [result.cost + shift ? `熱+${result.cost + shift}` : '', slip ? '後ろに付いた' : '', cooled ? `熱-${cooled}` : '', result.spin ? 'スピン' : ''].filter(Boolean);
            this.log(`${player.name}：ギア${gear}で速さ${speed}${notes.length ? `（${notes.join('・')}）` : ''}`);
        }
        for (const player of this.players) {
            player.plan = null;
            while (player.hand.length < HAND && (player.deck.length || player.discard.length)) {
                if (!player.deck.length) player.deck = shuffle(player.discard.splice(0), this.random);
                player.hand.push(player.deck.pop());
            }
        }
        // 前の車ほど先。同じ距離なら、先にいた（先に着いた）車が前
        const was = new Map(this.order.map((seat, i) => [seat, i]));
        const moved = new Map(moves.map((m, i) => [m.seat, m.to === m.from ? -1 : i]));
        this.order.sort((a, b) => this.players[b].progress - this.players[a].progress || moved.get(a) - moved.get(b) || was.get(a) - was.get(b));
        this.turns++;
        this.last = { n: this.turns, moves };
        if (this.players.some(p => p.progress >= this.goal) || this.turns >= MAX_TURNS) this.finish();
    }

    payHeat(player, count) {
        player.engine -= count;
        for (let i = 0; i < count; i++) player.discard.push(HEAT);
    }

    finish() {
        this.phase = 'end';
        this.winners = [this.order[0]];
        this.log(`ゲーム終了：${this.players[this.order[0]].name}の勝ち`);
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
