/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * server/src/handler.js（AWS）と、web-games の npm run dev:online（手元のテスト用サーバー）が、この定義を使う
 *
 * 部屋には参加者・シード・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * 各プレイヤーには、そのプレイヤーから見える状態（ビュー）だけを送る。ほかの人の手札と山札の中身、シードは送らない
 */

import Game, {
    MIN_PLAYERS, MAX_PLAYERS, COMMAND_FIELDS, normalizeRounds, normalizeDeckSize, normalizeHandSize, normalizeSkipRank
} from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, cpuActors, normalizeLevel, PROFILES } from '../../public/js/cpu-player.js';

export default {
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    allowCpu: true,
    rematch: 'host',

    settings: {
        defaults: () => ({ rounds: '3', deckSize: '32', handSize: '5', skipRank: '8', cpuLevel: 'normal' }),
        validate: (patch, current) => {
            const next = { ...current, ...patch };
            ['rounds', 'deckSize', 'handSize', 'skipRank'].forEach(key => {
                if (!['string', 'number'].includes(typeof next[key])) throw new Error('ルールの設定が正しくありません');
            });
            if (typeof next.cpuLevel !== 'string') throw new Error('CPU の強さが正しくありません');
            // 知らない値や旧い id（hard など）は読み替える
            return {
                rounds: String(normalizeRounds(next.rounds)),
                deckSize: String(normalizeDeckSize(next.deckSize)),
                handSize: String(normalizeHandSize(next.handSize)),
                skipRank: normalizeSkipRank(next.skipRank),
                cpuLevel: normalizeLevel(next.cpuLevel)
            };
        }
    },

    // シードは共通部品の乱数から作る（テストでは乱数を固定できる）
    create: ({ players, settings, random }) => new Game(
        players.map(p => ({ name: p.name, isCPU: !!p.isCPU })),
        {
            seed: Math.floor(random() * 2 ** 32),
            rounds: normalizeRounds(settings?.rounds),
            deckSize: normalizeDeckSize(settings?.deckSize),
            handSize: normalizeHandSize(settings?.handSize),
            skipRank: normalizeSkipRank(settings?.skipRank),
            cpuLevel: normalizeLevel(settings?.cpuLevel)
        }
    ),

    // 保存するのは記録だけ。読み込むたびに記録から再現する
    persist: (game) => game.persist(),
    restore: (saved) => Game.replay(saved.players, saved.options, saved.commands),

    view: (game, seat, { since } = {}) => createGameView(game, seat, { since: since ?? 0 }),
    spectatorView: (game, { since } = {}) => createGameView(game, null, { since: since ?? 0 }),
    mark: (game) => game.logs.length,
    joinMark: (game) => Math.max(0, game.logs.length - 50),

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

    // 手番の CPU が1手ずつ打つ
    cpu: {
        needsStep: (game) => cpuActors(game).length > 0,
        step: (game) => runCpuStep(game, cpuActors(game)[0], PROFILES[normalizeLevel(game.options.cpuLevel)]),
        progress: (game) => game.commands.length
    },

    // 対戦中に部屋を出た人の席は、CPU が代わりに続ける（ルールは CPU かどうかに関係しないので、記録の再現はずれない）
    // 切断は戻ってくるかもしれないので待つ
    onPlayerGone(ctx, { seat, reason }) {
        if (reason !== 'left' || ctx.game.isOver()) return ctx.ignore();
        ctx.game.players[seat].isCPU = true;
    }
};
