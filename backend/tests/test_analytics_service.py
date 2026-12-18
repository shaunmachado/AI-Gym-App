"""Analytics numbers checked by hand against a fixed "now" (Tuesday 2026-12-15 12:00 UTC)."""

from datetime import date
from decimal import Decimal

import pytest

from app.analytics.ranges import TimeRange
from app.analytics.records import update_personal_records
from app.models import BodyMeasurement
from app.models.enums import SetType, WeightUnit, WorkoutStatus
from app.services import analytics_service as svc
from app.utils.errors import NotFoundError
from tests.analytics_helpers import NOW, S, at, log_workout, make_user

LB_PER_KG = 1 / 0.45359237


@pytest.fixture
def bench_history(client, db, library):
    """A lb user's bench press: two lb sessions, one kg session, plus noise that must not count."""
    _, user = make_user(client, db, "bench@example.com")
    bench = library["barbell-bench-press"]
    sessions = [
        # 175 x 8 + 175 x 7 = 2625 (the warm-up is excluded)
        log_workout(db, user, at(12, 1), [(bench, [S(95, 10, type=SetType.WARMUP), S(175, 8), S(175, 7)])]),
        # 180 x 8 + 180 x 6 = 2520
        log_workout(db, user, at(12, 8), [(bench, [S(180, 8), S(180, 6)])]),
        # 100 kg x 5 = 500 kg = 1102.31 lb
        log_workout(db, user, at(12, 12), [(bench, [S(100, 5, unit="kg"), S(110, 5, unit="kg", done=False)])]),
    ]
    for session in sessions:
        update_personal_records(db, session)
    # Not counted: an unfinished workout and an abandoned one.
    log_workout(db, user, at(12, 13), [(bench, [S(300, 8)])], status=WorkoutStatus.IN_PROGRESS)
    log_workout(db, user, at(12, 14), [(bench, [S(300, 8)])], status=WorkoutStatus.ABANDONED)
    return user, bench


def test_strength_series_and_summary(db, bench_history):
    user, bench = bench_history
    result = svc.get_strength(db, user, bench, TimeRange.D30, now=NOW)
    assert result.unit == WeightUnit.LB
    assert [p.date for p in result.points] == [date(2026, 12, 1), date(2026, 12, 8), date(2026, 12, 12)]
    assert [p.volume for p in result.points] == [2625.0, 2520.0, pytest.approx(500 * LB_PER_KG, abs=0.01)]
    assert [p.best_e1rm for p in result.points] == [221.67, 228.0, pytest.approx(116.6667 * LB_PER_KG, abs=0.01)]
    assert [p.max_weight for p in result.points] == [175.0, 180.0, 220.46]
    assert [p.sets for p in result.points] == [2, 2, 1]
    assert (result.points[0].top_set_weight, result.points[0].top_set_reps) == (175.0, 8)

    summary = result.summary
    assert summary.sessions == 3
    assert summary.best_e1rm == 257.21  # 116.67 kg
    assert summary.max_weight == 220.46
    assert summary.total_volume == pytest.approx(2625 + 2520 + 1102.31, abs=0.01)
    # (257.21 - 221.67) / 221.67 = 16.0 %
    assert summary.improvement_basis == "estimated_1rm" and summary.improvement_pct == 16.0
    assert summary.pr_count == 4 + 4 + 3
    assert summary.frequency_per_week == round(3 / (30 / 7), 2)
    assert "estimate" in result.e1rm_note.lower()

    # A 7 day window starts Dec 8 12:00, so it sees the Dec 8 18:00 and Dec 12 sessions.
    assert svc.get_strength(db, user, bench, TimeRange.D7, now=NOW).summary.sessions == 2


def test_kg_user_sees_kg(client, db, bench_history):
    user, bench = bench_history
    user.profile.weight_unit = WeightUnit.KG
    db.flush()
    points = svc.get_strength(db, user, bench, TimeRange.D30, now=NOW).points
    assert points[0].volume == pytest.approx(2625 * 0.45359237, abs=0.01)  # 1190.68 kg
    assert points[2].max_weight == 100.0 and points[2].volume == 500.0


