/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * server/src/handler.js（AWS）と、web-games の npm run dev:online（手元のテスト用サーバー）が、この定義を使う
 *
 * 部屋には参加者・シード・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * ヤッツィーには伏せる情報がないので、全員に同じビューを送る
 */

import Game, { MIN_PLAYERS, MAX_PLAYERS, COMMAND_FIELDS } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, cpuActors, normalizeLevel, PROFILES } from '../../public/js/cpu-player.js';
import { cpuTakesOver } from 'netplay-kit/server/cpu-takes-over.js';
import { levelSettings } from 'netplay-kit/server/level-settings.js';

// CPU の強さ・得点表を3列にするか・上から順にするか・もらい目・マキシ（設定がない古い部屋は、1列・自由な順・もらい目なし・5個）
const level = levelSettings(normalizeLevel, {
    base: {
        defaults: () => ({ triple: false, inOrder: false, handoff: false, maxi: false }),
        validate: (patch, current) => {
            const maxi = typeof patch?.maxi === 'boolean' ? patch.maxi : Boolean(current.maxi);
            return {
                maxi,
                // マキシは1列だけ
                triple: !maxi && (typeof patch?.triple === 'boolean' ? patch.triple : Boolean(current.triple)),
                inOrder: typeof patch?.inOrder === 'boolean' ? patch.inOrder : Boolean(current.inOrder),
                handoff: typeof patch?.handoff === 'boolean' ? patch.handoff : Boolean(current.handoff)
            };
        }
    }
});

export default level.remember({
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    allowCpu: true,

    // ロビーで CPU の強さ・列の数・順番を選ぶ
    settings: level,

    // シードは共通部品の乱数から作る（テストでは乱数を固定できる）
    create: ({ players, random, settings }) => new Game(players, { seed: Math.floor(random() * 2 ** 32), triple: Boolean(settings?.triple), inOrder: Boolean(settings?.inOrder), handoff: Boolean(settings?.handoff), maxi: Boolean(settings?.maxi) }),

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

    // 手番は1人ずつなので、手番の人が CPU なら進める
    cpu: {
        needsStep: (game) => cpuActors(game).length > 0,
        step: (game) => runCpuStep(game, cpuActors(game)[0], PROFILES[game.cpuLevel]),
        progress: (game) => game.commands.length
    },

    // 対戦中に部屋を出た人の席は、CPU が代わりに続ける（ルールは CPU かどうかに関係しないので、記録の再現はずれない）
    // 切断は戻ってくるかもしれないので待つ
    onPlayerGone: cpuTakesOver()
});
