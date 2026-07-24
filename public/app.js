const form = document.getElementById('task-form');
const input = document.getElementById('task-input');
const reminderFormInput = document.getElementById('reminder-input');
const list = document.getElementById('task-list');
const emptyMessage = document.getElementById('empty-message');
const historyList = document.getElementById('history-list');
const emptyHistoryMessage = document.getElementById('empty-history-message');
const alarmContainer = document.getElementById('alarm-container');

let tasks = [];
let audioCtx = null;
const alertedReminders = new Set();
const activeAlarms = new Map();

function formatDate(isoString) {
  return new Date(isoString).toLocaleString('es', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function toDatetimeLocalValue(isoString) {
  if (!isoString) return '';
  const d = new Date(isoString);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function daysSince(isoString) {
  const created = new Date(isoString);
  const createdMidnight = new Date(created.getFullYear(), created.getMonth(), created.getDate());
  const now = new Date();
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((todayMidnight - createdMidnight) / 86400000);
}

function ensureAudioContext() {
  if (!audioCtx) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return null;
    audioCtx = new AudioContextClass();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume();
  }
  return audioCtx;
}

function playBeep() {
  const ctx = ensureAudioContext();
  if (!ctx) return;
  try {
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.value = 880;
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.2, ctx.currentTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.5);
    oscillator.connect(gain).connect(ctx.destination);
    oscillator.start();
    oscillator.stop(ctx.currentTime + 0.5);
  } catch (err) {
    // el sonido no está disponible; la alarma visual sigue funcionando
  }
}

function requestNotificationPermission() {
  if ('Notification' in window && Notification.permission === 'default') {
    Notification.requestPermission().catch(() => {});
  }
}

document.addEventListener(
  'click',
  () => {
    ensureAudioContext();
    requestNotificationPermission();
  },
  { once: true }
);

function showBrowserNotification(task) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    new Notification('Recordatorio de tarea', { body: task.text });
  } catch (err) {
    // si falla la notificación del sistema, el sonido y el aviso visual siguen activos
  }
}

function showAlarmBanner(task) {
  const banner = document.createElement('div');
  banner.className = 'alarm-banner';
  banner.dataset.id = task.id;

  const text = document.createElement('span');
  text.textContent = `⏰ Recordatorio: ${task.text}`;

  const stopBtn = document.createElement('button');
  stopBtn.type = 'button';
  stopBtn.className = 'alarm-stop-btn';
  stopBtn.textContent = 'Silenciar';
  stopBtn.addEventListener('click', () => stopAlarm(task.id));

  banner.append(text, stopBtn);
  alarmContainer.appendChild(banner);
}

function stopAlarm(id) {
  const alarm = activeAlarms.get(id);
  if (alarm) {
    clearInterval(alarm.soundInterval);
    activeAlarms.delete(id);
  }
  const banner = alarmContainer.querySelector(`.alarm-banner[data-id="${id}"]`);
  if (banner) banner.remove();
  renderTasks(tasks);
}

function clearAlarmState(id) {
  stopAlarm(id);
  for (const key of [...alertedReminders]) {
    if (key.startsWith(`${id}:`)) alertedReminders.delete(key);
  }
}

function triggerAlarm(task) {
  playBeep();
  const soundInterval = setInterval(playBeep, 2000);
  activeAlarms.set(task.id, { soundInterval });
  showAlarmBanner(task);
  showBrowserNotification(task);
  renderTasks(tasks);
}

function checkReminders() {
  const now = Date.now();
  for (const task of tasks) {
    if (task.completed || !task.reminderAt) continue;
    const key = `${task.id}:${task.reminderAt}`;
    if (new Date(task.reminderAt).getTime() <= now && !alertedReminders.has(key)) {
      alertedReminders.add(key);
      triggerAlarm(task);
    }
  }
}

setInterval(checkReminders, 1000);
setInterval(fetchTasks, 30000);

async function fetchTasks() {
  const res = await fetch('/api/tasks');
  tasks = await res.json();
  renderTasks(tasks);
  checkReminders();
}

