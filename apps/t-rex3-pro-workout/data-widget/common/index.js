import { getSportData } from '@zos/app-access'
import { Geolocation } from '@zos/sensor'
import { createWidget, widget, align, text_style, sport_data, edit_widget_group_type, prop } from '@zos/ui'
import { RACE_PACKAGE } from './data/race-package'

const WIDTH = 480
const CENTER = 240
const WHITE = 0xffffff
const MUTED = 0x9aa3ad
const ORANGE = 0xff9d18
const GREEN = 0x36d27f
const RED = 0xff5a5f

const SPORT_CATEGORY = edit_widget_group_type.SPORTS
const USE_DEMO_DATA = false
const DEMO_ROUTE_POINT_INDEX = 574
const DEMO_DATA = {
  elapsedMin: 138,
  paceText: "9'12\"",
  hrText: '152'
}
const ROUTE_POINTS = RACE_PACKAGE.routePoints
const STATIONS = RACE_PACKAGE.stations
const PROJECTION_CONFIG = RACE_PACKAGE.route.projection
const DISPLAY_TITLE = RACE_PACKAGE.race.shortName || RACE_PACKAGE.race.name || '越野'

function formatElapsed(min) {
  if (min === null || min === undefined || Number.isNaN(min)) return '-'
  const total = Math.max(0, Math.round(min))
  const h = Math.floor(total / 60)
  const m = total % 60
  return h > 0 ? `${h}h${m.toString().padStart(2, '0')}` : `${m}m`
}

function formatSignedMin(min) {
  if (min === null || min === undefined || Number.isNaN(min)) return '-'
  const sign = min >= 0 ? '+' : '-'
  return `${sign}${formatElapsed(Math.abs(min))}`
}

function formatKm(value) {
  if (value === null || value === undefined || Number.isNaN(value)) return '-'
  return `${Math.max(0, value).toFixed(1)}km`
}

function formatMeters(value) {
  if (value === null || value === undefined || Number.isNaN(value)) return '-'
  return `${Math.max(0, Math.round(value))}m`
}

function formatClock(date = new Date()) {
  const h = date.getHours().toString().padStart(2, '0')
  const m = date.getMinutes().toString().padStart(2, '0')
  return `${h}:${m}`
}

function parseDistanceKm(value) {
  if (value === null || value === undefined) return null
  if (typeof value === 'number') return value > 1000 ? value / 1000 : value
  const text = String(value).replace(/,/g, '').trim()
  const match = text.match(/-?\d+(\.\d+)?/)
  if (!match) return null
  const number = Number(match[0])
  if (!Number.isFinite(number)) return null
  return /m\b/i.test(text) && !/km\b/i.test(text) ? number / 1000 : number
}

function parseMeters(value) {
  if (value === null || value === undefined) return null
  if (typeof value === 'number') return value
  const match = String(value).replace(/,/g, '').match(/-?\d+(\.\d+)?/)
  return match ? Number(match[0]) : null
}

function parseDurationMin(value) {
  if (value === null || value === undefined) return null
  if (typeof value === 'number') return value > 1000 ? value / 60 : value
  const text = String(value).trim()
  const hms = text.match(/(?:(\d+):)?(\d+):(\d+)/)
  if (hms) return Number(hms[1] || 0) * 60 + Number(hms[2]) + Number(hms[3]) / 60
  const hm = text.match(/(?:(\d+)\s*h)?\s*(\d+)\s*m/i)
  if (hm) return Number(hm[1] || 0) * 60 + Number(hm[2])
  const n = Number(text.match(/\d+(\.\d+)?/)?.[0])
  return Number.isFinite(n) ? n : null
}

function setText(textWidget, text) {
  textWidget && textWidget.setProperty(prop.TEXT, text)
}

function findNextStation(distanceKm) {
  const current = distanceKm || 0
  return STATIONS.find((station) => station.routeDistanceKm > current + 0.03) || STATIONS[STATIONS.length - 1]
}

function haversineM(a, b) {
  const radius = 6371000
  const toRad = (d) => d * Math.PI / 180
  const dLat = toRad(b.lat - a.lat)
  const dLon = toRad(b.lon - a.lon)
  const lat1 = toRad(a.lat)
  const lat2 = toRad(b.lat)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2
  return 2 * radius * Math.asin(Math.sqrt(h))
}

function findNearestRoutePoint(location, lastIndex) {
  if (!location || !ROUTE_POINTS.length) return null

  let start = 0
  let end = ROUTE_POINTS.length - 1
  if (lastIndex !== null && lastIndex !== undefined) {
    start = Math.max(0, lastIndex - PROJECTION_CONFIG.antiJumpBacktrackPoints)
    end = Math.min(ROUTE_POINTS.length - 1, lastIndex + PROJECTION_CONFIG.antiJumpForwardPoints)
  }

  let best = searchNearest(location, start, end)
  if (!best || best.distanceToRouteM > PROJECTION_CONFIG.maxTrustedDistanceM) {
    const fullBest = searchNearest(location, 0, ROUTE_POINTS.length - 1)
    if (!best || fullBest.distanceToRouteM < best.distanceToRouteM) best = fullBest
  }

  return best
}

