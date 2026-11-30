document.addEventListener('DOMContentLoaded', () => {
    // ==========================================
    // 1. NAVEGACIÓN ENTRE VISTAS Y TEMA OSCURO
    // ==========================================
    function switchView(view) {
        document.getElementById('login-section').classList.add('hidden');
        document.getElementById('register-section').classList.add('hidden');
        document.getElementById('recover-section').classList.add('hidden');

        document.querySelectorAll('.feedback-msg').forEach(el => {
            el.textContent = '';
            el.className = 'feedback-msg';
        });

        if (view === 'login') document.getElementById('login-section').classList.remove('hidden');
        if (view === 'register') document.getElementById('register-section').classList.remove('hidden');
        if (view === 'recover') document.getElementById('recover-section').classList.remove('hidden');
    }

    document.querySelectorAll('.link-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            switchView(btn.getAttribute('data-view'));
        });
    });

    const themeToggle = document.getElementById('theme-toggle');
    themeToggle.addEventListener('click', () => {
        document.body.classList.toggle('dark-theme');
        const isDark = document.body.classList.contains('dark-theme');
        themeToggle.textContent = isDark ? '☀️ Modo Claro' : '🌙 Modo Oscuro';
    });

    // ==========================================
    // 2. PRIVACIDAD DE CREDENCIALES (OJITO VER/OCULTAR)
    // ==========================================
    document.querySelectorAll('.toggle-password').forEach(button => {
        button.addEventListener('click', (e) => {
            e.preventDefault();
            const targetId = button.getAttribute('data-target');
            const input = document.getElementById(targetId);
            if (!input) return;

            if (input.type === 'password') {
                input.type = 'text';
                button.textContent = '🙈';
            } else {
                input.type = 'password';
                button.textContent = '👁️';
            }
        });
    });

    // ==========================================
    // 3. EXPRESIONES REGULARES Y UTILIDADES
    // ==========================================
    const NAME_REGEX = /^[a-zA-ZáéíóúÁÉÍÓÚñÑüÜ]+(?:\s+[a-zA-ZáéíóúÁÉÍÓÚñÑüÜ]+)*$/;
    const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[a-zA-Z]{2,}(?:\.[a-zA-Z]{2,})*$/;

    function showFeedback(elementId, message, type) {
        const el = document.getElementById(elementId);
        el.textContent = message;
        el.className = `feedback-msg ${type}`;
    }

    function getUsers() {
        return JSON.parse(localStorage.getItem('sgg_users')) || [];
    }

    function saveUsers(users) {
        localStorage.setItem('sgg_users', JSON.stringify(users));
    }

    // ==========================================
    // 4. VALIDACIÓN EN TIEMPO REAL DE LOS 5 REQUISITOS
    // ==========================================
    function setupPasswordValidator(inputId, prefix, submitBtnId) {
        const input = document.getElementById(inputId);
        const submitBtn = document.getElementById(submitBtnId);

        const rules = [
            { id: `${prefix}-rule-length`,  text: 'Mínimo 8 caracteres de longitud',       test: val => val.length >= 8 },
            { id: `${prefix}-rule-upper`,   text: 'Al menos 1 letra Mayúscula',            test: val => /[A-Z]/.test(val) },
            { id: `${prefix}-rule-lower`,   text: 'Al menos 1 letra Minúscula',            test: val => /[a-z]/.test(val) },
            { id: `${prefix}-rule-number`,  text: 'Al menos 1 número (Dígito)',            test: val => /[0-9]/.test(val) },
            { id: `${prefix}-rule-special`, text: 'Al menos 1 carácter especial (!@#$%...)', test: val => /[^A-Za-z0-9]/.test(val) }
        ];

        const evaluatePassword = () => {
            const val = input.value;
            let allValid = true;

            rules.forEach(rule => {
                const li = document.getElementById(rule.id);
                if (rule.test(val)) {
                    li.classList.remove('invalid');
                    li.classList.add('valid');
                    li.textContent = `✔ ${rule.text}`;
                } else {
                    li.classList.remove('valid');
                    li.classList.add('invalid');
                    li.textContent = `✖ ${rule.text}`;
                    allValid = false;
                }
            });

            submitBtn.disabled = !allValid;
        };

        input.addEventListener('input', evaluatePassword);
        input.addEventListener('keyup', evaluatePassword);
        return evaluatePassword;
    }

    const resetRegisterRules = setupPasswordValidator('reg-password', 'reg', 'btn-register');
    const resetRecoverRules = setupPasswordValidator('recover-password', 'rec', 'btn-recover');

    // ==========================================
    // 5. FORMULARIO DE REGISTRO (RF-03)
    // ==========================================
    document.getElementById('register-form').addEventListener('submit', (e) => {
        e.preventDefault();

        const firstNameInput = document.getElementById('reg-firstname');
        const lastNameInput = document.getElementById('reg-lastname');
        const firstName = firstNameInput.value.trim();
        const lastName = lastNameInput.value.trim();
        firstNameInput.value = firstName;
        lastNameInput.value = lastName;

        if (!firstName || !NAME_REGEX.test(firstName)) {
            return showFeedback('register-feedback', 'El campo Nombre/s es obligatorio y solo admite letras.', 'error');
        }
        if (!lastName || !NAME_REGEX.test(lastName)) {
            return showFeedback('register-feedback', 'El campo Apellido/s es obligatorio y solo admite letras.', 'error');
        }

        const dobValue = document.getElementById('reg-dob').value;
        if (!dobValue) {
            return showFeedback('register-feedback', 'Debes seleccionar tu Fecha de Nacimiento.', 'error');
        }

        const birthDate = new Date(dobValue + 'T00:00:00');
        const today = new Date();
        let age = today.getFullYear() - birthDate.getFullYear();
        const monthDiff = today.getMonth() - birthDate.getMonth();
        if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birthDate.getDate())) {
            age--;
        }

        if (age < 14) {
            return showFeedback('register-feedback', 'Registro rechazado: Debes tener al menos 14 años.', 'error');
        }

        const email = document.getElementById('reg-email').value.trim().toLowerCase();
        if (!EMAIL_REGEX.test(email)) {
            return showFeedback('register-feedback', 'Ingresa un correo electrónico válido (ej: usuario@dominio.com).', 'error');
        }

        const password = document.getElementById('reg-password').value;
        const confirmPassword = document.getElementById('reg-confirm-password').value;

        if (password !== confirmPassword) {
            return showFeedback('register-feedback', 'Las contraseñas no coinciden exactamente.', 'error');
        }

        const users = getUsers();
        if (users.some(u => u.email === email)) {
            return showFeedback('register-feedback', 'Este correo electrónico ya está registrado.', 'error');
        }

        users.push({ firstName, lastName, dob: dobValue, email, password });
        saveUsers(users);

        showFeedback('register-feedback', '¡Cuenta creada con éxito! Redirigiendo al login...', 'success');
        e.target.reset();
        resetRegisterRules();

        setTimeout(() => switchView('login'), 1500);
    });

    // ==========================================
    // 6. INICIO DE SESIÓN Y BLOQUEO DE 30 SEGUNDOS (3.4)
    // ==========================================
    let failedAttempts = 0;
    let isLockedOut = false;

    document.getElementById('login-form').addEventListener('submit', (e) => {
        e.preventDefault();
        if (isLockedOut) return;

        const email = document.getElementById('login-email').value.trim().toLowerCase();
        const password = document.getElementById('login-password').value;
        const loginBtn = document.getElementById('btn-login');

        if (!EMAIL_REGEX.test(email)) {
            return showFeedback('login-feedback', 'Formato de correo electrónico inválido.', 'error');
        }

        const users = getUsers();
        const user = users.find(u => u.email === email);

        if (user && user.password === password) {
            failedAttempts = 0;
            showFeedback('login-feedback', `¡Bienvenido/a, ${user.firstName} ${user.lastName}! Acceso concedido.`, 'success');
        } else {
            failedAttempts++;
            if (failedAttempts >= 3) {
                isLockedOut = true;
                loginBtn.disabled = true;
                let secondsLeft = 30;
                showFeedback('login-feedback', `Demasiados intentos fallidos. Botón bloqueado por ${secondsLeft} segundos.`, 'error');

                const countdown = setInterval(() => {
                    secondsLeft--;
                    if (secondsLeft > 0) {
                        showFeedback('login-feedback', `Demasiados intentos fallidos. Botón bloqueado por ${secondsLeft} segundos.`, 'error');
                    } else {
                        clearInterval(countdown);
                        isLockedOut = false;
                        failedAttempts = 0;
                        loginBtn.disabled = false;
                        showFeedback('login-feedback', 'Bloqueo finalizado. Puedes intentar ingresar nuevamente.', 'success');
                    }
                }, 1000);
            } else {
                showFeedback('login-feedback', `Credenciales incorrectas. Intento ${failedAttempts} de 3.`, 'error');
            }
        }
    });

    // ==========================================
    // 7. CAMBIO DE CONTRASEÑA (RF-04)
    // ==========================================
    document.getElementById('recover-form').addEventListener('submit', (e) => {
        e.preventDefault();

        const email = document.getElementById('recover-email').value.trim().toLowerCase();
        const newPassword = document.getElementById('recover-password').value;
        const confirmNewPassword = document.getElementById('recover-confirm-password').value;

        if (!EMAIL_REGEX.test(email)) {
            return showFeedback('recover-feedback', 'Ingresa un correo electrónico válido.', 'error');
        }

        const users = getUsers();
        const userIndex = users.findIndex(u => u.email === email);

        if (userIndex === -1) {
            return showFeedback('recover-feedback', 'No existe una cuenta asociada a ese correo.', 'error');
        }

        if (newPassword !== confirmNewPassword) {
            return showFeedback('recover-feedback', 'Las contraseñas ingresadas no coinciden.', 'error');
        }

        if (users[userIndex].password === newPassword) {
            return showFeedback('recover-feedback', 'La nueva contraseña no puede ser igual a la contraseña actual.', 'error');
        }

        users[userIndex].password = newPassword;
        saveUsers(users);

        showFeedback('recover-feedback', 'Contraseña actualizada correctamente. Redirigiendo...', 'success');
        e.target.reset();
        resetRecoverRules();

        setTimeout(() => switchView('login'), 1500);
    });
});
