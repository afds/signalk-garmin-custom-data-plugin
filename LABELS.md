# Default labels

When an item has no `label`, the plugin uses the name below for its path. Paths not listed fall back
to the last path segment, e.g. `performance.beatAngle` → `BEATANGLE`.

The names are plain-English abbreviations of at most 8 characters, using the usual sailing acronyms
(TWA, BSP, VMG…) where everyone knows them. The message allows 10 characters, but it is not known whether
every display shows the last two, so keep your own labels to 8 where you can.

**Format** is used when the item's format is `auto`. It is only listed where the path's units would
pick the wrong one: these directions are in radians, which `auto` would send as a signed angle (±180°).

The list is kept in [src/labels.ts](src/labels.ts); a test checks that this table matches it.

| Signal K path | Label | Format |
|---|---|---|
| `navigation.racing.distanceStartline` | `DIST LN` |  |
| `navigation.racing.timeToLine` | `TIME LN` |  |
| `navigation.racing.timeToBurn` | `BURN` |  |
| `navigation.racing.timeToStart` | `TO START` |  |
| `navigation.racing.stbLineBias` | `LN BIAS` |  |
| `navigation.racing.nextLegTrueWindAngle` | `NEXT TWA` |  |
| `performance.targetSpeed` | `TARG BSP` |  |
| `performance.targetAngle` | `TARG TWA` |  |
| `performance.polarSpeed` | `POL BSP` |  |
| `performance.polarSpeedRatio` | `POLAR %` |  |
| `performance.velocityMadeGood` | `VMG` |  |
| `performance.targetVelocityMadeGood` | `TARG VMG` |  |
| `performance.polarVelocityMadeGoodRatio` | `VMG %` |  |
| `performance.tackTrue` | `OPP TACK` | `bearing` |
| `navigation.course.calcValues.distance` | `WPT DIST` |  |
| `navigation.course.calcValues.bearingTrue` | `WPT BRG` | `bearing` |
| `navigation.course.calcValues.crossTrackError` | `XTE` |  |
| `navigation.course.calcValues.velocityMadeGood` | `VMG WPT` |  |
| `environment.wind.angleApparent` | `AWA` |  |
| `environment.wind.speedApparent` | `AWS` |  |
| `environment.wind.angleTrueWater` | `TWA` |  |
| `environment.wind.speedTrue` | `TWS` |  |
| `environment.wind.directionTrue` | `TWD` | `bearing` |
| `environment.wind.directionGround` | `GND TWD` | `bearing` |
| `environment.wind.speedOverGround` | `GND TWS` |  |
| `environment.current.setTrue` | `SET` | `bearing` |
| `environment.current.drift` | `DRIFT` |  |
| `navigation.speedThroughWater` | `BSP` |  |
| `navigation.speedOverGround` | `SOG` |  |
| `navigation.courseOverGroundTrue` | `COG` | `bearing` |
| `navigation.headingTrue` | `HDG` | `bearing` |
| `navigation.leewayAngle` | `LEEWAY` |  |
| `steering.rudderAngle` | `RUDDER` |  |
| `environment.depth.belowTransducer` | `DEPTH` |  |
| `environment.water.temperature` | `SEA TEMP` |  |
| `environment.outside.temperature` | `AIR TEMP` |  |
| `environment.outside.pressure` | `BARO` |  |
| `environment.outside.relativeHumidity` | `HUMIDITY` |  |
