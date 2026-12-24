# Garmin Custom Data

[![npm version](https://img.shields.io/npm/v/signalk-garmin-custom-data-plugin.svg)](https://www.npmjs.com/package/signalk-garmin-custom-data-plugin)
[![npm downloads](https://img.shields.io/npm/dm/signalk-garmin-custom-data-plugin.svg)](https://www.npmjs.com/package/signalk-garmin-custom-data-plugin)

Signal K plugin that sends any `vessels.self` path to Garmin custom data fields (GNX 120/130, GMI 20, GPSMAP)
using Garmin's proprietary PGN 126720.

<img src="screenshots/garmin-display.jpg" alt="Three Garmin GNX displays showing custom data fields" width="300">

## Configuration

Each entry in **Slots** is one Garmin custom data field (0–18) with one or more **items**:

- one item: the slot always shows that path;
- several items: the slot alternates between them every `rotateSeconds`. The label changes with the item.
  Items whose path has no fresh value are skipped.
  Rotation follows wall-clock time, so slots with the same period and the same number of items *with values*
  switch together (a "group"). A slot skipping a missing item drifts out of step until it is back.

Per item: `path`, `label` (max 10 characters, upper-cased; keep to 8 where you can, as longer may not fit every
display), `format`. Without a `label`, known paths get the name listed in [LABELS.md](LABELS.md), others the
last path segment. `auto` format uses the format listed there (bearing for TWD, HDG, COG…), else the path's units,
and optionally:
- `signOf`: another path whose sign the value takes. The default target TWA uses
  `environment.wind.angleApparent`, so the target shows on the current tack. The item is skipped while that path has
  no fresh value, rather than risk showing the wrong tack.
- `scale`: a number the value is multiplied by before sending. The display shows `9999` when a value does not
  fit its field (seen on the GNX 120 with 48829.89), so scale big values down, e.g. `0.001` to show metres as km,
  and say so in the label (`DIST KM`). Applied to the Signal K value in SI units; use it with number, distance,
  speed, pressure and voltage, not angles or percent.
- `staleSeconds`: overrides the global setting for this item.
- `when`: a condition. While it is true the item is shown instead of the rotation. The first matching item wins,
  in config order. With no match, the slot rotates through its items without a condition, or sends nothing if
  there are none. Same syntax as the GNX Display Preset plugin:
  `== != > < >= <= BETWEEN(min, max [, hysteresis]) OUTSIDE(...)`, `AND OR NOT ( )`, and `deg` to write degrees.
  Hysteresis applies while the condition was true on the previous check, also under `NOT`.
  A condition is false if any of its paths has no value. Condition paths are not checked for staleness.

Example: line distance before the start, target TWA upwind, otherwise polar %:

```json
{ "slot": 0, "items": [
  { "path": "navigation.racing.distanceStartline", "when": "navigation.racing.timeToStart > 0" },
  { "path": "performance.targetAngle", "signOf": "environment.wind.angleApparent",
    "when": "navigation.racing.status == 'racing' AND environment.wind.angleTrueWater BETWEEN(-90deg, 90deg, 5deg)" },
  { "path": "performance.polarSpeedRatio" }
] }
```

`timeToStart > 0` also holds while the countdown is paused, which `status == 'countdown'` would not
(the race timer reports `countdownPaused`). `BETWEEN(-90deg, 90deg)` treats close reaching as upwind. To tell reaching apart, compare TWA with the target TWA as well.

| format | sent as | SK units |
|---|---|---|
| distance | float m, fmt 0x0A | m |
| speed | float m/s, 0x0C | m/s |
| angle | signed whole degrees ±180, 0x08 | rad |
| bearing | whole degrees 0–359, 0x07 | rad |
| percent | whole %, 0x11; negative: unitless float, 0x03 | ratio |
| temperature | float °C, 0x09 | K |
| pressure | float Pa, 0x0D | Pa |
| voltage | float V, 0x10 | V |
| duration | whole seconds (mod 24 h), 0x15; negative: unitless float -m.ss, 0x03 | s |
| number | float, unitless 0x03 | anything else |

Missing or non-numeric values are not sent. Unchanged values are resent every 5 s; labels every 10 s.
A value not updated for `staleSeconds` (default 10, 0 = off) is no longer sent, so the display can time the field out.
Whether, and when, a Garmin display blanks a field that stops arriving has not been tested.
A value with a malformed timestamp counts as stale. `updateInterval` is capped at 5 s; resends go out on the
last check before they are due, so they are never later than 5 s (value) and 10 s (label).
Slots are sent 20 ms apart rather than in one burst.

The message format is described byte by byte in [PGN-126720.md](PGN-126720.md).

## Defaults

Each slot shows start-line data before the start (`navigation.racing.timeToStart > 0`) and race data otherwise.
`timeToStart` comes from signalk-racer or the Garmin Race Timer plugin. Without a timer or a start line,
the slots show the race data.

These apply only until you save a slot configuration; after that, the saved slots are used as they are
(delete a slot or an item's condition and it stays deleted).

| Slot | Before the start | Otherwise |
|---|---|---|
| 0 | DIST LN `navigation.racing.distanceStartline` | POLAR % `performance.polarSpeedRatio` |
| 1 | BURN `navigation.racing.timeToBurn` | TARG BSP `performance.targetSpeed` |
| 2 | LN BIAS `navigation.racing.stbLineBias` | TARG TWA `performance.targetAngle`, signed like `environment.wind.angleApparent` |

None of these exist as standard PGNs a Garmin display understands.

## Disclaimer

This project is an independent demo and is not affiliated with, endorsed by, or connected to Garmin or its subsidiaries. "Garmin", "GNX", "GMI" and "GPSMAP" are trademarks of Garmin. Use at your own risk. The authors assume no liability for any damage to equipment or loss of functionality resulting from the use of this software.

## License

Apache-2.0
