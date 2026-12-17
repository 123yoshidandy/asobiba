// 写しの共通の核（create-sync.mjs）のテスト。各部品の test/sync.test.js は、部品ごとの設定を確かめる
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { createSync } from './create-sync.mjs';

let tmp;
let kitRoot;
let repo;
let sync;
const write = (file, text) => fs.writeFileSync(file, text);

beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'create-sync-'));
    kitRoot = path.join(tmp, 'kit');
    repo = path.join(tmp, 'game');
    fs.mkdirSync(path.join(kitRoot, 'src'), { recursive: true });
    fs.mkdirSync(path.join(repo, 'public/js'), { recursive: true });
    write(path.join(kitRoot, 'package.json'), JSON.stringify({ version: '1.0.0' }));
    write(path.join(kitRoot, 'src/a.js'), '// a1\n');
    write(path.join(kitRoot, 'src/b.js'), '// b1\n');
    sync = createSync({ kit: 'demo', kitRoot, lockFile: 'demo.lock.json', coreFiles: ['a.js', 'b.js'], defaultDir: 'js' });
    console.log = () => {};
    console.error = () => {};
});

afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('createSync の核', () => {
    it('写して lock を置き、check が通る', () => {
        assert.equal(sync.main([repo]), 0);
        const lock = JSON.parse(fs.readFileSync(path.join(repo, 'demo.lock.json'), 'utf8'));
        assert.deepEqual(Object.keys(lock.files).sort(), ['public/js/a.js', 'public/js/b.js']);
        assert.equal(sync.main(['check', repo]), 0);
        assert.deepEqual(sync.copyProblems(repo), []);
    });

    it('ゲームを2本以上並べたら、最後の1本だけを見て成功にせず、止める', () => {
        sync.main([repo]);
        assert.equal(sync.main(['check', 'no-such-game', repo]), 2);
        assert.equal(sync.main(['no-such-game', repo]), 2);
    });

    it('手で直されたら、check は 1、同期は止まり、--force で上書きする', () => {
        sync.main([repo]);
        fs.appendFileSync(path.join(repo, 'public/js/a.js'), '// 手で直した\n');
        assert.equal(sync.main(['check', repo]), 1);
        assert.equal(sync.main([repo]), 1);
        assert.equal(sync.main([repo, '--force']), 0);
        assert.equal(sync.main(['check', repo]), 0);
    });

    it('本体が変わったら古いと知らせ、同期で直る', () => {
        sync.main([repo]);
        write(path.join(kitRoot, 'src/a.js'), '// a2\n');
        assert.equal(sync.main(['check', repo]), 1);
        assert.equal(sync.main([repo]), 0);
        assert.equal(sync.main(['check', repo]), 0);
        assert.match(fs.readFileSync(path.join(repo, 'public/js/a.js'), 'utf8'), /\/\/ a2\n$/);
    });

    it('前の版にあって今の本体にないファイルは、同期で消える', () => {
        sync.main([repo]);
        fs.rmSync(path.join(kitRoot, 'src/b.js'));
        const slim = createSync({ kit: 'demo', kitRoot, lockFile: 'demo.lock.json', coreFiles: ['a.js'], defaultDir: 'js' });
        assert.equal(slim.main([repo]), 0);
        assert.equal(fs.existsSync(path.join(repo, 'public/js/b.js')), false);
        assert.equal(slim.main(['check', repo]), 0);
    });

    it('lock のない既存の同名ファイルがあれば止め、--force で置き換える', () => {
        write(path.join(repo, 'public/js/a.js'), '// 手書き\n');
        assert.equal(sync.main([repo]), 1);
        assert.equal(sync.main([repo, '--force']), 0);
    });

    it('lock がなければ知らせる', () => {
        assert.equal(sync.copyProblems(repo).length, 1);
        assert.equal(sync.main(['check', repo]), 1);
    });

    it('public/ がなければ defaultDir（js）に写す', () => {
        fs.rmSync(path.join(repo, 'public'), { recursive: true });
        fs.mkdirSync(path.join(repo, 'js'));
        assert.equal(sync.main([repo]), 0);
        assert.equal(fs.existsSync(path.join(repo, 'js/a.js')), true);
    });

    it('版だけが変わっても、写しの先頭の行が変わるので同期を求める', () => {
        sync.main([repo]);
        write(path.join(kitRoot, 'package.json'), JSON.stringify({ version: '1.1.0' }));
        assert.equal(sync.main(['check', repo]), 1);
    });

    it('古い写しは「古い: <ファイル>」、手直しは「直されています: <ファイル>」で知らせる', () => {
        sync.main([repo]);
        write(path.join(kitRoot, 'src/a.js'), '// a2\n');
        assert.deepEqual(sync.copyProblems(repo, kitRoot), ['古い: public/js/a.js']);
        sync.main([repo], { kitRoot });
        fs.appendFileSync(path.join(repo, 'public/js/b.js'), '// 手で直した\n');
        assert.deepEqual(sync.copyProblems(repo, kitRoot), ['直されています: public/js/b.js']);
    });

    it('lock がなければ「<lock名> がありません」と知らせる', () => {
        assert.deepEqual(sync.copyProblems(repo, kitRoot), ['demo.lock.json がありません']);
    });

    it('games/ の下のゲームは、フォルダ名だけで指定でき、ないフォルダ名なら 2 を返す', () => {
        const gamesRoot = path.join(tmp, 'games');
        fs.mkdirSync(path.join(gamesRoot, 'some-game/public/js'), { recursive: true });
        assert.equal(sync.main(['some-game'], { kitRoot, gamesRoot }), 0);
        assert.equal(sync.main(['check', 'some-game'], { kitRoot, gamesRoot }), 0);
        assert.equal(sync.main(['no-such-game'], { kitRoot, gamesRoot }), 2);
    });

    it('check --all は、lock を持つゲームだけを確かめる', () => {
        const gamesRoot = path.join(tmp, 'games');
        fs.mkdirSync(path.join(gamesRoot, 'some-game/public/js'), { recursive: true });
        fs.mkdirSync(path.join(gamesRoot, 'other-game/public/js'), { recursive: true });
        assert.equal(sync.main(['check', '--all'], { kitRoot, gamesRoot }), 0);
        sync.main(['some-game'], { kitRoot, gamesRoot });
        assert.equal(sync.main(['check', '--all'], { kitRoot, gamesRoot }), 0);
        fs.appendFileSync(path.join(gamesRoot, 'some-game/public/js/a.js'), '// 手で直した\n');
        assert.equal(sync.main(['check', '--all'], { kitRoot, gamesRoot }), 1);
    });
});
