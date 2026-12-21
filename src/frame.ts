// Garmin custom data, PGN 126720.

export const FORMATS = [
  'number', 'distance', 'speed', 'angle', 'bearing', 'percent',
  'temperature', 'pressure', 'voltage', 'duration',
] as const
export type Format = typeof FORMATS[number]

const FLOAT = 0x03, UVARINT = 0x05, ZIGZAG = 0x06
const deg = (rad: number) => rad * 180 / Math.PI

// format -> [display-format code, value encoding, SI value -> value on the wire]
const CODES: Record<Format, [number, number, (v: number) => number]> = {
  number: [0x03, FLOAT, v => v],
  distance: [0x0a, FLOAT, v => v], // m
  speed: [0x0c, FLOAT, v => v], // m/s
  angle: [0x08, ZIGZAG, v => { const d = Math.round(deg(v)) % 360; return d > 180 ? d - 360 : d < -180 ? d + 360 : d }], // keeps -180
  bearing: [0x07, UVARINT, v => ((Math.round(deg(v)) % 360) + 360) % 360],
  percent: [0x11, UVARINT, v => v * 100], // SK ratio 0..1
  temperature: [0x09, FLOAT, v => v - 273.15], // °C, unscaled
  pressure: [0x0d, FLOAT, v => v], // Pa
  voltage: [0x10, FLOAT, v => v],
  duration: [0x15, UVARINT, v => Math.round(v) % 86400], // s >= 0 only; negatives handled in encodeFrame
}

const BY_UNITS: Record<string, Format> = {
  m: 'distance', 'm/s': 'speed', rad: 'angle', K: 'temperature',
  Pa: 'pressure', V: 'voltage', ratio: 'percent', s: 'duration',
}

export function formatFor(units: string | undefined): Format {
  return (units && BY_UNITS[units]) || 'number'
}

// protobuf-style: 7 bits per byte, LSB group first; uint32 always fits in 5 bytes
export function varint(n: number): number[] {
  n = n >>> 0
  const out: number[] = []
  while (n >= 0x80) { out.push((n & 0x7f) | 0x80); n >>>= 7 }
  out.push(n)
  return out
}

export function makeLabel(text: string): number[] {
  const bytes = [...text.toUpperCase().slice(0, 10)].map(c => c.charCodeAt(0) < 0x80 ? c.charCodeAt(0) : 0x3f)
  return [...bytes, ...Array(10 - bytes.length).fill(0)]
}

export function encodeFrame(slot: number, value: number, format: Format, label: string | null): number[] {
  let [fmt, enc, toWire] = CODES[format]
  // a negative duration goes out as unitless float -m.ss, e.g. -2:30 -> -2.30
  if (format === 'duration' && Math.round(value) < 0) {
    const n = Math.round(-value)
    ;[fmt, enc, toWire] = [0x03, FLOAT, () => -(Math.floor(n / 60) + (n % 60) / 100)]
  }
  // percent is unsigned on the wire, so a negative goes out as a unitless float (no % sign)
  // shortcut: unitless because a signed percent encoding is unknown, change it if a bus capture shows one
  if (format === 'percent' && Math.round(value * 100) < 0) [fmt, enc, toWire] = [0x03, FLOAT, v => Math.round(v * 100)]
  const v = toWire(value)
  let val: number[]
  if (enc === FLOAT) {
    const b = Buffer.alloc(4)
    b.writeFloatLE(v)
    val = [...b]
  } else if (enc === UVARINT) {
    val = varint(Math.round(Math.abs(v)))
  } else {
    const n = Math.round(v)
    val = varint((n << 1) ^ (n >> 31))
  }
  const period = varint(0) // damping ms when damped; meaning on display unknown
  const frame = [
    0xe5, 0x98, 0x9c, 0x17, 0x02, 0x02, label === null ? 0x04 : 0x05, 0x01,
    slot, 0x0a + val.length, enc, val.length, ...val,
    0x10 + period.length, ...period,
    0x19, fmt,
  ]
  if (label !== null) frame.push(0x27, 0x0a, ...makeLabel(label))
  return frame
}

// Actisense string; every canboatjs gateway parses it and fast-packets 126720. src is replaced by the gateway.
export function toActisense(frame: number[], prio = 7): string {
  const hex = frame.map(b => b.toString(16).padStart(2, '0')).join(',')
  return `${new Date().toISOString()},${prio},126720,0,255,${frame.length},${hex}`
}
