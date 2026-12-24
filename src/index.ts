import { encodeFrame, formatFor, toActisense, Format, FORMATS } from './frame'
import { parseExpression, extractPaths, ExprNode } from './parser'
import { evaluate } from './expression'
import { KNOWN } from './labels'

interface Item { path: string; label?: string; format?: Format | 'auto'; signOf?: string; scale?: number; staleSeconds?: number; when?: string }
interface Compiled extends Item { cond?: ExprNode; condPaths: string[] }
interface Slot<I = Item> { slot: number; rotateSeconds?: number; items: I[] }
interface Options { updateInterval?: number; staleSeconds?: number; slots?: Slot[] }

const LABEL_REFRESH_MS = 10000 // displays powered up later get the label
const FORCE_RESEND_MS = 5000 // an unchanged value is resent every 5 s
// 19 slots x 20 ms = 380 ms, under the 500 ms minimum tick, so one tick's sends finish before the next
const SLOT_SPACING_MS = 20 // a labelled frame is 5 CAN frames; spacing slots avoids bursts of ~100 frames

function rotationMs(rotateSeconds?: number) {
  return (rotateSeconds || 10) * 1000
}

// Which of the items that currently have a value is showing now. Wall-clock time keeps slots
// with the same rotateSeconds and item count in step, so they act as a group.
export function currentItem<T>(available: T[], rotateSeconds: number | undefined, now: number): T | undefined {
  return available[Math.floor(now / rotationMs(rotateSeconds)) % available.length]
}

// Each slot shows start-line data before the start and race data otherwise. timeToStart (racer or
// Garmin race timer) stays > 0 while a countdown is paused; without a timer or start line the slot shows race data.
const PRE_START = 'navigation.racing.timeToStart > 0'
const DEFAULT_SLOTS: Slot[] = [
  {
    slot: 0, items: [
      { path: 'navigation.racing.distanceStartline', when: PRE_START },
      { path: 'performance.polarSpeedRatio' },
    ],
  },
  {
    slot: 1, items: [
      { path: 'navigation.racing.timeToBurn', when: PRE_START },
      { path: 'performance.targetSpeed' },
    ],
  },
  {
    slot: 2, items: [
      { path: 'navigation.racing.stbLineBias', when: PRE_START },
      { path: 'performance.targetAngle', signOf: 'environment.wind.angleApparent' },
    ],
  },
]

