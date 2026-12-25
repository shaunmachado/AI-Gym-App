"""Body measurement CRUD."""

from app.models.enums import WeightUnit
from tests.analytics_helpers import make_user

URL = "/api/v1/body-measurements"


def test_requires_auth(client):
    assert client.get(URL).status_code == 401
    assert client.post(URL, json={"body_weight": 180}).status_code == 401


def test_create_defaults_units_from_profile(client, db):
    headers, _ = make_user(client, db, "body@example.com", unit=WeightUnit.KG)
    created = client.post(URL, headers=headers, json={"body_weight": 82.5, "waist": 84, "body_fat_pct": 15.5})
    assert created.status_code == 201, created.text
    body = created.json()
    assert body["body_weight"] == 82.5 and body["weight_unit"] == "kg"
    assert body["waist"] == 84 and body["length_unit"] == "in"  # profile default length unit
    assert body["custom"] == {} and body["measured_at"]


def test_create_validation(client, db):
    headers, _ = make_user(client, db, "body-v@example.com")
    assert client.post(URL, headers=headers, json={}).status_code == 422
    assert client.post(URL, headers=headers, json={"notes": "felt good"}).status_code == 422
    assert client.post(URL, headers=headers, json={"body_weight": -1}).status_code == 422
    assert client.post(URL, headers=headers, json={"body_fat_pct": 90}).status_code == 422
    assert client.post(URL, headers=headers, json={"body_weight": 180, "weight_unit": "stone"}).status_code == 422
    assert client.post(URL, headers=headers, json={"custom": {"": 3}}).status_code == 422
    custom = client.post(URL, headers=headers, json={"custom": {"neck": 38.5}, "measured_at": "2026-12-01T08:00:00Z"})
    assert custom.status_code == 201 and custom.json()["custom"] == {"neck": 38.5}


def test_custom_values_must_be_finite_numbers_from_0_to_10000(client, db):
    """JSON can carry NaN and 1e999. Neither is a measurement, and the json column cannot hold NaN."""
    headers, _ = make_user(client, db, "body-nan@example.com")
    as_json = headers | {"content-type": "application/json"}
    entry = client.post(URL, headers=headers, json={"custom": {"neck": 38.5}}).json()
    for number in (b"NaN", b"1e999", b"Infinity", b"-Infinity"):
        body = b'{"custom": {"neck": %s}}' % number
        created = client.post(URL, content=body, headers=as_json)
        patched = client.patch(f"{URL}/{entry['id']}", content=body, headers=as_json)
        assert (created.status_code, patched.status_code) == (422, 422), number
        # One sentence: the usual list of errors would have to repeat a number JSON cannot carry.
        assert "not finite" in created.json()["detail"] and "not finite" in patched.json()["detail"]
    page = client.get(URL, headers=headers).json()
    assert page["total"] == 1 and page["items"][0]["custom"] == {"neck": 38.5}

    # Both ends of the range are measurements; a cent outside it is not.
    ends = client.post(URL, headers=headers, json={"custom": {"low": 0, "high": 10000}})
    assert ends.status_code == 201 and ends.json()["custom"] == {"low": 0, "high": 10000}
    assert client.post(URL, headers=headers, json={"custom": {"low": -0.01}}).status_code == 422
    assert client.post(URL, headers=headers, json={"custom": {"high": 10000.01}}).status_code == 422
    for cleared in (None, {}):
        patched = client.patch(f"{URL}/{ends.json()['id']}", headers=headers, json={"custom": cleared, "waist": 33})
        assert patched.status_code == 200 and patched.json()["custom"] == {}


def test_list_update_delete(client, db):
    headers, _ = make_user(client, db, "body-crud@example.com")
    older = client.post(URL, headers=headers, json={"body_weight": 182, "measured_at": "2026-12-01T08:00:00Z"}).json()
    newer = client.post(URL, headers=headers, json={"body_weight": 180, "measured_at": "2026-12-08T08:00:00Z"}).json()

    page = client.get(URL, headers=headers).json()
    assert page["total"] == 2 and [m["id"] for m in page["items"]] == [newer["id"], older["id"]]

    patched = client.patch(f"{URL}/{older['id']}", headers=headers, json={"body_weight": 81, "weight_unit": "kg"})
    assert patched.status_code == 200 and patched.json()["weight_unit"] == "kg"
    # Clearing the only value is refused; clearing the weight while adding a waist clears the unit too.
    assert client.patch(f"{URL}/{older['id']}", headers=headers, json={"body_weight": None}).status_code == 422
    swapped = client.patch(f"{URL}/{older['id']}", headers=headers, json={"body_weight": None, "waist": 33}).json()
    assert swapped["weight_unit"] is None and swapped["length_unit"] == "in"
    assert client.patch(f"{URL}/{older['id']}", headers=headers, json={"measured_at": None}).status_code == 422

    assert client.delete(f"{URL}/{newer['id']}", headers=headers).status_code == 204
    assert client.get(URL, headers=headers).json()["total"] == 1
    assert client.delete(f"{URL}/{newer['id']}", headers=headers).status_code == 404


def test_measurements_are_private(client, db):
    alice, _ = make_user(client, db, "alice-b@example.com")
    bob, _ = make_user(client, db, "bob-b@example.com")
    entry = client.post(URL, headers=alice, json={"body_weight": 150}).json()
    assert client.get(URL, headers=bob).json()["total"] == 0
    assert client.patch(f"{URL}/{entry['id']}", headers=bob, json={"body_weight": 1}).status_code == 404
    assert client.delete(f"{URL}/{entry['id']}", headers=bob).status_code == 404
    assert client.get("/api/v1/analytics/body-weight", headers=bob).json()["points"] == []
    assert client.get("/api/v1/analytics/body-weight", headers=alice).json()["latest"] == 150
