const { expect } = require('chai')
const EventEmitter = require('events')
const { encodeFrame, varint, formatFor, toActisense } = require('../dist/frame')
const plugin = require('../dist/').default
const { currentItem } = require('../dist/')

const hex = a => a.map(b => b.toString(16).padStart(2, '0')).join(' ')

describe('frame', () => {
  it('varint', () => {
    expect(varint(0)).to.eql([0])
    expect(varint(127)).to.eql([0x7f])
    expect(varint(300)).to.eql([0xac, 0x02])
    expect(varint(0xffffffff)).to.have.length(5)
  })

  it('speed with label, frame layout', () => {
    const f = encodeFrame(3, 5, 'speed', 'targ bsp')
    expect(hex(f.slice(0, 12))).to.equal('e5 98 9c 17 02 02 05 01 03 0e 03 04')
    expect(Buffer.from(f.slice(12, 16)).readFloatLE()).to.equal(5)
    expect(hex(f.slice(16))).to.equal('11 00 19 0c 27 0a 54 41 52 47 20 42 53 50 00 00')
    expect(f).to.have.length(12 + 4 + 2 + 2 + 12)
  })

  it('value only: byte 6 = 04, no label', () => {
    const f = encodeFrame(0, 1, 'distance', null)
    expect(f[6]).to.equal(4)
    expect(f).to.have.length(20)
    expect(f[19]).to.equal(0x0a)
  })

  it('signed angle is zigzag degrees normalised to ±180', () => {
    const f = encodeFrame(0, -Math.PI / 4, 'angle', null) // -45 -> zigzag 89
    expect(hex(f.slice(9, 13))).to.equal('0b 06 01 59')
    expect(encodeFrame(0, (190 * Math.PI) / 180, 'angle', null).slice(11, 14)).to.eql([2, 0xd3, 0x02]) // -170 -> zigzag 339
  })

  it('bearing and percent are rounded uvarints', () => {
    expect(encodeFrame(0, (359.6 * Math.PI) / 180, 'bearing', null).slice(10, 13)).to.eql([5, 1, 0])
    expect(encodeFrame(0, 0.953, 'percent', null).slice(10, 13)).to.eql([5, 1, 95])
  })

  it('negative percent keeps its sign as a unitless float', () => {
    const f = encodeFrame(0, -0.12, 'percent', null)
    expect(f[10]).to.equal(3)
    expect(Buffer.from(f.slice(12, 16)).readFloatLE()).to.equal(-12)
    expect(f[19]).to.equal(0x03)
  })

  it('duration: seconds uvarint, negative as float -m.ss', () => {
    expect(encodeFrame(0, 300.4, 'duration', null).slice(10, 14)).to.eql([5, 2, 0xac, 0x02])
    const neg = encodeFrame(0, -150, 'duration', null)
    expect(neg[10]).to.equal(3)
    expect(Buffer.from(neg.slice(12, 16)).readFloatLE()).to.be.closeTo(-2.3, 1e-6)
    expect(neg[19]).to.equal(0x03)
  })

  it('formatFor units', () => {
    expect(formatFor('m/s')).to.equal('speed')
    expect(formatFor('ratio')).to.equal('percent')
    expect(formatFor(undefined)).to.equal('number')
  })

  it('actisense string', () => {
    expect(toActisense([0xe5, 0x98]).split(',').slice(1)).to.eql(['7', '126720', '0', '255', '2', 'e5', '98'])
  })
})

