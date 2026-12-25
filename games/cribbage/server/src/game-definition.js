/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * server/src/handler.js（AWS）と、web-games の npm run dev:online（手元のテスト用サーバー）が、この定義を使う
 *
 * 部屋には参加者・シード・設定・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * 各プレイヤーには、そのプレイヤーから見える状態（ビュー）だけを送る。相手の手札・クリブの札・山札の中身は送らない
 * 部屋の設定で、目標の点（61・121）・CPU の強さ・数え方（muggins：自分で申告する）を選ぶ
 */

import Game, { MIN_PLAYERS, MAX_PLAYERS, COMMAND_FIELDS, TARGET_CHOICES, DEFAULT_TARGET } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, cpuActors, normalizeLevel, PROFILES } from '../../public/js/cpu-player.js';
import { cpuTakesOver } from 'netplay-kit/server/cpu-takes-over.js';

// leave：対戦中に自分で部屋を出た人の扱い（'lose'：出た人の負け / 'cpu'：CPU が引き継ぐ）。人数は、部屋に集まった2〜4人（4人は向かい合う2人が組）
const defaults = () => ({ leave: 'lose', target: String(DEFAULT_TARGET), level: 'normal', muggins: 'off' });

// 設定を確かめて、決まった形に直す（知らない項目は捨てる）
function validate(patch, current) {
    const next = { ...defaults(), ...current, ...patch };
    if (!TARGET_CHOICES.map(String).includes(String(next.target))) throw new Error('目標の点が正しくありません');
    if (typeof next.level !== 'string') throw new Error('CPU の強さが正しくありません');
    // 古い名前（hard など）は読み替える
    return { leave: next.leave === 'cpu' ? 'cpu' : 'lose', target: String(next.target), level: normalizeLevel(next.level), muggins: next.muggins === 'on' ? 'on' : 'off' };
}

const profileOf = (game) => PROFILES[normalizeLevel(game.options.cpuLevel)];

export default {
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    allowCpu: true,

    settings: { defaults, validate },

    // シードは共通部品の乱数から作る（テストでは乱数を固定できる）
    create: ({ players, settings, random }) => {
        const s = validate({}, settings);
        return new Game(players, { seed: Math.floor(random() * 2 ** 32), target: Number(s.target), cpuLevel: s.level, muggins: s.muggins === 'on' });
    },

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
            // ルールでは「次へ」はどちらの席でも押せるが、対戦中は読む番の人だけにする（連打で相手の数え合わせを飛ばさない）
            if (game.phase === 'show' && !game.waiting().includes(seat)) return reject('あなたの番ではありません');
            if (!game.applyCommand(seat, command)) return reject(game.lastError ?? '今はその操作はできません');
        }
    },

    isOver: (game) => game.isOver(),
    result: (game) => ({ winners: [...game.winners] }),

    // 手番の人が CPU なら、1つずつ操作を進める
    cpu: {
        needsStep: (game) => cpuActors(game).length > 0,
        step: (game) => runCpuStep(game, cpuActors(game)[0], profileOf(game)),
        progress: (game) => game.commands.length
    },

    // 対戦中に自分で部屋を出たら負け（部屋の側で終える）。部屋の設定で、CPU の引き継ぎも選べる（3〜4人向け）
    leaveEffect: (settings) => (settings?.leave === 'cpu' ? 'cpu' : 'lose'),

    // 切断したまま替えられた席は、CPU が代わりに続ける（ルールは CPU かどうかに関係しないので、記録の再現はずれない）
    // 切断は戻ってくるかもしれないので待つ
    onPlayerGone: cpuTakesOver()
};
