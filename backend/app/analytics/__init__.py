"""Analytics engine (Phase 5).

Every number shown in the progress screens and given to the AI coach is computed here,
deterministically, from the database. Pure calculation functions (strength, volume, muscles,
body) take plain values so they can be unit-tested by hand; `data.py` loads the rows they need.

Counting rules (see docs/api-contracts.md):
* only sessions with status `completed` count, dated by `started_at`;
* only sets with `is_completed` true and `set_type` other than `warmup` count;
* weights are converted with `app.utils.units` into the user's profile weight unit.
"""
