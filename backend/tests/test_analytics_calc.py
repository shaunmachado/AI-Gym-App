"""Unit tests for the pure analytics functions, with hand-calculated numbers."""

from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

import pytest

from app.analytics.body import rolling_average
from app.analytics.data import MuscleLink
from app.analytics.muscles import balance_checks, compare_balance, tally_muscle_sets
from app.analytics.ranges import TimeRange, range_start, week_start, week_starts, weeks_in_window
from app.analytics.strength import (
    average_reps_per_set,
    average_working_weight,
    epley_1rm,
    estimate_1rm,
    improvement_pct,
    max_reps_at_weight,
)
from app.analytics.volume import session_volume, set_volume
from app.models.enums import MuscleRole, TrackingMethod
from app.services.analytics_service import current_streak_weeks

D = Decimal


def test_epley_formula():
    # 175 x 8: 175 * (1 + 8/30) = 221.666...
    assert epley_1rm(175, 8).quantize(D("0.01")) == D("221.67")
    # 100 x 5: 100 * (1 + 5/30) = 116.666...
    assert epley_1rm(100, 5).quantize(D("0.01")) == D("116.67")
    # 180 x 10: 180 * 4/3 = 240
    assert epley_1rm(180, 10) == D("240")


def test_single_rep_returns_the_weight():
    assert estimate_1rm(D("142.5"), 1).value == D("142.5")


def test_e1rm_unreliable_for_high_reps_and_non_weight_methods():
    high = estimate_1rm(100, 13)
    assert high.value is None and not high.reliable and "12" in (high.reason or "")
    assert estimate_1rm(100, 12).reliable
    for method in (TrackingMethod.REPS_ONLY, TrackingMethod.ASSISTED_BODYWEIGHT, TrackingMethod.DURATION):
        result = estimate_1rm(100, 5, method)
        assert result.value is None and not result.reliable
    assert estimate_1rm(None, 5).value is None
    assert estimate_1rm(100, 0).value is None


def test_volume():
    assert set_volume(175, 8) == D(1400)
    assert set_volume(None, 8) == 0
    # The spec's bench example: 175 x 8 + 175 x 7 = 2625
    assert session_volume([(175, 8), (175, 7)]) == D(2625)
    assert session_volume([]) == 0


def test_averages_and_improvement():
    assert average_working_weight([D(175), D(175), D(180), None]) == D("176.6666666666666666666666667")
    assert average_reps_per_set([8, 7, 6]) == D(7)
    assert average_working_weight([]) is None
    assert improvement_pct(D(200), D(220)) == D(10)
    assert improvement_pct(D(200), D(190)) == D(-5)
    assert improvement_pct(None, D(1)) is None and improvement_pct(D(0), D(5)) is None


def test_max_reps_at_weight():
    sets = [(D(175), 8), (D(175), 7), (D(180), 6), (None, 20)]
    assert max_reps_at_weight(sets, D(175)) == 8
    assert max_reps_at_weight(sets, D("180.00")) == 6
    assert max_reps_at_weight(sets, D(200)) is None


def test_ranges_and_weeks():
    now = datetime(2026, 12, 15, 12, tzinfo=UTC)
    assert range_start(TimeRange.D7, now) == now - timedelta(days=7)
    assert range_start(TimeRange.M6, now) == now - timedelta(days=182)
    assert range_start(TimeRange.ALL, now) is None
    assert week_start(date(2026, 12, 15)) == date(2026, 12, 14)
    assert week_start(date(2026, 12, 13)) == date(2026, 12, 7)  # Sunday belongs to the week before
    assert week_starts(date(2026, 11, 30), date(2026, 12, 15)) == [
        date(2026, 11, 30),
        date(2026, 12, 7),
        date(2026, 12, 14),
    ]
    assert weeks_in_window(now - timedelta(days=30), now, None) == pytest.approx(30 / 7)
    assert weeks_in_window(None, now, None) == 1.0
    assert weeks_in_window(None, now, now - timedelta(days=3)) == 1.0  # at least one week


def test_streak():
    today = date(2026, 12, 15)  # week of Dec 14
    assert current_streak_weeks([date(2026, 12, 1), date(2026, 12, 12)], today) == 2  # no workout yet this week
    assert current_streak_weeks([date(2026, 12, 1), date(2026, 12, 12), date(2026, 12, 14)], today) == 3
    assert current_streak_weeks([date(2026, 11, 20), date(2026, 12, 12)], today) == 1  # gap in the week of Nov 30
    assert current_streak_weeks([date(2026, 12, 1)], today) == 0
    assert current_streak_weeks([], today) == 0


def test_rolling_average_uses_a_trailing_time_window():
    t0 = datetime(2026, 12, 1, 8, tzinfo=UTC)
    points = [
        (t0, D(200)),
        (t0 + timedelta(days=2), D(202)),
        (t0 + timedelta(days=6), D(198)),
        (t0 + timedelta(days=7), D(196)),  # the first point is exactly 7 days old, so it drops out
    ]
    averages = rolling_average(points)
    assert averages[0] == D(200)
    assert averages[1] == D(201)
    assert averages[2] == D(200)
    assert averages[3].quantize(D("0.01")) == D("198.67")  # (202 + 198 + 196) / 3
    assert rolling_average([]) == []


def test_muscle_tally_direct_and_indirect():
    links = {
        1: [MuscleLink("chest", "Chest", MuscleRole.PRIMARY), MuscleLink("triceps", "Triceps", MuscleRole.SECONDARY)],
        2: [MuscleLink("triceps", "Triceps", MuscleRole.PRIMARY), MuscleLink("cardio", "Cardio", MuscleRole.PRIMARY)],
    }
    tallies = tally_muscle_sets([1, 1, 1, 2, 2], links)
    assert tallies["chest"].direct_sets == 3 and tallies["chest"].indirect_sets == 0
    assert tallies["triceps"].direct_sets == 2 and tallies["triceps"].indirect_sets == 3
    assert tallies["triceps"].weighted_sets == D("3.5")  # 2 + 0.5 x 3
    assert "cardio" not in tallies


def test_balance_checks():
    balanced = compare_balance("k", "K", "push", D(12), "pull", D(11), D("0.67"), D("1.5"), "a", "b")
    assert balanced.status == "balanced" and not balanced.flagged
    heavy = compare_balance("k", "K", "push", D(18), "pull", D(8), D("0.67"), D("1.5"), "add rows", "b")
    assert heavy.flagged and heavy.ratio == D("2.25") and "add rows" in heavy.explanation
    light = compare_balance("k", "K", "push", D(4), "pull", D(10), D("0.67"), D("1.5"), "a", "add pressing")
    assert light.flagged and "add pressing" in light.explanation
    none = compare_balance("k", "K", "quad", D(6), "hamstring", D(0), D("0.5"), D("2"), "add curls", "b")
    assert none.flagged and none.ratio is None
    few = compare_balance("k", "K", "push", D(3), "pull", D(0), D("0.67"), D("1.5"), "a", "b")
    assert few.status == "insufficient_data" and not few.flagged
    assert [c.key for c in balance_checks(0, 0, {})] == ["push_pull", "quads_hamstrings", "biceps_triceps"]
