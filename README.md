# Garmin Custom Data

[![npm version](https://img.shields.io/npm/v/signalk-garmin-custom-data-plugin.svg)](https://www.npmjs.com/package/signalk-garmin-custom-data-plugin)
[![npm downloads](https://img.shields.io/npm/dm/signalk-garmin-custom-data-plugin.svg)](https://www.npmjs.com/package/signalk-garmin-custom-data-plugin)

Shows Signal K data in the custom data fields of Garmin displays (GNX 120/130, GMI 20, GPSMAP).
Any numeric `vessels.self` path works, including values that have no standard NMEA 2000 message,
such as distance to the start line or polar performance.

<img src="screenshots/garmin-display.jpg" alt="Three Garmin GNX displays showing BTC, ETH and S&P 500 prices in custom data fields" width="300">

*It works for any number: just for fun, these displays show market prices.*

## Requirements

- A Signal K server with an NMEA 2000 connection that can transmit, on the same network as the display.
- A source for each path you want to show. The [default slots](#default-slots) use these plugins:
  - [signalk-racer](https://github.com/gregw/signalk-racer): start line data and a start timer.
  - [signalk-garmin-race-timer-plugin](https://github.com/afds/signalk-garmin-race-timer-plugin): the start timer
    from a Garmin display. Optional if you use the timer in signalk-racer.
  - [signalk-polar-performance-plugin](https://github.com/htool/signalk-polar-performance-plugin): polar and target data,
    calculated from the boat's polar in [signalk-polar-management](https://github.com/Asw1n/signalk-polar-management).
    Install both.

## Default slots

A **slot** is one Garmin custom data field, numbered 0–18. Until you save your own slots, the plugin sends these three:

| Slot | Before the start | Otherwise |
|---|---|---|
| 0 | `DIST LN`: distance to the start line | `POLAR %`: boat speed as % of polar speed |
| 1 | `BURN`: time to burn | `TARG BSP`: target boat speed |
| 2 | `LN BIAS`: start line bias | `TARG TWA`: target true wind angle |

"Before the start" means the start timer is above zero, running or paused. Without a timer or a start line, the slots
show the race data.

Once you save any slots, only the saved ones are used.

## Configuration

### Plugin settings

| Setting | Default | Description |
|---|---|---|
| `updateInterval` | 1000 | How often values are checked, in ms (500–5000). |
| `staleSeconds` | 10 | Stop sending a value that has not been updated for this many seconds. `0` = never stop. |
| `slots` | see above | The list of slots. |

### Slot settings

| Setting | Default | Description |
|---|---|---|
| `slot` | required | Garmin custom data field number, 0–18. Use each number once. |
| `items` | required | What to show: one item stays fixed, several take turns. |
| `rotateSeconds` | 10 | How long each item is shown when several take turns. |

Items without a fresh value are skipped. Slots with the same `rotateSeconds` and the same number of available items
switch at the same moment.

### Item settings

Only `path` is required.

| Setting | Description |
|---|---|
| `path` | Signal K path under `vessels.self`, e.g. `navigation.speedOverGround`. |
| `label` | Name on the display, up to 10 characters, shown in upper case. Longer than 8 may not fit every display. If empty, the name comes from [LABELS.md](LABELS.md), or else from the last part of the path. |
| `format` | How to show the value, see [Formats](#formats). The default, `auto`, is right for most paths. |
| `when` | Show this item only while a condition is true, see [Conditions](#conditions). |
| `signOf` | Give the value the sign (+/−) of another path. For example, target TWA with `environment.wind.angleApparent` shows on the current tack. The item is skipped while the other path has no fresh value. |
| `scale` | Multiply the value before sending, see [Large values](#large-values). |
| `staleSeconds` | Override the plugin setting for this item. Use `0` for sources that update rarely. |

### Formats

`auto` uses the format listed in [LABELS.md](LABELS.md) if there is one, and otherwise picks by the path's Signal K units:

| Format | Signal K units | Sent as |
|---|---|---|
| `distance` | m | metres |
| `speed` | m/s | metres per second |
| `angle` | rad | whole degrees, −180 to 180 |
| `bearing` | rad | whole degrees, 0 to 359 |
| `percent` | ratio | whole percent; negative values as a plain number |
| `temperature` | K | °C |
| `pressure` | Pa | pascals |
| `voltage` | V | volts |
| `duration` | s | time, up to 24 h; negative values as minutes.seconds, e.g. `-2.30` |
| `number` | anything else | plain number |

`auto` treats radians as `angle`. For a direction that is not in LABELS.md, choose `bearing` yourself.

### Large values

A value too big for its field shows as `9999` (seen on a GNX 120 with 48829.89). Use `scale` to shrink it, and put the
unit in the label: `"scale": 0.001, "label": "DIST KM"` shows metres as kilometres.

`scale` applies to the Signal K value, before any unit conversion. Do not use it with angles, bearings or percentages.

### Conditions

An item with a `when` condition replaces the rotation while the condition is true. If several are true, the first one
in the list wins. If none are, the slot shows its items without a condition, or sends nothing if it has none.

| Syntax | Meaning |
|---|---|
| `==` `!=` | Equal, not equal. Put text in single quotes: `'racing'`. |
| `>` `<` `>=` `<=` | Compare numbers. |
| `BETWEEN(min, max)` `OUTSIDE(min, max)` | Inside or outside a range. |
| `AND` `OR` `NOT` `( )` | Combine conditions. |
| `90deg` | Degrees, for paths in radians. |

Numbers are in Signal K units (m/s, radians, seconds). A condition is false if any of its paths has no value.

To stop a value near the limit from flipping back and forth, add a margin as a third number:
`BETWEEN(-90deg, 90deg, 5deg)` turns on within ±90° and off beyond ±95°.

The syntax is the same as in [signalk-gnx-display-preset-plugin](https://github.com/afds/signalk-gnx-display-preset-plugin),
which switches the display's presets automatically.

### Example

One slot showing line distance before the start, target TWA when sailing upwind, and polar % the rest of the time:

```json
{ "slot": 0, "items": [
  { "path": "navigation.racing.distanceStartline",
    "when": "navigation.racing.timeToStart > 0" },
  { "path": "performance.targetAngle",
    "signOf": "environment.wind.angleApparent",
    "when": "navigation.racing.status == 'racing' AND environment.wind.angleTrueWater BETWEEN(-90deg, 90deg, 5deg)" },
  { "path": "performance.polarSpeedRatio" }
] }
```

`navigation.racing.status` comes from signalk-garmin-race-timer-plugin.

## When values are sent

- A changed value is sent at the next check, an unchanged one at least every 5 seconds.
- Labels are sent when they change, and at least every 10 seconds.
- Missing, non-numeric and stale values are not sent. How a Garmin display reacts when a value stops arriving has not been tested.

The message itself (PGN 126720, proprietary to Garmin) is described byte by byte in [PGN-126720.md](PGN-126720.md).

## Disclaimer

This project is an independent demo and is not affiliated with, endorsed by, or connected to Garmin or its subsidiaries. "Garmin", "GNX", "GMI" and "GPSMAP" are trademarks of Garmin. Use at your own risk. The authors assume no liability for any damage to equipment or loss of functionality resulting from the use of this software.

## License

Apache-2.0
