/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * server/src/handler.js（AWS）と、web-games の npm run dev:online（手元のテスト用サーバー）が、この定義を使う
 *
 * 部屋には参加者・シード・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * 各プレイヤーには、そのプレイヤーから見える状態（ビュー）だけを送る。ほかの人の手札は送らない
 * 席は向かい合う2人が組（席0と2、席1と3）。足りない席は CPU が入り、CPU の強さと回数は部屋の設定で決める。
 * 観戦者には、公開されている情報（点・ダミー・場の札）だけを送る
 */

import Game, { PLAYERS, COMMAND_FIELDS, DEALS, DEFAULT_DEALS, normalizeDeals } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, cpuActors, normalizeLevel, PROFILES } from '../../public/js/cpu-player.js';
import { cpuTakesOver } from 'netplay-kit/server/cpu-takes-over.js';

export default {
    minPlayers: PLAYERS,
    maxPlayers: PLAYERS,
    allowCpu: true,
    rematch: 'host',
    maxSpectators: 8,

    // 部屋の設定：CPU の強さ（やさしい・ふつう・つよい）と、回数（4回・8回）
    settings: {
        defaults: () => ({ level: 'normal', deals: DEFAULT_DEALS }),
        validate: (patch, current) => {
            const next = { ...current, ...patch };
            if (typeof next.level !== 'string') throw new Error('CPU の強さが正しくありません');
            if (!DEALS.includes(Number(next.deals))) throw new Error('回数が正しくありません');
            return { level: normalizeLevel(next.level), deals: normalizeDeals(next.deals) };
        }
    },

    // シードは共通部品の乱数から作る（テストでは乱数を固定できる）
    create: ({ players, settings, random }) => new Game(
        players.map(p => ({ name: p.name, isCPU: !!p.isCPU })),
        { seed: Math.floor(random() * 2 ** 32), deals: settings?.deals, cpuLevel: normalizeLevel(settings?.level) }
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

    // 勝ち負けの記録：点の多い組の2人が勝ち。同点は引き分け
    result: (game) => (game.winners.length === 0 ? null : game.winners.length === PLAYERS ? { draw: true } : { winners: [...game.winners] }),

    // 出す番の人が CPU なら進める
    cpu: {
        needsStep: (game) => cpuActors(game).length > 0,
        step: (game) => runCpuStep(game, cpuActors(game)[0], PROFILES[normalizeLevel(game.options.cpuLevel)]),
        progress: (game) => game.commands.length
    },

    // 対戦中に部屋を出た人の席は、CPU が代わりに続ける（ルールは CPU かどうかに関係しないので、記録の再現はずれない）
    // 切断は戻ってくるかもしれないので待つ
    onPlayerGone: cpuTakesOver()
};
