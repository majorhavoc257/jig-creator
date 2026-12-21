import { Font, type FontData } from 'three/examples/jsm/loaders/FontLoader.js';
import fontJson from 'three/examples/fonts/helvetiker_bold.typeface.json';
import type * as THREE from 'three';

export const font = new Font(fontJson as unknown as FontData);

export interface TextBox {
  shapes: THREE.Shape[];
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

const cache = new Map<string, TextBox>();

/** Glyph outlines for text at a cap height of roughly `size` mm, in font coordinates (Y up). */
export function textShapes(text: string, size: number): TextBox {
  const key = `${size}|${text}`;
  const hit = cache.get(key);
  if (hit) return hit;
  // Helvetiker's capitals are about 0.72 of the em size.
  const shapes = font.generateShapes(text, size / 0.72);
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const s of shapes) {
    for (const p of s.getPoints(4)) {
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y);
      maxY = Math.max(maxY, p.y);
    }
  }
  if (!shapes.length) minX = minY = maxX = maxY = 0;
  const box = { shapes, minX, minY, maxX, maxY };
  if (cache.size > 200) cache.clear();
  cache.set(key, box);
  return box;
}

export function measureText(text: string, size: number): { w: number; h: number } {
  const b = textShapes(text, size);
  return { w: b.maxX - b.minX, h: b.maxY - b.minY };
}
