/**
 * まわる犯人のルール（DOM に触れない）
 * 4枚ずつ配り、「通報者」の持ち主から1枚ずつ出す。札の効果で手札が動き、犯人の札も持ち主を変える
 */

import RecordedGame from './record.js';
import { shuffle } from './random.js';

export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 8;
export const HAND_SIZE = 4;
export const SETTINGS = {};

export const CARDS = {
    first: { name: '通報者', count: 1, text: '最初に出して、事件を知らせる' },
    culprit: { name: '犯人', count: 1, text: '手札がこれ1枚のとき出せる。出せたら勝ち' },
    detective: { name: '探偵', count: 4, text: '1人を犯人と指す（2巡目から）' },
    alibi: { name: 'アリバイ', count: 5, text: '手札にあれば、犯人でも「違う」と答える' },
    accomplice: { name: '共犯', count: 2, text: '犯人の味方になる' },
    dog: { name: '番犬', count: 1, text: '相手の札を1枚めくる。犯人なら勝ち' },
    patrol: { name: '夜回り', count: 1, text: '犯人の持ち主を、自分だけが知る' },
    witness: { name: '目撃', count: 3, text: '1人の手札を、自分だけが見る' },
    trade: { name: '交換', count: 5, text: '1人と、札を1枚ずつ取り替える' },
    pass: { name: 'まわし渡し', count: 3, text: '全員が左どなりに1枚渡す' },
    rumor: { name: 'ひそひそ話', count: 4, text: '全員が右どなりから1枚引く' },
    civilian: { name: 'やじ馬', count: 2, text: '何も起きない' }
};

// 人数ごとの、必ず入る札（通報者と犯人は、どの人数でも1枚ずつ）。残りは、ほかの札からくじで決める
export const REQUIRED = {
    3: { detective: 1, alibi: 1 },
    4: { detective: 1, alibi: 1, accomplice: 1 },
    5: { detective: 1, alibi: 2, accomplice: 1 },
    6: { detective: 2, alibi: 2, accomplice: 2 },
    7: { detective: 2, alibi: 3, accomplice: 2 },
    8: {}
};

export function buildDeck(players, random) {
    const all = Object.entries(CARDS).flatMap(([id, c]) => Array(c.count).fill(id));
    if (players === MAX_PLAYERS) return shuffle(all, random);
    const fixed = ['first', 'culprit', ...Object.entries(REQUIRED[players]).flatMap(([id, n]) => Array(n).fill(id))];
    const rest = [...all];
    fixed.forEach(id => rest.splice(rest.indexOf(id), 1));
    return shuffle([...fixed, ...shuffle(rest, random).slice(0, players * HAND_SIZE - fixed.length)], random);
}

export default class Game extends RecordedGame {
    static COMMAND_FIELDS = { play: ['index', 'target', 'pick'], give: ['index'] };

    constructor(players, options = {}) {
        super(players, options, { min: MIN_PLAYERS, max: MAX_PLAYERS });
        const n = this.players.length;
        const deck = buildDeck(n, this.random);
        this.hands = this.players.map((_, i) => deck.slice(i * HAND_SIZE, (i + 1) * HAND_SIZE));
        this.table = this.players.map(() => []);
        this.accomplices = [];
        this.pending = null;
        this.events = [];
        this.result = null;
        this.opening = true;
        this.phase = 'play';
        this.turn = this.hands.findIndex(h => h.includes('first'));
        this.log(`${this.players[this.turn].name}が最初に通報者を出します`);
    }

    actors() {
        if (this.phase !== 'play') return [];
        if (this.pending) return this.pending.waiting.filter(seat => this.pending.picks[seat] === undefined);
        return [this.turn];
    }

    pause() {
        return !this.pending && this.events.length ? 700 : 0;
    }

    // 手札 index の札を出せるか
    playable(seat, index) {
        const card = this.hands[seat][index];
        if (!card || this.pending || this.turn !== seat) return false;
        if (this.opening) return card === 'first';
        return card !== 'culprit' || this.hands[seat].length === 1;
    }

    // 札の効果が相手を選ぶなら、選べる席。効果がなければ null
    targetsOf(seat, index) {
        const card = this.hands[seat][index];
        if (!['detective', 'dog', 'witness', 'trade'].includes(card)) return null;
        if ((card === 'detective' || card === 'dog') && this.accomplices.includes(seat)) return null;
        if (card === 'detective' && this.hands[seat].length > 3) return null;
        if (card === 'trade' && this.hands[seat].length < 2) return null;
        const list = this.players.map(p => p.id).filter(id => id !== seat && this.hands[id].length);
        return list.length ? list : null;
    }

    counts() {
        return this.hands.map(h => h.length);
    }

    event(data, priv = {}) {
        this.events.push({ ...data, counts: this.counts(), priv });
    }

    handle(seat, command) {
        return command.type === 'give' ? this.give(seat, command.index) : this.playCard(seat, command);
    }

