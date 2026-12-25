/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * server/src/handler.js（AWS）と、web-games の npm run dev:online（手元のテスト用サーバー）が、この定義を使う
 *
 * 部屋には参加者・設定・シード・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * 各プレイヤーには、そのプレイヤーから見える状態（ビュー）だけを送る。ほかの人の手札・山札・シードは送らない
 * （ショーダウンで開いた札だけは、全員に見える。降りた人の札は、開かない）
 */

import Game, { MIN_PLAYERS, MAX_PLAYERS, COMMAND_FIELDS, normalizeHands, normalizeWild } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, cpuActors, normalizeLevel, PROFILES } from '../../public/js/cpu-player.js';
import { GameError } from 'netplay-kit/server/room-service.js';
import { cpuTakesOver } from 'netplay-kit/server/cpu-takes-over.js';

export default {
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    allowCpu: true,
    rematch: 'host',

    // 部屋の設定：CPU の強さ・ハンド数・ワイルド・勝ち方（どれもロビーでホストが決める。値は文字列）
    settings: {
        defaults: () => ({ level: 'normal', hands: '10', wild: 'none', lowball: 'off' }),
        validate: (patch, current) => {
            const next = { ...current, ...patch };
            // 古い強さの名前（hard など）は読み替える
            const wild = normalizeWild(next.wild);
            const lowball = ['on', 'badugi'].includes(next.lowball) ? next.lowball : 'off';
            if (lowball === 'badugi' && wild !== 'none') throw new GameError('バドゥーギは、ワイルドと一緒には選べません（どちらかを「なし」に）');
            if (lowball === 'on' && wild !== 'none') throw new GameError('弱い手が勝つ遊び方は、ワイルドと一緒には選べません（どちらかを「なし」に）');
            return { level: normalizeLevel(next.level), hands: String(normalizeHands(next.hands)), wild, lowball };
        }
    },

    // シードは共通部品の乱数から作る（テストでは乱数を固定できる）
    create: ({ players, settings, random }) => new Game(
        players.map(p => ({ name: p.name, isCPU: !!p.isCPU })),
        { seed: Math.floor(random() * 2 ** 32), hands: normalizeHands(settings?.hands), wild: normalizeWild(settings?.wild), ...(settings?.lowball === 'on' ? { lowball: true } : {}), ...(settings?.lowball === 'badugi' ? { badugi: true } : {}), level: normalizeLevel(settings?.level) }
    ),

    // 保存するのは記録だけ。読み込むたびに記録から再現する
    persist: (game) => game.persist(),
    restore: (saved) => Game.replay(saved.players, saved.options, saved.commands),

    view: (game, seat, { since } = {}) => createGameView(game, seat, { since: since ?? 0 }),
    spectatorView: (game, { since } = {}) => createGameView(game, null, { since: since ?? 0 }),
    mark: (game) => game.logTotal,
    joinMark: (game) => Math.max(0, game.logTotal - 50),

    actions: {
        command({ game, seat, message, reject }) {
            // 操作の中身の検証と、記録する項目の絞り込みは Game.applyCommand が行う（断るときは状態を変えない）
            const command = message?.command;
            if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) {
                return reject('今はその操作はできません');
            }
            if (!game.applyCommand(seat, command)) return reject(game.lastError ?? '今はその操作はできません');
        }
    },

    isOver: (game) => game.isOver(),

    // 手番の人が CPU なら進める。強さは部屋の設定
    cpu: {
        needsStep: (game) => cpuActors(game).length > 0,
        step: (game) => runCpuStep(game, cpuActors(game)[0], PROFILES[normalizeLevel(game.options.level)]),
        progress: (game) => game.commands.length
    },

    // 対戦中に部屋を出た人の席は、CPU が代わりに続ける（ルールは CPU かどうかに関係しないので、記録の再現はずれない）
    // 切断は戻ってくるかもしれないので待つ
    onPlayerGone: cpuTakesOver()
};
