document.addEventListener('DOMContentLoaded', () => {
    // ==========================================
    // 1. PERSISTENCIA DE TEMA (CLARO / OSCURO / F1) Y VISTAS
    // ==========================================
    const mainHeader = document.getElementById('main-header');
    const headerUserInfo = document.getElementById('header-user-info');
    const userGreeting = document.getElementById('user-greeting');
    const btnLogout = document.getElementById('btn-logout');
    const themeToggle = document.getElementById('theme-toggle');

    const authView = document.getElementById('auth-view');
    const dashboardView = document.getElementById('dashboard-view');

    const THEMES = ['light', 'dark', 'f1'];
    const THEME_LABELS = {
        light: '☀️ Modo: Claro',
        dark: '🌙 Modo: Oscuro',
        f1: '🏎️ Modo: Fórmula 1'
    };

    let activeTheme = 'light';
    try {
        const savedTheme = localStorage.getItem('sgg_theme');
        if (THEMES.includes(savedTheme)) {
            activeTheme = savedTheme;
        }
    } catch {
        // Fallback en memoria si el navegador restringe localStorage
    }

    function applyTheme(theme) {
        activeTheme = THEMES.includes(theme) ? theme : 'light';
        document.body.classList.remove('light-theme', 'dark-theme', 'f1-theme');
        document.body.classList.add(`${activeTheme}-theme`);

        if (themeToggle) {
            themeToggle.textContent = THEME_LABELS[activeTheme];
        }

        try {
            localStorage.setItem('sgg_theme', activeTheme);
        } catch {
            // Ignorar error de cuota/privacidad
        }
    }

    applyTheme(activeTheme);

    if (themeToggle) {
        themeToggle.addEventListener('click', (e) => {
            e.preventDefault();
            const nextIndex = (THEMES.indexOf(activeTheme) + 1) % THEMES.length;
            applyTheme(THEMES[nextIndex]);
        });
    }

    function switchAuthSubView(view) {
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
            switchAuthSubView(btn.getAttribute('data-view'));
        });
    });

    // ==========================================
    // 2. SEGURIDAD DE RUTAS Y CONTROL DE SESIÓN
    // ==========================================
    function getActiveSession() {
        try {
            const session = JSON.parse(localStorage.getItem('sgg_session'));
            return session && session.email ? session : null;
        } catch {
            return null;
        }
    }

    function enforceRouteSecurity() {
        const session = getActiveSession();

        if (!session) {
            localStorage.removeItem('sgg_session');
            if (window.location.hash === '#dashboard') {
                history.replaceState(null, '', window.location.pathname);
            }
            dashboardView.classList.add('hidden');
            authView.classList.remove('hidden');
            headerUserInfo.classList.add('hidden');
            btnLogout.classList.add('hidden');
            mainHeader.classList.remove('in-session');
            switchAuthSubView('login');
            return false;
        }

        authView.classList.add('hidden');
        dashboardView.classList.remove('hidden');
        headerUserInfo.classList.remove('hidden');
        btnLogout.classList.remove('hidden');
        mainHeader.classList.add('in-session');
        userGreeting.textContent = `Hola, ${session.firstName} ${session.lastName}`;
        if (window.location.hash !== '#dashboard') {
            history.replaceState(null, '', '#dashboard');
        }
        resetGastoFormMode();
        renderDashboard();
        return true;
    }

    window.addEventListener('hashchange', enforceRouteSecurity);

    btnLogout.addEventListener('click', () => {
        localStorage.removeItem('sgg_session');
        enforceRouteSecurity();
    });

    // ==========================================
    // 3. PRIVACIDAD DE CREDENCIALES (OJITO VER/OCULTAR)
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
    // 4. UTILIDADES Y PERSISTENCIA DE USUARIOS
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
    // 5. VALIDACIÓN EN TIEMPO REAL DE CONTRASEÑA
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
    // 6. FORMULARIO DE REGISTRO (RF-03)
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

        setTimeout(() => switchAuthSubView('login'), 1500);
    });

    // ==========================================
    // 7. INICIO DE SESIÓN Y BLOQUEO DE 30 SEGUNDOS (3.4)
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
            localStorage.setItem('sgg_session', JSON.stringify({
                email: user.email,
                firstName: user.firstName,
                lastName: user.lastName
            }));

            showFeedback('login-feedback', `¡Bienvenido/a, ${user.firstName} ${user.lastName}! Ingresando...`, 'success');
            e.target.reset();

            setTimeout(() => {
                enforceRouteSecurity();
            }, 600);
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
    // 8. CAMBIO DE CONTRASEÑA (RF-04)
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

        setTimeout(() => switchAuthSubView('login'), 1500);
    });

    // ==========================================
    // 9. MÓDULO DE GESTIÓN DE GASTOS (CRUD)
    // ==========================================
    const GASTOS_STORAGE_KEY = 'gastos_sgg';

    const gastoForm = document.getElementById('gasto-form');
    const formHeading = document.getElementById('form-heading');
    const gastoIdInput = document.getElementById('gasto-id');
    const montoInput = document.getElementById('gasto-monto');
    const fechaInput = document.getElementById('gasto-fecha');
    const categoriaSelect = document.getElementById('gasto-categoria');
    const descripcionInput = document.getElementById('gasto-descripcion');
    const btnSaveGasto = document.getElementById('btn-save-gasto');
    const btnCancelEdit = document.getElementById('btn-cancel-edit');
    const filterCategoria = document.getElementById('filter-categoria');
    const tbody = document.getElementById('gastos-tbody');
    const totalGastadoEl = document.getElementById('total-gastado');
    const totalMovimientosEl = document.getElementById('total-movimientos');

    // Modal de Baja Lógica (RF-08)
    const deleteModal = document.getElementById('delete-modal');
    const modalDetalle = document.getElementById('modal-gasto-detalle');
    const btnCancelDelete = document.getElementById('btn-cancel-delete');
    const btnConfirmDelete = document.getElementById('btn-confirm-delete');
    let pendingDeleteId = null;
    let lastFocusedElement = null;

    const currencyFormatter = new Intl.NumberFormat('es-AR', {
        style: 'currency',
        currency: 'ARS',
        minimumFractionDigits: 2
    });

    function getAllGastos() {
        try {
            return JSON.parse(localStorage.getItem(GASTOS_STORAGE_KEY)) || [];
        } catch {
            return [];
        }
    }

    function saveAllGastos(gastos) {
        localStorage.setItem(GASTOS_STORAGE_KEY, JSON.stringify(gastos));
    }

    function getUserActiveGastos(userEmail) {
        return getAllGastos().filter(
            g => g.email_usuario === userEmail && g.estado_activo === true
        );
    }

    // Fecha local actual (YYYY-MM-DD) y actualización dinámica diaria del máximo permitido
    function getTodayLocalDate() {
        const today = new Date();
        const yyyy = today.getFullYear();
        const mm = String(today.getMonth() + 1).padStart(2, '0');
        const dd = String(today.getDate()).padStart(2, '0');
        return `${yyyy}-${mm}-${dd}`;
    }

    function syncMaxExpenseDate() {
        const todayStr = getTodayLocalDate();
        fechaInput.max = todayStr;
        return todayStr;
    }

    function setTodayDefaultDate() {
        const todayStr = syncMaxExpenseDate();
        fechaInput.value = todayStr;
    }

    // Mantener el límite máximo actualizado automáticamente cada día
    fechaInput.addEventListener('focus', syncMaxExpenseDate);
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden) syncMaxExpenseDate();
    });
    setInterval(syncMaxExpenseDate, 60000);

    function resetGastoFormMode() {
        gastoIdInput.value = '';
        gastoForm.reset();
        setTodayDefaultDate();
        formHeading.textContent = 'Registrar Nuevo Gasto';
        btnSaveGasto.textContent = 'Guardar Gasto';
        btnCancelEdit.classList.add('hidden');
        const fb = document.getElementById('gasto-feedback');
        fb.textContent = '';
        fb.className = 'feedback-msg';
    }

    // RF-06 (Historial Dinámico) y RF-09 (Panel de Resumen)
    function renderDashboard() {
        const session = getActiveSession();
        if (!session) return;

        const userActiveGastos = getUserActiveGastos(session.email);

        const total = userActiveGastos.reduce((acc, g) => acc + Number(g.monto), 0);
        totalGastadoEl.textContent = currencyFormatter.format(total);
        totalMovimientosEl.textContent = String(userActiveGastos.length);

        const selectedCategory = filterCategoria.value;
        const filteredGastos = selectedCategory === 'TODAS'
            ? userActiveGastos
            : userActiveGastos.filter(g => g.categoria === selectedCategory);

        const sortedGastos = [...filteredGastos].sort((a, b) => b.fecha.localeCompare(a.fecha));

        tbody.innerHTML = '';

        if (sortedGastos.length === 0) {
            const emptyRow = document.createElement('tr');
            const emptyCell = document.createElement('td');
            emptyCell.colSpan = 5;
            emptyCell.className = 'empty-state';
            emptyCell.textContent = userActiveGastos.length === 0
                ? 'Aún no tienes gastos registrados. ¡Carga tu primer movimiento!'
                : 'No hay gastos activos en la categoría seleccionada.';
            emptyRow.appendChild(emptyCell);
            tbody.appendChild(emptyRow);
            return;
        }

        sortedGastos.forEach(gasto => {
            const tr = document.createElement('tr');

            const tdFecha = document.createElement('td');
            tdFecha.textContent = gasto.fecha;

            const tdCategoria = document.createElement('td');
            const badge = document.createElement('span');
            badge.className = 'category-badge';
            badge.textContent = gasto.categoria;
            tdCategoria.appendChild(badge);

            const tdDescripcion = document.createElement('td');
            tdDescripcion.textContent = gasto.descripcion;

            const tdMonto = document.createElement('td');
            tdMonto.className = 'text-right amount-cell';
            tdMonto.textContent = currencyFormatter.format(gasto.monto);

            const tdAcciones = document.createElement('td');
            tdAcciones.className = 'text-center actions-cell';

            const btnEdit = document.createElement('button');
            btnEdit.type = 'button';
            btnEdit.className = 'btn-action btn-edit';
            btnEdit.textContent = 'Editar';
            btnEdit.setAttribute('aria-label', `Editar gasto ${gasto.descripcion}`);
            btnEdit.addEventListener('click', () => startEditGasto(gasto.id));

            const btnDelete = document.createElement('button');
            btnDelete.type = 'button';
            btnDelete.className = 'btn-action btn-delete';
            btnDelete.textContent = 'Eliminar';
            btnDelete.setAttribute('aria-label', `Eliminar gasto ${gasto.descripcion}`);
            btnDelete.addEventListener('click', () => openDeleteModal(gasto));

            tdAcciones.appendChild(btnEdit);
            tdAcciones.appendChild(btnDelete);

            tr.appendChild(tdFecha);
            tr.appendChild(tdCategoria);
            tr.appendChild(tdDescripcion);
            tr.appendChild(tdMonto);
            tr.appendChild(tdAcciones);

            tbody.appendChild(tr);
        });
    }

    // RF-05 (Crear) y RF-07 (Actualizar)
    gastoForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const session = getActiveSession();
        if (!session) return enforceRouteSecurity();

        const monto = parseFloat(montoInput.value);
        const fecha = fechaInput.value;
        const categoria = categoriaSelect.value;
        const descripcion = descripcionInput.value.trim();
        const todayStr = syncMaxExpenseDate();

        if (isNaN(monto) || monto <= 0) {
            montoInput.focus();
            return showFeedback('gasto-feedback', 'El monto debe ser mayor a cero (no se permiten negativos ni 0).', 'error');
        }

        if (!fecha) {
            fechaInput.focus();
            return showFeedback('gasto-feedback', 'Debes seleccionar una fecha válida.', 'error');
        }

        if (fecha > todayStr) {
            fechaInput.focus();
            return showFeedback('gasto-feedback', 'No se pueden ingresar gastos con fecha futura. El límite máximo es el día de hoy.', 'error');
        }

        if (!categoria) {
            categoriaSelect.focus();
            return showFeedback('gasto-feedback', 'Debes seleccionar una categoría del listado.', 'error');
        }

        if (!descripcion) {
            descripcionInput.focus();
            return showFeedback('gasto-feedback', 'La descripción del gasto es obligatoria.', 'error');
        }

        const allGastos = getAllGastos();
        const editingId = gastoIdInput.value;

        if (editingId) {
            const index = allGastos.findIndex(
                g => g.id === editingId && g.email_usuario === session.email && g.estado_activo === true
            );

            if (index === -1) {
                resetGastoFormMode();
                return showFeedback('gasto-feedback', 'No se encontró el gasto a editar.', 'error');
            }

            allGastos[index] = {
                ...allGastos[index],
                monto: Number(monto.toFixed(2)),
                fecha,
                categoria,
                descripcion
            };

            saveAllGastos(allGastos);
            resetGastoFormMode();
            renderDashboard();
            showFeedback('gasto-feedback', 'Gasto actualizado correctamente.', 'success');
        } else {
            const nuevoGasto = {
                id: `gasto_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
                email_usuario: session.email,
                monto: Number(monto.toFixed(2)),
                fecha,
                categoria,
                descripcion,
                estado_activo: true
            };

            allGastos.push(nuevoGasto);
            saveAllGastos(allGastos);
            resetGastoFormMode();
            renderDashboard();
            showFeedback('gasto-feedback', 'Gasto registrado con éxito.', 'success');
        }
    });

    function startEditGasto(id) {
        const session = getActiveSession();
        if (!session) return;

        const gasto = getUserActiveGastos(session.email).find(g => g.id === id);
        if (!gasto) return;

        syncMaxExpenseDate();
        gastoIdInput.value = gasto.id;
        montoInput.value = gasto.monto;
        fechaInput.value = gasto.fecha;
        categoriaSelect.value = gasto.categoria;
        descripcionInput.value = gasto.descripcion;

        formHeading.textContent = 'Editar Gasto';
        btnSaveGasto.textContent = 'Actualizar Gasto';
        btnCancelEdit.classList.remove('hidden');
        showFeedback('gasto-feedback', '', '');
        montoInput.focus();
    }

    btnCancelEdit.addEventListener('click', resetGastoFormMode);

    // RF-08: Baja Lógica (Soft Delete) con Modal de Confirmación
    function openDeleteModal(gasto) {
        pendingDeleteId = gasto.id;
        lastFocusedElement = document.activeElement;
        modalDetalle.textContent = `${gasto.fecha} • ${gasto.categoria} • "${gasto.descripcion}" (${currencyFormatter.format(gasto.monto)})`;
        deleteModal.classList.remove('hidden');
        btnCancelDelete.focus();
    }

    function closeDeleteModal() {
        pendingDeleteId = null;
        deleteModal.classList.add('hidden');
        if (lastFocusedElement) {
            lastFocusedElement.focus();
        }
    }

    btnCancelDelete.addEventListener('click', closeDeleteModal);

    btnConfirmDelete.addEventListener('click', () => {
        const session = getActiveSession();
        if (!session || !pendingDeleteId) return closeDeleteModal();

        const allGastos = getAllGastos();
        const index = allGastos.findIndex(
            g => g.id === pendingDeleteId && g.email_usuario === session.email
        );

        if (index !== -1) {
            allGastos[index].estado_activo = false;
            saveAllGastos(allGastos);

            if (gastoIdInput.value === pendingDeleteId) {
                resetGastoFormMode();
            }

            renderDashboard();
            showFeedback('gasto-feedback', 'Gasto eliminado (baja lógica aplicada correctamente).', 'success');
        }

        closeDeleteModal();
    });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && !deleteModal.classList.contains('hidden')) {
            closeDeleteModal();
        }
    });

    deleteModal.addEventListener('click', (e) => {
        if (e.target === deleteModal) {
            closeDeleteModal();
        }
    });

    filterCategoria.addEventListener('change', renderDashboard);

    // Inicialización de seguridad al cargar la aplicación
    enforceRouteSecurity();
});
