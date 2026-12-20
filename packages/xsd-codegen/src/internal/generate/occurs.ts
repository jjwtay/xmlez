/** How often a particle occurs, and how occurrences multiply when particles nest. */

export interface Occurs {
  readonly min: number;
  readonly max: number;
}

export function occursOf(particle: {
  readonly minOccurs?: number;
  readonly maxOccurs?: number | "unbounded";
}): Occurs {
  return {
    min: particle.minOccurs ?? 1,
    max: particle.maxOccurs === "unbounded" ? Number.POSITIVE_INFINITY : (particle.maxOccurs ?? 1),
  };
}

export function times(outer: Occurs, inner: Occurs): Occurs {
  return { min: outer.min * inner.min, max: outer.max * inner.max };
}
