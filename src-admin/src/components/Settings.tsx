import type React from 'react';
import { Box, TextField } from '@mui/material';
import { I18n } from '@iobroker/gui-components';

interface SettingsProps {
    /** The configuration of the adapter instance (native part of the instance object) */
    native: Record<string, any>;
    /** Changes one value of the configuration */
    onChange: (attr: string, value: any) => void;
}

/**
 * The settings of the adapter.
 * The labels are translated in i18n/*.json.
 */
export default function Settings(props: SettingsProps): React.JSX.Element {
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 2, p: 2 }}>
            <TextField
                variant="standard"
                label={I18n.t('webInstance')}
                helperText={I18n.t('webInstanceHelp')}
                type="text"
                value={props.native.webInstance ?? ''}
                onChange={e => props.onChange('webInstance', e.target.value)}
            />
        </Box>
    );
}
