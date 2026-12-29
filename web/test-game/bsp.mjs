// A tiny map compiler: axis-aligned boxes to an Enemy Territory BSP (version 47). One leaf holds everything,
// so nothing is hidden from view; that is fine for the small rooms the tests walk through.

const LUMPS = 17;
const [ENTITIES, SHADERS, PLANES, NODES, LEAFS, LEAF_SURFACES, LEAF_BRUSHES, MODELS, BRUSHES, BRUSH_SIDES, DRAW_VERTS, DRAW_INDEXES, FOGS, SURFACES, LIGHTMAPS, LIGHTGRID, VISIBILITY] = Array(LUMPS).keys();
const LIGHTMAP = 128;
const SOLID = 1;
const FOG = 64;
const TOP_SIDE = 5;

const ints = (...v) => Buffer.from(Int32Array.from(v).buffer);
const floats = (...v) => Buffer.from(Float32Array.from(v).buffer);
const fixed = (text, size) => {
  const b = Buffer.alloc(size);
  b.write(text, 0, "latin1");
  return b;
};

/** Entities as { key: value } objects to the text of the entity lump. */
export const entityText = (entities) => entities.map((e) => `{\n${Object.entries(e).map(([k, v]) => `"${k}" "${v}"`).join("\n")}\n}\n`).join("") + "\0";

/**
 * boxes: { mins, maxs, shader, contents?, surfaceFlags?, faces? (which of the six sides are drawn, default all),
 * invisible?, fog? (the fog it stands in, by its place in fogs) }. fogs: { mins, maxs, shader }, seen from above.
 * light(point, normal) answers the RGB brightness 0..255 at a point.
 */
