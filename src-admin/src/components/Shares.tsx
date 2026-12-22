import { useCallback, useEffect, useState } from 'react';
import type React from 'react';
import {
    Alert,
    Box,
    Button,
    Chip,
    IconButton,
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableRow,
    Typography,
} from '@mui/material';
import { Add, Autorenew, Block, Delete, Edit, History, Refresh, Replay } from '@mui/icons-material';
import { DialogConfirm, I18n } from '@iobroker/gui-components';

import { buildLink, isError, type ErrorAnswer, type ListAnswer, type ShareSummary } from './api';
import LinkDialog from './LinkDialog';
import LogDialog from './LogDialog';
import ShareDialog, { type UiContext } from './ShareDialog';

interface SharesProps {
    ui: UiContext;
    /** The adapter instance, e.g. `lena.0` */
    instance: string;
    /** `webInstance` of the settings: `web.0` or `*` */
    webInstance: string;
    /** Address guests use, from the settings; empty = work it out from the web instance */
    publicUrl: string;
}

interface Shown {
    name: string;
    link: string;
}

const STATUS_COLOR = { active: 'success', expired: 'default', revoked: 'warning' } as const;

/**
 * Works out the address of the web instance that serves the guests: its protocol, the host the admin is opened with
 * and its port.
 *
 * @param ui The connection
 * @param webInstance `web.0`, or `*` for the first one
 * @param publicUrl The address from the settings
 */
async function findBase(ui: UiContext, webInstance: string, publicUrl: string): Promise<string> {
    if (publicUrl.trim()) {
        return publicUrl.trim();
    }
    const instances = await ui.socket.getObjectViewSystem(
        'instance',
        'system.adapter.web.',
        'system.adapter.web.\u9999',
    );
    const wanted = webInstance && webInstance !== '*' ? `system.adapter.${webInstance}` : '';
    const ids = Object.keys(instances).sort();
    const id = ids.find(i => i === wanted) ?? ids[0];
    const native = (id ? instances[id]?.native : undefined) as { secure?: boolean; port?: number } | undefined;
    const protocol = native?.secure ? 'https' : 'http';
    const port = native?.port ?? 8082;
    return `${protocol}://${window.location.hostname}:${port}`;
}

/**
 * The list of shares and everything you can do with them. It talks to the adapter with messages; this is not part of
 * the settings that "Save" stores.
 */
