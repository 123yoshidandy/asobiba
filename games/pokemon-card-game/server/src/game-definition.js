/**
 * オンライン対戦の部屋に差し込む、ポケモンカードゲームの定義（部屋の仕組みは netplay-kit（packages/netplay-kit）の共通部品）
 *
 * 部屋には参加者・シード・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * 各プレイヤーには、そのプレイヤーから見える状態（ビュー）だけを送る
 * デッキは対戦の最初に、各プレイヤーが { type: 'deck', cards, format } で送る（format は 'standard'（なければこちら）か 'extra'）
 */

import Game, { RULES_VERSION } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, actingPlayerId } from '../../public/js/cpu-player.js';

// 端末から受け付ける操作と、記録する項目（proxy はサーバーだけが使う）
export const COMMAND_FIELDS = {
    deck: ['cards', 'format'],
    playBasic: ['uid'],
    evolve: ['uid', 'target'],
    attachEnergy: ['uid', 'target'],
    playTrainer: ['uid', 'target'],
    useAbility: ['target', 'from'],
    useHandAbility: ['uid'],
    useDiscardAction: ['uid'],
    useStadium: [],
    retreat: ['target'],
    attack: ['index', 'pokemon'],
    endTurn: [],
    concede: [],
    answer: ['answer']
};

export default {
    minPlayers: 2,
    maxPlayers: 2,
    allowCpu: true,
    maxSpectators: 8,
    rematch: 'host',
    maxCpuSteps: 3000, // 人の番が来るまで CPU を続けて進める手数の上限（安全装置）。CPU の番は手数が多いので、大きめにする

    create({ players, random }) {
        const options = { seed: Math.floor(random() * 2 ** 32), rules: RULES_VERSION, salt: [...crypto.getRandomValues(new Uint32Array(3))] };
        return startGame(players.map(({ name, isCPU }) => ({ name, isCPU })), options, []);
    },

    // 保存するのは参加者（開始したときの CPU の指定）・シード・操作の記録だけ
    persist: (game) => ({ players: game.startingPlayers, options: game.startingOptions, commands: game.commands }),
    restore: (saved) => startGame(saved.players, saved.options, saved.commands),

    view: (game, seat) => createGameView(game, seat),
    // 観戦者のビュー。どちらの手札・山札・サイドも枚数だけ（選択の中身とできる操作も入れない）
    spectatorView: (game) => createGameView(game, null),

    actions: {
        command({ game, seat, message, reject }) {
            const command = message.command;
            const fields = command && typeof command === 'object' && Object.hasOwn(COMMAND_FIELDS, command.type) ? COMMAND_FIELDS[command.type] : null;
            if (!fields) return reject('不明な操作です');
            // 記録する項目だけに絞る
            const accepted = { type: command.type, ...Object.fromEntries(fields.map(field => [field, command[field]])) };
            if (!game.applyCommand(seat, accepted)) reject(game.lastError ?? '今はその操作はできません');
        }
    },

    isOver: (game) => game.phase === 'end',

    // 利用者ごとの記録に使う結果：勝った席か、引き分け（winner は席の番号、引き分けは 'draw'）
    result: (game) => {
        if (game.phase !== 'end') return null;
        return Number.isInteger(game.winner) ? { winners: [game.winner] } : { draw: true };
    },

    cpu: {
        needsStep: (game) => {
            const playerId = actingPlayerId(game);
            return playerId !== null && game.players[playerId].isCPU;
        },
        step: (game) => runCpuStep(game),
        progress: (game) => game.commands.length
    },

    // 対戦中に自分で部屋を出たら負け（部屋の側で終える）
    leaveEffect: 'lose',

    // 切断したまま替えられた席は、以後 CPU が代わりに操作する（切断は戻ってくるかもしれないので待つ）
    onPlayerGone(ctx, { seat, reason }) {
        if (reason !== 'left' || !ctx.game.applyCommand(seat, { type: 'proxy' })) ctx.ignore();
    }
};

// 記録からゲームを作る（開始したときの参加者とオプションは、保存するために残しておく）
function startGame(players, options, commands) {
    const game = Game.replay(players, options, commands);
    game.startingPlayers = players;
    game.startingOptions = options;
    return game;
}
