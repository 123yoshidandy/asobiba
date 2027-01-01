// オンライン対戦の定義。部屋には参加者・シード・操作の記録だけを保存する
import Match from '../../public/js/match.js';
import { RULES_VERSION, DECK_SIZE, LINE_SIZE } from '../../public/js/game.js';
import { CARDS, DECKS } from '../../public/js/cards/index.js';
import { suggest, normalizeLevel } from '../../public/js/cpu-player.js';
import { cpuTakesOver } from 'netplay-kit/server/cpu-takes-over.js';

// 操作の種類ごとに受け付ける欄。true は必ず要る欄
const FIELDS = {
    answer: { choice: true, uid: false, target: false, raidOn: false, picks: false, zone: false, redraw: false, skip: false, bottom: false, use: false, toFront: false },
    move: { uids: true },
    play: { uid: true, zone: false, replace: false, raidOn: false, toFront: false },
    attack: { uid: true, target: false },
    activate: { uid: true },
    next: {},
    extraDraw: {}
};
const MAX_NUMBER = 1_000_000;
const isNumber = (value) => Number.isSafeInteger(value) && value > 0 && value < MAX_NUMBER;
const numbers = (max) => (value) => Array.isArray(value) && value.length <= max && value.every(isNumber);
const isFlag = (value) => typeof value === 'boolean';
const CHECKS = {
    choice: isNumber, uid: isNumber, target: isNumber, raidOn: isNumber, replace: isNumber,
    picks: numbers(DECK_SIZE), uids: numbers(LINE_SIZE * 2),
    zone: (value) => value === 'front' || value === 'energy',
    redraw: isFlag, skip: isFlag, bottom: isFlag, use: isFlag, toFront: isFlag
};

// 受け付ける欄だけを写した操作を返す。形がおかしければ null
function cleanCommand(command) {
    if (!command || typeof command !== 'object' || !Object.hasOwn(FIELDS, command.type)) return null;
    const clean = { type: command.type };
    for (const [key, required] of Object.entries(FIELDS[command.type])) {
        const value = command[key];
        if (value === undefined) {
            if (required) return null;
        } else if (!CHECKS[key](value)) return null;
        else clean[key] = Array.isArray(value) ? [...value] : value;
    }
    return clean;
}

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
                cpuLevel: normalizeLevel(settings.cpuLevel),
                rules: RULES_VERSION,
                salt: [...crypto.getRandomValues(new Uint32Array(3))]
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
                const command = cleanCommand(message?.command);
                if (!command) return reject('今はその操作はできません');
                // 操作は、画面に出ていた場面の印（seen）を添えて届く。先に場面が進んでいたら、次の場面に当てずに断る
                // 印を添えない古い画面は、そのまま受ける
                if (message.command.seen !== undefined && message.command.seen !== game.commands.length) return reject('場面が先に進みました');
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