export default function Shares(props: SharesProps): React.JSX.Element {
    const { ui, instance } = props;
    const [shares, setShares] = useState<ShareSummary[] | null>(null);
    const [problems, setProblems] = useState<string[]>([]);
    const [error, setError] = useState('');
    const [editing, setEditing] = useState<ShareSummary | null | undefined>(undefined);
    const [logOf, setLogOf] = useState<ShareSummary | null>(null);
    const [shown, setShown] = useState<Shown | null>(null);
    const [base, setBase] = useState('');
    const [confirm, setConfirm] = useState<{ text: string; action: () => Promise<void> } | null>(null);

    const apply = useCallback((answer: ListAnswer | ErrorAnswer | undefined): void => {
        if (isError(answer)) {
            setError(answer.error);
        } else if (answer && Array.isArray(answer.shares)) {
            setShares(answer.shares);
            setProblems(answer.problems ?? []);
            setError('');
        } else {
            setError(I18n.t('The adapter did not answer. Is the instance running?'));
        }
    }, []);

    const fetchList = useCallback(
        (): Promise<ListAnswer | ErrorAnswer | undefined> =>
            ui.socket.sendTo<ListAnswer | ErrorAnswer>(instance, 'listShares', {}),
        [ui.socket, instance],
    );

    const load = useCallback(async (): Promise<void> => {
        try {
            apply(await fetchList());
        } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
        }
    }, [apply, fetchList]);

    useEffect(() => {
        fetchList()
            .then(apply)
            .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
    }, [fetchList, apply]);

    useEffect(() => {
        findBase(ui, props.webInstance, props.publicUrl)
            .then(setBase)
            .catch(() => setBase(`${window.location.protocol}//${window.location.hostname}:8082`));
    }, [ui, props.webInstance, props.publicUrl]);

    /**
     * Sends a command, shows an error, and reloads the list
     *
     * @param command The command of the adapter
     * @param message Its message
     */
    const run = async (command: string, message: Record<string, unknown>): Promise<{ token?: string } | undefined> => {
        try {
            const answer = await ui.socket.sendTo<{ ok: true; token?: string } | { error: string }>(
                instance,
                command,
                message,
            );
            if (isError(answer)) {
                setError(answer.error);
                return undefined;
            }
            setError('');
            await load();
            return answer ?? undefined;
        } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
            return undefined;
        }
    };

    const showLink = (name: string, token: string): void => setShown({ name, link: buildLink(base, token) });

    const rotate = async (share: ShareSummary): Promise<void> => {
        const answer = await run('rotateSecret', { id: share.id });
        if (answer?.token) {
            showLink(share.name, answer.token);
        }
    };

    return (
        <Box sx={{ p: 2, display: 'flex', flexDirection: 'column', gap: 2 }}>
            {error ? <Alert severity="error">{error}</Alert> : null}
            {problems.length ? (
                <Alert severity="warning">
                    <div>
                        {I18n.t(
                            'Some stored shares are broken and are not used. Changes are blocked until this is fixed:',
                        )}
                    </div>
                    {problems.map(p => (
                        <div key={p}>{p}</div>
                    ))}
                </Alert>
            ) : null}
            <Box sx={{ display: 'flex', gap: 1 }}>
                <Button
                    variant="contained"
                    startIcon={<Add />}
                    onClick={() => setEditing(null)}
                >
                    {I18n.t('New share')}
                </Button>
                <IconButton
                    onClick={() => void load()}
                    title={I18n.t('Refresh')}
                >
                    <Refresh />
                </IconButton>
            </Box>

            {shares && shares.length === 0 ? (
                <Typography color="text.secondary">
                    {I18n.t('No shares yet. A share gives a guest a link to some of your states.')}
                </Typography>
            ) : null}
            {shares && shares.length ? (
                <Table size="small">
                    <TableHead>
                        <TableRow>
                            <TableCell>{I18n.t('Name')}</TableCell>
                            <TableCell>{I18n.t('Status')}</TableCell>
                            <TableCell>{I18n.t('Valid until')}</TableCell>
                            <TableCell align="right">{I18n.t('States')}</TableCell>
                            <TableCell align="right">{I18n.t('Login codes')}</TableCell>
                            <TableCell />
                        </TableRow>
                    </TableHead>
                    <TableBody>
                        {shares.map(share => (
                            <TableRow key={share.id}>
                                <TableCell>{share.name}</TableCell>
                                <TableCell>
                                    <Chip
                                        size="small"
                                        color={STATUS_COLOR[share.status]}
                                        label={I18n.t(share.status)}
                                    />
                                </TableCell>
                                <TableCell>{new Date(share.expiresAt).toLocaleString(I18n.getLanguage())}</TableCell>
                                <TableCell align="right">{share.items.length}</TableCell>
                                <TableCell align="right">{share.codes.length}</TableCell>
                                <TableCell
                                    align="right"
                                    sx={{ whiteSpace: 'nowrap' }}
                                >
                                    <IconButton
                                        size="small"
                                        title={I18n.t('Log')}
                                        onClick={() => setLogOf(share)}
                                    >
                                        <History />
                                    </IconButton>
                                    <IconButton
                                        size="small"
                                        title={I18n.t('Edit')}
                                        onClick={() => setEditing(share)}
                                    >
                                        <Edit />
                                    </IconButton>
                                    <IconButton
                                        size="small"
                                        title={share.revoked ? I18n.t('Switch on again') : I18n.t('Switch off')}
                                        onClick={() =>
                                            void run('updateShare', { id: share.id, revoked: !share.revoked })
                                        }
                                    >
                                        {share.revoked ? <Replay /> : <Block />}
                                    </IconButton>
                                    <IconButton
                                        size="small"
                                        title={I18n.t('New link')}
                                        onClick={() =>
                                            setConfirm({
                                                text: I18n.t(
                                                    'The old link of "%s" stops working at once, also for open pages. Make a new link?',
                                                    share.name,
                                                ),
                                                action: () => rotate(share),
                                            })
                                        }
                                    >
                                        <Autorenew />
                                    </IconButton>
                                    <IconButton
                                        size="small"
                                        title={I18n.t('Delete')}
                                        onClick={() =>
                                            setConfirm({
                                                text: I18n.t('Delete "%s" for good?', share.name),
                                                action: async () => {
                                                    await run('deleteShare', { id: share.id });
                                                },
                                            })
                                        }
                                    >
                                        <Delete />
                                    </IconButton>
                                </TableCell>
                            </TableRow>
                        ))}
                    </TableBody>
                </Table>
            ) : null}

            {editing !== undefined ? (
                <ShareDialog
                    ui={ui}
                    instance={instance}
                    share={editing}
                    onClose={() => setEditing(undefined)}
                    onSaved={(share, token) => {
                        setEditing(undefined);
                        void load();
                        if (token) {
                            showLink(share.name, token);
                        }
                    }}
                />
            ) : null}
            {logOf ? (
                <LogDialog
                    ui={ui}
                    instance={instance}
                    share={logOf}
                    onClose={() => setLogOf(null)}
                />
            ) : null}
            {shown ? (
                <LinkDialog
                    name={shown.name}
                    link={shown.link}
                    base={base}
                    onClose={() => setShown(null)}
                />
            ) : null}
            {confirm ? (
                <DialogConfirm
                    text={confirm.text}
                    onClose={ok => {
                        const action = confirm.action;
                        setConfirm(null);
                        if (ok) {
                            void action();
                        }
                    }}
                />
            ) : null}
        </Box>
    );
}
