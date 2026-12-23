// サーバーの束ね（scripts/build-server.mjs）の metafile から、「サーバーが読む入力のファイル」の一覧を出し、
// .github/workflows/deploy-server.yml の on.push.paths（デプロイの引き金）と突き合わせる（#92）
// - 見落とし（missed）：サーバーが読むのに、paths が引き金にしないファイル。変えてもデプロイされないので、あってはならない
// - 余分（extra）：games/*/public/js/ 配下で paths が引き金にするが、サーバーが読まないファイル。画面だけの変更でもデプロイが動く（止めはしない）
// 使い方: node scripts/server-inputs.mjs [--list | --report | --warn | --check]
//   --list    サーバーが読む games/*/ 配下のファイルを、1行ずつ出す
//   --report  paths との差（見落としと余分）を出す（終了コードは常に 0）
//   --warn    見落としがあれば警告を出す（終了コードは 0。deploy-server.yml の「Check bundle inputs」で使う。デプロイは止めない）
//   --check   見落としがあれば失敗する
import { readFileSync, readdirSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { listGames } from './lib/games.mjs';
import { buildServer } from './build-server.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const WORKFLOW = join(root, '.github', 'workflows', 'deploy-server.yml');

// deploy-server.yml の on.push.paths を、書いてある順に取り出す（'!' で始まるものは除外）
export function readPushPaths(text = readFileSync(WORKFLOW, 'utf8')) {
    const lines = text.split('\n');
    const start = lines.findIndex((line) => /^ {4}paths:\s*$/.test(line));
    if (start < 0) throw new Error('on.push.paths が見つからない');
    const patterns = [];
    for (const line of lines.slice(start + 1)) {
        const item = line.match(/^ {6}- '(.+)'\s*$/);
        if (item) patterns.push(item[1]);
        else if (/^\s*(#.*)?$/.test(line)) continue;
        else if (/^ {0,4}\S/.test(line)) break; // paths の外（字下げが4以下）に出た
        else throw new Error(`on.push.paths の読めない行（'...' で囲んだ形だけ読める）: ${line.trim()}`); // 黙って読むのをやめると、除外が落ちて見落としが0件になる
    }
    return patterns;
}

// GitHub Actions の paths の書き方（* は / を越えない、** は越える）を、正規表現にする
export function globToRegExp(glob) {
    let source = '';
    for (let i = 0; i < glob.length; i++) {
        const c = glob[i];
        if (c === '*' && glob[i + 1] === '*') {
            source += '.*';
            i++;
            if (glob[i + 1] === '/') i++;
        } else if (c === '*') source += '[^/]*';
        else if (c === '?') source += '[^/]';
        else source += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    }
    return new RegExp(`^${source}$`);
}

// paths のとおりに、そのファイルの変更でデプロイが動くか（後ろに書いた '!' の除外が勝つ）
export function isTriggered(file, patterns) {
    let on = false;
    for (const pattern of patterns) {
        const negate = pattern.startsWith('!');
        if (globToRegExp(negate ? pattern.slice(1) : pattern).test(file)) on = !negate;
    }
    return on;
}

// metafile の入力のうち、リポジトリの中のファイル（node_modules は除く）
export function serverInputFiles(metafile) {
    // <define:…> は、esbuild が define の値から作る仮の入力（ファイルではない）
    return Object.keys(metafile.inputs).filter((file) => !file.startsWith('<') && !file.startsWith('..') && !file.includes('node_modules/')).sort();
}

// 見落としと余分を出す。candidates は、余分を調べるファイルの一覧（games/*/public/js/ 配下の全ファイル）
export function diffPaths(inputs, candidates, patterns) {
    const inputSet = new Set(inputs);
    const missed = inputs.filter((file) => !isTriggered(file, patterns));
    const extra = candidates.filter((file) => !inputSet.has(file) && isTriggered(file, patterns));
    return { missed, extra };
}

function walk(dir, base) {
    return readdirSync(join(root, dir, base), { withFileTypes: true }).flatMap((entry) => {
        const rel = join(base, entry.name);
        return entry.isDirectory() ? walk(dir, rel) : [rel];
    });
}

// games/*/public/js/ 配下の全ファイル（ゲームのロジックと画面のファイルが混ざる）
export function publicJsFiles() {
    return listGames(join(root, 'games')).flatMap((game) => {
        const dir = join('games', game);
        return existsSync(join(root, dir, 'public', 'js')) ? walk(dir, join('public', 'js')).map((rel) => join(dir, rel)) : [];
    });
}

export async function analyze() {
    const outdir = mkdtempSync(join(tmpdir(), 'web-games-inputs-'));
    try {
        const { metafile } = await buildServer({ outdir });
        const inputs = serverInputFiles(metafile);
        const patterns = readPushPaths();
        return { inputs, patterns, ...diffPaths(inputs, publicJsFiles(), patterns) };
    } finally {
        rmSync(outdir, { recursive: true, force: true });
    }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const mode = process.argv[2] ?? '--report';
    const { inputs, missed, extra } = await analyze();
    if (mode === '--list') console.log(inputs.filter((file) => file.startsWith('games/')).join('\n'));
    else {
        if (missed.length > 0) {
            console.log(`::warning::サーバーが読むのに on.push.paths の引き金にならないファイル ${missed.length} 個（deploy-server.yml の paths を直してください）:`);
            console.log(missed.join('\n'));
        }
        if (mode === '--report') {
            console.log(`サーバーの入力 ${inputs.length} 個、見落とし ${missed.length} 個、余分（引き金だがサーバーは読まない）${extra.length} 個`);
            if (extra.length > 0) console.log(extra.join('\n'));
        }
        if (mode === '--check' && missed.length > 0) process.exit(1);
    }
}
