import { describe, expect, it } from 'vitest';
import { parseDxf } from './importer';

const dxf = (body: string) => `0\nSECTION\n2\nENTITIES\n${body}0\nENDSEC\n0\nEOF\n`;

describe('DXF import', () => {
  it('reads a closed polyline at its real size, centred', () => {
    const o = parseDxf(dxf('0\nLWPOLYLINE\n8\n0\n90\n4\n70\n1\n10\n0\n20\n0\n10\n40\n20\n0\n10\n40\n20\n25\n10\n0\n20\n25\n'));
    expect(o.width).toBeCloseTo(40, 3);
    expect(o.depth).toBeCloseTo(25, 3);
    const xs = o.outline.map((p) => p[0]);
    expect(Math.min(...xs) + Math.max(...xs)).toBeCloseTo(0, 3);
  });

  it('reads a circle', () => {
    const o = parseDxf(dxf('0\nCIRCLE\n8\n0\n10\n50\n20\n50\n40\n15\n'));
    expect(o.width).toBeCloseTo(30, 1);
    expect(o.depth).toBeCloseTo(30, 1);
  });
});
