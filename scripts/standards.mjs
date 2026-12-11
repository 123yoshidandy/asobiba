// 全ゲームの完成度をそろえるための標準（docs/standards.md）を、各ゲームが満たしているかをファイルから調べる
// - 判定は静的な文字列の検査（ブラウザで動かして確かめるものではない）。項目の定義と判定の方法は docs/standards.md が元
// - 当てはまらない項目は、ゲームの package.json に理由付きで宣言する（"standards": { "skip": { "<id>": "理由" } }）
// 使い方:
//   node scripts/standards.mjs                     全ゲーム × 項目の表を _site/standards-status.md に作る（生成物。コミットしない）
//   node scripts/standards.mjs --stdout            同じ表を標準出力に出す（CI の Job summary 用）
//   node scripts/standards.mjs --check [ゲーム…]    必須の項目が欠けていれば一覧を出し、終了コード1（ゲームを省くと全部）
import { existsSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ITEMS } from './standards/rules.mjs';
import { listGames } from './standards/scan.mjs';
import { evaluateGames, checkRequired } from './standards/evaluate.mjs';
import { renderStatus } from './standards/render.mjs';

// 判定（rules）・走査（scan・files）・判定の実行（evaluate）・出力（render）は scripts/standards/ に分けてある。ここは入口（呼び出し元は今までどおりここから読める）
export { OK, NG, NA, LEVELS, ITEMS, hasHintButton, exportsSuggest, storagePrefixes } from './standards/rules.mjs';
export { readServiceWorker } from './standards/files.mjs';
export { gameContext, readDeclarations, listGames } from './standards/scan.mjs';
export { evaluateGame, evaluateGames, requiredProblems, checkRequired } from './standards/evaluate.mjs';
export { renderStatus } from './standards/render.mjs';
export { stripComments } from './standards/lexer.mjs';

const main = () => {
    const root = join(dirname(fileURLToPath(import.meta.url)), '..');
    const gamesDir = join(root, 'games');
    const args = process.argv.slice(2);
    if (args[0] === '--check') {
        const games = args.slice(1);
        const unknown = games.filter((game) => !existsSync(join(gamesDir, game, 'package.json')));
        if (unknown.length > 0) {
            console.error(`ゲームがない：${unknown.join(', ')}`);
            process.exit(1);
        }
        const targets = games.length > 0 ? games : listGames(gamesDir);
        const problems = checkRequired(gamesDir, targets);
        if (problems.length > 0) {
            console.error(problems.join('\n'));
            console.error(`必須の項目に ${problems.length} 件の問題がある（docs/standards.md）`);
            process.exit(1);
        }
        console.log(`${targets.length} 本とも、標準の必須の項目を満たしています`);
        return;
    }
    if (args.length === 1 && args[0] === '--stdout') {
        process.stdout.write(renderStatus(evaluateGames(gamesDir)));
        return;
    }
    if (args.length > 0) {
        console.error('使い方: node scripts/standards.mjs [--check [ゲーム…] | --stdout]');
        process.exit(1);
    }
    const evaluations = evaluateGames(gamesDir);
    mkdirSync(join(root, '_site'), { recursive: true });
    writeFileSync(join(root, '_site', 'standards-status.md'), renderStatus(evaluations));
    console.log(`_site/standards-status.md を作りました（${evaluations.length} 本 × ${ITEMS.length} 項目）`);
};

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();