describe('plugin', () => {
  it('shows both items when polling is configured slower than rotation', () => {
    const { timers } = require('node:test').mock
    const sent = []
    const p = plugin({
      getSelfPath: () => ({ value: 1 }),
      emit: (_, frame) => sent.push(frame),
      setPluginStatus: () => {},
    })
    timers.enable({ apis: ['Date', 'setInterval'], now: 0 })
    try {
      p.start({ updateInterval: 2000, slots: [{ slot: 0, rotateSeconds: 1, items: [{ path: 'a' }, { path: 'b' }] }] })
      timers.tick(1000)
      timers.tick(1000)
      expect(sent).to.have.length(2)
      expect(sent[0]).not.to.equal(sent[1])
    } finally {
      p.stop()
      timers.reset()
    }
  })

  it('scale multiplies the value before it is sent; a non-number is rejected', () => {
    const { timers } = require('node:test').mock
    const sent = []
    const errors = []
    const p = plugin({ getSelfPath: () => ({ value: 48829.89 }), emit: (_, f) => sent.push(f), setPluginStatus: () => {}, setPluginError: e => errors.push(e) })
    timers.enable({ apis: ['Date', 'setInterval', 'setTimeout'], now: 1e12 })
    try {
      p.start({ slots: [{ slot: 0, items: [{ path: 'x', format: 'number', scale: 0.001 }] }] })
      timers.tick(1000)
      const b = sent[0].split(',').slice(6).map(h => parseInt(h, 16))
      expect(Buffer.from(b.slice(12, 16)).readFloatLE()).to.be.closeTo(48.82989, 1e-4)
      p.stop()
      p.start({ slots: [{ slot: 0, items: [{ path: 'x', scale: '0.001' }] }] })
      expect(errors[0]).to.match(/Invalid item/)
    } finally {
      p.stop()
      timers.reset()
    }
  })

  it('skips stale values, signs from another path, spaces slots apart', () => {
    const { timers } = require('node:test').mock
    const sent = []
    const now = 1e12
    const nodes = {
      fresh: { value: 1, timestamp: new Date(now - 1000).toISOString() },
      stale: { value: 2, timestamp: new Date(now - 11000).toISOString() },
      twa: { value: 0.7 },
      awa: { value: -0.5 },
    }
    const p = plugin({ getSelfPath: path => nodes[path], emit: (_, f) => sent.push(f), setPluginStatus: () => {} })
    timers.enable({ apis: ['Date', 'setInterval', 'setTimeout'], now })
    try {
      p.start({ slots: [
        { slot: 0, items: [{ path: 'stale' }] },
        { slot: 1, items: [{ path: 'fresh' }] },
        { slot: 3, items: [{ path: 'twa', format: 'angle', signOf: 'awa' }] },
      ] })
      timers.tick(1000)
      expect(sent).to.have.length(1) // slot 1 now, slot 3 20 ms later, stale slot 0 never
      timers.tick(20)
      expect(sent).to.have.length(2)
      const bytes = f => f.split(',').slice(6)
      expect(bytes(sent[0])[8]).to.equal('01')
      expect(bytes(sent[1])[8]).to.equal('03')
      expect(bytes(sent[1]).slice(10, 13)).to.eql(['06', '01', '4f']) // -40 deg -> zigzag 79
    } finally {
      p.stop()
      timers.reset()
    }
  })

  it('when: first matching condition wins, else rotation; missing inputs never match; signOf without ref skips', () => {
    const { timers } = require('node:test').mock
    const sent = []
    const nodes = { status: { value: 'countdown' }, dist: { value: 100 }, polar: { value: 0.9 }, twa: { value: 0.7 } }
    const p = plugin({ getSelfPath: path => nodes[path], emit: (_, f) => sent.push(f.split(',').slice(6)), setPluginStatus: () => {} })
    const label = f => Buffer.from(f.slice(-10).map(h => parseInt(h, 16))).toString().replace(/\0+$/, '')
    timers.enable({ apis: ['Date', 'setInterval', 'setTimeout'], now: 0 })
    try {
      p.start({ slots: [
        { slot: 0, items: [
          { path: 'dist', label: 'DIST', when: "status == 'countdown'" },
          { path: 'dist', label: 'NOTMISS', when: "NOT(missing == 1)" },
          { path: 'polar', label: 'POLAR' },
        ] },
        { slot: 1, items: [{ path: 'twa', format: 'angle', signOf: 'awa' }] }, // awa missing -> nothing sent
      ] })
      timers.tick(1000)
      expect(sent.map(label)).to.eql(['DIST'])
      nodes.status.value = 'racing'
      timers.tick(1000)
      expect(sent.map(label)).to.eql(['DIST', 'POLAR']) // NOT(missing == 1) must not match
    } finally {
      p.stop()
      timers.reset()
    }
  })

  it('per-item staleSeconds, malformed timestamp is stale, relabels after a gap', () => {
    const { timers } = require('node:test').mock
    const sent = []
    const now = 1e12
    const nodes = {
      old: { value: 1, timestamp: new Date(now - 60000).toISOString() },
      bad: { value: 2, timestamp: 'garbage' },
      gap: { value: 3 },
    }
    const p = plugin({ getSelfPath: path => nodes[path], emit: (_, f) => sent.push(f.split(',').slice(6)), setPluginStatus: () => {} })
    timers.enable({ apis: ['Date', 'setInterval', 'setTimeout'], now })
    try {
      p.start({ slots: [
        { slot: 0, items: [{ path: 'old', staleSeconds: 0 }] },
        { slot: 1, items: [{ path: 'bad' }] },
        { slot: 2, items: [{ path: 'gap' }] },
      ] })
      timers.tick(1000)
      expect(sent.map(f => f[8])).to.eql(['00'])
      timers.tick(20)
      expect(sent.map(f => f[8])).to.eql(['00', '02']) // 'bad' never sent
      delete nodes.gap
      timers.tick(1000)
      nodes.gap = { value: 3 }
      timers.tick(1000)
      const back = sent.filter(f => f[8] === '02').pop()
      expect(back[6]).to.equal('05') // label sent again straight after the gap, not 10 s later
    } finally {
      p.stop()
      timers.reset()
    }
  })

  it('reports a bad condition with slot and item', () => {
    let err
    const p = plugin({ setPluginError: e => { err = e }, setPluginStatus: () => {} })
    p.start({ slots: [{ slot: 4, items: [{ path: 'a' }, { path: 'b', when: 'x ==' }] }] })
    p.stop()
    expect(err).to.match(/Slot 4 item 2 condition/)
  })

  it('angle keeps -180', () => {
    expect(encodeFrame(0, -Math.PI, 'angle', null).slice(11, 14)).to.eql([2, 0xe7, 0x02]) // zigzag(-180) = 359
  })

  it('hysteresis survives a tick where the item itself is not usable', () => {
    const { timers } = require('node:test').mock
    const sent = []
    const nodes = { twa: { value: (80 * Math.PI) / 180 }, tgt: { value: 0.7 }, awa: { value: 0.5 }, polar: { value: 0.9 } }
    const p = plugin({ getSelfPath: path => nodes[path], emit: (_, f) => sent.push(f.split(',').slice(6)), setPluginStatus: () => {} })
    const label = f => Buffer.from(f.slice(-10).map(h => parseInt(h, 16))).toString().replace(/\0+$/, '')
    timers.enable({ apis: ['Date', 'setInterval', 'setTimeout'], now: 0 })
    try {
      p.start({ slots: [{ slot: 0, items: [
        { path: 'tgt', label: 'TARG', signOf: 'awa', when: 'twa BETWEEN(-90deg, 90deg, 5deg)' },
        { path: 'polar', label: 'POLAR' },
      ] }] })
      timers.tick(1000) // TARG
      nodes.twa.value = (93 * Math.PI) / 180 // inside the hysteresis band
      delete nodes.awa // TARG not usable for one tick -> POLAR
      timers.tick(1000)
      nodes.awa = { value: 0.5 }
      timers.tick(1000) // band still held -> TARG again
      expect(sent.map(label)).to.eql(['TARG', 'POLAR', 'TARG'])
    } finally {
      p.stop()
      timers.reset()
    }
  })

  it('resends an unchanged value within 5 s and its label within 10 s at a 4 s interval', () => {
    const { timers } = require('node:test').mock
    const at = []
    const p = plugin({ getSelfPath: () => ({ value: 1 }), emit: (_, f) => at.push([Date.now(), f.split(',')[12]]), setPluginStatus: () => {} })
    timers.enable({ apis: ['Date', 'setInterval', 'setTimeout'], now: 0 })
    try {
      p.start({ updateInterval: 4000, slots: [{ slot: 0, items: [{ path: 'a' }] }] })
      timers.tick(24000)
      const times = at.map(([t]) => t)
      times.slice(1).forEach((t, i) => expect(t - times[i]).to.be.at.most(5000))
      const labelled = at.filter(([, b]) => b === '05').map(([t]) => t)
      labelled.slice(1).forEach((t, i) => expect(t - labelled[i]).to.be.at.most(10000))
    } finally {
      p.stop()
      timers.reset()
    }
  })

  it('rejects hand-edited values that would silently misbehave', () => {
    let err
    const p = plugin({ setPluginError: e => { err = e }, setPluginStatus: () => {} })
    for (const props of [
      { slots: [{ slot: 0, items: [{ path: 'a', staleSeconds: false }] }] },
      { slots: [{ slot: 0, items: [{ path: 'a', staleSeconds: '' }] }] },
      { slots: [{ slot: 0, rotateSeconds: -10, items: [{ path: 'a' }, { path: 'b' }] }] },
      { updateInterval: 'fast', slots: [{ slot: 0, items: [{ path: 'a' }] }] },
      { staleSeconds: 'x', slots: [{ slot: 0, items: [{ path: 'a' }] }] },
    ]) {
      err = undefined
      p.start(props)
      p.stop()
      expect(err, JSON.stringify(props)).to.be.a('string')
    }
  })

  it('defaults: start-line data before the start, race data after', () => {
    const { timers } = require('node:test').mock
    const sent = []
    const nodes = {
      'navigation.racing.timeToStart': { value: 120 },
      'navigation.racing.distanceStartline': { value: 50 },
      'navigation.racing.timeToBurn': { value: 30 },
      'navigation.racing.stbLineBias': { value: 3 },
      'performance.polarSpeedRatio': { value: 0.9 },
      'performance.targetSpeed': { value: 3 },
      'performance.targetAngle': { value: 0.7 },
      'environment.wind.angleApparent': { value: 0.5 },
    }
    const p = plugin({ getSelfPath: path => nodes[path], emit: (_, f) => sent.push(f.split(',').slice(6)), setPluginStatus: () => {} })
    const label = f => Buffer.from(f.slice(-10).map(h => parseInt(h, 16))).toString().replace(/\0+$/, '')
    timers.enable({ apis: ['Date', 'setInterval', 'setTimeout'], now: 0 })
    try {
      p.start({})
      timers.tick(1000)
      timers.tick(100) // slots are sent 20 ms apart
      expect(sent.map(label)).to.eql(['DIST LN', 'BURN', 'LN BIAS'])
      nodes['navigation.racing.timeToStart'].value = 0
      sent.length = 0
      timers.tick(900)
      timers.tick(100)
      expect(sent.map(label)).to.eql(['POLAR %', 'TARG BSP', 'TARG TWA'])
    } finally {
      p.stop()
      timers.reset()
    }
  })

  it('rotates items on wall-clock time', () => {
    expect(currentItem(['a', 'b'], 10, 0)).to.equal('a')
    expect(currentItem(['a', 'b'], 10, 10000)).to.equal('b')
    expect(currentItem(['a', 'b'], 10, 20000)).to.equal('a')
    expect(currentItem([], 10, 0)).to.equal(undefined)
  })

  it('sends label first, then value only, skips unchanged, rejects duplicate slots', async () => {
    const app = new EventEmitter()
    const sent = []
    app.on('nmea2000out', m => sent.push(m.split(',')))
    app.setPluginStatus = () => {}
    let err
    app.setPluginError = e => { err = e }
    const values = { 'performance.targetSpeed': 4 }
    app.getSelfPath = p => (p in values ? { value: values[p] } : undefined)
    app.getMetadata = () => ({ units: 'm/s' })

    const p = plugin(app)
    // 'missing' has no value, so rotation must skip it and keep showing targetSpeed
    p.start({ updateInterval: 500, slots: [{ slot: 2, rotateSeconds: 1, items: [{ path: 'missing' }, { path: 'performance.targetSpeed', label: 'TBS' }] }, { slot: 5, items: [{ path: 'missing' }] }] })
    await new Promise(r => setTimeout(r, 1100))
    values['performance.targetSpeed'] = 5
    await new Promise(r => setTimeout(r, 550))
    p.stop()

    expect(sent).to.have.length(2) // initial with label, unchanged tick skipped, then changed value
    expect(sent[0][2]).to.equal('126720')
    expect(sent[0][6 + 6]).to.equal('05')
    expect(sent[1][6 + 6]).to.equal('04')
    expect(sent[0][6 + 8]).to.equal('02')

    p.start({ slots: [{ slot: 1, items: [{ path: 'a' }] }, { slot: 1, items: [{ path: 'b' }] }] })
    expect(err).to.match(/Slot 1/)
    p.stop()
  })

  it('rejects bad slots, paths and formats instead of throwing in the timer', () => {
    let err
    const app = { setPluginError: e => { err = e }, setPluginStatus: () => {} }
    const p = plugin(app)
    for (const slots of [
      [{ slot: 300, items: [{ path: 'a' }] }],
      [{ slot: 1.5, items: [{ path: 'a' }] }],
      [{ slot: 1, items: [{ label: 'x' }] }],
      [{ slot: 1, items: [{ path: 'a', format: 'knots' }] }],
    ]) {
      err = undefined
      p.start({ slots })
      p.stop()
      expect(err, JSON.stringify(slots)).to.be.a('string')
    }
  })

  it('auto format uses live meta units before getMetadata', async () => {
    const app = new EventEmitter()
    const sent = []
    app.on('nmea2000out', m => sent.push(m.split(',')))
    app.setPluginStatus = () => {}
    app.setPluginError = () => {}
    app.getSelfPath = () => ({ value: 0.7, meta: { units: 'rad' } })
    app.getMetadata = () => undefined
    const p = plugin(app)
    p.start({ updateInterval: 500, slots: [{ slot: 3, items: [{ path: 'performance.targetAngle' }] }] })
    await new Promise(r => setTimeout(r, 600))
    p.stop()
    expect(sent[0][6 + 10]).to.equal('06') // zigzag = angle
  })

  it('label map: at most 8 characters, and LABELS.md matches the code', () => {
    const { KNOWN } = require('../dist/labels')
    for (const [path, k] of Object.entries(KNOWN)) expect(k.label.length, path).to.be.at.most(8)
    const md = require('fs').readFileSync(require('path').join(__dirname, '..', 'LABELS.md'), 'utf8')
    const rows = {}
    for (const m of md.matchAll(/^\| `([^`]+)` \| `([^`]+)` \| (?:`([^`]+)`)? *\|$/gm)) rows[m[1]] = m[3] ? { label: m[2], format: m[3] } : { label: m[2] }
    expect(rows).to.eql(KNOWN)
  })

  it('unlabelled items use the map label and format, else the last path segment', () => {
    const { timers } = require('node:test').mock
    const sent = []
    const p = plugin({
      getSelfPath: () => ({ value: (350 * Math.PI) / 180, meta: { units: 'rad' } }),
      emit: (_, f) => sent.push(f.split(',').slice(6)),
      setPluginStatus: () => {},
    })
    const label = f => Buffer.from(f.slice(-10).map(h => parseInt(h, 16))).toString().replace(/\0+$/, '')
    timers.enable({ apis: ['Date', 'setInterval', 'setTimeout'], now: 0 })
    try {
      p.start({ slots: [
        { slot: 0, items: [{ path: 'environment.wind.directionTrue' }] },
        { slot: 1, items: [{ path: 'performance.beatAngle' }] },
      ] })
      timers.tick(1000)
      timers.tick(20)
      expect(sent.map(label)).to.eql(['TWD', 'BEATANGLE'])
      expect(sent[0][10]).to.equal('05') // bearing: uvarint 350, not a signed -10
      expect(sent[1][10]).to.equal('06') // rad without a map entry: signed angle
    } finally {
      p.stop()
      timers.reset()
    }
  })
})
