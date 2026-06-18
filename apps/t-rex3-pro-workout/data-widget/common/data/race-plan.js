export const RACE_PLAN = {
  "raceName": "黄岩九峰越野大师赛最终版",
  "dataSourcePolicy": {
    "routeFacts": {
      "source": "gpx",
      "fields": [
        "courseDistanceKm",
        "cumulativeElevationGainM",
        "cumulativeElevationLossM",
        "lat",
        "lon",
        "nearestTrackPoint"
      ],
      "note": "Official route facts use GPX-derived values as the source of truth."
    },
    "planTargets": {
      "source": "planImage",
      "fields": [
        "targetElapsedMin",
        "targetClockTime",
        "cutoffElapsedMin",
        "cutoffClockTime",
        "segmentElapsedMin",
        "segmentPaceSecPerKm"
      ],
      "note": "Subjective pacing plan and cutoff information use the extracted pace-card image as the source of truth."
    }
  },
  "startClockTime": "07:20",
  "stations": [
    {
      "id": "CP1",
      "name": "药山村",
      "kind": "checkpoint",
      "courseDistanceKm": 6.768,
      "cumulativeElevationGainM": 592,
      "cumulativeElevationLossM": 549,
      "targetElapsedMin": 67,
      "targetClockTime": "08:27",
      "cutoffElapsedMin": null,
      "cutoffClockTime": null,
      "planSegmentPaceSecPerKm": 561
    },
    {
      "id": "CP2",
      "name": "黄绾纪念馆",
      "kind": "checkpoint",
      "courseDistanceKm": 13.231,
      "cumulativeElevationGainM": 1022,
      "cumulativeElevationLossM": 1004,
      "targetElapsedMin": 124,
      "targetClockTime": "09:24",
      "cutoffElapsedMin": 195,
      "cutoffClockTime": "10:35",
      "planSegmentPaceSecPerKm": 512
    },
    {
      "id": "CP3",
      "name": "唐家岙",
      "kind": "checkpoint",
      "courseDistanceKm": 18.367,
      "cumulativeElevationGainM": 1441,
      "cumulativeElevationLossM": 1442,
      "targetElapsedMin": 172,
      "targetClockTime": "10:12",
      "cutoffElapsedMin": 255,
      "cutoffClockTime": "11:35",
      "planSegmentPaceSecPerKm": 510
    },
    {
      "id": "CP4",
      "name": "老鼠沿杠",
      "kind": "checkpoint",
      "courseDistanceKm": 23.207,
      "cumulativeElevationGainM": 2067,
      "cumulativeElevationLossM": 1698,
      "targetElapsedMin": 230,
      "targetClockTime": "11:10",
      "cutoffElapsedMin": 330,
      "cutoffClockTime": "12:50",
      "planSegmentPaceSecPerKm": 716
    },
    {
      "id": "FINISH",
      "name": "九峰公园西大...",
      "kind": "finish",
      "courseDistanceKm": 29.326,
      "cumulativeElevationGainM": 2428,
      "cumulativeElevationLossM": 2423,
      "targetElapsedMin": 285,
      "targetClockTime": "12:05",
      "cutoffElapsedMin": 405,
      "cutoffClockTime": "14:05",
      "planSegmentPaceSecPerKm": 529
    }
  ]
}
