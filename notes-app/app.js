// ========== ГЛОБАЛЬНЫЕ ПЕРЕМЕННЫЕ ==========
let todos = [];
let currentFilter = 'all';
let form, input, list, statsSpan, clearCompletedBtn, filterBtns;

// SPA роутинг
const contentDiv = document.getElementById('app-content');
const homeBtn = document.getElementById('home-btn');
const aboutBtn = document.getElementById('about-btn');

// Socket.IO подключение
const socket = io('http://localhost:3001');

// ========== ВСПОМОГАТЕЛЬНЫЕ ФУНКЦИИ ==========
function urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - base64String.length % 4) % 4);
    const base64 = (base64String + padding).replace(/\-/g, '+').replace(/_/g, '/');
    const rawData = window.atob(base64);
    const outputArray = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; ++i) {
        outputArray[i] = rawData.charCodeAt(i);
    }
    return outputArray;
}

function escapeHtml(str) {
    return str.replace(/[&<>]/g, function(m) {
        if (m === '&') return '&amp;';
        if (m === '<') return '&lt;';
        if (m === '>') return '&gt;';
        return m;
    });
}

function setActiveButton(activeId) {
    [homeBtn, aboutBtn].forEach(btn => btn.classList.remove('active'));
    document.getElementById(activeId).classList.add('active');
}

// ========== PUSH УВЕДОМЛЕНИЯ ==========
async function subscribeToPush() {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
    try {
        const registration = await navigator.serviceWorker.ready;
        const subscription = await registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array('BDEmA6H6m2B8enrNUyQebAiu91dsx3_i_PBDdZVkJX-Fw7XMCv6Vg8hXd1e-TcAbbjJ-YsxDsK07nqXZCw57SIA')
        });
        await fetch('http://localhost:3001/subscribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(subscription)
        });
        console.log('✅ Подписка на push отправлена');
    } catch (err) {
        console.error('❌ Ошибка подписки на push:', err);
    }
}

async function unsubscribeFromPush() {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();
    if (subscription) {
        await fetch('http://localhost:3001/unsubscribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ endpoint: subscription.endpoint })
        });
        await subscription.unsubscribe();
        console.log('✅ Отписка выполнена');
    }
}

// ========== ЗАГРУЗКА КОНТЕНТА (SPA) ==========
async function loadContent(page) {
    try {
        const response = await fetch(`./content/${page}.html`);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const html = await response.text();
        contentDiv.innerHTML = html;
        if (page === 'home') {
            initTodoApp();
        }
    } catch (err) {
        console.error('Ошибка загрузки:', err);
        contentDiv.innerHTML = `<div class="empty-state">❌ Ошибка загрузки страницы. Проверь, что файл content/${page}.html существует.</div>`;
    }
}

// ========== ТODO-ФУНКЦИИ ==========
function loadTodos() {
    const stored = localStorage.getItem('todos');
    if (stored) {
        todos = JSON.parse(stored);
    } else {
        todos = [
            { id: crypto.randomUUID(), text: '✨ Добавь свою первую задачу', completed: false, reminder: null },
            { id: crypto.randomUUID(), text: '✅ Отмечай выполненные', completed: true, reminder: null }
        ];
        saveTodos();
    }
    render();
}

function saveTodos() {
    localStorage.setItem('todos', JSON.stringify(todos));
}

function addTodo(text) {
    if (!text.trim()) return;
    const newTodo = {
        id: crypto.randomUUID(),
        text: text.trim(),
        completed: false,
        reminder: null
    };
    todos.push(newTodo);
    saveTodos();
    render();
    input.value = '';
    input.focus();

    if (socket && socket.connected) {
        socket.emit('newTask', newTodo);
        console.log('📤 Задача отправлена на сервер:', newTodo);
    }
}

// --- ДОБАВЛЕНИЕ ---
function addReminderTodo(text, datetime) {
    const timestamp = new Date(datetime).getTime();

    const newTodo = {
        id: crypto.randomUUID(),
        text: text.trim(),
        completed: false,
        reminder: datetime // храним как есть
    };

    todos.push(newTodo);
    saveTodos();
    render();

    // 🔥 безопасная отправка
    if (socket.connected) {
        socket.emit('newReminder', {
            id: newTodo.id,
            text: newTodo.text,
            reminderTime: timestamp
        });
    } else {
        console.warn('⚠️ Socket not connected, retrying...');

        socket.once('connect', () => {
            socket.emit('newReminder', {
                id: newTodo.id,
                text: newTodo.text,
                reminderTime: timestamp
            });
        });
    }
}


function deleteTodo(id) {
    todos = todos.filter(todo => todo.id !== id);
    saveTodos();
    render();
    if (socket && socket.connected) {
        socket.emit('deleteTask', { id });
    }
}

function toggleTodo(id) {
    const todo = todos.find(t => t.id === id);
    if (todo) {
        todo.completed = !todo.completed;
        saveTodos();
        render();
        if (socket && socket.connected) {
            socket.emit('toggleTask', { id, completed: todo.completed });
        }
    }
}

function clearCompleted() {
    todos = todos.filter(todo => !todo.completed);
    saveTodos();
    render();
}

function getFilteredTodos() {
    if (currentFilter === 'active') {
        return todos.filter(todo => !todo.completed);
    }
    if (currentFilter === 'completed') {
        return todos.filter(todo => todo.completed);
    }
    return todos;
}

function updateStats() {
    const total = todos.length;
    const active = todos.filter(t => !t.completed).length;
    if (statsSpan) statsSpan.textContent = `${active} из ${total} активных`;
}

