import { useEffect, useState } from 'react';
import type React from 'react';
import {
    Alert,
    Box,
    Button,
    Checkbox,
    Chip,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    FormControlLabel,
    IconButton,
    MenuItem,
    Select,
    TextField,
    Typography,
} from '@mui/material';
import { Add, Delete } from '@mui/icons-material';
import {
    DialogSelectID,
    I18n,
    type AdminConnection,
    type IobTheme,
    type ThemeName,
    type ThemeType,
} from '@iobroker/gui-components';

import { codesToMessage, isError, itemsToMessage, type CodeDraft, type ItemDraft, type ShareSummary } from './api';

/** What the dialogs of the object browser need */
export interface UiContext {
    socket: AdminConnection;
    theme: IobTheme;
    themeName: ThemeName;
    themeType: ThemeType;
    lang: ioBroker.Languages;
}

interface ShareDialogProps {
    ui: UiContext;
    /** The adapter instance, e.g. `lena.0` */
    instance: string;
    /** The share to change, `null` for a new one */
    share: ShareSummary | null;
    /** Called after the adapter has stored the share; `token` is only set for a new share */
    onSaved: (share: ShareSummary, token: string | undefined) => void;
    onClose: () => void;
}

const DAY = 24 * 60 * 60 * 1000;
const PRESETS: { label: string; ms: number }[] = [
    { label: '1 day', ms: DAY },
    { label: '1 week', ms: 7 * DAY },
    { label: '30 days', ms: 30 * DAY },
];

function pad(n: number): string {
    return String(n).padStart(2, '0');
}

/**
 * Makes the value of a `datetime-local` field from a time
 *
 * @param ms Time in ms since epoch
 */
