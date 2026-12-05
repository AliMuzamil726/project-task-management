"""Project Task Management API.

Production basics included: JWT authentication (seeded admin user), salted
PBKDF2 password hashing, Pydantic validation, foreign-key integrity,
pagination/search/sort on list endpoints and CSV export for tasks.
"""
import csv
import hashlib
import hmac
import io
import os
import re
import secrets
import sqlite3
from datetime import date, datetime, timedelta, timezone
from typing import Literal, Optional

import jwt
from fastapi import APIRouter, Depends, FastAPI, Header, HTTPException, Query, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, Field, field_validator

BASE_DIR = os.path.dirname(os.path.abspath(__file__))


def _load_dotenv():
    """Load KEY=VALUE pairs from ../.env or ./.env (real env vars win)."""
    for path in (os.path.join(BASE_DIR, "..", ".env"), os.path.join(BASE_DIR, ".env")):
        if os.path.isfile(path):
            with open(path, encoding="utf-8") as fh:
                for line in fh:
                    line = line.strip()
                    if line and not line.startswith("#") and "=" in line:
                        key, _, value = line.partition("=")
                        os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


_load_dotenv()

DB = os.environ.get("APP_DB_PATH") or os.path.join(BASE_DIR, "app.db")
JWT_SECRET = os.environ.get("JWT_SECRET", "dev-only-change-me-in-production")
JWT_ALGORITHM = "HS256"
JWT_EXPIRE_MINUTES = int(os.environ.get("JWT_EXPIRE_MINUTES", "480"))
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")

app = FastAPI(title="Project Task Management API")
app.add_middleware(
    CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"]
)


@app.exception_handler(RequestValidationError)
async def validation_handler(request: Request, exc: RequestValidationError):
    parts = []
    for err in exc.errors():
        field = ".".join(str(p) for p in err["loc"] if p not in ("body", "query"))
        parts.append(f"{field}: {err['msg']}" if field else err["msg"])
    return JSONResponse(status_code=400, content={"detail": "; ".join(parts)})


@app.exception_handler(sqlite3.IntegrityError)
async def integrity_handler(request: Request, exc: sqlite3.IntegrityError):
    return JSONResponse(
        status_code=409, content={"detail": "Record conflicts with existing data."}
    )


# --------------------------------------------------------------------------- #
# Database
# --------------------------------------------------------------------------- #
def db():
    conn = sqlite3.connect(DB)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac(
        "sha256", password.encode(), bytes.fromhex(salt), 200_000
    ).hex()
    return f"{salt}${digest}"


def verify_password(password: str, stored: str) -> bool:
    try:
        salt, digest = stored.split("$", 1)
    except ValueError:
        return False
    candidate = hashlib.pbkdf2_hmac(
        "sha256", password.encode(), bytes.fromhex(salt), 200_000
    ).hex()
    return hmac.compare_digest(candidate, digest)


