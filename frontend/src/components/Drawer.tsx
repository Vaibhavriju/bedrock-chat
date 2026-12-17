import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { BaseProps } from '../@types/common';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import useDrawer from '../hooks/useDrawer';
import ButtonIcon from './ButtonIcon';
import {
  PiArrowRight,
  PiChartLine,
  PiChat,
  PiChatCenteredDotsDuotone,
  PiCheck,
  PiCompass,
  PiListBullets,
  PiMagnifyingGlass,
  PiPlus,
  PiPencilLine,
  PiPlugs,
  PiPresentationChart,
  PiRobot,
  PiTrash,
  PiX,
} from 'react-icons/pi';
import LazyOutputText from './LazyOutputText';
import { ConversationMeta } from '../@types/conversation';
import { BotListItem } from '../@types/bot';
import { Dialog } from '@headlessui/react';
import { useChatNavigation } from '../hooks/useChat';
import { useTranslation } from 'react-i18next';
import Menu from './Menu';
import DrawerItem from './DrawerItem';
import ExpandableDrawerGroup from './ExpandableDrawerGroup';
import { usePageLabel } from '../routes';
import Button from './Button';
import Skeleton from './Skeleton';
import { isPinnedBot } from '../utils/BotUtils';
import IconPinnedBot from './IconPinnedBot';
import useGlobalConfig from '../hooks/useGlobalConfig';

type Props = BaseProps & {
  isAdmin: boolean;
  conversations?: ConversationMeta[];
  pinnedBots?: BotListItem[];
  starredBots?: BotListItem[];
  recentlyUsedUnstarredBots?: BotListItem[];
  updateConversationTitle: (
    conversationId: string,
    title: string
  ) => Promise<void>;
  onSignOut: () => void;
  onShowUsage?: () => void;
  onDeleteConversation: (conversation: ConversationMeta) => void;
  onClearConversations: () => void;
  onSelectLanguage: () => void;
  onClickDrawerOptions: () => void;
};

type ItemProps = BaseProps & {
  label: string;
  conversationId: string;
  generatedTitle?: boolean;
  updateTitle: (conversationId: string, title: string) => Promise<void>;
  onClick: () => void;
  onDelete: () => void;
};