export default function (app: any) {
  let timer: ReturnType<typeof setInterval> | undefined
  let state = new Map<number, { label: string; labelAt: number; key: string; sentAt: number }>()
  let pending: ReturnType<typeof setTimeout>[] = []
  // conditional items whose condition was true on the last tick, for hysteresis. Tracked per item, not
  // "item shown", so one tick with a stale value does not reset the band.
  let active = new Set<Compiled>()

  // A value whose source stopped updating is not sent, so the display can time the field out.
  // Nodes without a timestamp count as fresh; a malformed timestamp counts as stale.
  function fresh(node: any, now: number, staleMs: number) {
    if (typeof node?.value !== 'number' || !Number.isFinite(node.value)) return false
    if (!(staleMs > 0) || !node.timestamp) return true
    const t = Date.parse(node.timestamp)
    return Number.isFinite(t) && now - t <= staleMs
  }

  // A condition with any input missing is not eligible: the evaluator would make NOT(missing == x) true.
  // Condition inputs are not checked for staleness: state paths like navigation.racing.status rarely update.
  function matches(item: Compiled) {
    if (!item.cond || item.condPaths.some(p => app.getSelfPath(p)?.value == null)) return false
    return evaluate(item.cond, p => app.getSelfPath(p)?.value, active.has(item))
  }

  // interval: resends happen on the last tick before a deadline, so they are never later than 5 s / 10 s
  function tick(slots: Slot<Compiled>[], staleMs: number, interval: number) {
    const now = Date.now()
    const frames: string[] = []
    pending = [] // the last tick's sends have all fired by now, see SLOT_SPACING_MS
    for (const s of slots) {
      for (const item of s.items) {
        if (matches(item)) active.add(item)
        else active.delete(item)
      }
      // usable = fresh value, and a fresh sign reference if it has one (else it could show the wrong tack)
      const usable = s.items
        .map(item => {
          const ms = (item.staleSeconds ?? staleMs / 1000) * 1000
          return { item, node: app.getSelfPath(item.path), ref: item.signOf ? app.getSelfPath(item.signOf) : undefined, ms }
        })
        .filter(({ item, node, ref, ms }) => fresh(node, now, ms) && (!item.signOf || fresh(ref, now, ms)))
      // first matching conditional item wins, in config order; otherwise rotate the unconditional ones
      const current = usable.find(u => active.has(u.item)) ??
        currentItem(usable.filter(u => !u.item.cond), s.rotateSeconds, now)
      if (!current) {
        state.delete(s.slot) // so the label goes out at once when data comes back
        continue
      }
      const { item, node, ref } = current
      let value: number = node.value
      // e.g. target TWA takes the sign of the apparent wind, so it shows on the current tack
      if (ref) value = ref.value < 0 ? -Math.abs(value) : Math.abs(value)
      // e.g. 0.001 to show metres as km when the value would not fit the display
      if (item.scale !== undefined) value *= item.scale
      // live meta first: getMetadata may not know units that other plugins publish for non-schema paths
      const known = KNOWN[item.path]
      const format = item.format && item.format !== 'auto'
        ? item.format
        : known?.format ?? formatFor(node.meta?.units ?? app.getMetadata?.('vessels.self.' + item.path)?.units)
      const label = item.label || known?.label || item.path.split('.').pop()!
      const st = state.get(s.slot)
      const key = encodeFrame(s.slot, value, format, null).join()
      const withLabel = !st || label !== st.label || now - st.labelAt + interval > LABEL_REFRESH_MS
      if (st && !withLabel && key === st.key && now - st.sentAt + interval <= FORCE_RESEND_MS) continue
      frames.push(toActisense(encodeFrame(s.slot, value, format, withLabel ? label : null)))
      state.set(s.slot, { label, labelAt: withLabel ? now : st!.labelAt, key, sentAt: now })
    }
    frames.forEach((frame, i) => {
      if (i === 0) app.emit('nmea2000out', frame)
      else pending.push(setTimeout(() => app.emit('nmea2000out', frame), i * SLOT_SPACING_MS))
    })
  }

  return {
    id: 'signalk-garmin-custom-data',
    name: 'Garmin Custom Data',
    description: 'Sends Signal K paths to Garmin custom data fields (PGN 126720)',

    schema: {
      type: 'object',
      properties: {
        updateInterval: {
          type: 'number', title: 'Update interval (ms)', default: 1000, minimum: 500, maximum: 5000,
          description: 'How often slots are checked, capped at the shortest rotation period. Garmin displays update at most 5 Hz. Unchanged values are resent every 5 s.',
        },
        staleSeconds: {
          type: 'number', title: 'Stop sending a value not updated for (s)', default: 10, minimum: 0,
          description: 'Lets the display time the field out when its source stops. 0 = always send the last value.',
        },
        slots: {
          // No schema `default`: the admin form merges it into saved config by index, which brought back
          // deleted fields (e.g. `when`). The defaults apply in start() while slots was never saved.
          type: 'array', title: 'Slots',
          items: {
            type: 'object', required: ['slot', 'items'],
            properties: {
              slot: { type: 'integer', title: 'Garmin custom data slot (0-18)', minimum: 0, maximum: 18 },
              rotateSeconds: {
                type: 'number', title: 'Rotate every (s)', default: 10, minimum: 1,
                description: 'Only used with more than one item without a condition. Items whose path has no fresh value are skipped. Slots with the same period and number of items with values rotate together.',
              },
              items: {
                type: 'array', title: 'Items (one = fixed, several = alternate)', minItems: 1,
                items: {
                  type: 'object', required: ['path'],
                  properties: {
                    path: { type: 'string', title: 'Signal K path (vessels.self)' },
                    label: {
                      type: 'string', title: 'Label (optional, max 10 chars)', maxLength: 10,
                      description: 'Defaults to the name listed in LABELS.md for known paths, else the last path segment. Over 8 characters may not fit every display.',
                    },
                    format: {
                      type: 'string', title: 'Format', default: 'auto', enum: ['auto', ...FORMATS],
                      description: 'auto uses the format listed in LABELS.md for known paths (e.g. bearing for TWD, HDG, COG), else the path units: m, m/s, rad (signed angle), K, Pa, V, ratio (percent), s (duration). Use "bearing" for other 0-360° rad paths.',
                    },
                    signOf: {
                      type: 'string', title: 'Take the sign from path (optional)',
                      description: 'Sends the value with the sign of this path, e.g. target TWA with environment.wind.angleApparent so it shows on the current tack. The item is skipped while this path has no fresh value.',
                    },
                    scale: {
                      type: 'number', title: 'Multiply value by (optional)',
                      description: 'For values too big for the display field (it shows 9999 instead). Applied to the Signal K value (SI units) before sending, so 0.001 turns metres into km. Put the unit in the label. Meant for number, distance, speed, pressure and voltage; not for angles or percent.',
                    },
                    staleSeconds: {
                      type: 'number', title: 'Stale after (s, optional)', minimum: 0,
                      description: 'Overrides the global setting for this item. 0 = always send the last value.',
                    },
                    when: {
                      type: 'string', title: 'Show when (optional condition)',
                      description: "Shown instead of the rotation while true; the first matching item wins. Operators: == != > < >= <= BETWEEN(min, max [, hysteresis]) OUTSIDE(...), AND OR NOT ( ), 'deg' converts degrees. A condition whose paths have no value is false. Example: navigation.racing.status == 'countdown'",
                    },
                  },
                },
              },
            },
          },
        },
      },
    },

    start(props: Options) {
      const slots = (props.slots ?? DEFAULT_SLOTS).filter(s => s.items?.length)
      const dup = slots.map(s => s.slot).find((n, i, a) => a.indexOf(n) !== i)
      if (dup !== undefined) return app.setPluginError(`Slot ${dup} is configured more than once`)
      // the admin UI enforces these, hand-edited JSON does not; a throw in the timer would kill the server
      const badSlot = slots.find(s => !Number.isInteger(s.slot) || s.slot < 0 || s.slot > 18)
      if (badSlot) return app.setPluginError(`Slot ${badSlot.slot} must be an integer from 0 to 18`)
      const seconds = (v: unknown, min: number) => typeof v === 'number' && Number.isFinite(v) && v >= min
      const badRotate = slots.find(s => s.rotateSeconds !== undefined && !seconds(s.rotateSeconds, 1))
      if (badRotate) return app.setPluginError(`Slot ${badRotate.slot}: rotateSeconds must be a number >= 1`)
      for (const [key, min] of [['updateInterval', 500], ['staleSeconds', 0]] as const) {
        if (props[key] !== undefined && !seconds(props[key], min)) return app.setPluginError(`${key} must be a number >= ${min}`)
      }
      const bad = slots.flatMap(s => s.items).find(i =>
        typeof i?.path !== 'string' || !i.path || (i.signOf !== undefined && typeof i.signOf !== 'string') || (i.format !== undefined && i.format !== 'auto' && !FORMATS.includes(i.format)) ||
        (i.scale !== undefined && !(typeof i.scale === 'number' && Number.isFinite(i.scale))) || (i.staleSeconds !== undefined && !seconds(i.staleSeconds, 0)) || (i.when !== undefined && typeof i.when !== 'string'))
      if (bad) return app.setPluginError(`Invalid item ${JSON.stringify(bad)}: needs a path; format must be auto, ${FORMATS.join(', ')}; signOf and when must be text; scale a number; staleSeconds a number >= 0`)
      const compiled: Slot<Compiled>[] = []
      for (const s of slots) {
        const items: Compiled[] = []
        for (const [n, i] of s.items.entries()) {
          if (!i.when?.trim()) { items.push({ ...i, condPaths: [] }); continue }
          try {
            const cond = parseExpression(i.when)
            items.push({ ...i, cond, condPaths: extractPaths(cond) })
          } catch (e: any) {
            return app.setPluginError(`Slot ${s.slot} item ${n + 1} condition: ${e?.message ?? e}`)
          }
        }
        compiled.push({ ...s, items })
      }
      let interval = Math.min(5000, props.updateInterval ?? 1000) // longer would break the 5 s resend
      for (const slot of slots) {
        if (slot.items.length > 1) interval = Math.min(interval, rotationMs(slot.rotateSeconds))
      }
      const staleMs = (props.staleSeconds ?? 10) * 1000
      interval = Math.max(500, interval)
      state = new Map()
      active = new Set()
      timer = setInterval(() => {
        try { tick(compiled, staleMs, interval) } catch (e: any) { app.setPluginError(`Send failed: ${e?.message ?? e}`) }
      }, interval)
      app.setPluginStatus(`Sending ${slots.length} slot(s): ${slots.map(s => s.slot).join(', ')}`)
    },

    stop() {
      clearInterval(timer)
      timer = undefined
      pending.forEach(clearTimeout)
      pending = []
    },
  }
}
