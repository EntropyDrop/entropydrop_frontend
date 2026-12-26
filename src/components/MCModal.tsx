import { getGoogleSignInLocale, type LangData } from '../constants/lang'
import { useSkinDetails } from './mcmodal/useSkinDetails'
import { useCurrentUser } from '../hooks/useCurrentUser'
import { useAuthSession } from '../hooks/useAuthSession'
import { Icon } from '@iconify/react'
import { useCallback, useState, useEffect, useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { motion, AnimatePresence } from 'framer-motion'
import type { GenerationLogItem, SkinModalItem } from '../types/log'
import { MCModalSidebar } from './MCModalSidebar'
import { DerivedSkinDiffButton } from './SkinDiffDialog'
import { MCModalPreview } from './MCModalPreview'
import { SkinPreviewStars } from './SkinPreviewStars'
import { MCModalDropdown } from './MCModalDropdown'
import { Skin2DImg } from './Skin2DImg'
import { SkinAvatarImage } from './SkinAvatarImage'
import { Skin2D, isSlim, convertSkinLayout } from './utils'
import { showError } from '../utils/alert'
import { apiFetch, apiResponseJson } from '../utils/api'
import { extractApiErrorMessage } from '../utils/apiError'
import { drawNormalizedSkinToCanvas } from '../utils/skin64'
import { useLatestRequest } from '../hooks/useLatestRequest'
import { formatDate } from '../utils/date'
import { GoogleSignInButton } from './GoogleSignInButton'
import { LoadingSpinner } from './LoadingPlaceholder'
import { createFigureSource, figureOrigamiPath, figurePrintPath } from '../pages/figure/print/figureSource'
import { getPrintModelForPreviewMode } from '../pages/figure/print/figureModels'
import { getOrigamiModelForPreviewMode } from '../pages/figure/origami/origamiModels'

const RAW_SKIN_PREVIEW = { view: 'front-back' } as const

export interface Collection {
    id: string;
    name: string;
    item_count: number;
    is_public: boolean;
    username?: string;
    user_id?: string | number;
}

export interface CollectionItem {
    id: string;
    name: string;
    type: string;
    log_id: string;
    data: {
        id: string;
        result: string;
    };
}

export interface MCModalProps {
    textureUrl: string
    item: SkinModalItem
    closeModal: () => void
    onEdit?: (textureUrl: string, id: string, isPublic: boolean, name: string) => void
    onAiEdit?: (source: string, id: string, isPublic: boolean) => void
    current: LangData
    onItemSelect?: (logId: string) => void
    embedded?: boolean
}

export function MCModal({ item: initialItem, closeModal: close, textureUrl: initialTextureUrl, onEdit, onAiEdit, current, onItemSelect, embedded }: MCModalProps) {




    const { failedId, item, setItem, textureUrl, setTextureUrl, isLoadingDetails, parentItem, isParentDeleted, isNotFound,
        derivedCount, relatedCollectionsCount, setRelatedCollectionsCount, loadDetails } = useSkinDetails(initialItem, initialTextureUrl);
    const handleEditImage = (src?: string) => {
        close();
        if (onAiEdit && src) {
            onAiEdit(src, item.id, item.is_public === true);
        }
    };

    const [mode, setModeState] = useState<'voxel' | 'plane' | 'cute'>(() => {
        try {
            const saved = localStorage.getItem('mcmodal_mode');
            if (saved === 'voxel' || saved === 'plane' || saved === 'cute') {
                return saved;
            }
        } catch (e) {
            console.error(e);
        }
        return 'cute';
    });
    const setMode = useCallback((m: 'voxel' | 'plane' | 'cute') => {
        setModeState(m);
        try {
            localStorage.setItem('mcmodal_mode', m);
        } catch (e) {
            console.error(e);
        }
    }, []);

    const figureSource = createFigureSource(item);
    const printHref = figurePrintPath(figureSource, getPrintModelForPreviewMode(mode));
    const origamiHref = figureOrigamiPath(figureSource, getOrigamiModelForPreviewMode(mode));

    const [action, setActionState] = useState<'idle' | 'walk' | 'dance'>(() => {
        try {
            const saved = localStorage.getItem('mcmodal_action');
            if (saved === 'idle' || saved === 'walk' || saved === 'dance') {
                return saved;
            }
            if (saved === 'walking') {
                return 'walk';
            }
        } catch (e) {
            console.error(e);
        }
        return 'walk';
    });
    const setAction = useCallback((a: 'idle' | 'walk' | 'dance') => {
        setActionState(a);
        try {
            localStorage.setItem('mcmodal_action', a);
        } catch (e) {
            console.error(e);
        }
    }, []);

    const [fbxUrl, setFbxUrlState] = useState<string>(() => {
        try {
            const saved = localStorage.getItem('mcmodal_fbx_url');
            if (saved) return saved;
        } catch (e) {
            console.error(e);
        }
        return '/fbx/Thriller Part 3.fbx';
    });
    const setFbxUrl = useCallback((url: string) => {
        setFbxUrlState(url);
        try {
            localStorage.setItem('mcmodal_fbx_url', url);
        } catch (e) {
            console.error(e);
        }
    }, []);

    const [modelType, setModelType] = useState<'steve' | 'alex'>('steve');
    const [showModelTempNotice, setShowModelTempNotice] = useState(false);
    const [isLiked, setIsLiked] = useState(false);
    const [likesCount, setLikesCount] = useState(0);
    useEffect(() => {
        if (textureUrl) {
            let cancelled = false;
            const img = new Image();
            img.crossOrigin = "anonymous";
            img.src = textureUrl;
            img.onload = () => {
                if (!cancelled) setModelType(isSlim(img) ? 'alex' : 'steve');
            };
            return () => { cancelled = true; img.onload = null; };
        }
    }, [textureUrl]);
    const [isFavorited, setIsFavorited] = useState(false);
    const [isDropdownOpen, setIsDropdownOpen] = useState(false);
    const [myCollections, setMyCollections] = useState<Collection[]>([]);
    const [mySelectedIds, setMySelectedIds] = useState<string[]>([]);
    const [membership, setMembership] = useState<{ ready: boolean; isCurrent: () => boolean } | null>(null);
    const [membershipRetry, setMembershipRetry] = useState(0);
    const [collectionListFailed, setCollectionListFailed] = useState(false);
    const [isLoadingMyCollections, setIsLoadingMyCollections] = useState(false);
    const [isSavingMyCollections, setIsSavingMyCollections] = useState(false);
    const [newCollectionName, setNewCollectionName] = useState('');
    const [activeTab, setActiveTab] = useState<'public' | 'private'>('public');
    const [myColPage, setMyColPage] = useState(1);
    const [myColTotalPages, setMyColTotalPages] = useState(1);

    const [showShareToast, setShowShareToast] = useState(false);
    const [isReportOpen, setIsReportOpen] = useState(false);
    const [isReportSubmitted, setIsReportSubmitted] = useState(false);

    const { user: currentUser } = useCurrentUser();
    const authSession = useAuthSession();
    const isLoggedIn = !!authSession;
    const isOwner = Boolean(
        currentUser && (
            (item.creator?.id != null && String(item.creator.id) === String(currentUser.id)) ||
            (item.user_id != null && String(item.user_id) === String(currentUser.id))
        )
    );
    const isAuthor = Boolean(!item.id || isOwner);
    const canSetMinecraftSkin = Boolean(isOwner && item.result && item.is_public === true);
    const licenseCode = item.license?.code || 'unknown';
    const publicLicense = item.license?.public_license;
    const hasCreatorCommercialLicense = isOwner && licenseCode === 'entropydrop-commercial-1.0';
    const [isEditingName, setIsEditingName] = useState(false);
    const [editedName, setEditedName] = useState('');
    const [hasFeedback, setHasFeedback] = useState(false);
    const [, setFeedbackType] = useState<'good' | 'bad' | null>(null);

    const [isSettingSkin, setIsSettingSkin] = useState(false);
    const [skinSuccess, setSkinSuccess] = useState(false);
    const [skinError, setSkinError] = useState('');
    const [isLicenseExpanded, setIsLicenseExpanded] = useState(false);

    const itemIdRef = useRef(item.id);
    const activeTabRef = useRef(activeTab);
    useLayoutEffect(() => {
        itemIdRef.current = item.id;
    }, [item.id]);
    useLayoutEffect(() => {
        activeTabRef.current = activeTab;
    }, [activeTab]);

    const myCollectionsAbortRef = useRef<AbortController | null>(null);
    const myCollectionsPageBusyRef = useRef(false);
    const mySelectionRequests = useLatestRequest();
    const savingMyCollectionsRef = useRef(false);
    const creatingCollectionRef = useRef(false);
    const likingItemIdsRef = useRef(new Set<string>());
    const loadingColItemsRef = useRef(new Set<string>());
    const [loadingColItems, setLoadingColItems] = useState<Record<string, boolean>>({});
    const loadingMoreColsRef = useRef(false);
    const skinSuccessTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const convertSeqRef = useRef(0);

    useEffect(() => {
        return () => {
            myCollectionsAbortRef.current?.abort();
            mySelectionRequests.cancel();
            if (skinSuccessTimerRef.current) clearTimeout(skinSuccessTimerRef.current);
            convertSeqRef.current += 1;
        };
    }, [mySelectionRequests]);

    const handleUpdateName = async () => {
        const targetId = item.id;
        const trimmed = editedName.trim();
        if (!targetId || !trimmed) return;

        try {
            const res = await apiFetch(`/api/logs/${encodeURIComponent(targetId)}/name`, {
                method: 'PATCH',
                skipGlobalError: true,
                body: JSON.stringify({ name: trimmed })
            });
            if (itemIdRef.current !== targetId) return;
            if (res.ok) {
                setItem(prev => prev.id === targetId ? { ...prev, name: trimmed } : prev);
                setIsEditingName(false);
            } else {
                const errData = await apiResponseJson(res).catch(() => null);
                if (itemIdRef.current !== targetId) return;
                showError(extractApiErrorMessage(errData?.detail, 'Failed to update name'));
            }
        } catch (err) {
            console.error('Failed to update name', err);
        }
    };

    const handleSetMinecraftSkin = async () => {
        if (!item?.result || isSettingSkin) return;
        const targetId = item.id;
        setIsSettingSkin(true);
        setSkinSuccess(false);
        setSkinError('');
        try {
            const skinModel = modelType === 'alex' ? 'slim' : 'strong';
            const res = await apiFetch('/api/users/me/minecraft_skin', {
                method: 'POST',
                skipGlobalError: true,
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    skin_url: item.result,
                    skin_type: skinModel
                })
            });
            if (itemIdRef.current !== targetId) return;
            if (res.ok) {
                setSkinSuccess(true);
                window.dispatchEvent(new Event('user-updated'));
                if (skinSuccessTimerRef.current) clearTimeout(skinSuccessTimerRef.current);
                skinSuccessTimerRef.current = setTimeout(() => {
                    if (itemIdRef.current === targetId) {
                        setSkinSuccess(false);
                    }
                    skinSuccessTimerRef.current = null;
                }, 2000);
            } else {
                const errData = await apiResponseJson(res).catch(() => null);
                if (itemIdRef.current !== targetId) return;
                setSkinError(extractApiErrorMessage(errData?.detail, current.mcmodal.setMyCharacterFailed));
            }
        } catch (err) {
            console.error('Failed to set Minecraft skin', err);
            if (itemIdRef.current === targetId) {
                setSkinError(current.mcmodal.setMyCharacterNetworkError);
            }
        } finally {
            if (itemIdRef.current === targetId) {
                setIsSettingSkin(false);
            }
        }
    };

    const renderLicenseInfo = () => {
        if (!item.id || !item.license || !item.is_public) return null;

        const hasPublicLicense = publicLicense === 'cc-by-nc-4.0';
        const isLicenseUnknown = !hasCreatorCommercialLicense && !hasPublicLicense;
        const mainDescription = isLicenseUnknown
            ? current.mcmodal.licenseUnknownDescription
            : hasCreatorCommercialLicense
                ? current.mcmodal.creatorCommercialDescription
                : current.mcmodal.publicNonCommercialDescription;
        const hasDetailedNotices = hasPublicLicense || Boolean(current.mcmodal.thirdPartyRightsNotice);

        return (
            <div className={`border p-2.5 flex flex-col gap-2 transition-all ${isLicenseUnknown
                ? 'bg-orange-500/5 border-orange-500/20'
                : hasCreatorCommercialLicense
                    ? 'bg-emerald-500/5 border-emerald-500/20'
                    : 'bg-blue-500/5 border-blue-500/20'
                }`}>
                <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-pixel-hans uppercase tracking-wider text-white/70 font-semibold">
                        <Icon icon="pixelarticons:shield" className="text-sm shrink-0" />
                        <span>{current.mcmodal.licenseTitle}</span>
                    </div>
                    <span className={`text-xs font-pixel-hans px-2 py-0.5 border font-bold ${isLicenseUnknown
                        ? 'text-orange-300 border-orange-500/30 bg-orange-500/10'
                        : hasCreatorCommercialLicense
                            ? 'text-emerald-300 border-emerald-500/30 bg-emerald-500/10'
                            : 'text-blue-300 border-blue-500/30 bg-blue-500/10'
                        }`}>
                        {isLicenseUnknown
                            ? current.mcmodal.licenseUnknown
                            : hasCreatorCommercialLicense
                                ? current.mcmodal.creatorCommercialLicense
                                : 'CC BY-NC 4.0'}
                    </span>
                </div>

                <p className="m-0 text-xs leading-relaxed text-white/90 font-pixel-hans">
                    {mainDescription}
                </p>

                {hasDetailedNotices && (
                    <>
                        <button
                            type="button"
                            aria-expanded={isLicenseExpanded}
                            onClick={() => setIsLicenseExpanded(prev => !prev)}
                            className="flex items-center justify-between text-[11px] text-white/50 hover:text-white/80 transition-colors pt-1.5 border-t border-white/5 cursor-pointer font-pixel-hans w-full text-left"
                        >
                            <span>{isLicenseExpanded ? current.mcmodal.licenseHideDetails : current.mcmodal.licenseViewDetails}</span>
                            <Icon icon={isLicenseExpanded ? "pixelarticons:chevron-up" : "pixelarticons:chevron-down"} className="text-sm shrink-0" />
                        </button>

                        <AnimatePresence initial={false}>
                            {isLicenseExpanded && (
                                <motion.div
                                    initial={{ opacity: 0, height: 0 }}
                                    animate={{ opacity: 1, height: 'auto' }}
                                    exit={{ opacity: 0, height: 0 }}
                                    transition={{ duration: 0.2 }}
                                    className="flex flex-col gap-2 overflow-hidden pt-1"
                                >
                                    {hasPublicLicense && licenseCode === 'entropydrop-commercial-1.0' && (
                                        <p className="m-0 text-[11px] leading-relaxed text-amber-300/80 font-pixel-hans">
                                            {isOwner
                                                ? current.mcmodal.publicDoesNotGrantCommercial
                                                : current.mcmodal.otherUserNoCommercial}
                                        </p>
                                    )}

                                    {hasPublicLicense && (
                                        <a
                                            href="https://creativecommons.org/licenses/by-nc/4.0/"
                                            target="_blank"
                                            rel="noreferrer"
                                            className="text-xs text-blue-300 hover:text-blue-200 font-pixel-hans underline underline-offset-2 flex items-center gap-1 w-fit"
                                        >
                                            <Icon icon="pixelarticons:external-link" className="text-xs shrink-0" />
                                            <span>{current.mcmodal.viewLicenseTerms}</span>
                                        </a>
                                    )}

                                    <p className="m-0 pt-1.5 border-t border-white/5 text-[10px] leading-relaxed text-white/40 font-pixel-hans">
                                        {current.mcmodal.thirdPartyRightsNotice}
                                    </p>
                                </motion.div>
                            )}
                        </AnimatePresence>
                    </>
                )}
            </div>
        );
    };

    const renderEditableName = (label: string, value: string, isItalic = false) => {
        return (
            <div className="min-w-0">
                <div className="text-white/30 text-[9px] font-pixel-hans uppercase tracking-widest mb-1">{label}</div>
                {isOwner ? (
                    isEditingName ? (
                        <div className="flex items-center gap-1.5 mt-1">
                            <input
                                type="text"
                                value={editedName}
                                onChange={(e) => setEditedName(e.target.value)}
                                className="bg-black/40 border border-white/10 text-white font-pixel-hans text-xs px-2 py-1 flex-1 min-w-0"
                                autoFocus
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                                        handleUpdateName();
                                    }
                                    if (e.key === 'Escape') setIsEditingName(false);
                                }}
                            />
                            <button
                                onClick={handleUpdateName}
                                className="bg-[#3c8527] hover:bg-[#4ea632] text-white p-1 cursor-pointer border border-black shadow"
                            >
                                <Icon icon="pixelarticons:check" className="text-xs" />
                            </button>
                            <button
                                onClick={() => setIsEditingName(false)}
                                className="bg-red-500/20 hover:bg-red-500/40 text-red-400 p-1 cursor-pointer border border-black shadow"
                            >
                                <Icon icon="pixelarticons:close" className="text-xs" />
                            </button>
                        </div>
                    ) : (
                        <div className="flex items-center gap-1 group/name mt-1">
                            <p className={`text-white/90 font-pixel-hans text-xs leading-snug overflow-hidden text-ellipsis line-clamp-2 ${isItalic ? 'italic' : ''}`}>
                                {isItalic ? `"${value}"` : value || current.mcmodal.noName}
                            </p>
                            <button
                                onClick={() => { setIsEditingName(true); setEditedName(value || ''); }}
                                className="text-white/50 hover:text-[#4ea632] transition-colors cursor-pointer p-0.5 shrink-0"
                                title={current.mcmodal.editName}
                                aria-label={current.mcmodal.editName}
                            >
                                <Icon icon="pixelarticons:edit" className="text-xs" />
                            </button>
                        </div>
                    )
                ) : (
                    <p className={`text-white/90 font-pixel-hans text-xs leading-snug overflow-hidden text-ellipsis line-clamp-2 ${isItalic ? 'italic' : ''}`}>
                        {isItalic ? `"${value}"` : value}
                    </p>
                )}
            </div>
        );
    };


    useEffect(() => {
        if (item.is_public === false) {
            setActiveTab('private');
        }
    }, [item.is_public]);

    const [showSidebar, setShowSidebar] = useState(false);
    const [sidebarType, setSidebarType] = useState<'author' | 'containing' | 'derived'>('author');
    const [collections, setCollections] = useState<Collection[]>([]);
    const [expandedCols, setExpandedCols] = useState<string[]>([]);
    const [colPage, setColPage] = useState(1);
    const [colTotalPages, setColTotalPages] = useState(1);
    const [itemsByCol, setItemsByCol] = useState<{ [id: string]: CollectionItem[] }>({});
    const [itemsPageByCol, setItemsPageByCol] = useState<{ [id: string]: number }>({});
    const [itemsTotalPagesByCol, setItemsTotalPagesByCol] = useState<{ [id: string]: number }>({});
    const [isLoadingNav, setIsLoadingNav] = useState(false);

    const lastSidebarContext = useRef<{ type: string; id: string } | null>(null);
    const sidebarAbortRef = useRef<AbortController | null>(null);
    const reportRef = useRef<HTMLDivElement>(null);
    const reportButtonRef = useRef<HTMLButtonElement>(null);

    const hasCreatorIdentity = Boolean(item.creator?.id || item.creator?.username);
    const [loadedCreator, setLoadedCreator] = useState<GenerationLogItem['creator'] | null>(
        () => hasCreatorIdentity ? item.creator! : null
    );
    useEffect(() => {
        if (hasCreatorIdentity) {
            setLoadedCreator(item.creator!);
        } else if (!isLoadingDetails) {
            setLoadedCreator(null);
        }
    }, [hasCreatorIdentity, item.creator, isLoadingDetails]);
    useLayoutEffect(() => {
        // A derived list and its signed texture URLs belong to one viewer session.
        setShowSidebar(false);
        return () => sidebarAbortRef.current?.abort();
    }, [authSession]);

    const activeCreator = hasCreatorIdentity ? item.creator! : (isLoadingDetails ? loadedCreator : null);
    const activeAuthorId = activeCreator?.id ? String(activeCreator.id) : undefined;
    const activeAuthorName = activeCreator?.username || 'Unknown';

    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (
                isReportOpen &&
                reportRef.current &&
                !reportRef.current.contains(event.target as Node) &&
                reportButtonRef.current &&
                !reportButtonRef.current.contains(event.target as Node)
            ) {
                setIsReportOpen(false);
            }
        };

        document.addEventListener('mousedown', handleClickOutside);
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
        };
    }, [isReportOpen]);

    useEffect(() => {
        if (!showSidebar) {
            sidebarAbortRef.current?.abort();
            sidebarAbortRef.current = null;
            lastSidebarContext.current = null;
            loadingMoreColsRef.current = false;
            loadingColItemsRef.current.clear();
            setLoadingColItems({});
            setIsLoadingNav(false);
        }
    }, [showSidebar]);

    useEffect(() => {
        setIsLiked(item.is_liked || false);
        setLikesCount(item.likes_count || 0);
        setHasFeedback(item.has_feedback === true);
        setFeedbackType(null);
    }, [item]);

    useEffect(() => {
        convertSeqRef.current += 1;
        if (skinSuccessTimerRef.current) {
            clearTimeout(skinSuccessTimerRef.current);
            skinSuccessTimerRef.current = null;
        }
        myCollectionsAbortRef.current?.abort();
        myCollectionsAbortRef.current = null;
        myCollectionsPageBusyRef.current = false;
        mySelectionRequests.cancel();
        setIsDropdownOpen(false);
        setIsEditingName(false);
        setEditedName('');
        setIsReportOpen(false);
        setIsReportSubmitted(false);
        setShowShareToast(false);
        setShowModelTempNotice(false);
        setIsSettingSkin(false);
        setSkinSuccess(false);
        setSkinError('');
        setIsLicenseExpanded(false);
    }, [item.id, authSession, mySelectionRequests]);

    useEffect(() => {
        if (!authSession || !item.id) {
            setIsFavorited(false);
            return;
        }
        const controller = new AbortController();
        const targetId = item.id;
        setIsFavorited(false);
        const fetchFavorited = async () => {
            try {
                const res = await apiFetch(`/api/logs/${encodeURIComponent(targetId)}/collections`, {
                    signal: controller.signal,
                    skipGlobalError: true,
                });
                if (res.ok && !controller.signal.aborted) {
                    const data = await apiResponseJson(res).catch(() => null);
                    if (!controller.signal.aborted && itemIdRef.current === targetId && Array.isArray(data)) {
                        setIsFavorited(data.length > 0);
                    }
                }
            } catch (e) {
                if (!controller.signal.aborted) {
                    console.error('Failed to fetch favorited status', e);
                }
            }
        };
        void fetchFavorited();
        return () => { controller.abort(); };
    }, [item.id, authSession]);

    const fetchCollections = useCallback(async (pageNum: number = 1) => {
        if (sidebarType === 'derived') {
            if (!item.id) return;
            const isSame = lastSidebarContext.current?.type === sidebarType && lastSidebarContext.current?.id === item.id;
            if (isSame) return;

            sidebarAbortRef.current?.abort();
            const controller = new AbortController();
            sidebarAbortRef.current = controller;
            const { signal } = controller;

            setIsLoadingNav(true);
            setCollections([]);
            setExpandedCols([]);
            setItemsByCol({});
            setItemsPageByCol({});
            setItemsTotalPagesByCol({});
            setColPage(1);
            setColTotalPages(1);
            lastSidebarContext.current = { type: 'derived', id: item.id };
            try {
                const res = await apiFetch(`/api/logs/${encodeURIComponent(item.id)}/derived`, { signal });
                if (!res.ok) {
                    if (!signal.aborted) lastSidebarContext.current = null;
                    return;
                }
                const data = await apiResponseJson(res);
                if (signal.aborted) return;
                setCollections([{ id: 'derived', name: current.mcmodal.allDerived, item_count: data.items?.length || 0, is_public: true }]);
                setItemsByCol({ 'derived': data.items || [] });
                setExpandedCols(['derived']);
            } catch (err) {
                if (!signal.aborted) {
                    lastSidebarContext.current = null;
                    console.error('Failed to fetch derived logs', err);
                }
            } finally {
                if (!signal.aborted) {
                    setIsLoadingNav(false);
                }
            }
            return;
        }

        const currentId = sidebarType === 'author' ? activeAuthorId : item.id;
        if (!currentId) {
            if (!isLoadingDetails) {
                sidebarAbortRef.current?.abort();
                sidebarAbortRef.current = null;
                lastSidebarContext.current = null;
                setCollections([]);
                setExpandedCols([]);
                setItemsByCol({});
                setItemsPageByCol({});
                setItemsTotalPagesByCol({});
                setColPage(1);
                setColTotalPages(1);
                setIsLoadingNav(false);
            }
            return;
        }

        const isSame = lastSidebarContext.current?.type === sidebarType && lastSidebarContext.current?.id === currentId;
        if (isSame && pageNum === 1) return;
        if (pageNum > 1 && loadingMoreColsRef.current) return;

        let controller = sidebarAbortRef.current;
        if (pageNum === 1 || !controller || controller.signal.aborted) {
            sidebarAbortRef.current?.abort();
            controller = new AbortController();
            sidebarAbortRef.current = controller;
        }
        const { signal } = controller;

        if (pageNum > 1) {
            loadingMoreColsRef.current = true;
        } else {
            loadingMoreColsRef.current = false;
            loadingColItemsRef.current.clear();
            setLoadingColItems({});
        }
        setIsLoadingNav(true);
        if (pageNum === 1) {
            setCollections([]);
            setExpandedCols([]);
            setItemsByCol({});
            setItemsPageByCol({});
            setItemsTotalPagesByCol({});
            setColPage(1);
            setColTotalPages(1);
            lastSidebarContext.current = { type: sidebarType, id: currentId };
        }
        try {
            const url = sidebarType === 'author'
                ? `/api/users/${encodeURIComponent(currentId)}/collections?page=${pageNum}&page_size=12`
                : `/api/logs/${encodeURIComponent(currentId)}/public_collections?page=${pageNum}&page_size=12`;

            const res = await apiFetch(url, { signal });
            if (!res.ok) {
                if (!signal.aborted && pageNum === 1) lastSidebarContext.current = null;
                return;
            }
            const data = await apiResponseJson(res).catch(() => null);
            if (signal.aborted || !data) return;
            const fetchedItems = data.items || [];

            setCollections(prev => {
                if (pageNum === 1) {
                    return sidebarType === 'author' ? [...(data.original_items || []), ...fetchedItems] : fetchedItems;
                } else {
                    const seen = new Set(prev.map(c => c.id));
                    return [...prev, ...fetchedItems.filter((c: Collection) => !seen.has(c.id))];
                }
            });
            setColTotalPages(data.total_pages || 1);
            setColPage(pageNum);
        } catch (err) {
            if (!signal.aborted) {
                if (pageNum === 1) lastSidebarContext.current = null;
                console.error('Failed to fetch collections', err);
            }
        } finally {
            if (!signal.aborted) {
                if (pageNum > 1) loadingMoreColsRef.current = false;
                setIsLoadingNav(false);
            }
        }
    }, [sidebarType, item.id, activeAuthorId, isLoadingDetails, current.mcmodal.allDerived]);

    useEffect(() => {
        if (showSidebar) {
            void fetchCollections();
        }
    }, [showSidebar, fetchCollections]);

    const toggleSidebar = (type: 'author' | 'containing' | 'derived') => {
        if (showSidebar && sidebarType === type) {
            setShowSidebar(false);
        } else {
            setSidebarType(type);
            setShowSidebar(true);
        }
    };

    const fetchMyCollections = useCallback(async (pageNum: number = 1) => {
        const isInitial = pageNum === 1;
        if (!isInitial && myCollectionsPageBusyRef.current) return;

        let controller = myCollectionsAbortRef.current;
        if (isInitial || !controller || controller.signal.aborted) {
            myCollectionsAbortRef.current?.abort();
            controller = new AbortController();
            myCollectionsAbortRef.current = controller;
        }
        const { signal } = controller;
        const tabAtStart = activeTab;
        const targetId = itemIdRef.current;

        myCollectionsPageBusyRef.current = true;
        if (isInitial) {
            setIsLoadingMyCollections(true);
            setCollectionListFailed(false);
            setMyCollections([]);
        }
        try {
            const url = `/api/collections?page=${pageNum}&page_size=12&is_public=${tabAtStart === 'public'}&show_original_creation=${false}`;
            const colRes = await apiFetch(url, { signal, skipGlobalError: true });
            const colData = colRes.ok ? await apiResponseJson(colRes) : null;
            if (signal.aborted || tabAtStart !== activeTabRef.current || itemIdRef.current !== targetId) return;
            if (!Array.isArray(colData?.items)) {
                if (isInitial) setCollectionListFailed(true);
                return;
            }

            const fetchedItems: Collection[] = colData.items;
            setMyCollections(prev => {
                if (isInitial) return fetchedItems;
                const seen = new Set(prev.map(c => c.id));
                return [...prev, ...fetchedItems.filter(c => !seen.has(c.id))];
            });
            setMyColPage(pageNum);
            setMyColTotalPages(colData.total_pages || 1);
        } catch (err) {
            if (!signal.aborted) {
                if (isInitial) setCollectionListFailed(true);
                console.error('Failed to fetch user collection data', err);
            }
        } finally {
            if (!signal.aborted) {
                myCollectionsPageBusyRef.current = false;
                if (isInitial) {
                    setIsLoadingMyCollections(false);
                }
            }
        }
    }, [activeTab]);

    // Load saved collection memberships once per dropdown open / item change so
    // switching between Public and Private tabs does not wipe unsaved checkboxes.
    useEffect(() => {
        setMembership(null);
        setMySelectedIds([]);
        if (!isDropdownOpen || !item.id || !authSession) {
            mySelectionRequests.cancel();
            return;
        }
        const ticket = mySelectionRequests.begin();
        const targetId = item.id;
        void (async () => {
            try {
                const statusRes = await apiFetch(`/api/logs/${encodeURIComponent(targetId)}/collections`, {
                    signal: ticket.signal,
                    skipGlobalError: true,
                });
                const statusData = statusRes.ok ? await apiResponseJson(statusRes) : null;
                if (!ticket.isCurrent() || itemIdRef.current !== targetId) return;
                if (!Array.isArray(statusData) || !statusData.every(id => typeof id === 'string' && id.length > 0)) {
                    setMembership({ ready: false, isCurrent: ticket.isCurrent });
                    return;
                }
                setMySelectedIds(statusData.map(String));
                setMembership({ ready: true, isCurrent: ticket.isCurrent });
            } catch (err) {
                if (ticket.isCurrent()) {
                    setMembership({ ready: false, isCurrent: ticket.isCurrent });
                    console.error('Failed to fetch item collection membership', err);
                }
            }
        })();
        return () => mySelectionRequests.cancel();
    }, [isDropdownOpen, item.id, authSession, membershipRetry, mySelectionRequests]);

    useEffect(() => {
        if (!isDropdownOpen || !authSession) {
            myCollectionsAbortRef.current?.abort();
            myCollectionsAbortRef.current = null;
            myCollectionsPageBusyRef.current = false;
            setIsLoadingMyCollections(false);
            return;
        }
        void fetchMyCollections(1);
        return () => {
            myCollectionsAbortRef.current?.abort();
            myCollectionsAbortRef.current = null;
            myCollectionsPageBusyRef.current = false;
        };
    }, [isDropdownOpen, item.id, authSession, activeTab, fetchMyCollections]);

    // Saving replaces every membership, including folders outside the current tab/page.
    const canEditMembership = () => membership?.ready && membership.isCurrent()
        && !collectionListFailed && !isLoadingMyCollections && !savingMyCollectionsRef.current;
    const handleToggleMyCollection = (id: string) => {
        if (!canEditMembership()) return;
        setMySelectedIds(prev =>
            prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]
        );
    };

    const handleSaveMyCollection = async () => {
        const targetId = item.id;
        if (!targetId || !canEditMembership() || creatingCollectionRef.current) return;
        const selectedSnapshot = [...mySelectedIds];
        savingMyCollectionsRef.current = true;
        setIsSavingMyCollections(true);
        try {
            const res = await apiFetch(`/api/logs/${encodeURIComponent(targetId)}/collections`, {
                method: 'POST',
                skipGlobalError: true,
                body: JSON.stringify(selectedSnapshot)
            });
            if (!membership?.isCurrent() || itemIdRef.current !== targetId) return;
            if (res.ok) {
                setIsDropdownOpen(false);
                setIsFavorited(selectedSnapshot.length > 0);

                // Re-fetch related collections count
                apiFetch(`/api/logs/${encodeURIComponent(targetId)}/public_collections?page=1&page_size=1`, { skipGlobalError: true })
                    .then(countRes => countRes.ok ? apiResponseJson(countRes).catch(() => null) : null)
                    .then(data => {
                        if (data && itemIdRef.current === targetId) {
                            setRelatedCollectionsCount(data.total ?? 0);
                        }
                    })
                    .catch(e => console.error("Failed to fetch related collections count", e));
            } else {
                const errData = await apiResponseJson(res).catch(() => null);
                if (itemIdRef.current !== targetId) return;
                showError(extractApiErrorMessage(errData?.detail, current.common.requestFailed));
            }
        } catch (err) {
            console.error('Failed to save collections', err);
        } finally {
            savingMyCollectionsRef.current = false;
            setIsSavingMyCollections(false);
        }
    };

    const handleCreateCollection = async (e: React.MouseEvent) => {
        e.preventDefault();
        const nameToCreate = newCollectionName.trim();
        if (!nameToCreate || !canEditMembership() || creatingCollectionRef.current) return;
        const tabAtStart = activeTab;
        creatingCollectionRef.current = true;

        try {
            const res = await apiFetch('/api/collections', {
                method: 'POST',
                skipGlobalError: true,
                body: JSON.stringify({ name: nameToCreate, is_public: tabAtStart === 'public' })
            });
            if (res.ok) {
                const newCol = await apiResponseJson(res).catch(() => null);
                if (membership?.isCurrent() && newCol && newCol.id != null) {
                    if (activeTabRef.current === tabAtStart) {
                        setMyCollections(prev => prev.some(c => c.id === newCol.id) ? prev : [...prev, newCol]);
                    }
                    setMySelectedIds(prev => prev.includes(String(newCol.id)) ? prev : [...prev, String(newCol.id)]);
                    setNewCollectionName('');
                }
            } else {
                const errData = await apiResponseJson(res).catch(() => null);
                showError(extractApiErrorMessage(errData?.detail, current.common.requestFailed));
            }
        } catch (err) {
            console.error('Failed to create collection', err);
        } finally {
            creatingCollectionRef.current = false;
        }
    };

    const fetchCollectionItems = async (colId: string, pageNum: number = 1) => {
        if (loadingColItemsRef.current.has(colId)) return;
        const signal = sidebarAbortRef.current?.signal;
        const targetCol = collections.find(c => c.id === colId);
        const userId = targetCol?.user_id != null ? String(targetCol.user_id) : (sidebarType === 'author' ? activeAuthorId : undefined);
        const fallbackId = userId || (currentUser?.id != null ? String(currentUser.id) : undefined);

        if (!fallbackId) {
            console.error("user_id is missing for collection item fetch");
            return;
        }

        loadingColItemsRef.current.add(colId);
        setLoadingColItems(prev => ({ ...prev, [colId]: true }));
        try {
            const url = `/api/collections/items?collection_id=${encodeURIComponent(colId)}&user_id=${encodeURIComponent(fallbackId)}&page=${pageNum}&page_size=12`;
            const res = await apiFetch(url, { signal });
            if (!res.ok) return;
            const data = await apiResponseJson(res).catch(() => null);
            if (signal?.aborted || !data) return;

            const incoming: CollectionItem[] = Array.isArray(data.items) ? data.items : [];
            setItemsByCol(prev => {
                if (pageNum === 1) return { ...prev, [colId]: incoming };
                const existing = prev[colId] || [];
                const seen = new Set(existing.map(entry => entry.id));
                return {
                    ...prev,
                    [colId]: [...existing, ...incoming.filter(entry => !seen.has(entry.id))]
                };
            });
            setItemsPageByCol(prev => ({ ...prev, [colId]: pageNum }));
            setItemsTotalPagesByCol(prev => ({ ...prev, [colId]: data.total_pages || 1 }));
        } catch (err) {
            if (!signal?.aborted) {
                console.error('Failed to fetch collection items', err);
            }
        } finally {
            loadingColItemsRef.current.delete(colId);
            setLoadingColItems(prev => {
                if (!prev[colId]) return prev;
                const next = { ...prev };
                delete next[colId];
                return next;
            });
        }
    };

    const toggleCollection = async (colId: string) => {
        const isExpanded = expandedCols.includes(colId);
        if (isExpanded) {
            setExpandedCols(prev => prev.filter(id => id !== colId));
        } else {
            setExpandedCols(prev => [...prev, colId]);
            if (!itemsByCol[colId]) {
                fetchCollectionItems(colId, 1);
            }
        }
    };

    const handleGoogleSuccess = async (credentialResponse: { credential?: string }) => {
        try {
            const res = await apiFetch('/api/auth/google', {
                method: 'POST',
                body: JSON.stringify({ token: credentialResponse.credential })
            })
            if (res.ok) {
                const data = await apiResponseJson(res)
                localStorage.setItem('token', data.access_token)
                location.reload()
            } else {
                console.error('Login failed')
            }
        } catch (err) {
            console.error(err)
        }
    }

    const closeModal = useCallback(() => {
        close();
    }, [close])


    const handleItemSelect = async (logId: string) => {
        if (!logId) return;
        if (logId === item.id) {
            if (window.innerWidth < 1024) setShowSidebar(false);
            return;
        }
        if (onItemSelect) {
            onItemSelect(logId);
            if (window.innerWidth < 1024) setShowSidebar(false);
            return;
        }
        await loadDetails(logId);
        if (window.innerWidth < 1024) setShowSidebar(false);
    };

    const handleLike = async () => {
        const targetId = item.id;
        if (!targetId || likingItemIdsRef.current.has(targetId)) return;
        likingItemIdsRef.current.add(targetId);
        try {
            const response = await apiFetch(`/api/like/${encodeURIComponent(targetId)}`, {
                method: 'POST'
            });

            if (response.ok && itemIdRef.current === targetId) {
                const data = await apiResponseJson(response).catch(() => null);
                if (data && itemIdRef.current === targetId) {
                    setIsLiked(data.action === 'liked');
                    setLikesCount(data.likes_count);
                }
            }
        } catch (e) {
            console.error('Failed to like', e);
        } finally {
            likingItemIdsRef.current.delete(targetId);
        }
    };

    const handleShare = async () => {
        setIsReportOpen(false);
        setIsDropdownOpen(false);
        const shareUrl = `${window.location.origin}/skin/?id=${item.id}`;

        if (navigator.share) {
            try {
                await navigator.share({
                    title: 'EntropyDrop Skin',
                    text: item.name || item.prompt || 'Check out this voxel skin on EntropyDrop!',
                    url: shareUrl,
                });
            } catch (err) {
                console.log('Share failed', err);
            }
        } else {
            try {
                await navigator.clipboard.writeText(shareUrl);
                setShowShareToast(true);
                setTimeout(() => setShowShareToast(false), 2000);
            } catch (err) {
                console.error('Failed to copy', err);
            }
        }
    };

    const handleReport = () => {
        setIsDropdownOpen(false);
        setIsReportOpen(prev => !prev);
        setIsReportSubmitted(false);
    };

    const submitReport = async (reason: string) => {
        console.log('Report submitted for reason:', reason);

        // Construct email subject and body
        const subject = `${current.mcmodal.reportEmailSubject} - ${reason}`;
        const body = `Item ID: ${item.id}\nReason: ${reason}\nUser: ${currentUser?.username || 'Guest'} (${currentUser?.id || 'N/A'})`;

        // Trigger mailto link
        window.location.href = `mailto:support@entropydrop.com?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

        setIsReportSubmitted(true);
        setTimeout(() => {
            setIsReportOpen(false);
            setIsReportSubmitted(false);
        }, 1500);
    };

    const handleQualityFeedback = async (isSuccess: boolean) => {
        if (!item.id) return;
        try {
            setHasFeedback(true);
            setFeedbackType(isSuccess ? 'good' : 'bad');

            await apiFetch(`/api/logs/${item.id}/feedback`, {
                method: 'POST',
                body: JSON.stringify({ is_good: isSuccess })
            });
        } catch (err) {
            console.error('Failed to submit feedback', err);
        }
    };

    const hasUserFeedback = hasFeedback || item.has_feedback === true;

    const convertModel = (target: 'steve' | 'alex') => {
        if (modelType === target || !textureUrl) return;
        const targetId = item.id;
        const seq = ++convertSeqRef.current;

        const img = new Image();
        img.crossOrigin = "anonymous";
        img.src = textureUrl;
        img.onload = () => {
            if (itemIdRef.current !== targetId || convertSeqRef.current !== seq) return;
            const canvas = document.createElement('canvas');
            canvas.width = 64;
            canvas.height = 64;
            const ctx = canvas.getContext('2d');
            if (!ctx) return;
            drawNormalizedSkinToCanvas(ctx, img, 64);

            convertSkinLayout(canvas, target);

            setTextureUrl(canvas.toDataURL());
            setModelType(target);
            setShowModelTempNotice(true);
        };
    };

    const modalContent = (
        <div className="fixed top-[64px] sm:top-0 inset-x-0 bottom-0 sm:inset-0 z-[99999] pointer-events-auto flex items-center justify-center bg-black/60" onClick={closeModal}>

            <AnimatePresence>
                {showShareToast && (
                    <motion.div
                        key="share-toast"
                        initial={{ opacity: 0, y: -20, scale: 0.9 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: -20, scale: 0.9 }}
                        transition={{ duration: 0.2 }}
                        className="fixed top-24 left-1/2 -translate-x-1/2 z-[200] bg-[#1a1a1a] border border-[#4ea632]/50 text-[#4ea632] px-4 py-2 font-pixel-hans text-xs shadow-[0_4px_20px_rgba(78,166,50,0.2)]"
                        onClick={e => e.stopPropagation()}
                    >
                        <div className="flex items-center gap-2">
                            <Icon icon="pixelarticons:check" className="text-sm" />
                            {current.mcmodal.linkCopied}
                        </div>
                    </motion.div>
                )}
            </AnimatePresence>
            <AnimatePresence>
                {item && (
                    <motion.div
                        initial={{ scale: 0.8, opacity: 0.1, y: 20 }}
                        animate={{ scale: 1, opacity: 1, y: 0 }}
                        exit={{ scale: 0.9, opacity: 0.1 }}
                        transition={{ duration: 0.2, ease: "easeInOut" }}
                        className={`pointer-events-auto flex items-center justify-center sm:p-4 w-full h-full lg:h-auto [@media(max-height:850px)]:lg:h-full transition-[max-width] duration-300 ${showSidebar ? 'max-w-[1280px]' : 'max-w-[1020px]'}`}
                        onClick={closeModal}
                    >
                        <div
                            className="bg-[#121212] sm:border-2 border-white/10 w-full h-full sm:h-auto sm:w-fit flex flex-col lg:flex-row text-white shadow-[0_0_100px_rgba(0,0,0,0.8)] relative overflow-y-auto lg:overflow-hidden max-h-screen lg:max-h-[90vh] lg:h-[760px] [@media(max-height:850px)]:lg:h-full [@media(max-height:850px)]:lg:max-h-full"
                            onClick={(e) => e.stopPropagation()}
                        >
                            <button
                                onClick={closeModal}
                                className="absolute top-3 right-3 z-50 w-8 h-8 flex lg:hidden items-center justify-center text-white/60 hover:text-white transition-all cursor-pointer bg-black/40 hover:bg-black/60 active:translate-y-0.5 border border-white/10 hover:border-white/20 backdrop-blur-sm"
                                title="Close"
                                aria-label="Close"
                            >
                                <Icon icon="pixelarticons:close" className="text-lg" />
                            </button>
                            {isNotFound || failedId ? (
                                <div className="w-[400px] h-[300px] flex flex-col p-4 text-center bg-[#121212] text-white mx-auto">
                                    <div className="w-full hidden lg:flex justify-end">
                                        <button
                                            onClick={closeModal}
                                            className="w-8 h-8 flex items-center justify-center text-white/60 hover:text-white transition-all cursor-pointer bg-black/40 hover:bg-black/60 active:translate-y-0.5 border border-white/10 hover:border-white/20 backdrop-blur-sm"
                                            title="Close"
                                            aria-label="Close"
                                        >
                                            <Icon icon="pixelarticons:close" className="text-lg" />
                                        </button>
                                    </div>
                                    <div className="flex-1 flex flex-col items-center justify-center gap-3 p-4">
                                        <Icon icon="pixelarticons:warning-box" className="text-4xl text-red-500/80" />
                                        <p role="alert" className="font-pixel-hans text-sm text-white/90">{failedId ? current.common.requestFailed : current.mcmodal.notFound}</p>
                                        {failedId && <button type="button" className="underline cursor-pointer"
                                            onClick={() => void loadDetails(failedId)}>{current.figurePrint.retry}</button>}
                                    </div>
                                </div>
                            ) : (
                                <>
                                    {/* Author Collections Sidebar */}
                                    <AnimatePresence>
                                        {showSidebar && (
                                            <MCModalSidebar
                                                sidebarType={sidebarType}
                                                item={item}
                                                authorName={activeAuthorName}
                                                parentItem={parentItem}
                                                collections={collections}
                                                expandedCols={expandedCols}
                                                itemsByCol={itemsByCol}
                                                isLoadingNav={isLoadingNav}
                                                toggleCollection={toggleCollection}
                                                handleItemSelect={handleItemSelect}
                                                renderDiff={isLoggedIn && !isLoadingDetails ? (before, after) => (
                                                    <DerivedSkinDiffButton key={item.id} before={before} after={after} current={current} compact />
                                                ) : undefined}
                                                setShowSidebar={setShowSidebar}
                                                colPage={colPage}
                                                colTotalPages={colTotalPages}
                                                onLoadMore={() => fetchCollections(colPage + 1)}
                                                itemsPageByCol={itemsPageByCol}
                                                itemsTotalPagesByCol={itemsTotalPagesByCol}
                                                loadingColItems={loadingColItems}
                                                onLoadMoreItems={(colId: string) => fetchCollectionItems(colId, (itemsPageByCol[colId] || 1) + 1)}
                                                current={current}
                                            />
                                        )}
                                    </AnimatePresence>
                                    {/* Decorative Corner */}
                                    <div className="absolute top-0 left-0 w-24 h-24 bg-gradient-to-br from-[#4ea632]/20 to-transparent pointer-events-none" />

                                    {/* Left: 3D Preview Section */}
                                    <div className={showSidebar ? 'hidden lg:block lg:h-full' : 'block lg:h-full'}>
                                        {isLoadingDetails ? (
                                            <MCModalPreviewPlaceholder />
                                        ) : (
                                            <MCModalPreview
                                                textureUrl={textureUrl}
                                                mode={mode}
                                                action={action}
                                                modelType={modelType}
                                                setMode={setMode}
                                                setAction={setAction}
                                                fbxUrl={fbxUrl}
                                                setFbxUrl={setFbxUrl}
                                                convertModel={convertModel}
                                                showModelTempNotice={showModelTempNotice}
                                                onEdit={onEdit ? () => onEdit(textureUrl, item.id, item.is_public === true, item.name || '') : undefined}
                                                printHref={printHref}
                                                origamiHref={origamiHref}
                                                downloadFilename={item.id ? `skin_${item.id.toString().substring(0, 8)}.png` : 'skin.png'}
                                                current={current}
                                            />
                                        )}
                                    </div>


                                    {/* Right: Info Section */}
                                    {isLoadingDetails ? (
                                        <div className="w-full lg:w-[360px] flex-shrink-0 p-4 flex flex-col bg-[#121212] lg:h-full">
                                            <div className="hidden lg:flex justify-end items-center pb-2">
                                                <button
                                                    onClick={closeModal}
                                                    className="w-8 h-8 flex items-center justify-center text-white/60 hover:text-white transition-all cursor-pointer bg-black/40 hover:bg-black/60 active:translate-y-0.5 border border-white/10 hover:border-white/20 backdrop-blur-sm shrink-0"
                                                    title="Close"
                                                    aria-label="Close"
                                                >
                                                    <Icon icon="pixelarticons:close" className="text-lg" />
                                                </button>
                                            </div>
                                            <div className="flex-1 flex items-center justify-center">
                                                <LoadingSpinner className="w-8 h-8 border-4" />
                                            </div>
                                        </div>
                                    ) : (
                                        <div className={`w-full lg:w-[360px] flex-shrink-0 flex flex-col bg-[#121212] relative h-auto lg:h-full border-t lg:border-t-0 lg:border-l border-white/10 ${showSidebar ? 'hidden lg:flex' : 'flex'}`}>
                                            <div className="absolute bottom-0 right-0 w-64 h-64 bg-gradient-to-tl from-[#38598b]/5 to-transparent pointer-events-none" />

                                            {/* Header Info */}
                                            <div className="flex justify-between items-center px-4 pt-3 pb-1">
                                                <div className="flex items-center gap-3">
                                                    {isLoggedIn && (
                                                        <>
                                                            <span className="px-2 py-0.5 bg-[#4ea632]/20 text-[#4ea632] text-[10px] font-pixel-hans border border-[#4ea632]/30">
                                                                {!item.id ? 'UPLOADED' : (item.mode === 'aigc_text_to_skin' || String(item.mode) === 'text') ? 'TEXT TO SKIN' : (item.mode === 'aigc_image_to_skin' || String(item.mode) === 'image') ? 'IMAGE TO SKIN' : item.mode?.replace('aigc_', '').replaceAll('_', ' ').toUpperCase()}
                                                            </span>

                                                            <span className={`px-3 py-1 rounded-full text-[10px] font-pixel-hans flex items-center gap-2 border ${item.is_public ? 'bg-blue-500/10 text-blue-400 border-blue-500/20' : 'bg-orange-500/10 text-orange-400 border-orange-500/20'}`}>
                                                                <Icon icon={item.is_public ? "pixelarticons:earth" : "pixelarticons:lock"} />
                                                                {item.is_public ? "PUBLIC" : "PRIVATE"}
                                                            </span>
                                                        </>
                                                    )}
                                                </div>

                                                <button
                                                    onClick={closeModal}
                                                    className="w-8 h-8 hidden lg:flex items-center justify-center text-white/60 hover:text-white transition-all cursor-pointer bg-black/40 hover:bg-black/60 active:translate-y-0.5 border border-white/10 hover:border-white/20 backdrop-blur-sm shrink-0 ml-2"
                                                    title="Close"
                                                    aria-label="Close"
                                                >
                                                    <Icon icon="pixelarticons:close" className="text-lg" />
                                                </button>
                                            </div>

                                            {/* Scrollable Content */}
                                            <div className="flex-1 overflow-y-auto overflow-x-hidden custom-scrollbar px-4 pb-20 lg:pb-3 flex flex-col gap-2 min-h-0">

                                                {/* Flow Display */}
                                                {isLoggedIn && <div className="bg-white/5 border border-white/10 p-2.5 w-full flex flex-col gap-2">
                                                    {renderEditableName('Name', item.name || '')}

                                                    {(!item.id || item.mode === 'human_edit' || item.mode === 'human_upload') ? (
                                                        <div className="flex flex-col gap-2">
                                                            <div className="flex items-start justify-between gap-3">
                                                                <div className="text-white/30 text-[9px] font-pixel-hans uppercase tracking-widest flex-shrink-0 w-[60px]">Skin</div>
                                                                <div className="flex flex-col gap-1 flex-shrink-0">
                                                                    <div className="w-[160px] h-[160px] bg-black/40 border border-white/10 overflow-hidden relative">
                                                                        <Skin2DImg
                                                                            src={textureUrl}
                                                                            {...RAW_SKIN_PREVIEW}
                                                                            alt={`${current.headSymmetry.faces.front} / ${current.headSymmetry.faces.back}`}
                                                                            className="w-full h-full object-contain"
                                                                        />
                                                                    </div>
                                                                    {isAuthor && onAiEdit && (
                                                                        <button
                                                                            onClick={async () => {
                                                                                try {
                                                                                    const canvas = await Skin2D(textureUrl, RAW_SKIN_PREVIEW);
                                                                                    handleEditImage(canvas.toDataURL());
                                                                                } catch (e) {
                                                                                    console.error("Failed to render 2D image for edit", e);
                                                                                }
                                                                            }}
                                                                            className="bg-[#3c8527] hover:bg-[#4ea632] text-white px-2 py-1 border border-black cursor-pointer shadow-md flex items-center justify-center gap-1 active:translate-y-0.5 w-[160px] transition-colors"
                                                                            title="AI Edit"
                                                                        >
                                                                            <Icon icon="pixelarticons:robot" className="text-[11px]" />
                                                                            <span className="text-[9px] font-pixel-hans">AI Edit</span>
                                                                        </button>
                                                                    )}
                                                                </div>
                                                            </div>
                                                        </div>
                                                    ) : (item.mode === 'aigc_text_to_skin') ? (
                                                        <div className="flex flex-col gap-2">
                                                            {item.prompt && (
                                                                <div>
                                                                    <div className="text-white/30 text-[9px] font-pixel-hans uppercase tracking-widest mb-1">Prompt</div>
                                                                    <p className="text-white/90 font-pixel-hans text-xs leading-snug break-words whitespace-pre-wrap italic">"{item.prompt}"</p>
                                                                </div>
                                                            )}
                                                            {item.edited_image_url && (
                                                                <div className="flex items-start justify-between gap-3">
                                                                    <div className="text-white/30 text-[9px] font-pixel-hans uppercase tracking-widest flex-shrink-0 w-[60px]">Intermediate</div>
                                                                    <div className="flex flex-col gap-1 flex-shrink-0">
                                                                        <div className="w-[160px] h-[160px] bg-black/40 border border-white/10 overflow-hidden relative">
                                                                            <img
                                                                                src={item.edited_image_url}
                                                                                className="w-full h-full object-contain"
                                                                                style={{ imageRendering: 'pixelated' }}
                                                                                alt="Intermediate"
                                                                            />
                                                                        </div>
                                                                        {isAuthor && onAiEdit && (
                                                                            <button
                                                                                onClick={() => handleEditImage(item.edited_image_url)}
                                                                                className="bg-[#3c8527] hover:bg-[#4ea632] text-white px-2 py-1 border border-black cursor-pointer shadow-md flex items-center justify-center gap-1 active:translate-y-0.5 w-[160px] transition-colors"
                                                                                title="AI Edit"
                                                                            >
                                                                                <Icon icon="pixelarticons:robot" className="text-[11px]" />
                                                                                <span className="text-[9px] font-pixel-hans">AI Edit</span>
                                                                            </button>
                                                                        )}
                                                                    </div>
                                                                </div>
                                                            )}
                                                        </div>
                                                    ) : (item.mode === 'aigc_image_to_skin') ? (
                                                        <div className="flex flex-col gap-2">
                                                            {item.source && (
                                                                <div className="flex items-start justify-between gap-3">
                                                                    <div className="text-white/30 text-[9px] font-pixel-hans uppercase tracking-widest flex-shrink-0 w-[60px]">Source</div>
                                                                    <div className="flex flex-col gap-1 flex-shrink-0">
                                                                        <div className="w-[160px] h-[160px] bg-black/40 border border-white/10 overflow-hidden relative">
                                                                            <img
                                                                                src={item.source}
                                                                                className="w-full h-full object-contain"
                                                                                style={{ imageRendering: 'pixelated' }}
                                                                                alt="Source"
                                                                            />
                                                                        </div>
                                                                        {isAuthor && onAiEdit && (
                                                                            <button
                                                                                onClick={() => handleEditImage(item.source)}
                                                                                className="bg-[#3c8527] hover:bg-[#4ea632] text-white px-2 py-1 border border-black cursor-pointer shadow-md flex items-center justify-center gap-1 active:translate-y-0.5 w-[160px] transition-colors"
                                                                                title="AI Edit"
                                                                            >
                                                                                <Icon icon="pixelarticons:robot" className="text-[11px]" />
                                                                                <span className="text-[9px] font-pixel-hans">AI Edit</span>
                                                                            </button>
                                                                        )}
                                                                    </div>
                                                                </div>
                                                            )}
                                                        </div>
                                                    ) : (
                                                        <div className="flex flex-col gap-2">
                                                            {item.source && (
                                                                <div className="flex items-start justify-between gap-3">
                                                                    <div className="text-white/30 text-[9px] font-pixel-hans uppercase tracking-widest flex-shrink-0 w-[60px]">Source</div>
                                                                    <div className="flex flex-col gap-1 flex-shrink-0">
                                                                        <div className="w-[160px] h-[160px] bg-black/40 border border-white/10 overflow-hidden relative">
                                                                            <img
                                                                                src={item.source}
                                                                                className="w-full h-full object-contain"
                                                                                style={{ imageRendering: 'pixelated' }}
                                                                                alt="Source"
                                                                            />
                                                                        </div>
                                                                    </div>
                                                                </div>
                                                            )}
                                                            {item.prompt && (
                                                                <div>
                                                                    <div className="text-white/30 text-[9px] font-pixel-hans uppercase tracking-widest mb-1">Prompt</div>
                                                                    <p className="text-white/90 font-pixel-hans text-xs leading-snug break-words whitespace-pre-wrap italic">"{item.prompt}"</p>
                                                                </div>
                                                            )}
                                                            {item.edited_image_url && (
                                                                <div className="flex items-start justify-between gap-3">
                                                                    <div className="text-white/30 text-[9px] font-pixel-hans uppercase tracking-widest flex-shrink-0 w-[60px]">Intermediate</div>
                                                                    <div className="flex flex-col gap-1 flex-shrink-0">
                                                                        <div className="w-[160px] h-[160px] bg-black/40 border border-white/10 overflow-hidden relative">
                                                                            <img
                                                                                src={item.edited_image_url}
                                                                                className="w-full h-full object-contain"
                                                                                style={{ imageRendering: 'pixelated' }}
                                                                                alt="Intermediate"
                                                                            />
                                                                        </div>
                                                                        {isAuthor && onAiEdit && (
                                                                            <button
                                                                                onClick={() => handleEditImage(item.edited_image_url)}
                                                                                className="bg-[#3c8527] hover:bg-[#4ea632] text-white px-2 py-1 border border-black cursor-pointer shadow-md flex items-center justify-center gap-1 active:translate-y-0.5 w-[160px] transition-colors"
                                                                                title="AI Edit"
                                                                            >
                                                                                <Icon icon="pixelarticons:robot" className="text-[11px]" />
                                                                                <span className="text-[9px] font-pixel-hans">AI Edit</span>
                                                                            </button>
                                                                        )}
                                                                    </div>
                                                                </div>
                                                            )}
                                                        </div>
                                                    )}
                                                </div>
                                                }

                                                {isLoggedIn ? (
                                                    <>
                                                        {item.id && (
                                                            <div className="flex flex-col gap-2">
                                                                {/* Author Card */}
                                                                <div
                                                                    onClick={() => toggleSidebar('author')}
                                                                    className={`flex items-center gap-2 p-2 border cursor-pointer transition-all group ${showSidebar && sidebarType === 'author' ? 'bg-[#4ea632]/5 border-[#4ea632]/30' : 'bg-white/5 border-white/10 hover:bg-white/10 hover:border-white/20'}`}
                                                                >
                                                                    <SkinAvatarImage
                                                                        textureUrl={item.creator?.skin_url}
                                                                        fallbackSrc={item.creator?.avatar_url}
                                                                        alt={item.creator?.username || "Avatar"}
                                                                        className="w-8 h-8 bg-[#222] border border-white/10 group-hover:border-[#4ea632]/40 transition-colors shrink-0"
                                                                        framed={false}
                                                                    />
                                                                    <div className="min-w-0 flex-1">
                                                                        <div className="text-white/30 text-[9px] font-pixel-hans uppercase tracking-widest mb-0.5">Author</div>
                                                                        <div className="text-sm font-pixel-hans text-white/90 group-hover:text-[#4ea632] transition-colors truncate">{item.creator?.username || "Unknown"}</div>
                                                                    </div>
                                                                </div>

                                                                {/* Derived From (if exists) */}
                                                                {parentItem && parentItem.id === item.parent && (
                                                                    <div className="flex items-center gap-2 p-2 border bg-white/5 border-white/10">
                                                                        <button type="button" onClick={() => handleItemSelect(parentItem.id)}
                                                                            className="min-w-0 flex-1 flex items-center gap-2 text-left cursor-pointer group">
                                                                            <span className="w-8 h-8 bg-[#222] flex items-center justify-center border border-white/10 overflow-hidden group-hover:border-[#4ea632]/40 transition-colors shrink-0">
                                                                                {parentItem.result ? (
                                                                                    <Skin2DImg src={parentItem.result} className="w-full h-full object-contain" />
                                                                                ) : (
                                                                                    <Icon icon="pixelarticons:git-branch" className="text-lg text-white/40" />
                                                                                )}
                                                                            </span>
                                                                            <span className="min-w-0 flex-1 flex flex-col font-pixel-hans">
                                                                                <span className="text-white/65 text-[9px] uppercase tracking-widest mb-0.5">{current.mcmodal.derivedFrom}</span>
                                                                                <span className="text-sm text-white/90 group-hover:text-[#84c96b] transition-colors truncate">{parentItem.name || parentItem.id}</span>
                                                                                {parentItem.creator?.username && (
                                                                                    <span className="text-white/60 text-[10px] mt-0.5 truncate">by {parentItem.creator.username}</span>
                                                                                )}
                                                                            </span>
                                                                        </button>
                                                                        <DerivedSkinDiffButton before={parentItem} after={item} current={current} />
                                                                    </div>
                                                                )}

                                                                {isParentDeleted && (
                                                                    <div className="flex items-center gap-2 p-2 border bg-red-500/5 border-red-500/20 text-red-500">
                                                                        <div className="w-8 h-8 bg-[#222] flex items-center justify-center border border-white/10 overflow-hidden shrink-0">
                                                                            <Icon icon="pixelarticons:warning-box" className="text-lg text-red-400" />
                                                                        </div>
                                                                        <div className="min-w-0 flex-1">
                                                                            <div className="text-white/30 text-[9px] font-pixel-hans uppercase tracking-widest mb-0.5">{current.mcmodal.derivedFrom}</div>
                                                                            <div className="text-xs font-pixel-hans">{current.mcmodal.originalSkinDeleted}</div>
                                                                        </div>
                                                                    </div>
                                                                )}

                                                                {/* Found In & Derived: 2-Column Side-by-Side Grid */}
                                                                <div className="grid grid-cols-2 gap-2">
                                                                    {/* Containing Collections Card */}
                                                                    <div
                                                                        onClick={() => toggleSidebar('containing')}
                                                                        className={`flex items-center gap-2 p-2 border cursor-pointer transition-all group min-w-0 ${showSidebar && sidebarType === 'containing' ? 'bg-[#4ea632]/5 border-[#4ea632]/30' : 'bg-white/5 border-white/10 hover:bg-white/10 hover:border-white/20'}`}
                                                                    >
                                                                        <div className="w-7 h-7 bg-[#222] flex items-center justify-center border border-white/10 overflow-hidden group-hover:border-[#4ea632]/40 transition-colors shrink-0">
                                                                            <Icon icon="pixelarticons:folder" className="text-base text-white/40 group-hover:text-[#4ea632] transition-colors" />
                                                                        </div>
                                                                        <div className="min-w-0 flex-1">
                                                                            <div className="text-white/30 text-[9px] font-pixel-hans uppercase tracking-widest mb-0.5 truncate">Found In</div>
                                                                            <div className="text-xs font-pixel-hans text-white/90 group-hover:text-[#4ea632] transition-colors truncate">{current.mcmodal.relatedCollections}</div>
                                                                        </div>
                                                                        {relatedCollectionsCount !== null && (
                                                                            <span className="text-[10px] text-white/40 font-pixel-hans group-hover:text-[#4ea632] transition-colors shrink-0">
                                                                                {relatedCollectionsCount}
                                                                            </span>
                                                                        )}
                                                                    </div>

                                                                    {/* Derived Card */}
                                                                    <button type="button"
                                                                        onClick={() => toggleSidebar('derived')}
                                                                        aria-expanded={showSidebar && sidebarType === 'derived'}
                                                                        className={`flex items-center text-left gap-2 p-2 border cursor-pointer transition-all group min-w-0 ${showSidebar && sidebarType === 'derived' ? 'bg-[#4ea632]/5 border-[#4ea632]/30' : 'bg-white/5 border-white/10 hover:bg-white/10 hover:border-white/20'}`}
                                                                    >
                                                                        <span className="w-7 h-7 bg-[#222] flex items-center justify-center border border-white/10 overflow-hidden group-hover:border-[#4ea632]/40 transition-colors shrink-0">
                                                                            <Icon icon="pixelarticons:git-merge" className="text-base text-white/40 group-hover:text-[#4ea632] transition-colors" />
                                                                        </span>
                                                                        <span className="min-w-0 flex-1 flex flex-col">
                                                                            <span className="text-white/60 text-[9px] font-pixel-hans uppercase tracking-widest mb-0.5 truncate">Derived</span>
                                                                            <span className="text-xs font-pixel-hans text-white/90 group-hover:text-[#84c96b] transition-colors truncate">{current.mcmodal.allDerived}</span>
                                                                        </span>
                                                                        {derivedCount !== null && (
                                                                            <span className="text-[10px] text-white/40 font-pixel-hans group-hover:text-[#4ea632] transition-colors shrink-0">
                                                                                {derivedCount}
                                                                            </span>
                                                                        )}
                                                                    </button>
                                                                </div>
                                                            </div>
                                                        )}

                                                        <div className="w-full border-t border-dashed border-white/10 pt-1.5 flex flex-col gap-1">
                                                            {item.model_version && (
                                                                <div className="flex justify-between items-center text-white/30 text-[9px] font-pixel-hans">
                                                                    <div className="flex items-center gap-1 shrink-0">
                                                                        <Icon icon="pixelarticons:sliders" className="text-[10px] text-white/20" />
                                                                        <span className="uppercase tracking-widest text-white/40">Model</span>
                                                                    </div>
                                                                    <div className="text-purple-400 font-mono truncate max-w-[200px] text-right">{item.model_version.toUpperCase()}</div>
                                                                </div>
                                                            )}
                                                            {item.seed !== undefined && item.seed !== null && (
                                                                <div className="flex justify-between items-center text-white/30 text-[9px] font-pixel-hans">
                                                                    <div className="flex items-center gap-1 shrink-0">
                                                                        <Icon icon="pixelarticons:sliders" className="text-[10px] text-white/20" />
                                                                        <span className="uppercase tracking-widest text-white/40">Seed</span>
                                                                    </div>
                                                                    <div className="text-white/40 font-mono text-right">{item.seed}</div>
                                                                </div>
                                                            )}
                                                            {item.guidance !== undefined && item.guidance !== null && (
                                                                <div className="flex justify-between items-center text-white/30 text-[9px] font-pixel-hans">
                                                                    <div className="flex items-center gap-1 shrink-0">
                                                                        <Icon icon="pixelarticons:sliders" className="text-[10px] text-white/20" />
                                                                        <span className="uppercase tracking-widest text-white/40">Guidance</span>
                                                                    </div>
                                                                    <div className="text-white/40 font-mono text-right">{item.guidance}</div>
                                                                </div>
                                                            )}
                                                            {item.n_step !== undefined && item.n_step !== null && (
                                                                <div className="flex justify-between items-center text-white/30 text-[9px] font-pixel-hans">
                                                                    <div className="flex items-center gap-1 shrink-0">
                                                                        <Icon icon="pixelarticons:sliders" className="text-[10px] text-white/20" />
                                                                        <span className="uppercase tracking-widest text-white/40">Steps</span>
                                                                    </div>
                                                                    <div className="text-white/40 font-mono text-right">{item.n_step}</div>
                                                                </div>
                                                            )}
                                                            {item.id && (
                                                                <div className="flex justify-between items-center text-white/30 text-[9px] font-pixel-hans">
                                                                    <div className="flex items-center gap-1 shrink-0">
                                                                        <Icon icon="pixelarticons:sliders" className="text-[10px] text-white/20" />
                                                                        <span className="uppercase tracking-widest text-white/40">ID</span>
                                                                    </div>
                                                                    <div className="text-white/40 font-mono select-all truncate max-w-[200px] text-right" title={item.id}>{item.id.toString()}</div>
                                                                </div>
                                                            )}
                                                            {item.timestamp && (
                                                                <div className="flex justify-between items-center text-white/30 text-[9px] font-pixel-hans">
                                                                    <div className="flex items-center gap-1 shrink-0">
                                                                        <Icon icon="pixelarticons:clock" className="text-[10px] text-white/20" />
                                                                        <span className="uppercase tracking-widest text-white/40">Created</span>
                                                                    </div>
                                                                    <div className="text-white/40 font-mono text-right">{formatDate(item.timestamp, current.lang)}</div>
                                                                </div>
                                                            )}

                                                            {renderLicenseInfo()}

                                                            <div className="flex flex-col gap-1 mt-1.5">
                                                                <div
                                                                    className="group/set-character relative"
                                                                    tabIndex={canSetMinecraftSkin ? undefined : 0}
                                                                    aria-disabled={canSetMinecraftSkin ? undefined : true}
                                                                    aria-describedby={canSetMinecraftSkin ? undefined : 'set-character-requirement'}
                                                                >
                                                                    <button
                                                                        type="button"
                                                                        disabled={!canSetMinecraftSkin || isSettingSkin}
                                                                        onClick={handleSetMinecraftSkin}
                                                                        className={`w-full py-2 border text-xs font-bold font-pixel-hans transition-all flex items-center justify-center gap-2 ${canSetMinecraftSkin
                                                                            ? 'bg-[#4ea632]/20 hover:bg-[#4ea632]/30 active:bg-[#4ea632]/40 border-[#4ea632]/40 hover:border-[#4ea632]/60 text-[#4ea632] cursor-pointer disabled:opacity-50 disabled:cursor-wait'
                                                                            : 'bg-white/[0.03] border-white/10 text-white/25 cursor-not-allowed'
                                                                            }`}
                                                                    >
                                                                        {isSettingSkin ? (
                                                                            <>
                                                                                <Icon icon="pixelarticons:reload" className="text-sm shrink-0 animate-spin" />
                                                                                <span>{current.mcmodal.settingMyCharacter}</span>
                                                                            </>
                                                                        ) : skinSuccess ? (
                                                                            <>
                                                                                <Icon icon="pixelarticons:check" className="text-sm shrink-0" />
                                                                                <span>{current.mcmodal.setMyCharacterSuccess}</span>
                                                                            </>
                                                                        ) : (
                                                                            <>
                                                                                <Icon icon="pixelarticons:user animate-pulse" className="text-sm shrink-0" />
                                                                                <span>{current.mcmodal.setMyCharacter}</span>
                                                                            </>
                                                                        )}
                                                                    </button>

                                                                    {!canSetMinecraftSkin && (
                                                                        <div
                                                                            id="set-character-requirement"
                                                                            role="tooltip"
                                                                            className="pointer-events-none absolute bottom-full left-1/2 z-30 mb-2 w-max max-w-[220px] -translate-x-1/2 border border-white/15 bg-zinc-950/95 px-3 py-2 text-center text-[10px] leading-relaxed text-white/70 opacity-0 shadow-xl transition-opacity group-hover/set-character:opacity-100 group-focus-within/set-character:opacity-100"
                                                                        >
                                                                            {current.mcmodal.setMyCharacterRequirement}
                                                                            <span className="absolute left-1/2 top-full h-2 w-2 -translate-x-1/2 -translate-y-1/2 rotate-45 border-b border-r border-white/15 bg-zinc-950" />
                                                                        </div>
                                                                    )}
                                                                </div>
                                                                {skinError && (
                                                                    <span className="text-[10px] text-red-400 font-pixel-hans leading-tight block text-center">
                                                                        {skinError}
                                                                    </span>
                                                                )}
                                                            </div>

                                                            {item.id && item.mode && item.mode.startsWith('aigc_') && item.is_public === true && !hasUserFeedback && (
                                                                <div className="p-3 bg-white/5 border border-white/10 flex flex-col gap-2 mt-1">
                                                                    <div className="text-white/40 text-[10px] font-pixel-hans uppercase tracking-widest">
                                                                        {current.mcmodal.feedbackTitle}
                                                                    </div>

                                                                    <div className="grid grid-cols-2 gap-2">
                                                                        <button
                                                                            onClick={() => handleQualityFeedback(true)}
                                                                            className="flex items-center justify-center gap-1.5 py-1.5 bg-green-500/10 hover:bg-green-500/20 text-green-400 border border-green-500/20 text-xs font-pixel-hans cursor-pointer transition-colors active:translate-y-0.5"
                                                                        >
                                                                            <Icon icon="pixelarticons:check" className="text-[12px]" />
                                                                            <span>{current.mcmodal.feedbackGood}</span>
                                                                        </button>
                                                                        <button
                                                                            onClick={() => handleQualityFeedback(false)}
                                                                            className="flex items-center justify-center gap-1.5 py-1.5 bg-red-500/10 hover:bg-red-500/20 text-red-400 border border-red-500/20 text-xs font-pixel-hans cursor-pointer transition-colors active:translate-y-0.5"
                                                                        >
                                                                            <Icon icon="pixelarticons:close" className="text-[12px]" />
                                                                            <span>{current.mcmodal.feedbackBad}</span>
                                                                        </button>
                                                                    </div>

                                                                    <div className="text-xs font-pixel-hans text-white/40 leading-relaxed border-t border-white/5 pt-2 mt-1">
                                                                        <span>{current.mcmodal.discordPrompt}</span>
                                                                        <a
                                                                            href="https://discord.gg/zxd8RjUyYt"
                                                                            target="_blank"
                                                                            rel="noreferrer"
                                                                            className="text-[#5865F2] hover:underline inline-flex items-center gap-0.5 shrink-0"
                                                                        >
                                                                            <Icon icon="pixelarticons:message-text" className="text-xs" />
                                                                            <span>{current.mcmodal.discordLinkText}</span>
                                                                        </a>
                                                                    </div>
                                                                </div>
                                                            )}

                                                            {item.id && (
                                                                <div className="flex justify-end gap-3 text-white/30 text-[9px] font-pixel-hans pt-0.5">
                                                                    <button ref={reportButtonRef} onClick={handleReport} className={`hover:text-red-400 transition-colors flex items-center gap-1 cursor-pointer ${isReportOpen ? 'text-orange-400' : ''}`}>
                                                                        <Icon icon="pixelarticons:warning-box" className="text-[11px]" />
                                                                        <span>Report</span>
                                                                    </button>
                                                                </div>
                                                            )}
                                                        </div>
                                                    </>
                                                ) : (
                                                    <div className="flex-1 flex flex-col items-center justify-center p-6 text-center gap-4">
                                                        <Icon icon="pixelarticons:lock" className="text-5xl text-white/10 animate-pulse" />
                                                        <p className="font-pixel-hans text-xs text-white/50 leading-relaxed">
                                                            {current.mcmodal.loginToSeeMore}
                                                        </p>
                                                        <GoogleSignInButton
                                                            onSuccess={handleGoogleSuccess}
                                                            onError={() => console.error('Google login error')}
                                                            locale={getGoogleSignInLocale(current.lang)}
                                                        />
                                                    </div>
                                                )}
                                            </div> {/* Scrollable Content End */}

                                            {/* Actions */}
                                            <div className={`flex flex-col gap-2 p-4 pt-1 sticky bottom-0 bg-[#121212] lg:relative z-20 border-t border-white/10 lg:border-t-0 shadow-[0_-10px_20px_rgba(0,0,0,0.5)] lg:shadow-none ${(!isLoggedIn || !item.id) ? 'hidden lg:flex' : ''}`}>
                                                {/* Collection Dropdown */}
                                                <AnimatePresence>
                                                    {isDropdownOpen && (
                                                        <MCModalDropdown
                                                            myCollections={myCollections}
                                                            mySelectedIds={mySelectedIds}
                                                            activeTab={activeTab}
                                                            isLoadingMyCollections={isLoadingMyCollections || !membership?.ready}
                                                            loadFailed={collectionListFailed || membership?.ready === false}
                                                            onRetry={() => {
                                                                if (collectionListFailed) void fetchMyCollections(1);
                                                                if (membership?.ready === false) setMembershipRetry(value => value + 1);
                                                            }}
                                                            isSavingMyCollections={isSavingMyCollections}
                                                            newCollectionName={newCollectionName}
                                                            setNewCollectionName={setNewCollectionName}
                                                            setActiveTab={setActiveTab}
                                                            handleToggleMyCollection={handleToggleMyCollection}
                                                            handleCreateCollection={handleCreateCollection}
                                                            handleSaveMyCollection={handleSaveMyCollection}
                                                            isItemPublic={item?.is_public === true}
                                                            hasMore={myColPage < myColTotalPages}
                                                            onLoadMore={() => fetchMyCollections(myColPage + 1)}
                                                            current={current}
                                                        />
                                                    )}
                                                </AnimatePresence>

                                                {/* Report Dropdown */}
                                                <AnimatePresence>
                                                    {isReportOpen && (
                                                        <motion.div
                                                            ref={reportRef}
                                                            initial={{ opacity: 0, y: 10, scale: 0.95 }}
                                                            animate={{ opacity: 1, y: 0, scale: 1 }}
                                                            exit={{ opacity: 0, y: 10, scale: 0.95 }}
                                                            transition={{ duration: 0.2 }}
                                                            className="absolute bottom-full mb-3 right-0 w-[240px] bg-[#0a0a0a] border border-white/10 shadow-[0_4px_20px_rgba(0,0,0,0.8)] z-50 flex flex-col pointer-events-auto overflow-hidden"
                                                            onClick={e => e.stopPropagation()}
                                                        >
                                                            <div className="p-3 border-b border-white/5 font-pixel-hans text-[11px] text-white/60">
                                                                {current.mcmodal.reportTitle}
                                                            </div>
                                                            {isReportSubmitted ? (
                                                                <div className="p-4 text-center text-[#4ea632] text-[11px] font-pixel-hans flex items-center justify-center gap-1">
                                                                    <Icon icon="pixelarticons:check" />
                                                                    {current.mcmodal.reportSuccess}
                                                                </div>
                                                            ) : (
                                                                <div className="flex flex-col p-1 gap-0.5">
                                                                    {current.mcmodal.reasons.map((reason) => (
                                                                        <div
                                                                            key={reason}
                                                                            onClick={() => submitReport(reason)}
                                                                            className="p-2 hover:bg-white/5 cursor-pointer rounded transition-colors text-white/80 font-pixel-hans text-xs flex items-center justify-between group"
                                                                        >
                                                                            <span>{reason}</span>
                                                                            <Icon icon="pixelarticons:chevron-right" className="text-xs opacity-0 group-hover:opacity-40" />
                                                                        </div>
                                                                    ))}
                                                                </div>
                                                            )}
                                                        </motion.div>
                                                    )}
                                                </AnimatePresence>

                                                {isLoggedIn && (
                                                    <div className="flex gap-2">
                                                        {item.id && item.is_public === true && (
                                                            <button
                                                                onClick={handleLike}
                                                                className={`flex-1 px-4 py-2 border-b-4 font-pixel-hans text-sm transition-all flex items-center justify-center gap-2 cursor-pointer active:border-b-0 active:translate-y-1 group relative overflow-hidden ${isLiked
                                                                    ? 'bg-red-500 hover:bg-red-600 text-white border-red-700 shadow-[0_4px_12px_rgba(239,68,68,0.2)]'
                                                                    : 'bg-[#1a1a1a] text-red-500 hover:bg-[#222222] border-white/10'
                                                                    }`}
                                                            >
                                                                <motion.div
                                                                    key={isLiked ? 'liked' : 'unliked'}
                                                                    initial={{ scale: 0.8 }}
                                                                    animate={{ scale: [0.8, 1.3, 1] }}
                                                                    transition={{ type: "spring", stiffness: 400, damping: 10 }}
                                                                    className="flex items-center"
                                                                >
                                                                    <Icon icon="pixelarticons:heart" className="text-xl" />
                                                                </motion.div>
                                                                <span className={`text-[13px] font-pixel-hans ${isLiked ? 'text-white' : 'text-red-500'}`}>{likesCount}</span>
                                                            </button>
                                                        )}

                                                        {item.id && (
                                                            <button
                                                                onClick={() => {
                                                                    setIsReportOpen(false);
                                                                    setIsDropdownOpen(prev => !prev);
                                                                }}
                                                                className={`flex-1 px-4 py-2 border-b-4 font-pixel-hans text-sm transition-all flex items-center justify-center gap-2 cursor-pointer active:border-b-0 active:translate-y-1 ${isFavorited || isDropdownOpen
                                                                    ? 'bg-yellow-500 hover:bg-yellow-600 text-white border-yellow-700'
                                                                    : 'bg-[#1a1a1a] text-yellow-500 hover:bg-[#222222] border-white/10'
                                                                    }`}
                                                                title={current.mcmodal.favorite}
                                                            >
                                                                <Icon icon={isFavorited ? "pixelarticons:bookmark" : "pixelarticons:bookmark"} className="text-lg" />
                                                            </button>
                                                        )}
                                                        {item.id && item.is_public === true && (
                                                            <button
                                                                onClick={handleShare}
                                                                className="flex-1 px-4 py-2 border-b-4 font-pixel-hans text-sm transition-all flex items-center justify-center gap-2 cursor-pointer active:border-b-0 active:translate-y-1 bg-[#1a1a1a] text-[#4ea632] hover:bg-[#222222] border-white/10"
                                                                title={current.mcmodal.share}
                                                            >
                                                                <Icon icon="pixelarticons:forward" className="text-lg" />
                                                            </button>
                                                        )}


                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    )}


                                </>
                            )}


                        </div>
                    </motion.div>
                )}
            </AnimatePresence>

        </div>
    );

    if (embedded) return modalContent;
    return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : null;
}

function MCModalPreviewPlaceholder() {
    return (
        <div className="skin-preview-background w-full aspect-square lg:aspect-auto lg:w-[600px] h-full lg:h-full relative overflow-hidden flex-shrink-0 border-b lg:border-b-0 lg:border-r border-white/10 flex items-center justify-center">
            <SkinPreviewStars />
            <LoadingSpinner className="w-8 h-8 border-4" />
        </div>
    );
}
