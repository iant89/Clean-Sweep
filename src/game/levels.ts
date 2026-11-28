/**
 * The buildings the roomba cleans, one after another. Every level lives as a JSON file in
 * ./levels/*.json (one per building) in the raw authoring form — see RawLevelDef. At load time
 * loadLevel() validates each file and compiles it into a LevelDef: with a text floor plan the room
 * rects and doorways are derived from it (TILE world units per tile; rooms are rectangles of floor
 * tiles, everything else is wall); without one, the file lists room rects and doorways itself.
 */
import type { Facing, FloorStyle, FurnDef, RoomDef } from './constants';

import cruise from './levels/cruise.json';
import hotel from './levels/hotel.json';
import ironworks from './levels/ironworks.json';
import lodge from './levels/lodge.json';
import manor from './levels/manor.json';
import warehouse from './levels/warehouse.json';

export type Door = [number, number, number, number, string]; // col,row,w,h,roomKey
/** Fake wall tile: col,row,roomKey, and the x direction (-1/+1) of the face seen from the room you find it from. */
export type SecretDoor = [number, number, string, -1 | 1];
/** Rug drawn into the floor texture: x0,z0,x1,z1 (world units), colour scheme. */
export type Rug = [number, number, number, number, string];
/** Ceiling light: point light position/strength, plus the chandeliers (x,z,radius) it feeds (seen in menu & intro). */
export interface LightDef { x: number; z: number; y: number; int: number; dist: number; chands: [number, number, number][]; flaky?: number }

export interface LevelDef {
  key: string;
  name: string;
  /** One line shown when you arrive. */
  blurb: string;
  rooms: RoomDef[];
  doors: Door[];
  secretDoors: SecretDoor[];
  furniture: FurnDef[];
  rugs: Rug[];
  /** Dock centre: sits against the south wall of its room. */
  dock: { x: number; z: number };
  lights: LightDef[];
  /** x,z,ry,w,h,portrait index */
  paintings: [number, number, number, number, number, number][];
  /** x,z,ry */
  windows: [number, number, number][];
  walls: { paper: number; wainscot: number };
  /**
   * Optional floor plan drawn as text (ROWS lines of COLS characters): '#' is wall, an upper-case
   * letter is that room's floor and the lower-case letter is a doorway into it. Lets rooms take any
   * shape. Secret doorways stay '#' here and are listed in secretDoors.
   */
  map?: string[];
}

/**
 * A level as stored in a JSON file: LevelDef minus the parts that are derived at load time. With a
 * `map` floor plan the room rects and doorways come from it (fromMap) and anything the file lists is
 * recomputed; without one, each room carries its own `rect` and `doors` lists the doorways.
 */
export type RawLevelDef = Omit<LevelDef, 'doors' | 'rooms'> & {
  map?: string[];
  rooms: (Omit<RoomDef, 'rect'> & { rect?: RoomDef['rect'] })[];
  doors?: Door[];
};

/** Fill in rooms' rects (the biggest rectangle inside each room) and the doorways from a text floor plan. */
function fromMap(def: Omit<LevelDef, 'doors' | 'rooms'> & { map: string[]; rooms: Omit<RoomDef, 'rect'>[] }): LevelDef {
  const at = (c: number, r: number) => def.map[r]?.[c] ?? '#';
  const rooms: RoomDef[] = def.rooms.map((room) => {
    let best: RoomDef['rect'] = [0, 0, 0, 0], area = 0;
    const rows = def.map.length, cols = def.map[0].length;
    for (let r0 = 0; r0 < rows; r0++) for (let c0 = 0; c0 < cols; c0++) {
      if (at(c0, r0) !== room.key) continue;
      let maxW = cols;
      for (let r1 = r0; r1 < rows && at(c0, r1) === room.key; r1++) {
        let w = 0;
        while (w < maxW && at(c0 + w, r1) === room.key) w++;
        maxW = w;
        const a = maxW * (r1 - r0 + 1);
        if (a > area) { area = a; best = [c0, r0, maxW, r1 - r0 + 1]; }
      }
    }
    if (!area) throw new Error(`room ${room.key} missing from the ${def.name} floor plan`);
    return { ...room, rect: best };
  });
  const doors: Door[] = [];
  def.map.forEach((row, r) => [...row].forEach((ch, c) => {
    if (ch !== '#' && ch === ch.toLowerCase()) doors.push([c, r, 1, 1, ch.toUpperCase()]);
  }));
  return { ...def, rooms, doors };
}

/**
 * Same as fromMap but tolerant: a room with no tiles yet gets a zero rect instead of throwing, so the
 * level designer can render a preview of a half-built floor plan.
 */
