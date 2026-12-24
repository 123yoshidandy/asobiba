/**
 * 積み木抜きの塔の進行（塔の形と倒れるかの計算は tower.js）
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じ塔を再現できる（積み木のずれ・固さ・手元のぶれはシードから決まる）
 *
 * 番の流れ：pull（積み木を選び、向きと速さを決めて抜く）→ place（いちばん上に載せる）。倒した人の負け
 */

import { createSeed, createRandom } from './random.js';
import { SPEEDS, PLACE_SWAY, margin, pullable, freeSlots, withPull, withPlace, dragOf, swayOf, shiftOf, countOf } from './tower.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const MAX_PULLS = 100;   // ここまで倒れなければ引き分け
export const OPTIONS = [{ key: 'height', label: '高さ', values: [{ value: '9', label: '9段' }, { value: '12', label: '12段' }, { value: '15', label: '15段' }], default: '12' }];
export const COMMAND_FIELDS = { pull: ['layer', 'slot', 'speed', 'dir'], place: ['slot'] };
export const PLAYER_COMMANDS = Object.keys(COMMAND_FIELDS);
const MAX_LOGS = 300;
export const SPEED_NAMES = ['そっと', 'ゆっくり', 'ふつう', '速く', '一気に'];

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, height, cpuLevel }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        const height = OPTIONS[0].values.some(v => v.value === String(options.height)) ? String(options.height) : OPTIONS[0].default;
        this.options = { seed, height };
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, pulls: 0 }));
        this.tower = Array.from({ length: Number(height) }, () => ({ b: [this.newBlock(), this.newBlock(), this.newBlock()], sx: 0, sy: 0 }));
        this.turn = 0;
        this.phase = 'pull';
        this.held = null;
        this.pulls = 0;
        this.loser = null;
        this.winners = [];
        this.last = null;
        this.events = 0;
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;
        this.lastError = null;
        this.log(`${this.players[0].name}から始めます`);
    }

    newBlock() {
        // || 0：-0 は、送ると 0 に変わって同じと見なされない
        const off = (Math.round(this.random() * 8 - 4) || 0);
        const roll = this.random();
        return { off, grip: roll < 0.45 ? 0 : roll < 0.8 ? 1 : 2 };
    }

    // 手元のぶれ（0.7〜1.3倍）。抜くときだけ使う
    factor() {
        return 0.7 + this.random() * 0.6;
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

    do_pull(seat, { layer, slot, speed, dir }) {
        if (this.phase !== 'pull') return this.fail('先に、抜いた積み木を上に載せてください');
        if (!SPEEDS.includes(speed)) return this.fail('引く速さは1〜5です');
        if (dir !== 1 && dir !== -1) return this.fail('引く向きを選んでください');
        if (!pullable(this.tower).some(p => p.layer === layer && p.slot === slot)) return this.fail('その積み木は抜けません');
        const block = this.tower[layer].b[slot];
        const factor = this.factor();
        const shift = shiftOf(layer, dir, dragOf(block.grip, speed, factor));
        const rest = margin(this.tower, { layer, slot, ...shift, sway: swayOf(block.grip, speed, factor) });
        this.tower = withPull(this.tower, { layer, slot, ...shift });
        this.pulls++;
        this.players[seat].pulls++;
        this.log(`${this.players[seat].name}：下から${layer + 1}段目を${SPEED_NAMES[speed - 1]}抜いた`);
        this.event('pull', { seat, layer, slot, speed, dir });
        if (rest < 0) return this.collapse(seat);
        this.held = block;
        this.phase = 'place';
        return true;
    }

    do_place(seat, { slot }) {
        if (this.phase !== 'place') return this.fail('先に積み木を抜いてください');
        if (!freeSlots(this.tower).includes(slot)) return this.fail('そこには載せられません');
        const block = { off: (Math.round(this.random() * 8 - 4) || 0), grip: this.held.grip };
        this.tower = withPlace(this.tower, slot, block);
        this.held = null;
        this.event('place', { seat, slot });
        if (margin(this.tower, { sway: PLACE_SWAY, swayTo: this.tower.length }) < 0) return this.collapse(seat);
        if (this.pulls >= MAX_PULLS || pullable(this.tower).length === 0) {
            this.winners = this.players.map(p => p.id);
            this.phase = 'end';
            this.log('塔は立ったままです。引き分け');
            return true;
        }
        this.turn = (this.turn + 1) % this.players.length;
        this.phase = 'pull';
        return true;
    }

    collapse(seat) {
        this.loser = seat;
        this.winners = this.players.filter(p => p.id !== seat).map(p => p.id);
        this.phase = 'end';
        this.held = null;
        this.event('collapse', { seat });
        this.log(`${this.players[seat].name}の番で塔が倒れました`);
        return true;
    }

    // いちばん上の段にある積み木の数
    topCount() {
        return countOf(this.tower[this.tower.length - 1]);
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
