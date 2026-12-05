# Project Task Management

A clean, white, professional project and task management app for a small software team — projects, a kanban-style task board, team members, deadlines and overdue highlighting, with login-protected APIs. Seed data uses Pakistani team names and local clients (Lahore, Multan, Karachi, Faisalabad).

## Login

- Username: `admin`
- Password: `admin123`

The seeded admin is created automatically on first run. For real deployment copy `.env.example` to `.env` and set a long random `JWT_SECRET` (tokens are HS256 JWTs, default expiry 480 minutes via `JWT_EXPIRE_MINUTES`).

## Features

- **Authentication** — login page, JWT bearer tokens stored in `localStorage`, route guard, logout; every `/api` route except `/api/health` and `/api/auth/login` returns 401 without a valid token. Passwords are hashed with salted PBKDF2-HMAC-SHA256.
- **Dashboard** — project/task counts, completion percentage, overdue count, tasks-by-status and open-tasks-per-member bar charts, upcoming deadlines (all computed live from the database).
- **Task Board** — kanban columns To Do / In Progress / Done with Move/Back buttons, project filter, search, priority badges, and overdue tasks highlighted in red.
- **Projects** — paginated list with search, add, edit, delete; client, status (Active / On Hold / Completed), deadline, description and a per-project progress bar (done/total tasks). Project names are unique per owner (409 on duplicates).
- **Tasks** — paginated/searchable/sortable list with project filter and **CSV export**, add, edit, delete; assignee, priority, deadline, status dropdown, overdue highlighting.
- **Team** — member cards with role, email and open-task count; add, edit, delete members (email format validated and unique).
- **Validation & integrity** — Pydantic validation on all inputs (required fields, email format, status/priority enums, `YYYY-MM-DD` deadlines) with clear 400/404/409 errors; SQLite foreign keys are enforced (`PRAGMA foreign_keys=ON`) and referenced project/assignee ids are checked.
- **UI** — white professional theme, loading and empty states, delete confirmations, toast messages and inline form validation.
- SQLite database auto-creates and seeds realistic sample data on first run (deadlines are relative to first run, so overdue items are visible immediately).

## Tech Stack

- Frontend: React + Vite + JavaScript + Tailwind CSS (single-page app, sidebar navigation)
- Backend: Python FastAPI with REST APIs, PyJWT, `sqlite3` standard library, CORS enabled
- Database: SQLite (`backend/app.db`, created automatically; override with `APP_DB_PATH`)

## Quick Start (Windows)

Double-click **`START_PROJECT_TASK_MANAGEMENT.bat`**. It checks Python/Node, creates the backend virtual environment, installs libraries when needed, starts the backend (port 8000) and frontend (port 5173) in separate windows, and opens http://127.0.0.1:5173. Then sign in with `admin` / `admin123`.

## Manual Setup

Backend:

```bash
cd backend
python -m venv .venv
.venv\Scripts\activate        # Windows  (Linux/macOS: source .venv/bin/activate)
pip install -r requirements.txt
uvicorn main:app --host 127.0.0.1 --port 8000
```

Frontend (in a second terminal):

```bash
cd frontend
npm install
npm run dev
```

Open http://127.0.0.1:5173 — Vite proxies `/api` requests to the backend on port 8000.

## Tests

```bash
cd backend
pip install -r requirements-dev.txt
python -m pytest tests -q
```

Tests use a temporary database and cover health, login (ok/wrong), 401/200 protection, the task create/move-status workflow, validation errors, duplicate project-name conflicts, pagination/search/sort and CSV export.

## API Endpoints

All endpoints except health and login require `Authorization: Bearer <token>`.
List endpoints accept `page`, `page_size`, `search` (alias `q`), `sort_by`, `sort_dir` (`asc`/`desc`) and return `{items, total, page, page_size}`.

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/health` | Health check (public) |
| POST | `/api/auth/login` | Login `{username, password}` → JWT (public) |
| GET | `/api/auth/me` | Current user |
| GET | `/api/dashboard` | Stats, charts data, upcoming deadlines, workload |
| GET | `/api/projects` | Paginated/searchable/sortable projects (with task counts) |
| POST | `/api/projects` | Create project (409 on duplicate name for owner) |
| PUT | `/api/projects/{id}` | Update project |
| DELETE | `/api/projects/{id}` | Delete project and its tasks |
| GET | `/api/tasks?status=&project_id=` | Paginated/searchable/sortable tasks |
| GET | `/api/tasks/export.csv` | Download tasks as CSV (supports `search`, `status`, `project_id`) |
| POST | `/api/tasks` | Create task (404 if project/assignee does not exist) |
| PUT | `/api/tasks/{id}` | Update task |
| PATCH | `/api/tasks/{id}/status` | Move task (To Do / In Progress / Done) |
| DELETE | `/api/tasks/{id}` | Delete task |
| GET | `/api/members` | Paginated/searchable/sortable team members |
| POST | `/api/members` | Create member (409 on duplicate email) |
| PUT | `/api/members/{id}` | Update member |
| DELETE | `/api/members/{id}` | Delete member (409 if they still have tasks) |

Interactive API docs: http://127.0.0.1:8000/docs

## Project Structure

```
project-task-management/
  START_PROJECT_TASK_MANAGEMENT.bat
  .env.example
  backend/   main.py, requirements.txt, requirements-dev.txt, tests/  (app.db auto-created)
  frontend/  Vite + React + Tailwind app (src/App.jsx)
```
