"""Builds the analytics responses from the analytics engine (`app.analytics`)."""

from collections import defaultdict
from collections.abc import Sequence
from datetime import date, datetime, timedelta
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.analytics import body as body_calc
from app.analytics import muscles as muscle_calc
from app.analytics.data import (
    WorkSet,
    completed_session_starts,
    last_session_by_exercise,
    load_muscle_links,
    load_sets,
    user_weight_unit,
)
from app.analytics.ranges import TimeRange, range_start, to_utc_date, utcnow, week_start, week_starts, weeks_in_window
from app.analytics.strength import WEIGHT_BASED_METHODS, average, estimate_1rm, improvement_pct
from app.analytics.volume import set_volume
from app.models import BodyMeasurement, Exercise, PersonalRecord, User, WorkoutExercise, WorkoutSet
from app.models.enums import RecordType, WeightUnit
from app.schemas.analytics import (
    BalanceRead,
    BestEstimate,
    BodyWeightPoint,
    BodyWeightRead,
    BodyWeightSummary,
    DashboardRead,
    EstimatePoint,
    ExerciseAnalyticsRead,
    MuscleGroupsRead,
    MuscleGroupStat,
    MuscleWeek,
    MuscleWeekCount,
    PersonalRecordRead,
    StrengthPoint,
    StrengthRead,
    StrengthSummary,
    VolumeRead,
    VolumeWeek,
    WeekCount,
    WeightAtReps,
)
from app.services.exercise_service import get_visible_exercise
from app.utils.units import convert

E1RM_NOTE = (
    "Estimated 1RM uses the Epley formula, weight x (1 + reps / 30). It is an estimate, only "
    "computed for weight-based exercises and sets of 12 reps or fewer."
)
RECENT_RECORDS = 5


def _num(value: Decimal | None, places: int = 2) -> float | None:
    return None if value is None else round(float(value), places)


def _volume(s: WorkSet) -> Decimal:
    """Weight x reps for sets whose weight is external load; 0 otherwise."""
    return set_volume(s.weight, s.reps) if s.tracking_method in WEIGHT_BASED_METHODS else Decimal(0)


def _e1rm(s: WorkSet) -> Decimal | None:
    return estimate_1rm(s.weight, s.reps, s.tracking_method).value


def _load_weight(s: WorkSet) -> Decimal | None:
    return s.weight if s.tracking_method in WEIGHT_BASED_METHODS and s.weight is not None and s.weight > 0 else None


# --- personal records -----------------------------------------------------------------------


def list_personal_records(
    db: Session,
    user: User,
    *,
    exercise_id: int | None = None,
    since: datetime | None = None,
    limit: int = 50,
) -> list[PersonalRecordRead]:
    unit = user_weight_unit(user)
    query = (
        select(PersonalRecord, Exercise.name, WorkoutSet, WorkoutExercise.session_id)
        .join(Exercise, PersonalRecord.exercise_id == Exercise.id)
        .join(WorkoutSet, PersonalRecord.workout_set_id == WorkoutSet.id)
        .join(WorkoutExercise, WorkoutSet.workout_exercise_id == WorkoutExercise.id)
        .where(PersonalRecord.user_id == user.id)
        .order_by(PersonalRecord.achieved_at.desc(), PersonalRecord.id.desc())
        .limit(limit)
    )
    if exercise_id is not None:
        get_visible_exercise(db, user, exercise_id)
        query = query.where(PersonalRecord.exercise_id == exercise_id)
    if since is not None:
        query = query.where(PersonalRecord.achieved_at >= since)
    records: list[PersonalRecordRead] = []
    for pr, name, workout_set, session_id in db.execute(query):
        is_reps = pr.record_type == RecordType.MAX_REPS_AT_WEIGHT
        value = pr.value if is_reps or pr.weight_unit is None else convert(pr.value, pr.weight_unit, unit)
        set_weight = (
            convert(workout_set.weight, workout_set.weight_unit, unit)
            if workout_set.weight is not None and workout_set.weight_unit is not None
            else None
        )
        records.append(
            PersonalRecordRead(
                id=pr.id,
                exercise_id=pr.exercise_id,
                exercise_name=name,
                record_type=pr.record_type,
                value=_num(value) or 0.0,
                unit=unit,
                weight=_num(set_weight),
                reps=workout_set.reps,
                is_estimate=pr.record_type == RecordType.ESTIMATED_1RM,
                workout_set_id=pr.workout_set_id,
                session_id=session_id,
                achieved_at=pr.achieved_at,
            )
        )
    return records