const Item: React.FC<ItemProps> = (props) => {
  const { pathname } = useLocation();
  const { conversationId: pathParam } = useParams();
  const { conversationId } = useChatNavigation();
  const [tempLabel, setTempLabel] = useState('');
  const [editing, setEditing] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);

  const active = useMemo<boolean>(() => {
    return (
      pathParam === props.conversationId ||
      ((pathname === '/' || pathname.startsWith('/bot/')) &&
        conversationId == props.conversationId)
    );
  }, [conversationId, pathParam, pathname, props.conversationId]);

  const onClickEdit = useCallback(() => {
    setEditing(true);
    setTempLabel(props.label);
  }, [props.label]);

  const onClickUpdate = useCallback(() => {
    props.updateTitle(props.conversationId, tempLabel).then(() => {
      setEditing(false);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tempLabel, props.conversationId, props.updateTitle]);

  const onClickDelete = useCallback(() => {
    props.onDelete();
  }, [props]);

  useLayoutEffect(() => {
    if (editing) {
      inputRef.current?.focus();
    }
  }, [editing]);

  useLayoutEffect(() => {
    if (editing) {
      const listener = (e: DocumentEventMap['keypress']) => {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();

          // dispatch 処理の中で Title の更新を行う（同期を取るため）
          setTempLabel((newLabel) => {
            props.updateTitle(props.conversationId, newLabel).then(() => {
              setEditing(false);
            });
            return newLabel;
          });
        }
      };
      inputRef.current?.addEventListener('keypress', listener);

      inputRef.current?.focus();

      return () => {
        // eslint-disable-next-line react-hooks/exhaustive-deps
        inputRef.current?.removeEventListener('keypress', listener);
      };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);

  return (
    <DrawerItem
      isActive={active}
      isEditing={editing}
      to={`/${props.conversationId}`}
      onClick={props.onClick}
      icon={<PiChat />}
      labelComponent={
        <>
          {editing ? (
            <input
              ref={inputRef}
              type="text"
              aria-label="Conversation title"
              className="w-full bg-transparent"
              value={tempLabel}
              onChange={(e) => {
                setTempLabel(e.target.value);
              }}
            />
          ) : (
            <>
              {props.generatedTitle ? (
                <LazyOutputText text={props.label} />
              ) : (
                <>{props.label}</>
              )}
            </>
          )}
        </>
      }
      actionComponent={
        <>
          {active && !editing && (
            <>
              <ButtonIcon
                label="Rename conversation"
                className="text-base"
                onClick={onClickEdit}>
                <PiPencilLine />
              </ButtonIcon>

              <ButtonIcon
                label="Delete conversation"
                className="text-base"
                onClick={onClickDelete}>
                <PiTrash />
              </ButtonIcon>
            </>
          )}
          {editing && (
            <>
              <ButtonIcon
                label="Save conversation title"
                className="text-base"
                onClick={onClickUpdate}>
                <PiCheck />
              </ButtonIcon>

              <ButtonIcon
                label="Cancel rename"
                className="text-base"
                onClick={() => {
                  setEditing(false);
                }}>
                <PiX />
              </ButtonIcon>
            </>
          )}
        </>
      }
    />
  );
};

const Drawer: React.FC<Props> = (props) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { getPageLabel } = usePageLabel();
  const { opened, close: closeDrawer, drawerOptions } = useDrawer();
  const { conversations, pinnedBots, starredBots, recentlyUsedUnstarredBots } =
    props;

  const location = useLocation();

  const [prevConversations, setPrevConversations] =
    useState<typeof conversations>();
  const [generateTitleIndex, setGenerateTitleIndex] = useState(-1);

  const { newChat, conversationId } = useChatNavigation();
  const { botId } = useParams();
  const { getGlobalConfig } = useGlobalConfig();
  const { data: globalConfig } = getGlobalConfig();
  const logoSrc = globalConfig?.logoPath ?? '';

  useEffect(() => {
    setPrevConversations(conversations);
  }, [conversations]);

  useEffect(() => {
    // 新規チャットの場合はTitleをLazy表示にする
    if (!conversations || !prevConversations) {
      return;
    }
    if (conversations.length > prevConversations?.length) {
      setGenerateTitleIndex(
        conversations?.findIndex(
          (c) =>
            (prevConversations?.findIndex((pc) => c.id === pc.id) ?? -1) < 0
        ) ?? -1
      );
    }
  }, [conversations, prevConversations]);

  const onClickNewChat = useCallback(() => {
    newChat();
    closeSmallDrawer();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onClickNewBotChat = useCallback(
    () => {
      newChat();
      closeSmallDrawer();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const closeSmallDrawer = useCallback(() => {
    closeDrawer();
  }, [closeDrawer]);

  const onClickLogo = useCallback(() => {
    newChat();
    navigate('/');
    closeSmallDrawer();
  }, [newChat, navigate, closeSmallDrawer]);

  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 1024px)');
    const onResize = () => {
      if (desktop.matches) {
        closeDrawer();
      }
    };
    onResize();
    desktop.addEventListener('change', onResize);
    return () => desktop.removeEventListener('change', onResize);
  }, [closeDrawer]);

  const isAdminPanel = useMemo(() => {
    return location.pathname.startsWith('/admin');
  }, [location.pathname]);

  const sidebar = (
    <nav
      aria-label="Workspace navigation"
      className="flex size-full min-h-0 flex-col text-sm">
      <button
        type="button"
        onClick={onClickLogo}
        className="flex shrink-0 items-center gap-3 px-5 pt-5 pb-4 text-left"
        aria-label="BatteryPool AI home">
        {logoSrc ? (
          <img src={logoSrc} alt="" className="h-9 max-w-20 object-contain" />
        ) : (
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-aws-sea-blue-light font-bold text-white">
            BP
          </span>
        )}
        <span className="text-base font-semibold tracking-tight">
          BatteryPool AI
        </span>
      </button>
      {!isAdminPanel && (
        <div className="shrink-0 space-y-2 px-3 pb-3">
          {drawerOptions.show.newChat && (
            <DrawerItem
              className="m-0 bg-aws-sea-blue-light font-medium text-white hover:bg-aws-sea-blue-hover-light dark:hover:bg-aws-sea-blue-hover-light"
              icon={<PiPlus />}
              to="/"
              onClick={onClickNewChat}
              labelComponent={t('button.newChat')}
            />
          )}
          {drawerOptions.show.conversationHistory && (
            <DrawerItem
              className="m-0 border border-gray/20 bg-white dark:bg-aws-paper-dark"
              isActive={location.pathname === '/conversations'}
              icon={<PiMagnifyingGlass />}
              to="/conversations?search=1"
              labelComponent="Search chats"
              onClick={closeSmallDrawer}
            />
          )}
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-1 pb-3">
        {!isAdminPanel && (
          <>
            {drawerOptions.show.conversationHistory && (
              <ExpandableDrawerGroup
                label={t('app.conversationHistory')}
                className="mt-1">
                {conversations === undefined && (
                  <div className="flex flex-col gap-2 p-2">
                    <Skeleton className="h-10 w-full bg-aws-sea-blue-light/50 dark:bg-aws-sea-blue-dark/50" />
                    <Skeleton className="h-10 w-full bg-aws-sea-blue-light/50 dark:bg-aws-sea-blue-dark/50" />
                    <Skeleton className="h-10 w-full bg-aws-sea-blue-light/50 dark:bg-aws-sea-blue-dark/50" />
                    <Skeleton className="h-10 w-full bg-aws-sea-blue-light/50 dark:bg-aws-sea-blue-dark/50" />
                    <Skeleton className="h-10 w-full bg-aws-sea-blue-light/50 dark:bg-aws-sea-blue-dark/50" />
                  </div>
                )}
                {conversations
                  ?.slice(0, drawerOptions.displayCount.conversationHistory)
                  .map((conversation, idx) => (
                    <Item
                      key={conversation.id}
                      className="grow"
                      label={conversation.title}
                      conversationId={conversation.id}
                      generatedTitle={idx === generateTitleIndex}
                      updateTitle={props.updateConversationTitle}
                      onClick={closeSmallDrawer}
                      onDelete={() => props.onDeleteConversation(conversation)}
                    />
                  ))}

                {conversations?.length === 0 && (
                  <p className="px-4 py-2 text-xs opacity-70">
                    Your chats will appear here.
                  </p>
                )}
                {conversations &&
                  conversations.length >
                    drawerOptions.displayCount.conversationHistory && (
                    <Button
                      text
                      rightIcon={<PiArrowRight />}
                      className="w-full"
                      onClick={() => {
                        navigate('/conversations');
                        closeSmallDrawer();
                      }}>
                      {t('bot.button.viewAll')}
                    </Button>
                  )}
              </ExpandableDrawerGroup>
            )}
            {(drawerOptions.show.myBots || drawerOptions.show.discoverBots) && (
              <div className="mx-3 mt-4 border-t border-gray/20 pt-3 pl-1 text-xs font-semibold text-dark-gray dark:text-light-gray">
                Bots
              </div>
            )}
            {drawerOptions.show.myBots && (
              <DrawerItem
                isActive={location.pathname === '/bot/my'}
                icon={<PiListBullets />}
                to="/bot/my"
                labelComponent={getPageLabel('/bot/my')}
                onClick={closeSmallDrawer}
              />
            )}
            {drawerOptions.show.discoverBots && (
              <DrawerItem
                isActive={location.pathname === '/bot/discover'}
                icon={<PiCompass />}
                to="/bot/discover"
                labelComponent={getPageLabel('/bot/discover')}
                onClick={closeSmallDrawer}
              />
            )}

            {drawerOptions.show.pinnedBots &&
            pinnedBots?.filter((bot) => bot.available).length ? (
              <ExpandableDrawerGroup
                label={t('app.pinnedBots')}
                className="mt-2">
                {pinnedBots
                  .filter((bot) => bot.available)
                  .map((bot) => (
                    <DrawerItem
                      key={bot.id}
                      isActive={botId === bot.id && !conversationId}
                      to={`/bot/${bot.id}`}
                      icon={<IconPinnedBot showAlways />}
                      labelComponent={bot.title}
                      onClick={onClickNewBotChat}
                    />
                  ))}
              </ExpandableDrawerGroup>
            ) : null}

            {drawerOptions.show.starredBots && starredBots?.length ? (
              <ExpandableDrawerGroup
                label={t('app.starredBots')}
                className="mt-2">
                {starredBots
                  ?.slice(0, drawerOptions.displayCount.starredBots)
                  .map((bot) => (
                    <DrawerItem
                      key={bot.id}
                      isActive={botId === bot.id && !conversationId}
                      to={`/bot/${bot.id}`}
                      icon={
                        isPinnedBot(bot.sharedStatus) ? (
                          <IconPinnedBot showAlways />
                        ) : (
                          <PiRobot />
                        )
                      }
                      labelComponent={bot.title}
                      onClick={onClickNewBotChat}
                    />
                  ))}

                {starredBots.length >
                  drawerOptions.displayCount.starredBots && (
                  <Button
                    text
                    rightIcon={<PiArrowRight />}
                    className="w-full"
                    onClick={() => {
                      navigate('/bot/starred');
                      closeSmallDrawer();
                    }}>
                    {t('bot.button.viewAll')}
                  </Button>
                )}
              </ExpandableDrawerGroup>
            ) : null}

            {drawerOptions.show.recentlyUsedBots &&
            recentlyUsedUnstarredBots?.length ? (
              <ExpandableDrawerGroup
                label={t('app.recentlyUsedBots')}
                className="mt-2">
                {recentlyUsedUnstarredBots
                  ?.slice(0, drawerOptions.displayCount.recentlyUsedBots)
                  .map((bot) => (
                    <DrawerItem
                      key={bot.id}
                      isActive={false}
                      to={`/bot/${bot.id}`}
                      icon={
                        isPinnedBot(bot.sharedStatus) ? (
                          <IconPinnedBot showAlways />
                        ) : (
                          <PiRobot />
                        )
                      }
                      labelComponent={bot.title}
                      onClick={onClickNewBotChat}
                    />
                  ))}

                {recentlyUsedUnstarredBots.length >
                  drawerOptions.displayCount.recentlyUsedBots && (
                  <Button
                    text
                    rightIcon={<PiArrowRight />}
                    className="w-full"
                    onClick={() => {
                      navigate('/bot/recently-used');
                      closeSmallDrawer();
                    }}>
                    {t('bot.button.viewAll')}
                  </Button>
                )}
              </ExpandableDrawerGroup>
            ) : null}
          </>
        )}

        {isAdminPanel && (
          <>
            <div className="px-4 py-3 text-sm font-semibold opacity-60">
              {t('app.adminConsoles')}
            </div>
            <DrawerItem
              isActive={location.pathname === '/admin/limits'}
              icon={<PiChartLine />}
              to="/admin/limits"
              labelComponent="Employee usage & limits"
              onClick={closeSmallDrawer}
            />
            <DrawerItem
              isActive={location.pathname === '/admin/shared-bot-analytics'}
              icon={<PiChartLine />}
              to="/admin/shared-bot-analytics"
              labelComponent={getPageLabel('/admin/shared-bot-analytics')}
              onClick={closeSmallDrawer}
            />
            <DrawerItem
              isActive={location.pathname === '/admin/api-management'}
              icon={<PiPlugs />}
              to="/admin/api-management"
              labelComponent={getPageLabel('/admin/api-management')}
              onClick={closeSmallDrawer}
            />
            <DrawerItem
              isActive={location.pathname === '/admin/models'}
              icon={<PiRobot />}
              to="/admin/models"
              labelComponent="Model catalog"
              onClick={closeSmallDrawer}
            />
          </>
        )}
      </div>
      <div className="relative shrink-0 border-t border-gray/20 px-1 py-2">
        {props.onShowUsage && (
          <button
            type="button"
            className="mx-2 flex w-[calc(100%-1rem)] items-center gap-2 rounded-lg px-3 py-2 text-left hover:bg-aws-sea-blue-light/10"
            onClick={() => {
              closeSmallDrawer();
              props.onShowUsage?.();
            }}>
            <PiChartLine aria-hidden="true" />
            Your usage
          </button>
        )}
        {props.isAdmin && !isAdminPanel && (
          <DrawerItem
            isActive={false}
            icon={<PiPresentationChart />}
            to="/admin/limits"
            labelComponent={t('app.adminConsoles')}
            onClick={closeSmallDrawer}
          />
        )}
        {isAdminPanel && (
          <DrawerItem
            isActive={false}
            icon={<PiChatCenteredDotsDuotone />}
            to="/"
            labelComponent={t('app.backChat')}
            onClick={closeSmallDrawer}
          />
        )}
        <Menu
          className="mx-2 flex h-10 w-[calc(100%-1rem)] justify-start"
          onSignOut={props.onSignOut}
          onSelectLanguage={props.onSelectLanguage}
          onClearConversations={props.onClearConversations}
          onClickDrawerOptions={props.onClickDrawerOptions}
        />
      </div>
    </nav>
  );

  return (
    <>
      <aside className="workspace-sidebar hidden h-full min-h-0 w-68 shrink-0 border-r border-gray/20 bg-[#f6f8fa] text-aws-font-color-light lg:flex dark:bg-aws-ui-color-dark dark:text-aws-font-color-dark">
        {sidebar}
      </aside>
      <Dialog
        open={opened}
        onClose={closeDrawer}
        className="relative z-40 lg:hidden">
        <div className="fixed inset-0 bg-black/40" aria-hidden="true" />
        <Dialog.Panel className="workspace-sidebar fixed inset-y-0 left-0 w-68 max-w-[calc(100vw-3rem)] bg-[#f6f8fa] text-aws-font-color-light shadow-xl dark:bg-aws-ui-color-dark dark:text-aws-font-color-dark">
          <Dialog.Title className="sr-only">Workspace navigation</Dialog.Title>
          {sidebar}
          <ButtonIcon
            label="Close sidebar"
            className="absolute top-2 -right-11 bg-white text-aws-font-color-light dark:bg-aws-ui-color-dark"
            onClick={closeDrawer}>
            <PiX />
          </ButtonIcon>
        </Dialog.Panel>
      </Dialog>
    </>
  );
};

export default Drawer;
