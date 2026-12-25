/** Front and back figure, 100 x 214 units each, as SVG path data. Shared by the muscle map (SVG) and the share card (Skia). */
import type { BodyRegion } from './muscleMap';

export const BODY_WIDTH = 100;
export const BODY_HEIGHT = 214;

const n = (value: number) => Number(value.toFixed(2));
/** Mirror a path around the middle line. Every command here uses absolute x,y pairs only. */
const mirror = (path: string) => path.replace(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g, (_all, x: string, y: string) => `${n(BODY_WIDTH - Number(x))} ${y}`);
const both = (path: string) => [path, mirror(path)];
function oval(cx: number, cy: number, rx: number, ry: number, tilt = 0): string {
  const k = 0.5523;
  const a = (tilt * Math.PI) / 180;
  const p = (x: number, y: number) => `${n(cx + x * Math.cos(a) - y * Math.sin(a))} ${n(cy + x * Math.sin(a) + y * Math.cos(a))}`;
  return `M${p(0, -ry)} C${p(rx * k, -ry)} ${p(rx, -ry * k)} ${p(rx, 0)} C${p(rx, ry * k)} ${p(rx * k, ry)} ${p(0, ry)} C${p(-rx * k, ry)} ${p(-rx, ry * k)} ${p(-rx, 0)} C${p(-rx, -ry * k)} ${p(-rx * k, -ry)} ${p(0, -ry)} Z`;
}

/** The body under the muscles. */
export const BODY_BASE: string[] = [
  oval(50, 15, 9.5, 12),
  'M45 25 L55 25 L56 36 L44 36 Z',
  'M50 33 C42 35 32 38 27 43 C27 60 34 74 36 88 C35 96 33 102 33 110 L67 110 C67 102 65 96 64 88 C66 74 73 60 73 43 C68 38 58 35 50 33 Z',
  ...both(oval(24.5, 51, 8, 11, 12)), ...both(oval(20.5, 69, 5.8, 15, 10)), ...both(oval(15.8, 95, 4.8, 15.5, 9)), ...both(oval(12.6, 114, 3.8, 6, 8)),
  ...both('M33 107 C31 124 33 146 36 158 L46 158 C49 144 50 126 49.5 109 Z'), ...both(oval(41, 178, 7, 24, 1)), ...both(oval(39.5, 205, 6, 4.5)),
];

export const FRONT_MUSCLES: Array<{ region: BodyRegion; path: string }> = [
  ...both('M49 45 C43 42 34 43 31 49 C30 57 35 64 42 64 C46 64 49 62 49 59 Z').map((path) => ({ region: 'chest' as const, path })),
  ...both(oval(25, 49, 6.4, 8.6, 14)).map((path) => ({ region: 'shoulders' as const, path })),
  ...both(oval(20.6, 69.5, 4.5, 10.5, 10)).map((path) => ({ region: 'biceps' as const, path })),
  ...[68, 77.5, 87].flatMap((y) => both(oval(45.2, y + 4, 3.7, 4.2))).map((path) => ({ region: 'core' as const, path })),
  ...both('M39.5 67 C36.5 73 37 88 39.5 98 C41 93 40.5 74 39.5 67 Z').map((path) => ({ region: 'core' as const, path })),
  ...both('M47.5 112 C41 108 35 113 34.5 126 C34.5 140 37 150 41 155 C46 150 48.5 134 47.5 112 Z').map((path) => ({ region: 'quads' as const, path })),
];

export const BACK_MUSCLES: Array<{ region: BodyRegion; path: string }> = [
  ...both('M49 34 C46 40 40 43 34 45 C37 54 43 60 49 62 Z').map((path) => ({ region: 'back' as const, path })),
  ...both('M49 65 C42 63 36 58 32.5 52 C31.5 66 37 80 48.5 92 Z').map((path) => ({ region: 'back' as const, path })),
  ...both(oval(25, 49, 6.4, 8.6, 14)).map((path) => ({ region: 'shoulders' as const, path })),
  ...both(oval(20.6, 69.5, 4.7, 11.5, 10)).map((path) => ({ region: 'triceps' as const, path })),
  ...both(oval(42, 109, 7.4, 8.6)).map((path) => ({ region: 'glutes' as const, path })),
  ...both(oval(41.4, 138, 6.2, 17.5)).map((path) => ({ region: 'hamstrings' as const, path })),
  ...both(oval(41, 173, 5.6, 14)).map((path) => ({ region: 'calves' as const, path })),
];
