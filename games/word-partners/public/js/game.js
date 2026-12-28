/**
 * コードネーム：デュエットのルール（DOM に触れない）
 * 25枚の言葉を2人で見る。札の色は人ごとに違い、自分の色しか見えない。
 * ヒントを出す人の色で当たり外れを決める。味方は合わせて15枚。全部当てれば2人の勝ち
 * 操作：{ type: 'clue', word, count }・{ type: 'guess', index }・{ type: 'stop' }
 */

import { createRandom, shuffle } from './random.js';
import { WORDS } from './words.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 2;
export const CARDS = 25;
export const GOAL = 15;
export const MAX_CLUE = 10;
export const PLAYER_COMMANDS = ['clue', 'guess', 'stop'];
export const OPTIONS = [{ key: 'tokens', label: '手数', default: '13', values: [{ value: '15', label: '15回' }, { value: '13', label: '13回' }, { value: '11', label: '11回' }] }];

// 札の色の組（席0の色, 席1の色）と枚数。G＝味方 N＝なし K＝危険
const MIX = [['GG', 3], ['GN', 5], ['NG', 5], ['GK', 1], ['KG', 1], ['KK', 1], ['KN', 1], ['NK', 1], ['NN', 7]];

export default class Game {
    constructor(players, options = {}) {
        this.players = players.slice(0, MAX_PLAYERS).map((p, id) => ({ id, name: p.name, isCPU: !!p.isCPU }));
        const tokens = OPTIONS[0].values.some(v => v.value === String(options.tokens)) ? String(options.tokens) : OPTIONS[0].default;
        this.options = { seed: (options.seed ?? 1) >>> 0, tokens };
        if (options.cpuLevel) this.options.cpuLevel = options.cpuLevel;
        const random = createRandom(this.options.seed);
        this.words = shuffle([...WORDS], random).slice(0, CARDS);
        const pairs = shuffle(MIX.flatMap(([pair, n]) => Array(n).fill(pair)), random);
        this.keys = [pairs.map(p => p[0]), pairs.map(p => p[1])];
        this.found = Array(CARDS).fill(false);
        this.neutral = [Array(CARDS).fill(false), Array(CARDS).fill(false)];   // [当てる人][札]
        this.giver = 0;
        this.phase = 'clue';
        this.used = 0;
        this.clue = null;
        this.history = [];
        this.result = null;
        this.commands = [];
        this.lastError = null;
    }

    fail(message) {
        this.lastError = message;
        return false;
    }

    isOver() { return this.phase === 'end'; }

    get winners() { return this.result === 'win' ? [0, 1] : []; }

    get tokens() { return Number(this.options.tokens); }

    foundCount() { return this.found.filter(Boolean).length; }

    actor() { return this.phase === 'end' ? null : this.phase === 'clue' ? this.giver : 1 - this.giver; }

    actors() { return this.phase === 'end' ? [] : [this.actor()]; }

    // その席の味方の札で、まだ当てられていないもの
    remaining(seat) { return this.keys[seat].filter((k, i) => k === 'G' && !this.found[i]).length; }

    clueProblem(word) {
        if (typeof word !== 'string' || !word || [...word].length > MAX_CLUE || /[\s<>&"'`\\]/.test(word)) return `ヒントは、空白や記号のない${MAX_CLUE}文字までの言葉にします`;
        if (this.words.some((w, i) => !this.found[i] && (w.includes(word) || word.includes(w)))) return '場の札の言葉（その一部）は、ヒントにできません';
        return null;
    }

    canGuess(seat, index) {
        return this.phase === 'guess' && seat === 1 - this.giver && Number.isInteger(index) && index >= 0 && index < CARDS
            && !this.found[index] && !this.neutral[seat][index];
    }

    applyCommand(seat, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!command || typeof command !== 'object' || !PLAYER_COMMANDS.includes(command.type)) return this.fail('今はその操作はできません');
        if (seat !== this.actor()) return this.fail('あなたの番ではありません');
        let recorded;
        if (command.type === 'clue') {
            if (this.phase !== 'clue') return this.fail('今はヒントを出せません');
            const problem = this.clueProblem(command.word);
            if (problem) return this.fail(problem);
            if (!Number.isInteger(command.count) || command.count < 1 || command.count > 9) return this.fail('枚数は1〜9にします');
            this.clue = { by: seat, word: command.word, count: command.count };
            this.history.push({ ...this.clue, picks: [] });
            this.phase = 'guess';
            recorded = { type: 'clue', word: command.word, count: command.count };
        } else if (command.type === 'guess') {
            if (!this.canGuess(seat, command.index)) return this.fail('その札は選べません');
            const color = this.keys[this.giver][command.index];
            this.history.at(-1).picks.push({ index: command.index, color });
            recorded = { type: 'guess', index: command.index };
            if (color === 'K') {
                this.finish('assassin');
            } else if (color === 'N') {
                this.neutral[seat][command.index] = true;
                this.endTurn();
            } else {
                this.found[command.index] = true;
                if (this.foundCount() >= GOAL) this.finish('win');
                else if (this.remaining(this.giver) === 0) this.endTurn();
            }
        } else {
            if (this.phase !== 'guess' || !this.history.at(-1).picks.length) return this.fail('1枚は選んでから、終わりにします');
            recorded = { type: 'stop' };
            this.endTurn();
        }
        this.commands.push({ playerId: seat, command: recorded });
        return true;
    }

    finish(result) {
        this.result = result;
        this.phase = 'end';
        this.clue = null;
    }

    endTurn() {
        this.used++;
        this.clue = null;
        if (this.used >= this.tokens) { this.finish('timeout'); return; }
        // 味方を当て終えた人は、もうヒントを出さない
        if (this.remaining(1 - this.giver) > 0) this.giver = 1 - this.giver;
        this.phase = 'clue';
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
