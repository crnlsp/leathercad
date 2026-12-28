import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { FORBIDDEN, RESERVED, besideFile, fileName, suggestedFileName } from './fileNames.js';

const pdf = (name: string): string => suggestedFileName(name, 'pdf', 'Untitled');

describe('the file name a save dialog suggests', () => {
  it('is the project’s name', () => {
    expect(pdf('Wallet v1.2')).toBe('Wallet v1.2.pdf');
    expect(pdf('Portfel żółty')).toBe('Portfel żółty.pdf');
    expect(pdf('')).toBe('Untitled.pdf');
    expect(pdf('  ')).toBe('Untitled.pdf');
  });

  it('keeps its words where a file name cannot hold a character', () => {
    expect(pdf('Wallet 1/2')).toBe('Wallet 1-2.pdf');
    expect(pdf('Strap: 20\\18 mm?')).toBe('Strap- 20-18 mm-.pdf');
    expect(pdf('../../etc/passwd')).toBe('..-..-etc-passwd.pdf');
  });

  it('is never a name Windows keeps for a device', () => {
    for (const name of ['con', 'PRN', 'Aux', 'nul', 'COM1', 'com9', 'LPT1', 'lpt9', 'con.v2']) {
      expect(pdf(name), name).toBe(`_${name}.pdf`);
    }
    for (const name of ['Console', 'COM', 'Lpt10', 'My con']) {
      expect(pdf(name), name).toBe(`${name}.pdf`);
    }
  });

  it('can always be a file, whatever the project is called', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'binary', maxLength: 400 }), (name) => {
        const suggested = pdf(name);
        expect(suggested).toMatch(/.\.pdf$/s);
        expect(FORBIDDEN.test(suggested)).toBe(false);
        expect(RESERVED.test(suggested)).toBe(false);
        // eslint-disable-next-line no-control-regex
        expect(/[\u0000-\u001f]/.test(suggested)).toBe(false);
      }),
    );
  });
});

describe('the last part of a path', () => {
  it('is the file’s name, whichever separator the platform uses', () => {
    expect(fileName('/home/maker/Wallet.lcp')).toBe('Wallet.lcp');
    expect(fileName('C:\\Users\\maker\\Wallet.lcp')).toBe('Wallet.lcp');
    expect(fileName('Wallet.lcp')).toBe('Wallet.lcp');
    // A backslash is a letter of a name on Linux.
    expect(fileName('/home/m/front\\back.lcp')).toBe('front\\back.lcp');
  });
});

describe('where a dialog about a project starts', () => {
  it('is the folder its file is in, on either platform’s paths', () => {
    expect(besideFile('/home/m/Patterns/Wallet.lcp', 'Wallet.pdf')).toBe(
      '/home/m/Patterns/Wallet.pdf',
    );
    expect(besideFile('C:\\Patterns\\Wallet.lcp', 'Wallet.pdf')).toBe('C:\\Patterns\\Wallet.pdf');
    expect(besideFile('/Wallet.lcp', 'Wallet.pdf')).toBe('/Wallet.pdf');
    // A backslash is a letter of a name on Linux.
    expect(besideFile('/home/m/a\\b.lcp', 'Wallet.pdf')).toBe('/home/m/Wallet.pdf');
  });

  it('is the system’s to choose for a project with no file', () => {
    expect(besideFile(null, 'Wallet.pdf')).toBe('Wallet.pdf');
  });
});
