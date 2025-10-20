import { CANVAS_CONFIG, CanvasObject } from '../types/canvas';

export type Region =
  | 'topLeft' | 'topRight' | 'bottomLeft' | 'bottomRight'
  | 'top' | 'bottom' | 'left' | 'right'
  | 'middleThird'
  | 'topThird' | 'middleY' | 'bottomThird'
  | 'leftThird' | 'middleX' | 'rightThird';

export type Range = { gt?: number; gte?: number; lt?: number; lte?: number; between?: [number, number] };

export type OrderByField = 'distance' | 'area' | 'zIndex';

export interface StructuredSelector {
  type?: 'rectangle' | 'circle' | 'text';
  color?: string;
  region?: Region;
  near?: { x?: number; y?: number; radius?: number };
  rotation?: Range | { about?: number; tolerance?: number };
  width?: Range;
  height?: Range;
  textContains?: string;
  count?: number | 'all';
  orderBy?: Array<{ field: OrderByField; dir?: 'asc' | 'desc' }>;
  ids?: string[];
  description?: string;
}

function normalizeTolerance(input?: { about?: number; tolerance?: number }): { about?: number; tolerance: number } {
  const tol = typeof input?.tolerance === 'number' && input!.tolerance! >= 0 ? input!.tolerance! : 5;
  return { about: input?.about, tolerance: tol };
}

function inRange(value: number, range?: Range): boolean {
  if (!range) return true;
  if (Array.isArray(range.between)) {
    const [a, b] = range.between;
    if (typeof a === 'number' && typeof b === 'number' && (value < Math.min(a, b) || value > Math.max(a, b))) return false;
  }
  if (typeof range.gt === 'number' && !(value > range.gt)) return false;
  if (typeof range.gte === 'number' && !(value >= range.gte)) return false;
  if (typeof range.lt === 'number' && !(value < range.lt)) return false;
  if (typeof range.lte === 'number' && !(value <= range.lte)) return false;
  return true;
}

