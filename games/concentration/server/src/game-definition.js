/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * server/src/handler.js（AWS）と、web-games の npm run dev:online（手元のテスト用サーバー）が、この定義を使う
 *
 * 部屋には参加者・シード・枚数・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * 各プレイヤーにはビューだけを送る。伏せた札の中身は送らない（送るのは、めくられた札と取られた札だけ）
 * 2〜4人で遊ぶ。枚数・CPU の強さ・そろえる枚数（2・3・4枚。triple は false・true・'quad'）・入れ替えのあるなしを部屋の設定に持つ
 */

import Game, { MAX_PLAYERS, COMMAND_FIELDS, DEFAULT_COUNT, normalizeCount } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, cpuActors, normalizeLevel, PROFILES } from '../../public/js/cpu-player.js';
import { cpuTakesOver } from 'netplay-kit/server/cpu-takes-over.js';

export default {
    minPlayers: 2,
    maxPlayers: MAX_PLAYERS,
    allowCpu: true,

    settings: {
        defaults: () => ({ count: DEFAULT_COUNT, level: 'normal', triple: false, swap: false }), // triple・swap がない古い部屋は、2枚・入れ替えなし
        validate: (patch, current) => ({
            count: patch?.count != null ? normalizeCount(patch.count) : current.count,
            level: patch?.level != null ? normalizeLevel(patch.level) : current.level,
            triple: patch?.triple === 'quad' || typeof patch?.triple === 'boolean' ? patch.triple : current.triple === 'quad' ? 'quad' : Boolean(current.triple),
            swap: typeof patch?.swap === 'boolean' ? patch.swap : Boolean(current.swap)
        })
    },

    // シードは共通部品の乱数から作る（テストでは乱数を固定できる）。CPU の強さは記録とは別に持つ
    create: ({ players, random, settings }) => {
        const game = new Game(players, { seed: Math.floor(random() * 2 ** 32), count: normalizeCount(settings?.count), triple: settings?.triple === true, quad: settings?.triple === 'quad', swap: Boolean(settings?.swap) });
        game.level = normalizeLevel(settings?.level);
        return game;
    },

    // 保存するのは記録だけ。読み込むたびに記録から再現する
    persist: (game) => ({ ...game.persist(), level: game.level }),
    restore: (saved) => Object.assign(Game.replay(saved.players, saved.options, saved.commands), { level: normalizeLevel(saved.level) }),

    view: (game, seat) => createGameView(game, seat),
    spectatorView: (game) => createGameView(game, null),
    mark: (game) => game.commands.length,
    joinMark: (game) => game.commands.length,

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

    // 手番が CPU なら1枚めくる
    cpu: {
        needsStep: (game) => cpuActors(game).length > 0,
        step: (game) => runCpuStep(game, cpuActors(game)[0], PROFILES[normalizeLevel(game.level)]),
        progress: (game) => game.commands.length
    },

    // 対戦中に部屋を出た人の席は、CPU が代わりに続ける（ルールは CPU かどうかに関係しないので、記録の再現はずれない）
    // 切断は戻ってくるかもしれないので待つ
    onPlayerGone: cpuTakesOver()
};
