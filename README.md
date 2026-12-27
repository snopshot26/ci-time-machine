# CI Time Machine

**You cut four minutes of tests. Why is CI still taking ten minutes?**

Drag a job on the timeline, watch the critical path change, then give the planner a deadline. It finds the lowest-effort combination of upgrades and flags the jobs every feasible plan must change.

[**Open the simulator**](https://snopshot26.github.io/ci-time-machine/) · [Download the offline HTML](https://github.com/snopshot26/ci-time-machine/raw/refs/heads/main/docs/index.html) · [See the solver](src/engine.mjs)

![Build takes six minutes, followed by four minutes of browser tests. Halving the parallel unit tests saves no elapsed time. Halving the build as well brings the workflow down to seven minutes.](assets/timeline.gif)

## Try it in 30 seconds

Open **Web release**. Click a duration to enter seconds, drag a bar, or focus its handle and use the arrow keys. Hold Shift for ten-second steps.

| Experiment | Elapsed | Total runner time |
| --- | ---: | ---: |
| Original run | 10:00 | 18:00 |
| Set Unit tests to 240 seconds | 10:00 | 14:00 |
| Also set Build to 180 seconds | 7:00 | 11:00 |

Browser tests wait for Build. Unit tests run independently. That is why the first change frees a runner four minutes earlier while you still wait ten minutes for the result.

Press **Reset times** and **Apply plan** to reach the same answer automatically. Change the target to **4:00**. Even with every available upgrade, Build and Browser tests need five minutes together.

## Bring your own GitHub Actions run

From a repository with the [GitHub CLI](https://cli.github.com/manual/gh_run_view) installed and authenticated, choose a successful run and replace RUN_ID below.

```sh
gh run list --limit 5
gh run view RUN_ID --json jobs > run.json
```

1. Choose **Import run** and select the file or paste its contents. Use 1–16 completed, successful jobs with unique names.
2. In **Edit jobs**, check the prerequisites for each job using the workflow’s `needs` entries. The export omits these links. Until you map them, the simulator assumes independent jobs.
3. Set a realistic faster time and effort for each job. Imports start with a 50% duration rounded up and one point of effort. Set both times equal to lock a job.
4. Enter the deadline as `min:sec` or total seconds. **Apply plan** replaces the current experiment. **Export JSON** saves your scenario, including dependencies and manual edits, for later import.

The page processes data locally in memory. Reloading clears unsaved changes. The exported file includes job names, so review it before sharing. You can also write a [small JSON project](examples/release.json) by hand. All durations are whole seconds.

### A real run

The **GNSS Engine** example uses [run #52159697007](https://github.com/snopshot26/GNSS-Triangulation-Engine/actions/runs/52159697007). The [fixture](examples/gnss.json) contains only job names, outcomes and timestamps. Both jobs started together. The backend took 24 seconds, the frontend took 98. Set the backend to two seconds and the workflow still takes 98 seconds. A one-minute target requires work on the frontend. The suggested 49 seconds is a hypothetical upgrade.

## How the planner works

- **Timeline.** Each job starts as soon as its last prerequisite finishes. A reverse pass highlights every critical path, including ties. Runner time sums job durations, while elapsed time measures the last finish.
- **Plans.** Each job has two choices, original or faster. The solver searches at most 65,536 combinations, pruning branches that already exceed the best effort. It minimizes total effort, breaking ties by elapsed time. Manual drags can explore any shorter time. The planner always works from the original times.
- **Required jobs.** Keep one job at its original time and speed up every other job. If the deadline is missed, that job is required. Several combinations may work, even if no individual change is required.
- **Limits.** The model assumes unlimited runners, fixed dependencies and zero dispatch delay. Observed span runs from the first recorded job start to the last finish. Queues, concurrency limits, retries and conditional jobs can make real runs differ. Effort points are your estimates. The tool never edits a workflow.

## Develop locally

No package install or server required. Open [docs/index.html](docs/index.html) directly in a browser. To modify the app, use Node.js 22 or newer.

```sh
node --test
node build.mjs
```

Edit [src](src), then commit the rebuilt HTML alongside the sources. CI checks the generated file and compares the solver against an independent exhaustive reference on small graphs. The optional [README animation generator](tools/animate.py) uses Python and Pillow 11+.

Built by [SnopShot](https://github.com/snopshot26).