function searchNearest(location, start, end) {
  let bestPoint = null
  let bestDistance = Infinity
  for (let index = start; index <= end; index += 1) {
    const point = ROUTE_POINTS[index]
    const distance = haversineM(location, point)
    if (distance < bestDistance) {
      bestDistance = distance
      bestPoint = point
    }
  }
  return bestPoint ? { point: bestPoint, distanceToRouteM: Math.round(bestDistance) } : null
}

function readSportValue(type, parser, fallback = null) {
  return new Promise((resolve) => {
    try {
      getSportData({ type }, ({ code, data }) => {
        if (code !== 0) {
          resolve(fallback)
          return
        }

        try {
          const rows = JSON.parse(data)
          const row = rows && rows[0] ? rows[0] : {}
          const keys = Object.keys(row).filter((key) => key !== 'name')
          const value = keys.length ? row[keys[0]] : null
          const parsed = parser(value)
          resolve(parsed === null || parsed === undefined || Number.isNaN(parsed) ? fallback : parsed)
        } catch (error) {
          resolve(fallback)
        }
      })
    } catch (error) {
      resolve(fallback)
    }
  })
}

function textStyle(x, y, w, h, size, color = WHITE, hAlign = align.CENTER_H) {
  return {
    x,
    y,
    w,
    h,
    color,
    text_size: size,
    align_h: hAlign,
    align_v: align.CENTER_V,
    text_style: text_style.ELLIPSIS,
    text: ''
  }
}

function label(text, x, y, w, h = 24) {
  return createWidget(widget.TEXT, {
    ...textStyle(x, y, w, h, 20, MUTED),
    text
  })
}

function sportData(type, x, y, w, h, textSize, subVisible = false) {
  createWidget(widget.SPORT_DATA, {
    edit_id: type,
    x,
    y,
    w,
    h,
    category: SPORT_CATEGORY,
    default_type: type,
    optional_types: [type],
    count: 1,
    rect_visible: false,
    text_size: textSize,
    text_color: WHITE,
    text_x: 0,
    text_y: 0,
    text_w: w,
    text_h: Math.max(42, h - 28),
    sub_text_visible: subVisible,
    sub_text_size: 20,
    sub_text_color: MUTED,
    sub_text_x: 0,
    sub_text_y: h - 26,
    sub_text_w: w,
    sub_text_h: 24
  })
}

function metricValue(text, x, y, w, h = 68, textSize = 34, color = WHITE) {
  return createWidget(widget.TEXT, textStyle(x, y, w, h, textSize, color))
}

