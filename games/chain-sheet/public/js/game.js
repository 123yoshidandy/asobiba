/**
 * ガンツ・シェーン・クレバーのルールと状態（DOM に触れない）
 *
 * 番の人は、残りのダイスを振る → 1個選んで記録、を3回まで。選んだ目より小さいダイスは盆へ移り、振れなくなる
 * そのあと、ほかの人（1人遊びは自分）が、盆の1個を使う。盆に使える目がなければ、番の人が選んだ3個から使う
 * ボーナス「+1」は、自分の番の終わりか、ほかの人の番で、どれか1個をもう一度使える
 * 記録した操作（commands）と seed で、同じ局面になる。ルールは、席が CPU かどうかを見ない
 */

import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';
import { emptySheet, targetsOf, freeTargets, mark, totalScore } from './sheet.js';

export const MIN_PLAYERS = 1;
export const MAX_PLAYERS = 4;
export const DICE = ['red', 'blue', 'green', 'orange', 'purple', 'white'];
export const PLAYER_COMMANDS = ['roll', 'reroll', 'pick', 'skip', 'bonus'];
export const PICKS = 3;
export const normalizeLevel = createNormalizeLevel();
export const roundsFor = (count) => (count >= 4 ? 4 : count === 3 ? 5 : 6);
// ラウンドの始めに全員がもらうもの
export const ROUND_BONUS = ['reroll', 'extra', 'reroll', 'red'];

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, cpuLevel }
    constructor(players, { seed = 1, cpuLevel = 'normal' } = {}) {
        this.seed = seed >>> 0;
        this.cpuLevel = normalizeLevel(cpuLevel);
        this.random = createRandom(this.seed);
        this.players = players.map((p, seat) => ({ seat, name: p.name, isCPU: !!p.isCPU, sheet: emptySheet() }));
        this.rounds = roundsFor(this.players.length);
        this.round = 0;
        this.active = 0;
        this.phase = 'roll';         // roll・pick・extra（番の人の +1）・passive・passiveExtra・end
        this.dice = Object.fromEntries(DICE.map((d) => [d, 1]));
        this.rolled = [];            // いま選べるダイス
        this.picked = [];            // 番の人が選んだダイス
        this.tray = [];
        this.queue = [];             // これから盆を使う人
        this.extraUsed = [];
        this.pending = [];           // 場所を選ぶ前のボーナス { seat, area }
        this.commands = [];
        this.events = [];
        this.logTotal = 0;
        this.lastError = null;
        this.startRound();
    }

    static replay(players, options, commands = []) {
        const game = new Game(players, options);
        for (const { seat, ...command } of commands) {
            if (!game.applyCommand(seat, command)) throw new Error(`記録を再現できない：${game.lastError}`);
        }
        return game;
    }

    persist() {
        return {
            players: this.players.map((p) => ({ name: p.name, isCPU: p.isCPU })),
            options: { seed: this.seed, cpuLevel: this.cpuLevel },
            commands: this.commands
        };
    }

    isOver() { return this.phase === 'end'; }

    // いま操作する席（終局は null）
    actor() {
        if (this.isOver()) return null;
        if (this.pending.length) return this.pending[0].seat;
        return this.phase === 'passive' || this.phase === 'passiveExtra' ? this.queue[0] : this.active;
    }

    get solo() { return this.players.length === 1; }

    sheetOf(seat) { return this.players[seat].sheet; }

    // いま選べるダイス
    choices() {
        const seat = this.actor();
        if (seat === null || this.pending.length) return [];
        if (this.phase === 'pick') return this.rolled;
        if (this.phase === 'extra' || this.phase === 'passiveExtra') return DICE.filter((d) => !this.extraUsed.includes(d));
        if (this.phase !== 'passive') return [];
        const usable = (list) => list.some((d) => targetsOf(this.sheetOf(seat), d, this.dice).length);
        // picked には、番の人が付けられずに飛ばした回の分（null）も入る。ダイスではないので、候補にしない
        return usable(this.tray) ? this.tray : this.picked.filter(Boolean);
    }

    // いま付けられる手 [{ die, area, cell }]（ボーナスは die なし）
    moves() {
        const seat = this.actor();
        if (seat === null) return [];
        const sheet = this.sheetOf(seat);
        if (this.pending.length) return freeTargets(sheet, this.pending[0].area);
        return this.choices().flatMap((die) => targetsOf(sheet, die, this.dice).map((t) => ({ die, ...t })));
    }

    fail(message) {
        this.lastError = message;
        return false;
    }

    // 受け付けたら true。断るときは何も変えない
    applyCommand(seat, command) {
        if (this.isOver()) return this.fail('対局は終わっています');
        if (seat !== this.actor()) return this.fail('あなたの番ではありません');
        const { type } = command ?? {};
        const record = { seat, type };
        if (this.pending.length) {
            if (type !== 'bonus') return this.fail('先にボーナスのますを選びます');
            const move = this.moves().find((m) => m.cell === command.cell);
            if (!move) return this.fail('そのますは選べません');
            record.cell = move.cell;
            const { area } = this.pending.shift();
            this.write(seat, { area, cell: move.cell }, 0, null);
        } else if (type === 'roll') {
            if (this.phase !== 'roll') return this.fail('今は振れません');
            this.roll(this.remaining());
            this.phase = 'pick';
        } else if (type === 'reroll') {
            if (this.phase !== 'pick' || this.sheetOf(seat).rerolls < 1) return this.fail('振り直しはできません');
            this.sheetOf(seat).rerolls -= 1;
            this.roll(this.rolled);
        } else if (type === 'pick') {
            const { die, area, cell } = command;
            const move = this.moves().find((m) => m.die === die && m.area === area && m.cell === cell);
            if (!move) return this.fail('そこには付けられません');
            Object.assign(record, { die, area, cell });
            const value = this.dice[die];
            const phase = this.phase;
            if (phase === 'extra' || phase === 'passiveExtra') {
                this.sheetOf(seat).extras -= 1;
                this.extraUsed.push(die);
            }
            this.write(seat, move, value, die);
            if (phase === 'pick') {
                this.picked.push(die);
                this.tray.push(...this.rolled.filter((d) => d !== die && this.dice[d] < value));
                this.rolled = [];
                this.phase = 'roll';
                if (this.picked.length >= PICKS || !this.remaining().length) this.endPicks();
            } else if (phase === 'passive') this.afterPassive();
        } else if (type === 'skip') {
            if (this.phase === 'roll') return this.fail('先にダイスを振ります');
            // 番の人は、どこにも付けられないときだけ飛ばせる
            if ((this.phase === 'pick' || this.phase === 'passive') && this.moves().length) return this.fail('付けられる目があります');
            if (this.phase === 'pick') {
                this.picked.push(null);
                this.rolled.forEach((d) => this.tray.push(d));
                this.rolled = [];
                this.endPicks();
            } else if (this.phase === 'passive') this.afterPassive();
            else this.endExtra();
        } else return this.fail('今はその操作はできません');
        this.commands.push(record);
        this.lastError = null;
        this.settle();
        return true;
    }

    remaining() { return DICE.filter((d) => !this.picked.includes(d) && !this.tray.includes(d)); }

    roll(list) {
        for (const die of list) this.dice[die] = 1 + Math.floor(this.random() * 6);
        this.rolled = [...list];
    }

    write(seat, target, value, die) {
        const got = [];
        const choices = [];
        const written = target.area === 'blue' ? this.dice.blue + this.dice.white : value;
        mark(this.sheetOf(seat), target, value, choices, got);
        this.pending.push(...choices.map((area) => ({ seat, area })));
        this.log({ type: 'mark', seat, die, area: target.area, cell: target.cell, value: die ? written : 0, got });
    }

    log(event) {
        this.logTotal += 1;
        this.events.push({ id: this.logTotal, round: this.round, ...event });
    }

    endPicks() {
        this.tray.push(...this.remaining());
        this.rolled = [];
        this.extraUsed = [];
        this.phase = 'extra';
    }

    endExtra() {
        this.extraUsed = [];
        if (this.phase === 'extra') this.startPassive();
        else {
            this.queue.shift();
            if (this.queue.length) this.phase = 'passive';
            else this.nextTurn();
        }
    }

    startPassive() {
        const count = this.players.length;
        if (this.solo) {
            // 1人遊び：6個を振り直し、小さいほうから3個が盆に入る
            this.roll(DICE);
            const sorted = [...DICE].sort((a, b) => this.dice[a] - this.dice[b] || DICE.indexOf(a) - DICE.indexOf(b));
            this.tray = sorted.slice(0, 3);
            this.picked = sorted.slice(3);
            this.rolled = [];
            this.queue = [0];
        } else this.queue = Array.from({ length: count - 1 }, (_, i) => (this.active + 1 + i) % count);
        this.phase = 'passive';
    }

    afterPassive() {
        this.extraUsed = [];
        this.phase = 'passiveExtra';
    }

    // +1 がない・使う所がないときは、聞かずに進む。ボーナスの場所を選び終えるまでは進まない
    settle() {
        while (!this.pending.length && (this.phase === 'extra' || this.phase === 'passiveExtra')) {
            if (this.sheetOf(this.actor()).extras > 0 && this.moves().length) return;
            this.endExtra();
        }
    }

    nextTurn() {
        this.picked = [];
        this.tray = [];
        this.rolled = [];
        this.active = (this.active + 1) % this.players.length;
        if (this.active !== 0) this.phase = 'roll';
        else if (this.round >= this.rounds) this.phase = 'end';
        else this.startRound();
    }

    startRound() {
        this.round += 1;
        this.phase = 'roll';
        const bonus = ROUND_BONUS[this.round - 1];
        if (!bonus) return;
        this.log({ type: 'round', bonus });
        for (const player of this.players) {
            if (bonus === 'reroll') player.sheet.rerolls += 1;
            else if (bonus === 'extra') player.sheet.extras += 1;
            else this.pending.push({ seat: player.seat, area: bonus });
        }
    }

    score(seat) { return totalScore(this.sheetOf(seat)); }

    winners() {
        const best = Math.max(...this.players.map((p) => this.score(p.seat)));
        return this.players.filter((p) => this.score(p.seat) === best).map((p) => p.seat);
    }
}
