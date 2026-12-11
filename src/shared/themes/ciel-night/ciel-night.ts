import cielNightOverridesCss from './ciel_night_overrides.css?inline';

import { AppThemeConfiguration } from '/@/shared/themes/app-theme-types';

export const cielNight: AppThemeConfiguration = {
    app: {
        'content-max-width': '1800px',
        'overlay-header':
            'linear-gradient(transparent 0%, rgb(8 13 24 / 92%) 100%), var(--theme-background-noise)',
        'overlay-subheader':
            'linear-gradient(180deg, rgb(8 13 24 / 18%) 0%, var(--theme-colors-background) 100%), var(--theme-background-noise)',
        'scrollbar-handle-active-background': 'rgba(76, 157, 203, 55%)',
        'scrollbar-handle-background': 'rgba(148, 163, 184, 22%)',
        'scrollbar-handle-border-radius': '9999px',
        'scrollbar-handle-hover-background': 'rgba(76, 157, 203, 40%)',
        'scrollbar-size': '8px',
    },
    colors: {
        background: 'rgb(8, 13, 24)',
        'background-alternate': 'rgb(17, 27, 43)',
        black: 'rgb(3, 7, 14)',
        foreground: 'rgb(231, 237, 245)',
        'foreground-muted': 'rgb(154, 168, 186)',
        primary: 'rgb(76, 157, 203)',
        'state-error': 'rgb(220, 96, 96)',
        'state-info': 'rgb(76, 157, 203)',
        'state-success': 'rgb(72, 168, 132)',
        'state-warning': 'rgb(214, 168, 92)',
        surface: 'rgb(17, 27, 43)',
        'surface-foreground': 'rgb(231, 237, 245)',
        white: 'rgb(255, 255, 255)',
    },
    mantineOverride: {
        defaultRadius: 'md',
        primaryShade: { dark: 5, light: 5 },
    },
    mode: 'dark',
    stylesheets: [cielNightOverridesCss],
};
