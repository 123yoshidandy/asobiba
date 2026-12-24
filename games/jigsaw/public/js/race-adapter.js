/**
 * オンライン（同じ絵・同じ切り口で競う）のための、ジグソーパズルのつなぎ（solo-race-kit の adapter。DOM に触れない）
 * サーバーのゲームの定義（server/src/game-definition.js）と、画面（online.js）の両方が使う
 *
 * 全員が同じシードの絵（シードから決まる）・同じ切り口・同じトレイの並びで、早く完成させる
 * 型 A：完成した人を早い順に、完成しなかった人は、はまったピースの数の多い順に並ぶ
 * 記録は、はめたピースの番号の列（整数の配列）。「正しい場所の近くに置いたか」は画面が確かめる（nearSlot）ので、
 * サーバーが確かめるのは、番号が正しいこと・すでにはまったピースでないこと・完成したあとの手でないこと
 * 向き（rotate：'off'・'on'）は、置く場所と同じく画面が確かめる。記録から作り直すときは、はめたピースを正しい向きにして置く
 * 絵は選べない（シード任せ）。ヒント・元に戻す・今日の問題は使わない
 * CPU は、はまったピースの隣のピース（つなげやすいもの）から、ふつうの人の速さではめていく
 */

import { createGame, applyCommand, trayPieces, neighborsOf, isEdgePiece } from './game.js';

export const RACE_COUNTS = [12, 24, 48];
export const RACE_MINUTES = [3, 5, 10];

export const raceSettingsOptions = [
    { key: 'count', label: 'ピース数', options: RACE_COUNTS.map(n => ({ value: n, label: `${n}` })) },
    { key: 'minutes', label: '時間', options: RACE_MINUTES.map(n => ({ value: n, label: `${n}分` })) },
    { key: 'rotate', label: '向き', options: [{ value: 'off', label: 'そのまま' }, { value: 'on', label: '回転' }] }
];

const createRace = (seed, settings) => createGame({ seed, count: settings.count, rotate: settings.rotate === 'on' });

// はめる（向きは画面が確かめているので、正しい向きにしてから置く）
function place(game, piece) {
    if (game.placed[piece] === false) game.rot[piece] = 0;
    return applyCommand(game, { type: 'place', piece }).ok;
}

// 結果の短い文（帯と結果の窓）。完成なら「完成」、途中ならはまった数
export const formatMeasure = (measure) => (measure.cleared ? `完成（${measure.total}ピース）` : `${measure.placed}/${measure.total}ピース`);

const adapter = {
    order: 'clear',

    settings: {
        defaults: () => ({ count: 24, minutes: 5, rotate: 'off' }),
        validate(next) {
            const count = Number(next.count);
            const minutes = Number(next.minutes);
            const rotate = next.rotate ?? 'off';
            if (!['off', 'on'].includes(rotate)) throw new Error('向きの指定が正しくありません');
            if (!RACE_COUNTS.includes(count)) throw new Error(`ピース数は ${RACE_COUNTS.join('・')} から選んでください`);
            if (!RACE_MINUTES.includes(minutes)) throw new Error(`時間は ${RACE_MINUTES.join('・')} 分から選んでください`);
            return { count, minutes, rotate };
        }
    },

    timeLimitMs: (settings) => settings.minutes * 60000,

    create: ({ seed, settings }) => createRace(seed, settings),

    // ピース番号の列だけを受ける。整数でない・盤にない・すでにはまった・完成したあとの手は断る
    replay({ seed, settings, log }) {
        if (!Array.isArray(log)) throw new Error('記録の形が違います');
        const game = createRace(seed, settings);
        for (const piece of log) {
            if (!Number.isInteger(piece)) throw new Error('知らない操作が含まれています');
            if (!place(game, piece)) throw new Error('記録に正しくない操作があります');
        }
        return game;
    },

    logOf: (game) => game.commands.map(command => command.piece),

    // score は、はまったピースの数。完成が終わり
    measure: (game) => ({ score: game.count - game.remaining, done: game.won, cleared: game.won, placed: game.count - game.remaining, total: game.count }),

    cpu: {
        step(game, { level, random }) {
            const open = trayPieces(game);
            if (!open.length) return false;
            const joined = open.filter(piece => neighborsOf(game, piece).some(n => game.placed[n]));
            const edges = open.filter(piece => isEdgePiece(game, piece));
            let pool = open;
            if (level === 'strong') pool = joined.length ? joined : edges.length ? edges : open;
            else if (level === 'normal' && joined.length && random() < 0.6) pool = joined;
            return place(game, pool[Math.floor(random() * pool.length)]);
        },
        // 1ピースをはめる時間（ミリ秒）。ピース数が多いほど、探す・動かす手間が増える
        msPerStep: (level, settings) => (3000 + 80 * (settings?.count ?? 24)) * (settings?.rotate === 'on' ? 1.3 : 1) * ({ easy: 1.4, normal: 1, strong: 0.7 }[level] ?? 1)
    }
};

export default adapter;
