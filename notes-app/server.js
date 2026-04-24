const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const webpush = require('web-push');
const cors = require('cors');
const path = require('path');

// ===== ХРАНЕНИЕ =====
const reminders = new Map();
let subscriptions = [];

// ===== VAPID =====
const vapidKeys = {
    publicKey: 'BDEmA6H6m2B8enrNUyQebAiu91dsx3_i_PBDdZVkJX-Fw7XMCv6Vg8hXd1e-TcAbbjJ-YsxDsK07nqXZCw57SIA',
    privateKey: 'clC1e3xQTbQyDKmXj7nQOooycaNyr2yynTJ8FDNICIg'
};

webpush.setVapidDetails(
    'mailto:kia.326@mail.ru',
    vapidKeys.publicKey,
    vapidKeys.privateKey
);

// ===== APP =====
const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, './')));

const server = http.createServer(app);

const io = socketIo(server, {
    cors: { origin: '*' }
});

// ===== UTILS =====
function sendPush(payload) {
    subscriptions.forEach(sub => {
        webpush.sendNotification(sub, payload)
            .catch(err => {
                // 🔥 чистим мёртвые подписки
                if (err.statusCode === 410 || err.statusCode === 404) {
                    subscriptions = subscriptions.filter(s => s.endpoint !== sub.endpoint);
                    console.log('❌ Removed dead subscription');
                } else if (err.code === 'ECONNRESET') {
                    console.log('⚠️ ECONNRESET (ignore)');
                } else {
                    console.error('Push error:', err);
                }
            });
    });
}

// ===== SOCKET =====
io.on('connection', (socket) => {
    console.log('🟢 Client connected:', socket.id);

    socket.on('newTask', (task) => {
        io.emit('taskAdded', task);

        sendPush(JSON.stringify({
            title: 'New task',
            body: task.text
        }));
    });

    socket.on('toggleTask', (data) => io.emit('taskToggled', data));
    socket.on('deleteTask', (data) => io.emit('taskDeleted', data));

    // ===== НАПОМИНАНИЕ =====
    socket.on('newReminder', (reminder) => {
        console.log('📅 NEW REMINDER:', reminder);

        const { id, text, reminderTime } = reminder;

        if (!id || !text || !reminderTime) {
            console.log('❌ Invalid reminder');
            return;
        }

        const delay = reminderTime - Date.now();

        if (delay <= 0) {
            console.log('❌ Reminder in past');
            return;
        }

        console.log(`⏰ Will fire in ${Math.round(delay / 1000)} sec`);

        const timeoutId = setTimeout(() => {
            console.log('🔔 FIRE REMINDER:', id);

            sendPush(JSON.stringify({
                title: '⏰ Напоминание',
                body: text,
                reminderId: id
            }));

            // ❗ НЕ удаляем сразу → ждём snooze
            const r = reminders.get(id);
            if (r) r.fired = true;

        }, delay);

        reminders.set(id, {
            timeoutId,
            text,
            reminderTime,
            fired: false
        });

        console.log('✅ Stored. Total:', reminders.size);
    });

    socket.on('disconnect', () => {
        console.log('🔴 Client disconnected:', socket.id);
    });
});

// ===== SUBSCRIBE =====
app.post('/subscribe', (req, res) => {
    const sub = req.body;

    if (!sub || !sub.endpoint) {
        return res.sendStatus(400);
    }

    const exists = subscriptions.some(s => s.endpoint === sub.endpoint);

    if (!exists) {
        subscriptions.push(sub);
        console.log('✅ Subscribed. Total:', subscriptions.length);
    }

    res.sendStatus(201);
});

// ===== UNSUBSCRIBE =====
app.post('/unsubscribe', (req, res) => {
    const { endpoint } = req.body;

    subscriptions = subscriptions.filter(sub => sub.endpoint !== endpoint);

    console.log('❌ Unsubscribed. Total:', subscriptions.length);

    res.sendStatus(200);
});

// ===== SNOOZE =====
app.post('/snooze', (req, res) => {
    const { reminderId } = req.body;

    console.log('🔔 SNOOZE:', reminderId);

    if (!reminderId || !reminders.has(reminderId)) {
        console.log('❌ Not found');
        return res.status(200).json({ message: 'expired' });
    }

    const reminder = reminders.get(reminderId);

    clearTimeout(reminder.timeoutId);

    const delay = 5 * 60 * 1000;
    const newTime = Date.now() + delay;

    const timeoutId = setTimeout(() => {
        console.log('🔔 FIRE SNOOZED:', reminderId);

        sendPush(JSON.stringify({
            title: '⏰ Напоминание (отложенное)',
            body: reminder.text,
            reminderId
        }));

        reminders.delete(reminderId);

    }, delay);

    reminders.set(reminderId, {
        timeoutId,
        text: reminder.text,
        reminderTime: newTime,
        fired: false
    });

    res.sendStatus(200);
});

// ===== START =====
server.listen(3001, () => {
    console.log('🚀 http://localhost:3001');
});