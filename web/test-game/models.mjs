// Stand-in player model: a box on one bone, with every tag the game asks for. Formats: MDX (skeleton) and MDM
// (mesh) from src/qcommon/qfiles.h.

const ints = (...v) => Buffer.from(Int32Array.from(v).buffer);
const floats = (...v) => Buffer.from(Float32Array.from(v).buffer);
const fixed = (text, size = 64) => {
  const b = Buffer.alloc(size);
  b.write(text, 0, "latin1");
  return b;
};

const MINS = [-15, -15, -24];
const MAXS = [15, 15, 40];

/** One bone that does not move, in `frames` equal frames. */
export function makeMdx(name, frames = 4) {
  const frame = Buffer.concat([floats(...MINS, ...MAXS, 0, 0, 8, 48, 0, 0, 0), Buffer.alloc(12)]);
  const bones = Buffer.concat([fixed("origin"), ints(-1), floats(0, 0), ints(0)]);
  const header = 4 + 4 + 64 + 6 * 4;
  const framesAt = header;
  const bonesAt = framesAt + frame.length * frames;
  return Buffer.concat([Buffer.from("MDXW"), ints(2), fixed(name), ints(frames, 1, framesAt, bonesAt, 0, bonesAt + bones.length), ...Array(frames).fill(frame), bones]);
}

const TAGS = {
  tag_head: [0, 0, 32], tag_torso: [0, 0, 10], tag_chest: [0, 0, 20], tag_back: [-8, 0, 20], tag_weapon: [12, -8, 14], tag_weapon2: [12, 8, 14],
  tag_ubelt: [0, 0, 5], tag_lbelt: [0, 0, 5], tag_bright: [0, -8, 5], tag_bleft: [0, 8, 5], tag_belt: [0, 0, 5],
  tag_footleft: [0, 6, -24], tag_footright: [0, -6, -24], tag_armleft: [0, 12, 18], tag_armright: [0, -12, 18],
  tag_legleft: [0, 6, -10], tag_legright: [0, -6, -10], tag_mouth: [8, 0, 30], tag_foot_l: [0, 6, -24], tag_foot_r: [0, -6, -24],
};

export function makeMdm(name, shader) {
  const verts = [];
  const triangles = [];
  for (let axis = 0; axis < 3; axis++)
    for (const sign of [-1, 1]) {
      const u = (axis + 1) % 3;
      const v = (axis + 2) % 3;
      const first = verts.length;
      const normal = [0, 0, 0];
      normal[axis] = sign;
      for (const [s, t] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
        const p = [0, 0, 0];
        p[axis] = sign > 0 ? MAXS[axis] : MINS[axis];
        p[u] = s ? MAXS[u] : MINS[u];
        p[v] = t ? MAXS[v] : MINS[v];
        // normal, texture coordinates, one weight on bone 0
        verts.push(Buffer.concat([floats(...normal, s, 1 - t), ints(1, 0), floats(1, ...p)]));
      }
      triangles.push(...(sign > 0 ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]).map((i) => first + i));
    }
  const header = 4 + 4 + 64 + 2 * 4 + 5 * 4;

  const vertData = Buffer.concat(verts);
  const triData = ints(...triangles);
  const collapse = ints(...verts.map((_, i) => i));
  const surfaceHeader = 4 + 64 + 64 + 11 * 4;
  const vertsAt = surfaceHeader;
  const trianglesAt = vertsAt + vertData.length;
  const collapseAt = trianglesAt + triData.length;
  const bonesAt = collapseAt + collapse.length;
  const surfaceEnd = bonesAt + 4;
  const surface = Buffer.concat([
    ints(0), fixed("body"), fixed(shader), ints(0, verts.length, -header, verts.length, vertsAt, triangles.length / 3, trianglesAt, collapseAt, 1, bonesAt, surfaceEnd),
    vertData, triData, collapse, ints(0),
  ]);

  const tagHeader = 64 + 36 + 4 + 12 + 3 * 4;
  const tags = Object.entries(TAGS).map(([tag, offset]) =>
    Buffer.concat([fixed(tag), floats(1, 0, 0, 0, 1, 0, 0, 0, 1), ints(0), floats(...offset), ints(1, tagHeader, tagHeader + 4), ints(0)]),
  );
  const tagData = Buffer.concat(tags);
  const surfacesAt = header;
  const tagsAt = surfacesAt + surface.length;
  return Buffer.concat([Buffer.from("MDMW"), ints(3), fixed(name), floats(1, 0), ints(1, surfacesAt, tags.length, tagsAt, tagsAt + tagData.length), surface, tagData]);
}
