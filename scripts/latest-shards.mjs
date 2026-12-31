// 組に分けた結果を集めたフォルダから、組ごとにいちばん新しい回のものだけを残す
// 「失敗分だけ流し直し」のあとは、前の回の成果物も一緒に取ってくるため。流し直していない組は、前の回のものを使う
// 使い方: node scripts/latest-shards.mjs <取ってきたフォルダ> <成果物の名前の頭>
//   成果物の名前は <頭>-<組>-<回>。前の回のまとめ（<頭>-results）も取り除く
//   1つだけ取ってきたときは名前のフォルダができないので、何も取り除かない
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export function staleNames(names, prefix) {
    const shards = names.flatMap((name) => {
        const match = name.startsWith(`${prefix}-`) && /^(\d+)-(\d+)$/.exec(name.slice(prefix.length + 1));
        return match ? [{ name, shard: match[1], attempt: Number(match[2]) }] : [];
    });
    const latest = new Map();
    for (const { shard, attempt } of shards) latest.set(shard, Math.max(attempt, latest.get(shard) ?? 0));
    return [
        ...names.filter((name) => name === `${prefix}-results`),
        ...shards.filter(({ shard, attempt }) => attempt < latest.get(shard)).map(({ name }) => name)
    ];
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const [dir, prefix] = process.argv.slice(2);
    if (!dir || !prefix) {
        console.error('使い方: node scripts/latest-shards.mjs <フォルダ> <名前の頭>');
        process.exit(2);
    }
    // フォルダがないときは作らない（結果がないときの、まとめの成否を変えない）
    if (existsSync(dir)) {
        for (const name of staleNames(readdirSync(dir), prefix)) {
            rmSync(join(dir, name), { recursive: true, force: true });
            console.log(`使わない結果を外した: ${name}`);
        }
    }
}