# --- dashboard and volume -------------------------------------------------------------------


def current_streak_weeks(session_days: Sequence[date], today: date) -> int:
    """Consecutive ISO weeks with at least one completed workout, ending this week
    (or last week, if nothing has been logged yet this week)."""
    weeks = {week_start(day) for day in session_days}
    current = week_start(today)
    if current not in weeks:
        current = date.fromordinal(current.toordinal() - 7)
    streak = 0
    while current in weeks:
        streak += 1
        current = date.fromordinal(current.toordinal() - 7)
    return streak


def _week_axis(since: datetime | None, now: datetime, first: datetime | None) -> list[date]:
    begin = since or first
    return week_starts(to_utc_date(begin), to_utc_date(now)) if begin is not None else []


def get_dashboard(db: Session, user: User, time_range: TimeRange, now: datetime | None = None) -> DashboardRead:
    now = now or utcnow()
    unit = user_weight_unit(user)
    since = range_start(time_range, now)
    all_starts = completed_session_starts(db, user.id)
    starts = [s for s in all_starts if since is None or s >= since]
    sets = load_sets(db, user.id, unit, since=since)

    per_week: dict[date, int] = defaultdict(int)
    for start in starts:
        per_week[week_start(to_utc_date(start))] += 1
    axis = _week_axis(since, now, all_starts[0] if all_starts else None)

    return DashboardRead(
        range=time_range,
        unit=unit,
        workouts=len(starts),
        total_volume=_num(sum((_volume(s) for s in sets), Decimal(0))) or 0.0,
        total_sets=len(sets),
        current_streak_weeks=current_streak_weeks([to_utc_date(s) for s in all_starts], to_utc_date(now)),
        workouts_per_week=[WeekCount(week_start=week, workouts=per_week.get(week, 0)) for week in axis],
        recent_records=list_personal_records(db, user, since=since, limit=RECENT_RECORDS),
        body_weight=_body_weight_summary(db, user, unit),
    )


def get_volume(db: Session, user: User, time_range: TimeRange, now: datetime | None = None) -> VolumeRead:
    now = now or utcnow()
    unit = user_weight_unit(user)
    since = range_start(time_range, now)
    sets = load_sets(db, user.id, unit, since=since)
    volume: dict[date, Decimal] = defaultdict(Decimal)
    set_count: dict[date, int] = defaultdict(int)
    sessions: dict[date, set[int]] = defaultdict(set)
    for s in sets:
        week = week_start(s.day)
        volume[week] += _volume(s)
        set_count[week] += 1
        sessions[week].add(s.session_id)
    axis = _week_axis(since, now, sets[0].started_at if sets else None)
    return VolumeRead(
        range=time_range,
        unit=unit,
        group_by="week",
        weeks=[
            VolumeWeek(
                week_start=week,
                volume=_num(volume.get(week, Decimal(0))) or 0.0,
                sets=set_count.get(week, 0),
                workouts=len(sessions.get(week, ())),
            )
            for week in axis
        ],
    )


# --- strength and exercise analytics --------------------------------------------------------


def _per_session(sets: Sequence[WorkSet]) -> list[list[WorkSet]]:
    groups: dict[int, list[WorkSet]] = {}
    for s in sets:  # already ordered by session start
        groups.setdefault(s.session_id, []).append(s)
    return list(groups.values())


def _improvement(points: Sequence[tuple[Decimal | None, Decimal | None]]) -> tuple[Decimal | None, str | None]:
    """Improvement from the first to the last session: by best e1RM when at least two sessions
    have one, otherwise by max weight."""
    for index, basis in ((0, "estimated_1rm"), (1, "max_weight")):
        values = [p[index] for p in points if p[index] is not None]
        if len(values) >= 2:
            return improvement_pct(values[0], values[-1]), basis
    return None, None


