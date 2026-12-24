/**
 * ひそか隊の任務のルール（DOM に触れない）
 * リーダーが班を選ぶ → 全員が投票 → 班の人が成功か失敗をひそかに出す。3回成功で味方、3回失敗か5回連続の否決で裏切り者の勝ち
 */

import RecordedGame from './record.js';
import { shuffle } from './random.js';

export const MIN_PLAYERS = 5;
export const MAX_PLAYERS = 10;
export const SETTINGS = {};
export const MISSIONS = 5;
export const MAX_REJECTS = 5;
export const SPIES = { 5: 2, 6: 2, 7: 3, 8: 3, 9: 3, 10: 4 };
export const TEAM_SIZES = {
    5: [2, 3, 2, 3, 3], 6: [2, 3, 4, 3, 4], 7: [2, 3, 3, 4, 4],
    8: [3, 4, 4, 5, 5], 9: [3, 4, 4, 5, 5], 10: [3, 4, 4, 5, 5]
};
// 失敗にするのに要る枚数（7人以上の4回目は2枚）
export const failsNeeded = (count, mission) => (count >= 7 && mission === 3 ? 2 : 1);

export const SAYINGS = {
    yes: () => 'この班に賛成です',
    no: () => 'この班には反対です',
    trust: (name) => `${name}は信じられる`,
    doubt: (name) => `${name}があやしい`,
    me: () => '私は味方です'
};
export const needsTarget = (kind) => kind === 'trust' || kind === 'doubt';

export default class Game extends RecordedGame {
    static COMMAND_FIELDS = { team: ['members'], say: ['kind', 'target'], vote: ['approve'], mission: ['success'] };

    constructor(players, options = {}) {
        super(players, options, { min: MIN_PLAYERS, max: MAX_PLAYERS });
        const n = this.players.length;
        const roles = shuffle(Array.from({ length: n }, (_, i) => i < SPIES[n]), this.random);
        this.spy = roles;
        this.leader = Math.floor(this.random() * n);
        this.mission = 0;
        this.rejects = 0;
        this.results = [];    // 任務の結果（だれが出したかは cards に分けて持ち、終局まで見せない）
        this.cards = [];
        this.proposals = [];  // 投票の終わった提案
        this.talk = [];
        this.spoke = [];
        this.startTeam();
    }

    startTeam() {
        this.phase = 'team';
        this.team = [];
        this.votes = this.players.map(() => null);
        this.plays = {};
        this.spoke = [];
    }

    get size() {
        return TEAM_SIZES[this.players.length][this.mission];
    }

    actors() {
        if (this.phase === 'team') return [this.leader];
        if (this.phase === 'vote') return this.players.filter(p => this.votes[p.id] === null).map(p => p.id);
        if (this.phase === 'mission') return this.team.filter(s => this.plays[s] === undefined);
        return [];
    }

    // 画面で投票や結果を見せる時間（ミリ秒）
    pause() {
        return this.phase === 'team' && this.proposals.length ? 1600 : 0;
    }

    handle(seat, command) {
        if (command.type === 'team') return this.propose(seat, command.members);
        if (command.type === 'say') return this.say(seat, command);
        if (command.type === 'vote') return this.vote(seat, command.approve);
        return this.play(seat, command.success);
    }

    propose(seat, members) {
        if (this.phase !== 'team' || seat !== this.leader) return this.fail('班を選ぶのはリーダーです');
        const valid = Array.isArray(members) && members.length === this.size
            && new Set(members).size === members.length && members.every(s => Number.isInteger(s) && this.players[s]);
        if (!valid) return this.fail(`${this.size}人を選びます`);
        this.team = [...members].sort((a, b) => a - b);
        this.phase = 'vote';
        this.log(`${this.players[seat].name}の班：${this.names(this.team)}`);
        return true;
    }

    say(seat, { kind, target }) {
        if (this.phase !== 'vote' || this.votes[seat] !== null) return this.fail('今は話せません');
        if (this.spoke.includes(seat)) return this.fail('1回の提案で話せるのは1回です');
        if (!Object.hasOwn(SAYINGS, kind)) return this.fail('その言葉はありません');
        if (needsTarget(kind)) {
            if (!Number.isInteger(target) || !this.players[target] || target === seat) return this.fail('相手を選びます');
        } else if (target !== undefined) return this.fail('相手は選べません');
        this.spoke.push(seat);
        const text = `${this.players[seat].name}「${SAYINGS[kind](this.players[target]?.name)}」`;
        this.talk.push(text);
        if (this.talk.length > 6) this.talk.shift();
        this.log(text);
        return true;
    }

    vote(seat, approve) {
        if (this.phase !== 'vote' || this.votes[seat] !== null) return this.fail('今は投票できません');
        if (typeof approve !== 'boolean') return this.fail('賛成か反対を選びます');
        this.votes[seat] = approve;
        if (this.votes.every(v => v !== null)) this.countVotes();
        return true;
    }

    countVotes() {
        const yes = this.votes.filter(Boolean).length;
        const approved = yes * 2 > this.players.length;
        this.proposals.push({ mission: this.mission, leader: this.leader, team: [...this.team], votes: [...this.votes], approved });
        this.log(`投票：賛成${yes}・反対${this.players.length - yes}。${approved ? '出発します' : '否決されました'}`);
        this.leader = (this.leader + 1) % this.players.length;
        if (approved) {
            this.rejects = 0;
            this.phase = 'mission';
            return;
        }
        this.rejects++;
        if (this.rejects >= MAX_REJECTS) this.finish(true, `${MAX_REJECTS}回続けて否決されました`);
        else this.startTeam();
    }

    play(seat, success) {
        if (this.phase !== 'mission' || !this.team.includes(seat) || this.plays[seat] !== undefined) return this.fail('今は任務に出せません');
        if (typeof success !== 'boolean') return this.fail('成功か失敗を選びます');
        if (!success && !this.spy[seat]) return this.fail('味方は成功しか出せません');
        this.plays[seat] = success;
        if (this.team.every(s => this.plays[s] !== undefined)) this.endMission();
        return true;
    }

    endMission() {
        const fails = this.team.filter(s => !this.plays[s]).length;
        const success = fails < failsNeeded(this.players.length, this.mission);
        this.results.push({ team: [...this.team], fails, success });
        this.cards.push({ ...this.plays });
        this.log(`${this.mission + 1}回目の任務は${success ? '成功' : '失敗'}（失敗の札 ${fails}枚）`);
        const good = this.results.filter(r => r.success).length;
        if (good >= 3) return this.finish(false, '任務を3回成功させました');
        if (this.results.length - good >= 3) return this.finish(true, '任務が3回失敗しました');
        this.mission++;
        this.startTeam();
    }

    finish(spiesWin, reason) {
        this.phase = 'end';
        this.spiesWin = spiesWin;
        this.reason = reason;
        this.winners = this.players.filter(p => this.spy[p.id] === spiesWin).map(p => p.id);
        this.log(`${spiesWin ? '裏切り者' : '味方'}の勝ち。裏切り者は${this.names(this.players.filter(p => this.spy[p.id]).map(p => p.id))}`);
    }

    names(seats) {
        return seats.map(s => this.players[s].name).join('・');
    }
}
