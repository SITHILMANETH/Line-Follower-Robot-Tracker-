# Line Follower Vision Tracker

A local, browser based first prototype for observing a line following robot with a webcam. It shows the camera image, a motion based robot marker and trail, a black line estimate, configurable checkpoint guides, a timer and a CSV event log. Camera frames stay in your browser.

## Run it on Windows

1. Install Python 3 if `python` is not already available. No Python packages are required.
2. Open this folder in File Explorer and run `launch.ps1` (or right click it and choose **Run with PowerShell**).
3. The app opens at [http://localhost:8765](http://localhost:8765). Keep the PowerShell window open while using it.
4. Click **Connect camera** and allow webcam access. Put the camera above the track, keep it still, and use a dark line on a bright surface.
5. Adjust **Black line threshold** and **Motion sensitivity** until the line and moving robot are visible. Use **Start run** and **Finish run** when needed; movement can also start the timer automatically.
6. Use **Export CSV** to save the event log.

If PowerShell blocks the script, open PowerShell in this folder and run `python -m http.server 8765 --bind 127.0.0.1`, then visit the local address above.

## Controls and behavior

- Choose a camera from the selector if your computer has more than one.
- Enter the team name in **Run overview**. It is saved in this browser and included in exported CSV events.
- Checkpoint guides are evenly spaced horizontal image lines. Change the count in Detection settings. A checkpoint is recorded when the detected motion center crosses its guide.
- The timer has manual start and finish buttons. It also starts when a moving object is detected after a prior position is available.
- The overlay draws a trail, a dark pixel sample as a rough line estimate, and the largest motion region as the robot candidate.
- The CSV records event descriptions and elapsed times.

## How it tracks the robot

The browser compares each camera frame with the previous frame. Pixels that changed enough are grouped into connected moving regions. The largest region in a usable size range is treated as the robot candidate; its center becomes the robot position. The app draws that position, keeps a trail, and compares the center with the dark pixels found on the same image row to show a rough left/right pixel deviation. Crossing a checkpoint guide records an event. The timer can be started manually or when the tracked position moves.

This is a motion tracker, not a trained robot recognizer: it follows the largest moving object, and its pixel deviation is not a calibrated distance. Keep people and hands out of the camera view during a run. Better robot recognition and track calibration are future steps.

## Prototype limits

This first version finds motion by comparing consecutive frames. It does not identify robot designs, so moving shadows, hands, or other moving objects may be marked as the robot. The black line estimate uses a brightness threshold and does not yet infer turns, intersections, physical distance, speed, off-track events, or a finish line. Checkpoint guides refer to image rows rather than calibrated track locations. Stable lighting and a fixed, overhead camera improve results. These estimates are for experimentation, not official race judging.

## Next development steps

1. Add camera/track calibration and configurable checkpoint placement.
2. Improve robot detection using a user selected color/region or annotated training images.
3. Add line centerline and turn analysis, then validate against sample runs.
4. Add calibrated distance, run reports, and competition integrations.

