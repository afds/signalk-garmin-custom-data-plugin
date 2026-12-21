import { Format } from './frame'

// Default label (and format, where units alone would pick the wrong one) per Signal K path.
// Documented in LABELS.md; a test keeps the two in sync and every label at 8 characters or fewer.
// format 'bearing': these are 0-360° directions, but their unit is rad, which auto would send as a signed angle.
export const KNOWN: Record<string, { label: string; format?: Format }> = {
  // racing
  'navigation.racing.distanceStartline': { label: 'DIST LN' },
  'navigation.racing.timeToLine': { label: 'TIME LN' },
  'navigation.racing.timeToBurn': { label: 'BURN' },
  'navigation.racing.timeToStart': { label: 'TO START' },
  'navigation.racing.stbLineBias': { label: 'LN BIAS' },
  'navigation.racing.nextLegTrueWindAngle': { label: 'NEXT TWA' },
  // performance
  'performance.targetSpeed': { label: 'TARG BSP' },
  'performance.targetAngle': { label: 'TARG TWA' },
  'performance.polarSpeed': { label: 'POL BSP' },
  'performance.polarSpeedRatio': { label: 'POLAR %' },
  'performance.velocityMadeGood': { label: 'VMG' },
  'performance.targetVelocityMadeGood': { label: 'TARG VMG' },
  'performance.polarVelocityMadeGoodRatio': { label: 'VMG %' },
  'performance.tackTrue': { label: 'OPP TACK', format: 'bearing' },
  // course
  'navigation.course.calcValues.distance': { label: 'WPT DIST' },
  'navigation.course.calcValues.bearingTrue': { label: 'WPT BRG', format: 'bearing' },
  'navigation.course.calcValues.crossTrackError': { label: 'XTE' },
  'navigation.course.calcValues.velocityMadeGood': { label: 'VMG WPT' },
  // wind and current
  'environment.wind.angleApparent': { label: 'AWA' },
  'environment.wind.speedApparent': { label: 'AWS' },
  'environment.wind.angleTrueWater': { label: 'TWA' },
  'environment.wind.speedTrue': { label: 'TWS' },
  'environment.wind.directionTrue': { label: 'TWD', format: 'bearing' },
  'environment.wind.directionGround': { label: 'GND TWD', format: 'bearing' },
  'environment.wind.speedOverGround': { label: 'GND TWS' },
  'environment.current.setTrue': { label: 'SET', format: 'bearing' },
  'environment.current.drift': { label: 'DRIFT' },
  // boat
  'navigation.speedThroughWater': { label: 'BSP' },
  'navigation.speedOverGround': { label: 'SOG' },
  'navigation.courseOverGroundTrue': { label: 'COG', format: 'bearing' },
  'navigation.headingTrue': { label: 'HDG', format: 'bearing' },
  'navigation.leewayAngle': { label: 'LEEWAY' },
  'steering.rudderAngle': { label: 'RUDDER' },
  'environment.depth.belowTransducer': { label: 'DEPTH' },
  // environment
  'environment.water.temperature': { label: 'SEA TEMP' },
  'environment.outside.temperature': { label: 'AIR TEMP' },
  'environment.outside.pressure': { label: 'BARO' },
  'environment.outside.relativeHumidity': { label: 'HUMIDITY' },
}