export function levelFromMap(def: Omit<LevelDef, 'doors' | 'rooms'> & { map: string[]; rooms: Omit<RoomDef, 'rect'>[] }): LevelDef {
  const at = (c: number, r: number) => def.map[r]?.[c] ?? '#';
  const rooms: RoomDef[] = def.rooms.map((room) => {
    let best: RoomDef['rect'] = [0, 0, 0, 0], area = 0;
    const rows = def.map.length, cols = def.map[0].length;
    for (let r0 = 0; r0 < rows; r0++) for (let c0 = 0; c0 < cols; c0++) {
      if (at(c0, r0) !== room.key) continue;
      let maxW = cols;
      for (let r1 = r0; r1 < rows && at(c0, r1) === room.key; r1++) {
        let w = 0;
        while (w < maxW && at(c0 + w, r1) === room.key) w++;
        maxW = w;
        const a = maxW * (r1 - r0 + 1);
        if (a > area) { area = a; best = [c0, r0, maxW, r1 - r0 + 1]; }
      }
    }
    return { ...room, rect: best };
  });
  const doors: Door[] = [];
  def.map.forEach((row, r) => [...row].forEach((ch, c) => {
    if (ch !== '#' && ch === ch.toLowerCase()) doors.push([c, r, 1, 1, ch.toUpperCase()]);
  }));
  return { ...def, rooms, doors };
}

// ---------------------------------------------------------------- validation
// JSON data is not compiler-checked like the old inline definitions were, so every file goes
// through loadLevel() at startup: it checks the shape by hand, naming the file and the exact
// field on failure, then derives the parts the JSON omits.

function bad(source: string, path: string, want: string): never {
  throw new Error(`invalid level data in ${source}: ${path} must be ${want}`);
}

function asObj(source: string, v: unknown, path: string): Record<string, unknown> {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) bad(source, path, 'an object');
  return v as Record<string, unknown>;
}
function asStr(source: string, v: unknown, path: string): string {
  if (typeof v !== 'string') bad(source, path, 'a string');
  return v;
}
function asNum(source: string, v: unknown, path: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) bad(source, path, 'a finite number');
  return v;
}
function asBool(source: string, v: unknown, path: string): boolean {
  if (typeof v !== 'boolean') bad(source, path, 'a boolean');
  return v;
}
function asArr(source: string, v: unknown, path: string): unknown[] {
  if (!Array.isArray(v)) bad(source, path, 'an array');
  return v;
}
function asNums(source: string, v: unknown, path: string, len: number): number[] {
  const a = asArr(source, v, path);
  if (a.length !== len) bad(source, path, `an array of ${len} numbers`);
  return a.map((x, i) => asNum(source, x, `${path}[${i}]`));
}
function optNum(source: string, v: unknown, path: string): number | undefined {
  return v === undefined ? undefined : asNum(source, v, path);
}

const FLOOR_STYLES = new Set<FloorStyle>([
  'marble', 'carpetV', 'carpetH', 'darkwood', 'checker', 'parquet', 'lightwood', 'terracotta', 'greencarpet',
]);
const FACINGS = new Set<Facing>(['n', 's', 'e', 'w']);

/**
 * Validate parsed JSON as a level (the raw form written in ./levels/*.json) and compile it into a
 * ready-to-run LevelDef. Throws with the file name and offending field if the data is malformed.
 */
