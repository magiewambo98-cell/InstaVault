import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { EmptyState, PageHeading } from '../components/common';
import { useAuth, useUi } from '../context/hooks';
import { dateInputValue, formatDate, formatDateTime, plural, roleLabel } from '../lib/format';

const COLUMNS = [
  { status: 'todo', title: 'To do' },
  { status: 'in_progress', title: 'In progress' },
  { status: 'done', title: 'Done' },
];

const PRIORITIES = { high: 'High priority', normal: 'Normal', low: 'Low priority' };
const EMPTY_FORM = { title: '', description: '', assigneeId: '', dueDate: '', priority: 'normal' };

function TaskCard({ task, me, canManage, team, onSaved, onDeleted }) {
  const ui = useUi();
  const [note, setNote] = useState('');
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const mine = task.assigneeId === me.id;
  const owns = me.role === 'admin' || task.createdBy === me.id;
  const canEdit = canManage && owns;
  const overdue =
    task.status !== 'done' && task.dueDate && task.dueDate < dateInputValue();

  /** Sends one change and hands the updated task back to the page. */
  const send = async (path, options, message) => {
    setBusy(true);
    try {
      const result = await api(path, options);
      onSaved(result.task);
      if (message) ui.notify(message, 'success');
      return true;
    } catch (error) {
      ui.notify(error.message, 'error');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const patch = (changes, message) =>
    send(`/api/tasks/${task.id}`, { method: 'PATCH', body: changes }, message);

  const addNote = async (event) => {
    event.preventDefault();
    if (!note.trim()) return;
    const saved = await send(`/api/tasks/${task.id}/notes`, { method: 'POST', body: { text: note } });
    if (saved) setNote('');
  };

  const rename = async () => {
    const title = await ui.prompt({
      title: 'Edit task title',
      label: 'Title',
      initialValue: task.title,
      confirmLabel: 'Save',
    });
    if (title !== null) patch({ title }, 'Task updated.');
  };

  const remove = async () => {
    const confirmed = await ui.confirm({
      title: 'Delete this task?',
      message: `“${task.title}” and its notes are removed for everyone.`,
      confirmLabel: 'Delete task',
      danger: true,
    });
    if (!confirmed) return;

    setBusy(true);
    try {
      await api(`/api/tasks/${task.id}`, { method: 'DELETE' });
      onDeleted(task.id);
      ui.notify('Task deleted.', 'success');
    } catch (error) {
      ui.notify(error.message, 'error');
      setBusy(false);
    }
  };

  return (
    <article className={`task-card priority-${task.priority}`}>
      <div className="task-card-top">
        <strong>{task.title}</strong>
        {task.priority !== 'normal' && (
          <span className={`status-pill ${task.priority === 'high' ? 'status-off' : 'status-original'}`}>
            {PRIORITIES[task.priority]}
          </span>
        )}
      </div>

      {task.description && <p className="task-description">{task.description}</p>}

      <dl className="post-meta">
        <div>
          <dt>Assigned to</dt>
          <dd>{task.assigneeName ? `${task.assigneeName}${mine ? ' (you)' : ''}` : 'Nobody yet'}</dd>
        </div>
        <div>
          <dt>Due</dt>
          <dd className={overdue ? 'bad-text' : ''}>
            {task.dueDate ? `${formatDate(`${task.dueDate}T12:00:00`)}${overdue ? ' — overdue' : ''}` : 'No due date'}
          </dd>
        </div>
        <div><dt>From</dt><dd>{task.createdByName}</dd></div>
      </dl>

      {(mine || canManage) && (
        <label className="field task-status">
          <span>Status</span>
          <select
            value={task.status}
            disabled={busy}
            onChange={(event) => patch({ status: event.target.value })}
          >
            {COLUMNS.map((column) => (
              <option key={column.status} value={column.status}>{column.title}</option>
            ))}
          </select>
        </label>
      )}

      <button className="text-button task-toggle" type="button" onClick={() => setOpen(!open)}>
        {open ? 'Hide details' : `Notes (${task.notes.length})${canEdit ? ' and options' : ''}`}
      </button>

      {open && (
        <div className="task-details">
          {task.notes.map((item) => (
            <div className="task-note" key={item.id}>
              <small>{item.authorName} · {formatDateTime(item.createdAt)}</small>
              <p>{item.text}</p>
            </div>
          ))}

          <form className="task-note-form" onSubmit={addNote}>
            <input
              value={note}
              maxLength={2000}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Add a progress note…"
              aria-label="Progress note"
            />
            <button className="button button-secondary" type="submit" disabled={busy || !note.trim()}>
              Add
            </button>
          </form>

          {canEdit && (
            <>
              <label className="field">
                <span>Reassign to</span>
                <select
                  value={task.assigneeId || ''}
                  disabled={busy}
                  onChange={(event) => patch({ assigneeId: event.target.value || null }, 'Task reassigned.')}
                >
                  <option value="">Nobody yet</option>
                  {team.map((person) => (
                    <option key={person.id} value={person.id}>
                      {person.name} · {roleLabel(person.role)}
                    </option>
                  ))}
                </select>
              </label>
              <div className="queue-actions">
                <button className="button button-secondary" type="button" disabled={busy} onClick={rename}>
                  Edit title
                </button>
                <button className="button button-danger-outline" type="button" disabled={busy} onClick={remove}>
                  Delete
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </article>
  );
}

export default function Tasks() {
  const { user } = useAuth();
  const ui = useUi();
  const [state, setState] = useState({ loading: true, tasks: [], team: [], canManage: false });
  const [form, setForm] = useState(EMPTY_FORM);
  const [who, setWho] = useState('all');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    api('/api/tasks')
      .then((result) => {
        if (!cancelled) setState({ loading: false, ...result });
      })
      .catch(() => {
        if (!cancelled) setState((current) => ({ ...current, loading: false }));
      });
    return () => { cancelled = true; };
  }, []);

  const { tasks, team, canManage } = state;

  const saved = (task) =>
    setState((current) => ({
      ...current,
      tasks: current.tasks.map((item) => (item.id === task.id ? task : item)),
    }));

  const deleted = (id) =>
    setState((current) => ({
      ...current,
      tasks: current.tasks.filter((item) => item.id !== id),
    }));

  const create = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result = await api('/api/tasks', { method: 'POST', body: form });
      setState((current) => ({ ...current, tasks: [result.task, ...current.tasks] }));
      setForm(EMPTY_FORM);
      ui.notify(
        result.task.assigneeName
          ? `Task assigned to ${result.task.assigneeName}.`
          : 'Task created without an assignee.',
        'success'
      );
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  };

  const shown = tasks.filter(
    (task) =>
      who === 'all' ||
      (who === 'none' ? !task.assigneeId : task.assigneeId === who)
  );
  const open = tasks.filter((task) => task.status !== 'done').length;

  return (
    <section className="section-block">
      <PageHeading
        eyebrow="TEAM WORK"
        title={canManage ? 'Team tasks' : 'Your tasks'}
        aside={<span className="queue-total">{plural(open, 'open task')}</span>}
      >
        {canManage
          ? 'Assign work to people, set due dates and follow progress. Each person sees only the tasks assigned to them.'
          : 'Work assigned to you by a manager. Move each task along as you go and leave notes on your progress.'}
      </PageHeading>

      {canManage && (
        <form className="panel" onSubmit={create}>
          <h3 className="panel-title">Assign a task</h3>
          <div className="form-grid task-form">
            <label className="field wide">
              <span>What needs doing?</span>
              <input
                value={form.title}
                maxLength={140}
                onChange={(event) => setForm({ ...form, title: event.target.value })}
                placeholder="e.g. Prepare 10 graduation posts for Kenyatta University"
                required
              />
            </label>
            <label className="field">
              <span>Assign to</span>
              <select
                value={form.assigneeId}
                onChange={(event) => setForm({ ...form, assigneeId: event.target.value })}
              >
                <option value="">Nobody yet</option>
                {team.map((person) => (
                  <option key={person.id} value={person.id}>
                    {person.name}{person.id === user.id ? ' (you)' : ''} · {roleLabel(person.role)}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Due date</span>
              <input
                type="date"
                value={form.dueDate}
                onChange={(event) => setForm({ ...form, dueDate: event.target.value })}
              />
            </label>
            <label className="field">
              <span>Priority</span>
              <select
                value={form.priority}
                onChange={(event) => setForm({ ...form, priority: event.target.value })}
              >
                {Object.entries(PRIORITIES).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </label>
            <label className="field wide">
              <span>Details (optional)</span>
              <textarea
                value={form.description}
                maxLength={4000}
                rows={3}
                onChange={(event) => setForm({ ...form, description: event.target.value })}
                placeholder="Which folder, which accounts, what the captions should say…"
              />
            </label>
          </div>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="button button-primary" type="submit" disabled={busy || !form.title.trim()}>
            {busy ? 'Creating…' : 'Create task'}
          </button>
        </form>
      )}

      {canManage && tasks.length > 0 && (
        <div className="toolbar">
          <select
            className="select"
            value={who}
            onChange={(event) => setWho(event.target.value)}
            aria-label="Filter tasks by person"
          >
            <option value="all">Everyone's tasks</option>
            <option value={user.id}>Assigned to me</option>
            <option value="none">Not assigned</option>
            {team.filter((person) => person.id !== user.id).map((person) => (
              <option key={person.id} value={person.id}>{person.name}</option>
            ))}
          </select>
          <span className="result-count">{plural(shown.length, 'task')}</span>
        </div>
      )}

      {state.loading ? (
        <div className="notice notice-info">Loading tasks…</div>
      ) : tasks.length ? (
        <div className="task-board">
          {COLUMNS.map((column) => {
            const items = shown.filter((task) => task.status === column.status);
            return (
              <div className="task-column" key={column.status}>
                <h3>{column.title} <span>{items.length}</span></h3>
                {items.map((task) => (
                  <TaskCard
                    key={task.id}
                    task={task}
                    me={user}
                    canManage={canManage}
                    team={team}
                    onSaved={saved}
                    onDeleted={deleted}
                  />
                ))}
                {!items.length && <p className="small-note">Nothing here.</p>}
              </div>
            );
          })}
        </div>
      ) : (
        <EmptyState icon="☑" title={canManage ? 'No tasks yet' : 'Nothing assigned to you'}>
          {canManage
            ? 'Create the first task above and assign it to someone on the team.'
            : 'When a manager assigns you a task it appears here.'}
        </EmptyState>
      )}
    </section>
  );
}
