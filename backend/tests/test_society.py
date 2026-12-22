"""M3 - society admin dashboard: correct scope and restricted visibility."""

from app.models import Society, SocietyMember


def test_dashboard_counts_only_own_society(client, db, society, society_admin, onboard):
    other = Society(society_name="Blue Ridge", address="Hitech City", city="Hyderabad", state="Telangana")
    db.add(other)
    db.commit()

    mine = onboard("employer", full_name="Asha Rao", email="asha@example.com")
    theirs = onboard("employer", full_name="Other Society Resident")
    client.patch("/api/v1/employer/profile", json={"society_id": str(society.id)}, headers=mine.headers)
    client.patch("/api/v1/employer/profile", json={"society_id": str(other.id)}, headers=theirs.headers)

    worker = onboard("worker")
    db.add(SocietyMember(society_id=society.id, user_id=worker.id, membership_role="worker", status="pending"))
    db.commit()

    body = client.get("/api/v1/society/dashboard", headers=society_admin.headers).json()
    assert body["society"]["id"] == str(society.id)
    assert body["stats"] == {
        "registered_workers": 1,
        "active_workers": 0,
        "pending_workers": 1,
        "housekeeping_staff": 0,
        "affiliated_households": 1,
        "administrators": 1,
        "workers_in_households": 0,
        "active_employments": 0,
    }
    assert [h["full_name"] for h in body["affiliated_households"]] == ["Asha Rao"]


def test_dashboard_never_exposes_private_contact_data(client, society, society_admin, onboard):
    resident = onboard("employer", email="private.resident@example.com", phone="+919000000001")
    client.patch(
        "/api/v1/employer/profile",
        json={"society_id": str(society.id), "household_address": "Flat 9, Secret Lane"},
        headers=resident.headers,
    )
    text = client.get("/api/v1/society/dashboard", headers=society_admin.headers).text
    for private in ("private.resident@example.com", "+919000000001", "Secret Lane", "salary", "welfare"):
        assert private not in text


def test_society_profile_update_persists(client, db, society, society_admin):
    response = client.patch(
        "/api/v1/society/profile",
        json={"address": "Plot 14, MG Road", "city": "Secunderabad"},
        headers=society_admin.headers,
    )
    assert response.status_code == 200
    db.expire_all()
    stored = db.get(Society, society.id)
    assert (stored.address, stored.city) == ("Plot 14, MG Road", "Secunderabad")


def test_society_profile_rejects_unknown_fields(client, society_admin):
    response = client.patch("/api/v1/society/profile", json={"id": "x"}, headers=society_admin.headers)
    assert response.status_code == 422