function createTaskItem(task) {
  const li = document.createElement('li');
  li.className =
    'task-item' + (task.completed ? ' completed' : '') + (activeAlarms.has(task.id) ? ' alarm-active' : '');
  li.dataset.id = task.id;

  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.checked = task.completed;
  checkbox.addEventListener('change', () => toggleTask(task.id, checkbox.checked));

  const content = document.createElement('div');
  content.className = 'task-content';

  const span = document.createElement('span');
  span.className = 'task-text';
  span.textContent = task.text;

  const dates = document.createElement('span');
  dates.className = 'task-dates';
  let datesText = task.completed
    ? `Creada: ${formatDate(task.createdAt)} · Completada: ${formatDate(task.completedAt)}`
    : `Creada: ${formatDate(task.createdAt)}`;
  if (task.reminderAt) {
    datesText += ` · Recordatorio: ${formatDate(task.reminderAt)}`;
  }
  dates.textContent = datesText;

  content.append(span, dates);

  if (!task.completed) {
    const diff = daysSince(task.createdAt);
    if (diff >= 1) {
      const badge = document.createElement('span');
      badge.className = 'task-overdue' + (diff > 3 ? ' task-overdue-critical' : ' task-overdue-warning');
      badge.textContent = diff === 1 ? 'Pendiente desde ayer (1 día)' : `Pendiente desde hace ${diff} días`;
      content.append(badge);
    }

    const reminderRow = document.createElement('div');
    reminderRow.className = 'task-reminder';

    const bell = document.createElement('span');
    bell.className = 'reminder-icon';
    bell.textContent = '🔔';

    const reminderInput = document.createElement('input');
    reminderInput.type = 'datetime-local';
    reminderInput.className = 'reminder-edit-input';
    reminderInput.value = toDatetimeLocalValue(task.reminderAt);
    reminderInput.addEventListener('change', () => updateReminder(task.id, reminderInput.value));

    reminderRow.append(bell, reminderInput);

    if (task.reminderAt) {
      const clearBtn = document.createElement('button');
      clearBtn.type = 'button';
      clearBtn.className = 'reminder-clear-btn';
      clearBtn.textContent = '✕';
      clearBtn.title = 'Quitar recordatorio';
      clearBtn.addEventListener('click', () => updateReminder(task.id, ''));
      reminderRow.append(clearBtn);
    }

    content.append(reminderRow);
  }

  const deleteBtn = document.createElement('button');
  deleteBtn.className = 'delete-btn';
  deleteBtn.textContent = '✕';
  deleteBtn.addEventListener('click', () => deleteTask(task.id));

  li.append(checkbox, content, deleteBtn);
  return li;
}

function renderTasks(tasksToRender) {
  const active = tasksToRender.filter((task) => !task.completed);
  const completed = tasksToRender.filter((task) => task.completed);

  list.innerHTML = '';
  emptyMessage.hidden = active.length > 0;
  for (const task of active) {
    list.appendChild(createTaskItem(task));
  }

  historyList.innerHTML = '';
  emptyHistoryMessage.hidden = completed.length > 0;
  for (const task of completed) {
    historyList.appendChild(createTaskItem(task));
  }
}

async function addTask(text, reminderValue) {
  const reminderAt = reminderValue ? new Date(reminderValue).toISOString() : null;
  await fetch('/api/tasks', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, reminderAt }),
  });
  await fetchTasks();
}

async function toggleTask(id, completed) {
  if (completed) clearAlarmState(id);
  await fetch(`/api/tasks/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ completed }),
  });
  await fetchTasks();
}

async function updateReminder(id, datetimeLocalValue) {
  clearAlarmState(id);
  const reminderAt = datetimeLocalValue ? new Date(datetimeLocalValue).toISOString() : null;
  await fetch(`/api/tasks/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reminderAt }),
  });
  await fetchTasks();
}

async function deleteTask(id) {
  clearAlarmState(id);
  await fetch(`/api/tasks/${id}`, { method: 'DELETE' });
  await fetchTasks();
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  ensureAudioContext();
  requestNotificationPermission();
  const text = input.value.trim();
  if (!text) return;
  const reminderValue = reminderFormInput.value;
  input.value = '';
  reminderFormInput.value = '';
  addTask(text, reminderValue);
});

fetchTasks();
