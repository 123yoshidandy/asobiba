/**
 * 四色の数けしのゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（目はシードから決まる）
 *
 * 列は 0=赤・1=黄（2→12）、2=緑・3=青（12→2）。×は位置 0〜10 で持ち、左から右へだけ付けられる
 * phase：roll → white（全員が白2個の和を選ぶ）→ color（番の人だけが白＋色の和を選ぶ）→ roll … / end
 * 白の選択は、全員がそろうまで公開しない
 */

import { createSeed, createRandom } from './random.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 5;
export const OPTIONS = [];
export const ROWS = 4;
export const ROW_NAMES = ['赤', '黄', '緑', '青'];
export const ROW_MARKS = ['●', '▲', '■', '◆'];
export const LAST = 10;        // 右端の位置
export const LOCK_NEED = 5;    // 右端を付けるのに要る×の数
export const MAX_PENALTY = 4;
export const PENALTY = 5;

export const numberAt = (row, pos) => (row < 2 ? pos + 2 : 12 - pos);
export const posOf = (row, num) => (row < 2 ? num - 2 : 12 - num);

export const COMMAND_FIELDS = { roll: [], mark: ['row', 'num'], pass: [] };
export const PLAYER_COMMANDS = Object.keys(COMMAND_FIELDS);

export const lastPos = (marks) => (marks.length ? marks[marks.length - 1] : -1);
export const canMark = (marks, pos) => pos > lastPos(marks) && pos <= LAST && (pos < LAST || marks.length >= LOCK_NEED);
// 右端を付けた列は、×が1つ増える
export const crosses = (marks) => marks.length + (marks.includes(LAST) ? 1 : 0);
export const rowScore = (marks) => (crosses(marks) * (crosses(marks) + 1)) / 2;
export const totalScore = (player) => player.rows.reduce((sum, m) => sum + rowScore(m), 0) - player.penalty * PENALTY;

// 出た目の和で付けられる手。locked の色は使えない
export function movesFor(marks, sums, locked) {
    const moves = [];
    for (const { row, num } of sums) {
        if (locked[row]) continue;
        if (canMark(marks[row], posOf(row, num)) && !moves.some(m => m.row === row && m.num === num)) moves.push({ row, num });
    }
    return moves;
}

