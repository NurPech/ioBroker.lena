import { useEffect, useState } from 'react';
import type React from 'react';
import {
    Alert,
    Button,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableRow,
    Typography,
} from '@mui/material';
import { I18n } from '@iobroker/gui-components';

import { isError, type ErrorAnswer, type LogAnswer, type ShareSummary } from './api';
import type { UiContext } from './ShareDialog';

interface LogDialogProps {
    ui: UiContext;
    /** The adapter instance, e.g. `lena.0` */
    instance: string;
    share: ShareSummary;
    onClose: () => void;
}

/**
 * Shows what guests did with a share
 */
export default function LogDialog(props: LogDialogProps): React.JSX.Element {
    const { ui, instance, share } = props;
    const [log, setLog] = useState<LogAnswer | null>(null);
    const [error, setError] = useState('');

    useEffect(() => {
        ui.socket
            .sendTo<LogAnswer | ErrorAnswer>(instance, 'getLog', { id: share.id })
            .then(answer => {
                if (isError(answer)) {
                    setError(answer.error);
                } else if (answer && Array.isArray(answer.entries)) {
                    setLog(answer);
                } else {
                    setError(I18n.t('The adapter did not answer. Is the instance running?'));
                }
            })
            .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
    }, [ui.socket, instance, share.id]);

    return (
        <Dialog
            open
            onClose={props.onClose}
            maxWidth="lg"
            fullWidth
        >
            <DialogTitle>{I18n.t('Log of "%s"', share.name)}</DialogTitle>
            <DialogContent>
                {error ? <Alert severity="error">{error}</Alert> : null}
                {log && !log.entries.length ? <Typography>{I18n.t('Nothing logged yet')}</Typography> : null}
                {log && log.entries.length ? (
                    <Table size="small">
                        <TableHead>
                            <TableRow>
                                <TableCell>{I18n.t('Time')}</TableCell>
                                <TableCell>{I18n.t('Event')}</TableCell>
                                <TableCell>{I18n.t('Code')}</TableCell>
                                <TableCell>{I18n.t('State')}</TableCell>
                                <TableCell>{I18n.t('Value')}</TableCell>
                                <TableCell>{I18n.t('Network')}</TableCell>
                            </TableRow>
                        </TableHead>
                        <TableBody>
                            {log.entries.map((entry, i) => (
                                <TableRow key={`${entry.ts}-${i}`}>
                                    <TableCell>{new Date(entry.ts).toLocaleString(I18n.getLanguage())}</TableCell>
                                    <TableCell>{I18n.t(`event_${entry.event}`)}</TableCell>
                                    <TableCell>{entry.code}</TableCell>
                                    <TableCell>{entry.stateId}</TableCell>
                                    <TableCell>{entry.value}</TableCell>
                                    <TableCell>{entry.ip}</TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                ) : null}
                {log ? (
                    <Typography
                        color="text.secondary"
                        sx={{ mt: 2 }}
                    >
                        {I18n.t('Requests with a wrong link (all shares, last 30 days): %s', log.badLinks)}
                    </Typography>
                ) : null}
            </DialogContent>
            <DialogActions>
                <Button
                    variant="contained"
                    onClick={props.onClose}
                >
                    {I18n.t('Close')}
                </Button>
            </DialogActions>
        </Dialog>
    );
}
