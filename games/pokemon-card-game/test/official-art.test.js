import { describe, expect, it } from 'vitest';
import { CATALOG } from '../public/js/cards/catalog.js';
import { OFFICIAL_ART, OFFICIAL_ART_BASE } from '../public/js/cards/official-art.js';
import { rarityRank } from '../tools/official-art-rank.mjs';
import { dropFailedOfficialArt, officialArtUrl, withOfficialArt } from '../public/js/ui/official-art.js';

describe('公式の画像の対応表', () => {
    it('頭は公式サイトの画像の置き場で、各値は「パック/6桁のカードID_種別_名前.jpg」の相対パス', () => {
        expect(OFFICIAL_ART_BASE).toBe('https://www.pokemon-card.com/assets/images/card_images/large/');
        for (const [id, path] of Object.entries(OFFICIAL_ART)) {
            expect(path, id).toMatch(/^[A-Za-z0-9-]+\/\d{6}_[A-Z]_[A-Z0-9_]+\.jpg$/);
        }
    });

    it('キーは、カタログにあるポケモン・トレーナーズ・特殊エネルギーのカード ID（基本エネルギーは含まない）', () => {
        const ids = new Set(CATALOG.filter(c => !(c.kind === 'energy' && c.basic)).map(c => c.id));
        for (const id of Object.keys(OFFICIAL_ART)) expect(ids.has(id), id).toBe(true);
    });

    it('トレーナーズ・特殊エネルギーも、95%以上に画像がある（#179）', () => {
        for (const pick of [c => c.kind === 'trainer', c => c.kind === 'energy' && !c.basic]) {
            const cards = CATALOG.filter(pick);
            expect(cards.filter(c => OFFICIAL_ART[c.id]).length / cards.length).toBeGreaterThan(0.95);
        }
    });

    it('絵違いの特別な版（SAR・UR・プロモなど）ではなく、標準のレアリティの版を選ぶ（#180）', () => {
        expect(rarityRank('Common')).toBeLessThan(rarityRank('Uncommon'));
        expect(rarityRank('Uncommon')).toBeLessThan(rarityRank('Rare'));
        expect(rarityRank('Rare')).toBeLessThan(rarityRank('Double rare'));
        expect(rarityRank('Double rare')).toBeLessThan(rarityRank('Special illustration rare'));
        expect(rarityRank('Special illustration rare')).toBeLessThan(rarityRank('Promo'));
        expect(rarityRank(undefined)).toBeGreaterThan(rarityRank('Double rare'));
        expect(rarityRank('Ultra Rare')).toBeGreaterThan(rarityRank(undefined));
        // ネストボール（SV1S のグッズ U）：カードの id はプロモ（SV-P-125）でも、絵は SV1S の版
        expect(OFFICIAL_ART['SV-P-125']).toMatch(/^SV1S\//);
    });

    it('スタンダードとエクストラのポケモンの、およそ95%以上に画像がある', () => {
        const pokemon = CATALOG.filter(c => c.kind === 'pokemon');
        const hit = pokemon.filter(c => OFFICIAL_ART[c.id]).length;
        expect(hit / pokemon.length).toBeGreaterThan(0.95);
    });
});

describe('officialArtUrl / withOfficialArt', () => {
    const table = { 'X-001': 'X/000001_P_TEST.jpg' };
    const base = 'https://example.test/img/';

    it('対応表にあるカードは、公式の URL を返す', () => {
        expect(officialArtUrl({ id: 'X-001' }, table, base)).toBe('https://example.test/img/X/000001_P_TEST.jpg');
    });

    it('対応表にないカードは null で、図柄だけを返す', () => {
        expect(officialArtUrl({ id: 'X-999' }, table, base)).toBeNull();
        expect(withOfficialArt({ id: 'X-999', name: 'なし' }, '<svg></svg>', table, base)).toBe('<svg></svg>');
    });

    it('トレーナーズ・エネルギーは、種類ごとの切り出し用のクラスがつく', () => {
        const t = { 'X-001': 'X/000001_T_TEST.jpg' };
        expect(withOfficialArt({ id: 'X-001', name: 'a', kind: 'trainer' }, '', t, base)).toContain('class="official-art official-art-trainer"');
        expect(withOfficialArt({ id: 'X-001', name: 'a', kind: 'energy' }, '', t, base)).toContain('class="official-art official-art-energy"');
        expect(withOfficialArt({ id: 'X-001', name: 'a', kind: 'pokemon' }, '', t, base)).toContain('class="official-art"');
    });

    it('あるカードは、図柄の後ろに lazy・リファラなし・名前つきの img を重ねる', () => {
        const html = withOfficialArt({ id: 'X-001', name: 'テスト"<' }, '<svg></svg>', table, base);
        expect(html.startsWith('<svg></svg><img ')).toBe(true);
        expect(html).toContain('src="https://example.test/img/X/000001_P_TEST.jpg"');
        expect(html).toContain('loading="lazy"');
        expect(html).toContain('referrerpolicy="no-referrer"');
        expect(html).toContain('alt="テスト&quot;&lt;"');
    });
});

describe('読み込み失敗のフォールバック', () => {
    const fakeImg = classes => {
        const img = { tagName: 'IMG', classList: { contains: c => classes.includes(c) }, removed: false, remove() { this.removed = true; } };
        return img;
    };

    it('公式の画像が読めなかったら、その img を外して図柄に戻す', () => {
        const img = fakeImg(['official-art']);
        dropFailedOfficialArt({ target: img });
        expect(img.removed).toBe(true);
    });

    it('ほかの画像（ロゴなど）や img 以外は外さない', () => {
        const logo = fakeImg(['portal-logo']);
        dropFailedOfficialArt({ target: logo });
        expect(logo.removed).toBe(false);
        const div = { tagName: 'DIV', classList: { contains: () => true }, remove() { throw new Error('外さない'); } };
        expect(() => dropFailedOfficialArt({ target: div })).not.toThrow();
    });
});
