# T-Rex 3 Pro Workout

Zepp OS workout extension prototype for an Amazfit T-Rex 3 Pro 48mm style round display.

## What This Is

- App type: Workout Extension
- Runtime: API level 3.6
- Entry: `data-widget/common/index.js`
- Main UI primitive: `widget.SPORT_DATA`
- Current template: official `Running Pace Master`
- Preferred simulator: Amazfit T-Rex 3 Pro 48mm

## Commands

Run these from this project directory:

```bash
npm run build
npm run dev
npm run preview
```

Or from the workspace root:

```bash
npm run t-rex3:build
npm run t-rex3:dev
npm run t-rex3:preview
```

## Next Design Pass

The current data page shows heart rate, pace, distance, and calories. The next step is to decide the exact fields, layout priority, and whether the page should be fixed or user-editable during workouts.
