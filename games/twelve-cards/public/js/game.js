/**
 * 十二枚くらべのゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（札の並びはシードから決まる）
 *
 * 札の位置は 0〜11（4列×3段。列は位置を4で割った余り）。各位置は { v: 数, up: 表か } か、列が消えたあとは null
 * phase：open（最初に2枚開く）→ turn（引くか取る）⇄ drawn（引いた札の置き場所）→ roundEnd / end
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 6;
export const SLOTS = 12;
export const COLS = 4;
export const END_TOTAL = 100;
export const OPTIONS = [{ key: 'length', label: '長さ', values: [{ value: 'full', label: '100点まで' }, { value: 'short', label: '1回だけ' }], default: 'full' }];
// 札の枚数：−2 が5枚、−1 が10枚、0 が15枚、1〜12 が10枚ずつ（150枚）
export const COUNTS = Object.fromEntries(Array.from({ length: 15 }, (_, i) => [i - 2, i === 0 ? 5 : i === 2 ? 15 : 10]));
export const DECK = Object.entries(COUNTS).flatMap(([v, n]) => Array(n).fill(Number(v)));
// 手が終わらないまま続かないように、1ラウンドの番の数に上限を置く（1人あたり）
export const TURN_LIMIT = 40;
const MAX_LOGS = 300;

export const COMMAND_FIELDS = { open: ['slot'], draw: [], take: ['slot'], place: ['slot'], drop: ['slot'], next: [] };
export const PLAYER_COMMANDS = Object.keys(COMMAND_FIELDS);

export const posName = (slot) => `${Math.floor(slot / COLS) + 1}段${(slot % COLS) + 1}列`;

export const gridSum = (grid) => grid.reduce((sum, c) => sum + (c ? c.v : 0), 0);
export const allUp = (grid) => grid.every(c => !c || c.up);

// そろった列（3枚とも表で同じ数）の列番号
export function fullColumns(grid) {
    const cols = [];
    for (let col = 0; col < COLS; col++) {
        const cards = [grid[col], grid[col + COLS], grid[col + COLS * 2]];
        if (cards.every(c => c && c.up && c.v === cards[0].v)) cols.push(col);
    }
    return cols;
}

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, length, cpuLevel }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed, length: options.length === 'short' ? 'short' : 'full' };
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, grid: [], total: 0 }));
        this.round = 0;
        this.ender = null;
        this.winners = [];
        this.lastRound = null;
        this.last = null;           // 直前の操作：{ seat, type, slot, v（公開の札だけ）, cleared }
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;
        this.lastError = null;
        this.setupRound(Math.floor(this.random() * this.players.length));
    }

    setupRound(starter) {
        this.round++;
        this.deck = shuffle([...DECK], this.random);
        this.players.forEach(p => { p.grid = Array.from({ length: SLOTS }, () => ({ v: this.deck.pop(), up: false })); });
        this.discard = [this.deck.pop()];
        this.drawn = null;
        this.leader = starter;
        this.turn = starter;
        this.ender = null;
        this.finalLeft = null;
        this.turns = 0;
        this.phase = 'open';
        this.log(`第${this.round}回：伏せた札を2枚ずつ開きます`);
    }

    isOver() {
        return this.phase === 'end';
    }

    // 今、操作する席。ラウンドの区切りは、人のだれでも次へ進める
    actors() {
        if (this.phase === 'end') return [];
        if (this.phase === 'roundEnd') {
            const humans = this.players.filter(p => !p.isCPU).map(p => p.id);
            return humans.length ? humans : [this.turn];
        }
        return [this.turn];
    }

    applyCommand(seat, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (!this.players[seat]) return this.fail('参加していません');
        // 「次へ」は、席が CPU に替わったあとの再現でも通るように、どの席からも受け付ける
        if (command.type !== 'next' && seat !== this.turn) return this.fail('あなたの番ではありません');
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { recorded[key] = command[key] ?? null; });
        if (!this[`do_${command.type}`](seat, recorded)) return false;
        this.commands.push({ playerId: seat, command: recorded });
        return true;
    }

    cardAt(seat, slot) {
        return Number.isInteger(slot) && slot >= 0 && slot < SLOTS ? this.players[seat].grid[slot] : null;
    }

    do_open(seat, { slot }) {
        if (this.phase !== 'open') return this.fail('今は開けません');
        const card = this.cardAt(seat, slot);
        if (!card || card.up) return this.fail('伏せた札を選んでください');
        card.up = true;
        this.last = { seat, type: 'open', slot, v: card.v, cleared: 0 };
        const opened = (p) => p.grid.filter(c => c.up).length;
        if (opened(this.players[seat]) < 2) return true;
        const next = (seat + 1) % this.players.length;
        if (opened(this.players[next]) < 2) {
            this.turn = next;
            return true;
        }
        if (this.round === 1) {
            // 開いた2枚の合計が大きい人から
            const score = (p) => p.grid.reduce((s, c) => s + (c.up ? (c.v + 2) * 1 : 0), 0);
            const order = this.players.map((_, i) => this.players[(this.leader + i) % this.players.length]);
            this.turn = order.reduce((best, p) => (score(p) > score(best) ? p : best), order[0]).id;
        } else this.turn = this.leader;
        this.phase = 'turn';
        this.log(`${this.players[this.turn].name}から始めます`);
        return true;
    }

    do_draw(seat) {
        if (this.phase !== 'turn') return this.fail('今は引けません');
        if (this.deck.length === 0) this.reshuffle();
        this.drawn = this.deck.pop();
        this.phase = 'drawn';
        this.last = { seat, type: 'draw', slot: null, v: null, cleared: 0 };
        this.log(`${this.players[seat].name}：山札から引く`);
        return true;
    }

    reshuffle() {
        const top = this.discard.pop();
        this.deck = shuffle(this.discard, this.random);
        this.discard = [top];
    }

    do_take(seat, { slot }) {
        if (this.phase !== 'turn') return this.fail('今は捨て札を取れません');
        const card = this.cardAt(seat, slot);
        if (!card) return this.fail('そこには置けません');
        const v = this.discard.pop();
        this.players[seat].grid[slot] = { v, up: true };
        this.discard.push(card.v);
        this.log(`${this.players[seat].name}：捨て札の ${v} を取り、${card.v} を捨てる`);
        this.endTurn(seat, 'take', slot, v);
        return true;
    }

    do_place(seat, { slot }) {
        if (this.phase !== 'drawn') return this.fail('先に山札から引いてください');
        const card = this.cardAt(seat, slot);
        if (!card) return this.fail('そこには置けません');
        const v = this.drawn;
        this.drawn = null;
        this.players[seat].grid[slot] = { v, up: true };
        this.discard.push(card.v);
        this.log(`${this.players[seat].name}：引いた ${v} を置き、${card.v} を捨てる`);
        this.endTurn(seat, 'place', slot, v);
        return true;
    }

    do_drop(seat, { slot }) {
        if (this.phase !== 'drawn') return this.fail('先に山札から引いてください');
        const card = this.cardAt(seat, slot);
        if (!card || card.up) return this.fail('捨てるときは、伏せた札を1枚開きます');
        const v = this.drawn;
        this.drawn = null;
        this.discard.push(v);
        card.up = true;
        this.log(`${this.players[seat].name}：引いた ${v} を捨て、${card.v} を開く`);
        this.endTurn(seat, 'drop', slot, card.v);
        return true;
    }

    do_next() {
        if (this.phase !== 'roundEnd') return this.fail('今は進めません');
        this.setupRound(this.turn);
        return true;
    }

    clearColumns(seat) {
        const grid = this.players[seat].grid;
        const cols = fullColumns(grid);
        for (const col of cols) {
            const v = grid[col].v;
            for (let row = 0; row < 3; row++) {
                grid[col + COLS * row] = null;
                this.discard.push(v);
            }
            this.log(`${this.players[seat].name}：${v} の列がそろって消える`);
        }
        return cols.length;
    }

    endTurn(seat, type, slot, v) {
        const cleared = this.clearColumns(seat);
        this.last = { seat, type, slot, v, cleared };
        this.turns++;
        const count = this.players.length;
        if (this.finalLeft !== null) this.finalLeft--;
        else if (allUp(this.players[seat].grid)) {
            this.ender = seat;
            this.finalLeft = count - 1;
            this.log(`${this.players[seat].name}が全部開きました。ほかの人はあと1回ずつです`);
        }
        if (this.finalLeft === 0 || this.turns >= TURN_LIMIT * count) return this.endRound();
        this.turn = (seat + 1) % count;
        this.phase = 'turn';
        return undefined;
    }

    endRound() {
        this.players.forEach(p => {
            p.grid.forEach(c => { if (c) c.up = true; });
            this.clearColumns(p.id);
        });
        const scores = this.players.map(p => gridSum(p.grid));
        let doubled = false;
        const e = this.ender;
        if (e !== null && scores[e] > 0 && scores.some((s, i) => i !== e && s <= scores[e])) {
            scores[e] *= 2;
            doubled = true;
        }
        this.players.forEach((p, i) => { p.total += scores[i]; });
        this.lastRound = { round: this.round, ender: e, doubled, scores };
        this.log(`第${this.round}回の点：${this.players.map((p, i) => `${p.name} ${scores[i]}`).join('、')}${doubled ? '（開き切った人は2倍）' : ''}`);
        if (this.options.length === 'short' || this.players.some(p => p.total >= END_TOTAL)) {
            const best = Math.min(...this.players.map(p => p.total));
            this.winners = this.players.filter(p => p.total === best).map(p => p.id);
            this.phase = 'end';
            this.log(`ゲーム終了：${this.winners.map(id => this.players[id].name).join('・')}が ${best} 点で${this.winners.length > 1 ? '引き分け' : '勝ち'}`);
            return;
        }
        this.phase = 'roundEnd';
        this.turn = e ?? (this.leader + 1) % this.players.length;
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