export function loadLevel(raw: unknown, source: string): LevelDef {
  const r = asObj(source, raw, 'level');
  const key = asStr(source, r.key, 'key');
  const name = asStr(source, r.name, 'name');
  const blurb = asStr(source, r.blurb, 'blurb');
  const map = r.map === undefined ? undefined : asArr(source, r.map, 'map').map((row, i) => asStr(source, row, `map[${i}]`));

  const rooms = asArr(source, r.rooms, 'rooms').map((entry, i): RoomDef => {
    const p = `rooms[${i}]`;
    const room = asObj(source, entry, p);
    const rect = room.rect === undefined ? undefined : asNums(source, room.rect, `${p}.rect`, 4) as RoomDef['rect'];
    if (!map && !rect) bad(source, `${p}.rect`, 'present when the level has no map');
    const floor = asStr(source, room.floor, `${p}.floor`);
    if (!FLOOR_STYLES.has(floor as FloorStyle)) bad(source, `${p}.floor`, `one of ${[...FLOOR_STYLES].join(', ')}`);
    const secret = room.secret === undefined ? undefined : asBool(source, room.secret, `${p}.secret`);
    return {
      key: asStr(source, room.key, `${p}.key`),
      name: asStr(source, room.name, `${p}.name`),
      rect: rect ?? [0, 0, 0, 0], // recomputed from the map below when there is one
      floor: floor as FloorStyle,
      dust: asNum(source, room.dust, `${p}.dust`),
      trails: asNum(source, room.trails, `${p}.trails`),
      patches: asNum(source, room.patches, `${p}.patches`),
      ...(secret ? { secret } : {}),
    };
  });

  const secretDoors = asArr(source, r.secretDoors, 'secretDoors').map((entry, i): SecretDoor => {
    const p = `secretDoors[${i}]`;
    const a = asArr(source, entry, p);
    if (a.length !== 4) bad(source, p, '[col, row, roomKey, side]');
    const side = asNum(source, a[3], `${p}[3]`);
    if (side !== -1 && side !== 1) bad(source, `${p}[3]`, '-1 or 1');
    return [asNum(source, a[0], `${p}[0]`), asNum(source, a[1], `${p}[1]`), asStr(source, a[2], `${p}[2]`), side] as SecretDoor;
  });

  const doors = r.doors === undefined ? undefined : asArr(source, r.doors, 'doors').map((entry, i): Door => {
    const p = `doors[${i}]`;
    const a = asArr(source, entry, p);
    if (a.length !== 5) bad(source, p, '[col, row, w, h, roomKey]');
    return [asNum(source, a[0], `${p}[0]`), asNum(source, a[1], `${p}[1]`), asNum(source, a[2], `${p}[2]`), asNum(source, a[3], `${p}[3]`), asStr(source, a[4], `${p}[4]`)];
  });
  if (!map && !doors) bad(source, 'doors', 'present when the level has no map');

  const furniture = asArr(source, r.furniture, 'furniture').map((entry, i): FurnDef => {
    const p = `furniture[${i}]`;
    const f = asObj(source, entry, p);
    const out: FurnDef = { t: asStr(source, f.t, `${p}.t`), x: asNum(source, f.x, `${p}.x`), z: asNum(source, f.z, `${p}.z`) };
    for (const k of ['w', 'd', 'h', 'v', 'ry'] as const) {
      const v = optNum(source, f[k], `${p}.${k}`);
      if (v !== undefined) out[k] = v;
    }
    if (f.f !== undefined) {
      const facing = asStr(source, f.f, `${p}.f`);
      if (!FACINGS.has(facing as Facing)) bad(source, `${p}.f`, 'n, s, e or w');
      out.f = facing as Facing;
    }
    if (f.fallen !== undefined) out.fallen = asBool(source, f.fallen, `${p}.fallen`);
    return out;
  });

  const rugs = asArr(source, r.rugs, 'rugs').map((entry, i): Rug => {
    const p = `rugs[${i}]`;
    const a = asArr(source, entry, p);
    if (a.length !== 5) bad(source, p, '[x0, z0, x1, z1, color]');
    return [asNum(source, a[0], `${p}[0]`), asNum(source, a[1], `${p}[1]`), asNum(source, a[2], `${p}[2]`), asNum(source, a[3], `${p}[3]`), asStr(source, a[4], `${p}[4]`)];
  });

  const dockObj = asObj(source, r.dock, 'dock');
  const dock = { x: asNum(source, dockObj.x, 'dock.x'), z: asNum(source, dockObj.z, 'dock.z') };

  const lights = asArr(source, r.lights, 'lights').map((entry, i): LightDef => {
    const p = `lights[${i}]`;
    const l = asObj(source, entry, p);
    const out: LightDef = {
      x: asNum(source, l.x, `${p}.x`),
      z: asNum(source, l.z, `${p}.z`),
      y: asNum(source, l.y, `${p}.y`),
      int: asNum(source, l.int, `${p}.int`),
      dist: asNum(source, l.dist, `${p}.dist`),
      chands: asArr(source, l.chands, `${p}.chands`).map((c, j) => asNums(source, c, `${p}.chands[${j}]`, 3) as [number, number, number]),
    };
    const flaky = optNum(source, l.flaky, `${p}.flaky`);
    if (flaky !== undefined) out.flaky = flaky;
    return out;
  });

  const paintings = asArr(source, r.paintings, 'paintings').map((entry, i) =>
    asNums(source, entry, `paintings[${i}]`, 6) as LevelDef['paintings'][number]);
  const windows = asArr(source, r.windows, 'windows').map((entry, i) =>
    asNums(source, entry, `windows[${i}]`, 3) as LevelDef['windows'][number]);

  const wallsObj = asObj(source, r.walls, 'walls');
  const walls = { paper: asNum(source, wallsObj.paper, 'walls.paper'), wainscot: asNum(source, wallsObj.wainscot, 'walls.wainscot') };

  const common = { key, name, blurb, secretDoors, furniture, rugs, dock, lights, paintings, windows, walls };
  if (map) return fromMap({ ...common, map, rooms });
  return { ...common, rooms, doors: doors as Door[] };
}

export const LEVELS: LevelDef[] = [
  loadLevel(manor, 'manor.json'),
  loadLevel(lodge, 'lodge.json'),
  loadLevel(hotel, 'hotel.json'),
  loadLevel(ironworks, 'ironworks.json'),
  loadLevel(warehouse, 'warehouse.json'),
  loadLevel(cruise, 'cruise.json'),
];
