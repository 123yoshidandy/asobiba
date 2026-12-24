/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * server/src/handler.js（AWS）と、web-games の npm run dev:online（手元のテスト用サーバー）が、この定義を使う
 *
 * 部屋には参加者（陣営を含む）・シード・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * 各プレイヤーには、そのプレイヤーから見える状態（ビュー）だけを送る。ほかの人の手札と、森林連合の支持者の中身は送らない
 * 陣営は、参加の順に侯爵家・鷲の王朝・森林連合・放浪者を割り当てる（players に faction があれば、それを使う）
 */

import Game, { MIN_PLAYERS, MAX_PLAYERS, COMMAND_FIELDS } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, cpuActors, normalizeLevel } from '../../public/js/cpu-player.js';
import { FACTIONS } from '../../public/js/data.js';
import { cpuTakesOver } from 'netplay-kit/server/cpu-takes-over.js';
import { levelSettings } from 'netplay-kit/server/level-settings.js';

const withFactions = (players) => players.map((p, i) => ({ ...p, faction: FACTIONS.includes(p.faction) ? p.faction : FACTIONS[i] }));

// ロビーの設定：長さ（ふつう・短い）と CPU の強さ
const level = levelSettings(normalizeLevel, {
    base: {
        defaults: () => ({ length: 'normal' }),
        validate: (patch, current) => ({ length: ['normal', 'short'].includes(patch?.length) ? patch.length : current?.length ?? 'normal' })
    }
});

export default {
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    allowCpu: true,

    // ロビーで長さと CPU の強さを選ぶ
    settings: level,

    // シードは共通部品の乱数から作る（テストでは乱数を固定できる）
    create: ({ players, settings, random }) => new Game(withFactions(players), { seed: Math.floor(random() * 2 ** 32), level: level.of(settings), short: settings?.length === 'short' }),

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

    // 操作が要るのは1人ずつ（手番の人か、割り込みに答える人）なので、その人が CPU なら進める
    cpu: {
        needsStep: (game) => cpuActors(game).length > 0,
        step: (game) => runCpuStep(game, cpuActors(game)[0]),
        progress: (game) => game.commands.length
    },

    // 対戦中に部屋を出た人の席は、CPU が代わりに続ける（ルールは CPU かどうかに関係しないので、記録の再現はずれない）
    // 切断は戻ってくるかもしれないので待つ
    onPlayerGone: cpuTakesOver()
};