export function makeBsp({ boxes: solid, fogs = [], entities, light = () => [160, 160, 160] }) {
  const shaders = [];
  const shaderIndex = (name, surfaceFlags = 0, contents = SOLID) => {
    const at = shaders.findIndex((s) => s.name === name && s.contents === contents && s.surfaceFlags === surfaceFlags);
    return at >= 0 ? at : shaders.push({ name, surfaceFlags, contents }) - 1;
  };
  const planes = [];
  const brushes = [];
  const sides = [];
  const verts = [];
  const indexes = [];
  const surfaces = [];
  const lightmaps = [];
  const boxes = [...solid, ...fogs.map((f) => ({ ...f, contents: FOG, invisible: true }))];

  planes.push(floats(1, 0, 0, 0), floats(-1, 0, 0, 0)); // the plane of the only node
  for (const box of boxes) {
    const shader = shaderIndex(box.shader, box.surfaceFlags, box.contents);
    brushes.push(ints(sides.length, 6, shader));
    for (let axis = 0; axis < 3; axis++) {
      for (const sign of [-1, 1]) {
        const normal = [0, 0, 0];
        normal[axis] = sign;
        const distance = sign > 0 ? box.maxs[axis] : -box.mins[axis];
        // The engine wants a plane and its opposite next to each other, and the first six sides axial, minus before plus.
        const plane = planes.length;
        planes.push(floats(...normal, distance), floats(...normal.map((n) => -n), -distance));
        sides.push(ints(plane, shader));
        const face = `${sign < 0 ? "-" : "+"}${"xyz"[axis]}`;
        if (box.invisible || (box.faces && !box.faces.includes(face))) continue;
        addFace(box, shader, axis, sign, normal);
      }
    }
  }

  function addFace(box, shader, axis, sign, normal) {
    const u = (axis + 1) % 3;
    const v = (axis + 2) % 3;
    const at = sign > 0 ? box.maxs[axis] : box.mins[axis];
    const corner = (s, t) => {
      const p = [0, 0, 0];
      p[axis] = at;
      p[u] = box.mins[u] + (box.maxs[u] - box.mins[u]) * s;
      p[v] = box.mins[v] + (box.maxs[v] - box.mins[v]) * t;
      return p;
    };
    const lightmap = Buffer.alloc(LIGHTMAP * LIGHTMAP * 3);
    for (let y = 0; y < LIGHTMAP; y++)
      for (let x = 0; x < LIGHTMAP; x++) {
        const rgb = light(corner(x / (LIGHTMAP - 1), y / (LIGHTMAP - 1)), normal);
        for (let i = 0; i < 3; i++) lightmap[(y * LIGHTMAP + x) * 3 + i] = Math.max(0, Math.min(255, rgb[i]));
      }
    const firstVert = verts.length;
    const inset = (c) => (0.5 + c * (LIGHTMAP - 1)) / LIGHTMAP;
    for (const [s, t] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
      const p = corner(s, t);
      verts.push(Buffer.concat([floats(...p, p[u] / 128, -p[v] / 128, inset(s), inset(t), ...normal), Buffer.from([255, 255, 255, 255])]));
    }
    const firstIndex = indexes.length;
    // The engine draws clockwise triangles as front faces.
    indexes.push(...(sign > 0 ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]));
    const mins = corner(0, 0);
    surfaces.push(Buffer.concat([ints(shader, box.fog ?? -1, 1, firstVert, 4, firstIndex, 6, lightmaps.length, 0, 0, LIGHTMAP, LIGHTMAP), floats(...mins, 1, 0, 0, 0, 1, 0, ...normal), ints(0, 0)]));
    lightmaps.push(lightmap);
  }

  const mins = [0, 1, 2].map((i) => Math.min(...boxes.map((b) => b.mins[i])));
  const maxs = [0, 1, 2].map((i) => Math.max(...boxes.map((b) => b.maxs[i])));
  const count = (n) => Array.from({ length: n }, (_, i) => i);

  // The light grid: one sample per 64 x 64 x 128 units of the world's bounds.
  const gridSize = [64, 64, 128];
  const gridMins = mins.map((m, i) => gridSize[i] * Math.ceil(m / gridSize[i]));
  const gridCounts = maxs.map((m, i) => (gridSize[i] * Math.floor(m / gridSize[i]) - gridMins[i]) / gridSize[i] + 1);
  const grid = Buffer.alloc(gridCounts[0] * gridCounts[1] * gridCounts[2] * 8);
  for (let i = 0; i < grid.length; i += 8) grid.set([90, 90, 90, 110, 110, 110, 0, 0], i);

  const lumps = Array(LUMPS).fill(Buffer.alloc(0));
  lumps[ENTITIES] = Buffer.from(entityText(entities), "latin1");
  lumps[SHADERS] = Buffer.concat(shaders.map((s) => Buffer.concat([fixed(s.name, 64), ints(s.surfaceFlags, s.contents)])));
  lumps[PLANES] = Buffer.concat(planes);
  lumps[NODES] = ints(0, -1, -1, ...mins, ...maxs);
  lumps[LEAFS] = ints(0, 0, ...mins, ...maxs, 0, surfaces.length, 0, brushes.length);
  lumps[LEAF_SURFACES] = ints(...count(surfaces.length));
  lumps[LEAF_BRUSHES] = ints(...count(brushes.length));
  lumps[MODELS] = Buffer.concat([floats(...mins, ...maxs), ints(0, surfaces.length, 0, brushes.length)]);
  lumps[BRUSHES] = Buffer.concat(brushes);
  lumps[BRUSH_SIDES] = Buffer.concat(sides);
  lumps[DRAW_VERTS] = Buffer.concat(verts);
  lumps[DRAW_INDEXES] = ints(...indexes);
  lumps[SURFACES] = Buffer.concat(surfaces);
  lumps[LIGHTMAPS] = Buffer.concat(lightmaps);
  lumps[LIGHTGRID] = grid;
  lumps[FOGS] = Buffer.concat(fogs.map((f, i) => Buffer.concat([fixed(f.shader, 64), ints(solid.length + i, TOP_SIDE)])));
  void VISIBILITY;

  const header = Buffer.alloc(8 + LUMPS * 8);
  header.write("IBSP", 0, "latin1");
  header.writeInt32LE(47, 4);
  let offset = header.length;
  const parts = [header];
  lumps.forEach((lump, i) => {
    header.writeInt32LE(offset, 8 + i * 8);
    header.writeInt32LE(lump.length, 12 + i * 8);
    const padded = Buffer.concat([lump, Buffer.alloc((4 - (lump.length % 4)) % 4)]);
    parts.push(padded);
    offset += padded.length;
  });
  return Buffer.concat(parts);
}

/** The six walls around an empty room, drawn on the inside only. */
export function room(mins, maxs, { floor, wall, ceiling, thickness = 16, ceilingFlags = 0 }) {
  const [x0, y0, z0] = mins;
  const [x1, y1, z1] = maxs;
  const t = thickness;
  return [
    { mins: [x0 - t, y0 - t, z0 - t], maxs: [x1 + t, y1 + t, z0], shader: floor, faces: ["+z"] },
    { mins: [x0 - t, y0 - t, z1], maxs: [x1 + t, y1 + t, z1 + t], shader: ceiling, faces: ["-z"], surfaceFlags: ceilingFlags },
    { mins: [x0 - t, y0, z0], maxs: [x0, y1, z1], shader: wall, faces: ["+x"] },
    { mins: [x1, y0, z0], maxs: [x1 + t, y1, z1], shader: wall, faces: ["-x"] },
    { mins: [x0, y0 - t, z0], maxs: [x1, y0, z1], shader: wall, faces: ["+y"] },
    { mins: [x0, y1, z0], maxs: [x1, y1 + t, z1], shader: wall, faces: ["-y"] },
  ];
}
