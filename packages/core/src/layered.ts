// Author: Mugdha Vairagade
// Layered override lookup: node > workflow > user > calibrated > default.

import type { LayeredTable, Resolved, Source } from "./types.js";

/**
 * Resolve a value from a layered table.
 *
 * - The `node` layer is keyed by node name (`nodeName`).
 * - Every other layer is keyed by the lookup key (`key`), e.g. a node type or a price key.
 *
 * The first layer (highest priority first) holding a defined value wins.
 * `Resolved.key` is always the lookup key passed in; `source` says which layer
 * matched (so a per-node override is recognisable by `source === "node"`).
 */
export function resolveLayered<T>(
  table: LayeredTable<T>,
  nodeName: string,
  key: string,
): Resolved<T> | undefined {
  const layers: Array<[Source, Partial<Record<string, T>> | undefined, string]> = [
    ["node", table.node, nodeName],
    ["workflow", table.workflow, key],
    ["user", table.user, key],
    ["calibrated", table.calibrated, key],
    ["default", table.default, key],
  ];
  for (const [source, layer, lookup] of layers) {
    if (!layer || !Object.prototype.hasOwnProperty.call(layer, lookup)) continue;
    const value = layer[lookup];
    if (value !== undefined) return { value, source, key };
  }
  return undefined;
}
