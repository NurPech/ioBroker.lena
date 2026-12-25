import { useCallback, useEffect, useState } from 'react';
import type React from 'react';
import {
    Alert,
    Box,
    IconButton,
    MenuItem,
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableRow,
    TextField,
    Typography,
} from '@mui/material';
import { Refresh } from '@mui/icons-material';
import { I18n } from '@iobroker/gui-components';

import { isError, type ErrorAnswer, type LogAnswer, type LogEntry } from './api';
import type { UiContext } from './ShareDialog';

interface LogProps {
    ui: UiContext;
    /** The adapter instance, e.g. `lena.0` */
    instance: string;
    /** The share the list is filtered by at the start, empty = all */
    shareId: string;
}

const KIND: Record<LogEntry['event'], string> = {
    set: 'kind_switched',
    refused: 'kind_refused',
    'wrong-code': 'kind_refused',
    'wrong-pin': 'kind_refused',
    blocked: 'kind_blocked',
    'bad-link': 'kind_badLink',
};

/** Filter value for every kind except what guests switched */
const FAILURES = 'failures';

function action(entry: LogEntry): string {
    switch (entry.event) {
        case 'set':
            return I18n.t('action_set');
        case 'refused':
            return I18n.t('action_value');
        case 'wrong-code':
            return I18n.t('action_code');
        case 'wrong-pin':
            return I18n.t('action_pin');
        case 'blocked':
            return I18n.t(entry.reason === 'pin' ? 'action_pin' : 'action_code');
        default:
            return `${I18n.t('action_link')} (${entry.count ?? 1}×)`;
    }
}

interface FilterProps {
    label: string;
    value: string;
    /** Label by value */
    options: Map<string, string>;
    onChange: (value: string) => void;
}

function Filter(props: FilterProps): React.JSX.Element {
    return (
        <TextField
            select
            variant="standard"
            label={props.label}
            value={props.value}
            sx={{ minWidth: 180 }}
            onChange={e => props.onChange(e.target.value)}
            slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
        >
            <MenuItem value="">{I18n.t('All')}</MenuItem>
            {[...props.options].map(([value, label]) => (
                <MenuItem
                    key={value}
                    value={value}
                >
                    {label}
                </MenuItem>
            ))}
        </TextField>
    );
}

/**
 * What guests did, of all shares
 */
export default function Log(props: LogProps): React.JSX.Element {
    const { ui, instance } = props;
    const [entries, setEntries] = useState<LogEntry[] | null>(null);
    const [error, setError] = useState('');
    const [kind, setKind] = useState('');
    const [share, setShare] = useState(props.shareId);
    const [code, setCode] = useState('');

    const fetchLog = useCallback(
        (): Promise<LogAnswer | ErrorAnswer | undefined> =>
            ui.socket.sendTo<LogAnswer | ErrorAnswer>(instance, 'getLog', {}),
        [ui.socket, instance],
    );

    const apply = useCallback((answer: LogAnswer | ErrorAnswer | undefined): void => {
        if (isError(answer)) {
            setError(answer.error);
        } else if (answer && Array.isArray(answer.entries)) {
            setEntries(answer.entries);
            setError('');
        } else {
            setError(I18n.t('The adapter did not answer. Is the instance running?'));
        }
    }, []);

    const load = useCallback((): void => {
        fetchLog()
            .then(apply)
            .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
    }, [fetchLog, apply]);

    useEffect(load, [load]);

    const all = entries ?? [];
    // all kinds are offered, also those without an entry, so one knows that the filter exists
    const kinds = new Map([
        [FAILURES, I18n.t('All failed attempts')],
        ...[...new Set(Object.values(KIND))].map(value => [value, I18n.t(value)] as const),
    ]);
    const shares = new Map(all.filter(e => e.shareId).map(e => [e.shareId!, e.share ?? e.shareId!]));
    // a share without an entry can be preselected, the list has to know it
    if (share && !shares.has(share)) {
        shares.set(share, share);
    }
    const codes = new Map(all.filter(e => e.code).map(e => [e.code!, e.code!]));
    const shown = all.filter(
        e =>
            (!kind || (kind === FAILURES ? e.event !== 'set' : KIND[e.event] === kind)) &&
            (!share || e.shareId === share) &&
            (!code || e.code === code),
    );

    return (
        <Box sx={{ p: 2, display: 'flex', flexDirection: 'column', gap: 2 }}>
            {error ? <Alert severity="error">{error}</Alert> : null}
            <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: 2 }}>
                <Filter
                    label={I18n.t('Type')}
                    value={kind}
                    options={kinds}
                    onChange={setKind}
                />
                <Filter
                    label={I18n.t('Share')}
                    value={share}
                    options={shares}
                    onChange={setShare}
                />
                <Filter
                    label={I18n.t('Login code')}
                    value={code}
                    options={codes}
                    onChange={setCode}
                />
                <IconButton
                    onClick={load}
                    title={I18n.t('Refresh')}
                >
                    <Refresh />
                </IconButton>
            </Box>
            {entries && !shown.length ? (
                <Typography color="text.secondary">{I18n.t('Nothing logged yet')}</Typography>
            ) : null}
            {shown.length ? (
                <Table size="small">
                    <TableHead>
                        <TableRow>
                            {['Time', 'Type', 'Source', 'Share', 'Login code', 'Action', 'Entity', 'Value'].map(
                                title => (
                                    <TableCell key={title}>{I18n.t(title)}</TableCell>
                                ),
                            )}
                        </TableRow>
                    </TableHead>
                    <TableBody>
                        {shown.map((entry, i) => (
                            <TableRow key={`${entry.ts}-${i}`}>
                                <TableCell>{new Date(entry.ts).toLocaleString(I18n.getLanguage())}</TableCell>
                                <TableCell>{I18n.t(KIND[entry.event])}</TableCell>
                                <TableCell>{entry.ip}</TableCell>
                                <TableCell>{entry.share ?? entry.shareId}</TableCell>
                                <TableCell>{entry.code}</TableCell>
                                <TableCell>{action(entry)}</TableCell>
                                <TableCell title={entry.stateId}>{entry.name ?? entry.stateId}</TableCell>
                                <TableCell>
                                    {entry.from === undefined ? entry.value : `${entry.from} → ${entry.value}`}
                                </TableCell>
                            </TableRow>
                        ))}
                    </TableBody>
                </Table>
            ) : null}
        </Box>
    );
}