    playCard(seat, { index, target, pick }) {
        if (this.pending) return this.fail('札を渡すのを待っています');
        if (this.turn !== seat) return this.fail('あなたの番ではありません');
        if (!Number.isInteger(index) || !this.playable(seat, index)) return this.fail('その札は今は出せません');
        const card = this.hands[seat][index];
        const targets = this.targetsOf(seat, index);
        if (targets && !targets.includes(target)) return this.fail('相手を選びます');
        if (targets && card === 'dog' && !(Number.isInteger(pick) && pick >= 0 && pick < this.hands[target].length)) return this.fail('めくる札を選びます');
        const to = targets ? target : null;
        const name = this.players[seat].name;
        this.hands[seat].splice(index, 1);
        this.table[seat].push(card);
        this.opening = false;
        this.event({ t: 'play', seat, card, target: to });
        this.log(`${name}が${CARDS[card].name}を出しました`);
        if (card === 'culprit') {
            this.finish('culprit', seat, seat);
            return true;
        }
        if (card === 'accomplice') this.accomplices.push(seat);
        else if (card === 'detective' && targets) {
            const hit = this.hands[to].includes('culprit') && !this.hands[to].includes('alibi');
            this.event({ t: 'detect', seat, target: to, hit });
            this.log(`${name}が${this.players[to].name}を指しました。${hit ? '犯人でした' : '「違います」'}`);
            if (hit) {
                this.finish('detective', seat, to);
                return true;
            }
        } else if (card === 'dog' && targets) {
            const found = this.hands[to][pick];
            this.event({ t: 'dog', seat, target: to, found });
            this.log(`番犬が${this.players[to].name}の札をめくると、${CARDS[found].name}でした`);
            if (found === 'culprit') {
                this.finish('dog', seat, to);
                return true;
            }
        } else if (card === 'witness' && targets) {
            this.event({ t: 'witness', seat, target: to }, { [seat]: { cards: [...this.hands[to]] } });
            this.log(`${name}が${this.players[to].name}の手札を見ました`);
        } else if (card === 'patrol') {
            const holder = this.hands.findIndex(h => h.includes('culprit'));
            this.event({ t: 'patrol', seat }, { [seat]: { holder } });
        } else if (card === 'trade' && targets) {
            this.log(`${name}と${this.players[to].name}が札を取り替えます`);
            this.pending = { type: 'trade', actor: seat, target: to, waiting: [seat, to], picks: {} };
            return true;
        } else if (card === 'pass') {
            const holders = this.holders();
            if (holders.length > 1) {
                this.pending = { type: 'pass', actor: seat, waiting: holders, picks: {} };
                return true;
            }
        } else if (card === 'rumor') this.rumor();
        this.next();
        return true;
    }

    holders() {
        return this.players.map(p => p.id).filter(id => this.hands[id].length);
    }

    give(seat, index) {
        const pending = this.pending;
        if (!pending || !pending.waiting.includes(seat) || pending.picks[seat] !== undefined) return this.fail('今は渡せません');
        if (!Number.isInteger(index) || !this.hands[seat][index]) return this.fail('その札は持っていません');
        pending.picks[seat] = index;
        if (pending.waiting.some(s => pending.picks[s] === undefined)) return true;
        const moves = pending.waiting.map((from, i) => ({
            from,
            to: pending.type === 'trade' ? (from === pending.actor ? pending.target : pending.actor) : pending.waiting[(i + 1) % pending.waiting.length],
            index: pending.picks[from]
        }));
        this.pending = null;
        this.moveCards(pending.type, moves);
        this.next();
        return true;
    }

    rumor() {
        const holders = this.holders();
        if (holders.length < 2) return;
        // 右どなり（番の順で前の席）の札を、くじで1枚
        this.moveCards('rumor', holders.map((to, i) => {
            const from = holders[(i + holders.length - 1) % holders.length];
            return { from, to, index: Math.floor(this.random() * this.hands[from].length) };
        }));
    }

    // 同時に動かす。動いた札は、渡した人と受け取った人だけが知る
    moveCards(kind, moves) {
        const taken = moves.map(m => ({ ...m, card: this.hands[m.from][m.index] }));
        taken.forEach(m => this.hands[m.from].splice(m.index, 1));
        const priv = {};
        const note = (seat) => (priv[seat] ??= {});
        taken.forEach(m => {
            this.hands[m.to].push(m.card);
            Object.assign(note(m.from), { gave: m.card, to: m.to });
            Object.assign(note(m.to), { got: m.card, from: m.from });
        });
        this.event({ t: 'move', kind, moves: taken.map(m => ({ from: m.from, to: m.to })) }, priv);
    }

    next() {
        const n = this.players.length;
        for (let i = 1; i <= n; i++) {
            const seat = (this.turn + i) % n;
            if (this.hands[seat].length) {
                this.turn = seat;
                return;
            }
        }
    }

    finish(reason, actor, culprit) {
        this.phase = 'end';
        this.turn = null;
        this.result = { reason, actor, culprit };
        this.winners = reason === 'culprit' ? [...new Set([actor, ...this.accomplices])] : [actor];
        this.log(`終わりです。${this.winners.map(i => this.players[i].name).join('・')}の勝ち`);
    }
}
