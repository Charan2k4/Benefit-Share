"""M3 - society admin dashboard: correct scope and restricted visibility."""

from app.models import Society


def test_dashboard_counts_only_own_society(client, db, society, society_admin, onboard):
    """The figures of M9 are tested in test_society_management.py."""
    other = Society(society_name="Blue Ridge", address="Hitech City", city="Hyderabad", state="Telangana")
    db.add(other)
    db.commit()
    for household, chosen in [("Rao family", society), ("Shah family", other)]:
        home = onboard("employer")
        body = {"household_name": household, "society_id": str(chosen.id)}
        client.patch("/api/v1/employer/profile", json=body, headers=home.headers)

    body = client.get("/api/v1/society/dashboard", headers=society_admin.headers).json()
    assert body["society"]["id"] == str(society.id)
    waiting = next(a for a in body["alerts"] if a["code"] == "society_homes_waiting")
    assert waiting["params"] == {"count": 1}
    assert "Shah family" not in str(body)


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
