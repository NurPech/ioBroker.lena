'use strict';

/*
 * Guest page of LENA. No framework and no inline code, so the strict content security policy of the server holds.
 * All texts are put into the page with textContent, never as HTML.
 */
(() => {
    const TEXTS = {
        en: {
            validUntil: 'Valid until',
            noLink: 'There is no access link. Please open the link you received.',
            invalid: 'This link is not valid any more.',
            offline: 'The server cannot be reached.',
            retry: 'Try again',
            code: 'Access code',
            open: 'Open',
            wrongCode: 'Wrong code.',
            tooMany: 'Too many attempts. Please wait a few minutes.',
            pinTitle: 'Enter PIN',
            ok: 'OK',
            cancel: 'Cancel',
            on: 'On',
            off: 'Off',
            set: 'Set',
            empty: 'Nothing is shared here.',
            ended: 'This access has ended.',
            'out-of-range': 'This value is not allowed.',
            'not-allowed': 'This value is not allowed.',
            'wrong-type': 'This value is not allowed.',
            'wrong-pin': 'Wrong PIN.',
            'pin-required': 'A PIN is required.',
            'not-writable': 'You may not change this.',
            'too-many-attempts': 'Too many attempts. Please wait a few minutes.',
            failed: 'The change did not work.',
        },
        de: {
            validUntil: 'Gültig bis',
            noLink: 'Es gibt keinen Zugangslink. Bitte öffne den Link, den du bekommen hast.',
            invalid: 'Dieser Link ist nicht mehr gültig.',
            offline: 'Der Server ist nicht erreichbar.',
            retry: 'Nochmal versuchen',
            code: 'Zugangscode',
            open: 'Öffnen',
            wrongCode: 'Falscher Code.',
            tooMany: 'Zu viele Versuche. Bitte warte ein paar Minuten.',
            pinTitle: 'PIN eingeben',
            ok: 'OK',
            cancel: 'Abbrechen',
            on: 'An',
            off: 'Aus',
            set: 'Setzen',
            empty: 'Hier ist nichts freigegeben.',
            ended: 'Dieser Zugang ist beendet.',
            'out-of-range': 'Dieser Wert ist nicht erlaubt.',
            'not-allowed': 'Dieser Wert ist nicht erlaubt.',
            'wrong-type': 'Dieser Wert ist nicht erlaubt.',
            'wrong-pin': 'Falsche PIN.',
            'pin-required': 'Eine PIN ist nötig.',
            'not-writable': 'Das darfst du nicht ändern.',
            'too-many-attempts': 'Zu viele Versuche. Bitte warte ein paar Minuten.',
            failed: 'Die Änderung hat nicht geklappt.',
        },
        ru: {
            validUntil: 'Действует до',
            noLink: 'Нет ссылки доступа. Откройте ссылку, которую вы получили.',
            invalid: 'Эта ссылка больше не действует.',
            offline: 'Сервер недоступен.',
            retry: 'Повторить',
            code: 'Код доступа',
            open: 'Открыть',
            wrongCode: 'Неверный код.',
            tooMany: 'Слишком много попыток. Подождите несколько минут.',
            pinTitle: 'Введите PIN-код',
            ok: 'ОК',
            cancel: 'Отмена',
            on: 'Вкл.',
            off: 'Выкл.',
            set: 'Установить',
            empty: 'Здесь ничего не открыто для доступа.',
            ended: 'Этот доступ закончился.',
            'out-of-range': 'Это значение не разрешено.',
            'not-allowed': 'Это значение не разрешено.',
            'wrong-type': 'Это значение не разрешено.',
            'wrong-pin': 'Неверный PIN-код.',
            'pin-required': 'Требуется PIN-код.',
            'not-writable': 'Вам нельзя это изменять.',
            'too-many-attempts': 'Слишком много попыток. Подождите несколько минут.',
            failed: 'Изменить не удалось.',
        },
        pt: {
            validUntil: 'Válido até',
            noLink: 'Não há link de acesso. Abra o link que você recebeu.',
            invalid: 'Este link não é mais válido.',
            offline: 'Não é possível acessar o servidor.',
            retry: 'Tentar novamente',
            code: 'Código de acesso',
            open: 'Abrir',
            wrongCode: 'Código incorreto.',
            tooMany: 'Muitas tentativas. Aguarde alguns minutos.',
            pinTitle: 'Digite o PIN',
            ok: 'OK',
            cancel: 'Cancelar',
            on: 'Ligado',
            off: 'Desligado',
            set: 'Definir',
            empty: 'Nada está compartilhado aqui.',
            ended: 'Este acesso terminou.',
            'out-of-range': 'Este valor não é permitido.',
            'not-allowed': 'Este valor não é permitido.',
            'wrong-type': 'Este valor não é permitido.',
            'wrong-pin': 'PIN incorreto.',
            'pin-required': 'É necessário um PIN.',
            'not-writable': 'Você não pode alterar isto.',
            'too-many-attempts': 'Muitas tentativas. Aguarde alguns minutos.',
            failed: 'A alteração não funcionou.',
        },
        nl: {
            validUntil: 'Geldig tot',
            noLink: 'Er is geen toegangslink. Open de link die je hebt gekregen.',
            invalid: 'Deze link is niet meer geldig.',
            offline: 'De server is niet bereikbaar.',
            retry: 'Opnieuw proberen',
            code: 'Toegangscode',
            open: 'Openen',
            wrongCode: 'Verkeerde code.',
            tooMany: 'Te veel pogingen. Wacht een paar minuten.',
            pinTitle: 'Voer de pincode in',
            ok: 'OK',
            cancel: 'Annuleren',
            on: 'Aan',
            off: 'Uit',
            set: 'Instellen',
            empty: 'Hier is niets gedeeld.',
            ended: 'Deze toegang is beëindigd.',
            'out-of-range': 'Deze waarde is niet toegestaan.',
            'not-allowed': 'Deze waarde is niet toegestaan.',
            'wrong-type': 'Deze waarde is niet toegestaan.',
            'wrong-pin': 'Verkeerde pincode.',
            'pin-required': 'Een pincode is vereist.',
            'not-writable': 'Je mag dit niet wijzigen.',
            'too-many-attempts': 'Te veel pogingen. Wacht een paar minuten.',
            failed: 'De wijziging is niet gelukt.',
        },
        fr: {
            validUntil: 'Valable jusqu’au',
            noLink: 'Il n’y a pas de lien d’accès. Ouvrez le lien que vous avez reçu.',
            invalid: 'Ce lien n’est plus valide.',
            offline: 'Le serveur est injoignable.',
            retry: 'Réessayer',
            code: 'Code d’accès',
            open: 'Ouvrir',
            wrongCode: 'Code incorrect.',
            tooMany: 'Trop de tentatives. Patientez quelques minutes.',
            pinTitle: 'Saisir le code PIN',
            ok: 'OK',
            cancel: 'Annuler',
            on: 'Allumé',
            off: 'Éteint',
            set: 'Définir',
            empty: 'Rien n’est partagé ici.',
            ended: 'Cet accès est terminé.',
            'out-of-range': 'Cette valeur n’est pas autorisée.',
            'not-allowed': 'Cette valeur n’est pas autorisée.',
            'wrong-type': 'Cette valeur n’est pas autorisée.',
            'wrong-pin': 'Code PIN incorrect.',
            'pin-required': 'Un code PIN est requis.',
            'not-writable': 'Vous ne pouvez pas modifier ceci.',
            'too-many-attempts': 'Trop de tentatives. Patientez quelques minutes.',
            failed: 'La modification a échoué.',
        },
        it: {
            validUntil: 'Valido fino al',
            noLink: 'Non c’è nessun link di accesso. Apri il link che hai ricevuto.',
            invalid: 'Questo link non è più valido.',
            offline: 'Il server non è raggiungibile.',
            retry: 'Riprova',
            code: 'Codice di accesso',
            open: 'Apri',
            wrongCode: 'Codice errato.',
            tooMany: 'Troppi tentativi. Attendi qualche minuto.',
            pinTitle: 'Inserisci il PIN',
            ok: 'OK',
            cancel: 'Annulla',
            on: 'Acceso',
            off: 'Spento',
            set: 'Imposta',
            empty: 'Qui non è condiviso nulla.',
            ended: 'Questo accesso è terminato.',
            'out-of-range': 'Questo valore non è consentito.',
            'not-allowed': 'Questo valore non è consentito.',
            'wrong-type': 'Questo valore non è consentito.',
            'wrong-pin': 'PIN errato.',
            'pin-required': 'È necessario un PIN.',
            'not-writable': 'Non puoi modificarlo.',
            'too-many-attempts': 'Troppi tentativi. Attendi qualche minuto.',
            failed: 'La modifica non è riuscita.',
        },
        es: {
            validUntil: 'Válido hasta',
            noLink: 'No hay enlace de acceso. Abre el enlace que has recibido.',
            invalid: 'Este enlace ya no es válido.',
            offline: 'No se puede conectar con el servidor.',
            retry: 'Reintentar',
            code: 'Código de acceso',
            open: 'Abrir',
            wrongCode: 'Código incorrecto.',
            tooMany: 'Demasiados intentos. Espera unos minutos.',
            pinTitle: 'Introduce el PIN',
            ok: 'Aceptar',
            cancel: 'Cancelar',
            on: 'Encendido',
            off: 'Apagado',
            set: 'Fijar',
            empty: 'Aquí no hay nada compartido.',
            ended: 'Este acceso ha terminado.',
            'out-of-range': 'Este valor no está permitido.',
            'not-allowed': 'Este valor no está permitido.',
            'wrong-type': 'Este valor no está permitido.',
            'wrong-pin': 'PIN incorrecto.',
            'pin-required': 'Se necesita un PIN.',
            'not-writable': 'No puedes cambiar esto.',
            'too-many-attempts': 'Demasiados intentos. Espera unos minutos.',
            failed: 'El cambio no ha funcionado.',
        },
        pl: {
            validUntil: 'Ważne do',
            noLink: 'Brak linku dostępu. Otwórz otrzymany link.',
            invalid: 'Ten link nie jest już ważny.',
            offline: 'Nie można połączyć się z serwerem.',
            retry: 'Spróbuj ponownie',
            code: 'Kod dostępu',
            open: 'Otwórz',
            wrongCode: 'Błędny kod.',
            tooMany: 'Zbyt wiele prób. Poczekaj kilka minut.',
            pinTitle: 'Wpisz PIN',
            ok: 'OK',
            cancel: 'Anuluj',
            on: 'Wł.',
            off: 'Wył.',
            set: 'Ustaw',
            empty: 'Nic tu nie udostępniono.',
            ended: 'Ten dostęp się zakończył.',
            'out-of-range': 'Ta wartość jest niedozwolona.',
            'not-allowed': 'Ta wartość jest niedozwolona.',
            'wrong-type': 'Ta wartość jest niedozwolona.',
            'wrong-pin': 'Błędny PIN.',
            'pin-required': 'Wymagany jest PIN.',
            'not-writable': 'Nie możesz tego zmienić.',
            'too-many-attempts': 'Zbyt wiele prób. Poczekaj kilka minut.',
            failed: 'Zmiana się nie powiodła.',
        },
        uk: {
            validUntil: 'Дійсне до',
            noLink: 'Немає посилання доступу. Відкрийте посилання, яке ви отримали.',
            invalid: 'Це посилання більше не дійсне.',
            offline: 'Сервер недоступний.',
            retry: 'Спробувати ще раз',
            code: 'Код доступу',
            open: 'Відкрити',
            wrongCode: 'Неправильний код.',
            tooMany: 'Забагато спроб. Зачекайте кілька хвилин.',
            pinTitle: 'Введіть PIN-код',
            ok: 'Гаразд',
            cancel: 'Скасувати',
            on: 'Увімк.',
            off: 'Вимк.',
            set: 'Встановити',
            empty: 'Тут нічого не відкрито для доступу.',
            ended: 'Цей доступ закінчився.',
            'out-of-range': 'Це значення не дозволене.',
            'not-allowed': 'Це значення не дозволене.',
            'wrong-type': 'Це значення не дозволене.',
            'wrong-pin': 'Неправильний PIN-код.',
            'pin-required': 'Потрібен PIN-код.',
            'not-writable': 'Вам не можна це змінювати.',
            'too-many-attempts': 'Забагато спроб. Зачекайте кілька хвилин.',
            failed: 'Не вдалося змінити.',
        },
        'zh-cn': {
            validUntil: '有效期至',
            noLink: '没有访问链接。请打开您收到的链接。',
            invalid: '此链接已失效。',
            offline: '无法连接到服务器。',
            retry: '重试',
            code: '访问码',
            open: '打开',
            wrongCode: '访问码错误。',
            tooMany: '尝试次数过多。请等待几分钟。',
            pinTitle: '输入 PIN 码',
            ok: '确定',
            cancel: '取消',
            on: '开',
            off: '关',
            set: '设置',
            empty: '这里没有共享任何内容。',
            ended: '此访问已结束。',
            'out-of-range': '不允许使用此值。',
            'not-allowed': '不允许使用此值。',
            'wrong-type': '不允许使用此值。',
            'wrong-pin': 'PIN 码错误。',
            'pin-required': '需要 PIN 码。',
            'not-writable': '您无权更改此项。',
            'too-many-attempts': '尝试次数过多。请等待几分钟。',
            failed: '更改失败。',
        },
    };
    const preferred = (navigator.language || 'en').toLowerCase();
    const short = preferred.startsWith('zh') ? 'zh-cn' : preferred.split('-')[0];
    const lang = TEXTS[short] ? short : 'en';
    document.documentElement.lang = lang;
    const t = key => TEXTS[lang][key] || TEXTS.en[key] || key;

    const app = document.getElementById('app');
    const toastBox = document.getElementById('toast');
    const storage = window.sessionStorage;

    // The secret of the link is in the part after the "#". Browsers never send it to a server.
    // It is moved into the session of this tab and removed from the address bar.
    let token = storage.getItem('lena.token');
    if (location.hash.length > 1) {
        token = location.hash.substring(1);
        storage.setItem('lena.token', token);
        storage.removeItem('lena.session');
        history.replaceState(null, '', location.pathname + location.search);
    }
    let session = storage.getItem('lena.session');

    let items = new Map();
    let streamAbort = null;
    let toastTimer = null;

    function el(tag, className, text) {
        const node = document.createElement(tag);
        if (className) {
            node.className = className;
        }
        if (text !== undefined) {
            node.textContent = text;
        }
        return node;
    }

    function toast(text) {
        toastBox.textContent = text;
        toastBox.classList.add('show');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => toastBox.classList.remove('show'), 4000);
    }

    async function api(path, options = {}) {
        const headers = { Authorization: `Bearer ${token}` };
        if (session) {
            headers['X-Lena-Session'] = session;
        }
        if (options.body) {
            headers['Content-Type'] = 'application/json';
        }
        const response = await fetch(`api/${path}`, {
            method: options.method || 'GET',
            headers,
            body: options.body ? JSON.stringify(options.body) : undefined,
            cache: 'no-store',
            referrerPolicy: 'no-referrer',
            signal: options.signal,
        });
        let data = null;
        try {
            data = await response.json();
        } catch {
            // no body
        }
        return { status: response.status, data };
    }

    function showMessage(text, withRetry) {
        stopStream();
        app.replaceChildren();
        const box = el('div', 'message');
        box.append(el('p', '', text));
        if (withRetry) {
            const button = el('button', 'primary', t('retry'));
            button.addEventListener('click', start);
            box.append(button);
        }
        app.append(box);
    }

    function showLogin(error) {
        stopStream();
        app.replaceChildren();
        const box = el('div', 'message');
        const form = el('div', 'login');
        const input = el('input');
        input.type = 'password';
        input.autocomplete = 'off';
        input.placeholder = t('code');
        input.setAttribute('aria-label', t('code'));
        const message = el('div', 'error', error || '');
        const button = el('button', 'primary', t('open'));
        const submit = async () => {
            button.disabled = true;
            try {
                const result = await api('login', { method: 'POST', body: { code: input.value } });
                if (result.status === 200 && result.data && result.data.session) {
                    session = result.data.session;
                    storage.setItem('lena.session', session);
                    await start();
                    return;
                }
                message.textContent = result.status === 429 ? t('tooMany') : result.status === 401 && result.data?.error === 'wrong-code' ? t('wrongCode') : t('invalid');
            } catch {
                message.textContent = t('offline');
            }
            button.disabled = false;
        };
        button.addEventListener('click', submit);
        input.addEventListener('keydown', e => {
            if (e.key === 'Enter') {
                submit();
            }
        });
        form.append(input, message, button);
        box.append(form);
        app.append(box);
        input.focus();
    }

    function formatValue(item) {
        if (item.value === null || item.value === undefined) {
            return '–';
        }
        if (item.states) {
            const entry = item.states.find(s => s.value === String(item.value));
            if (entry) {
                return entry.label;
            }
        }
        if (item.type === 'boolean') {
            return item.value ? t('on') : t('off');
        }
        return item.unit ? `${item.value} ${item.unit}` : String(item.value);
    }

    function askPin() {
        return new Promise(resolve => {
            const dialog = document.createElement('dialog');
            dialog.append(el('div', 'name', t('pinTitle')));
            const input = el('input');
            input.type = 'password';
            input.inputMode = 'numeric';
            input.autocomplete = 'off';
            input.style.marginTop = '12px';
            const cancel = el('button', '', t('cancel'));
            const ok = el('button', 'primary', t('ok'));
            const actions = el('div', 'actions');
            actions.append(cancel, ok);
            dialog.append(input, actions);
            let result = null;
            const close = value => {
                result = value;
                dialog.close();
            };
            cancel.addEventListener('click', () => close(null));
            ok.addEventListener('click', () => close(input.value || null));
            input.addEventListener('keydown', e => {
                if (e.key === 'Enter') {
                    // Closing moves the focus back to the switch, which this key press would then click again
                    e.preventDefault();
                    close(input.value || null);
                }
            });
            dialog.addEventListener('close', () => {
                dialog.remove();
                resolve(result);
            });
            document.body.append(dialog);
            dialog.showModal();
            input.focus();
        });
    }

    async function send(item, value) {
        let pin;
        if (item.pinRequired) {
            pin = await askPin();
            if (!pin) {
                updateCard(item);
                return;
            }
        }
        try {
            const result = await api('set', { method: 'POST', body: { key: item.key, value, pin } });
            if (result.status === 200) {
                return;
            }
            if (result.status === 401) {
                start();
                return;
            }
            toast(t(result.data?.error) !== result.data?.error ? t(result.data.error) : t('failed'));
        } catch {
            toast(t('offline'));
        }
        updateCard(item);
    }

    function controlFor(item, valueEl) {
        const box = el('div');
        if (!item.writable) {
            return box;
        }
        if (item.states) {
            const select = el('select');
            for (const entry of item.states) {
                const option = el('option', '', entry.label);
                option.value = entry.value;
                select.append(option);
            }
            select.value = String(item.value);
            select.addEventListener('change', () => send(item, item.type === 'number' ? Number(select.value) : select.value));
            box.append(select);
        } else if (item.type === 'number' && item.min !== undefined && item.max !== undefined) {
            const step = item.max - item.min >= 20 ? 1 : 0.5;
            const range = el('input');
            range.type = 'range';
            range.min = item.min;
            range.max = item.max;
            range.step = step;
            range.value = item.value ?? item.min;
            const minus = el('button', '', '−');
            const plus = el('button', '', '+');
            const sync = () => {
                valueEl.textContent = item.unit ? `${range.value} ${item.unit}` : range.value;
                const span = item.max - item.min;
                const fill = span > 0 ? ((Number(range.value) - item.min) / span) * 100 : 0;
                range.style.setProperty('--fill', `${fill}%`);
            };
            // without a known value the text stays "–" until the guest picks one, and there is nothing to step from
            if (item.value === null || item.value === undefined) {
                minus.disabled = true;
                plus.disabled = true;
            } else {
                sync();
            }
            range.addEventListener('input', sync);
            range.addEventListener('change', () => send(item, Number(range.value)));
            const nudge = delta => {
                const next = Math.min(item.max, Math.max(item.min, Number(range.value) + delta));
                range.value = next;
                sync();
                send(item, next);
            };
            minus.addEventListener('click', () => nudge(-step));
            plus.addEventListener('click', () => nudge(step));
            const stepper = el('div', 'stepper');
            stepper.append(minus, range, plus);
            box.append(stepper);
        } else if (item.type === 'number') {
            const input = el('input');
            input.type = 'number';
            input.step = 'any';
            input.value = item.value ?? '';
            const button = el('button', 'primary', t('set'));
            button.addEventListener('click', () => input.value !== '' && send(item, Number(input.value)));
            const row = el('div', 'row');
            row.append(input, button);
            box.append(row);
        }
        return box;
    }

    function buildCard(item) {
        const card = el('section', 'card');
        card.dataset.key = item.key;
        const head = el('div', 'row');
        const name = el('div', 'name', item.name);
        if (item.pinRequired) {
            name.append(el('span', 'muted pin', '🔒'));
        }
        head.append(name);

        const unknown = item.value === null || item.value === undefined;
        if (item.type === 'boolean' && item.writable && unknown) {
            // a switch would have to guess what a click means, so the guest says it
            card.append(head);
            const row = el('div', 'row');
            for (const value of [true, false]) {
                const button = el('button', '', value ? t('on') : t('off'));
                button.setAttribute('aria-label', `${item.name}: ${button.textContent}`);
                button.addEventListener('click', () => send(item, value));
                row.append(button);
            }
            card.append(row);
        } else if (item.type === 'boolean' && item.writable) {
            const toggle = el('button', 'switch');
            toggle.setAttribute('role', 'switch');
            toggle.setAttribute('aria-label', item.name);
            toggle.setAttribute('aria-checked', String(!!item.value));
            toggle.addEventListener('click', () => send(item, toggle.getAttribute('aria-checked') !== 'true'));
            head.append(toggle);
            card.append(head);
        } else if (item.type === 'boolean') {
            head.append(el('span', `badge${item.value ? ' on' : ''}`, formatValue(item)));
            card.append(head);
        } else {
            const valueEl = el('span', 'value', formatValue(item));
            head.append(valueEl);
            card.append(head);
            const control = controlFor(item, valueEl);
            if (control.childNodes.length) {
                card.append(control);
            }
        }
        return card;
    }

    function updateCard(item) {
        const old = app.querySelector(`[data-key="${item.key}"]`);
        if (old) {
            old.replaceWith(buildCard(item));
        }
    }

    function render(view) {
        items = new Map(view.items.map(i => [i.key, i]));
        app.replaceChildren();
        const header = el('header');
        header.append(el('h1', '', view.share.name));
        header.append(el('p', '', `${t('validUntil')} ${new Date(view.share.expiresAt).toLocaleString(lang)}`));
        app.append(header);
        if (!view.items.length) {
            app.append(el('p', 'muted', t('empty')));
        }
        for (const item of view.items) {
            app.append(buildCard(item));
        }
    }

    async function start() {
        if (!token) {
            showMessage(t('noLink'), false);
            return;
        }
        try {
            const result = await api('view');
            if (result.status === 200) {
                render(result.data);
                openStream();
            } else if (result.status === 401 && result.data?.error === 'code-required') {
                session = null;
                storage.removeItem('lena.session');
                showLogin();
            } else if (result.status === 429) {
                showMessage(t('tooMany'), true);
            } else {
                showMessage(t('invalid'), false);
            }
        } catch {
            showMessage(t('offline'), true);
        }
    }

    async function refresh() {
        try {
            const result = await api('view');
            if (result.status === 200) {
                render(result.data);
            } else if (result.status === 401) {
                start();
            }
        } catch {
            // the stream tries again
        }
    }

    function handleEvent(block) {
        let event = 'message';
        let data = '';
        for (const line of block.split('\n')) {
            if (line.startsWith('event:')) {
                event = line.substring(6).trim();
            } else if (line.startsWith('data:')) {
                data += line.substring(5).trim();
            }
        }
        if (event === 'state') {
            const change = JSON.parse(data);
            const item = items.get(change.key);
            if (item) {
                item.value = change.value;
                updateCard(item);
            }
        } else if (event === 'ready' || event === 'reload') {
            refresh();
        } else if (event === 'end') {
            showMessage(t('ended'), false);
        }
    }

    function stopStream() {
        if (streamAbort) {
            streamAbort.abort();
            streamAbort = null;
        }
    }

    async function openStream() {
        stopStream();
        const abort = new AbortController();
        streamAbort = abort;
        let wait = 1000;
        while (!abort.signal.aborted) {
            try {
                const headers = { Authorization: `Bearer ${token}` };
                if (session) {
                    headers['X-Lena-Session'] = session;
                }
                const response = await fetch('api/stream', { headers, cache: 'no-store', referrerPolicy: 'no-referrer', signal: abort.signal });
                if (response.status === 401) {
                    start();
                    return;
                }
                if (!response.ok) {
                    throw new Error(String(response.status));
                }
                wait = 1000;
                const reader = response.body.getReader();
                const decoder = new TextDecoder();
                let buffer = '';
                for (;;) {
                    const { done, value } = await reader.read();
                    if (done) {
                        break;
                    }
                    buffer += decoder.decode(value, { stream: true });
                    let end;
                    while ((end = buffer.indexOf('\n\n')) >= 0) {
                        const block = buffer.substring(0, end);
                        buffer = buffer.substring(end + 2);
                        handleEvent(block);
                    }
                }
            } catch {
                if (abort.signal.aborted) {
                    return;
                }
            }
            if (abort.signal.aborted) {
                return;
            }
            await new Promise(resolve => setTimeout(resolve, wait));
            wait = Math.min(wait * 2, 15000);
        }
    }

    document.addEventListener('visibilitychange', () => {
        if (!document.hidden && streamAbort) {
            refresh();
        }
    });

    start();
})();
