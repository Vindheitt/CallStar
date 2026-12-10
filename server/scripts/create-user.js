const readline = require('readline');
const bcrypt = require('bcryptjs');
const db = require('../db/database');

const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
});

// Обычный запрос
function ask(question) {
    return new Promise((resolve) => {
        rl.question(question, (answer) => {
            resolve(answer.trim());
        });
    });
}

// Ввод пароля без отображения символов
function askPassword(question) {
    return new Promise((resolve) => {
        const stdin = process.stdin;

        process.stdout.write(question);

        stdin.setRawMode(true);
        stdin.resume();
        stdin.setEncoding('utf8');

        let password = '';

        function onData(char) {
            if (char === '\u0003') {
                process.stdout.write('\n');
                cleanup();
                process.exit(1);
            }

            if (char === '\r' || char === '\n') {
                process.stdout.write('\n');
                cleanup();
                resolve(password);
                return;
            }

            if (char === '\u007f' || char === '\b') {
                password = password.slice(0, -1);
                return;
            }

            if (char >= ' ') {
                password += char;
            }
        }

        function cleanup() {
            stdin.removeListener('data', onData);
            stdin.setRawMode(false);
            stdin.pause();
        }

        stdin.on('data', onData);
    });
}

async function createUser() {
    try {
        console.log('\n=== Создание пользователя CallStar ===\n');

        // Выбор роли
        console.log('Выберите тип аккаунта:');
        console.log('1. Администратор (староста)');
        console.log('2. Студент');

        const roleChoice = await ask('\nВаш выбор (1 или 2): ');

        let role;
        let studentId = null;

        if (roleChoice === '1') {
            role = 'admin';
        } else if (roleChoice === '2') {
            role = 'student';
        } else {
            throw new Error('Необходимо выбрать 1 или 2.');
        }

        // Для студента выбираем запись из таблицы students
        if (role === 'student') {
            const students = db.prepare(`
                SELECT
                    s.id,
                    s.full_name,
                    u.id AS account_id
                FROM students s
                LEFT JOIN users u ON u.student_id = s.id
                ORDER BY s.full_name COLLATE NOCASE
            `).all();

            const availableStudents = students.filter(
                student => student.account_id === null
            );

            if (availableStudents.length === 0) {
                throw new Error(
                    'Нет студентов без аккаунта. Сначала добавьте студента или проверьте существующие аккаунты.'
                );
            }

            console.log('\nСписок студентов:');

            availableStudents.forEach((student, index) => {
                console.log(
                    `${index + 1}. ${student.full_name} (ID: ${student.id})`
                );
            });

            const studentChoice = await ask('\nВыберите номер студента: ');
            const selectedIndex = Number(studentChoice) - 1;

            if (
                !Number.isInteger(selectedIndex) ||
                selectedIndex < 0 ||
                selectedIndex >= availableStudents.length
            ) {
                throw new Error('Некорректный номер студента.');
            }

            studentId = availableStudents[selectedIndex].id;

            console.log(
                `\nВыбран студент: ${availableStudents[selectedIndex].full_name}`
            );
        }

        // Данные аккаунта
        const username = await ask('\nЛогин: ');
        const email = await ask('Email: ');

        if (!username || !email) {
            throw new Error('Логин и email обязательны.');
        }

        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            throw new Error('Некорректный формат email.');
        }

        const existingUser = db.prepare(`
            SELECT id FROM users
            WHERE username = ? COLLATE NOCASE
               OR email = ? COLLATE NOCASE
        `).get(username, email);

        if (existingUser) {
            throw new Error(
                'Пользователь с таким логином или email уже существует.'
            );
        }

        const password = await askPassword('Пароль: ');

        if (password.length < 8) {
            throw new Error('Пароль должен содержать минимум 8 символов.');
        }

        const confirmation = await askPassword('Повторите пароль: ');

        if (password !== confirmation) {
            throw new Error('Пароли не совпадают.');
        }

        const passwordHash = await bcrypt.hash(password, 12);

        // Создаём аккаунт
        db.prepare(`
            INSERT INTO users (
                username,
                email,
                password_hash,
                role,
                student_id
            )
            VALUES (?, ?, ?, ?, ?)
        `).run(
            username,
            email,
            passwordHash,
            role,
            studentId
        );

        console.log('\nПользователь успешно создан!');
        console.log(`Логин: ${username}`);
        console.log(`Email: ${email}`);
        console.log(`Роль: ${role === 'admin' ? 'Администратор' : 'Студент'}`);

        if (studentId !== null) {
            console.log(`ID студента: ${studentId}`);
        }

        console.log('Пароль сохранён в виде bcrypt-хеша.\n');

    } catch (error) {
        console.error('\nОшибка:', error.message);
        process.exitCode = 1;
    } finally {
        rl.close();
        db.close();
    }
}

createUser();
