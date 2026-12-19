import { validateFileTree, encodeFileTree, decodeFileTree, normalizeAiFileTree, DOT_ESCAPE } from '../../../utils/fileTree.js';

describe('fileTree utils', () => {
    const tree = {
        'app.js': { file: { contents: "console.log('x')" } },
        'package.json': { file: { contents: '{}' } },
        '.env.example': { file: { contents: 'A=1' } },
    };

    test('encode removes every dot from keys and decode restores them (round trip)', () => {
        const enc = encodeFileTree(tree);
        Object.keys(enc).forEach((k) => expect(k.includes('.')).toBe(false));
        expect(Object.keys(enc)[0]).toContain(DOT_ESCAPE);
        expect(decodeFileTree(enc)).toEqual(tree);
    });

    test('encode does not touch file contents containing dots', () => {
        const enc = encodeFileTree(tree);
        expect(enc[`app${DOT_ESCAPE}js`].file.contents).toBe("console.log('x')");
    });

    test('validate accepts dotted file names', () => {
        expect(() => validateFileTree(tree)).not.toThrow();
    });

    test.each([
        ['operator key', { $where: { file: { contents: 'x' } } }],
        ['nested operator key', { a: { b: { $ne: 1 } } }],
        ['prototype pollution key', JSON.parse('{"__proto__": {"x": 1}}')],
        ['array root', []],
        ['string root', 'x'],
        ['null root', null],
    ])('validate rejects %s', (_name, value) => {
        expect(() => validateFileTree(value)).toThrow('Invalid fileTree');
    });

    test('validate rejects trees nested too deeply', () => {
        let deep = { file: { contents: 'x' } };
        for (let i = 0; i < 30; i++) deep = { d: deep };
        expect(() => validateFileTree(deep)).toThrow('Invalid fileTree');
    });

    test('validate rejects oversized trees', () => {
        expect(() => validateFileTree({ big: { file: { contents: 'x'.repeat(3 * 1024 * 1024) } } })).toThrow('Invalid fileTree');
    });

    test('normalizeAiFileTree keeps flat file entries, converts bare strings, drops junk', () => {
        const out = normalizeAiFileTree({
            'app.js': { file: { contents: 'a' } },
            'b.txt': 'plain',
            'dir/x.js': { file: { contents: 'no slashes' } },
            $bad: { file: { contents: 'x' } },
            nested: { directory: {} },
            broken: { file: { contents: 5 } },
        });
        expect(out).toEqual({ 'app.js': { file: { contents: 'a' } }, 'b.txt': { file: { contents: 'plain' } } });
    });
});
