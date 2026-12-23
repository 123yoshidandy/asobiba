// このワークフローが最後に成功したときのコミットを出す（なければ何も出さない）。変わったものを選ぶときの「比べる元」にする
// 使い方: node scripts/last-run-base.mjs <ワークフローのファイル> <ブランチ> [イベント]   （GH_TOKEN と GITHUB_REPOSITORY が要る）
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const listArgs = ({ repository, workflow, branch, event }) => [
    'run', 'list', ...(repository ? ['-R', repository] : []), '--workflow', workflow, '--branch', branch,
    ...(event ? ['--event', event] : []), '--status', 'success', '--limit', '1', '--json', 'headSha', '--jq', '.[0].headSha // empty'
];

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const [workflow, branch, event] = process.argv.slice(2);
    if (!workflow || !branch) {
        console.error('使い方: node scripts/last-run-base.mjs <ワークフローのファイル> <ブランチ> [イベント]');
        process.exit(2);
    }
    // 取れなければ比べる元なし（呼び出し側は全部流す安全側に倒す）
    try {
        process.stdout.write(execFileSync('gh', listArgs({ repository: process.env.GITHUB_REPOSITORY, workflow, branch, event }), { encoding: 'utf8' }));
    } catch (error) {
        console.error(`比べる元を調べられませんでした: ${error.message}`);
    }
}
