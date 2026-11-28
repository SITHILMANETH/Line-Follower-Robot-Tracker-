# Line Follower Race Tracker

A local browser prototype for timing and reviewing a line-following robot run. It uses a webcam, a user-selected color marker on the robot, track brightness sampling, checkpoint guides, and a configurable finish line. Camera frames are processed in your browser and are not uploaded.

## Run on Windows

1. Install Python 3 if the `python` command is not available.
2. Run `launch.ps1` from this folder. It opens the local dashboard at [http://localhost:8765](http://localhost:8765). Keep the PowerShell window open while using it.
3. Connect a fixed overhead camera and allow browser camera access.
4. Attach a bright, distinctive color patch to the top of the robot. Avoid that color on clothing or other objects in view.
5. Click **Select robot marker**, then click the patch in the camera image. Tune marker tolerance if the robot is not found reliably.
6. Enter the team name whenever convenient. Capture the arena reference photo before each run.
7. Set the finish line position to the horizontal image line the robot must cross. Set checkpoint guides, then click **Start run**.
8. At the end, export a CSV event log or a self-contained HTML report with three images.

The start button requires a connected camera, a selected robot marker, and a saved arena image. Team name entry is optional and remains editable during the run. Use the theme button to switch between light and dark appearance.

## Recovery and race controls

- The total race clock continues during retrieval. If the marker disappears during a run, recovery mode turns on automatically. A judge can also click **Begin recovery mode** before picking the robot up; this prevents a carried robot from adding false path points or triggering a checkpoint/finish.
- Place the robot back at its latest checkpoint and click **Resume from last checkpoint**. This resets the leg timer only; total race time keeps running.
- The finish timer stops automatically when the marker crosses the configured finish guide. **Manual stop** is an organizer fallback. Use **Disqualify** if the robot cannot finish. **New run** resets the race data and requires a fresh arena photo.

## Tracking method and limits

Before a run, click a saturated color patch on the robot. The app samples its hue, searches each frame for matching color regions, and tracks the best candidate as the robot. An unmarked person is not selected merely because they entered the image. If the person carries a robot whose marker remains visible, use recovery mode to ignore movement while the robot is lifted. A different object with a similar color can still be confused with the robot; use a distinctive patch and a clear overhead view.

The arena photo is a saved reference image for the report. It does not train a model. The current tracker is a browser-based color segmentation heuristic, not machine learning or a person-recognition model. The black line/deviation estimate uses a brightness threshold and image pixels; checkpoint and finish guides are horizontal image coordinates, not calibrated track positions. Reports flag large estimated line deviations, missing robot marker periods, and possible stalls. Treat those as review hints, not definitive robot faults.

The visual HTML report contains: (1) the arena reference photo captured before the run, (2) the robot trajectory drawn over the arena with checkpoint and finish guides, and (3) a color-coded review image with race metrics and possible issues. A CSV separately contains team name, event times, status, and event descriptions.

## A path toward stronger accuracy

1. Use a printed ArUco marker or another coded fiducial instead of a color-only patch.
2. Add camera and track calibration so image positions map to arena coordinates.
3. Collect labeled videos of robots and people under the actual arena lighting before training an object detector. The arena photo alone is not a training set.
4. Validate warning thresholds against judged runs before using reports for competition decisions.

