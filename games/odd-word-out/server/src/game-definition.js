/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * 部屋には参加者・シード・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * ビューには自分のお題だけを入れる。だれが少数派か・シードは、終わるまで入れない
 */

import Game, { MIN_PLAYERS, MAX_PLAYERS, OPTIONS, PLAYER_COMMANDS } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { cpuTakesOver } from 'netplay-kit/server/cpu-takes-over.js';

const [odd] = OPTIONS;
const pick = (value) => (odd.values.some(v => v.value === value) ? value : null);
const gone = (game) => game.actors().filter(seat => game.players[seat].isCPU);

export default {
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    allowCpu: false,
    rematch: 'host',

    settings: {
        defaults: () => ({ odd: odd.default }),
        validate: (patch, current) => ({ odd: pick(patch?.odd) ?? pick(current?.odd) ?? odd.default })
    },

    create: ({ players, settings, random }) => new Game(
        players.map(p => ({ name: p.name, isCPU: !!p.isCPU })),
        { odd: settings?.odd, seed: Math.floor(random() * 2 ** 32) }
    ),

    persist: (game) => game.persist(),
    restore: (saved) => Game.replay(saved.players, saved.options, saved.commands),

    view: (game, seat) => createGameView(game, seat),
    spectatorView: (game) => createGameView(game, null),

    actions: {
        command({ game, seat, message, reject }) {
            const command = message?.command;
            if (!command || typeof command !== 'object' || !PLAYER_COMMANDS.includes(command.type)) return reject('今はその操作はできません');
            if (!game.applyCommand(seat, command)) return reject(game.lastError ?? '今はその操作はできません');
        }
    },

    isOver: (game) => game.isOver(),
    result: (game) => (game.isOver() ? { winners: game.winners } : null),

    // CPU の相手はいない。抜けた人の席は、確認を済ませて棄権する
    cpu: {
        needsStep: (game) => gone(game).length > 0,
        step: (game) => game.applyCommand(gone(game)[0], { type: 'skip' }),
        progress: (game) => game.commands.length
    },

    onPlayerGone: cpuTakesOver()
};
