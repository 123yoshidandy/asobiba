import { describe, it, expect } from 'vitest';
import { encodeQr, qrSvg, qrErrorCorrection, qrFormatBits, qrVersionBits } from '../client/netplay-lobby.js';
import { decodeQr } from './fixtures/qr-decode.mjs';

describe('招待の QR コード（#388。1.38.0）', () => {
    it('仕様書の例の誤り訂正の語と一致する（1-M の 01234567）', () => {
        const data = [16, 32, 12, 86, 97, 128, 236, 17, 236, 17, 236, 17, 236, 17, 236, 17];
        expect(qrErrorCorrection(data, 10)).toEqual([165, 36, 212, 193, 237, 54, 199, 135, 44, 85]);
    });

    it('形式情報（誤り訂正 M）と型番情報が、仕様の表と一致する', () => {
        expect(Array.from({ length: 8 }, (_, mask) => qrFormatBits(mask).toString(2).padStart(15, '0'))).toEqual([
            '101010000010010', '101000100100101', '101111001111100', '101101101001011',
            '100010111111001', '100000011001110', '100111110010111', '100101010100000'
        ]);
        expect(qrVersionBits(7)).toBe(0x07c94);
        expect(qrVersionBits(10)).toBe(0x0a4d3);
    });

    const invite = 'https://123yoshidandy.github.io/asobiba/reversi/?room=0123';
    it.each([
        ['短い文字列（版1）', 'ws://a', 1],
        ['招待の URL', invite, 4],
        ['?server= 付き', `${invite}&server=ws%3A%2F%2Flocalhost%3A8787`, 6],
        ['版の情報が要る長さ', 'x'.repeat(120), 7],
        ['長さの欄が2バイトになる版', 'y'.repeat(200), 10]
    ])('%s を読み戻せて、誤り訂正も合う', (_, text, version) => {
        const qr = encodeQr(text);
        const read = decodeQr(qr.modules);
        expect(qr.version).toBe(version);
        expect(read).toMatchObject({ text, version, ecLevel: 0, mode: 4, mask: qr.mask, format: qrFormatBits(qr.mask) });
        expect(read.syndromes.every(value => value === 0)).toBe(true);
    });

    it('SVG は白地に黒で余白4マス。長すぎる文字列は null', () => {
        const side = encodeQr(invite).size + 8;
        expect(qrSvg(invite)).toContain(`viewBox="0 0 ${side} ${side}"`);
        expect(qrSvg(invite)).toContain('fill="#fff"');
        expect(qrSvg('z'.repeat(214))).toBeNull();
    });
});
