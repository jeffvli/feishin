import { openModal } from '@mantine/modals';
import { FormEvent, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { generatePath, useLocation, useNavigate, useSearchParams } from 'react-router';

import { ProfileAvatarModal, readProfileAvatar } from './profile-avatar-modal';
import styles from './top-bar.module.css';

import cielAvatar from '/@/renderer/assets/ciel-avatar.png';
import { ServerList } from '/@/renderer/features/servers/components/server-list';
import { openSettingsModal } from '/@/renderer/features/settings/utils/open-settings-modal';
import { useScanStatus } from '/@/renderer/features/shared/hooks/use-scan-status';
import { openReleaseNotesModal } from '/@/renderer/release-notes-modal';
import { AppRoute } from '/@/renderer/router/routes';
import {
    useAuthStoreActions,
    useCommandPalette,
    useCurrentServer,
    useLatestVersion,
} from '/@/renderer/store';
import { ActionIcon } from '/@/shared/components/action-icon/action-icon';
import { DropdownMenu } from '/@/shared/components/dropdown-menu/dropdown-menu';
import { Icon } from '/@/shared/components/icon/icon';
import { toast } from '/@/shared/components/toast/toast';
import { Tooltip } from '/@/shared/components/tooltip/tooltip';
import { useDisclosure } from '/@/shared/hooks/use-disclosure';
import { LibraryItem } from '/@/shared/types/domain-types';

export const TopBar = () => {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const location = useLocation();
    const [searchParams] = useSearchParams();
    const { open: openCommandPalette } = useCommandPalette();
    const currentServer = useCurrentServer();
    const { logout } = useAuthStoreActions();
    const { currentVersion, isUpdateAvailable, latestVersion } = useLatestVersion();
    const { isScanning } = useScanStatus();
    const [avatar, setAvatar] = useState(readProfileAvatar);
    const [profileOpen, profileHandlers] = useDisclosure(false);

    const urlQuery = searchParams.get('query') || '';
    const [query, setQuery] = useState(urlQuery);

    useEffect(() => {
        if (location.pathname.startsWith('/search')) {
            setQuery(urlQuery);
        }
    }, [location.pathname, urlQuery]);

    const handleSubmitSearch = (e: FormEvent) => {
        e.preventDefault();
        const trimmed = query.trim();
        if (!trimmed) {
            openCommandPalette();
            return;
        }
        navigate({
            pathname: generatePath(AppRoute.SEARCH, { itemType: LibraryItem.SONG }),
            search: `?query=${encodeURIComponent(trimmed)}`,
        });
    };

    const handleClearSearch = () => {
        setQuery('');
        if (location.pathname.startsWith('/search')) {
            navigate({
                pathname: generatePath(AppRoute.SEARCH, { itemType: LibraryItem.SONG }),
                search: '',
            });
        }
    };

    const handleOpenServers = () => {
        openModal({
            children: <ServerList />,
            title: t('page.appMenu.manageServers'),
        });
    };

    const handleNotificationClick = () => {
        if (isUpdateAvailable && latestVersion) {
            openReleaseNotesModal(
                t('common.newVersion', { version: latestVersion || currentVersion }) as string,
            );
            return;
        }
        if (isScanning) {
            toast.info({
                message: t('common.scanning', { defaultValue: 'Escaneando biblioteca...' }),
                title: currentServer?.name || 'Navidrome',
            });
        }
    };

    const hasRealNotification = isUpdateAvailable || isScanning;

    return (
        <header className={styles.topBar}>
            <form className={styles.searchForm} onSubmit={handleSubmitSearch} role="search">
                <div className={styles.searchBox}>
                    <Icon className={styles.searchIcon} icon="search" size="md" />
                    <input
                        aria-label={t('page.topBar.searchPlaceholder')}
                        className={styles.searchInput}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder={t('page.topBar.searchPlaceholder')}
                        type="search"
                        value={query}
                    />
                    <div className={styles.searchAction}>
                        {query ? (
                            <ActionIcon
                                aria-label={t('common.clear')}
                                icon="x"
                                iconProps={{ size: 'sm' }}
                                onClick={handleClearSearch}
                                size="xs"
                                variant="transparent"
                            />
                        ) : (
                            <ActionIcon
                                aria-label={t('page.appMenu.commandPalette')}
                                icon="keyboard"
                                iconProps={{ size: 'sm' }}
                                onClick={openCommandPalette}
                                size="xs"
                                tooltip={{
                                    label: t('page.appMenu.commandPalette'),
                                    openDelay: 300,
                                }}
                                variant="transparent"
                            />
                        )}
                    </div>
                </div>
            </form>

            <div className={styles.rightActions}>
                {hasRealNotification && (
                    <div style={{ position: 'relative' }}>
                        <ActionIcon
                            aria-label={t('page.topBar.notifications')}
                            className={styles.iconButton}
                            icon="bell"
                            iconProps={{
                                animate: isScanning ? 'pulse' : undefined,
                                size: 'md',
                            }}
                            onClick={handleNotificationClick}
                            size="lg"
                            tooltip={{
                                label: isScanning
                                    ? t('common.scanning', {
                                          defaultValue: 'Escaneando biblioteca...',
                                      })
                                    : t('common.newVersion', { version: latestVersion }),
                                openDelay: 250,
                            }}
                            variant="subtle"
                        />
                        <span className={styles.notificationDot} />
                    </div>
                )}

                <ActionIcon
                    aria-label={t('page.sidebar.settings')}
                    className={styles.iconButton}
                    icon="settings2"
                    iconProps={{ size: 'md' }}
                    onClick={() => openSettingsModal()}
                    size="lg"
                    tooltip={{ label: t('page.sidebar.settings'), openDelay: 250 }}
                    variant="subtle"
                />

                <DropdownMenu position="bottom-end">
                    <DropdownMenu.Target>
                        <Tooltip label={t('page.topBar.account')} openDelay={250}>
                            <button
                                aria-label={t('page.topBar.account')}
                                className={styles.avatarButton}
                                type="button"
                            >
                                <img
                                    alt={currentServer?.username || 'CIEL'}
                                    className={styles.avatarImage}
                                    src={avatar ?? cielAvatar}
                                />
                            </button>
                        </Tooltip>
                    </DropdownMenu.Target>
                    <DropdownMenu.Dropdown>
                        <div className={styles.accountHeader}>
                            <div className={styles.accountName}>
                                {currentServer?.username || 'CIEL Manas'}
                            </div>
                            <div className={styles.accountServer}>
                                {currentServer?.name || 'Navidrome'} -{' '}
                                {currentServer?.url || 'http://127.0.0.1:4533'}
                            </div>
                        </div>
                        <DropdownMenu.Divider />
                        <DropdownMenu.Item
                            leftSection={<Icon icon="user" />}
                            onClick={profileHandlers.open}
                        >
                            {t('page.topBar.profile')}
                        </DropdownMenu.Item>
                        <DropdownMenu.Item
                            leftSection={<Icon icon="server" />}
                            onClick={handleOpenServers}
                        >
                            {t('page.appMenu.manageServers')}
                        </DropdownMenu.Item>
                        <DropdownMenu.Item
                            leftSection={<Icon icon="settings" />}
                            onClick={() => openSettingsModal()}
                        >
                            {t('page.appMenu.settings')}
                        </DropdownMenu.Item>
                        {currentServer && (
                            <>
                                <DropdownMenu.Divider />
                                <DropdownMenu.Item
                                    leftSection={<Icon icon="signOut" />}
                                    onClick={() => logout()}
                                >
                                    {t('page.appMenu.logout', { defaultValue: 'Cerrar sesión' })}
                                </DropdownMenu.Item>
                            </>
                        )}
                    </DropdownMenu.Dropdown>
                </DropdownMenu>
            </div>
            <ProfileAvatarModal
                avatar={avatar}
                handlers={profileHandlers}
                onChange={setAvatar}
                opened={profileOpen}
            />
        </header>
    );
};
