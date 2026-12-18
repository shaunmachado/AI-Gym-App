"""Body weight trend helpers."""

from collections.abc import Sequence
from datetime import datetime, timedelta
from decimal import Decimal

ROLLING_WINDOW_DAYS = 7


def rolling_average(
    points: Sequence[tuple[datetime, Decimal]], window_days: int = ROLLING_WINDOW_DAYS
) -> list[Decimal]:
    """Trailing time-window mean for each point: the mean of all points measured in the
    `window_days` days up to and including it, i.e. measured_at in (t - window, t].

    `points` must be sorted by time. Using a time window (not "last 7 entries") means gaps in
    logging do not stretch the average over months.
    """
    window = timedelta(days=window_days)
    averages: list[Decimal] = []
    start = 0
    total = Decimal(0)
    for end, (moment, value) in enumerate(points):
        total += value
        while points[start][0] <= moment - window:
            total -= points[start][1]
            start += 1
        averages.append(total / (end - start + 1))
    return averages
