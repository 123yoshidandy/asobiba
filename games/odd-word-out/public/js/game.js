/**
 * なかま外れはだれ のルール（DOM に触れない）
 * ほとんどの人には同じお題、少数の人には似た別のお題を配る。自分が少数派かは分からない。
 * 話し合って、少数派だと思う人に投票する。
 * 操作：{ type: 'ready' }（お題を見た）・{ type: 'vote', target }・{ type: 'answer', choice }・{ type: 'skip' }（抜けた席の棄権）
 */

import { createRandom, shuffle } from './random.js';
import { PAIRS, wordsIn } from './topics.js';

export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 8;
export const PLAYER_COMMANDS = ['ready', 'vote', 'answer'];
export const CHOICES = 6;
export const ABSTAIN = -1;
export const OPTIONS = [{ key: 'odd', label: '少数派', default: '1', values: [{ value: '1', label: '1人' }, { value: '2', label: '2人' }] }];
export const oddCount = (players, wanted) => (wanted === '2' && players >= 5 ? 2 : 1);

export default class Game {
    constructor(players, options = {}) {
        this.players = players.slice(0, MAX_PLAYERS).map((p, id) => ({ id, name: p.name, isCPU: !!p.isCPU }));
        this.options = { seed: (options.seed ?? 1) >>> 0, odd: options.odd === '2' ? '2' : '1' };
        const random = createRandom(this.options.seed);
        const pair = PAIRS[Math.floor(random() * PAIRS.length)];
        const [major, minor] = random() < 0.5 ? pair.words : [pair.words[1], pair.words[0]];
        this.category = pair.category;
        this.majorWord = major;
        this.minorWord = minor;
        const order = shuffle(this.players.map(p => p.id), random);
        this.odd = order.slice(0, oddCount(this.players.length, this.options.odd)).sort((a, b) => a - b);
        const others = shuffle(wordsIn(pair.category).filter(w => w !== major && w !== minor), random).slice(0, CHOICES - 1);
        this.choices = shuffle([major, ...others], random);
        this.phase = 'reveal';
        this.ready = this.players.map(() => false);
        this.votes = this.players.map(() => null);
        this.candidates = this.players.map(p => p.id);
        this.lastVotes = null;
        this.round = 1;
        this.accused = null;
        this.answer = null;
        this.winner = null;     // 'major' か 'minor'
        this.commands = [];
        this.lastError = null;
    }

    fail(message) {
        this.lastError = message;
        return false;
    }

    isOver() { return this.phase === 'end'; }

    wordOf(seat) { return this.odd.includes(seat) ? this.minorWord : this.majorWord; }

    get winners() {
        if (!this.winner) return [];
        return this.players.map(p => p.id).filter(id => this.odd.includes(id) === (this.winner === 'minor'));
    }

    actors() {
        if (this.phase === 'reveal') return this.players.filter(p => !this.ready[p.id]).map(p => p.id);
        if (this.phase === 'vote') return this.players.filter(p => this.votes[p.id] === null).map(p => p.id);
        return this.phase === 'answer' ? [this.accused] : [];
    }

    targetsOf(seat) { return this.candidates.filter(id => id !== seat); }

    applyCommand(seat, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!command || typeof command !== 'object') return this.fail('今はその操作はできません');
        if (!this.actors().includes(seat)) return this.fail('今はあなたの番ではありません');
        const { type } = command;
        let recorded = { type };
        if (this.phase === 'reveal') {
            if (type !== 'ready' && type !== 'skip') return this.fail('先にお題を確かめます');
            this.ready[seat] = true;
            if (this.ready.every(Boolean)) this.phase = 'vote';
        } else if (this.phase === 'vote') {
            if (type === 'skip') this.votes[seat] = ABSTAIN;
            else {
                if (type !== 'vote' || !this.targetsOf(seat).includes(command.target)) return this.fail('その人には投票できません');
                this.votes[seat] = command.target;
                recorded = { type, target: command.target };
            }
            if (this.votes.every(v => v !== null)) this.tally();
        } else {
            if (type === 'skip') this.finish('major');
            else {
                if (type !== 'answer' || !Number.isInteger(command.choice) || command.choice < 0 || command.choice >= this.choices.length) return this.fail('お題を選びます');
                this.answer = this.choices[command.choice];
                recorded = { type, choice: command.choice };
                this.finish(this.answer === this.majorWord ? 'minor' : 'major');
            }
        }
        this.commands.push({ playerId: seat, command: recorded });
        return true;
    }

    // 票が同数なら1回だけ決選。それでも同数なら、少数派の勝ち
    tally() {
        const counts = this.players.map(p => this.votes.filter(v => v === p.id).length);
        const top = Math.max(...counts);
        const leaders = top ? this.players.map(p => p.id).filter(id => counts[id] === top) : [];
        this.lastVotes = [...this.votes];
        if (leaders.length === 1) {
            this.accused = leaders[0];
            if (this.odd.includes(this.accused)) this.phase = 'answer';
            else this.finish('minor');
        } else if (leaders.length && this.round === 1) {
            this.round = 2;
            this.candidates = leaders;
            // 決選の候補が本人だけになる人はいない（候補は2人以上）
            this.votes = this.players.map(() => null);
        } else {
            this.finish('minor');
        }
    }

    finish(winner) {
        this.winner = winner;
        this.phase = 'end';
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
