// 共通の部品（packages/<部品>）を、各ゲームにコピーして同期する仕組み（packages/*/scripts/sync.mjs が使う）
//
// 各部品の sync.mjs は、設定だけを書く:
//   const sync = createSync({ kit: 'clock', kitRoot, lockFile: 'clock.lock.json', coreFiles: ['clock.js'], defaultDir: 'js' });
//   export const { LOCK_FILE, CORE_FILES, main, copyProblems } = sync;
//
// CLI（main）:
//   <ゲーム> [--dir 場所] [--force]   本体をコピーし、lock（版・場所・各ファイルの sha256）をゲームの直下に置く。手で直されていたら止める
//   check <ゲーム>                    手で直されていないか、本体と同じかを確かめる（違えば終了コード1）
//   check --all                       games/ の下で lock を持つゲームを、すべて確かめる
// copyProblems(repo): 写しの問題の一覧（なければ空）。scripts/check-games.mjs が使う
//
// 設定:
//   kit        部品の名前（packages/<kit>）
//   kitRoot    部品のフォルダ（packages/<kit>）。main の { kitRoot } で、テストが差し替えられる
//   lockFile   lock のファイル名
//   coreFiles  src/ の下からコピーするファイル（files を渡すなら要らない）
//   defaultDir コピー先の既定（public/js があれば public/<defaultDir>、なければ js があるときだけ <defaultDir>）。--dir で変えられる
//   fixedDir   コピー先が決まっている部品（--dir を受けない。lock の dir になる）。defaultDir と同時には渡さない
//   files      (kitRoot, headerOf) => { コピー先の下の相対パス: 中身 }。coreFiles の代わりに、コピーするファイルを自分で決める。headerOf(file) は写しの先頭の1行
//   header     (kit, version, file) => 写しの先頭に付ける1行（既定は「// packages/<kit> <版> からコピーしたファイル…」）
//   afterSync  (repo, dir) => 同期のあとに知らせることを出す
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const hashContent = (content) => crypto.createHash('sha256').update(content).digest('hex');

export function readLock(repo, lockFile) {
    const file = path.join(repo, lockFile);
    return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
}

// lock に書いたファイルが、消されたり直されたりしていないか
export function findModified(repo, lock) {
    return Object.entries(lock.files).flatMap(([file, expected]) => {
        const full = path.join(repo, file);
        if (!fs.existsSync(full)) return [`見つかりません: ${file}`];
        return hashContent(fs.readFileSync(full, 'utf8')) === expected ? [] : [`直されています: ${file}`];
    });
}

// フォルダ名だけ（chess）なら games/ の下、パス（./games/chess・~/x/chess）ならそのまま
export function resolveGame(arg, gamesRoot) {
    const isName = !arg.includes('/') && !arg.includes(path.sep) && arg !== '.' && arg !== '..';
    return isName ? path.join(gamesRoot, arg) : path.resolve(arg);
}

// games/ の下で lock を持つゲームを、すべて確かめる（1つでも問題があれば終了コード1）。checkOne は 0 か 1 を返す
export function checkAllGames({ gamesRoot, lockFile, label, checkOne, failedText, okText }) {
    const repos = fs.existsSync(gamesRoot)
        ? fs.readdirSync(gamesRoot).sort().map((name) => path.join(gamesRoot, name)).filter((repo) => fs.existsSync(path.join(repo, lockFile)))
        : [];
    let failed = 0;
    for (const repo of repos) {
        console.log(`${path.basename(repo)}:`);
        if (checkOne(repo) !== 0) failed++;
    }
    console.log(`${label} を同期したゲームは ${repos.length} 本${failed > 0 ? `（うち ${failed} 本は${failedText}）` : `で、${okText}`}`);
    return failed > 0 ? 1 : 0;
}