function colorCategory(fill: any): string {
  try {
    if (!fill || typeof fill !== 'string') return 'other';
    const f = fill.toLowerCase().trim();
    const nameMap: Record<string, string> = {
      red: 'red', blue: 'blue', green: 'green', purple: 'purple', black: 'black', white: 'white',
      maroon: 'red', crimson: 'red', cyan: 'cyan', navy: 'blue', lime: 'lime', violet: 'purple', gray: 'grey', grey: 'grey',
      brown: 'brown', orange: 'orange', pink: 'pink', yellow: 'yellow', magenta: 'magenta', teal: 'teal',
      sienna: 'brown', chocolate: 'brown', peru: 'brown', tan: 'brown', burlywood: 'brown', sandybrown: 'brown', rosybrown: 'brown',
      chartreuse: 'lime'
    };
    if (nameMap[f]) return nameMap[f];
    const hex = f.match(/^#([0-9a-f]{6})$/i);
    const rgb = f.match(/^rgba?\((\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
    let r = -1, g = -1, b = -1;
    if (hex) {
      const v = hex[1];
      r = parseInt(v.slice(0, 2), 16); g = parseInt(v.slice(2, 4), 16); b = parseInt(v.slice(4, 6), 16);
    } else if (rgb) {
      r = Number(rgb[1]); g = Number(rgb[2]); b = Number(rgb[3]);
    }
    if (r >= 0) {
      const max = Math.max(r, g, b);
      if (max === 0) return 'black';
      const sum = r + g + b;
      if (sum > 720) return 'white';
      if (max === r && r > g + 10 && r > b + 10) return 'red';
      if (max === g && g >= r && g >= b) return 'green';
      if (max === b && b >= r && b >= g) return 'blue';
      if (Math.abs(r - b) < 30 && r > g && b > g) return 'purple';
      return 'other';
    }
    return 'other';
  } catch {
    return 'other';
  }
}

export function filterAndRankBySelector(objects: CanvasObject[], selector: StructuredSelector): string[] {
  if (!selector) return [];
  if (Array.isArray(selector.ids) && selector.ids.length > 0) return selector.ids.slice();

  const midX = CANVAS_CONFIG.WORLD_WIDTH / 2;
  const midY = CANVAS_CONFIG.WORLD_HEIGHT / 2;

  // Thirds boundaries
  const thirdX = CANVAS_CONFIG.WORLD_WIDTH / 3;
  const thirdY = CANVAS_CONFIG.WORLD_HEIGHT / 3;
  const xBands = { left: 0, middleStart: thirdX, rightStart: 2 * thirdX };
  const yBands = { top: 0, middleStart: thirdY, bottomStart: 2 * thirdY };

  const wantsType = typeof selector.type === 'string';
  const wantsColor = typeof selector.color === 'string';
  const wantsRegion = typeof selector.region === 'string';
  const textContains = typeof selector.textContains === 'string' && selector.textContains.trim().length > 0 ? selector.textContains.toLowerCase() : '';
  const rotSpec = (selector.rotation && !('about' in (selector.rotation as any))) ? (selector.rotation as Range) : undefined;
  const aboutSpec = (selector.rotation && 'about' in (selector.rotation as any)) ? normalizeTolerance(selector.rotation as any) : undefined;

  let candidates = objects.filter(o => {
    if (wantsType && o.type !== selector.type) return false;
    if (wantsColor) {
      const cat = colorCategory((o as any).fill);
      if (colorCategory(selector.color) !== cat && selector.color?.toLowerCase() !== cat) return false;
    }
    const cx = o.x + (Number((o as any).width) || 0) / 2;
    const cy = o.y + (Number((o as any).height) || 0) / 2;

    if (wantsRegion) {
      const r = selector.region as Region;
      if (r === 'topLeft' && !(cx < midX && cy < midY)) return false;
      if (r === 'topRight' && !(cx >= midX && cy < midY)) return false;
      if (r === 'bottomLeft' && !(cx < midX && cy >= midY)) return false;
      if (r === 'bottomRight' && !(cx >= midX && cy >= midY)) return false;
      if (r === 'left' && !(cx < midX)) return false;
      if (r === 'right' && !(cx >= midX)) return false;
      if (r === 'top' && !(cy < midY)) return false;
      if (r === 'bottom' && !(cy >= midY)) return false;
      if (r === 'leftThird' && !(cx >= xBands.left && cx < xBands.middleStart)) return false;
      if (r === 'middleX' && !(cx >= xBands.middleStart && cx < xBands.rightStart)) return false;
      if (r === 'rightThird' && !(cx >= xBands.rightStart)) return false;
      if (r === 'topThird' && !(cy >= yBands.top && cy < yBands.middleStart)) return false;
      if (r === 'middleY' && !(cy >= yBands.middleStart && cy < yBands.bottomStart)) return false;
      if (r === 'bottomThird' && !(cy >= yBands.bottomStart)) return false;
      if (r === 'middleThird' && !(cx >= xBands.middleStart && cx < xBands.rightStart && cy >= yBands.middleStart && cy < yBands.bottomStart)) return false;
    }

    if (textContains && o.type === 'text') {
      const t = String((o as any).text || '').toLowerCase();
      if (!t.includes(textContains)) return false;
    }

    const rotation = Number((o as any).rotation || 0);
    if (rotSpec && !inRange(rotation, rotSpec)) return false;
    if (aboutSpec && typeof aboutSpec.about === 'number') {
      const d = Math.abs((((rotation - aboutSpec.about) % 360) + 540) % 360 - 180);
      if (d > aboutSpec.tolerance) return false;
    }

    const w = Number((o as any).width || 0);
    const h = Number((o as any).height || 0);
    if (!inRange(w, selector.width)) return false;
    if (!inRange(h, selector.height)) return false;

    // Proximity radius filter if specified
    if (selector.near && typeof selector.near.radius === 'number') {
      const nx = typeof selector.near.x === 'number' ? selector.near.x : midX;
      const ny = typeof selector.near.y === 'number' ? selector.near.y : midY;
      const dx = cx - nx; const dy = cy - ny;
      if ((dx * dx + dy * dy) > selector.near.radius * selector.near.radius) return false;
    }

    return true;
  });

  // Ordering: if near is provided, rank by distance; otherwise preserve insertion order with stable tie-breaks
  const wantsNearest = !!selector.near; // if near provided, rank by distance; default center if x/y missing
  if (wantsNearest) {
    const nx = typeof selector.near!.x === 'number' ? selector.near!.x! : midX;
    const ny = typeof selector.near!.y === 'number' ? selector.near!.y! : midY;
    candidates = [...candidates].sort((a: any, b: any) => {
      const acx = a.x + (a.width || 0) / 2, acy = a.y + (a.height || 0) / 2;
      const bcx = b.x + (b.width || 0) / 2, bcy = b.y + (b.height || 0) / 2;
      const ad = (acx - nx) ** 2 + (acy - ny) ** 2;
      const bd = (bcx - nx) ** 2 + (bcy - ny) ** 2;
      if (ad !== bd) return ad - bd;
      return (a.zIndex || 0) - (b.zIndex || 0);
    });
  }

  // Apply count limit
  const maxCount = selector.count === 'all' ? Number.MAX_SAFE_INTEGER : (typeof selector.count === 'number' ? Math.max(0, Math.min(10000, selector.count)) : 0);
  if (maxCount > 0) candidates = candidates.slice(0, maxCount);

  return candidates.map(o => o.id);
}

