/**
 * オンライン（同じ配牌で上がりの早さを競う）のための、ピラミッドのつなぎ（solo-race-kit の adapter。DOM に触れない）
 * サーバーのゲームの定義（server/src/game-definition.js）と、画面（online.js）の両方が使う
 *
 * 全員が同じシード・同じめくり直しの回数の配牌を、制限時間のあいだ遊ぶ。上がった人を早い順に、上がれなかった人は取った札の枚数の多い順に並ぶ
 * 記録は操作の列を短い文字にした配列：山札をめくる 'd'、札を取る '<場所>[<場所>]'（'p27'・'wp5'・'p3p10'。場所はピラミッドの番号 p0〜p27 とめくった札 w。K の1枚取りは場所1つ）
 * 山札の並びは、シードから端末で分かる（不正は防がない。docs/online-solo-race.md）
 * 解ける配置だけ・ヒント・元に戻す・今日の問題は、オンラインでは使わない（全員に同じ条件で配るため）
 * CPU は、ソルバーが最初に調べる手（firstChoice）を打つ（やさしいは 35%、ふつうは 8% の確率でできる手からでたらめに選ぶ）。取った札が増えないまま続いたら、そこで止まる
 */

import { createGame, applyCommand, legalCommands, isStuck, removedCount, normalizeRedeals, REDEAL_CHOICES, DEFAULT_REDEALS, SLOTS } from './game.js';
import { firstChoice } from './solver.js';

export const RACE_MINUTES = [5, 10, 15];

export const raceSettingsOptions = [
    {
        key: 'redeals',
        label: 'めくり直し',
        options: REDEAL_CHOICES.map(n => ({ value: n, label: n === 0 ? '無制限' : `${n}回` }))
    },
    { key: 'minutes', label: '時間', options: RACE_MINUTES.map(n => ({ value: n, label: `${n}分` })) }
];

// 結果の短い文（帯と結果の窓）
export const formatMeasure = (measure) => (measure.cleared ? `上がり（${measure.moves}手）` : `${measure.score}/${SLOTS}枚`);

// ---- 記録の文字 ----

const PLACE = '(w|p(?:0|[1-9]\\d?))';
const REMOVE_TOKEN = new RegExp(`^${PLACE}${PLACE}?$`);

export function encodeCommand(command) {
    if (command.type === 'draw') return 'd';
    return `${command.a}${command.b ?? ''}`;
}

export function decodeCommand(token) {
    if (token === 'd') return { type: 'draw' };
    const match = typeof token === 'string' ? REMOVE_TOKEN.exec(token) : null;
    const places = match ? [match[1], match[2]].filter(Boolean) : [];
    if (!match || places.some(place => place !== 'w' && Number(place.slice(1)) >= SLOTS)) throw new Error('記録の形が違います');
    return places.length === 2 ? { type: 'remove', a: places[0], b: places[1] } : { type: 'remove', a: places[0] };
}

const adapter = {
    order: 'clear',
    maxLogChars: 16000,

    settings: {
        defaults: () => ({ redeals: DEFAULT_REDEALS, minutes: 10 }),
        validate(next) {
            const redeals = Number(next.redeals);
            if (!REDEAL_CHOICES.includes(redeals)) throw new Error('めくり直しは 1・2・3 回か無制限から選んでください');
            const minutes = Number(next.minutes);
            if (!RACE_MINUTES.includes(minutes)) throw new Error(`時間は ${RACE_MINUTES.join('・')} 分から選んでください`);
            return { redeals: normalizeRedeals(redeals), minutes };
        }
    },

    timeLimitMs: (settings) => settings.minutes * 60000,

    create: ({ seed, settings }) => createGame({ seed, redeals: settings.redeals }),

    // 正しくない手（取れない組・上がったあとの手・知らない文字）が混じった記録は、投げる
    replay({ seed, settings, log }) {
        if (!Array.isArray(log)) throw new Error('記録の形が違います');
        const game = createGame({ seed, redeals: settings.redeals });
        for (const token of log) {
            const result = applyCommand(game, decodeCommand(token));
            if (!result.ok) throw new Error(`再現できない操作: ${token}（${result.error}）`);
        }
        return game;
    },

    logOf: (game) => game.commands.map(encodeCommand),

    // 進み：取った札の枚数（上がりは 28）。動かせる手がなくなったら、そこで終わり。moves は上がったときの手数の表示用
    measure: (game) => ({ score: removedCount(game), done: game.won || isStuck(game), cleared: game.won, moves: game.commands.length }),

    cpu: {
        step(game, { level, random }) {
            if (game.won) return false;
            // 取った札が増えるのを進みとみなす。進みがないまま続けたら止める（山札を何周もする）
            const progress = removedCount(game);
            if (!(progress <= (game.cpuBest ?? -1))) {
                game.cpuBest = progress;
                game.cpuIdle = 0;
            }
            if (++game.cpuIdle > (game.stock.length + game.waste.length) * 2 + 30) return false;
            let command = null;
            if (random() < (({ easy: 0.35, normal: 0.08 })[level] ?? 0)) {
                const moves = legalCommands(game);
                command = moves[Math.floor(random() * moves.length)] ?? null;
            }
            command ??= firstChoice(game);
            if (!command) return false;
            return applyCommand(game, command).ok;
        },
        // 1手にかかる時間（ミリ秒）
        msPerStep: (level) => ({ easy: 2000, normal: 1300, strong: 800 })[level] ?? 1300
    }
};

export default adapter;
