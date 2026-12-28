// オンライン対戦の定義。部屋には参加者・シード・操作の記録だけを保存する
import Match from '../../public/js/match.js';
import { CARDS, DECKS } from '../../public/js/cards/index.js';
import { suggest, normalizeLevel } from '../../public/js/cpu-player.js';
import { cpuTakesOver } from 'netplay-kit/server/cpu-takes-over.js';

const PLAYER_TYPES = ['answer', 'next', 'extraDraw', 'move', 'play', 'activate', 'attack'];

export function createDefinition(data) {
    const known = (id) => data.decks.some((deck) => deck.id === id);
    const fallback = () => data.decks[0]?.id ?? '';
    const defaults = () => ({ deck0: fallback(), deck1: data.decks[1]?.id ?? fallback(), cpuLevel: 'normal' });
    return {
        minPlayers: 2,
        maxPlayers: 2,
        allowCpu: true,
        maxSpectators: 8,
        rematch: 'host',
        leaveEffect: 'resign',

        settings: {
            defaults,
            validate: (patch, current) => {
                const next = { ...current, ...patch };
                if (typeof next.cpuLevel !== 'string') throw new Error('CPU の強さが正しくありません');
                return {
                    deck0: known(next.deck0) ? next.deck0 : fallback(),
                    deck1: known(next.deck1) ? next.deck1 : fallback(),
                    cpuLevel: normalizeLevel(next.cpuLevel)
                };
            }
        },

        create: ({ players, settings = defaults(), random }) => new Match(
            players.map((player) => ({ name: player.name, isCPU: Boolean(player.isCPU) })),
            {
                seed: Math.floor(random() * 2 ** 32),
                first: Math.floor(random() * 2),
                deckIds: [settings.deck0, settings.deck1],
                cpuLevel: normalizeLevel(settings.cpuLevel)
            },
            data
        ),

        persist: (match) => match.persist(),
        restore: (saved) => Match.replay(saved, data),

        view: (match, seat, { since } = {}) => match.view(seat, since ?? 0),
        spectatorView: (match, { since } = {}) => match.view(null, since ?? 0),
        mark: (match) => match.logs.length,
        joinMark: (match) => Math.max(0, match.logs.length - 50),

        actions: {
            command({ game, seat, message, reject }) {
                const command = message?.command;
                if (!command || typeof command !== 'object' || !PLAYER_TYPES.includes(command.type)) return reject('今はその操作はできません');
                if (!game.applyCommand(seat, command)) return reject(game.lastError ?? '今はその操作はできません');
                return undefined;
            }
        },

        isOver: (match) => match.isOver(),
        result: (match) => (match.isOver() ? { winners: [match.state.winner] } : null),

        cpu: {
            needsStep: (match) => !match.isOver() && match.players[match.actor()].isCPU,
            step: (match) => {
                const seat = match.actor();
                return match.applyCommand(seat, suggest(match, seat, match.options.cpuLevel));
            },
            progress: (match) => match.commands.length
        },

        onPlayerGone: cpuTakesOver({ onLeave: (match, seat) => match.applyCommand(seat, { type: 'resign' }) })
    };
}

export default createDefinition({ cards: CARDS, decks: DECKS });