DataWidget({
  build() {
    this.widgets = {}
    this.routeIndex = null
    this.location = USE_DEMO_DATA ? ROUTE_POINTS[DEMO_ROUTE_POINT_INDEX] : null
    this.locationStatus = '估算'
    this.geolocation = null
    this.onLocationChange = null

    createWidget(widget.FILL_RECT, {
      x: 0,
      y: 0,
      w: WIDTH,
      h: WIDTH,
      color: 0x05070a
    })

    this.widgets.clock = createWidget(widget.TEXT, textStyle(190, 12, 100, 24, 20, GREEN))
    this.widgets.nextName = createWidget(widget.TEXT, textStyle(70, 34, 340, 34, 30, ORANGE))

    label('剩距', 92, 76, 90)
    this.widgets.toNext = createWidget(widget.TEXT, textStyle(40, 102, 180, 66, 50, WHITE))

    label('剩爬', 306, 76, 90)
    this.widgets.climb = createWidget(widget.TEXT, textStyle(258, 102, 160, 66, 50, WHITE))

    this.widgets.target = createWidget(widget.TEXT, textStyle(54, 182, 180, 30, 22, MUTED))
    this.widgets.detail = createWidget(widget.TEXT, textStyle(250, 182, 180, 30, 22, MUTED))

    label('用时', 56, 236, 76)
    this.widgets.demoTime = metricValue('', 26, 262, 120, 50, 31)
    !USE_DEMO_DATA && sportData(sport_data.DURATION_NET, 26, 262, 120, 50, 31, false)

    label('距离', 160, 236, 76)
    this.widgets.demoDistance = metricValue('', 132, 262, 120, 50, 31)
    !USE_DEMO_DATA && sportData(sport_data.DISTANCE_TOTAL, 132, 262, 120, 50, 31, false)

    label('配速', 266, 236, 76)
    this.widgets.demoPace = metricValue('', 242, 262, 110, 50, 29)
    !USE_DEMO_DATA && sportData(sport_data.PACE, 242, 262, 110, 50, 29, false)

    label('心率', 366, 236, 76)
    this.widgets.demoHr = metricValue('', 354, 262, 88, 50, 31)
    !USE_DEMO_DATA && sportData(sport_data.HR, 354, 262, 88, 50, 31, false)

    this.widgets.cutoff = createWidget(widget.TEXT, textStyle(52, 342, 184, 32, 23, WHITE))
    this.widgets.delta = createWidget(widget.TEXT, textStyle(246, 342, 184, 32, 23, ORANGE))
    this.widgets.status = createWidget(widget.TEXT, textStyle(78, 402, 324, 26, 20, MUTED))

    this.startLocation()
    this.updateTrailData()
    this.timerId = setInterval(() => this.updateTrailData(), 15000)
  },

  startLocation() {
    if (USE_DEMO_DATA) return
    try {
      this.geolocation = new Geolocation()
      this.onLocationChange = () => {
        try {
          if (this.geolocation.getStatus() === 'A') {
            const lat = this.geolocation.getLatitude({ format: 'DD' })
            const lon = this.geolocation.getLongitude({ format: 'DD' })
            if (typeof lat === 'number' && typeof lon === 'number') {
              this.location = { lat, lon }
            }
          }
        } catch (error) {}
      }
      this.geolocation.start()
      this.geolocation.onChange(this.onLocationChange)
    } catch (error) {
      this.locationStatus = '估算'
    }
  },

  async updateTrailData() {
    const demoPoint = ROUTE_POINTS[DEMO_ROUTE_POINT_INDEX]
    const [workoutDistanceKm, elapsedMin, workoutClimbM] = USE_DEMO_DATA
      ? [demoPoint.distanceKm, DEMO_DATA.elapsedMin, demoPoint.gainM]
      : await Promise.all([
          readSportValue('distance', parseDistanceKm, 0),
          readSportValue('duration', parseDurationMin, 0),
          readSportValue('total_up_altitude', parseMeters, 0)
        ])

    let routeDistanceKm = workoutDistanceKm || 0
    let routeGainM = workoutClimbM || 0
    let routeStatus = '估算'
    let distanceToRouteM = null

    if (this.location) {
      const projection = findNearestRoutePoint(this.location, this.routeIndex)
      if (projection) {
        distanceToRouteM = projection.distanceToRouteM
        if (distanceToRouteM <= PROJECTION_CONFIG.maxTrustedDistanceM) {
          this.routeIndex = projection.point.i
          routeDistanceKm = projection.point.distanceKm
          routeGainM = projection.point.gainM
          routeStatus = 'GPS'
        } else {
          routeStatus = '偏离'
        }
      }
    }

    if (USE_DEMO_DATA) {
      setText(this.widgets.demoTime, formatElapsed(elapsedMin))
      setText(this.widgets.demoDistance, formatKm(routeDistanceKm))
      setText(this.widgets.demoPace, DEMO_DATA.paceText)
      setText(this.widgets.demoHr, DEMO_DATA.hrText)
    }

    const next = findNextStation(routeDistanceKm)
    const toNextKm = next.routeDistanceKm - (routeDistanceKm || 0)
    const climbLeftM = next.routeGainM - (routeGainM || 0)
    const cutoffLeftMin = next.cutoffElapsedMin === null ? null : next.cutoffElapsedMin - (elapsedMin || 0)
    const targetLeftMin = next.targetElapsedMin === null ? null : next.targetElapsedMin - (elapsedMin || 0)

    setText(this.widgets.nextName, `${next.id} ${next.name}`)
    setText(this.widgets.clock, formatClock())
    setText(this.widgets.toNext, formatKm(toNextKm))
    setText(this.widgets.climb, formatMeters(climbLeftM))
    setText(this.widgets.target, `目标 ${next.targetClockTime || '-'} / ${formatElapsed(targetLeftMin)}`)
    setText(this.widgets.detail, `关门 ${next.cutoffClockTime || '-'} / ${cutoffLeftMin === null ? '-' : formatElapsed(cutoffLeftMin)}`)
    setText(this.widgets.cutoff, `关门余 ${cutoffLeftMin === null ? '-' : formatElapsed(cutoffLeftMin)}`)
    setText(this.widgets.delta, `目标差 ${formatSignedMin(targetLeftMin)}`)
    setText(this.widgets.status, `${routeStatus}${distanceToRouteM === null ? '' : ` ${distanceToRouteM}m`}  进度 ${formatKm(routeDistanceKm)}`)
  },

  onInit() {},

  onDestroy() {
    if (this.timerId) clearInterval(this.timerId)
    if (this.geolocation && this.onLocationChange) {
      try {
        this.geolocation.offChange(this.onLocationChange)
        this.geolocation.stop()
      } catch (error) {}
    }
  }
})
