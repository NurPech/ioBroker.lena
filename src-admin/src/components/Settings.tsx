import { useState } from 'react';
import type React from 'react';
import { Box, Tab, Tabs, TextField } from '@mui/material';
import { I18n } from '@iobroker/gui-components';

import Log from './Log';
import Shares from './Shares';
import type { UiContext } from './ShareDialog';

interface SettingsProps {
    /** The configuration of the adapter instance (native part of the instance object) */
    native: Record<string, any>;
    /** Changes one value of the configuration */
    onChange: (attr: string, value: any) => void;
    /** Connection and theme for the shares */
    ui: UiContext;
    /** This instance, e.g. `lena.0` */
    instance: string;
}

/**
 * The settings of the adapter.
 * The labels are translated in i18n/*.json.
 */
export default function Settings(props: SettingsProps): React.JSX.Element {
    const [tab, setTab] = useState<'shares' | 'log' | 'settings'>('shares');
    const [logShare, setLogShare] = useState('');
    return (
        <Box>
            <Tabs
                value={tab}
                onChange={(_e, value: 'shares' | 'log' | 'settings') => {
                    setLogShare('');
                    setTab(value);
                }}
            >
                <Tab
                    value="shares"
                    label={I18n.t('Shares')}
                />
                <Tab
                    value="log"
                    label={I18n.t('Log')}
                />
                <Tab
                    value="settings"
                    label={I18n.t('Settings')}
                />
            </Tabs>
            {tab === 'log' ? (
                <Log
                    ui={props.ui}
                    instance={props.instance}
                    shareId={logShare}
                />
            ) : tab === 'shares' ? (
                <Shares
                    ui={props.ui}
                    instance={props.instance}
                    webInstance={props.native.webInstance ?? ''}
                    publicUrl={props.native.publicUrl ?? ''}
                    onShowLog={shareId => {
                        setLogShare(shareId);
                        setTab('log');
                    }}
                />
            ) : (
                <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 2, p: 2 }}>
                    <TextField
                        variant="standard"
                        label={I18n.t('webInstance')}
                        helperText={I18n.t('webInstanceHelp')}
                        type="text"
                        value={props.native.webInstance ?? ''}
                        onChange={e => props.onChange('webInstance', e.target.value)}
                    />
                    <TextField
                        variant="standard"
                        label={I18n.t('publicUrl')}
                        helperText={I18n.t('publicUrlHelp')}
                        type="text"
                        fullWidth
                        value={props.native.publicUrl ?? ''}
                        onChange={e => props.onChange('publicUrl', e.target.value)}
                    />
                    <TextField
                        variant="standard"
                        label={I18n.t('trustedProxies')}
                        helperText={I18n.t('trustedProxiesHelp')}
                        type="text"
                        fullWidth
                        value={props.native.trustedProxies ?? ''}
                        onChange={e => props.onChange('trustedProxies', e.target.value)}
                    />
                </Box>
            )}
        </Box>
    );
}