function render() {
    if (!list) return;

    const filtered = getFilteredTodos();

    if (filtered.length === 0) {
        list.innerHTML = `<div class="empty-state">
            ${currentFilter === 'all' ? '📭 Нет задач. Добавь первую!' :
            currentFilter === 'active' ? '🎉 Все задачи выполнены!' :
                '✨ Нет выполненных задач'}
        </div>`;
        updateStats();
        return;
    }

    list.innerHTML = filtered.map(todo => `
        <li class="todo-item" data-id="${todo.id}">
            <input type="checkbox" class="todo-checkbox" ${todo.completed ? 'checked' : ''}>
            <span class="todo-text ${todo.completed ? 'completed' : ''}">
                ${escapeHtml(todo.text)}
                ${todo.reminder ? `<span class="reminder-badge">⏰ ${new Date(todo.reminder).toLocaleString()}</span>` : ''}
            </span>
            <button class="delete-btn" data-id="${todo.id}">🗑</button>
        </li>
    `).join('');

    updateStats();

    document.querySelectorAll('.todo-checkbox').forEach(checkbox => {
        checkbox.addEventListener('change', (e) => {
            const li = e.target.closest('.todo-item');
            const id = li.dataset.id;
            toggleTodo(id);
        });
    });

    document.querySelectorAll('.delete-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const id = btn.dataset.id;
            deleteTodo(id);
        });
    });
}

// ========== ИНИЦИАЛИЗАЦИЯ TODO (ПОСЛЕ ЗАГРУЗКИ HTML) ==========
function initTodoApp() {
    form = document.getElementById('todo-form');
    input = document.getElementById('todo-input');
    list = document.getElementById('todo-list');
    statsSpan = document.getElementById('stats-count');
    clearCompletedBtn = document.getElementById('clear-completed');
    filterBtns = document.querySelectorAll('.filter-btn');

    if (!form) {
        console.error('❌ Элементы todo не найдены в home.html');
        return;
    }

    loadTodos();

    form.addEventListener('submit', (e) => {
        e.preventDefault();
        addTodo(input.value);
    });

    clearCompletedBtn.addEventListener('click', () => {
        clearCompleted();
    });

    filterBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            filterBtns.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            currentFilter = btn.dataset.filter;
            render();
        });
    });

    const reminderForm = document.getElementById('reminder-form');
    if (reminderForm) {
        reminderForm.addEventListener('submit', (e) => {
            e.preventDefault();
            const text = document.getElementById('reminder-text').value;
            const datetime = document.getElementById('reminder-time').value;

            if (!text || !datetime) {
                alert('Заполните текст и время напоминания');
                return;
            }

            const reminderTime = new Date(datetime).getTime();
            if (reminderTime <= Date.now()) {
                alert('⚠️ Напоминание можно установить только на будущее время');
                return;
            }

            addReminderTodo(text, datetime);
        });
    }
}

// ========== SOCKET ОБРАБОТЧИКИ ==========
socket.on('taskAdded', (task) => {
    console.log('📥 Задача от другого клиента:', task);

    const notification = document.createElement('div');
    notification.textContent = `✨ Новая задача: ${task.text}`;
    notification.style.cssText = `
        position: fixed; top: 10px; right: 10px;
        background: #22c55e; color: white; padding: 1rem;
        z-index: 1000; border: none;
    `;
    document.body.appendChild(notification);
    setTimeout(() => notification.remove(), 3000);

    const exists = todos.some(t => t.id === task.id);
    if (!exists) {
        todos.push(task);
        saveTodos();
        render();
        console.log('✅ Задача добавлена в список от другого клиента');
    }
});

socket.on('taskToggled', (data) => {
    const todo = todos.find(t => t.id === data.id);
    if (todo) {
        todo.completed = data.completed;
        saveTodos();
        render();
    }
});

socket.on('taskDeleted', (data) => {
    todos = todos.filter(t => t.id !== data.id);
    saveTodos();
    render();
});


// ========== НАВИГАЦИЯ ==========
homeBtn.addEventListener('click', () => {
    setActiveButton('home-btn');
    loadContent('home');
});

aboutBtn.addEventListener('click', () => {
    setActiveButton('about-btn');
    loadContent('about');
});

// ========== SERVICE WORKER РЕГИСТРАЦИЯ ==========
if ('serviceWorker' in navigator) {
    window.addEventListener('load', async () => {
        try {
            const reg = await navigator.serviceWorker.register('./sw.js');
            console.log('✅ SW зарегистрирован:', reg.scope);

            const enableBtn = document.getElementById('enable-push');
            const disableBtn = document.getElementById('disable-push');

            if (enableBtn && disableBtn) {
                const subscription = await reg.pushManager.getSubscription();
                if (subscription) {
                    enableBtn.style.display = 'none';
                    disableBtn.style.display = 'inline-block';
                }

                enableBtn.addEventListener('click', async () => {
                    if (Notification.permission === 'denied') {
                        alert('Уведомления запрещены. Разрешите их в настройках браузера.');
                        return;
                    }
                    if (Notification.permission === 'default') {
                        const permission = await Notification.requestPermission();
                        if (permission !== 'granted') {
                            alert('Необходимо разрешить уведомления.');
                            return;
                        }
                    }
                    await subscribeToPush();
                    enableBtn.style.display = 'none';
                    disableBtn.style.display = 'inline-block';
                });

                disableBtn.addEventListener('click', async () => {
                    await unsubscribeFromPush();
                    disableBtn.style.display = 'none';
                    enableBtn.style.display = 'inline-block';
                });
            }
        } catch (err) {
            console.error('❌ SW registration failed:', err);
        }
    });
}

// ========== СТАРТ ПРИЛОЖЕНИЯ ==========
loadContent('home');