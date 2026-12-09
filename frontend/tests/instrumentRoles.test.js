import { describe, it, expect, afterEach } from 'vitest';
import { instrumentKey, isSecondaryInstrument, setInstrumentRoles } from '../src/instrumentRoles.js';
import { instrumentColor, abbreviateInstrument } from '../src/canvas/stage.js';

describe('instrumentRoles', () => {
    afterEach(() => setInstrumentRoles([]));

    it('resolves fallback names without a role list', () => {
        expect(instrumentKey('1:a')).toBe('1a');
        expect(instrumentKey('Repenique')).toBe('rep');
        expect(instrumentKey('repinique')).toBe('rep');
        expect(instrumentKey('nope')).toBeNull();
    });

    it('a renamed role keeps its key, colour and label via role ID', () => {
        const before = instrumentColor('tarol');
        expect(instrumentColor('Tarolen')).not.toBe(before);
        setInstrumentRoles([{ id: '1139438961429839922', name: 'Tarolen' }]);
        expect(instrumentKey('Tarolen')).toBe('tarol');
        expect(instrumentColor('Tarolen')).toBe(before);
        expect(abbreviateInstrument('Tarolen')).toBe('tar');
        // Old name still resolves (older events keep it)
        expect(instrumentKey('tarol')).toBe('tarol');
    });

    it('ignores unknown role IDs', () => {
        setInstrumentRoles([{ id: '999', name: 'kazoo' }]);
        expect(instrumentKey('kazoo')).toBeNull();
    });

    it('flags skak/agogo as secondary by role ID, also after rename', () => {
        expect(isSecondaryInstrument('skak/agogo')).toBe(true);
        expect(isSecondaryInstrument('tarol')).toBe(false);
        setInstrumentRoles([{ id: '1139439623962120292', name: 'Shaker' }]);
        expect(isSecondaryInstrument('Shaker')).toBe(true);
    });
});
