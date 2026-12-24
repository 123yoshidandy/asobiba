/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * server/src/handler.js（AWS）と、web-games の npm run dev:online（手元のテスト用サーバー）が、この定義を使う
 *
 * 部屋には参加者・シード・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * パッチワークに隠れた情報はないが、置ける場所の一覧は動く本人のビューにだけ入る
 */

import Game from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, isCpuTurn, normalizeLevel, CPU_STYLES } from '../../public/js/cpu-player.js';
import { cpuTakesOver } from 'netplay-kit/server/cpu-takes-over.js';
import { levelSettings } from 'netplay-kit/server/level-settings.js';

const isInt = (v) => Number.isInteger(v);

// 操作の形を確かめ、記録してよい項目だけにする（形が違えば null）
function normalize(command) {
    if (!command || typeof command !== 'object') return null;
    if (command.type === 'advance') return { type: 'advance' };
    if (command.type === 'buy') {
        const { choice, orient, x, y } = command;
        return [choice, orient, x, y].every(isInt) ? { type: 'buy', choice, orient, x, y } : null;
    }
    if (command.type === 'leather') return isInt(command.x) && isInt(command.y) ? { type: 'leather', x: command.x, y: command.y } : null;
    return null;
}

const level = levelSettings(normalizeLevel);

export default level.remember({
    minPlayers: 2,
    maxPlayers: 2,
    allowCpu: true,

    // ロビーで CPU の強さを選ぶ
    settings: level,

    // シードは共通部品の乱数から作る（テストでは乱数を固定できる）
    create: ({ players, random }) => new Game(players, { seed: Math.floor(random() * 2 ** 32) }),

    // 利用者ごとの記録：勝った席は game.result.winner（同点は先にゴールした方）
    result: (game) => (game.result ? { winners: [game.result.winner] } : null),

    // 保存するのは記録だけ。読み込むたびに記録から再現する
    persist: (game) => ({
        players: game.players.map(p => ({ name: p.name, isCPU: p.isCPU })),
        options: { seed: game.seed },
        commands: game.commands
    }),
    restore: (saved) => Game.replay(saved.players, saved.options, saved.commands),

    view: (game, seat) => createGameView(game, seat),
    spectatorView: (game) => createGameView(game, null),
    mark: (game) => game.commands.length,
    joinMark: (game) => game.commands.length,

    actions: {
        command({ game, seat, message, reject }) {
            // ルールの検証は Game.applyCommand が行う（断るときは状態を変えない）
            const command = normalize(message?.command);
            if (!command) return reject('今はその操作はできません');
            if (!game.applyCommand(seat, command)) return reject(game.lastError ?? '今はその操作はできません');
        }
    },

    isOver: (game) => game.isOver,

    // CPU の手番なら進める
    cpu: {
        needsStep: (game) => isCpuTurn(game),
        step: (game) => runCpuStep(game, CPU_STYLES[game.cpuLevel]),
        progress: (game) => game.commands.length
    },

    // 対戦中に自分で部屋を出たら負け（部屋の側で終える）
    leaveEffect: 'lose',

    // 切断したまま替えられた席は、CPU が代わりに続ける（ルールは CPU かどうかに関係しないので、記録の再現はずれない）
    // 切断は戻ってくるかもしれないので待つ
    onPlayerGone: cpuTakesOver()
});
