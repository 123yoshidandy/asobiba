// 1局ぶん。シードと操作の記録だけで再現できる。手元の対戦とサーバーで同じものを使う
import { createGame, applyAction, resign, viewFor } from './game.js';

const LOG_LIMIT = 200;
const TARGET_TEXTS = { retire: 'を退場させた', bounce: 'を手札に戻した', returnAlly: 'を手札に戻した', recover: 'を場外から手札に加えた' };

// 履歴の1行。見えている情報（場の札・めくられた札）だけを書く。なければ null
function logText(before, seat, action) {
    const cardName = (uid) => {
        for (const player of before.players) {
            const card = [...player.hand, ...player.front, ...player.energy, ...player.outside].find((each) => each.uid === uid);
            if (card) return before.cards[card.id].name;
        }
        return '札';
    };
    const { pending } = before;
    switch (action.type) {
    case 'move': return action.uids.length ? `${action.uids.map(cardName).join('・')}を移した` : null;
    case 'play': return action.raidOn === undefined ? `${cardName(action.uid)}を使った` : `${cardName(action.uid)}でレイドした`;
    case 'activate': return `${cardName(action.uid)}の効果を起動した`;
    case 'attack': return `${cardName(action.uid)}でアタック${action.target === undefined ? '' : `（${cardName(action.target)}を狙う）`}`;
    case 'extraDraw': return '追加で1枚引いた';
    case 'resign': return '投了した';
    case 'answer':
        if (pending.kind === 'mulligan') return action.redraw ? '引き直した' : null;
        if (pending.kind === 'block') return action.uid === undefined ? 'ブロックしなかった' : `${cardName(action.uid)}でブロックした`;
        if (pending.kind === 'life') return `ライフを${action.picks.length}枚めくった`;
        if (pending.kind === 'look') {
            const names = pending.cards.filter((card) => action.picks.includes(card.uid)).map((card) => before.cards[card.id].name);
            return names.length ? `${names.join('・')}を公開して手札に加えた` : '山札を見て、加えなかった';
        }
        if (pending.kind === 'peek') return `山札の上を見て、${action.bottom ? '下' : '上'}に置いた`;
        if (pending.kind === 'drop') return `${action.picks.map(cardName).join('・')}を場外に置いた`;
        if (pending.kind === 'target') return action.skip ? null : `${cardName(action.uid)}${TARGET_TEXTS[pending.step.op] ?? 'を選んだ'}`;
        if (pending.kind === 'trigger') return `${before.cards[pending.card.id].name}のトリガーを${action.use ? '使った' : '使わなかった'}`;
        return null;
    default: return null;
    }
}

export default class Match {
    // players: [{ name, isCPU }]。options: { seed, deckIds: [2つ], first, cpuLevel }。data: { cards, decks }
    constructor(players, options, data) {
        const decks = options.deckIds.map((id) => data.decks.find((deck) => deck.id === id)?.cards);
        if (decks.some((deck) => !deck)) throw new Error('デッキがありません');
        this.players = players.map((player) => ({ ...player }));
        this.options = { ...options, deckIds: [...options.deckIds] };
        this.data = data;
        this.state = createGame({ seed: options.seed, cards: data.cards, decks, first: options.first ?? 0, rules: options.rules, salt: options.salt });
        this.commands = [];
        this.logs = [];
        this.plays = [];   // 出した札と使ったイベント（画面が大きく出す。どれも公開の情報）
        this.playCount = 0;
        this.lastError = null;
    }

    static replay(saved, data) {
        const match = new Match(saved.players, saved.options, data);
        for (const entry of saved.commands) {
            // 初めの版の保存は、操作の欄が action だった
            const { seat, command, action, ...unknown } = entry;
            if (Object.keys(unknown).length || !match.applyCommand(seat, command ?? action)) throw new Error('記録を再現できません');
        }
        return match;
    }

    applyCommand(seat, action) {
        const before = this.state;
        try {
            this.state = action?.type === 'resign' ? resign(before, seat) : applyAction(before, seat, action);
        } catch (error) {
            this.lastError = error.message;
            return false;
        }
        this.lastError = null;
        this.commands.push({ seat, command: action });
        if (action.type === 'play') this.addPlay(before, seat, action);
        const text = logText(before, seat, action);
        if (text) this.logs.push(`${this.players[seat].name}：${text}`);
        return true;
    }

    addPlay(before, seat, action) {
        const card = before.players[seat].hand.find((each) => each.uid === action.uid);
        const kind = before.cards[card.id].type === 'event' ? 'event' : action.raidOn === undefined ? 'enter' : 'raid';
        this.plays = [...this.plays, { seq: ++this.playCount, seat, kind, id: card.id }].slice(-3);
    }

    // 次に操作する席
    actor() {
        if (this.state.winner !== null) return null;
        return this.state.pending ? this.state.pending.player : this.state.turn;
    }

    isOver() {
        return this.state.winner !== null;
    }

    persist() {
        return { players: this.players, options: this.options, commands: [...this.commands] };
    }

    view(seat, since = 0) {
        return {
            ...viewFor(this.state, seat),
            you: seat,
            names: this.players.map((player) => player.name),
            cpu: this.players.map((player) => Boolean(player.isCPU)),
            deckNames: this.options.deckIds.map((id) => this.data.decks.find((deck) => deck.id === id).name),
            logs: this.logs.slice(since).slice(-LOG_LIMIT),
            logCount: this.logs.length,
            plays: [...this.plays],
            steps: this.commands.length
        };
    }
}
