import { useState } from 'react';
import type React from 'react';
import {
    Alert,
    Box,
    Button,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    TextField,
    Typography,
} from '@mui/material';
import { QRCodeSVG } from 'qrcode.react';
import { copy, I18n } from '@iobroker/gui-components';

import { isInsecure } from './api';

interface LinkDialogProps {
    /** Name of the share */
    name: string;
    /** The complete link */
    link: string;
    /** Address of the web instance, to warn about http */
    base: string;
    onClose: () => void;
}

/**
 * Shows the link of a share. The secret exists only in this dialog: the adapter keeps just a hash of it.
 */
export default function LinkDialog(props: LinkDialogProps): React.JSX.Element {
    const [copied, setCopied] = useState(false);

    // Works on http too, where navigator.clipboard does not exist
    const copyLink = (): void => setCopied(copy(props.link));

    return (
        <Dialog
            open
            onClose={props.onClose}
            maxWidth="sm"
            fullWidth
        >
            <DialogTitle>{I18n.t('Link of "%s"', props.name)}</DialogTitle>
            <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                <Alert severity="warning">{I18n.t('The link is shown only once. Copy it now.')}</Alert>
                {isInsecure(props.base) ? (
                    <Alert severity="info">
                        {I18n.t(
                            'This address uses http. Everybody on the way can read the link. HTTPS is recommended.',
                        )}
                    </Alert>
                ) : null}
                <Box sx={{ alignSelf: 'center', background: '#fff', p: 2, borderRadius: 1 }}>
                    <QRCodeSVG
                        value={props.link}
                        size={220}
                        marginSize={0}
                    />
                </Box>
                <TextField
                    variant="outlined"
                    size="small"
                    fullWidth
                    value={props.link}
                    slotProps={{ input: { readOnly: true } }}
                    onFocus={e => e.target.select()}
                />
                {copied ? <Typography color="success">{I18n.t('Copied')}</Typography> : null}
            </DialogContent>
            <DialogActions>
                <Button onClick={copyLink}>{I18n.t('Copy link')}</Button>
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
