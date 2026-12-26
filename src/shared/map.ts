export const MARKET_MAP = [
  '###############################',
  '#..............D..............#',
  '#..............D..............#',
  '#....##....#.......#....##....#',
  '#.AAA##....#..###..#....##BBB.#',
  '#.AAA......#...#...#......BBB.#',
  '#.AAA...bb.....#.....bb...BBB.#',
  '#.......bb...........bb.......#',
  '####...######.....######...####',
  '#......#...............#......#',
  '#..bb..#....bb...bb....#..bb..#',
  '#..bb.......bb...bb.......bb..#',
  '#.....###.............###.....#',
  '###...###...#######...###...###',
  '#..........#.......#..........#',
  '#..##..bb..#.......#..bb..##..#',
  '#..##..bb.............bb..##..#',
  '#.........##.......##.........#',
  '#..............T..............#',
  '#..............T..............#',
  '###############################',
] as const;

export type Cell = '#' | '.' | 'b' | 'A' | 'B' | 'D' | 'T';
export type Point = { x: number; y: number };

export function cellAt(x: number, y: number): string {
  const col = Math.floor(x);
  const row = Math.floor(y);
  return MARKET_MAP[row]?.[col] ?? '#';
}

export function isWalkable(x: number, y: number): boolean {
  return cellAt(x, y) !== '#';
}

export function lineOfSight(from: Point, to: Point): boolean {
  let x0 = Math.floor(from.x);
  let y0 = Math.floor(from.y);
  const x1 = Math.floor(to.x);
  const y1 = Math.floor(to.y);
  const dx = Math.abs(x1 - x0);
  const sx = x0 < x1 ? 1 : -1;
  const dy = -Math.abs(y1 - y0);
  const sy = y0 < y1 ? 1 : -1;
  let error = dx + dy;

  while (x0 !== x1 || y0 !== y1) {
    const twiceError = 2 * error;
    if (twiceError >= dy) {
      error += dy;
      x0 += sx;
    }
    if (twiceError <= dx) {
      error += dx;
      y0 += sy;
    }
    if ((x0 !== x1 || y0 !== y1) && cellAt(x0 + 0.5, y0 + 0.5) === '#') return false;
  }
  return true;
}

export function mapValidationErrors(): string[] {
  const errors: string[] = [];
  if (MARKET_MAP.length !== 21) errors.push(`Expected 21 rows, received ${MARKET_MAP.length}`);
  MARKET_MAP.forEach((row, index) => {
    if (row.length !== 31) errors.push(`Row ${index + 1} has ${row.length} columns, expected 31`);
    if (/[^#.bABDT]/.test(row)) errors.push(`Row ${index + 1} has an unsupported tile`);
  });
  return errors;
}

export const SITE_CELLS = {
  A: MARKET_MAP.flatMap((row, y) => [...row].flatMap((cell, x) => cell === 'A' ? [{ x: x + 0.5, y: y + 0.5 }] : [])),
  B: MARKET_MAP.flatMap((row, y) => [...row].flatMap((cell, x) => cell === 'B' ? [{ x: x + 0.5, y: y + 0.5 }] : [])),
};

export const SPAWN_CELLS = {
  defenders: MARKET_MAP.flatMap((row, y) => [...row].flatMap((cell, x) => cell === 'D' ? [{ x: x + 0.5, y: y + 0.5 }] : [])),
  attackers: MARKET_MAP.flatMap((row, y) => [...row].flatMap((cell, x) => cell === 'T' ? [{ x: x + 0.5, y: y + 0.5 }] : [])),
};

export function closestSite(point: Point): Point {
  const sites = [...SITE_CELLS.A, ...SITE_CELLS.B];
  return sites.reduce((best, site) => distance(point, site) < distance(point, best) ? site : best, sites[0]!);
}

export function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function pathStep(from: Point, to: Point, canEnter: (x: number, y: number) => boolean = isWalkable): Point {
  const startX = Math.floor(from.x);
  const startY = Math.floor(from.y);
  const goalX = Math.floor(to.x);
  const goalY = Math.floor(to.y);
  const start = `${startX},${startY}`;
  const goal = `${goalX},${goalY}`;
  const queue: Array<[number, number]> = [[startX, startY]];
  const previous = new Map<string, string | null>([[start, null]]);
  const directions = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;

  for (let cursor = 0; cursor < queue.length && !previous.has(goal); cursor++) {
    const [x, y] = queue[cursor]!;
    for (const [dx, dy] of directions) {
      const nextX = x + dx;
      const nextY = y + dy;
      const key = `${nextX},${nextY}`;
      if (previous.has(key) || !canEnter(nextX + 0.5, nextY + 0.5)) continue;
      previous.set(key, `${x},${y}`);
      queue.push([nextX, nextY]);
    }
  }

  if (!previous.has(goal) || goal === start) return { x: 0, y: 0 };
  let cursor = goal;
  let parent = previous.get(cursor);
  while (parent && parent !== start) {
    cursor = parent;
    parent = previous.get(cursor);
  }
  const [nextX, nextY] = cursor.split(',').map(Number);
  return { x: nextX + 0.5 - from.x, y: nextY + 0.5 - from.y };
}
