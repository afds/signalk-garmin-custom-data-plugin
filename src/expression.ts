// Copied unchanged from signalk-gnx-display-preset-plugin/src/expression.ts; keep the two in sync.
import { ExprNode } from './parser'

export function evaluate(
  node: ExprNode,
  getPathValue: (path: string) => unknown,
  previouslyActive?: boolean
): boolean {
  return ev(node, getPathValue, previouslyActive ? 1 : 0)
}

// sticky: +1 = hysteresis should help this subexpression stay true, -1 = stay false (under NOT), 0 = none.
// Without the flip, NOT(x BETWEEN(...)) would widen the band it negates and toggle every evaluation.
function ev(node: ExprNode, getPathValue: (path: string) => unknown, sticky: number): boolean {
  switch (node.kind) {
    case 'and':
      return ev(node.left, getPathValue, sticky) && ev(node.right, getPathValue, sticky)
    case 'or':
      return ev(node.left, getPathValue, sticky) || ev(node.right, getPathValue, sticky)
    case 'not':
      return !ev(node.child, getPathValue, -sticky)

    case 'true':
      return true
    case 'false':
      return false

    case 'eq': {
      const v = getPathValue(node.path)
      if (v === undefined || v === null) return false
      return v === node.value
    }
    case 'neq': {
      const v = getPathValue(node.path)
      if (v === undefined || v === null) return false
      return v !== node.value
    }

    case 'gt': {
      const v = getPathValue(node.path)
      if (typeof v !== 'number') return false
      return v > node.value
    }
    case 'lt': {
      const v = getPathValue(node.path)
      if (typeof v !== 'number') return false
      return v < node.value
    }
    case 'gte': {
      const v = getPathValue(node.path)
      if (typeof v !== 'number') return false
      return v >= node.value
    }
    case 'lte': {
      const v = getPathValue(node.path)
      if (typeof v !== 'number') return false
      return v <= node.value
    }

    case 'between': {
      const v = getPathValue(node.path)
      if (typeof v !== 'number') return false
      // Hysteresis widens the accepted range, but only while this preset is already active,
      // so the threshold to *enter* is strict and the threshold to *leave* is sticky.
      const h = (node.hysteresis ?? 0) * sticky
      return v >= node.min - h && v <= node.max + h
    }
    case 'outside': {
      const v = getPathValue(node.path)
      if (typeof v !== 'number') return false
      // Hysteresis narrows the inner "dead zone" while active, making "outside" sticky.
      const h = (node.hysteresis ?? 0) * sticky
      return v < node.min + h || v > node.max - h
    }

    default:
      return false
  }
}