def _pr_count(db: Session, user_id: int, exercise_id: int, since: datetime | None) -> int:
    query = select(func.count(PersonalRecord.id)).where(
        PersonalRecord.user_id == user_id, PersonalRecord.exercise_id == exercise_id
    )
    if since is not None:
        query = query.where(PersonalRecord.achieved_at >= since)
    return db.scalar(query) or 0


def _session_point(group: Sequence[WorkSet]) -> StrengthPoint:
    estimates = [e for e in (_e1rm(s) for s in group) if e is not None]
    loads = [w for w in (_load_weight(s) for s in group) if w is not None]
    top = max(
        (s for s in group if _load_weight(s) is not None),
        key=lambda s: (s.weight, s.reps or 0),
        default=None,
    )
    return StrengthPoint(
        date=group[0].day,
        session_id=group[0].session_id,
        best_e1rm=_num(max(estimates)) if estimates else None,
        max_weight=_num(max(loads)) if loads else None,
        volume=_num(sum((_volume(s) for s in group), Decimal(0))) or 0.0,
        sets=len(group),
        top_set_weight=_num(top.weight) if top else None,
        top_set_reps=top.reps if top else None,
    )


def _exercise_window(
    db: Session, user: User, exercise_id: int, time_range: TimeRange, now: datetime | None
) -> tuple[Exercise, WeightUnit, datetime, datetime | None, list[WorkSet]]:
    exercise = get_visible_exercise(db, user, exercise_id)
    now = now or utcnow()
    unit = user_weight_unit(user)
    since = range_start(time_range, now)
    return exercise, unit, now, since, load_sets(db, user.id, unit, since=since, exercise_id=exercise.id)


def get_strength(
    db: Session, user: User, exercise_id: int, time_range: TimeRange, now: datetime | None = None
) -> StrengthRead:
    exercise, unit, now, since, sets = _exercise_window(db, user, exercise_id, time_range, now)
    groups = _per_session(sets)
    points = [_session_point(group) for group in groups]
    raw = [
        (
            max((e for e in (_e1rm(s) for s in g) if e is not None), default=None),
            max((w for w in (_load_weight(s) for s in g) if w is not None), default=None),
        )
        for g in groups
    ]
    improvement, basis = _improvement(raw)
    weeks = weeks_in_window(since, now, sets[0].started_at if sets else None)
    best_e1rm = max((r[0] for r in raw if r[0] is not None), default=None)
    max_weight = max((r[1] for r in raw if r[1] is not None), default=None)
    return StrengthRead(
        exercise_id=exercise.id,
        exercise_name=exercise.name,
        tracking_method=exercise.tracking_method,
        range=time_range,
        unit=unit,
        e1rm_note=E1RM_NOTE,
        points=points,
        summary=StrengthSummary(
            sessions=len(groups),
            best_e1rm=_num(best_e1rm),
            max_weight=_num(max_weight),
            total_volume=_num(sum((_volume(s) for s in sets), Decimal(0))) or 0.0,
            improvement_pct=_num(improvement, 1),
            improvement_basis=basis,
            pr_count=_pr_count(db, user.id, exercise.id, since),
            frequency_per_week=round(len(groups) / weeks, 2),
        ),
    )


