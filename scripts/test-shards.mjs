// テストを流すゲームと部品の一覧（1行ずつ）を、並列に流す仕事（shard）に分ける（.github/workflows/test.yml の plan が使う）
// - 仕事の数：重さの合計を SHARD_SECONDS 秒ごとに1つ、最大 MAX_SHARDS（1仕事ごとに npm ci などの準備に40秒ほどかかるので、軽いときは増やさない）。0個なら何も流さない
// - 割り振り：重いものから順に、いま一番軽い仕事に入れる（scripts/test-weights.json の秒数。ないものは DEFAULT_WEIGHT）
//   （名前の順に配ると、重いゲームが偏って、一番長い仕事が全体の時間を決めてしまう）
// 使い方: node scripts/test-shards.mjs "<改行区切りの一覧>"
//   出力（GITHUB_OUTPUT に追記できる形）: has_targets=true|false と、matrix=<JSON>（{"include":[{"shard":"1/3","targets":"a b c"},…]}）
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// 1つの仕事の目安の秒数。全ゲーム（合計 3400 秒ほど）なら 12 に頭打ちになる
export const SHARD_SECONDS = 200;
// GitHub のホストランナーの同時実行は 20（公開リポジトリ）。同じ push で Test の checks・plan と、Layout Check（4 分割・report）、Pages、Deploy Server も動くので、12 に抑える
export const MAX_SHARDS = 12;
// 重さを書いていないものの秒数（実測の中央値。scripts/make-test-weights.mjs が出す）
export const DEFAULT_WEIGHT = 5;

// 実測の秒数（Test の実行ログの、ゲームごとの時間。3秒以上のものだけ。取り直しは scripts/make-test-weights.mjs。古くなっても、割り振りが少し偏るだけで、結果は変わらない）
const WEIGHTS = JSON.parse(readFileSync(fileURLToPath(new URL('./test-weights.json', import.meta.url)), 'utf8'));

export function planShards(list, weights = WEIGHTS) {
    const targets = [...new Set(String(list).split(/\s+/).filter(Boolean))].sort();
    if (targets.length === 0) return { has_targets: false, matrix: { include: [] } };
    const weightOf = (target) => weights[target] ?? DEFAULT_WEIGHT;
    const total = targets.reduce((sum, target) => sum + weightOf(target), 0);
    const count = Math.min(MAX_SHARDS, targets.length, Math.max(1, Math.ceil(total / SHARD_SECONDS)));
    const groups = Array.from({ length: count }, () => []);
    const loads = Array(count).fill(0);
    // 重い順（同じ重さなら名前の順）に、合計が一番小さい仕事へ入れる
    [...targets].sort((a, b) => weightOf(b) - weightOf(a) || (a < b ? -1 : 1)).forEach((target) => {
        const i = loads.indexOf(Math.min(...loads));
        groups[i].push(target);
        loads[i] += weightOf(target);
    });
    groups.forEach((group) => group.sort());
    return {
        has_targets: true,
        matrix: { include: groups.map((group, i) => ({ shard: `${i + 1}/${count}`, targets: group.join(' ') })) }
    };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const { has_targets: hasTargets, matrix } = planShards(process.argv[2] ?? '');
    console.log(`has_targets=${hasTargets}`);
    console.log(`matrix=${JSON.stringify(matrix)}`);
}
