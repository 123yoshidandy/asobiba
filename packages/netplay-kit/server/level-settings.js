/**
 * 部屋の設定に「CPU の強さ」を足す（ロビーの選択肢は、packages/cpu-level の cpuLevelSetting()）
 *
 *   const level = levelSettings(normalizeLevel);                 // 強さだけ
 *   const level = levelSettings(normalizeLevel, { base });       // ほかの設定（base = { defaults, validate, … }）に足す
 *
 *   settings: level,
 *   create: ({ players, settings }) => new Game(level.players(players, settings), …),
 *   onPlayerGone: level.takeover(),                              // 抜けた席を引き継ぐ CPU にも、選んだ強さを使う（cpuTakesOver の isOver・onLeave も渡せる）
 *
 *   export default level.remember({ … });                        // Game が players の cpuLevel を覚えないゲーム（下の remember）
 *
 * 強さがない部屋（この設定ができる前の部屋）や、知らない値・別の型の値は「ふつう」（normalizeLevel の既定）になる
 *
 * オプション（すべて省略可）:
 *   key    設定の名前（既定は 'level'）
 *   base   強さ以外の設定。validate には、強さを除いた patch と current を渡す
 */

import { cpuTakesOver } from './cpu-takes-over.js';

export function levelSettings(normalizeLevel, { key = 'level', base } = {}) {
    const of = (settings) => normalizeLevel(settings?.[key]);
    const without = (object) => {
        const { [key]: _, ...rest } = object ?? {};
        return rest;
    };
    return {
        ...base,
        defaults: () => ({ ...base?.defaults?.(), [key]: 'normal' }),
        validate: (patch, current) => ({
            ...(base?.validate ? base.validate(without(patch), without(current)) : without(current)),
            [key]: of(patch && Object.hasOwn(patch, key) ? patch : current)
        }),
        forLobby: (settings) => ({ ...(base?.forLobby ? base.forLobby(settings) : settings), [key]: of(settings) }),

        // 部屋の設定の強さ
        of,
        // create に渡す players の、CPU の席に強さ（cpuLevel）を付ける
        players: (players, settings) => players.map((player) => ({ ...player, cpuLevel: player.isCPU ? of(settings) : null })),
        // cpuTakesOver に、部屋の強さを付けたもの
        takeover: (options) => cpuTakesOver({ ...options, cpuLevel: (game, seat, settings) => of(settings) }),
        // Game が players の cpuLevel を覚えないゲーム用：定義の create・persist・restore を包み、強さを game.cpuLevel に持つ。
        // 強さのない記録（前からある部屋）は game.cpuLevel が undefined のままなので、step の PROFILES[game.cpuLevel] は今までどおりの既定になる
        remember: (definition) => ({
            ...definition,
            create: (args) => Object.assign(definition.create(args), { cpuLevel: of(args.settings) }),
            persist: (game) => ({ ...definition.persist(game), cpuLevel: game.cpuLevel }),
            restore: (saved) => {
                const game = definition.restore(saved);
                if (saved.cpuLevel !== undefined) game.cpuLevel = normalizeLevel(saved.cpuLevel);
                return game;
            }
        })
    };
}
