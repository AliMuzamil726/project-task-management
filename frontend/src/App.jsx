import { useCallback, useEffect, useState } from 'react'

const api = async (url, opts = {}) => {
  const token = localStorage.getItem('token')
  const r = await fetch(url, {
    ...opts,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(opts.headers || {}),
    },
  })
  if (r.status === 401) {
    localStorage.removeItem('token')
    window.dispatchEvent(new Event('auth-expired'))
  }
  if (!r.ok) {
    const e = await r.json().catch(() => ({}))
    throw new Error(typeof e.detail === 'string' ? e.detail : 'Request failed')
  }
  return r.json()
}
const today = new Date().toISOString().slice(0, 10)
const isOverdue = t => t.status !== 'Done' && t.deadline && t.deadline < today
const badge = s => ({
  'To Do': 'bg-violet-100 text-violet-800', 'In Progress': 'bg-pink-100 text-pink-800', Done: 'bg-emerald-100 text-emerald-800',
  Active: 'bg-violet-600 text-white', 'On Hold': 'bg-amber-100 text-amber-800', Completed: 'bg-emerald-100 text-emerald-800',
  High: 'bg-pink-600 text-white', Medium: 'bg-violet-100 text-violet-800', Low: 'bg-slate-100 text-slate-600'
}[s] || 'bg-slate-100 text-slate-700')
const inp = 'w-full border border-violet-200 rounded-xl px-3 py-2 text-sm bg-white placeholder:text-slate-400'
const btn = 'bg-violet-600 hover:bg-violet-700 disabled:opacity-60 text-white text-sm font-semibold px-4 py-2 rounded-full'
const btn2 = 'border border-violet-200 hover:border-violet-400 hover:text-violet-700 disabled:opacity-50 text-sm font-medium px-3 py-1.5 rounded-full bg-white'
const COLUMNS = ['To Do', 'In Progress', 'Done']
const COLUMN_STYLE = {
  'To Do': { top: 'border-t-violet-600', dot: 'bg-violet-600', chip: 'bg-violet-600', panel: 'bg-violet-50 border-violet-100' },
  'In Progress': { top: 'border-t-pink-500', dot: 'bg-pink-500', chip: 'bg-pink-500', panel: 'bg-pink-50 border-pink-100' },
  Done: { top: 'border-t-emerald-500', dot: 'bg-emerald-500', chip: 'bg-emerald-500', panel: 'bg-emerald-50 border-emerald-100' },
}
const initials = name => (name || '?').split(' ').map(x => x[0]).slice(0, 2).join('').toUpperCase()
const PAGE_SIZE = 10
const emptyPage = { items: [], total: 0, page: 1, page_size: PAGE_SIZE }

function Icon({ d }) { return <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d={d} /></svg> }
function Stat({ label, value, sub, danger }) {
  return <div className={`rounded-2xl border p-4 ${danger && value > 0 ? 'bg-pink-600 border-pink-600 text-white' : 'bg-white border-violet-100'}`}>
    <p className={`text-[11px] font-bold uppercase tracking-[0.14em] ${danger && value > 0 ? 'text-pink-100' : 'text-violet-500'}`}>{label}</p>
    <p className="text-3xl font-extrabold tracking-tight mt-1">{value}</p>
    {sub && <p className={`text-xs mt-1 ${danger && value > 0 ? 'text-pink-100' : 'text-slate-500'}`}>{sub}</p>}</div>
}
function BarChart({ title, data }) {
  const max = Math.max(1, ...data.map(d => d.count))
  const colors = ['bg-violet-600', 'bg-pink-500', 'bg-fuchsia-500', 'bg-violet-400', 'bg-pink-400']
  return <div className="bg-white border border-violet-100 rounded-2xl p-5"><h3 className="font-bold tracking-tight mb-4">{title}</h3>
    {data.length === 0 ? <p className="text-sm text-slate-500">No data yet.</p> : data.map((d, i) => (
      <div key={d.label} className="flex items-center gap-3 mb-3 text-sm"><span className="w-32 shrink-0 text-slate-600 truncate font-medium">{d.label}</span>
        <div className="flex-1 bg-violet-50 rounded-full h-4"><div className={`${colors[i % colors.length]} h-4 rounded-full`} style={{ width: `${(d.count / max) * 100}%` }} /></div>
        <span className="w-8 text-right font-bold">{d.count}</span></div>))}</div>
}
function ProgressBar({ done, total }) {
  const pct = total ? Math.round(done / total * 100) : 0
  return <div>
    <div className="flex justify-between text-xs mb-1"><span className="text-slate-500">{done}/{total} tasks done</span><span className="font-bold text-violet-700">{pct}%</span></div>
    <div className="bg-violet-100 rounded-full h-2.5"><div className={`h-2.5 rounded-full ${pct === 100 ? 'bg-emerald-500' : 'bg-pink-500'}`} style={{ width: `${pct}%` }} /></div>
  </div>
}
function Modal({ title, onClose, children }) {
  return <div className="fixed inset-0 bg-violet-950/50 flex items-center justify-center z-50 p-4"><div className="bg-white rounded-3xl border-t-8 border-violet-600 w-full max-w-lg max-h-[90vh] overflow-auto p-6 shadow-2xl">
    <div className="flex justify-between items-center mb-4"><h3 className="font-extrabold text-lg tracking-tight">{title}</h3><button onClick={onClose} className="w-8 h-8 rounded-full bg-violet-50 text-violet-700 hover:bg-pink-500 hover:text-white text-xl leading-none">&times;</button></div>{children}</div></div>
}
function Field({ label, children }) { return <label className="block mb-3"><span className="text-[11px] font-bold uppercase tracking-[0.12em] text-violet-700 block mb-1.5">{label}</span>{children}</label> }
function EmptyRow({ colSpan, text }) {
  return <tr><td colSpan={colSpan} className="py-8 text-center text-sm text-slate-500">{text}</td></tr>
}
function Pagination({ data, onPage }) {
  const pages = Math.max(1, Math.ceil(data.total / data.page_size))
  return <div className="flex items-center justify-between mt-4 text-sm">
    <span className="text-slate-500">{data.total} record{data.total === 1 ? '' : 's'} · Page {data.page} of {pages}</span>
    <div className="flex gap-2">
      <button className={btn2} disabled={data.page <= 1} onClick={() => onPage(data.page - 1)}>Previous</button>
      <button className={btn2} disabled={data.page >= pages} onClick={() => onPage(data.page + 1)}>Next</button>
    </div></div>
}