def init():
    conn = db()
    cur = conn.cursor()
    cur.executescript(
        """
        CREATE TABLE IF NOT EXISTS users(
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT NOT NULL UNIQUE,
            password_hash TEXT NOT NULL,
            role TEXT NOT NULL DEFAULT 'admin',
            created_at TEXT DEFAULT (datetime('now')));
        CREATE TABLE IF NOT EXISTS members(
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL, role TEXT NOT NULL, email TEXT NOT NULL UNIQUE);
        CREATE TABLE IF NOT EXISTS projects(
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL, client TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'Active',
            deadline TEXT DEFAULT '', description TEXT DEFAULT '',
            owner_id INTEGER REFERENCES users(id));
        CREATE TABLE IF NOT EXISTS tasks(
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title TEXT NOT NULL,
            project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
            assignee_id INTEGER REFERENCES members(id),
            status TEXT NOT NULL DEFAULT 'To Do',
            priority TEXT NOT NULL DEFAULT 'Medium',
            deadline TEXT DEFAULT '', description TEXT DEFAULT '');
        """
    )
    # Migrate databases created by older versions (no owner_id column).
    columns = [r[1] for r in cur.execute("PRAGMA table_info(projects)")]
    if "owner_id" not in columns:
        cur.execute("ALTER TABLE projects ADD COLUMN owner_id INTEGER REFERENCES users(id)")
    for stmt in (
        "CREATE UNIQUE INDEX IF NOT EXISTS idx_members_email ON members(email)",
        "CREATE UNIQUE INDEX IF NOT EXISTS idx_projects_owner_name"
        " ON projects(owner_id, lower(name)) WHERE owner_id IS NOT NULL",
    ):
        try:
            cur.execute(stmt)
        except sqlite3.IntegrityError:
            pass  # legacy duplicates: application-level checks still apply

    admin = cur.execute("SELECT id FROM users WHERE username='admin'").fetchone()
    if not admin:
        cur.execute(
            "INSERT INTO users(username,password_hash,role) VALUES(?,?,?)",
            ("admin", hash_password("admin123"), "admin"),
        )
        admin_id = cur.lastrowid
    else:
        admin_id = admin[0]
    cur.execute(
        "UPDATE projects SET owner_id=? WHERE owner_id IS NULL", (admin_id,)
    )

    if cur.execute("SELECT COUNT(*) FROM members").fetchone()[0] == 0:
        members = [
            ("Ali Muzamil", "Full-Stack Developer", "ali.muzamil@example.com"),
            ("Ahmed Khan", "Frontend Developer", "ahmed.khan@example.com"),
            ("Fatima Noor", "UI Designer", "fatima.noor@example.com"),
            ("Bilal Hussain", "Backend Developer", "bilal.h@example.com"),
            ("Ayesha Malik", "QA Engineer", "ayesha.malik@example.com"),
            ("Usman Tariq", "Project Manager", "usman.tariq@example.com"),
        ]
        cur.executemany("INSERT INTO members(name,role,email) VALUES(?,?,?)", members)
        projects = [
            ("Restaurant Ordering Website", "Spice Route, Lahore", "Active",
             "2026-12-20", "Online menu, cart and order tracking for a Lahore restaurant."),
            ("School Management System", "Al-Noor School, Multan", "Active",
             "2027-01-15", "Admissions, student records, fee challans and parent portal."),
            ("Pharmacy Inventory Dashboard", "City Pharmacy, Karachi", "Active",
             "2026-12-12", "Stock, expiry alerts, billing and supplier orders."),
            ("Agriculture Dealer Portal", "Punjab Agri Traders, Faisalabad", "On Hold",
             "2027-02-01", "Dealer network, product catalogue and sales reports."),
            ("Ecommerce Store Redesign", "Karachi Fashion Hub", "Completed",
             "2026-11-28", "New storefront, checkout flow and admin panel."),
        ]
        cur.executemany(
            "INSERT INTO projects(name,client,status,deadline,description,owner_id)"
            " VALUES(?,?,?,?,?,?)",
            [(*p, admin_id) for p in projects],
        )
        # Deadlines relative to today so overdue logic is visible on first run.
        tasks = [
            ("Design homepage layout", 1, 3, "In Progress", "High", 2),
            ("Build menu and cart pages", 1, 2, "To Do", "High", 5),
            ("Set up orders API", 1, 4, "Done", "Medium", -3),
            ("Student admission form", 2, 1, "In Progress", "High", 7),
            ("Fee challan PDF generation", 2, 4, "To Do", "Medium", 10),
            ("Parent portal login", 2, 2, "To Do", "Low", 14),
            ("Expiry alert report", 3, 1, "In Progress", "High", -1),
            ("Supplier order module", 3, 4, "To Do", "Medium", 4),
            ("Test billing flow", 3, 5, "To Do", "High", 1),
            ("Dealer registration page", 4, 2, "To Do", "Low", 20),
            ("Final QA and handover", 5, 5, "Done", "Medium", -5),
            ("Deploy store to production", 5, 1, "Done", "High", -6),
            ("Write project documentation", 1, 6, "To Do", "Low", -2),
        ]
        for title, pid, aid, status, priority, days in tasks:
            cur.execute(
                "INSERT INTO tasks(title,project_id,assignee_id,status,priority,"
                "deadline,description) VALUES(?,?,?,?,?,date('now',?),?)",
                (title, pid, aid, status, priority, f"{days:+d} days", ""),
            )
    conn.commit()
    conn.close()


