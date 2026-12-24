/**
 * 数独のオンライン対戦（早解きレース）の定義（netplay-kit）
 * 中身は puzzle-kit の共通の定義（public/js/race-definition.js）で、このゲームの種類（public/js/game.js）の問題を N 問、全員で解く
 * このゲームだけの追加：部屋の設定の盤 variant（'standard'・'diagonal'・'jigsaw'。設定のない部屋はふつう）
 */

import { GameError } from 'netplay-kit/server/room-service.js';
import { createRaceDefinition } from '../../public/js/race-definition.js';
import { scheduleCpu } from '../../public/js/race.js';
import { VARIANTS, generate, variantSeed } from '../../public/js/puzzles/sudoku/logic.js';

const race = createRaceDefinition({ GameError });

export default {
    ...race,

    settings: {
        defaults: () => ({ ...race.settings.defaults(), variant: 'standard' }),
        validate(patch, current) {
            const { variant, ...rest } = patch ?? {};
            if (variant !== undefined && !VARIANTS.includes(variant)) throw new GameError('盤の種類を選んでください');
            return { ...race.settings.validate(rest, current), variant: variant ?? current?.variant ?? 'standard' };
        }
    },

    // 対角線・ジグソーは、できた組の問題を作り直し、CPU の解き終わる時刻も決め直す
    create(args) {
        const game = race.create(args);
        const { variant } = args.settings;
        if (!variant || variant === 'standard') return game;
        game.puzzles = game.puzzles.map(entry => ({ ...entry, puzzle: generate(variantSeed(variant, Math.floor(args.random() * 2 ** 31)), entry.difficulty) }));
        game.players.forEach((player, seat) => {
            if (!player.isCPU) return;
            player.solvedAt = player.solvedAt.map(() => null);
            scheduleCpu(game, seat, args.random, 0);
        });
        return game;
    }
};
