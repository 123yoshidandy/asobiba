/**
 * 村の夜の進行（正体を隠して話し合うゲーム。5〜9人）
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（役・話す順・くじはシードから決まる）
 *
 * phase：night（生きている全員がこっそり1人を選ぶ）→ talk（順に1人ずつ、ROUNDS 回）→ vote（全員）→ night → … → end
 * - 1日目の夜は、狼は動かない（占いだけ）。狼が2匹のときは、選んだ人が割れたらくじ
 * - 騎士が守った人が狼に選ばれたら、だれも村を去らない。騎士は自分を守れない
 * - 投票は同数ならくじで1人。村を去った人の役は、終わるまで伏せる
 * - 村の勝ち：狼がいなくなる。狼の勝ち：生きている狼が、ほかの生きている人の数以上になる
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const MIN_PLAYERS = 5;
export const MAX_PLAYERS = 9;
export const ROUNDS = 2;               // 1日に話す回数
export const ROLE_NAMES = { villager: '村人', wolf: '人狼', seer: '占い師', knight: '騎士' };

// 人数ごとの役の数（残りは村人）。CPU どうしで、陣営の勝率が 35〜65% に収まる数（README）
export const ROLE_COUNTS = {
    5: { wolf: 1, seer: 0, knight: 1 },
    6: { wolf: 1, seer: 1, knight: 0 },
    7: { wolf: 2, seer: 1, knight: 1 },
    8: { wolf: 2, seer: 1, knight: 1 },
    9: { wolf: 2, seer: 1, knight: 0 }
};

export const SAY_KINDS = ['suspect', 'trust', 'claim', 'result', 'pass'];
export const CLAIM_ROLES = ['villager', 'seer', 'knight'];

export const COMMAND_FIELDS = { night: ['target'], say: ['kind', 'target', 'role', 'wolf'], vote: ['target'] };
export const PLAYER_COMMANDS = Object.keys(COMMAND_FIELDS);

export function roleList(count) {
    const { wolf, seer, knight } = ROLE_COUNTS[count];
    return [
        ...Array(wolf).fill('wolf'), ...Array(seer).fill('seer'), ...Array(knight).fill('knight'),
        ...Array(count - wolf - seer - knight).fill('villager')
    ];
}

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, cpuLevel }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed };
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        this.random = createRandom(seed);
        const roles = shuffle(roleList(players.length), this.random);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, role: roles[id], alive: true, left: null
        }));
        this.day = 1;
        this.round = 1;
        this.queue = [];                 // この日の話す順（残り）
        this.picks = {};                 // 今の夜の選んだ相手、または今の投票（席 → 相手）
        this.seen = [];                  // 占いの結果 { day, seat, target, wolf }
        this.guards = [];                // 守った相手 { day, seat, target }
        this.events = [];                // だれもが知っている出来事
        this.winner = null;              // 'village' | 'wolf'
        this.winners = [];
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;
        this.lastError = null;
        this.phase = 'night';
        this.log('1日目の夜になりました');
    }

    isOver() {
        return this.phase === 'end';
    }

    alive() {
        return this.players.filter(p => p.alive).map(p => p.id);
    }

    // 今、操作できる席
    actors() {
        if (this.phase === 'end') return [];
        if (this.phase === 'talk') return [this.queue[0]];
        return this.alive().filter(id => this.picks[id] === undefined);
    }

    // 席 seat が、今（夜か投票で）選べる相手
    targets(seat) {
        const me = this.players[seat];
        if (!me?.alive) return [];
        return this.alive().filter(id => id !== seat && !(this.phase === 'night' && me.role === 'wolf' && this.players[id].role === 'wolf'));
    }

    applyCommand(seat, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (!this.players[seat]) return this.fail('参加していません');
        if (!this.actors().includes(seat)) return this.fail(this.players[seat].alive ? '今はあなたの番ではありません' : '村を去った人は、見ているだけです');
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { if (command[key] !== undefined && command[key] !== null) recorded[key] = command[key]; });
        if (!this[`do_${command.type}`](seat, recorded)) return false;
        this.commands.push({ playerId: seat, command: recorded });
        this.advance();
        return true;
    }

    do_night(seat, { target }) {
        if (this.phase !== 'night') return this.fail('今は夜ではありません');
        if (!this.targets(seat).includes(target)) return this.fail('相手を選んでください');
        this.picks[seat] = target;
        const me = this.players[seat];
        if (me.role === 'seer') {
            const found = this.day === 1 && ROLE_COUNTS[this.players.length].wolf === 1 ? this.firstWhite(seat) : target;
            this.seen.push({ day: this.day, seat, target: found, wolf: this.players[found].role === 'wolf' });
        }
        if (me.role === 'knight') this.guards.push({ day: this.day, seat, target });
        return true;
    }

    // 最初の夜の占いは、人狼ではない人の中からくじ（早すぎる決着を避ける）
    firstWhite(seer) {
        const list = this.players.filter(p => p.id !== seer && p.role !== 'wolf').map(p => p.id);
        return list[Math.floor(this.random() * list.length)];
    }

    do_say(seat, { kind, target, role, wolf }) {
        if (this.phase !== 'talk') return this.fail('今は話し合いではありません');
        if (!SAY_KINDS.includes(kind)) return this.fail('言うことを選んでください');
        const event = { t: 'say', day: this.day, round: this.round, seat, kind };
        if (kind === 'suspect' || kind === 'trust' || kind === 'result') {
            if (!this.players[target] || target === seat) return this.fail('だれのことかを選んでください');
            event.target = target;
        }
        if (kind === 'result') {
            if (typeof wolf !== 'boolean') return this.fail('占いの結果を選んでください');
            event.wolf = wolf;
        }
        if (kind === 'claim') {
            if (!CLAIM_ROLES.includes(role)) return this.fail('名乗る役を選んでください');
            event.role = role;
        }
        this.events.push(event);
        this.log(`${this.players[seat].name}：${this.sayText(event)}`);
        this.queue.shift();
        return true;
    }

    do_vote(seat, { target }) {
        if (this.phase !== 'vote') return this.fail('今は投票できません');
        if (!this.targets(seat).includes(target)) return this.fail('相手を選んでください');
        this.picks[seat] = target;
        return true;
    }

    sayText({ kind, target, role, wolf }) {
        const name = target === undefined ? '' : this.players[target].name;
        if (kind === 'suspect') return `「${name}は怪しい」`;
        if (kind === 'trust') return `「${name}を信じる」`;
        if (kind === 'claim') return `「自分は${ROLE_NAMES[role]}だ」`;
        if (kind === 'result') return `「占いの結果、${name}は${wolf ? '人狼だった' : '人狼ではなかった'}」`;
        return '「様子を見る」';
    }

    // 全員がそろったら、次の段階へ進める
    advance() {
        if (this.phase === 'talk') {
            if (this.queue.length) return;
            if (this.round < ROUNDS) {
                this.round++;
                this.queue = this.talkOrder();
                return;
            }
            this.phase = 'vote';
            this.picks = {};
            this.log('投票の時間です');
            return;
        }
        if (this.actors().length) return;
        if (this.phase === 'night') this.resolveNight();
        else this.resolveVote();
    }

    // 生きている人を、日ごとにずらした席の順で
    talkOrder() {
        const alive = this.alive();
        const at = this.start % alive.length;
        return [...alive.slice(at), ...alive.slice(0, at)];
    }

    // 割れたら、くじで1人
    most(targets) {
        const counts = new Map();
        targets.forEach(t => counts.set(t, (counts.get(t) ?? 0) + 1));
        const top = Math.max(...counts.values());
        const tied = [...counts.keys()].filter(t => counts.get(t) === top).sort((a, b) => a - b);
        return { target: tied.length === 1 ? tied[0] : tied[Math.floor(this.random() * tied.length)], tied: tied.length > 1 };
    }

    resolveNight() {
        let victim = null;
        if (this.day > 1) {
            const attack = this.most(this.players.filter(p => p.alive && p.role === 'wolf').map(p => this.picks[p.id])).target;
            const guarded = this.guards.some(g => g.day === this.day && g.target === attack && this.players[g.seat].alive);
            if (!guarded) victim = attack;
        }
        if (victim !== null) this.leave(victim, 'night');
        this.events.push({ t: 'dawn', day: this.day, victim });
        if (this.day === 1) this.log('朝になりました。最初の夜は、何も起きませんでした');
        else this.log(victim === null ? '朝になりました。だれも村を去りませんでした' : `朝になりました。${this.players[victim].name}が村を去りました`);
        if (this.checkEnd()) return;
        this.phase = 'talk';
        this.round = 1;
        this.picks = {};
        this.start = Math.floor(this.random() * MAX_PLAYERS);
        this.queue = this.talkOrder();
    }

    resolveVote() {
        const votes = this.alive().map(id => [id, this.picks[id]]);
        const { target: out, tied } = this.most(votes.map(v => v[1]));
        this.events.push({ t: 'vote', day: this.day, votes, out, tied });
        this.leave(out, 'vote');
        this.log(`投票${tied ? 'は同数で、くじの結果' : 'の結果'}、${this.players[out].name}が村を去りました`);
        if (this.checkEnd()) return;
        this.day++;
        this.phase = 'night';
        this.picks = {};
        this.log(`${this.day}日目の夜になりました`);
    }

    leave(seat, by) {
        this.players[seat].alive = false;
        this.players[seat].left = { day: this.day, by };
    }

    checkEnd() {
        const alive = this.players.filter(p => p.alive);
        const wolves = alive.filter(p => p.role === 'wolf').length;
        if (wolves > 0 && wolves < alive.length - wolves) return false;
        this.winner = wolves === 0 ? 'village' : 'wolf';
        this.winners = this.players.filter(p => (p.role === 'wolf') === (this.winner === 'wolf')).map(p => p.id);
        this.phase = 'end';
        this.picks = {};
        this.log(this.winner === 'village' ? '人狼がいなくなり、村の勝ちです' : '人狼の勝ちです');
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
