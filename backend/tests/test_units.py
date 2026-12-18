from decimal import Decimal

from app.utils.units import convert, round_weight, to_kg


def test_conversions():
    assert round_weight(to_kg(Decimal("185"), "lb")) == Decimal("83.91")
    assert round_weight(convert(Decimal("100"), "kg", "lb")) == Decimal("220.46")
    assert round_weight(convert(convert(Decimal("185"), "lb", "kg"), "kg", "lb")) == Decimal("185.00")
    assert to_kg(100, "kg") == Decimal("100")
