/**
 * オンライン（同じ盤で上がりの早さを競う）のための、麻雀ソリティアのつなぎ（solo-race-kit の adapter。DOM に触れない）
 * サーバーのゲームの定義（server/src/game-definition.js）と、画面（online.js）の両方が使う
 *
 * 全員が同じシードの盤（盤の形・並べ替えの回数もロビーで決めた同じもの）を、制限時間のあいだ遊ぶ。全部消して上がった人を早い順に、上がれなかった人は消した牌の枚数の多い順に並ぶ
 * 記録は操作の列を短い文字にした配列：牌を2枚消す 'r<牌の番号>.<牌の番号>'、並べ替える 's'（例 'r12.40'・'r143.7'・'s'）。並べ替えの置き方はシードと回数から決まる
 * 盤の絵柄の並びは、シードから端末で分かる（不正は防がない。docs/online-solo-race.md）
 * ヒント・元に戻す・やり直し・今日の問題は、オンラインでは使わない（全員に同じ条件で配るため）
 * CPU は、取れるペアのうち、消したあとに取れる牌が多く残る組を選ぶ（やさしいは 45%、ふつうは 15% の確率でできる組からでたらめに選ぶ）。取れるペアがなければ並べ替え、回数がなければ止まる
 */

import { createGame, applyCommand, legalPairs, freeTiles, geometry, shufflesLeft, LAYOUTS, LAYOUT_IDS, SHUFFLE_CHOICES, DEFAULT_LAYOUT, DEFAULT_SHUFFLES } from './game.js';

export const RACE_MINUTES = [5, 10, 15];

export const raceSettingsOptions = [
    { key: 'layout', label: '盤の形', options: LAYOUT_IDS.map(id => ({ value: id, label: LAYOUTS[id].label })) },
    { key: 'shuffles', label: '並べ替え', options: SHUFFLE_CHOICES.map(n => ({ value: n, label: `${n}回` })) },
    { key: 'minutes', label: '時間', options: RACE_MINUTES.map(n => ({ value: n, label: `${n}分` })) }
];

// 結果の短い文（帯と結果の窓）。total は盤の牌の数
export const formatMeasure = (measure) => (measure.cleared ? `上がり（${measure.moves}手）` : `${measure.score}/${measure.total}枚`);

// ---- 記録の文字 ----

const INDEX = '(0|[1-9]\\d{0,2})';
const REMOVE_TOKEN = new RegExp(`^r${INDEX}\\.${INDEX}$`);

export function encodeCommand(command) {
    return command.type === 'shuffle' ? 's' : `r${command.a}.${command.b}`;
}

// 牌の番号の範囲は、盤の形で決まるので、ここでは形だけ見る（範囲は applyCommand が断る）
export function decodeCommand(token) {
    if (token === 's') return { type: 'shuffle' };
    const match = typeof token === 'string' ? REMOVE_TOKEN.exec(token) : null;
    if (!match) throw new Error('記録の形が違います');
    return { type: 'remove', a: Number(match[1]), b: Number(match[2]) };
}

const setupOf = (seed, settings) => ({ seed, layout: settings.layout, maxShuffles: settings.shuffles });

// 取れるペアも、並べ替えの回数もなく、もう進められない
const isDead = (game) => !game.won && shufflesLeft(game) <= 0 && legalPairs(game).length === 0;

// 消したあとに取れる牌が多く残る組ほど、上に置く目安
function openAfter(game, geom, pair) {
    const { a, b } = pair;
    const kind = game.tiles[a];
    game.tiles[a] = -1;
    game.tiles[b] = -1;
    const open = freeTiles(geom, game.tiles).length;
    game.tiles[a] = kind;
    game.tiles[b] = kind;
    return open;
}

const adapter = {
    order: 'clear',
    maxLogChars: 16000,

    settings: {
        defaults: () => ({ layout: DEFAULT_LAYOUT, shuffles: DEFAULT_SHUFFLES, minutes: 10 }),
        validate(next) {
            if (!LAYOUTS[next.layout]) throw new Error('盤の形が正しくありません');
            const shuffles = Number(next.shuffles);
            if (!SHUFFLE_CHOICES.includes(shuffles)) throw new Error(`並べ替えは ${SHUFFLE_CHOICES.join('・')} 回から選んでください`);
            const minutes = Number(next.minutes);
            if (!RACE_MINUTES.includes(minutes)) throw new Error(`時間は ${RACE_MINUTES.join('・')} 分から選んでください`);
            return { layout: next.layout, shuffles, minutes };
        }
    },

    timeLimitMs: (settings) => settings.minutes * 60000,

    create: ({ seed, settings }) => createGame(setupOf(seed, settings)),

    // 正しくない手（取れない牌・絵柄の違う組・回数のない並べ替え・上がったあとの手・知らない文字）が混じった記録は、投げる
    replay({ seed, settings, log }) {
        if (!Array.isArray(log)) throw new Error('記録の形が違います');
        const game = createGame(setupOf(seed, settings));
        for (const token of log) {
            const result = applyCommand(game, decodeCommand(token));
            if (!result.ok) throw new Error(`再現できない操作: ${token}（${result.error}）`);
        }
        return game;
    },

    logOf: (game) => game.commands.map(encodeCommand),

    // 進み：消した牌の枚数（上がりは全部）。上がるか、進められなくなったら、そこで終わり。moves は上がったときの手数の表示用、total は盤の牌の数
    measure: (game) => ({ score: game.tiles.length - game.remaining, done: game.won || isDead(game), cleared: game.won, moves: game.commands.length, total: game.tiles.length }),

    cpu: {
        step(game, { level, random }) {
            if (game.won) return false;
            const pairs = legalPairs(game);
            if (!pairs.length) {
                // 取れるペアがない：並べ替え（回数がなければ止まる）
                return shufflesLeft(game) > 0 && applyCommand(game, { type: 'shuffle' }).ok;
            }
            let pair;
            if (random() < (({ easy: 0.45, normal: 0.15 })[level] ?? 0)) {
                pair = pairs[Math.floor(random() * pairs.length)];
            } else {
                const geom = geometry(game.layout);
                let best = -1;
                for (const candidate of pairs) {
                    const open = openAfter(game, geom, candidate);
                    if (open > best) {
                        best = open;
                        pair = candidate;
                    }
                }
            }
            return applyCommand(game, { type: 'remove', a: pair.a, b: pair.b }).ok;
        },
        // 1手にかかる時間（ミリ秒）。盤が大きいほど、探す手間が増える
        msPerStep: (level, settings) => (({ easy: 2.4, normal: 1.6, strong: 1.0 })[level] ?? 1.6) * 1000 * (settings?.layout === 'small' ? 0.6 : 1)
    }
};

export default adapter;
