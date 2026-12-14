import { describe, expect, it } from 'vitest';

import { escapeHtml, plainTextLine } from './html';

describe('escapeHtml', () => {
  it('escapes markup and attribute delimiters', () => {
    expect(escapeHtml(`<a href="x" onclick='y'>&\`</a>`)).toBe('&lt;a href=&quot;x&quot; onclick=&#39;y&#39;&gt;&amp;&#96;&lt;/a&gt;');
  });

  it('turns missing values into empty text', () => {
    expect(escapeHtml(null)).toBe('');
    expect(escapeHtml(undefined)).toBe('');
    expect(escapeHtml(42)).toBe('42');
  });

  it('leaves ordinary names alone', () => {
    expect(escapeHtml('Priya Sharma')).toBe('Priya Sharma');
  });
});

describe('plainTextLine', () => {
  it('removes line breaks and control characters', () => {
    expect(plainTextLine('Sam\r\nBcc: victim@example.com\u0000')).toBe('Sam Bcc: victim@example.com');
    expect(plainTextLine(`a${String.fromCharCode(0x2028)}b`)).toBe('a b');
  });

  it('caps the length with an ellipsis', () => {
    const line = plainTextLine('x'.repeat(200), 10);
    expect(line).toHaveLength(10);
    expect(line.endsWith('…')).toBe(true);
  });
});
