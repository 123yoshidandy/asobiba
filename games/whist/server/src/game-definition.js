/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * server/src/handler.js（AWS）と、web-games の npm run dev:online（手元のテスト用サーバー）が、この定義を使う
 *
 * 部屋には参加者・シード・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * 各プレイヤーには、そのプレイヤーから見える状態（ビュー）だけを送る。ほかの人の手札は送らない
 * 席は向かい合う2人が組（席0と2、席1と3）。足りない席は CPU が入り、CPU の強さと目標の点は部屋の設定で決める
 */

import Game, {
    PLAYERS, DUEL_PLAYERS, COMMAND_FIELDS, TARGETS, DEFAULT_TARGET, VARIANTS, normalizeTarget, normalizeVariant, playersFor
} from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, cpuActors, normalizeLevel, PROFILES } from '../../public/js/cpu-player.js';
import { cpuTakesOver } from 'netplay-kit/server/cpu-takes-over.js';

export default {
    minPlayers: DUEL_PLAYERS,
    maxPlayers: PLAYERS,
    maxPlayersFor: (settings) => (playersFor(normalizeVariant(settings.variant))),   // 部屋に入れる人数は、遊び方に合わせる
    allowCpu: true,
    rematch: 'host',

    // 遊び方に合う人数のときだけ始める
    canStart: (lobby) => {
        const variant = normalizeVariant(lobby.settings?.variant);
        const count = lobby.players.filter(p => !p.left).length;
        if (count === playersFor(variant)) return null;
        return variant === 'german' ? 'ジャーマンホイストは2人です（席を2つにしてください）' : '4人で遊びます（CPU を足してください）';
    },

    // 部屋の設定：遊び方（4人の組戦・ジャーマンホイスト）、CPU の強さ、目標の点（5点・7点・10点）
    settings: {
        defaults: () => ({ level: 'normal', target: DEFAULT_TARGET, variant: 'standard' }),
        validate: (patch, current) => {
            const next = { ...current, ...patch };
            if (typeof next.level !== 'string') throw new Error('CPU の強さが正しくありません');
            if (!TARGETS.includes(Number(next.target))) throw new Error('目標の点が正しくありません');
            // 知らない値や旧い id（hard など）は読み替える
            const variant = next.variant ?? 'standard';
            if (!VARIANTS.includes(variant)) throw new Error('遊び方が正しくありません');
            return { level: normalizeLevel(next.level), target: normalizeTarget(next.target), variant };
        }
    },

    // シードは共通部品の乱数から作る（テストでは乱数を固定できる）
    create: ({ players, settings, random }) => new Game(
        players.map(p => ({ name: p.name, isCPU: !!p.isCPU })),
        { seed: Math.floor(random() * 2 ** 32), target: settings?.target, variant: settings?.variant, cpuLevel: normalizeLevel(settings?.level) }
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

    // 勝ち負けの記録：目標の点に着いた組の2人が勝ち
    result: (game) => (game.winners.length === 0 ? null : { winners: [...game.winners] }),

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
