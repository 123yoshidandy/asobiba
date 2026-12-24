/**
 * オンライン（同じ盤で得点を競う）のための、2048 のつなぎ（solo-race-kit の adapter。DOM に触れない）
 * サーバーのゲームの定義（server/src/game-definition.js）と、画面（online.js）の両方が使う
 *
 * 全員が同じシード・同じ難しさの盤を、制限時間のあいだ遊び、得点の高い順に並ぶ（動かせなくなったら、そこで確定）
 * 記録は操作の列の文字（'URDL…'）。オンラインでは1手戻すを使わないので、Z を含む記録は受けない
 * CPU は、ヒントと同じ評価で1手先を読む（やさしいは半分でたらめ）
 */

import { createGame, applyCommand, replay, LEVELS, LEVEL_IDS, legalDirs, maxTile, VARIANTS } from './game.js';
import { suggest } from './hint.js';

export const RACE_MINUTES = [3, 5, 10];
const RACE_LOG = /^[URDLQEAC]*$/;

export const raceSettingsOptions = [
    { key: 'variant', label: '遊び方', options: Object.values(VARIANTS).map(v => ({ value: v.id, label: v.label })) },
    { key: 'level', label: '難しさ', options: LEVEL_IDS.map(id => ({ value: id, label: LEVELS[id].label })) },
    { key: 'minutes', label: '時間', options: RACE_MINUTES.map(n => ({ value: n, label: `${n}分` })) }
];

// 結果の短い文（帯と結果の窓）
export const formatMeasure = (measure) => `${measure.score.toLocaleString('ja-JP')}点${measure.tile ? `・${measure.tile}` : ''}`;

const adapter = {
    order: 'score',
    maxLogChars: 12000,

    settings: {
        defaults: () => ({ level: 'normal', minutes: 3, variant: 'classic' }),
        validate(next) {
            if (!LEVEL_IDS.includes(next.level)) throw new Error('難しさを選んでください');
            const minutes = Number(next.minutes);
            if (!RACE_MINUTES.includes(minutes)) throw new Error(`時間は ${RACE_MINUTES.join('・')} 分から選んでください`);
            const variant = next.variant ?? 'classic'; // 設定がない部屋は、2048
            if (!Object.hasOwn(VARIANTS, variant)) throw new Error('遊び方を選んでください');
            return { level: next.level, minutes, variant };
        }
    },

    timeLimitMs: (settings) => settings.minutes * 60000,

    create: ({ seed, settings }) => createGame({ seed, level: settings.level, variant: settings.variant }),

    // 動かせない向きの手が混じった記録も、正しくない記録として断る（game.js の replay は黙って飛ばすため、列を比べる）
    replay({ seed, settings, log }) {
        if (typeof log !== 'string' || !RACE_LOG.test(log)) throw new Error('記録の形が違います');
        const game = replay({ seed, level: settings.level, variant: settings.variant, commands: log });
        if (game.commands !== log) throw new Error('動かせない手が含まれています');
        return game;
    },

    logOf: (game) => game.commands,

    measure: (game) => ({ score: game.score, done: game.over, cleared: game.won, tile: maxTile(game.board), moves: game.moves }),

    cpu: {
        step(game, { level, random }) {
            if (game.over) return false;
            const dirs = legalDirs(game.board, game.size, game.variant);
            if (!dirs.length) return false;
            const dir = level === 'easy' && random() < 0.5
                ? dirs[Math.floor(random() * dirs.length)]
                : suggest(game, { depth: 1 }).dir ?? dirs[0];
            return applyCommand(game, { type: 'move', dir }).ok;
        },
        // 1手にかかる時間（ミリ秒）。ふつうの人は 1秒に 1〜2手ほど
        msPerStep: (level) => ({ easy: 1000, normal: 650, strong: 420 })[level] ?? 650
    }
};

export default adapter;
