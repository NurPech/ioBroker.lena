import { useEffect, useState } from 'react';
import type React from 'react';
import { MenuItem, TextField } from '@mui/material';
import { I18n } from '@iobroker/gui-components';

import type { UiContext } from './ShareDialog';

interface WebInstanceSelectProps {
    ui: UiContext;
    /** `web.0`, or `*` for all web instances */
    value: string;
    onChange: (value: string) => void;
}

/**
 * Chooses the web instance that serves LENA from the ones that exist
 */
export default function WebInstanceSelect(props: WebInstanceSelectProps): React.JSX.Element {
    const { socket } = props.ui;
    const [instances, setInstances] = useState<string[]>([]);

    useEffect(() => {
        socket
            .getObjectViewSystem('instance', 'system.adapter.web.', 'system.adapter.web.\u9999')
            .then(objects =>
                setInstances(
                    Object.keys(objects)
                        .map(id => id.substring('system.adapter.'.length))
                        .sort(),
                ),
            )
            // without the list, the configured value stays selectable
            .catch((e: unknown) => console.warn(`Cannot read the web instances: ${String(e)}`));
    }, [socket]);

    // an instance that was deleted stays visible, so it is not changed without the user seeing it
    const options = [...instances];
    if (props.value && props.value !== '*' && !options.includes(props.value)) {
        options.push(props.value);
    }

    return (
        <TextField
            select
            variant="standard"
            label={I18n.t('webInstance')}
            helperText={I18n.t('webInstanceHelp')}
            value={props.value}
            sx={{ minWidth: 300 }}
            onChange={e => props.onChange(e.target.value)}
        >
            <MenuItem value="*">{I18n.t('All web instances')}</MenuItem>
            {options.map(instance => (
                <MenuItem
                    key={instance}
                    value={instance}
                >
                    {instance}
                </MenuItem>
            ))}
        </TextField>
    );
}