def get_exercise_analytics(
    db: Session, user: User, exercise_id: int, time_range: TimeRange, now: datetime | None = None
) -> ExerciseAnalyticsRead:
    exercise, unit, now, since, sets = _exercise_window(db, user, exercise_id, time_range, now)
    groups = _per_session(sets)

    loaded = [s for s in sets if _load_weight(s) is not None]
    heaviest = max(loaded, key=lambda s: (s.weight, s.reps or 0), default=None)

    best_reps: dict[Decimal, WorkSet] = {}
    for s in loaded:
        key = s.weight.quantize(Decimal("0.01")) if s.weight is not None else Decimal(0)
        if s.reps is not None and (key not in best_reps or s.reps > (best_reps[key].reps or 0)):
            best_reps[key] = s
    rep_maxima = [
        WeightAtReps(weight=_num(weight) or 0.0, reps=s.reps or 0, date=s.day)
        for weight, s in sorted(best_reps.items(), key=lambda item: item[0], reverse=True)
    ][:10]

    best_estimate: tuple[Decimal, WorkSet] | None = None
    trend: list[EstimatePoint] = []
    raw: list[tuple[Decimal | None, Decimal | None]] = []
    for group in groups:
        session_best: Decimal | None = None
        for s in group:
            estimate = _e1rm(s)
            if estimate is None:
                continue
            if session_best is None or estimate > session_best:
                session_best = estimate
            if best_estimate is None or estimate > best_estimate[0]:
                best_estimate = (estimate, s)
        if session_best is not None:
            trend.append(EstimatePoint(date=group[0].day, value=_num(session_best) or 0.0))
        raw.append((session_best, max((w for w in (_load_weight(s) for s in group) if w is not None), default=None)))

    improvement, basis = _improvement(raw)
    weeks = weeks_in_window(since, now, sets[0].started_at if sets else None)
    avg_weight = average(s.weight for s in loaded if s.weight is not None)
    avg_reps = average(s.reps for s in sets if s.reps is not None)
    return ExerciseAnalyticsRead(
        exercise_id=exercise.id,
        exercise_name=exercise.name,
        tracking_method=exercise.tracking_method,
        range=time_range,
        unit=unit,
        sessions=len(groups),
        total_sets=len(sets),
        max_weight=(
            WeightAtReps(weight=_num(heaviest.weight) or 0.0, reps=heaviest.reps or 0, date=heaviest.day)
            if heaviest
            else None
        ),
        max_reps_at_weight=rep_maxima,
        best_e1rm=(
            BestEstimate(
                value=_num(best_estimate[0]) or 0.0,
                weight=_num(best_estimate[1].weight) or 0.0,
                reps=best_estimate[1].reps or 0,
                date=best_estimate[1].day,
            )
            if best_estimate
            else None
        ),
        e1rm_trend=trend,
        e1rm_note=E1RM_NOTE,
        average_working_weight=_num(avg_weight),
        total_volume=_num(sum((_volume(s) for s in sets), Decimal(0))) or 0.0,
        average_reps_per_set=_num(avg_reps),
        frequency_per_week=round(len(groups) / weeks, 2),
        improvement_pct=_num(improvement, 1),
        improvement_basis=basis,
    )


# --- muscle groups --------------------------------------------------------------------------


def get_muscle_groups(db: Session, user: User, time_range: TimeRange, now: datetime | None = None) -> MuscleGroupsRead:
    now = now or utcnow()
    unit = user_weight_unit(user)
    since = range_start(time_range, now)
    sets = load_sets(db, user.id, unit, since=since)
    last_by_exercise = last_session_by_exercise(db, user.id)
    links = load_muscle_links(db, sorted({s.exercise_id for s in sets} | set(last_by_exercise)))

    tallies = muscle_calc.tally_muscle_sets((s.exercise_id for s in sets), links)
    weeks = Decimal(str(weeks_in_window(since, now, sets[0].started_at if sets else None)))
    total_weighted = sum((t.weighted_sets for t in tallies.values()), Decimal(0))

    last_trained: dict[str, date] = {}
    for exercise_id, last in last_by_exercise.items():
        for link in links.get(exercise_id, []):
            day = to_utc_date(last)
            if link.muscle_slug not in last_trained or day > last_trained[link.muscle_slug]:
                last_trained[link.muscle_slug] = day
    today = to_utc_date(now)

    stats = [
        MuscleGroupStat(
            slug=t.slug,
            name=t.name,
            direct_sets=t.direct_sets,
            indirect_sets=t.indirect_sets,
            weighted_sets=_num(t.weighted_sets) or 0.0,
            weekly_direct_sets=_num(t.direct_sets / weeks, 1) or 0.0,
            weekly_indirect_sets=_num(t.indirect_sets / weeks, 1) or 0.0,
            weekly_weighted_sets=_num(t.weighted_sets / weeks, 1) or 0.0,
            distribution_pct=(_num(t.weighted_sets / total_weighted * 100, 1) or 0.0) if total_weighted else 0.0,
            last_trained=last_trained.get(t.slug),
            days_since_trained=(today - last_trained[t.slug]).days if t.slug in last_trained else None,
        )
        for t in sorted(tallies.values(), key=lambda t: (-t.weighted_sets, t.slug))
    ]

    by_week: dict[date, list[int]] = defaultdict(list)
    for s in sets:
        by_week[week_start(s.day)].append(s.exercise_id)
    weekly = [
        MuscleWeek(
            week_start=week,
            muscles={
                slug: MuscleWeekCount(direct=t.direct_sets, indirect=t.indirect_sets, weighted=float(t.weighted_sets))
                for slug, t in sorted(muscle_calc.tally_muscle_sets(by_week.get(week, []), links).items())
            },
        )
        for week in _week_axis(since, now, sets[0].started_at if sets else None)
    ]

    push = sum(1 for s in sets if s.movement_pattern in muscle_calc.PUSH_PATTERNS)
    pull = sum(1 for s in sets if s.movement_pattern in muscle_calc.PULL_PATTERNS)
    balance = [
        BalanceRead(
            key=c.key,
            label=c.label,
            left_label=c.left_label,
            left_sets=float(c.left_sets),
            right_label=c.right_label,
            right_sets=float(c.right_sets),
            ratio=_num(c.ratio),
            healthy_min=float(c.healthy_range[0]),
            healthy_max=float(c.healthy_range[1]),
            status=c.status,
            flagged=c.flagged,
            explanation=c.explanation,
        )
        for c in muscle_calc.balance_checks(push, pull, tallies)
    ]
    return MuscleGroupsRead(
        range=time_range,
        weeks_in_range=round(float(weeks), 2),
        rule=muscle_calc.RULE_TEXT,
        direct_set_weight=float(muscle_calc.DIRECT_SET_WEIGHT),
        indirect_set_weight=float(muscle_calc.INDIRECT_SET_WEIGHT),
        muscles=stats,
        weekly=weekly,
        balance=balance,
    )


