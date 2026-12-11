import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import styles from './ciel-brand-logo.module.css';

import { useScanStatus } from '/@/renderer/features/shared/hooks/use-scan-status';
import { AppMenu } from '/@/renderer/features/titlebar/components/app-menu';
import { AppRoute } from '/@/renderer/router/routes';
import { ActionIcon } from '/@/shared/components/action-icon/action-icon';
import { DropdownMenu } from '/@/shared/components/dropdown-menu/dropdown-menu';

export const CielEqualizerMark = ({ size = 44 }: { size?: number }) => {
    return (
        <svg
            aria-hidden="true"
            fill="none"
            height={size}
            viewBox="0 0 48 48"
            width={size}
            xmlns="http://www.w3.org/2000/svg"
        >
            <defs>
                <linearGradient id="cielEqGradient" x1="4" x2="44" y1="8" y2="40">
                    <stop offset="0%" stopColor="#8ec9ea" />
                    <stop offset="100%" stopColor="#4c9dcb" />
                </linearGradient>
            </defs>
            <circle
                cx="24"
                cy="24"
                fill="rgb(13 20 44 / 72%)"
                r="22"
                stroke="url(#cielEqGradient)"
                strokeOpacity="0.35"
                strokeWidth="1.2"
            />
            <rect fill="url(#cielEqGradient)" height="10" rx="2.2" width="4.4" x="9.5" y="19" />
            <rect fill="url(#cielEqGradient)" height="18" rx="2.2" width="4.4" x="15.7" y="15" />
            <rect fill="url(#cielEqGradient)" height="26" rx="2.2" width="4.4" x="21.8" y="11" />
            <rect fill="url(#cielEqGradient)" height="18" rx="2.2" width="4.4" x="27.9" y="15" />
            <rect fill="url(#cielEqGradient)" height="10" rx="2.2" width="4.4" x="34.1" y="19" />
        </svg>
    );
};

export const CielBrandLogo = () => {
    const { t } = useTranslation();
    const { isScanning } = useScanStatus();

    return (
        <div className={styles.container}>
            <Link aria-label="CIEL Manas Music" className={styles.brandLink} to={AppRoute.HOME}>
                <div className={styles.orbWrapper}>
                    <div className={styles.orbGlow} />
                    <CielEqualizerMark size={44} />
                </div>
                <div className={styles.textStack}>
                    <span className={styles.title}>CIEL</span>
                    <span className={styles.subtitle}>Manas Music</span>
                    <svg
                        aria-hidden="true"
                        className={styles.underlineSwoosh}
                        fill="none"
                        viewBox="0 0 96 6"
                        xmlns="http://www.w3.org/2000/svg"
                    >
                        <defs>
                            <linearGradient id="cielSwooshGrad" x1="0" x2="96" y1="3" y2="3">
                                <stop offset="0%" stopColor="#8ec9ea" stopOpacity="0.2" />
                                <stop offset="45%" stopColor="#4c9dcb" stopOpacity="0.95" />
                                <stop offset="100%" stopColor="#8ec9ea" stopOpacity="0.2" />
                            </linearGradient>
                        </defs>
                        <path
                            d="M2 4C28 1 64 1 94 3.5"
                            stroke="url(#cielSwooshGrad)"
                            strokeLinecap="round"
                            strokeWidth="1.8"
                        />
                    </svg>
                </div>
            </Link>
            <DropdownMenu position="bottom-end">
                <DropdownMenu.Target>
                    <ActionIcon
                        aria-label={t('common.menu')}
                        className={styles.menuButton}
                        icon={isScanning ? 'spinner' : 'menu'}
                        iconProps={{
                            animate: isScanning ? 'spin' : undefined,
                            size: 'md',
                        }}
                        size="md"
                        tooltip={{ label: t('common.menu'), openDelay: 300 }}
                        variant="subtle"
                    />
                </DropdownMenu.Target>
                <DropdownMenu.Dropdown>
                    <AppMenu />
                </DropdownMenu.Dropdown>
            </DropdownMenu>
        </div>
    );
};