function LoginPage({ onLogin }) {
  const [username, setUsername] = useState('admin')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async e => {
    e.preventDefault()
    if (!username.trim() || !password) { setError('Enter your username and password.'); return }
    setBusy(true); setError('')
    try {
      const r = await fetch('/api/auth/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: username.trim(), password }),
      })
      const data = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(data.detail || 'Login failed')
      localStorage.setItem('token', data.access_token)
      onLogin(data.user)
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }
  return <div className="min-h-screen bg-violet-100 flex items-center justify-center p-4">
    <div className="w-full max-w-4xl grid md:grid-cols-[1.15fr_1fr] bg-white rounded-[2rem] overflow-hidden shadow-xl border border-violet-200">
      <section className="bg-violet-700 text-white p-8 lg:p-10 hidden md:flex md:flex-col">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 bg-white text-violet-700 rounded-2xl flex items-center justify-center font-black text-xl">P</div>
          <div><p className="font-extrabold text-lg leading-tight">ProjectFlow</p><p className="text-xs uppercase tracking-[0.16em] text-violet-200">Task Management</p></div>
        </div>
        <h1 className="text-4xl font-black leading-tight tracking-tight mt-10">Your board,<br />at a glance.</h1>
        <p className="text-sm text-violet-200 mt-3 leading-relaxed">Projects, tasks, deadlines and team workload in one kanban workspace.</p>
        <div className="grid grid-cols-3 gap-3 mt-auto pt-10">
          {[['To Do', 'bg-violet-500'], ['In Progress', 'bg-pink-500'], ['Done', 'bg-emerald-500']].map(([label, color]) => (
            <div key={label} className="bg-violet-800 rounded-2xl p-3">
              <span className={`block h-1.5 rounded-full ${color} mb-3`} />
              <p className="text-xs font-bold">{label}</p>
              <span className="block bg-violet-700 rounded-lg h-8 mt-2" /><span className="block bg-violet-700 rounded-lg h-8 mt-2" />
            </div>))}
        </div>
      </section>
      <form onSubmit={submit} className="p-8 lg:p-10 self-center">
        <div className="flex items-center gap-2 mb-6 md:hidden">
          <div className="w-10 h-10 bg-violet-600 text-white rounded-2xl flex items-center justify-center font-black">P</div>
          <p className="font-extrabold">ProjectFlow</p>
        </div>
        <h2 className="text-3xl font-black tracking-tight">Welcome back</h2>
        <p className="text-sm text-slate-500 mt-2 mb-7">Sign in to see today's board and deadlines.</p>
        {error && <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl p-3 mb-4 text-sm">{error}</div>}
        <Field label="Username"><input className={inp} value={username} onChange={e => setUsername(e.target.value)} autoComplete="username" required /></Field>
        <Field label="Password"><input className={inp} type="password" value={password} onChange={e => setPassword(e.target.value)} autoComplete="current-password" required /></Field>
        <button className={btn + ' w-full py-3 mt-2'} disabled={busy}>{busy ? 'Signing in...' : 'Sign in to ProjectFlow'}</button>
        <p className="text-xs text-slate-400 mt-5 border-t border-violet-100 pt-4">Default login: admin / admin123 (change the JWT secret in .env for production).</p>
      </form>
    </div>
  </div>
}

export default function App() {
  const [user, setUser] = useState(null)
  const [authChecked, setAuthChecked] = useState(false)
  const [view, setView] = useState('dashboard')
  const [dash, setDash] = useState(null)
  const [projects, setProjects] = useState(emptyPage)
  const [tasks, setTasks] = useState(emptyPage)
  const [members, setMembers] = useState(emptyPage)
  const [allProjects, setAllProjects] = useState([])
  const [allMembers, setAllMembers] = useState([])
  const [boardTasks, setBoardTasks] = useState([])
  const [projectSearch, setProjectSearch] = useState('')
  const [taskSearch, setTaskSearch] = useState('')
  const [memberSearch, setMemberSearch] = useState('')
  const [boardSearch, setBoardSearch] = useState('')
  const [projectPage, setProjectPage] = useState(1)
  const [taskPage, setTaskPage] = useState(1)
  const [memberPage, setMemberPage] = useState(1)
  const [projectFilter, setProjectFilter] = useState('')
  const [taskSort, setTaskSort] = useState('deadline')
  const [taskSortDir, setTaskSortDir] = useState('asc')
  const [error, setError] = useState('')
  const [toast, setToast] = useState(null)
  const [loading, setLoading] = useState(false)
  const [form, setForm] = useState(null)
  const [formError, setFormError] = useState('')

  const showToast = (msg, type = 'success') => setToast({ msg, type })
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 3500)
    return () => clearTimeout(t)
  }, [toast])

  useEffect(() => {
    const onExpired = () => { setUser(null); setAuthChecked(true) }
    window.addEventListener('auth-expired', onExpired)
    if (localStorage.getItem('token')) {
      api('/api/auth/me').then(setUser).catch(() => setUser(null)).finally(() => setAuthChecked(true))
    } else setAuthChecked(true)
    return () => window.removeEventListener('auth-expired', onExpired)
  }, [])

  const load = useCallback(async () => {
    if (!user) return
    setLoading(true)
    try {
      const qs = (page, search, extra = '') =>
        `?page=${page}&page_size=${PAGE_SIZE}&search=${encodeURIComponent(search)}${extra}`
      const filterQs = projectFilter ? `&project_id=${projectFilter}` : ''
      const [d, p, t, m, ap, am, bt] = await Promise.all([
        api('/api/dashboard'),
        api('/api/projects' + qs(projectPage, projectSearch)),
        api('/api/tasks' + qs(taskPage, taskSearch, `${filterQs}&sort_by=${taskSort}&sort_dir=${taskSortDir}`)),
        api('/api/members' + qs(memberPage, memberSearch)),
        api('/api/projects?page=1&page_size=100&sort_by=name&sort_dir=asc'),
        api('/api/members?page=1&page_size=100&sort_by=name&sort_dir=asc'),
        // Kanban board needs the whole (filtered) board, not one page.
        api(`/api/tasks?page=1&page_size=100&search=${encodeURIComponent(boardSearch)}${filterQs}&sort_by=deadline&sort_dir=asc`),
      ])
      setDash(d); setProjects(p); setTasks(t); setMembers(m)
      setAllProjects(ap.items); setAllMembers(am.items); setBoardTasks(bt.items)
      setError('')
    } catch (e) {
      if (localStorage.getItem('token')) setError('Cannot reach backend. Start the API on port 8000, then refresh. (' + e.message + ')')
    } finally { setLoading(false) }
  }, [user, projectPage, taskPage, memberPage, projectSearch, taskSearch,
      memberSearch, boardSearch, projectFilter, taskSort, taskSortDir])

  useEffect(() => {
    const t = setTimeout(load, 250) // small debounce for search typing
    return () => clearTimeout(t)
  }, [load])

  const logout = () => { localStorage.removeItem('token'); setUser(null) }
  const openForm = (type, data) => { setFormError(''); setForm({ type, data }) }
  const newTask = () => openForm('tasks', {
    title: '', project_id: allProjects[0]?.id || '', assignee_id: allMembers[0]?.id || '',
    status: 'To Do', priority: 'Medium', deadline: today, description: '',
  })

  const save = async e => {
    e.preventDefault()
    const { type, data } = form
    const payload = { ...data }
    delete payload.project_name; delete payload.assignee_name
    delete payload.task_count; delete payload.done_count; delete payload.owner_id
    if (type === 'projects' && (!payload.name?.trim() || !payload.client?.trim())) {
      setFormError('Project name and client are required.'); return
    }
    if (type === 'members') {
      if (!payload.name?.trim() || !payload.role?.trim()) { setFormError('Name and role are required.'); return }
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(payload.email || '')) { setFormError('Enter a valid email address.'); return }
    }
    if (type === 'tasks') {
      if (!payload.title?.trim()) { setFormError('Task title is required.'); return }
      if (!payload.project_id) { setFormError('Select a project (create one first if the list is empty).'); return }
      payload.project_id = Number(payload.project_id)
      payload.assignee_id = payload.assignee_id ? Number(payload.assignee_id) : null
    }
    try {
      await api(`/api/${type}` + (data.id ? '/' + data.id : ''),
        { method: data.id ? 'PUT' : 'POST', body: JSON.stringify(payload) })
      setForm(null); setFormError('')
      showToast(data.id ? 'Record updated.' : 'Record created.')
      load()
    } catch (err) { setFormError(err.message) }
  }
  const remove = async (type, id, label) => {
    const extra = type === 'projects' ? ' Its tasks will also be deleted.' : ''
    if (!confirm(`Delete ${label}?${extra} This cannot be undone.`)) return
    try { await api(`/api/${type}/${id}`, { method: 'DELETE' }); showToast('Record deleted.'); load() }
    catch (err) { showToast(err.message, 'error') }
  }
  const move = async (task, dir) => {
    const next = COLUMNS[COLUMNS.indexOf(task.status) + dir]
    if (!next) return
    try {
      await api(`/api/tasks/${task.id}/status`, { method: 'PATCH', body: JSON.stringify({ status: next }) })
      showToast(`Task moved to ${next}.`); load()
    } catch (err) { showToast(err.message, 'error') }
  }
  const setTaskStatus = async (task, status) => {
    try {
      await api(`/api/tasks/${task.id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) })
      showToast(`Task marked ${status}.`); load()
    } catch (err) { showToast(err.message, 'error'); load() }
  }
  const exportCsv = async () => {
    try {
      const params = new URLSearchParams()
      if (taskSearch) params.set('search', taskSearch)
      if (projectFilter) params.set('project_id', projectFilter)
      const r = await fetch('/api/tasks/export.csv?' + params, {
        headers: { Authorization: `Bearer ${localStorage.getItem('token')}` },
      })
      if (!r.ok) throw new Error('Export failed')
      const url = URL.createObjectURL(await r.blob())
      const a = document.createElement('a')
      a.href = url; a.download = 'tasks.csv'; a.click()
      URL.revokeObjectURL(url)
      showToast('Tasks CSV downloaded.')
    } catch (err) { showToast(err.message, 'error') }
  }
  const setField = (k, v) => setForm({ ...form, data: { ...form.data, [k]: v } })

  if (!authChecked) return <div className="min-h-screen bg-slate-50 flex items-center justify-center text-sm text-slate-500">Loading...</div>
  if (!user) return <LoginPage onLogin={setUser} />

  const nav = [['dashboard', 'Dashboard', 'M3 12l9-9 9 9M5 10v10h5v-6h4v6h5V10'], ['board', 'Task Board', 'M4 4h5v16H4zM10 4h5v10h-5zM16 4h5v13h-5z'],
               ['projects', 'Projects', 'M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V7z'],
               ['tasks', 'Tasks', 'M9 6h11M9 12h11M9 18h11M4 5l1 1 2-2M4 11l1 1 2-2M4 17l1 1 2-2'],
               ['team', 'Team', 'M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2M9 11a4 4 0 100-8 4 4 0 000 8zM22 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75']]
  const s = dash?.stats || {}
  const titles = { dashboard: 'Dashboard', board: 'Task Board', projects: 'Projects', tasks: 'Tasks', team: 'Team Members' }
  const searchValue = { board: boardSearch, projects: projectSearch, tasks: taskSearch, team: memberSearch }[view] || ''
  const onSearch = v => {
    if (view === 'board') setBoardSearch(v)
    if (view === 'projects') { setProjectSearch(v); setProjectPage(1) }
    if (view === 'tasks') { setTaskSearch(v); setTaskPage(1) }
    if (view === 'team') { setMemberSearch(v); setMemberPage(1) }
  }

  const taskCard = t => (
    <div key={t.id} className={`bg-white rounded-2xl border border-t-4 ${COLUMN_STYLE[t.status]?.top || 'border-t-violet-600'} p-4 mb-3 shadow-sm ${isOverdue(t) ? 'border-pink-300 ring-1 ring-pink-200' : 'border-violet-100'}`}>
      <div className="flex items-start justify-between gap-2">
        <p className="font-bold text-sm leading-snug">{t.title}</p>
        <span className={`shrink-0 px-2 py-0.5 rounded-full text-[11px] font-bold ${badge(t.priority)}`}>{t.priority}</span>
      </div>
      <p className="text-xs text-slate-500 mt-1.5">{t.project_name || 'No project'}</p>
      <div className="flex items-center gap-2 mt-3">
        <span className={`w-7 h-7 rounded-full text-[11px] font-black flex items-center justify-center ${t.assignee_name ? 'bg-violet-100 text-violet-700' : 'bg-slate-100 text-slate-500'}`}>{initials(t.assignee_name)}</span>
        <span className="text-xs font-medium flex-1 truncate">{t.assignee_name || 'Unassigned'}</span>
        <span className={`text-xs font-semibold ${isOverdue(t) ? 'text-pink-700' : 'text-slate-500'}`}>{t.deadline}</span>
      </div>
      {isOverdue(t) && <p className="mt-2 inline-block bg-pink-600 text-white text-[11px] font-bold px-2 py-0.5 rounded-full">Overdue</p>}
      <div className="flex gap-2 mt-3 flex-wrap">
        {t.status !== 'To Do' && <button className={btn2} onClick={() => move(t, -1)}>&larr; Back</button>}
        {t.status !== 'Done' && <button className="bg-pink-500 hover:bg-pink-600 text-white text-sm font-semibold px-3 py-1.5 rounded-full" onClick={() => move(t, 1)}>Move &rarr;</button>}
        <button className={btn2} onClick={() => openForm('tasks', { ...t })}>Edit</button>
      </div></div>)

  const kanbanBoard = (
    <div className="grid md:grid-cols-3 gap-4">{COLUMNS.map(col => {
      const colTasks = boardTasks.filter(t => t.status === col)
      return <div key={col} className={`border rounded-3xl p-4 ${COLUMN_STYLE[col].panel}`}>
        <h3 className="font-extrabold tracking-tight mb-3 flex items-center gap-2">
          <span className={`w-2.5 h-2.5 rounded-full ${COLUMN_STYLE[col].dot}`} />{col}
          <span className={`ml-auto text-xs font-bold text-white px-2 py-0.5 rounded-full ${COLUMN_STYLE[col].chip}`}>{colTasks.length}</span>
        </h3>
        {colTasks.map(taskCard)}
        {colTasks.length === 0 &&
          <p className="text-sm text-slate-500 bg-white/70 border border-dashed border-violet-200 rounded-2xl p-4 text-center">{boardSearch || projectFilter ? 'No tasks match your search/filter.' : 'No tasks here yet.'}</p>}
      </div>
    })}</div>)

  return <div className="flex min-h-screen bg-[#faf7ff]">
    <aside className="w-64 shrink-0 bg-white border-r border-violet-100 p-5 hidden md:flex md:flex-col sticky top-0 h-screen">
      <div className="flex items-center gap-3 px-1"><div className="w-10 h-10 bg-violet-600 text-white rounded-2xl flex items-center justify-center font-black text-lg">P</div>
        <div><p className="font-extrabold leading-tight tracking-tight">ProjectFlow</p><p className="text-[10px] uppercase tracking-[0.16em] text-violet-500 font-bold">Task Management</p></div></div>
      <nav className="mt-9 space-y-1.5">{nav.map(([k, label, d]) => (
        <button key={k} onClick={() => setView(k)} className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-full text-sm ${view === k ? 'bg-violet-600 text-white font-bold shadow-sm' : 'text-slate-600 hover:bg-violet-50 hover:text-violet-800 font-medium'}`}><Icon d={d} />{label}</button>))}</nav>
      <div className="mt-10 bg-pink-50 border border-pink-100 rounded-2xl p-4">
        <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-pink-600">Heads up</p>
        <p className="text-xs text-slate-600 mt-2 leading-relaxed">Overdue tasks are highlighted in pink on the board and task list.</p>
      </div>
      <div className="mt-auto pt-5 border-t border-violet-100 flex items-center gap-3">
        <div className="w-9 h-9 rounded-full bg-pink-500 text-white font-bold flex items-center justify-center uppercase">{user.username.slice(0, 1)}</div>
        <div className="min-w-0 flex-1"><p className="text-sm font-semibold truncate">{user.username}</p><p className="text-xs text-slate-500 capitalize">{user.role}</p></div>
        <button className="text-xs font-semibold border border-violet-200 hover:border-pink-400 hover:text-pink-600 rounded-full px-2.5 py-1.5" onClick={logout}>Log out</button>
      </div>
    </aside>

    <main className="flex-1 p-5 lg:p-8 max-w-[1400px] mx-auto w-full min-w-0">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div><p className="text-[11px] font-bold uppercase tracking-[0.2em] text-pink-600">ProjectFlow / {titles[view]}</p>
          <h1 className="text-4xl font-black tracking-tight mt-1">{view === 'dashboard' ? "Today's board" : titles[view]}</h1></div>
        <div className="flex gap-2 md:hidden flex-wrap">{nav.map(([k, label]) => <button key={k} onClick={() => setView(k)} className={btn2}>{label}</button>)}
          <button className={btn2} onClick={logout}>Log out</button></div>
        {view !== 'dashboard' && <input className={inp + ' max-w-xs'} placeholder={`Search ${titles[view].toLowerCase()}...`} value={searchValue} onChange={e => onSearch(e.target.value)} />}
      </div>
      {error && <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl p-4 mb-6 text-sm">{error}</div>}
      {loading && <p className="text-sm text-slate-500 mb-4">Loading...</p>}

      {view === 'dashboard' && (dash ? <>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-5">
          <Stat label="Projects" value={s.total_projects} sub={`${s.active_projects} active`} />
          <Stat label="Tasks" value={s.total_tasks} sub={`${s.in_progress} in progress`} />
          <Stat label="Completed" value={s.done_tasks} sub={s.total_tasks ? `${Math.round(s.done_tasks / s.total_tasks * 100)}% of all tasks` : ''} />
          <Stat label="Overdue" value={s.overdue_tasks} sub="Past deadline, not done" danger />
        </div>
        <section className="mb-5">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
            <h2 className="text-xl font-extrabold tracking-tight">Kanban board</h2>
            <div className="flex flex-wrap gap-2">
              <input className={inp + ' w-52'} placeholder="Search board..." value={boardSearch} onChange={e => setBoardSearch(e.target.value)} />
              <select className={inp + ' w-52'} value={projectFilter} onChange={e => { setProjectFilter(e.target.value); setTaskPage(1) }}>
                <option value="">All projects</option>{allProjects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
              <button className={btn} onClick={newTask}>+ Add Task</button>
            </div>
          </div>
          {kanbanBoard}
        </section>
        <div className="grid lg:grid-cols-2 gap-4 mb-4">
          <div className="bg-white border border-violet-100 rounded-2xl p-5">
            <div className="flex items-center justify-between mb-4"><h3 className="font-bold tracking-tight">Project progress</h3>
              <button className="text-xs font-bold text-violet-700 underline underline-offset-4" onClick={() => setView('projects')}>All projects</button></div>
            {allProjects.length === 0 ? <p className="text-sm text-slate-500">No projects yet.</p> :
              allProjects.slice(0, 6).map(p => <div key={p.id} className="py-3 border-b border-violet-50 last:border-0">
                <div className="flex items-center gap-2 mb-1.5"><p className="font-semibold text-sm flex-1 truncate">{p.name}</p>
                  <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${badge(p.status)}`}>{p.status}</span></div>
                <ProgressBar done={p.done_count || 0} total={p.task_count || 0} />
              </div>)}
          </div>
          <BarChart title="Open Tasks per Member" data={dash.workload.map(d => ({ label: d.name, count: d.open_tasks }))} />
        </div>
        <div className="bg-white border border-violet-100 rounded-2xl p-5 overflow-x-auto"><h3 className="font-bold tracking-tight mb-2">Upcoming Deadlines</h3>
          {dash.upcoming_deadlines.length === 0 ? <p className="text-sm text-slate-500">No upcoming deadlines. All caught up.</p> :
          <table className="w-full text-sm"><thead><tr className="text-left text-[11px] uppercase tracking-wider text-violet-500 border-b-2 border-violet-100"><th className="py-2">Task</th><th>Project</th><th>Assignee</th><th>Priority</th><th>Deadline</th><th>Status</th></tr></thead>
            <tbody>{dash.upcoming_deadlines.map(t => <tr key={t.id} className={`border-b border-violet-50 last:border-0 ${isOverdue(t) ? 'bg-pink-50' : ''}`}>
              <td className="py-3 font-bold">{t.title}</td><td>{t.project_name}</td><td>{t.assignee_name || '-'}</td>
              <td><span className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-bold ${badge(t.priority)}`}>{t.priority}</span></td>
              <td className={isOverdue(t) ? 'text-pink-700 font-bold' : ''}>{t.deadline}{isOverdue(t) ? ' (overdue)' : ''}</td>
              <td><span className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-bold ${badge(t.status)}`}>{t.status}</span></td></tr>)}</tbody></table>}</div></>
        : !loading && <p className="text-sm text-slate-500">No dashboard data available.</p>)}

      {view === 'board' && <>
        <div className="flex flex-wrap gap-2 mb-4">
          <select className={inp + ' w-64'} value={projectFilter} onChange={e => { setProjectFilter(e.target.value); setTaskPage(1) }}>
            <option value="">All projects</option>{allProjects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
          <button className={btn} onClick={newTask}>+ Add Task</button>
        </div>
        {kanbanBoard}</>}

      {view === 'projects' && <div className="bg-white border border-violet-100 rounded-2xl p-5">
        <div className="flex justify-between mb-4"><h3 className="font-bold tracking-tight">All Projects ({projects.total})</h3>
          <button className={btn} onClick={() => openForm('projects', { name: '', client: '', status: 'Active', deadline: today, description: '' })}>+ Add Project</button></div>
        <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-[11px] uppercase tracking-wider text-violet-500 border-b-2 border-violet-100"><th className="py-2">Project</th><th>Client</th><th>Progress</th><th>Deadline</th><th>Status</th><th className="text-right">Actions</th></tr></thead>
          <tbody>{projects.items.length === 0 ? <EmptyRow colSpan={6} text={projectSearch ? 'No projects match your search.' : 'No projects yet. Add your first project.'} /> :
            projects.items.map(p => <tr key={p.id} className="border-b border-violet-50 last:border-0 hover:bg-violet-50/60"><td className="py-2.5"><span className="font-medium">{p.name}</span>{p.description && <span className="block text-xs text-slate-500">{p.description}</span>}</td>
            <td>{p.client}</td><td className="w-48 pr-4"><ProgressBar done={p.done_count} total={p.task_count} /></td>
            <td>{p.deadline}</td><td><span className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${badge(p.status)}`}>{p.status}</span></td>
            <td className="text-right whitespace-nowrap"><button className={btn2} onClick={() => openForm('projects', { ...p })}>Edit</button>{' '}
              <button className={btn2 + ' text-red-600'} onClick={() => remove('projects', p.id, `project "${p.name}"`)}>Delete</button></td></tr>)}</tbody></table></div>
        <Pagination data={projects} onPage={setProjectPage} /></div>}

      {view === 'tasks' && <div className="bg-white border border-violet-100 rounded-2xl p-5">
        <div className="flex flex-wrap justify-between gap-3 mb-4"><h3 className="font-bold tracking-tight">All Tasks ({tasks.total})</h3>
          <div className="flex flex-wrap gap-2">
            <select className={inp + ' w-52'} value={projectFilter} onChange={e => { setProjectFilter(e.target.value); setTaskPage(1) }}>
              <option value="">All projects</option>{allProjects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
            <select className={inp + ' w-48'} value={`${taskSort}:${taskSortDir}`} onChange={e => { const [a, b] = e.target.value.split(':'); setTaskSort(a); setTaskSortDir(b); setTaskPage(1) }}>
              <option value="deadline:asc">Deadline: soonest</option><option value="deadline:desc">Deadline: latest</option>
              <option value="title:asc">Title A-Z</option><option value="priority:asc">Priority</option>
              <option value="status:asc">Status</option><option value="id:desc">Newest first</option></select>
            <button className={btn2} onClick={exportCsv}>Export CSV</button>
            <button className={btn} onClick={newTask}>+ Add Task</button></div></div>
        <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-[11px] uppercase tracking-wider text-violet-500 border-b-2 border-violet-100"><th className="py-2">Task</th><th>Project</th><th>Assignee</th><th>Priority</th><th>Deadline</th><th>Status</th><th className="text-right">Actions</th></tr></thead>
          <tbody>{tasks.items.length === 0 ? <EmptyRow colSpan={7} text={taskSearch || projectFilter ? 'No tasks match your search/filter.' : 'No tasks yet. Add your first task.'} /> :
            tasks.items.map(t => <tr key={t.id} className={`border-b last:border-0 ${isOverdue(t) ? 'bg-pink-50' : ''}`}><td className="py-2.5 font-medium">{t.title}</td><td>{t.project_name}</td><td>{t.assignee_name || '-'}</td>
            <td><span className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${badge(t.priority)}`}>{t.priority}</span></td>
            <td className={isOverdue(t) ? 'text-pink-700 font-bold' : ''}>{t.deadline}{isOverdue(t) ? ' (overdue)' : ''}</td>
            <td><select className="border border-violet-200 rounded-full px-2.5 py-1.5 text-sm bg-white font-medium" value={t.status}
              onChange={e => setTaskStatus(t, e.target.value)}>
              {COLUMNS.map(c => <option key={c}>{c}</option>)}</select></td>
            <td className="text-right whitespace-nowrap"><button className={btn2} onClick={() => openForm('tasks', { ...t })}>Edit</button>{' '}
              <button className={btn2 + ' text-red-600'} onClick={() => remove('tasks', t.id, `task "${t.title}"`)}>Delete</button></td></tr>)}</tbody></table></div>
        <Pagination data={tasks} onPage={setTaskPage} /></div>}

      {view === 'team' && <div className="bg-white border border-violet-100 rounded-2xl p-5">
        <div className="flex justify-between mb-4"><h3 className="font-bold tracking-tight">Team Members ({members.total})</h3>
          <button className={btn} onClick={() => openForm('members', { name: '', role: '', email: '' })}>+ Add Member</button></div>
        {members.items.length === 0
          ? <p className="text-sm text-slate-500 py-6 text-center">{memberSearch ? 'No members match your search.' : 'No team members yet. Add your first member.'}</p>
          : <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">{members.items.map(m => (
            <div key={m.id} className="border border-violet-100 rounded-3xl p-5 bg-violet-50/50">
              <div className="flex items-center gap-3"><div className={`w-11 h-11 rounded-full text-white font-black flex items-center justify-center ${m.id % 2 ? 'bg-violet-600' : 'bg-pink-500'}`}>{initials(m.name)}</div>
                <div><p className="font-medium text-sm">{m.name}</p><p className="text-xs text-slate-500">{m.role}</p></div></div>
              <p className="text-sm text-slate-600 mt-3">{m.email}</p>
              <p className="text-xs text-slate-500 mt-1">{boardTasks.filter(t => t.assignee_id === m.id && t.status !== 'Done').length} open tasks</p>
              <div className="flex gap-2 mt-3"><button className={btn2} onClick={() => openForm('members', { ...m })}>Edit</button>
                <button className={btn2 + ' text-red-600'} onClick={() => remove('members', m.id, `member "${m.name}"`)}>Delete</button></div></div>))}</div>}
        <Pagination data={members} onPage={setMemberPage} /></div>}

      {form && <Modal title={(form.data.id ? 'Edit ' : 'Add ') + { projects: 'Project', tasks: 'Task', members: 'Member' }[form.type]} onClose={() => setForm(null)}>
        <form onSubmit={save}>
          {formError && <div className="bg-red-50 border border-red-200 text-red-700 rounded-lg p-3 mb-4 text-sm">{formError}</div>}
          {form.type === 'projects' && <>
            <Field label="Project name"><input required className={inp} value={form.data.name} onChange={e => setField('name', e.target.value)} /></Field>
            <Field label="Client"><input required className={inp} value={form.data.client} onChange={e => setField('client', e.target.value)} placeholder="e.g. Spice Route, Lahore" /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Status"><select className={inp} value={form.data.status} onChange={e => setField('status', e.target.value)}>{['Active', 'On Hold', 'Completed'].map(x => <option key={x}>{x}</option>)}</select></Field>
              <Field label="Deadline"><input type="date" className={inp} value={form.data.deadline || ''} onChange={e => setField('deadline', e.target.value)} /></Field></div>
            <Field label="Description"><textarea className={inp} rows="3" value={form.data.description || ''} onChange={e => setField('description', e.target.value)} /></Field></>}
          {form.type === 'tasks' && <>
            <Field label="Task title"><input required className={inp} value={form.data.title} onChange={e => setField('title', e.target.value)} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Project"><select required className={inp} value={form.data.project_id} onChange={e => setField('project_id', e.target.value)}>
                <option value="">Select project</option>{allProjects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
              <Field label="Assignee"><select className={inp} value={form.data.assignee_id || ''} onChange={e => setField('assignee_id', e.target.value)}><option value="">Unassigned</option>{allMembers.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</select></Field>
              <Field label="Status"><select className={inp} value={form.data.status} onChange={e => setField('status', e.target.value)}>{COLUMNS.map(x => <option key={x}>{x}</option>)}</select></Field>
              <Field label="Priority"><select className={inp} value={form.data.priority} onChange={e => setField('priority', e.target.value)}>{['Low', 'Medium', 'High'].map(x => <option key={x}>{x}</option>)}</select></Field>
            </div>
            <Field label="Deadline"><input type="date" className={inp} value={form.data.deadline || ''} onChange={e => setField('deadline', e.target.value)} /></Field>
            <Field label="Description"><textarea className={inp} rows="2" value={form.data.description || ''} onChange={e => setField('description', e.target.value)} /></Field></>}
          {form.type === 'members' && <>
            <Field label="Full name"><input required className={inp} value={form.data.name} onChange={e => setField('name', e.target.value)} /></Field>
            <Field label="Role"><input required className={inp} value={form.data.role} onChange={e => setField('role', e.target.value)} placeholder="e.g. Frontend Developer" /></Field>
            <Field label="Email"><input required type="email" className={inp} value={form.data.email} onChange={e => setField('email', e.target.value)} /></Field></>}
          <div className="flex justify-end gap-2 mt-2"><button type="button" className={btn2} onClick={() => setForm(null)}>Cancel</button><button className={btn}>Save</button></div>
        </form></Modal>}

      {toast && <div className={`fixed bottom-5 right-5 z-50 rounded-full px-5 py-3 text-sm font-semibold shadow-xl text-white ${toast.type === 'error' ? 'bg-pink-600' : 'bg-violet-700'}`}>{toast.msg}</div>}
    </main>
  </div>
}