def test_exercise_analytics(db, bench_history):
    user, bench = bench_history
    a = svc.get_exercise_analytics(db, user, bench, TimeRange.ALL, now=NOW)
    assert a.sessions == 3 and a.total_sets == 5
    assert (a.max_weight.weight, a.max_weight.reps) == (220.46, 5)
    assert [(r.weight, r.reps) for r in a.max_reps_at_weight] == [(220.46, 5), (180.0, 8), (175.0, 8)]
    assert a.best_e1rm.value == 257.21 and a.best_e1rm.reps == 5
    assert [p.value for p in a.e1rm_trend] == [221.67, 228.0, 257.21]
    # (175 + 175 + 180 + 180 + 220.462) / 5 = 186.09
    assert a.average_working_weight == 186.09
    assert a.average_reps_per_set == 6.8  # (8 + 7 + 8 + 6 + 5) / 5
    assert a.total_volume == pytest.approx(6247.31, abs=0.01)
    assert a.improvement_pct == 16.0
    # All time starts at the first session (Dec 1 18:00), 13.75 days before now = 1.96 weeks.
    assert a.frequency_per_week == round(3 / (13.75 / 7), 2)


def test_dashboard(db, bench_history):
    user, _ = bench_history
    db.add_all(
        [
            BodyMeasurement(user_id=user.id, measured_at=at(12, 10, 8), body_weight=Decimal(200), weight_unit="lb"),
            BodyMeasurement(user_id=user.id, measured_at=at(12, 14, 8), body_weight=Decimal(90), weight_unit="kg"),
        ]
    )
    db.flush()
    d = svc.get_dashboard(db, user, TimeRange.D30, now=NOW)
    assert d.workouts == 3 and d.total_sets == 5
    assert d.total_volume == pytest.approx(6247.31, abs=0.01)
    assert d.current_streak_weeks == 2  # weeks of Nov 30 and Dec 7; nothing yet this week
    weeks = {w.week_start: w.workouts for w in d.workouts_per_week}
    assert weeks[date(2026, 11, 30)] == 1 and weeks[date(2026, 12, 7)] == 2 and weeks[date(2026, 12, 14)] == 0
    assert d.workouts_per_week[0].week_start == date(2026, 11, 9)  # the week containing Nov 15
    assert len(d.recent_records) == 5
    assert d.recent_records[0].achieved_at == at(12, 12)
    assert d.body_weight.latest == pytest.approx(90 * LB_PER_KG, abs=0.01)  # 198.42 lb
    assert d.body_weight.rolling_avg_7d == pytest.approx((200 + 90 * LB_PER_KG) / 2, abs=0.01)


def test_volume_by_week(db, bench_history):
    user, _ = bench_history
    v = svc.get_volume(db, user, TimeRange.ALL, now=NOW)
    assert [(w.week_start, w.volume, w.sets, w.workouts) for w in v.weeks] == [
        (date(2026, 11, 30), 2625.0, 2, 1),
        (date(2026, 12, 7), pytest.approx(2520 + 1102.31, abs=0.01), 3, 2),
        (date(2026, 12, 14), 0.0, 0, 0),
    ]


def test_personal_records_listing(db, bench_history):
    user, bench = bench_history
    records = svc.list_personal_records(db, user, exercise_id=bench)
    assert len(records) == 11
    assert records[0].achieved_at >= records[-1].achieved_at
    e1rm_kg = next(r for r in records if r.record_type == "estimated_1rm" and r.achieved_at == at(12, 12))
    assert e1rm_kg.is_estimate and e1rm_kg.unit == WeightUnit.LB and e1rm_kg.value == 257.21
    reps = next(r for r in records if r.record_type == "max_reps_at_weight" and r.achieved_at == at(12, 12))
    assert reps.value == 5 and reps.unit == WeightUnit.LB and reps.weight == 220.46 and reps.exercise_name
    with pytest.raises(NotFoundError):
        svc.list_personal_records(db, user, exercise_id=999_999)


