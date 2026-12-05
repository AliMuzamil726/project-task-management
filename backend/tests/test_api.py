"""API tests. Uses a temporary SQLite database (never the real app.db).

Run from the backend folder:
    pip install -r requirements-dev.txt
    python -m pytest tests -q
"""
import os
import sys
import tempfile
import uuid

# Point the app at a temp DB *before* importing it.
_tmp = tempfile.mkdtemp(prefix="tasks-test-")
os.environ["APP_DB_PATH"] = os.path.join(_tmp, "test.db")
os.environ["JWT_SECRET"] = "test-secret"
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

import pytest
from fastapi.testclient import TestClient

import main

client = TestClient(main.app)


@pytest.fixture(scope="module")
def headers():
    res = client.post(
        "/api/auth/login", json={"username": "admin", "password": "admin123"}
    )
    assert res.status_code == 200
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def unique(prefix):
    return f"{prefix}-{uuid.uuid4().hex[:8]}"


def test_health_is_public():
    res = client.get("/api/health")
    assert res.status_code == 200
    assert res.json()["status"] == "ok"


def test_login_ok_and_me(headers):
    res = client.get("/api/auth/me", headers=headers)
    assert res.status_code == 200
    assert res.json()["username"] == "admin"


def test_login_wrong_password():
    res = client.post(
        "/api/auth/login", json={"username": "admin", "password": "wrong"}
    )
    assert res.status_code == 401


def test_protected_routes_require_token(headers):
    assert client.get("/api/tasks").status_code == 401
    assert client.get("/api/projects").status_code == 401
    assert client.get("/api/tasks/export.csv").status_code == 401
    assert client.get(
        "/api/tasks", headers={"Authorization": "Bearer not-a-token"}
    ).status_code == 401
    assert client.get("/api/tasks", headers=headers).status_code == 200


def test_task_create_and_move_status(headers):
    project = client.post(
        "/api/projects",
        headers=headers,
        json={"name": unique("Project"), "client": "Test Client, Multan",
              "status": "Active", "deadline": "2027-01-31", "description": ""},
    )
    assert project.status_code == 201
    pid = project.json()["id"]

    members = client.get("/api/members?page_size=100", headers=headers).json()
    assignee_id = members["items"][0]["id"]

    task = client.post(
        "/api/tasks",
        headers=headers,
        json={"title": unique("Build feature"), "project_id": pid,
              "assignee_id": assignee_id, "status": "To Do",
              "priority": "High", "deadline": "2027-01-15", "description": ""},
    )
    assert task.status_code == 201
    tid = task.json()["id"]

    for status in ("In Progress", "Done"):
        moved = client.patch(
            f"/api/tasks/{tid}/status", headers=headers, json={"status": status}
        )
        assert moved.status_code == 200
        assert moved.json()["status"] == status

    listed = client.get(
        f"/api/tasks?project_id={pid}&status=Done", headers=headers
    ).json()
    assert [t["id"] for t in listed["items"]] == [tid]


def test_validation_errors(headers):
    bad_status = client.post(
        "/api/tasks",
        headers=headers,
        json={"title": "Bad status", "project_id": 1, "status": "Doing"},
    )
    assert bad_status.status_code == 400

    bad_email = client.post(
        "/api/members",
        headers=headers,
        json={"name": "No Email", "role": "Developer", "email": "not-an-email"},
    )
    assert bad_email.status_code == 400

    missing_project = client.post(
        "/api/tasks",
        headers=headers,
        json={"title": "Orphan task", "project_id": 999999},
    )
    assert missing_project.status_code == 404

    bad_deadline = client.post(
        "/api/projects",
        headers=headers,
        json={"name": unique("BadDate"), "client": "Client", "deadline": "31-01-2027"},
    )
    assert bad_deadline.status_code == 400


def test_duplicate_project_name_conflict(headers):
    name = unique("SameName")
    body = {"name": name, "client": "Client A"}
    assert client.post("/api/projects", headers=headers, json=body).status_code == 201
    body = {"name": name, "client": "Client B"}
    assert client.post("/api/projects", headers=headers, json=body).status_code == 409


def test_pagination_search_and_sort(headers):
    res = client.get(
        "/api/tasks?page=1&page_size=3&sort_by=deadline&sort_dir=asc", headers=headers
    )
    assert res.status_code == 200
    data = res.json()
    assert data["page"] == 1 and data["page_size"] == 3
    assert len(data["items"]) <= 3
    assert data["total"] >= len(data["items"])
    deadlines = [t["deadline"] for t in data["items"] if t["deadline"]]
    assert deadlines == sorted(deadlines)

    page2 = client.get("/api/tasks?page=2&page_size=3", headers=headers).json()
    assert page2["page"] == 2
    ids1 = {t["id"] for t in data["items"]}
    assert not ids1.intersection(t["id"] for t in page2["items"])

    search = client.get("/api/tasks?search=homepage", headers=headers).json()
    assert search["total"] >= 1
    assert all("homepage" in t["title"].lower() for t in search["items"])

    assert client.get("/api/tasks?sort_by=nope", headers=headers).status_code == 400


def test_csv_export(headers):
    res = client.get("/api/tasks/export.csv", headers=headers)
    assert res.status_code == 200
    assert "text/csv" in res.headers["content-type"]
    assert "attachment" in res.headers["content-disposition"]
    lines = res.text.strip().splitlines()
    assert lines[0].startswith("task_id,title,project")
    assert len(lines) >= 2  # header + seeded tasks
