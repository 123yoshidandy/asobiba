/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * 部屋には参加者・シード・操作の記録を保存し、記録から作り直す
 * 蹴る人と守る人の選んだコースは、両方そろうまでビューに入れない（「選んだ」ことだけ送る）
 */

import { createMatch, pickZone, cpuZone, restoreMatch, createView, winnerSeat } from '../../public/js/versus.js';
import { normalizeLevel } from '../../public/js/cpu-player.js';
import { cpuTakesOver } from 'netplay-kit/server/cpu-takes-over.js';

const waitingCpu = (game) => game.players.findIndex((p, seat) => p.isCPU && game.picks[seat] === null);

export default {
    minPlayers: 2,
    maxPlayers: 2,
    allowCpu: false,
    maxSpectators: 8,

    settings: {
        defaults: () => ({ cpuLevel: 'normal' }),
        validate: (patch, current) => ({ cpuLevel: normalizeLevel(patch?.cpuLevel ?? current?.cpuLevel) })
    },

    create: ({ players, settings, random, firstSeat }) => createMatch({
        players, seed: Math.floor(random() * 2 ** 32), first: firstSeat ?? 0, level: settings?.cpuLevel
    }),

    persist: (game) => ({
        players: game.players.map(p => ({ ...p })), seed: game.seed, first: game.first, level: game.level,
        commands: game.commands.map(c => [...c])
    }),
    restore: (saved) => restoreMatch(saved),

    view: (game, seat) => createView(game, seat),
    spectatorView: (game) => createView(game, null),

    actions: {
        command({ game, seat, message, reject, ignore }) {
            const command = message?.command;
            if (command?.type !== 'pick') return reject('今はその操作はできません');
            if (command.n !== game.kicks.length) return ignore();
            if (!pickZone(game, seat, command.zone, command.n)) return reject('今はその操作はできません');
        }
    },

    isOver: (game) => game.phase === 'over',
    result: (game) => {
        const winner = winnerSeat(game);
        if (winner === null) return null;
        return winner === 'draw' ? { draw: true } : { winners: [winner] };
    },

    cpu: {
        needsStep: (game) => game.phase === 'play' && waitingCpu(game) >= 0,
        step: (game) => {
            const seat = waitingCpu(game);
            return seat >= 0 && pickZone(game, seat, cpuZone(game, seat), game.kicks.length);
        },
        progress: (game) => game.commands.length
    },

    // 対戦中に自分で部屋を出たら負け。切断したまま替えられた席は、CPU が続ける
    leaveEffect: 'lose',
    onPlayerGone: cpuTakesOver({ isOver: (game) => game.phase === 'over' })
};
