import { encodeFrame, formatFor, toActisense, Format, FORMATS } from './frame'

interface Item { path: string; label?: string; format?: Format | 'auto' }
interface Slot { slot: number; rotateSeconds?: number; items: Item[] }
interface Options { updateInterval?: number; slots?: Slot[] }

const LABEL_REFRESH_MS = 10000 // displays powered up later get the label
const FORCE_RESEND_MS = 5000 // an unchanged value is resent every 5 s

function rotationMs(rotateSeconds?: number) {
  return (rotateSeconds || 10) * 1000
}

// Which of the items that currently have a value is showing now. Wall-clock time keeps slots
// with the same rotateSeconds and item count in step, so they act as a group.
export function currentItem<T>(available: T[], rotateSeconds: number | undefined, now: number): T | undefined {
  return available[Math.floor(now / rotationMs(rotateSeconds)) % available.length]
}

const DEFAULT_SLOTS: Slot[] = [
  {
    slot: 0, rotateSeconds: 10, items: [
      { path: 'navigation.racing.distanceStartline', label: 'DIST LINE' },
      { path: 'navigation.racing.timeToBurn', label: 'TIME BURN' },
    ],
  },
  { slot: 1, items: [{ path: 'performance.polarSpeedRatio', label: 'POLAR %' }] },
  { slot: 2, items: [{ path: 'performance.targetSpeed', label: 'TARG BSP' }] },
  { slot: 3, items: [{ path: 'performance.targetAngle', label: 'TARG TWA' }] },
  { slot: 4, items: [{ path: 'navigation.racing.stbLineBias', label: 'LINE BIAS' }] },
]

export default function (app: any) {
  let timer: ReturnType<typeof setInterval> | undefined
  let state = new Map<number, { label: string; labelAt: number; key: string; sentAt: number }>()

  function tick(slots: Slot[]) {
    const now = Date.now()
    for (const s of slots) {
      const available = s.items
        .map(item => ({ item, node: app.getSelfPath(item.path) }))
        .filter(({ node }) => typeof node?.value === 'number' && Number.isFinite(node.value))
      const current = currentItem(available, s.rotateSeconds, now)
      if (!current) continue
      const { item, node } = current
      const value: number = node.value
      // live meta first: getMetadata may not know units that other plugins publish for non-schema paths
      const format = item.format && item.format !== 'auto'
        ? item.format
        : formatFor(node.meta?.units ?? app.getMetadata?.('vessels.self.' + item.path)?.units)
      const label = item.label || item.path.split('.').pop()!
      const st = state.get(s.slot)
      const key = encodeFrame(s.slot, value, format, null).join()
      const withLabel = !st || label !== st.label || now - st.labelAt >= LABEL_REFRESH_MS
      if (st && !withLabel && key === st.key && now - st.sentAt < FORCE_RESEND_MS) continue
      app.emit('nmea2000out', toActisense(encodeFrame(s.slot, value, format, withLabel ? label : null)))
      state.set(s.slot, { label, labelAt: withLabel ? now : st!.labelAt, key, sentAt: now })
    }
  }

  return {
    id: 'signalk-garmin-custom-data',
    name: 'Garmin Custom Data',
    description: 'Sends Signal K paths to Garmin custom data fields (PGN 126720)',

    schema: {
      type: 'object',
      properties: {
        updateInterval: {
          type: 'number', title: 'Update interval (ms)', default: 1000, minimum: 500,
          description: 'How often slots are checked, capped at the shortest rotation period. Garmin displays update at most 5 Hz. Unchanged values are resent every 5 s.',
        },
        slots: {
          type: 'array', title: 'Slots', default: DEFAULT_SLOTS,
          items: {
            type: 'object', required: ['slot', 'items'],
            properties: {
              slot: { type: 'integer', title: 'Garmin custom data slot (0-18)', minimum: 0, maximum: 18 },
              rotateSeconds: {
                type: 'number', title: 'Rotate every (s)', default: 10, minimum: 1,
                description: 'Only used with more than one item. Items whose path has no value are skipped. Slots with the same period and item count rotate together.',
              },
              items: {
                type: 'array', title: 'Items (one = fixed, several = alternate)', minItems: 1,
                items: {
                  type: 'object', required: ['path'],
                  properties: {
                    path: { type: 'string', title: 'Signal K path (vessels.self)' },
                    label: { type: 'string', title: 'Label (max 10 chars, defaults to last path segment)', maxLength: 10 },
                    format: {
                      type: 'string', title: 'Format', default: 'auto', enum: ['auto', ...FORMATS],
                      description: 'auto picks from the path units: m, m/s, rad (signed angle), K, Pa, V, ratio (percent), s (duration). Use "bearing" for 0-360° rad paths.',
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
      const bad = slots.flatMap(s => s.items).find(i =>
        typeof i?.path !== 'string' || !i.path || (i.format !== undefined && i.format !== 'auto' && !FORMATS.includes(i.format)))
      if (bad) return app.setPluginError(`Invalid item ${JSON.stringify(bad)}: needs a path and a format of auto, ${FORMATS.join(', ')}`)
      let interval = props.updateInterval ?? 1000
      for (const slot of slots) {
        if (slot.items.length > 1) interval = Math.min(interval, rotationMs(slot.rotateSeconds))
      }
      state = new Map()
      timer = setInterval(() => {
        try { tick(slots) } catch (e: any) { app.setPluginError(`Send failed: ${e?.message ?? e}`) }
      }, Math.max(500, interval))
      app.setPluginStatus(`Sending ${slots.length} slot(s): ${slots.map(s => s.slot).join(', ')}`)
    },

    stop() {
      clearInterval(timer)
      timer = undefined
    },
  }
}