export function createSync({ kit, kitRoot: defaultKitRoot, lockFile, coreFiles = [], defaultDir, fixedDir, files, header, afterSync }) {
    const gamesRootOf = (kitRoot) => path.resolve(kitRoot, '../../games');
    const defaultGamesRoot = gamesRootOf(defaultKitRoot);
    const version = (kitRoot) => JSON.parse(fs.readFileSync(path.join(kitRoot, 'package.json'), 'utf8')).version;
    const headerLine = header ?? ((name, ver) => `// packages/${name} ${ver} からコピーしたファイル。ここでは直さず、packages/${name} で直してから同期する\n`);

    // コピー先の下に置くべき中身（コピー先の下の相対パス → 中身）
    function expectedFiles(kitRoot) {
        const ver = version(kitRoot);
        if (files) return files(kitRoot, (file) => headerLine(kit, ver, file));
        return Object.fromEntries(coreFiles.map((name) => [name, headerLine(kit, ver, name) + fs.readFileSync(path.join(kitRoot, 'src', name), 'utf8')]));
    }

    // 時計・乱数などは public/js の下に置く。public/ を持たないゲームは js
    function detectDir(repo) {
        if (fixedDir) return fixedDir;
        const base = defaultDir.split('/')[0];
        if (fs.existsSync(path.join(repo, 'public', base))) return path.posix.join('public', defaultDir);
        if (fs.existsSync(path.join(repo, base))) return defaultDir;
        return null;
    }

    // ===== 入口 =====

    // gamesRoot: フォルダ名だけで指定したゲームを探す場所（テストで決めるため）
    function main(argv, { kitRoot = defaultKitRoot, gamesRoot = gamesRootOf(kitRoot) } = {}) {
        const args = parseArgs(argv);
        if (args.command === 'check' && args.all) return checkAll(gamesRoot, kitRoot);
        if (args.extra.length > 0) {
            console.error(`ゲームは1本ずつ渡してください（${[args.repo, ...args.extra].join('、')}）。全部を確かめるなら check --all`);
            return 2;
        }
        if (!args.repo) {
            console.error(`使い方: node scripts/sync.mjs [check] <ゲーム> ${fixedDir ? '' : '[--dir 場所] '}[--force]　／　node scripts/sync.mjs check --all`);
            return 2;
        }
        const repo = resolveGame(args.repo, gamesRoot);
        if (!fs.existsSync(repo)) {
            console.error(`ゲームのフォルダが見つかりません: ${repo}`);
            return 2;
        }
        return args.command === 'check' ? check(repo, kitRoot) : sync(repo, args, kitRoot);
    }

    function parseArgs(argv) {
        const args = { command: 'sync', repo: null, extra: [], dir: null, force: false, all: false };
        const rest = [...argv];
        if (rest[0] === 'check' || rest[0] === 'sync') args.command = rest.shift();
        while (rest.length > 0) {
            const arg = rest.shift();
            if (arg === '--force') args.force = true;
            else if (arg === '--all') args.all = true;
            else if (arg === '--dir' && !fixedDir) args.dir = rest.shift();
            else if (args.repo === null) args.repo = arg;
            else args.extra.push(arg); // 2本目以降。黙って最後の1本だけを見ないよう、main が止める
        }
        return args;
    }

    // ===== 同期 =====

    function sync(repo, args, kitRoot) {
        const lock = readLock(repo, lockFile);
        const dir = args.dir ?? lock?.dir ?? detectDir(repo);
        if (!dir) {
            console.error(`コピー先のフォルダが見つかりません。--dir で指定してください（例: ${defaultDir}）`);
            return 2;
        }
        const expected = expectedFiles(kitRoot);

        // 手で直されたファイルがあれば止める（同期で消えてしまうため）
        if (!args.force) {
            const problems = lock ? findModified(repo, lock) : findUnmanaged(repo, dir, expected);
            if (problems.length > 0) {
                console.error(`コピー先が手で直されています。packages/${kit} に直しを移してから同期してください（上書きしてよければ --force）:`);
                problems.forEach((problem) => console.error(`  ${problem}`));
                return 1;
            }
        }

        const lockFiles = {};
        for (const [name, content] of Object.entries(expected)) {
            const target = path.posix.join(dir, name);
            fs.mkdirSync(path.dirname(path.join(repo, target)), { recursive: true });
            fs.writeFileSync(path.join(repo, target), content);
            lockFiles[target] = hashContent(content);
        }

        // 前の版にあって、今の版にないファイルは消す
        Object.keys(lock?.files ?? {}).filter((file) => !(file in lockFiles)).forEach((file) => {
            fs.rmSync(path.join(repo, file), { force: true });
            console.log(`消しました: ${file}`);
        });

        const ver = version(kitRoot);
        fs.writeFileSync(path.join(repo, lockFile), JSON.stringify({ version: ver, dir, files: lockFiles }, null, 2) + '\n');
        console.log(`packages/${kit} ${ver} を ${repo} の ${dir}/ に同期しました${fixedDir ? `（${Object.keys(lockFiles).length} 件）` : ''}`);
        afterSync?.(repo, dir);
        return 0;
    }

    // 本体の名前のファイルが、lock なしで置かれているか（初めて同期する前に確かめる）
    function findUnmanaged(repo, dir, expected) {
        return Object.keys(expected)
            .map((name) => path.posix.join(dir, name))
            .filter((file) => fs.existsSync(path.join(repo, file)))
            .map((file) => `同期していないファイル: ${file}`);
    }

    // ===== 確認 =====

    // 写しの問題（手で直された・本体より古い）の一覧。なければ空
    function copyProblems(repo, kitRoot = defaultKitRoot) {
        const lock = readLock(repo, lockFile);
        if (!lock) return [`${lockFile} がありません`];
        const modified = findModified(repo, lock);
        return modified.length > 0 ? modified : findOutdated(repo, lock, kitRoot);
    }

    function check(repo, kitRoot) {
        const lock = readLock(repo, lockFile);
        if (!lock) {
            console.error(`${lockFile} がありません。先に node packages/${kit}/scripts/sync.mjs ${path.basename(repo)} で同期してください`);
            return 1;
        }
        const modified = findModified(repo, lock);
        if (modified.length > 0) {
            console.error('コピー先が手で直されています:');
            modified.forEach((problem) => console.error(`  ${problem}`));
            return 1;
        }
        const outdated = findOutdated(repo, lock, kitRoot);
        if (outdated.length > 0) {
            console.error(`packages/${kit} の今の本体と違います。node packages/${kit}/scripts/sync.mjs ${path.basename(repo)} で同期してください:`);
            outdated.forEach((problem) => console.error(`  ${problem}`));
            return 1;
        }
        console.log(`packages/${kit} ${lock.version} と同じです`);
        return 0;
    }

    function checkAll(gamesRoot, kitRoot) {
        return checkAllGames({ gamesRoot, lockFile, label: `packages/${kit}`, failedText: '本体と違います', okText: 'すべて本体と同じです', checkOne: (repo) => check(repo, kitRoot) });
    }

    // コピー先が、packages/<kit> の今の本体から作ったものと同じか
    function findOutdated(repo, lock, kitRoot) {
        const expected = expectedFiles(kitRoot);
        const prefix = `${lock.dir}/`;
        const listed = Object.keys(lock.files).map((file) => (file.startsWith(prefix) ? file.slice(prefix.length) : path.posix.basename(file))).sort();
        const wanted = Object.keys(expected).sort();
        if (listed.join() !== wanted.join()) {
            return [`コピーするファイルが変わりました（足りない: ${wanted.filter((f) => !listed.includes(f)).join('・') || 'なし'}、余分: ${listed.filter((f) => !wanted.includes(f)).join('・') || 'なし'}）`];
        }
        return Object.keys(lock.files).flatMap((file) => {
            const name = file.startsWith(prefix) ? file.slice(prefix.length) : path.posix.basename(file);
            return fs.readFileSync(path.join(repo, file), 'utf8') === expected[name] ? [] : [`古い: ${file}`];
        });
    }

    return { main, copyProblems, LOCK_FILE: lockFile, CORE_FILES: coreFiles };
}