init()


# --------------------------------------------------------------------------- #
# Auth
# --------------------------------------------------------------------------- #
def get_current_user(authorization: Optional[str] = Header(default=None)):
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(
            401, "Authentication required",
            headers={"WWW-Authenticate": "Bearer"},
        )
    token = authorization.split(" ", 1)[1].strip()
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
    except jwt.PyJWTError:
        raise HTTPException(
            401, "Invalid or expired token",
            headers={"WWW-Authenticate": "Bearer"},
        )
    conn = db()
    user = conn.execute(
        "SELECT id,username,role FROM users WHERE id=?", (payload.get("sub"),)
    ).fetchone()
    conn.close()
    if not user:
        raise HTTPException(401, "Invalid or expired token")
    return dict(user)


def _strip(value):
    return value.strip() if isinstance(value, str) else value


def _check_deadline(value):
    value = (value or "").strip()
    if value:
        try:
            date.fromisoformat(value)
        except ValueError:
            raise ValueError("must be a date in YYYY-MM-DD format")
    return value


class LoginIn(BaseModel):
    username: str = Field(min_length=1, max_length=80)
    password: str = Field(min_length=1, max_length=200)

    _clean = field_validator("username", mode="before")(_strip)


class Member(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    role: str = Field(min_length=1, max_length=80)
    email: str = Field(min_length=3, max_length=160)

    _clean = field_validator("name", "role", "email", mode="before")(_strip)

    @field_validator("email")
    @classmethod
    def check_email(cls, value):
        value = value.lower()
        if not EMAIL_RE.match(value):
            raise ValueError("must be a valid email address")
        return value


class Project(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    client: str = Field(min_length=1, max_length=160)
    status: Literal["Active", "On Hold", "Completed"] = "Active"
    deadline: str = ""
    description: str = Field(default="", max_length=2000)

    _clean = field_validator("name", "client", "description", mode="before")(_strip)
    _deadline = field_validator("deadline", mode="before")(
        lambda v: _check_deadline(v) if isinstance(v, str) else v
    )


class Task(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    project_id: int = Field(gt=0)
    assignee_id: Optional[int] = Field(default=None, gt=0)
    status: Literal["To Do", "In Progress", "Done"] = "To Do"
    priority: Literal["Low", "Medium", "High"] = "Medium"
    deadline: str = ""
    description: str = Field(default="", max_length=2000)

    _clean = field_validator("title", "description", mode="before")(_strip)
    _deadline = field_validator("deadline", mode="before")(
        lambda v: _check_deadline(v) if isinstance(v, str) else v
    )


class StatusIn(BaseModel):
    status: Literal["To Do", "In Progress", "Done"]


# --------------------------------------------------------------------------- #
# Pagination helpers
# --------------------------------------------------------------------------- #
def _like(term: str) -> str:
    return "%" + term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"


def paginate(conn, select_sql, count_sql, args, page, page_size,
             sort_by, sort_dir, allowed_sorts, default_sort):
    if sort_dir not in ("asc", "desc"):
        raise HTTPException(400, "sort_dir must be 'asc' or 'desc'")
    sort_expr = allowed_sorts.get(sort_by or default_sort)
    if sort_expr is None:
        raise HTTPException(
            400, f"sort_by must be one of: {', '.join(sorted(allowed_sorts))}"
        )
    total = conn.execute(count_sql, args).fetchone()[0]
    rows = conn.execute(
        f"{select_sql} ORDER BY {sort_expr} {sort_dir.upper()} LIMIT ? OFFSET ?",
        [*args, page_size, (page - 1) * page_size],
    ).fetchall()
    return {
        "items": [dict(r) for r in rows],
        "total": total,
        "page": page,
        "page_size": page_size,
    }


Page = Query(1, ge=1)
PageSize = Query(10, ge=1, le=100)


def _search(search: str, q: str) -> str:
    return (search or q or "").strip()


# --------------------------------------------------------------------------- #
# Public routes
# --------------------------------------------------------------------------- #
@app.get("/api/health")
def health():
    return {"status": "ok", "service": "project-task-management"}


@app.post("/api/auth/login")
def login(body: LoginIn):
    conn = db()
    user = conn.execute(
        "SELECT * FROM users WHERE username=?", (body.username,)
    ).fetchone()
    conn.close()
    if not user or not verify_password(body.password, user["password_hash"]):
        raise HTTPException(401, "Invalid username or password")
    now = datetime.now(timezone.utc)
    token = jwt.encode(
        {
            "sub": str(user["id"]),
            "username": user["username"],
            "role": user["role"],
            "iat": now,
            "exp": now + timedelta(minutes=JWT_EXPIRE_MINUTES),
        },
        JWT_SECRET,
        algorithm=JWT_ALGORITHM,
    )
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": {"id": user["id"], "username": user["username"], "role": user["role"]},
    }


# --------------------------------------------------------------------------- #
# Protected routes
# --------------------------------------------------------------------------- #
api = APIRouter(dependencies=[Depends(get_current_user)])


@api.get("/api/auth/me")
def me(user=Depends(get_current_user)):
    return user


@api.get("/api/dashboard")
def dashboard():
    conn = db()

    def one(query):
        return conn.execute(query).fetchone()[0] or 0

    stats = {
        "total_projects": one("SELECT COUNT(*) FROM projects"),
        "active_projects": one("SELECT COUNT(*) FROM projects WHERE status='Active'"),
        "total_tasks": one("SELECT COUNT(*) FROM tasks"),
        "done_tasks": one("SELECT COUNT(*) FROM tasks WHERE status='Done'"),
        "in_progress": one("SELECT COUNT(*) FROM tasks WHERE status='In Progress'"),
        "overdue_tasks": one(
            "SELECT COUNT(*) FROM tasks WHERE status!='Done'"
            " AND deadline != '' AND deadline < date('now')"
        ),
        "team_members": one("SELECT COUNT(*) FROM members"),
    }
    by_status = [
        dict(r) for r in conn.execute("SELECT status,COUNT(*) count FROM tasks GROUP BY status")
    ]
    by_priority = [
        dict(r)
        for r in conn.execute("SELECT priority,COUNT(*) count FROM tasks GROUP BY priority")
    ]
    upcoming = [
        dict(r)
        for r in conn.execute(
            "SELECT t.*,p.name project_name,m.name assignee_name FROM tasks t"
            " LEFT JOIN projects p ON p.id=t.project_id"
            " LEFT JOIN members m ON m.id=t.assignee_id"
            " WHERE t.status!='Done' ORDER BY t.deadline ASC LIMIT 6"
        )
    ]
    workload = [
        dict(r)
        for r in conn.execute(
            "SELECT m.name,COUNT(t.id) open_tasks FROM members m"
            " LEFT JOIN tasks t ON t.assignee_id=m.id AND t.status!='Done'"
            " GROUP BY m.id ORDER BY open_tasks DESC"
        )
    ]
    conn.close()
    return {
        "stats": stats,
        "tasks_by_status": by_status,
        "tasks_by_priority": by_priority,
        "upcoming_deadlines": upcoming,
        "workload": workload,
    }


# --- Members --------------------------------------------------------------- #
@api.get("/api/members")
def list_members(page: int = Page, page_size: int = PageSize, search: str = "",
                 q: str = "", sort_by: str = "id", sort_dir: str = "desc"):
    term = _search(search, q)
    where, args = "", []
    if term:
        cols = ["name", "role", "email"]
        where = " WHERE (" + " OR ".join(f"{c} LIKE ? ESCAPE '\\'" for c in cols) + ")"
        args = [_like(term)] * len(cols)
    conn = db()
    result = paginate(
        conn, f"SELECT * FROM members{where}", f"SELECT COUNT(*) FROM members{where}",
        args, page, page_size, sort_by, sort_dir,
        {"id": "id", "name": "name", "role": "role", "email": "email"}, "id",
    )
    conn.close()
    return result


def _check_member_unique(conn, member: Member, exclude_id=None):
    row = conn.execute(
        "SELECT id FROM members WHERE lower(email)=lower(?)", (member.email,)
    ).fetchone()
    if row and row["id"] != exclude_id:
        raise HTTPException(409, f"A member with email '{member.email}' already exists")


@api.post("/api/members", status_code=201)
def create_member(member: Member):
    conn = db()
    _check_member_unique(conn, member)
    cur = conn.execute(
        "INSERT INTO members(name,role,email) VALUES(?,?,?)",
        (member.name, member.role, member.email),
    )
    conn.commit()
    row = dict(conn.execute("SELECT * FROM members WHERE id=?", (cur.lastrowid,)).fetchone())
    conn.close()
    return row


@api.put("/api/members/{mid}")
def update_member(mid: int, member: Member):
    conn = db()
    if not conn.execute("SELECT id FROM members WHERE id=?", (mid,)).fetchone():
        conn.close()
        raise HTTPException(404, "Member not found")
    _check_member_unique(conn, member, exclude_id=mid)
    conn.execute(
        "UPDATE members SET name=?,role=?,email=? WHERE id=?",
        (member.name, member.role, member.email, mid),
    )
    conn.commit()
    row = dict(conn.execute("SELECT * FROM members WHERE id=?", (mid,)).fetchone())
    conn.close()
    return row


@api.delete("/api/members/{mid}")
def delete_member(mid: int):
    conn = db()
    if not conn.execute("SELECT id FROM members WHERE id=?", (mid,)).fetchone():
        conn.close()
        raise HTTPException(404, "Member not found")
    if conn.execute("SELECT id FROM tasks WHERE assignee_id=? LIMIT 1", (mid,)).fetchone():
        conn.close()
        raise HTTPException(
            409, "Member still has assigned tasks; reassign them before deleting"
        )
    conn.execute("DELETE FROM members WHERE id=?", (mid,))
    conn.commit()
    conn.close()
    return {"ok": True}


# --- Projects -------------------------------------------------------------- #
@api.get("/api/projects")
def list_projects(page: int = Page, page_size: int = PageSize, search: str = "",
                  q: str = "", sort_by: str = "id", sort_dir: str = "desc"):
    term = _search(search, q)
    where, args = "", []
    if term:
        cols = ["name", "client", "status"]
        where = " WHERE (" + " OR ".join(f"{c} LIKE ? ESCAPE '\\'" for c in cols) + ")"
        args = [_like(term)] * len(cols)
    conn = db()
    result = paginate(
        conn,
        "SELECT p.*, (SELECT COUNT(*) FROM tasks t WHERE t.project_id=p.id) task_count,"
        " (SELECT COUNT(*) FROM tasks t WHERE t.project_id=p.id AND t.status='Done')"
        f" done_count FROM projects p{where.replace('name', 'p.name').replace('client', 'p.client').replace('status', 'p.status') if where else ''}",
        f"SELECT COUNT(*) FROM projects{where}",
        args, page, page_size, sort_by, sort_dir,
        {"id": "p.id", "name": "p.name", "client": "p.client",
         "status": "p.status", "deadline": "p.deadline"}, "id",
    )
    conn.close()
    return result


def _check_project_unique(conn, name: str, owner_id: int, exclude_id=None):
    row = conn.execute(
        "SELECT id FROM projects WHERE owner_id=? AND lower(name)=lower(?)",
        (owner_id, name),
    ).fetchone()
    if row and row["id"] != exclude_id:
        raise HTTPException(409, f"You already have a project named '{name}'")


@api.post("/api/projects", status_code=201)
def create_project(project: Project, user=Depends(get_current_user)):
    conn = db()
    _check_project_unique(conn, project.name, user["id"])
    cur = conn.execute(
        "INSERT INTO projects(name,client,status,deadline,description,owner_id)"
        " VALUES(?,?,?,?,?,?)",
        (project.name, project.client, project.status,
         project.deadline, project.description, user["id"]),
    )
    conn.commit()
    row = dict(conn.execute("SELECT * FROM projects WHERE id=?", (cur.lastrowid,)).fetchone())
    conn.close()
    return row


@api.put("/api/projects/{pid}")
def update_project(pid: int, project: Project, user=Depends(get_current_user)):
    conn = db()
    existing = conn.execute("SELECT owner_id FROM projects WHERE id=?", (pid,)).fetchone()
    if not existing:
        conn.close()
        raise HTTPException(404, "Project not found")
    _check_project_unique(
        conn, project.name, existing["owner_id"] or user["id"], exclude_id=pid
    )
    conn.execute(
        "UPDATE projects SET name=?,client=?,status=?,deadline=?,description=? WHERE id=?",
        (project.name, project.client, project.status,
         project.deadline, project.description, pid),
    )
    conn.commit()
    row = dict(conn.execute("SELECT * FROM projects WHERE id=?", (pid,)).fetchone())
    conn.close()
    return row


@api.delete("/api/projects/{pid}")
def delete_project(pid: int):
    conn = db()
    if not conn.execute("SELECT id FROM projects WHERE id=?", (pid,)).fetchone():
        conn.close()
        raise HTTPException(404, "Project not found")
    conn.execute("DELETE FROM tasks WHERE project_id=?", (pid,))
    conn.execute("DELETE FROM projects WHERE id=?", (pid,))
    conn.commit()
    conn.close()
    return {"ok": True}


# --- Tasks ----------------------------------------------------------------- #
def _task_filters(search, status, project_id):
    clauses, args = [], []
    if search:
        clauses.append(
            "(t.title LIKE ? ESCAPE '\\' OR p.name LIKE ? ESCAPE '\\'"
            " OR m.name LIKE ? ESCAPE '\\')"
        )
        args += [_like(search)] * 3
    if status:
        if status not in ("To Do", "In Progress", "Done"):
            raise HTTPException(400, "Invalid task status filter")
        clauses.append("t.status=?")
        args.append(status)
    if project_id:
        clauses.append("t.project_id=?")
        args.append(project_id)
    where = (" WHERE " + " AND ".join(clauses)) if clauses else ""
    return where, args


_TASK_FROM = (
    " FROM tasks t LEFT JOIN projects p ON p.id=t.project_id"
    " LEFT JOIN members m ON m.id=t.assignee_id"
)


@api.get("/api/tasks")
def list_tasks(page: int = Page, page_size: int = PageSize, search: str = "",
               q: str = "", status: str = "", project_id: int = 0,
               sort_by: str = "deadline", sort_dir: str = "asc"):
    where, args = _task_filters(_search(search, q), status, project_id)
    conn = db()
    result = paginate(
        conn,
        "SELECT t.*,p.name project_name,m.name assignee_name" + _TASK_FROM + where,
        "SELECT COUNT(*)" + _TASK_FROM + where,
        args, page, page_size, sort_by, sort_dir,
        {"id": "t.id", "title": "t.title", "status": "t.status",
         "priority": "t.priority", "deadline": "t.deadline",
         "project_name": "p.name"}, "deadline",
    )
    conn.close()
    return result


@api.get("/api/tasks/export.csv")
def export_tasks_csv(search: str = "", status: str = "", project_id: int = 0):
    where, args = _task_filters(search.strip(), status, project_id)
    conn = db()
    rows = conn.execute(
        "SELECT t.id,t.title,p.name project_name,m.name assignee_name,"
        "t.status,t.priority,t.deadline,t.description"
        + _TASK_FROM + where + " ORDER BY t.deadline ASC, t.id DESC",
        args,
    ).fetchall()
    conn.close()
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(
        ["task_id", "title", "project", "assignee", "status",
         "priority", "deadline", "description"]
    )
    for r in rows:
        writer.writerow([r["id"], r["title"], r["project_name"] or "",
                         r["assignee_name"] or "", r["status"], r["priority"],
                         r["deadline"] or "", r["description"] or ""])
    return Response(
        content=buffer.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="tasks.csv"'},
    )


def _check_task_refs(conn, task: Task):
    if not conn.execute("SELECT id FROM projects WHERE id=?", (task.project_id,)).fetchone():
        raise HTTPException(404, "Project not found")
    if task.assignee_id is not None and not conn.execute(
        "SELECT id FROM members WHERE id=?", (task.assignee_id,)
    ).fetchone():
        raise HTTPException(404, "Assignee (member) not found")


@api.post("/api/tasks", status_code=201)
def create_task(task: Task):
    conn = db()
    _check_task_refs(conn, task)
    cur = conn.execute(
        "INSERT INTO tasks(title,project_id,assignee_id,status,priority,deadline,"
        "description) VALUES(?,?,?,?,?,?,?)",
        (task.title, task.project_id, task.assignee_id, task.status,
         task.priority, task.deadline, task.description),
    )
    conn.commit()
    row = dict(conn.execute("SELECT * FROM tasks WHERE id=?", (cur.lastrowid,)).fetchone())
    conn.close()
    return row


@api.put("/api/tasks/{tid}")
def update_task(tid: int, task: Task):
    conn = db()
    if not conn.execute("SELECT id FROM tasks WHERE id=?", (tid,)).fetchone():
        conn.close()
        raise HTTPException(404, "Task not found")
    _check_task_refs(conn, task)
    conn.execute(
        "UPDATE tasks SET title=?,project_id=?,assignee_id=?,status=?,priority=?,"
        "deadline=?,description=? WHERE id=?",
        (task.title, task.project_id, task.assignee_id, task.status,
         task.priority, task.deadline, task.description, tid),
    )
    conn.commit()
    row = dict(conn.execute("SELECT * FROM tasks WHERE id=?", (tid,)).fetchone())
    conn.close()
    return row


@api.patch("/api/tasks/{tid}/status")
def task_status(tid: int, body: StatusIn):
    conn = db()
    if not conn.execute("SELECT id FROM tasks WHERE id=?", (tid,)).fetchone():
        conn.close()
        raise HTTPException(404, "Task not found")
    conn.execute("UPDATE tasks SET status=? WHERE id=?", (body.status, tid))
    conn.commit()
    conn.close()
    return {"ok": True, "status": body.status}


@api.delete("/api/tasks/{tid}")
def delete_task(tid: int):
    conn = db()
    if not conn.execute("SELECT id FROM tasks WHERE id=?", (tid,)).fetchone():
        conn.close()
        raise HTTPException(404, "Task not found")
    conn.execute("DELETE FROM tasks WHERE id=?", (tid,))
    conn.commit()
    conn.close()
    return {"ok": True}


app.include_router(api)

if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="127.0.0.1", port=8000)
