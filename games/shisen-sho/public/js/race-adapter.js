/**
 * オンライン（同じ盤で上がりの早さを競う）のための、四川省のつなぎ（solo-race-kit の adapter。DOM に触れない）
 * サーバーのゲームの定義（server/src/game-definition.js）と、画面（online.js）の両方が使う
 *
 * 全員が同じシードの盤（盤の大きさ・並べ替えの回数もロビーで決めた同じもの）を、制限時間のあいだ遊ぶ。全部消して上がった人を早い順に、上がれなかった人は消した牌の枚数の多い順に並ぶ
 * 記録は操作の列を短い文字にした配列：牌を2枚消す 'r<マスの番号>.<マスの番号>'、並べ替える 's'（例 'r12.40'・'r3.7'・'s'）。並べ替えの置き方はシードと回数から決まる
 * 盤の絵柄の並びは、シードから端末で分かる（不正は防がない。docs/online-solo-race.md）
 * ヒント・元に戻す・やり直し・今日の問題は、オンラインでは使わない（全員に同じ条件で配るため）
 * CPU は、つなげるペアのうち、同じ絵柄の残りが2枚のものを先に消す（強さごとに、その選び方を使う割合が違い、使わないときはできる組からでたらめに選ぶ）。つなげるペアがなければ並べ替え、回数がなければ止まる
 */

import { createGame, applyCommand, legalPairs, shufflesLeft, SIZES, SIZE_IDS, SHUFFLE_CHOICES, DEFAULT_SIZE, DEFAULT_SHUFFLES } from './game.js';

export const RACE_MINUTES = [3, 5, 10];

export const raceSettingsOptions = [
    { key: 'size', label: '盤の大きさ', options: SIZE_IDS.map(id => ({ value: id, label: SIZES[id].label })) },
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

// マスの番号の範囲は、盤の大きさで決まるので、ここでは形だけ見る（範囲は applyCommand が断る）
export function decodeCommand(token) {
    if (token === 's') return { type: 'shuffle' };
    const match = typeof token === 'string' ? REMOVE_TOKEN.exec(token) : null;
    if (!match) throw new Error('記録の形が違います');
    return { type: 'remove', a: Number(match[1]), b: Number(match[2]) };
}

const setupOf = (seed, settings) => ({ seed, size: settings.size, maxShuffles: settings.shuffles });

// つなげるペアも、並べ替えの回数もなく、もう進められない
const isDead = (game) => !game.won && shufflesLeft(game) <= 0 && legalPairs(game).length === 0;

const adapter = {
    order: 'clear',
    maxLogChars: 16000,

    settings: {
        defaults: () => ({ size: DEFAULT_SIZE, shuffles: DEFAULT_SHUFFLES, minutes: 5 }),
        validate(next) {
            if (!SIZES[next.size]) throw new Error('盤の大きさが正しくありません');
            const shuffles = Number(next.shuffles);
            if (!SHUFFLE_CHOICES.includes(shuffles)) throw new Error(`並べ替えは ${SHUFFLE_CHOICES.join('・')} 回から選んでください`);
            const minutes = Number(next.minutes);
            if (!RACE_MINUTES.includes(minutes)) throw new Error(`時間は ${RACE_MINUTES.join('・')} 分から選んでください`);
            return { size: next.size, shuffles, minutes };
        }
    },

    timeLimitMs: (settings) => settings.minutes * 60000,

    create: ({ seed, settings }) => createGame(setupOf(seed, settings)),

    // 正しくない手（つなげない組・絵柄の違う組・回数のない並べ替え・上がったあとの手・知らない文字）が混じった記録は、投げる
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
                // つなげるペアがない：並べ替え（回数がなければ止まる）
                return shufflesLeft(game) > 0 && applyCommand(game, { type: 'shuffle' }).ok;
            }
            let pool = pairs;
            if (random() < (({ easy: 0, normal: 0.6, strong: 1 })[level] ?? 0.6)) {
                // 残りが2枚の絵柄は、ほかの牌に響かないので先に消す
                const left = new Map();
                for (const kind of game.tiles) if (kind >= 0) left.set(kind, (left.get(kind) ?? 0) + 1);
                const last = pairs.filter(pair => left.get(game.tiles[pair.a]) === 2);
                if (last.length) pool = last;
            }
            const pair = pool[Math.floor(random() * pool.length)];
            return applyCommand(game, { type: 'remove', a: pair.a, b: pair.b }).ok;
        },
        // 1手にかかる時間（ミリ秒）
        msPerStep: (level) => ({ easy: 2200, normal: 1500, strong: 1000 })[level] ?? 1500
    }
};

export default adapter;
