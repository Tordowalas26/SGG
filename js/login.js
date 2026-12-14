document.addEventListener('DOMContentLoaded', async () => {
    // ==========================================
    // 0. CONFIGURACIÓN POR DEFECTO DE API REST & BAAS
    // ==========================================
    // Puedes colocar tus claves aquí o configurarlas desde el botón "⚙️ API / BaaS" en la interfaz
    const DEFAULT_CLOUD_CONFIG = {
        IMGBB_API_KEY: '',          // Ej: 'tu_api_key_de_imgbb'
        SUPABASE_URL: '',           // Ej: 'https://tu-proyecto.supabase.co'
        SUPABASE_ANON_KEY: '',      // Ej: 'eyJhbGciOiJIUzI1NiIsInR5cCI6...'
        SUPABASE_BUCKET: 'sgg-backups'
    };

    const OPFS_DB_FILENAME = 'sgg_database.sqlite';

    // ==========================================
    // 1. MOTOR SQLITE (WASM sql.js) + OPFS NATIVO
    // ==========================================
    let SQL = null;
    let db = null;
    let opfsAvailable = false;

    function runSelect(sql, params = []) {
        const stmt = db.prepare(sql);
        stmt.bind(params);
        const rows = [];
        while (stmt.step()) {
            rows.push(stmt.getAsObject());
        }
        stmt.free();
        return rows;
    }

    function runExec(sql, params = []) {
        db.run(sql, params);
    }

    function initializeDatabaseSchema() {
        runExec(`
            CREATE TABLE IF NOT EXISTS usuarios (
                email TEXT PRIMARY KEY,
                nombre TEXT NOT NULL,
                apellido TEXT NOT NULL,
                fecha_nacimiento TEXT NOT NULL,
                password TEXT NOT NULL,
                fecha_registro TEXT NOT NULL
            );
        `);

        runExec(`
            CREATE TABLE IF NOT EXISTS movimientos (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                email_usuario TEXT NOT NULL,
                tipo_movimiento TEXT NOT NULL CHECK(tipo_movimiento IN ('ingreso', 'egreso')),
                monto REAL NOT NULL CHECK(monto > 0),
                fecha TEXT NOT NULL,
                categoria TEXT NOT NULL,
                descripcion TEXT NOT NULL,
                url_comprobante TEXT DEFAULT NULL,
                activo INTEGER NOT NULL DEFAULT 1,
                fecha_creacion TEXT NOT NULL,
                FOREIGN KEY (email_usuario) REFERENCES usuarios(email)
            );
        `);

        runExec(`
            CREATE TABLE IF NOT EXISTS app_estado (
                clave TEXT PRIMARY KEY,
                valor TEXT DEFAULT ''
            );
        `);
    }

    async function persistDatabaseToOPFS() {
        if (!opfsAvailable || !db) return;
        try {
            const root = await navigator.storage.getDirectory();
            const fileHandle = await root.getFileHandle(OPFS_DB_FILENAME, { create: true });
            const binaryArray = db.export();
            const writable = await fileHandle.createWritable();
            await writable.write(binaryArray);
            await writable.close();
        } catch (err) {
            console.error('Error al escribir binario SQLite en OPFS:', err);
        }
    }

    async function initSqliteWithOPFS() {
        if (typeof initSqlJs !== 'function') {
            throw new Error('No se pudo cargar la librería sql.js (WebAssembly). Verifica tu conexión.');
        }

        SQL = await initSqlJs({
            locateFile: file => `https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.10.3/${file}`
        });

        try {
            const root = await navigator.storage.getDirectory();
            const fileHandle = await root.getFileHandle(OPFS_DB_FILENAME, { create: true });
            const file = await fileHandle.getFile();
            const buffer = await file.arrayBuffer();
            opfsAvailable = true;

            if (buffer.byteLength > 0) {
                db = new SQL.Database(new Uint8Array(buffer));
            } else {
                db = new SQL.Database();
            }
        } catch (err) {
            console.warn('OPFS no disponible en este contexto (usa http://localhost o HTTPS):', err);
            opfsAvailable = false;
            db = new SQL.Database();
        }

        initializeDatabaseSchema();
        await persistDatabaseToOPFS();

        // Exponer interfaz de auditoría para pruebas de Caja Blanca en DevTools Console
        window.SGG_DB = {
            query: (sql, params = []) => runSelect(sql, params),
            exec: async (sql, params = []) => {
                runExec(sql, params);
                await persistDatabaseToOPFS();
            },
            exportBinary: () => db.export()
        };
    }

    function getAppState(clave, fallback = '') {
        const rows = runSelect('SELECT valor FROM app_estado WHERE clave = ?', [clave]);
        return rows.length > 0 && rows[0].valor !== null ? rows[0].valor : fallback;
    }

    async function setAppState(clave, valor) {
        runExec(
            'INSERT INTO app_estado (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor',
            [clave, valor ?? '']
        );
        await persistDatabaseToOPFS();
    }

    // Inicializar motor SQLite + OPFS antes de vincular la interfaz
    try {
        await initSqliteWithOPFS();
    } catch (initError) {
        document.getElementById('login-feedback').textContent = initError.message;
        document.getElementById('login-feedback').className = 'feedback-msg error';
        return;
    }

    // ==========================================
    // 2. PERSISTENCIA DE TEMA (CLARO / OSCURO / F1) EN SQLITE
    // ==========================================
    const mainHeader = document.getElementById('main-header');
    const headerUserInfo = document.getElementById('header-user-info');
    const userGreeting = document.getElementById('user-greeting');
    const syncStatusPill = document.getElementById('sync-status');
    const btnSyncCloud = document.getElementById('btn-sync-cloud');
    const btnToggleCloudConfig = document.getElementById('btn-toggle-cloud-config');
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

    let activeTheme = getAppState('tema_visual', 'light');
    if (!THEMES.includes(activeTheme)) activeTheme = 'light';

    async function applyTheme(theme, persist = true) {
        activeTheme = THEMES.includes(theme) ? theme : 'light';
        document.body.classList.remove('light-theme', 'dark-theme', 'f1-theme');
        document.body.classList.add(`${activeTheme}-theme`);
        themeToggle.textContent = THEME_LABELS[activeTheme];

        if (persist) {
            await setAppState('tema_visual', activeTheme);
        }

        if (!dashboardView.classList.contains('hidden')) {
            renderCharts();
        }
    }

    await applyTheme(activeTheme, false);

    themeToggle.addEventListener('click', async (e) => {
        e.preventDefault();
        const nextIndex = (THEMES.indexOf(activeTheme) + 1) % THEMES.length;
        await applyTheme(THEMES[nextIndex], true);
    });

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
    // 3. SEGURIDAD DE RUTAS Y CONTROL DE SESIÓN (SQLITE OPFS)
    // ==========================================
    function getActiveUser() {
        const sessionEmail = getAppState('sesion_email', '');
        if (!sessionEmail) return null;
        const users = runSelect(
            'SELECT email, nombre, apellido FROM usuarios WHERE email = ?',
            [sessionEmail]
        );
        return users.length > 0 ? users[0] : null;
    }

    async function enforceRouteSecurity() {
        const user = getActiveUser();

        if (!user) {
            if (getAppState('sesion_email', '') !== '') {
                await setAppState('sesion_email', '');
            }
            if (window.location.hash === '#dashboard') {
                history.replaceState(null, '', window.location.pathname);
            }
            dashboardView.classList.add('hidden');
            authView.classList.remove('hidden');
            headerUserInfo.classList.add('hidden');
            btnSyncCloud.classList.add('hidden');
            btnToggleCloudConfig.classList.add('hidden');
            btnLogout.classList.add('hidden');
            mainHeader.classList.remove('in-session');
            switchAuthSubView('login');
            return false;
        }

        authView.classList.add('hidden');
        dashboardView.classList.remove('hidden');
        headerUserInfo.classList.remove('hidden');
        btnSyncCloud.classList.remove('hidden');
        btnToggleCloudConfig.classList.remove('hidden');
        btnLogout.classList.remove('hidden');
        mainHeader.classList.add('in-session');
        userGreeting.textContent = `Hola, ${user.nombre} ${user.apellido}`;
        syncStatusPill.textContent = opfsAvailable ? 'OPFS Activo' : 'SQLite Memoria';

        if (window.location.hash !== '#dashboard') {
            history.replaceState(null, '', '#dashboard');
        }

        loadCloudConfigInputs();
        resetMovimientoFormMode();
        renderDashboard();
        return true;
    }

    window.addEventListener('hashchange', () => {
        enforceRouteSecurity();
    });

    btnLogout.addEventListener('click', async () => {
        await setAppState('sesion_email', '');
        await enforceRouteSecurity();
    });

    // ==========================================
    // 4. SINCRONIZACIÓN MULTI-DISPOSITIVO BAAS (SUPABASE STORAGE)
    // ==========================================
    function getCloudSettings() {
        return {
            imgbbApiKey: getAppState('imgbb_api_key', DEFAULT_CLOUD_CONFIG.IMGBB_API_KEY).trim(),
            supabaseUrl: getAppState('supabase_url', DEFAULT_CLOUD_CONFIG.SUPABASE_URL).trim().replace(/\/+$/, ''),
            supabaseAnonKey: getAppState('supabase_anon_key', DEFAULT_CLOUD_CONFIG.SUPABASE_ANON_KEY).trim(),
            supabaseBucket: getAppState('supabase_bucket', DEFAULT_CLOUD_CONFIG.SUPABASE_BUCKET).trim() || 'sgg-backups'
        };
    }

    function getCloudObjectPath(email) {
        const sanitized = email.toLowerCase().replace(/[^a-z0-9]/g, '_');
        return `sgg_${sanitized}.sqlite`;
    }

    async function syncDatabaseToCloud(userEmail, silent = true) {
        const cfg = getCloudSettings();
        if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) {
            if (!silent) {
                syncStatusPill.textContent = 'BaaS no configurado';
            }
            return false;
        }

        try {
            syncStatusPill.textContent = 'Sincronizando...';
            const binaryData = db.export();
            const blob = new Blob([binaryData], { type: 'application/x-sqlite3' });
            const objectPath = getCloudObjectPath(userEmail);
            const endpoint = `${cfg.supabaseUrl}/storage/v1/object/${encodeURIComponent(cfg.supabaseBucket)}/${encodeURIComponent(objectPath)}`;

            const response = await fetch(endpoint, {
                method: 'POST',
                headers: {
                    apikey: cfg.supabaseAnonKey,
                    Authorization: `Bearer ${cfg.supabaseAnonKey}`,
                    'Content-Type': 'application/x-sqlite3',
                    'x-upsert': 'true'
                },
                body: blob
            });

            if (!response.ok) {
                throw new Error(`HTTP ${response.status}`);
            }

            const nowTime = new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
            syncStatusPill.textContent = `☁️ Sincronizado (${nowTime})`;
            return true;
        } catch (err) {
            console.warn('Sincronización BaaS en modo Offline:', err);
            syncStatusPill.textContent = 'Offline (OPFS Local)';
            return false;
        }
    }

    async function tryRestoreDatabaseFromCloud(email, password) {
        const cfg = getCloudSettings();
        if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) return null;

        try {
            const objectPath = getCloudObjectPath(email);
            const endpoint = `${cfg.supabaseUrl}/storage/v1/object/${encodeURIComponent(cfg.supabaseBucket)}/${encodeURIComponent(objectPath)}`;

            const response = await fetch(endpoint, {
                method: 'GET',
                headers: {
                    apikey: cfg.supabaseAnonKey,
                    Authorization: `Bearer ${cfg.supabaseAnonKey}`
                }
            });

            if (!response.ok) return null;

            const arrayBuffer = await response.arrayBuffer();
            if (!arrayBuffer || arrayBuffer.byteLength === 0) return null;

            const remoteDb = new SQL.Database(new Uint8Array(arrayBuffer));
            const stmt = remoteDb.prepare('SELECT email, nombre, apellido, password FROM usuarios WHERE email = ?');
            stmt.bind([email]);
            let remoteUser = null;
            if (stmt.step()) {
                remoteUser = stmt.getAsObject();
            }
            stmt.free();

            if (remoteUser && remoteUser.password === password) {
                db.close();
                db = remoteDb;
                initializeDatabaseSchema();
                await persistDatabaseToOPFS();
                return remoteUser;
            }

            remoteDb.close();
            return null;
        } catch (err) {
            console.warn('No se pudo consultar respaldo BaaS (continuando Offline-First):', err);
            return null;
        }
    }

    // Panel UI de configuración API REST / BaaS
    const cloudConfigPanel = document.getElementById('cloud-config-panel');
    const cfgImgbbInput = document.getElementById('cfg-imgbb-key');
    const cfgSupabaseUrlInput = document.getElementById('cfg-supabase-url');
    const cfgSupabaseKeyInput = document.getElementById('cfg-supabase-key');
    const cfgSupabaseBucketInput = document.getElementById('cfg-supabase-bucket');

    function loadCloudConfigInputs() {
        const cfg = getCloudSettings();
        cfgImgbbInput.value = cfg.imgbbApiKey;
        cfgSupabaseUrlInput.value = cfg.supabaseUrl;
        cfgSupabaseKeyInput.value = cfg.supabaseAnonKey;
        cfgSupabaseBucketInput.value = cfg.supabaseBucket;
    }

    btnToggleCloudConfig.addEventListener('click', () => {
        cloudConfigPanel.classList.toggle('hidden');
        if (!cloudConfigPanel.classList.contains('hidden')) {
            loadCloudConfigInputs();
        }
    });

    document.getElementById('btn-close-cloud-config').addEventListener('click', () => {
        cloudConfigPanel.classList.add('hidden');
    });

    document.getElementById('cloud-config-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        await setAppState('imgbb_api_key', cfgImgbbInput.value.trim());
        await setAppState('supabase_url', cfgSupabaseUrlInput.value.trim());
        await setAppState('supabase_anon_key', cfgSupabaseKeyInput.value.trim());
        await setAppState('supabase_bucket', cfgSupabaseBucketInput.value.trim() || 'sgg-backups');
        showFeedback('cloud-config-feedback', 'Configuración guardada en SQLite (OPFS).', 'success');
    });

    btnSyncCloud.addEventListener('click', async () => {
        const user = getActiveUser();
        if (!user) return;
        btnSyncCloud.disabled = true;
        const ok = await syncDatabaseToCloud(user.email, false);
        btnSyncCloud.disabled = false;
        if (ok) {
            showFeedback('gasto-feedback', 'Base de datos .sqlite respaldada en la nube correctamente.', 'success');
        } else {
            showFeedback('gasto-feedback', 'No se pudo sincronizar con la nube (verifica configuración BaaS o conexión). Los datos siguen seguros en OPFS.', 'warning');
        }
    });

    // ==========================================
    // 5. PRIVACIDAD DE CREDENCIALES (OJITO VER/OCULTAR)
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
    // 6. VALIDACIÓN DE CONTRASEÑA Y REGISTRO (RF-03)
    // ==========================================
    const NAME_REGEX = /^[a-zA-ZáéíóúÁÉÍÓÚñÑüÜ]+(?:\s+[a-zA-ZáéíóúÁÉÍÓÚñÑüÜ]+)*$/;
    const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[a-zA-Z]{2,}(?:\.[a-zA-Z]{2,})*$/;

    function showFeedback(elementId, message, type) {
        const el = document.getElementById(elementId);
        el.textContent = message;
        el.className = `feedback-msg ${type}`;
    }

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

    document.getElementById('register-form').addEventListener('submit', async (e) => {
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

        const existing = runSelect('SELECT email FROM usuarios WHERE email = ?', [email]);
        if (existing.length > 0) {
            return showFeedback('register-feedback', 'Este correo electrónico ya está registrado en SQLite.', 'error');
        }

        runExec(
            'INSERT INTO usuarios (email, nombre, apellido, fecha_nacimiento, password, fecha_registro) VALUES (?, ?, ?, ?, ?, ?)',
            [email, firstName, lastName, dobValue, password, new Date().toISOString()]
        );
        await persistDatabaseToOPFS();

        showFeedback('register-feedback', '¡Cuenta creada en SQLite/OPFS! Redirigiendo al login...', 'success');
        e.target.reset();
        resetRegisterRules();

        setTimeout(() => switchAuthSubView('login'), 1200);
    });

    // ==========================================
    // 7. INICIO DE SESIÓN (OFFLINE-FIRST + BAAS RESTORE)
    // ==========================================
    let failedAttempts = 0;
    let isLockedOut = false;

    document.getElementById('login-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        if (isLockedOut) return;

        const email = document.getElementById('login-email').value.trim().toLowerCase();
        const password = document.getElementById('login-password').value;
        const loginBtn = document.getElementById('btn-login');

        if (!EMAIL_REGEX.test(email)) {
            return showFeedback('login-feedback', 'Formato de correo electrónico inválido.', 'error');
        }

        loginBtn.disabled = true;

        // 1. Verificar en SQLite local (OPFS)
        let localUsers = runSelect('SELECT email, nombre, apellido, password FROM usuarios WHERE email = ?', [email]);
        let authenticatedUser = null;

        if (localUsers.length > 0 && localUsers[0].password === password) {
            authenticatedUser = localUsers[0];
        } else if (localUsers.length === 0) {
            // 2. Si es un dispositivo/navegador nuevo sin datos locales, intentar descarga desde BaaS
            showFeedback('login-feedback', 'Buscando respaldo en la nube (BaaS)...', 'warning');
            const cloudUser = await tryRestoreDatabaseFromCloud(email, password);
            if (cloudUser) {
                authenticatedUser = cloudUser;
            }
        }

        if (authenticatedUser) {
            failedAttempts = 0;
            loginBtn.disabled = false;
            await setAppState('sesion_email', authenticatedUser.email);
            await applyTheme(activeTheme, true);

            showFeedback('login-feedback', `¡Bienvenido/a, ${authenticatedUser.nombre} ${authenticatedUser.apellido}! Ingresando...`, 'success');
            e.target.reset();

            setTimeout(async () => {
                await enforceRouteSecurity();
            }, 500);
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
                loginBtn.disabled = false;
                showFeedback('login-feedback', `Credenciales incorrectas. Intento ${failedAttempts} de 3.`, 'error');
            }
        }
    });

    // ==========================================
    // 8. CAMBIO DE CONTRASEÑA (RF-04)
    // ==========================================
    document.getElementById('recover-form').addEventListener('submit', async (e) => {
        e.preventDefault();

        const email = document.getElementById('recover-email').value.trim().toLowerCase();
        const newPassword = document.getElementById('recover-password').value;
        const confirmNewPassword = document.getElementById('recover-confirm-password').value;

        if (!EMAIL_REGEX.test(email)) {
            return showFeedback('recover-feedback', 'Ingresa un correo electrónico válido.', 'error');
        }

        const users = runSelect('SELECT email, password FROM usuarios WHERE email = ?', [email]);
        if (users.length === 0) {
            return showFeedback('recover-feedback', 'No existe una cuenta asociada a ese correo.', 'error');
        }

        if (newPassword !== confirmNewPassword) {
            return showFeedback('recover-feedback', 'Las contraseñas ingresadas no coinciden.', 'error');
        }

        if (users[0].password === newPassword) {
            return showFeedback('recover-feedback', 'La nueva contraseña no puede ser igual a la contraseña actual.', 'error');
        }

        runExec('UPDATE usuarios SET password = ? WHERE email = ?', [newPassword, email]);
        await persistDatabaseToOPFS();

        showFeedback('recover-feedback', 'Contraseña actualizada en SQLite/OPFS. Redirigiendo...', 'success');
        e.target.reset();
        resetRecoverRules();

        setTimeout(() => switchAuthSubView('login'), 1200);
    });

    // ==========================================
    // 9. API REST EXTERNA DE COMPROBANTES (FORMDATA + RESILIENCIA)
    // ==========================================
    async function uploadComprobanteToRestAPI(file) {
        if (!file) {
            return { url: null, warning: null };
        }

        const { imgbbApiKey } = getCloudSettings();
        if (!imgbbApiKey) {
            return {
                url: null,
                warning: 'API Key de ImgBB no configurada (⚙️ API / BaaS): el movimiento se guardará sin comprobante (URL en NULL).'
            };
        }

        try {
            const formData = new FormData();
            formData.append('image', file);

            const response = await fetch(`https://api.imgbb.com/1/upload?key=${encodeURIComponent(imgbbApiKey)}`, {
                method: 'POST',
                body: formData
            });

            if (!response.ok) {
                throw new Error(`HTTP ${response.status}`);
            }

            const payload = await response.json();
            if (!payload.success || !payload.data || !payload.data.url) {
                throw new Error('Respuesta inesperada de la API de imágenes');
            }

            return { url: payload.data.url, warning: null };
        } catch (error) {
            console.error('Falla en subida de comprobante a API REST:', error);
            return {
                url: null,
                warning: `Error al subir comprobante (${error.message}). El movimiento se registró igual con comprobante en NULL.`
            };
        }
    }

    // ==========================================
    // 10. GESTIÓN DE MOVIMIENTOS (CRUD SQLITE) Y FECHA MÁXIMA DIARIA
    // ==========================================
    const CATEGORIAS_POR_TIPO = {
        egreso: ['Alimentación', 'Transporte', 'Servicios', 'Ocio', 'Salud', 'Educación', 'Hogar', 'Otros'],
        ingreso: ['Salario', 'Honorarios / Freelance', 'Inversiones', 'Ventas', 'Reembolsos', 'Otros']
    };

    const gastoForm = document.getElementById('gasto-form');
    const formHeading = document.getElementById('form-heading');
    const gastoIdInput = document.getElementById('gasto-id');
    const tipoSelect = document.getElementById('mov-tipo');
    const montoInput = document.getElementById('gasto-monto');
    const fechaInput = document.getElementById('gasto-fecha');
    const categoriaSelect = document.getElementById('gasto-categoria');
    const descripcionInput = document.getElementById('gasto-descripcion');
    const comprobanteInput = document.getElementById('mov-comprobante');
    const btnSaveGasto = document.getElementById('btn-save-gasto');
    const btnCancelEdit = document.getElementById('btn-cancel-edit');

    const filterTipo = document.getElementById('filter-tipo');
    const filterCategoria = document.getElementById('filter-categoria');
    const tbody = document.getElementById('gastos-tbody');

    const totalIngresosEl = document.getElementById('total-ingresos');
    const totalEgresosEl = document.getElementById('total-egresos');
    const balanceGeneralEl = document.getElementById('balance-general');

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

    function populateCategoryOptions(tipo, selectedValue = '') {
        const list = CATEGORIAS_POR_TIPO[tipo] || CATEGORIAS_POR_TIPO.egreso;
        categoriaSelect.innerHTML = '<option value="">Seleccione una categoría...</option>';
        list.forEach(cat => {
            const opt = document.createElement('option');
            opt.value = cat;
            opt.textContent = cat;
            categoriaSelect.appendChild(opt);
        });
        if (selectedValue) {
            categoriaSelect.value = selectedValue;
        }
    }

    function populateFilterCategories() {
        const allCats = Array.from(new Set([
            ...CATEGORIAS_POR_TIPO.egreso,
            ...CATEGORIAS_POR_TIPO.ingreso
        ]));
        const current = filterCategoria.value;
        filterCategoria.innerHTML = '<option value="TODAS">Todas las categorías</option>';
        allCats.forEach(cat => {
            const opt = document.createElement('option');
            opt.value = cat;
            opt.textContent = cat;
            filterCategoria.appendChild(opt);
        });
        if (allCats.includes(current)) {
            filterCategoria.value = current;
        }
    }

    tipoSelect.addEventListener('change', () => {
        populateCategoryOptions(tipoSelect.value);
    });

    // Fecha local actual y restricción diaria contra gastos futuros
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
        fechaInput.value = syncMaxExpenseDate();
    }

    fechaInput.addEventListener('focus', syncMaxExpenseDate);
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden) syncMaxExpenseDate();
    });
    setInterval(syncMaxExpenseDate, 60000);

    function resetMovimientoFormMode() {
        gastoIdInput.value = '';
        gastoForm.reset();
        tipoSelect.value = 'egreso';
        populateCategoryOptions('egreso');
        setTodayDefaultDate();
        formHeading.textContent = 'Registrar Movimiento';
        btnSaveGasto.textContent = 'Guardar Movimiento';
        btnCancelEdit.classList.add('hidden');
        const fb = document.getElementById('gasto-feedback');
        fb.textContent = '';
        fb.className = 'feedback-msg';
    }

    // ==========================================
    // 11. REPORTES GRÁFICOS INTERACTIVOS (CHART.JS - RF-11)
    // ==========================================
    let chartEgresosInstance = null;
    let chartComparativaInstance = null;

    function renderCharts() {
        const user = getActiveUser();
        if (!user || typeof Chart === 'undefined') return;

        const isDarkLike = activeTheme === 'dark' || activeTheme === 'f1';
        const textColor = isDarkLike ? '#f9fafb' : '#111827';
        const gridColor = isDarkLike ? 'rgba(255, 255, 255, 0.12)' : 'rgba(0, 0, 0, 0.08)';

        // Consulta SQL 1: Distribución de Egresos por Categoría (GROUP BY categoria)
        const egresosPorCat = runSelect(
            `SELECT categoria, COALESCE(SUM(monto), 0) AS total
             FROM movimientos
             WHERE email_usuario = ? AND activo = 1 AND tipo_movimiento = 'egreso'
             GROUP BY categoria
             ORDER BY total DESC`,
            [user.email]
        );

        const catLabels = egresosPorCat.length > 0
            ? egresosPorCat.map(r => r.categoria)
            : ['Sin egresos registrados'];
        const catValues = egresosPorCat.length > 0
            ? egresosPorCat.map(r => Number(r.total))
            : [0];

        const palette = activeTheme === 'f1'
            ? ['#e10600', '#ff8700', '#00d2be', '#ffd600', '#3b82f6', '#a855f7', '#10b981', '#94a3b8']
            : ['#2563eb', '#dc2626', '#16a34a', '#d97706', '#7c3aed', '#0891b2', '#db2777', '#6b7280'];

        const ctxDona = document.getElementById('chart-egresos-categoria').getContext('2d');
        if (chartEgresosInstance) {
            chartEgresosInstance.destroy();
        }
        chartEgresosInstance = new Chart(ctxDona, {
            type: 'doughnut',
            data: {
                labels: catLabels,
                datasets: [{
                    data: catValues,
                    backgroundColor: egresosPorCat.length > 0 ? palette : ['#9ca3af'],
                    borderWidth: 2,
                    borderColor: isDarkLike ? '#151921' : '#ffffff'
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: {
                        position: 'right',
                        labels: { color: textColor, font: { size: 12 } }
                    }
                }
            }
        });

        // Consulta SQL 2: Comparativa Global Ingresos vs. Egresos (GROUP BY tipo_movimiento)
        const comparativaRows = runSelect(
            `SELECT tipo_movimiento, COALESCE(SUM(monto), 0) AS total
             FROM movimientos
             WHERE email_usuario = ? AND activo = 1
             GROUP BY tipo_movimiento`,
            [user.email]
        );

        let sumIngresos = 0;
        let sumEgresos = 0;
        comparativaRows.forEach(r => {
            if (r.tipo_movimiento === 'ingreso') sumIngresos = Number(r.total);
            if (r.tipo_movimiento === 'egreso') sumEgresos = Number(r.total);
        });

        const ctxBarras = document.getElementById('chart-ingresos-egresos').getContext('2d');
        if (chartComparativaInstance) {
            chartComparativaInstance.destroy();
        }
        chartComparativaInstance = new Chart(ctxBarras, {
            type: 'bar',
            data: {
                labels: ['Ingresos', 'Egresos'],
                datasets: [{
                    label: 'Monto Acumulado ($)',
                    data: [sumIngresos, sumEgresos],
                    backgroundColor: [
                        activeTheme === 'f1' ? '#00e676' : '#16a34a',
                        activeTheme === 'f1' ? '#e10600' : '#dc2626'
                    ],
                    borderRadius: 6
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false }
                },
                scales: {
                    x: {
                        ticks: { color: textColor, font: { weight: 'bold' } },
                        grid: { display: false }
                    },
                    y: {
                        beginAtZero: true,
                        ticks: { color: textColor },
                        grid: { color: gridColor }
                    }
                }
            }
        });
    }

    // ==========================================
    // 12. RENDERIZADO DE KPIS (RF-09) E HISTORIAL (RF-06)
    // ==========================================
    function renderDashboard() {
        const user = getActiveUser();
        if (!user) return;

        populateFilterCategories();

        // RF-09: Cálculo SQL dinámico de Ingresos, Egresos y Balance General Acumulado
        const kpiRows = runSelect(
            `SELECT
                COALESCE(SUM(CASE WHEN tipo_movimiento = 'ingreso' THEN monto ELSE 0 END), 0) AS total_ingresos,
                COALESCE(SUM(CASE WHEN tipo_movimiento = 'egreso' THEN monto ELSE 0 END), 0) AS total_egresos
             FROM movimientos
             WHERE email_usuario = ? AND activo = 1`,
            [user.email]
        );

        const totalIngresos = Number(kpiRows[0]?.total_ingresos || 0);
        const totalEgresos = Number(kpiRows[0]?.total_egresos || 0);
        const balance = totalIngresos - totalEgresos;

        totalIngresosEl.textContent = currencyFormatter.format(totalIngresos);
        totalEgresosEl.textContent = currencyFormatter.format(totalEgresos);
        balanceGeneralEl.textContent = currencyFormatter.format(balance);
        balanceGeneralEl.classList.toggle('balance-positive', balance >= 0);
        balanceGeneralEl.classList.toggle('balance-negative', balance < 0);

        // RF-06: Consulta SQL de movimientos activos del usuario autenticado
        let sql = `SELECT id, tipo_movimiento, monto, fecha, categoria, descripcion, url_comprobante
                   FROM movimientos
                   WHERE email_usuario = ? AND activo = 1`;
        const params = [user.email];

        if (filterTipo.value !== 'TODOS') {
            sql += ' AND tipo_movimiento = ?';
            params.push(filterTipo.value);
        }

        if (filterCategoria.value !== 'TODAS') {
            sql += ' AND categoria = ?';
            params.push(filterCategoria.value);
        }

        sql += ' ORDER BY fecha DESC, id DESC';

        const movimientos = runSelect(sql, params);
        tbody.innerHTML = '';

        if (movimientos.length === 0) {
            const emptyRow = document.createElement('tr');
            const emptyCell = document.createElement('td');
            emptyCell.colSpan = 7;
            emptyCell.className = 'empty-state';
            emptyCell.textContent = 'No hay movimientos activos registrados para los filtros seleccionados.';
            emptyRow.appendChild(emptyCell);
            tbody.appendChild(emptyRow);
            renderCharts();
            return;
        }

        movimientos.forEach(mov => {
            const tr = document.createElement('tr');

            const tdFecha = document.createElement('td');
            tdFecha.textContent = mov.fecha;

            const tdTipo = document.createElement('td');
            const typeBadge = document.createElement('span');
            const isIngreso = mov.tipo_movimiento === 'ingreso';
            typeBadge.className = `type-badge ${isIngreso ? 'type-badge-income' : 'type-badge-expense'}`;
            typeBadge.textContent = isIngreso ? 'Ingreso' : 'Egreso';
            tdTipo.appendChild(typeBadge);

            const tdCategoria = document.createElement('td');
            const catBadge = document.createElement('span');
            catBadge.className = 'category-badge';
            catBadge.textContent = mov.categoria;
            tdCategoria.appendChild(catBadge);

            const tdDescripcion = document.createElement('td');
            tdDescripcion.textContent = mov.descripcion;

            const tdComprobante = document.createElement('td');
            if (mov.url_comprobante) {
                const link = document.createElement('a');
                link.href = mov.url_comprobante;
                link.target = '_blank';
                link.rel = 'noopener noreferrer';
                link.className = 'receipt-link';
                link.textContent = '📎 Ver imagen';
                tdComprobante.appendChild(link);
            } else {
                tdComprobante.textContent = '—';
            }

            const tdMonto = document.createElement('td');
            tdMonto.className = `text-right amount-cell ${isIngreso ? 'amount-income' : 'amount-expense'}`;
            tdMonto.textContent = `${isIngreso ? '+' : '-'} ${currencyFormatter.format(mov.monto)}`;

            const tdAcciones = document.createElement('td');
            tdAcciones.className = 'text-center actions-cell';

            const btnEdit = document.createElement('button');
            btnEdit.type = 'button';
            btnEdit.className = 'btn-action btn-edit';
            btnEdit.textContent = 'Editar';
            btnEdit.setAttribute('aria-label', `Editar movimiento ${mov.descripcion}`);
            btnEdit.addEventListener('click', () => startEditMovimiento(mov.id));

            const btnDelete = document.createElement('button');
            btnDelete.type = 'button';
            btnDelete.className = 'btn-action btn-delete';
            btnDelete.textContent = 'Eliminar';
            btnDelete.setAttribute('aria-label', `Eliminar movimiento ${mov.descripcion}`);
            btnDelete.addEventListener('click', () => openDeleteModal(mov));

            tdAcciones.appendChild(btnEdit);
            tdAcciones.appendChild(btnDelete);

            tr.appendChild(tdFecha);
            tr.appendChild(tdTipo);
            tr.appendChild(tdCategoria);
            tr.appendChild(tdDescripcion);
            tr.appendChild(tdComprobante);
            tr.appendChild(tdMonto);
            tr.appendChild(tdAcciones);

            tbody.appendChild(tr);
        });

        renderCharts();
    }

    // ==========================================
    // 13. ALTA (RF-05 / RF-10) Y EDICIÓN (RF-07) EN SQLITE
    // ==========================================
    gastoForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const user = getActiveUser();
        if (!user) return enforceRouteSecurity();

        const tipoMovimiento = tipoSelect.value === 'ingreso' ? 'ingreso' : 'egreso';
        const monto = parseFloat(montoInput.value);
        const fecha = fechaInput.value;
        const categoria = categoriaSelect.value;
        const descripcion = descripcionInput.value.trim();
        const file = comprobanteInput.files && comprobanteInput.files[0] ? comprobanteInput.files[0] : null;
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
            return showFeedback('gasto-feedback', 'No se permiten movimientos con fecha futura. El límite máximo es hoy.', 'error');
        }

        if (!categoria) {
            categoriaSelect.focus();
            return showFeedback('gasto-feedback', 'Debes seleccionar una categoría del listado.', 'error');
        }

        if (!descripcion) {
            descripcionInput.focus();
            return showFeedback('gasto-feedback', 'La descripción del movimiento es obligatoria.', 'error');
        }

        btnSaveGasto.disabled = true;

        // Subida opcional de comprobante vía API REST (FormData + fetch con try/catch)
        let uploadResult = { url: null, warning: null };
        if (file) {
            showFeedback('gasto-feedback', 'Subiendo comprobante a API REST...', 'warning');
            uploadResult = await uploadComprobanteToRestAPI(file);
        }

        const editingId = gastoIdInput.value ? Number(gastoIdInput.value) : null;

        if (editingId) {
            const existingRows = runSelect(
                'SELECT id, url_comprobante FROM movimientos WHERE id = ? AND email_usuario = ? AND activo = 1',
                [editingId, user.email]
            );

            if (existingRows.length === 0) {
                btnSaveGasto.disabled = false;
                resetMovimientoFormMode();
                return showFeedback('gasto-feedback', 'No se encontró el movimiento a editar.', 'error');
            }

            const finalReceiptUrl = file ? uploadResult.url : existingRows[0].url_comprobante;

            runExec(
                `UPDATE movimientos
                 SET tipo_movimiento = ?, monto = ?, fecha = ?, categoria = ?, descripcion = ?, url_comprobante = ?
                 WHERE id = ? AND email_usuario = ? AND activo = 1`,
                [tipoMovimiento, Number(monto.toFixed(2)), fecha, categoria, descripcion, finalReceiptUrl, editingId, user.email]
            );

            await persistDatabaseToOPFS();
            btnSaveGasto.disabled = false;
            resetMovimientoFormMode();
            renderDashboard();

            if (uploadResult.warning) {
                showFeedback('gasto-feedback', `Movimiento actualizado. ${uploadResult.warning}`, 'warning');
            } else {
                showFeedback('gasto-feedback', 'Movimiento actualizado en SQLite/OPFS.', 'success');
            }

            syncDatabaseToCloud(user.email, true);
        } else {
            runExec(
                `INSERT INTO movimientos (email_usuario, tipo_movimiento, monto, fecha, categoria, descripcion, url_comprobante, activo, fecha_creacion)
                 VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`,
                [user.email, tipoMovimiento, Number(monto.toFixed(2)), fecha, categoria, descripcion, uploadResult.url, new Date().toISOString()]
            );

            await persistDatabaseToOPFS();
            btnSaveGasto.disabled = false;
            resetMovimientoFormMode();
            renderDashboard();

            if (uploadResult.warning) {
                showFeedback('gasto-feedback', `Movimiento guardado. ${uploadResult.warning}`, 'warning');
            } else {
                showFeedback('gasto-feedback', 'Movimiento registrado en SQLite/OPFS con éxito.', 'success');
            }

            syncDatabaseToCloud(user.email, true);
        }
    });

    function startEditMovimiento(id) {
        const user = getActiveUser();
        if (!user) return;

        const rows = runSelect(
            'SELECT id, tipo_movimiento, monto, fecha, categoria, descripcion FROM movimientos WHERE id = ? AND email_usuario = ? AND activo = 1',
            [id, user.email]
        );
        if (rows.length === 0) return;

        const mov = rows[0];
        syncMaxExpenseDate();

        gastoIdInput.value = mov.id;
        tipoSelect.value = mov.tipo_movimiento;
        populateCategoryOptions(mov.tipo_movimiento, mov.categoria);
        montoInput.value = mov.monto;
        fechaInput.value = mov.fecha;
        descripcionInput.value = mov.descripcion;
        comprobanteInput.value = '';

        formHeading.textContent = 'Editar Movimiento';
        btnSaveGasto.textContent = 'Actualizar Movimiento';
        btnCancelEdit.classList.remove('hidden');
        showFeedback('gasto-feedback', '', '');
        montoInput.focus();
    }

    btnCancelEdit.addEventListener('click', resetMovimientoFormMode);

    // ==========================================
    // 14. BORRADO LÓGICO EN SQLITE (UPDATE activo = 0 - RF-08)
    // ==========================================
    function openDeleteModal(mov) {
        pendingDeleteId = mov.id;
        lastFocusedElement = document.activeElement;
        const tipoLabel = mov.tipo_movimiento === 'ingreso' ? 'Ingreso' : 'Egreso';
        modalDetalle.textContent = `[${tipoLabel}] ${mov.fecha} • ${mov.categoria} • "${mov.descripcion}" (${currencyFormatter.format(mov.monto)})`;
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

    btnConfirmDelete.addEventListener('click', async () => {
        const user = getActiveUser();
        if (!user || pendingDeleteId === null) return closeDeleteModal();

        // Baja lógica estricta: prohibido DELETE físico
        runExec(
            'UPDATE movimientos SET activo = 0 WHERE id = ? AND email_usuario = ?',
            [pendingDeleteId, user.email]
        );
        await persistDatabaseToOPFS();

        if (Number(gastoIdInput.value) === pendingDeleteId) {
            resetMovimientoFormMode();
        }

        renderDashboard();
        showFeedback('gasto-feedback', 'Baja lógica aplicada (activo = 0 en SQLite).', 'success');
        closeDeleteModal();

        syncDatabaseToCloud(user.email, true);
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

    filterTipo.addEventListener('change', renderDashboard);
    filterCategoria.addEventListener('change', renderDashboard);

    // Arranque inicial verificando sesión en SQLite OPFS
    await enforceRouteSecurity();
});
