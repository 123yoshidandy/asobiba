/**
 * 顔当ての進行（DOM に依存しない。ブラウザ・テスト・オンライン対戦のサーバーで共通）
 * ふたりがそれぞれ秘密の顔を1つ持つ（自動で配る）。自分の番に、質問を1つするか、顔を1つ言い当てる
 * 答えは自動で、うそはない。先に始めた人が当てたときは、相手も1回だけ言い当てられ、当たれば引き分け
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（顔と秘密はシードから決まる）
 */

import { createSeed, createRandom } from './random.js';
import { makeFaces, hasFeature, question, FACE_COUNT } from './faces.js';

export const PLAYER_COMMANDS = ['ask', 'guess'];

// 質問の答えと、外れた言い当てに合う顔の番号
export function candidatesOf(faces, asked, missed) {
    return faces.map((_, i) => i).filter(i => !missed.includes(i) && asked.every(a => hasFeature(faces[i], a.q) === a.yes));
}

export default class Game {
    // players: [{ name, isCPU }]（2人）、options: { seed, cpuLevel }
    constructor(players, options = {}) {
        if (players.length !== 2) throw new Error('2人で遊びます');
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed };
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        const random = createRandom(seed);
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU }));
        this.faces = makeFaces(random);
        // secrets[席] はその席の顔。相手が当てる
        const first = Math.floor(random() * FACE_COUNT);
        const second = (first + 1 + Math.floor(random() * (FACE_COUNT - 1))) % FACE_COUNT;
        this.secrets = [first, second];
        this.first = random() < 0.5 ? 0 : 1;
        this.turn = this.first;
        this.asked = [[], []];   // asked[席]：その席がした質問と答え
        this.missed = [[], []];  // missed[席]：その席が言い当てて外した顔
        this.solved = null;      // 先に始めた人が当てて、相手の最後の番を待つ間は、当てた席
        this.phase = 'play';
        this.winner = null;      // 席か 'draw'
        this.last = null;        // 直前の手 { seat, q, yes } か { seat, face, ok }
        this.commands = [];
        this.logs = [];
        this.lastError = null;
        this.log(`${this.players[this.first].name}から始めます`);
    }

    isOver() {
        return this.phase === 'end';
    }

    actors() {
        return this.phase === 'end' ? [] : [this.turn];
    }

    candidates(seat) {
        return candidatesOf(this.faces, this.asked[seat], this.missed[seat]);
    }

    applyCommand(seat, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!command || typeof command !== 'object' || !PLAYER_COMMANDS.includes(command.type)) return this.fail('今はその操作はできません');
        if (seat !== this.turn) return this.fail('今はあなたの番ではありません');
        const recorded = command.type === 'ask' ? { type: 'ask', q: command.q } : { type: 'guess', face: command.face };
        if (!(command.type === 'ask' ? this.ask(seat, recorded.q) : this.guess(seat, recorded.face))) return false;
        this.commands.push({ playerId: seat, command: recorded });
        return true;
    }

    ask(seat, id) {
        const item = question(id);
        if (!item) return this.fail('その質問はありません');
        if (this.solved !== null) return this.fail('最後の番は、顔を言い当ててください');
        if (this.asked[seat].some(a => a.q === id)) return this.fail('その質問は、もうしました');
        const yes = hasFeature(this.faces[this.secrets[1 - seat]], id);
        this.asked[seat].push({ q: id, yes });
        this.last = { seat, q: id, yes };
        this.log(`${this.players[seat].name}：${item.text} → ${yes ? 'はい' : 'いいえ'}`);
        this.turn = 1 - seat;
        return true;
    }

    guess(seat, face) {
        if (!Number.isInteger(face) || !this.candidates(seat).includes(face)) return this.fail('伏せた顔は選べません');
        const ok = face === this.secrets[1 - seat];
        this.last = { seat, face, ok };
        this.log(`${this.players[seat].name}：${face + 1}番の顔？ → ${ok ? '当たり！' : 'はずれ'}`);
        if (!ok) {
            this.missed[seat].push(face);
            if (this.solved !== null) this.finish(this.solved);
            else this.turn = 1 - seat;
        } else if (this.solved !== null) this.finish('draw');
        else if (seat === this.first) {
            this.solved = seat;
            this.turn = 1 - seat;
            this.log(`${this.players[1 - seat].name}の最後の番。当てれば引き分けです`);
        } else this.finish(seat);
        return true;
    }

    finish(winner) {
        this.winner = winner;
        this.phase = 'end';
        this.log(winner === 'draw' ? '引き分けです' : `${this.players[winner].name}の勝ち`);
    }

    log(text) {
        this.logs.push(text);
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
