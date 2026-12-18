from tests.conftest import login, register


def test_read_and_update_profile(client, auth_headers):
    me = client.get("/api/v1/users/me", headers=auth_headers).json()
    assert me["email"] == "lifter@example.com"

    response = client.patch(
        "/api/v1/users/me",
        headers=auth_headers,
        json={
            "display_name": "Sam",
            "height_cm": "180.5",
            "current_weight_kg": "84.37",
            "weight_unit": "kg",
            "training_experience": "intermediate",
            "available_equipment": ["barbell", "dumbbell", "cable"],
            "available_days": [5, 1, 3, 1],
        },
    )
    assert response.status_code == 200, response.text
    profile = response.json()["profile"]
    assert profile["display_name"] == "Sam"
    assert profile["height_cm"] == "180.5"
    assert profile["current_weight_kg"] == "84.37"
    assert profile["weight_unit"] == "kg"
    assert profile["available_days"] == [1, 3, 5]


def test_profile_update_only_changes_sent_fields(client, auth_headers):
    client.patch("/api/v1/users/me", headers=auth_headers, json={"display_name": "Sam", "limitations": "left knee"})
    profile = client.patch("/api/v1/users/me", headers=auth_headers, json={"display_name": "Alex"}).json()["profile"]
    assert profile["display_name"] == "Alex"
    assert profile["limitations"] == "left knee"


def test_profile_update_validates_input(client, auth_headers):
    assert client.patch("/api/v1/users/me", headers=auth_headers, json={"body_fat_pct": 95}).status_code == 422
    assert client.patch("/api/v1/users/me", headers=auth_headers, json={"available_days": [0]}).status_code == 422
    assert client.patch("/api/v1/users/me", headers=auth_headers, json={"weight_unit": "stone"}).status_code == 422


def test_update_preferences(client, auth_headers):
    response = client.patch(
        "/api/v1/users/me/preferences",
        headers=auth_headers,
        json={
            "preferred_split": "Push/Pull/Legs",
            "training_days_per_week": 6,
            "preferred_rep_min": 5,
            "preferred_rep_max": 8,
            "preferred_sets_per_exercise": 2,
            "intensity": "close_to_failure",
            "priority_muscle_groups": ["side_delts", "biceps"],
        },
    )
    assert response.status_code == 200, response.text
    assert response.json()["preferred_rep_max"] == 8
    assert client.get("/api/v1/users/me/preferences", headers=auth_headers).json()["intensity"] == "close_to_failure"


def test_preferences_reject_inverted_rep_range(client, auth_headers):
    client.patch("/api/v1/users/me/preferences", headers=auth_headers, json={"preferred_rep_max": 8})
    response = client.patch("/api/v1/users/me/preferences", headers=auth_headers, json={"preferred_rep_min": 12})
    assert response.status_code == 422


def test_set_goals_keeps_history_of_dropped_goals(client, auth_headers, db):
    from app.models import UserGoal

    first = client.put("/api/v1/users/me/goals", headers=auth_headers, json={"goals": ["hypertrophy", "fat_loss"]})
    assert first.status_code == 200
    assert [(g["goal"], g["is_primary"]) for g in first.json()] == [("hypertrophy", True), ("fat_loss", False)]

    second = client.put(
        "/api/v1/users/me/goals",
        headers=auth_headers,
        json={"goals": ["hypertrophy", "strength"], "primary": "strength"},
    ).json()
    assert {g["goal"]: g["is_primary"] for g in second} == {"hypertrophy": False, "strength": True}
    me = client.get("/api/v1/users/me", headers=auth_headers).json()
    assert {g["goal"] for g in me["goals"]} == {"hypertrophy", "strength"}

    ended = db.query(UserGoal).filter(UserGoal.goal == "fat_loss").one()
    assert ended.ended_at is not None


def test_goals_require_primary_to_be_listed(client, auth_headers):
    response = client.put(
        "/api/v1/users/me/goals", headers=auth_headers, json={"goals": ["hypertrophy"], "primary": "strength"}
    )
    assert response.status_code == 422


def test_users_only_see_their_own_data(client):
    register(client, email="a@example.com")
    register(client, email="b@example.com")
    token_a = login(client, email="a@example.com")
    token_b = login(client, email="b@example.com")
    client.patch("/api/v1/users/me", headers={"Authorization": f"Bearer {token_a}"}, json={"display_name": "A"})

    me_b = client.get("/api/v1/users/me", headers={"Authorization": f"Bearer {token_b}"}).json()
    assert me_b["email"] == "b@example.com"
    assert me_b["profile"]["display_name"] is None
