# Race Package Python Builder

Build a single `race-package.json` from a GPX route and an optional plan JSON.

This version uses only Python standard-library modules. It can later be packaged
into a small executable with PyInstaller.

## Usage

```bash
python3 build_race_package.py \
  --gpx /path/to/route.gpx \
  --plan /path/to/plan.json \
  --plan-image IMG_1003.PNG \
  --out race-package.json \
  --sample-every 25
```

## Plan JSON

The plan JSON is used for target times, cutoff times, and optional segment
planning fields. Route distance and elevation always come from GPX.

```json
{
  "raceName": "Example Trail 30K",
  "shortName": "Example",
  "raceId": "example-trail-30k",
  "stations": [
    {
      "id": "CP1",
      "targetElapsedMin": 67,
      "targetClockTime": "08:27",
      "cutoffElapsedMin": 195,
      "cutoffClockTime": "10:35"
    }
  ]
}
```

## Current Example

```bash
python3 tools/race-package-python/build_race_package.py \
  --gpx apps/t-rex3-pro-workout/data/source/30k.gpx \
  --plan tools/race-package-python/jiufeng-plan.json \
  --plan-image IMG_1003.PNG \
  --out tools/race-package-python/jiufeng-race-package.json \
  --sample-every 25
```

## Packaging Later

After installing PyInstaller:

```bash
pyinstaller --onefile build_race_package.py
```

The output executable will be under `dist/`.