# --- body weight ----------------------------------------------------------------------------


def _weight_points(db: Session, user: User, unit: WeightUnit, since: datetime | None) -> list[tuple[datetime, Decimal]]:
    query = (
        select(BodyMeasurement.measured_at, BodyMeasurement.body_weight, BodyMeasurement.weight_unit)
        .where(
            BodyMeasurement.user_id == user.id,
            BodyMeasurement.body_weight.is_not(None),
            BodyMeasurement.weight_unit.is_not(None),
        )
        .order_by(BodyMeasurement.measured_at, BodyMeasurement.id)
    )
    if since is not None:
        # include the week before the window so the first rolling averages are complete
        query = query.where(BodyMeasurement.measured_at > since - timedelta(days=body_calc.ROLLING_WINDOW_DAYS))
    return [(moment, convert(weight, weight_unit, unit)) for moment, weight, weight_unit in db.execute(query)]


def get_body_weight(db: Session, user: User, time_range: TimeRange, now: datetime | None = None) -> BodyWeightRead:
    now = now or utcnow()
    unit = user_weight_unit(user)
    since = range_start(time_range, now)
    points = _weight_points(db, user, unit, since)
    averages = body_calc.rolling_average(points)
    shown = [
        BodyWeightPoint(measured_at=moment, weight=_num(weight) or 0.0, rolling_avg_7d=_num(avg) or 0.0)
        for (moment, weight), avg in zip(points, averages, strict=True)
        if since is None or moment >= since
    ]
    return BodyWeightRead(
        range=time_range,
        unit=unit,
        points=shown,
        latest=shown[-1].weight if shown else None,
        change=round(shown[-1].weight - shown[0].weight, 2) if len(shown) >= 2 else None,
    )


def _body_weight_summary(db: Session, user: User, unit: WeightUnit) -> BodyWeightSummary:
    latest = db.execute(
        select(BodyMeasurement.measured_at)
        .where(BodyMeasurement.user_id == user.id, BodyMeasurement.body_weight.is_not(None))
        .order_by(BodyMeasurement.measured_at.desc(), BodyMeasurement.id.desc())
        .limit(1)
    ).scalar()
    if latest is None:
        return BodyWeightSummary(unit=unit, latest=None, measured_at=None, rolling_avg_7d=None)
    points = [p for p in _weight_points(db, user, unit, latest) if p[0] <= latest]
    averages = body_calc.rolling_average(points)
    return BodyWeightSummary(
        unit=unit, latest=_num(points[-1][1]), measured_at=latest, rolling_avg_7d=_num(averages[-1])
    )
