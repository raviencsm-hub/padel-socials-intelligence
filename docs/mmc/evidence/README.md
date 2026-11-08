# ProSmash simulation v2

Read REPORT.md for decisions, assumptions, failures and full results.
This replaces the earlier three-court simulation, whose timing and fairness accounting had defects.

Run with Node.js 18+; no packages or network access are needed:

    node simulate.mjs --seed 20261110 --runs 500 --out results
    node validate_eventlog.mjs results

Optional --only LIVE_N25_C4,FLEXIBLE_FAIRNESS selects scenario IDs for a quick check.
The full run is 42 scenarios x 500 four-week seasons = 21,000 seasons.
Result rows are reproducible by scenario and replicate for the same code, seed and run count.
CSV/JSON summary rows retain null/blank when a comparable cohort is unavailable.
season_metrics.csv contains all season-level outcomes. Percentiles describe variation between
seasons, not confidence limits for a forecast. config.json records all scenario settings.

The illustrative event log is BOOKING_WINDOWS replicate 0. Run the validator against
this bundle directory to reconcile its events, player statistics and weekly totals:

    node validate_eventlog.mjs .

simulate.mjs covers modeled scheduling logic. It is not a production web application.
