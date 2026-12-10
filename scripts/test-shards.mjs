// テストを流すゲームと部品の一覧（1行ずつ）を、並列に流す仕事（shard）に分ける（.github/workflows/test.yml の plan が使う）
// - 仕事の数：PER_SHARD 個ごとに1つ、最大 MAX_SHARDS。0個なら何も流さない
// - 割り振り：名前の順に1つずつ順に配る（重いゲームが同じ仕事に集まらないように）
// 使い方: node scripts/test-shards.mjs "<改行区切りの一覧>"
//   出力（GITHUB_OUTPUT に追記できる形）: has_targets=true|false と、matrix=<JSON>（{"include":[{"shard":"1/3","targets":"a b c"},…]}）
import { fileURLToPath } from 'node:url';

export const PER_SHARD = 8;
export const MAX_SHARDS = 8;

export function planShards(list) {
    const targets = [...new Set(String(list).split(/\s+/).filter(Boolean))].sort();
    if (targets.length === 0) return { has_targets: false, matrix: { include: [] } };
    const count = Math.min(MAX_SHARDS, Math.max(1, Math.ceil(targets.length / PER_SHARD)));
    const groups = Array.from({ length: count }, () => []);
    targets.forEach((target, i) => groups[i % count].push(target));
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