export const whiteSums = (dice) => [0, 1, 2, 3].map(row => ({ row, num: dice.white[0] + dice.white[1] }));
export const colorSums = (dice) => [0, 1, 2, 3].flatMap(row => dice.white.map(w => ({ row, num: w + dice.colors[row] })));

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, cpuLevel }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed };
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, rows: [[], [], [], []], penalty: 0 }));
        this.turn = Math.floor(this.random() * this.players.length);
        this.turns = 0;
        this.locked = [false, false, false, false];
        this.phase = 'roll';
        this.dice = null;                 // { white: [a, b], colors: [赤, 黄, 緑, 青] }
        this.pending = {};                // 白の選択（席 → 手 か null）
        this.activeMarked = false;
        this.last = null;                 // 直前に公開された×：{ seq, marks: [{ seat, row, num }] }
        this.seq = 0;
        this.winners = [];
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;
        this.lastError = null;
        this.log(`${this.players[this.turn].name}から始めます`);
    }

    isOver() {
        return this.phase === 'end';
    }

    actors() {
        if (this.phase === 'end') return [];
        if (this.phase === 'white') return this.players.map(p => p.id).filter(id => !(id in this.pending));
        return [this.turn];
    }

    // seat が今付けられる手
    moves(seat) {
        if (!this.actors().includes(seat) || this.phase === 'roll') return [];
        const sums = this.phase === 'white' ? whiteSums(this.dice) : colorSums(this.dice);
        return movesFor(this.players[seat].rows, sums, this.locked);
    }

    applyCommand(seat, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (!this.players[seat]) return this.fail('参加していません');
        if (!this.actors().includes(seat)) return this.fail('あなたの番ではありません');
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { recorded[key] = command[key] ?? null; });
        if (!this[`do_${command.type}`](seat, recorded)) return false;
        this.commands.push({ playerId: seat, command: recorded });
        return true;
    }

    do_roll(seat) {
        if (this.phase !== 'roll') return this.fail('今は振れません');
        const die = () => 1 + Math.floor(this.random() * 6);
        this.dice = { white: [die(), die()], colors: [die(), die(), die(), die()] };
        this.turns++;
        this.phase = 'white';
        this.pending = {};
        this.activeMarked = false;
        this.log(`${this.players[seat].name}が振った：白の和は${this.dice.white[0] + this.dice.white[1]}`);
        // 付けられない人は、何もせず済ませる
        for (const p of this.players) {
            if (!movesFor(p.rows, whiteSums(this.dice), this.locked).length) this.pending[p.id] = null;
        }
        if (Object.keys(this.pending).length === this.players.length) this.reveal();
        return true;
    }

    find(seat, row, num) {
        return this.moves(seat).find(m => m.row === row && m.num === num);
    }

    do_mark(seat, { row, num }) {
        if (this.phase === 'roll') return this.fail('先にサイコロを振ってください');
        const move = this.find(seat, row, num);
        if (!move) return this.fail('そこには付けられません');
        if (this.phase === 'white') {
            this.pending[seat] = { ...move };
            if (Object.keys(this.pending).length === this.players.length) this.reveal();
            return true;
        }
        this.cross(seat, move);
        this.activeMarked = true;
        this.last = { seq: ++this.seq, marks: [{ seat, ...move }] };
        this.lockRows();
        this.endTurn();
        return true;
    }

    do_pass(seat) {
        if (this.phase === 'roll') return this.fail('先にサイコロを振ってください');
        if (this.phase === 'white') {
            this.pending[seat] = null;
            if (Object.keys(this.pending).length === this.players.length) this.reveal();
            return true;
        }
        this.endTurn();
        return true;
    }

    cross(seat, { row, num }) {
        const p = this.players[seat];
        p.rows[row].push(posOf(row, num));
        this.log(`${p.name}：${ROW_NAMES[row]}の${num}に×`);
    }

    // 全員の白の選択を、まとめて公開する
    reveal() {
        const marks = [];
        for (const p of this.players) {
            const move = this.pending[p.id];
            if (!move) continue;
            this.cross(p.id, move);
            marks.push({ seat: p.id, ...move });
            if (p.id === this.turn) this.activeMarked = true;
        }
        this.pending = {};
        this.last = { seq: ++this.seq, marks };
        this.lockRows();
        if (this.checkEnd()) return;
        this.phase = 'color';
        if (!this.moves(this.turn).length) this.endTurn();
    }

    lockRows() {
        for (let row = 0; row < ROWS; row++) {
            if (!this.locked[row] && this.players.some(p => p.rows[row].includes(LAST))) {
                this.locked[row] = true;
                this.log(`${ROW_NAMES[row]}の列が閉じました`);
            }
        }
    }

    endTurn() {
        const p = this.players[this.turn];
        if (!this.activeMarked) {
            p.penalty++;
            this.log(`${p.name}：失敗（${p.penalty}回目）`);
        }
        if (this.checkEnd()) return;
        this.turn = (this.turn + 1) % this.players.length;
        this.phase = 'roll';
    }

    checkEnd() {
        if (this.locked.filter(Boolean).length < 2 && !this.players.some(p => p.penalty >= MAX_PENALTY)) return false;
        const best = Math.max(...this.players.map(totalScore));
        this.winners = this.players.filter(p => totalScore(p) === best).map(p => p.id);
        this.phase = 'end';
        this.log(`ゲーム終了：${this.winners.map(id => this.players[id].name).join('・')}が${best}点で${this.winners.length > 1 ? '引き分け' : '勝ち'}`);
        return true;
    }

    get logTotal() {
        return this.logDropped + this.logs.length;
    }

    log(text) {
        this.logs.push(text);
        if (this.logs.length > 300) this.logDropped += this.logs.splice(0, this.logs.length - 300).length;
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