function toLocalInput(ms: number): string {
    const d = new Date(ms);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** What the dialog knows about a state, to show the right fields */
interface StateMeta {
    /** `common.type` of the state */
    type: ioBroker.CommonType | undefined;
    /** `common.unit`, empty if none */
    unit: string;
    /** Name of the state in the language of the admin, empty if none */
    name: string;
    /** The state has a list of allowed values (`common.states`), the guest picks from it */
    list: boolean;
    /** A guest can change the state at all. Same rule as the server: see `resolveAccess()` */
    writable: boolean;
}

/**
 * Takes what the dialog needs from the object of a state
 *
 * @param obj The object
 * @param lang Language of the admin
 */
function toMeta(obj: ioBroker.StateObject, lang: ioBroker.Languages): StateMeta {
    const { name, type, states } = obj.common;
    const list = !!states && typeof states === 'object' && !Array.isArray(states) && Object.keys(states).length > 0;
    return {
        type,
        unit: obj.common.unit ?? '',
        name: typeof name === 'string' ? name : (name?.[lang] ?? name?.en ?? ''),
        list,
        // free text is never written by a guest, only values from a list
        writable:
            obj.common.write !== false && (type === 'boolean' || type === 'number' || (type === 'string' && list)),
    };
}

/**
 * Limits only make sense for numbers: the server ignores them for any other type. A state that is not known (not
 * loaded yet, or it does not exist) keeps what the share has, so nothing is dropped silently.
 *
 * @param meta What is known about the state, `undefined` if it is not loaded yet, `null` if it does not exist
 */
function allowsLimits(meta: StateMeta | null | undefined): boolean {
    return !meta || meta.type === 'number';
}

function toDrafts(share: ShareSummary | null): ItemDraft[] {
    return (share?.items ?? []).map(i => ({
        id: i.id,
        mode: i.mode,
        min: i.min === undefined ? '' : String(i.min),
        max: i.max === undefined ? '' : String(i.max),
        hasPin: i.pin,
        newPin: '',
        removePin: false,
    }));
}

/**
 * Create or change a share: name, expiry, states with their rules and login codes
 */
export default function ShareDialog(props: ShareDialogProps): React.JSX.Element {
    const { share } = props;
    const [name, setName] = useState(share?.name ?? '');
    const [expires, setExpires] = useState(() => toLocalInput(share?.expiresAt ?? Date.now() + 7 * DAY));
    const [items, setItems] = useState<ItemDraft[]>(toDrafts(share));
    const [codes, setCodes] = useState<CodeDraft[]>(
        (share?.codes ?? []).map(c => ({ id: c.id, name: c.name, code: '' })),
    );
    const [pickId, setPickId] = useState(false);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    /** Per state ID: what is known about it; `null` = the state does not exist; missing = not loaded yet */
    const [metas, setMetas] = useState<Record<string, StateMeta | null>>({});
    const { socket, lang } = props.ui;

    useEffect(() => {
        const missing = items.map(i => i.id).filter(id => !(id in metas));
        if (!missing.length) {
            return;
        }
        void Promise.all(
            missing.map(async (id): Promise<[string, StateMeta | null]> => {
                try {
                    const obj = await socket.getObject(id);
                    return [id, obj?.type === 'state' ? toMeta(obj, lang) : null];
                } catch {
                    return [id, null];
                }
            }),
        ).then(entries => setMetas(old => ({ ...old, ...Object.fromEntries(entries) })));
    }, [items, metas, socket, lang]);

    const changeItem = (index: number, patch: Partial<ItemDraft>): void =>
        setItems(list => list.map((item, i) => (i === index ? { ...item, ...patch } : item)));
    const changeCode = (index: number, patch: Partial<CodeDraft>): void =>
        setCodes(list => list.map((code, i) => (i === index ? { ...code, ...patch } : code)));

    const save = async (): Promise<void> => {
        const expiresAt = new Date(expires).getTime();
        if (!name.trim()) {
            setError(I18n.t('Please enter a name'));
            return;
        }
        if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
            setError(I18n.t('The expiry must be in the future'));
            return;
        }
        setBusy(true);
        setError('');
        try {
            const message = {
                ...(share ? { id: share.id } : {}),
                name: name.trim(),
                expiresAt,
                // limits of a state that is not a number have no meaning, do not store them
                items: itemsToMessage(items.map(i => (allowsLimits(metas[i.id]) ? i : { ...i, min: '', max: '' }))),
                codes: codesToMessage(codes),
            };
            const answer = await props.ui.socket.sendTo<
                { ok: true; share: ShareSummary; token?: string } | { error: string }
            >(props.instance, share ? 'updateShare' : 'createShare', message);
            if (isError(answer)) {
                setError(answer.error);
            } else if (answer && 'share' in answer) {
                props.onSaved(answer.share, answer.token);
            } else {
                setError(I18n.t('The adapter did not answer. Is the instance running?'));
            }
        } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
        } finally {
            setBusy(false);
        }
    };

    return (
        <Dialog
            open
            onClose={busy ? undefined : props.onClose}
            maxWidth="md"
            fullWidth
        >
            <DialogTitle>{share ? I18n.t('Change share') : I18n.t('New share')}</DialogTitle>
            <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: '8px !important' }}>
                {error ? <Alert severity="error">{error}</Alert> : null}
                <TextField
                    variant="standard"
                    label={I18n.t('Name')}
                    helperText={I18n.t('For example the name of the guest')}
                    value={name}
                    onChange={e => setName(e.target.value)}
                    slotProps={{ htmlInput: { maxLength: 100 } }}
                />
                <Box sx={{ display: 'flex', alignItems: 'flex-end', gap: 1, flexWrap: 'wrap' }}>
                    <TextField
                        variant="standard"
                        type="datetime-local"
                        label={I18n.t('Valid until')}
                        value={expires}
                        onChange={e => setExpires(e.target.value)}
                        slotProps={{ inputLabel: { shrink: true } }}
                    />
                    {PRESETS.map(p => (
                        <Chip
                            key={p.label}
                            size="small"
                            label={I18n.t(p.label)}
                            onClick={() => setExpires(toLocalInput(Date.now() + p.ms))}
                        />
                    ))}
                </Box>

                <Typography variant="subtitle1">{I18n.t('States')}</Typography>
                {items.length === 0 ? (
                    <Typography
                        variant="body2"
                        color="text.secondary"
                    >
                        {I18n.t('No states yet')}
                    </Typography>
                ) : null}
                {items.map((item, index) => {
                    const meta = metas[item.id];
                    // A number shows its limits. With a list of values the guest picks from the list, so the limits
                    // only show while they have a value that can be cleared. Same for a state that is not known.
                    const hasLimits = item.min !== '' || item.max !== '';
                    const limits = meta ? meta.type === 'number' && (!meta.list || hasLimits) : hasLimits;
                    const readOnly = !!meta && !meta.writable;
                    const unit = meta?.unit ? ` (${meta.unit})` : '';
                    return (
                        <Box
                            key={item.id}
                            sx={{
                                display: 'flex',
                                gap: 1,
                                alignItems: 'center',
                                flexWrap: 'wrap',
                                borderBottom: '1px solid',
                                borderColor: 'divider',
                                pb: 1,
                            }}
                        >
                            <Box sx={{ flex: '1 1 220px', minWidth: 0 }}>
                                <Typography
                                    sx={{ wordBreak: 'break-all', fontSize: 13 }}
                                    title={item.id}
                                >
                                    {item.id}
                                </Typography>
                                {meta?.name || meta === null ? (
                                    <Typography
                                        variant="caption"
                                        color={meta === null ? 'error' : 'text.secondary'}
                                        sx={{ display: 'block' }}
                                    >
                                        {meta === null ? I18n.t('This state does not exist') : meta.name}
                                    </Typography>
                                ) : null}
                                {readOnly && item.mode === 'write' ? (
                                    <Typography
                                        variant="caption"
                                        color="warning.main"
                                        sx={{ display: 'block' }}
                                    >
                                        {I18n.t('Guests can only see this state, it cannot be changed')}
                                    </Typography>
                                ) : null}
                            </Box>
                            <Select
                                variant="standard"
                                value={item.mode}
                                onChange={e => changeItem(index, { mode: e.target.value })}
                                sx={{ width: 120 }}
                            >
                                <MenuItem value="read">{I18n.t('Read only')}</MenuItem>
                                <MenuItem
                                    value="write"
                                    disabled={readOnly && item.mode !== 'write'}
                                >
                                    {I18n.t('Control')}
                                </MenuItem>
                            </Select>
                            {limits ? (
                                <>
                                    <TextField
                                        variant="standard"
                                        label={`${I18n.t('Min')}${unit}`}
                                        value={item.min}
                                        onChange={e => changeItem(index, { min: e.target.value })}
                                        sx={{ width: 90 }}
                                    />
                                    <TextField
                                        variant="standard"
                                        label={`${I18n.t('Max')}${unit}`}
                                        value={item.max}
                                        onChange={e => changeItem(index, { max: e.target.value })}
                                        sx={{ width: 90 }}
                                    />
                                </>
                            ) : null}
                            {item.mode === 'write' ? (
                                <>
                                    <TextField
                                        variant="standard"
                                        type="password"
                                        label={
                                            item.hasPin && !item.removePin ? I18n.t('New PIN') : I18n.t('Action PIN')
                                        }
                                        placeholder={item.hasPin && !item.removePin ? I18n.t('PIN is set') : ''}
                                        value={item.newPin}
                                        onChange={e => changeItem(index, { newPin: e.target.value })}
                                        slotProps={{ htmlInput: { autoComplete: 'new-password' } }}
                                        sx={{ width: 130 }}
                                    />
                                    {item.hasPin ? (
                                        <FormControlLabel
                                            control={
                                                <Checkbox
                                                    size="small"
                                                    checked={item.removePin}
                                                    onChange={e => changeItem(index, { removePin: e.target.checked })}
                                                />
                                            }
                                            label={I18n.t('Remove PIN')}
                                        />
                                    ) : null}
                                </>
                            ) : null}
                            <IconButton
                                size="small"
                                onClick={() => setItems(list => list.filter((_, i) => i !== index))}
                                title={I18n.t('Remove')}
                            >
                                <Delete />
                            </IconButton>
                        </Box>
                    );
                })}
                <Box>
                    <Button
                        startIcon={<Add />}
                        onClick={() => setPickId(true)}
                    >
                        {I18n.t('Add states')}
                    </Button>
                </Box>

                <Typography variant="subtitle1">{I18n.t('Login codes')}</Typography>
                <Typography
                    variant="body2"
                    color="text.secondary"
                >
                    {I18n.t('Without a login code everybody with the link gets in. With codes, every guest needs one.')}
                </Typography>
                {codes.map((code, index) => (
                    <Box
                        key={code.id ?? `new${index}`}
                        sx={{ display: 'flex', gap: 1, alignItems: 'flex-end' }}
                    >
                        <TextField
                            variant="standard"
                            label={I18n.t('Name')}
                            value={code.name}
                            onChange={e => changeCode(index, { name: e.target.value })}
                        />
                        <TextField
                            variant="standard"
                            type="password"
                            label={code.id ? I18n.t('New code') : I18n.t('Code')}
                            placeholder={code.id ? I18n.t('Code is set') : ''}
                            value={code.code}
                            onChange={e => changeCode(index, { code: e.target.value })}
                            slotProps={{ htmlInput: { autoComplete: 'new-password' } }}
                        />
                        <IconButton
                            size="small"
                            onClick={() => setCodes(list => list.filter((_, i) => i !== index))}
                            title={I18n.t('Remove')}
                        >
                            <Delete />
                        </IconButton>
                    </Box>
                ))}
                <Box>
                    <Button
                        startIcon={<Add />}
                        onClick={() => setCodes(list => [...list, { name: '', code: '' }])}
                    >
                        {I18n.t('Add login code')}
                    </Button>
                </Box>
            </DialogContent>
            <DialogActions>
                <Button
                    onClick={props.onClose}
                    disabled={busy}
                >
                    {I18n.t('Cancel')}
                </Button>
                <Button
                    variant="contained"
                    onClick={() => void save()}
                    disabled={busy}
                >
                    {I18n.t('Save')}
                </Button>
            </DialogActions>
            {pickId ? (
                <DialogSelectID
                    socket={props.ui.socket}
                    theme={props.ui.theme}
                    themeName={props.ui.themeName}
                    themeType={props.ui.themeType}
                    lang={props.ui.lang}
                    dialogName="lena"
                    multiSelect
                    title={I18n.t('Choose the states to share')}
                    selected={items.map(i => i.id)}
                    onClose={() => setPickId(false)}
                    onOk={selected => {
                        const ids = Array.isArray(selected) ? selected : selected ? [selected] : [];
                        setItems(list => [
                            // keep the rules of states that stay, drop those that were unselected
                            ...list.filter(i => ids.includes(i.id)),
                            ...ids
                                .filter(id => !list.some(i => i.id === id))
                                .map(id => ({
                                    id,
                                    mode: 'read' as const,
                                    min: '',
                                    max: '',
                                    hasPin: false,
                                    newPin: '',
                                    removePin: false,
                                })),
                        ]);
                        setPickId(false);
                    }}
                />
            ) : null}
        </Dialog>
    );
}
