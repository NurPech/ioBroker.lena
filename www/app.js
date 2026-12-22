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
    };
    const lang = (navigator.language || 'en').toLowerCase().startsWith('de') ? 'de' : 'en';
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
            sync();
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

        if (item.type === 'boolean' && item.writable) {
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