// ゲームごとに写すものが違う部品（lock は部品に1つ）。何を写すかは、ゲームの package.json の packageKey（なければ fallback）で決める
// filesOf(選んだ値, kitRoot, headerOf) は、createSync の files と同じ形を返す
export function createVariantSync({ kit, kitRoot: defaultKitRoot, lockFile, defaultDir, packageKey, fallback, filesOf }) {
    const choiceOf = (repo) => {
        const file = repo && path.join(repo, 'package.json');
        return (file && fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8'))[packageKey] : undefined) ?? fallback;
    };
    const syncFor = (repo) => createSync({
        kit, kitRoot: defaultKitRoot, lockFile, defaultDir,
        files: (kitRoot, headerOf) => filesOf(choiceOf(repo), kitRoot, headerOf)
    });

    function main(argv, { kitRoot = defaultKitRoot, gamesRoot = path.resolve(kitRoot, '../../games') } = {}) {
        if (argv[0] === 'check' && argv.includes('--all')) {
            return checkAllGames({
                gamesRoot, lockFile, label: `packages/${kit}`, failedText: '本体と違います', okText: 'すべて本体と同じです',
                checkOne: (repo) => syncFor(repo).main(['check', repo], { kitRoot, gamesRoot })
            });
        }
        const name = argv.find((arg, i) => !arg.startsWith('--') && arg !== 'check' && arg !== 'sync' && argv[i - 1] !== '--dir');
        return syncFor(name ? resolveGame(name, gamesRoot) : null).main(argv, { kitRoot, gamesRoot });
    }

    const copyProblems = (repo, kitRoot = defaultKitRoot) => syncFor(repo).copyProblems(repo, kitRoot);

    return { main, copyProblems, LOCK_FILE: lockFile };
}
