// The squares a station is built on. Sides are numbered north, east, south, west: 0 to 3.

export const DX = [0, 1, 0, -1];
export const DY = [-1, 0, 1, 0];
/** Is x, y one of these cells? */
export const has = (cells, x, y) => cells.some((c) => c[0] === x && c[1] === y);