def test_muscle_groups(client, db, library):
    _, user = make_user(client, db, "muscles@example.com")
    bench, row, ext = library["barbell-bench-press"], library["barbell-row"], library["leg-extension"]
    log_workout(db, user, at(12, 1), [(bench, [S(135, 10, type=SetType.WARMUP)] + [S(185, 8)] * 3)])
    log_workout(db, user, at(12, 9), [(bench, [S(185, 8)] * 3), (row, [S(135, 10)] * 2), (ext, [S(100, 12)] * 6)])
    log_workout(db, user, at(12, 10), [(row, [S(135, 10)] * 10)], status=WorkoutStatus.IN_PROGRESS)
    log_workout(db, user, at(10, 1), [(library["seated-leg-curl"], [S(80, 10)] * 3)])  # outside 30 days

    m = svc.get_muscle_groups(db, user, TimeRange.D30, now=NOW)
    stats = {s.slug: s for s in m.muscles}
    assert (stats["chest"].direct_sets, stats["chest"].indirect_sets) == (6, 0)
    assert (stats["triceps"].direct_sets, stats["triceps"].indirect_sets, stats["triceps"].weighted_sets) == (0, 6, 3.0)
    assert (stats["upper_back"].direct_sets, stats["lats"].direct_sets, stats["biceps"].indirect_sets) == (2, 2, 2)
    assert stats["quads"].direct_sets == 6
    # Weighted total: chest 6 + quads 6 + front delts 3 + triceps 3 + upper back 2 + lats 2
    # + biceps 1 + rear delts 1 + lower back 1 = 25, so chest is 24 %.
    assert stats["chest"].distribution_pct == 24.0
    assert m.weeks_in_range == round(30 / 7, 2)
    assert stats["chest"].weekly_direct_sets == round(6 / (30 / 7), 1)  # 1.4
    assert stats["chest"].last_trained == date(2026, 12, 9) and stats["chest"].days_since_trained == 6
    assert "hamstrings" not in stats  # trained only before the window
    assert m.muscles[0].slug in ("chest", "quads")
    assert m.direct_set_weight == 1.0 and m.indirect_set_weight == 0.5 and "0.5" in m.rule

    week = next(w for w in m.weekly if w.week_start == date(2026, 12, 7))
    assert week.muscles["chest"].direct == 3 and week.muscles["front_delts"].weighted == 1.5

    balance = {b.key: b for b in m.balance}
    assert balance["push_pull"].flagged and balance["push_pull"].ratio == 3.0  # 6 push vs 2 pull sets
    assert balance["quads_hamstrings"].flagged and balance["quads_hamstrings"].ratio is None
    assert balance["biceps_triceps"].status == "insufficient_data"  # 1 + 3 weighted sets
    assert all(b.explanation for b in m.balance)


def test_body_weight_series(client, db):
    _, user = make_user(client, db, "scale@example.com")
    for day, weight, unit in [(1, 210, "lb"), (8, 200, "lb"), (10, 202, "lb"), (14, 198, "lb"), (15, 90, "kg")]:
        db.add(
            BodyMeasurement(user_id=user.id, measured_at=at(12, day, 7), body_weight=Decimal(weight), weight_unit=unit)
        )
    db.add(BodyMeasurement(user_id=user.id, measured_at=at(12, 9, 7), waist=Decimal(34), length_unit="in"))
    db.flush()
    b = svc.get_body_weight(db, user, TimeRange.D7, now=NOW)  # since Dec 8 12:00
    assert [p.weight for p in b.points] == [202.0, 198.0, pytest.approx(198.42, abs=0.01)]
    # Dec 10 average includes Dec 8 (outside the range, inside the 7 day window): (200 + 202) / 2.
    # On Dec 15 07:00 the Dec 8 07:00 entry is exactly 7 days old and drops out.
    assert [p.rolling_avg_7d for p in b.points] == [
        201.0,
        200.0,
        pytest.approx((202 + 198 + 198.416) / 3, abs=0.01),
    ]
    assert b.latest == pytest.approx(198.42, abs=0.01)
    assert b.change == pytest.approx(198.42 - 202, abs=0.01)
